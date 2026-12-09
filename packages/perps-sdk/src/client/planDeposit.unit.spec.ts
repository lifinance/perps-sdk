import { ActionType, PerpsErrorCode } from '@lifi/perps-types'
import type { LiFiStep, Route, Token } from '@lifi/sdk'
import { HttpResponse, http } from 'msw'
import { type Address, type Hex, zeroAddress } from 'viem'
import { describe, expect, it, type Mock, vi } from 'vitest'
import { server } from '../../test/handlers.js'
import { LIFI_API_URL } from '../services/getGasRecommendation.js'
import type { PlanDepositParams } from '../types/api.js'
import type { DepositFlow, DepositSource } from '../types/deposit.js'
import type { PerpsProviderPlugin } from '../types/provider.js'
import {
  ETHEREUM_NATIVE_GAS,
  ETHEREUM_USDC,
  HYPERLIQUID_USDC,
  LIGHTER_USDC,
  ROBINHOOD_NATIVE_GAS,
  ROBINHOOD_USDG,
} from '../utils/depositAssets.js'
import { PerpsClient } from './PerpsClient.js'

const address: Address = '0x1234567890123456789012345678901234567890'
const ondoDepositAddress: Address = '0x00000000000000000000000000000000000000aa'
const ARBITRUM_USDC: Address = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const RPC_URL = (chainId: number) => `https://rpc.example/${chainId}`

const flows = {
  hyperliquid: { kind: 'lifiSwap', destination: HYPERLIQUID_USDC },
  lighterAccount: { kind: 'lifiSwap', destination: LIGHTER_USDC },
  lighterPipeline: {
    kind: 'venueDepositPipeline',
    chainId: ETHEREUM_USDC.chainId,
    gasAsset: ETHEREUM_NATIVE_GAS,
    collateral: ETHEREUM_USDC,
    bridgeAction: ActionType.DEPOSIT,
    gasUnits: { approve: 55_546, deposit: 288_649 },
  },
  lighterRh: {
    kind: 'venueDepositPipeline',
    chainId: ROBINHOOD_USDG.chainId,
    gasAsset: ROBINHOOD_NATIVE_GAS,
    collateral: ROBINHOOD_USDG,
    bridgeAction: ActionType.DEPOSIT,
    gasUnits: { approve: 58_356, deposit: 294_026 },
  },
  ondoSetup: {
    kind: 'setupRequired',
    setup: [ActionType.SIWE_LOGIN, ActionType.CREATE_DEPOSIT_ADDRESS],
  },
  ondo: {
    kind: 'lifiSwap',
    destination: ETHEREUM_USDC,
    toAddress: ondoDepositAddress,
  },
} satisfies Record<string, DepositFlow>

const sources = {
  arbitrumUsdc: {
    chainId: 42161,
    tokenAddress: ARBITRUM_USDC,
    amount: '100000000',
  },
  ethereumUsdc: {
    chainId: ETHEREUM_USDC.chainId,
    tokenAddress: ETHEREUM_USDC.address,
    amount: '100000000',
  },
  robinhoodUsdg: {
    chainId: ROBINHOOD_USDG.chainId,
    tokenAddress: ROBINHOOD_USDG.address,
    amount: '100000000',
  },
  ethereumNative: {
    chainId: ETHEREUM_NATIVE_GAS.chainId,
    tokenAddress: zeroAddress,
    amount: '1000000000000000000',
  },
  hyperliquidUsdc: {
    chainId: HYPERLIQUID_USDC.chainId,
    tokenAddress: HYPERLIQUID_USDC.address,
    amount: '100000000',
  },
} satisfies Record<string, DepositSource>

const token = (chainId: number, tokenAddress: string): Token => ({
  chainId,
  address: tokenAddress,
  symbol: tokenAddress === zeroAddress ? 'ETH' : 'USDC',
  decimals: tokenAddress === zeroAddress ? 18 : 6,
  name: tokenAddress === zeroAddress ? 'ETH' : 'USD Coin',
  priceUSD: tokenAddress === zeroAddress ? '2000' : '1',
})

const route = (
  from: { chainId: number; tokenAddress: string; amount: string },
  to: { chainId: number; address: string },
  overrides: Partial<Route> = {}
): Route => ({
  id: `route-${from.chainId}-${to.chainId}`,
  insurance: { state: 'NOT_INSURABLE', feeAmountUsd: '0' },
  fromChainId: from.chainId,
  fromAmountUSD: '100',
  fromAmount: from.amount,
  fromToken: token(from.chainId, from.tokenAddress),
  fromAddress: address,
  toChainId: to.chainId,
  toAmountUSD: '99',
  toAmount: '99500000',
  toAmountMin: '99000000',
  toToken: token(to.chainId, to.address),
  toAddress: address,
  gasCostUSD: '0.5',
  steps: [],
  ...overrides,
})

/** A LI.FI step on `tool` whose one included step uses `includedTool`. */
const lifiStep = (tool: string, includedTool: string): LiFiStep => {
  const action = {
    fromChainId: sources.arbitrumUsdc.chainId,
    fromAmount: sources.arbitrumUsdc.amount,
    fromToken: token(42161, ARBITRUM_USDC),
    toChainId: HYPERLIQUID_USDC.chainId,
    toToken: token(HYPERLIQUID_USDC.chainId, HYPERLIQUID_USDC.address),
  }
  const estimate = (estimateTool: string) => ({
    tool: estimateTool,
    fromAmount: sources.arbitrumUsdc.amount,
    toAmount: '99500000',
    toAmountMin: '99000000',
    approvalAddress: zeroAddress,
    executionDuration: 60,
  })
  return {
    id: 'step-1',
    type: 'lifi',
    tool,
    toolDetails: { key: tool, name: tool, logoURI: '' },
    action,
    estimate: estimate(tool),
    includedSteps: [
      {
        id: 'step-1-cross',
        type: 'cross',
        tool: includedTool,
        toolDetails: { key: includedTool, name: includedTool, logoURI: '' },
        action,
        estimate: estimate(includedTool),
      },
    ],
  }
}

interface GasFixture {
  /** The LI.FI suggestion, or `undefined` for a chain LI.FI cannot source gas on. */
  suggestion?: { amount: string; amountUsd: string }
  balance: bigint
  baseFeePerGas: bigint | null
  maxPriorityFeePerGas: bigint
  /** The ERC-20 `balanceOf` answer on this chain. Defaults to {@link AMPLE}. */
  tokenBalance?: bigint
}

/** A balance no test spends. */
const AMPLE = 10n ** 30n

const hex = (value: bigint): Hex => `0x${value.toString(16)}`

/** A `uint256` as an `eth_call` returns it. */
const uint256 = (value: bigint): Hex =>
  `0x${value.toString(16).padStart(64, '0')}`

/** The RPC of a source chain that is no gas chain: its native and token balances. */
function mockSourceChain(
  chainId: number,
  balances: { native?: bigint; token?: bigint } = {}
): void {
  server.use(
    http.post(RPC_URL(chainId), async ({ request }) => {
      const { id, method } = (await request.json()) as {
        id: number
        method: string
      }
      const result = {
        eth_getBalance: hex(balances.native ?? AMPLE),
        eth_call: uint256(balances.token ?? AMPLE),
      }[method]
      return HttpResponse.json({ jsonrpc: '2.0', id, result })
    })
  )
}

/** The LI.FI and RPC boundaries of one gas chain. */
function mockGasChain(chainId: number, gas: GasFixture): void {
  server.use(
    http.get(`${LIFI_API_URL}/gas/suggestion/${chainId}`, () =>
      HttpResponse.json(
        gas.suggestion
          ? {
              available: true,
              recommended: {
                ...gas.suggestion,
                token: token(chainId, zeroAddress),
              },
            }
          : { available: false, message: 'Gas is not available for this chain' }
      )
    ),
    http.post(RPC_URL(chainId), async ({ request }) => {
      const { id, method } = (await request.json()) as {
        id: number
        method: string
      }
      const result = {
        eth_getBalance: hex(gas.balance),
        eth_call: uint256(gas.tokenBalance ?? AMPLE),
        eth_maxPriorityFeePerGas: hex(gas.maxPriorityFeePerGas),
        eth_getBlockByNumber: {
          number: '0x10',
          hash: '0x01',
          baseFeePerGas:
            gas.baseFeePerGas === null ? null : hex(gas.baseFeePerGas),
          transactions: [],
        },
      }[method]
      return HttpResponse.json({ jsonrpc: '2.0', id, result })
    })
  )
}

/** The LI.FI boundaries every plan can reach: chains, tokens, and routes. */
function mockLifi(routes: Route[] = []): { routeRequests: unknown[] } {
  const routeRequests: unknown[] = []
  mockSourceChain(42161)
  server.use(
    http.get(`${LIFI_API_URL}/chains`, () =>
      HttpResponse.json({
        chains: [1, 4663, 42161].map((id) => ({
          id,
          key: `chain-${id}`,
          chainType: 'EVM',
          name: `Chain ${id}`,
          coin: 'ETH',
          mainnet: true,
          logoURI: '',
          metamask: { rpcUrls: [RPC_URL(id)] },
          nativeToken: token(id, zeroAddress),
        })),
      })
    ),
    http.get(`${LIFI_API_URL}/token`, ({ request }) => {
      const url = new URL(request.url)
      return HttpResponse.json(
        token(
          Number(url.searchParams.get('chain')),
          url.searchParams.get('token') ?? ''
        )
      )
    }),
    http.post(`${LIFI_API_URL}/advanced/routes`, async ({ request }) => {
      const body = (await request.json()) as {
        fromChainId: number
        toChainId: number
        fromAmount: string
      }
      routeRequests.push(body)
      return HttpResponse.json({
        routes: routes.filter(
          (candidate) =>
            candidate.fromChainId === body.fromChainId &&
            candidate.toChainId === body.toChainId &&
            candidate.fromAmount === body.fromAmount
        ),
      })
    })
  )
  return { routeRequests }
}

function clientWith(
  flow: DepositFlow | undefined,
  accountExists = true
): { client: PerpsClient; plugin: Record<string, Mock> } {
  const plugin = {
    bind: vi.fn(),
    projectConfig: vi.fn(() => []),
    accountExists: vi.fn(async () => accountExists),
    ...(flow ? { getDepositFlow: vi.fn(async () => flow) } : {}),
  }
  const client = new PerpsClient({
    integrator: 'test-app',
    apiKey: 'test-key',
    providers: [{ type: 'venue', ...plugin } as unknown as PerpsProviderPlugin],
  })
  return { client, plugin }
}

const plan = (
  client: PerpsClient,
  source: DepositSource,
  overrides: Partial<PlanDepositParams> = {}
) => client.planDeposit({ provider: 'venue', address, source, ...overrides })

describe('PerpsClient.planDeposit', () => {
  describe('setup gate', () => {
    it('returns the venue setup of an Ondo flow without a session', async () => {
      const { client, plugin } = clientWith(flows.ondoSetup)
      await expect(plan(client, sources.arbitrumUsdc)).resolves.toEqual({
        kind: 'setupRequired',
        setup: [ActionType.SIWE_LOGIN, ActionType.CREATE_DEPOSIT_ADDRESS],
      })
      expect(plugin.accountExists).not.toHaveBeenCalled()
    })

    it('throws when the plugin declares no deposit flow', async () => {
      const { client } = clientWith(undefined)
      await expect(plan(client, sources.arbitrumUsdc)).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: "Provider 'venue' declares no deposit flow.",
      })
    })

    it('throws when no plugin is registered for the provider', async () => {
      const client = new PerpsClient({ integrator: 'test-app' })
      await expect(plan(client, sources.arbitrumUsdc)).rejects.toThrow(
        /Provider plugin not registered: 'venue'/
      )
    })
  })

  describe('lifiSwap flow', () => {
    const hyperliquidRoute = route(sources.arbitrumUsdc, HYPERLIQUID_USDC)

    it.each([
      ['with', true],
      ['without', false],
    ])('swaps into Hyperliquid USDC on the recommended route %s an account', async (_, accountExists) => {
      const { routeRequests } = mockLifi([hyperliquidRoute])
      const { client, plugin } = clientWith(flows.hyperliquid, accountExists)
      await expect(plan(client, sources.arbitrumUsdc)).resolves.toEqual({
        kind: 'ready',
        provider: 'venue',
        address,
        flow: flows.hyperliquid,
        createsAccount: !accountExists,
        steps: [{ kind: 'lifiSwap', route: hyperliquidRoute }],
      })
      expect(plugin.accountExists).toHaveBeenCalledWith({ address }, undefined)
      expect(routeRequests).toEqual([
        {
          fromChainId: 42161,
          fromTokenAddress: ARBITRUM_USDC,
          fromAmount: '100000000',
          fromAddress: address,
          toChainId: HYPERLIQUID_USDC.chainId,
          toTokenAddress: HYPERLIQUID_USDC.address,
          toAddress: address,
          options: {
            integrator: 'test-app',
            bridges: { deny: ['polymerStandard'] },
          },
        },
      ])
    })

    it('swaps into Lighter venue USDC for an existing Lighter account', async () => {
      const lighterRoute = route(sources.ethereumUsdc, LIGHTER_USDC)
      mockLifi([lighterRoute])
      const { client } = clientWith(flows.lighterAccount)
      await expect(plan(client, sources.ethereumUsdc)).resolves.toEqual({
        kind: 'ready',
        provider: 'venue',
        address,
        flow: flows.lighterAccount,
        createsAccount: false,
        steps: [{ kind: 'lifiSwap', route: lighterRoute }],
      })
    })

    it('uses the route the caller passes', async () => {
      const { routeRequests } = mockLifi()
      const passed = route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
        id: 'caller-route',
      })
      const { client } = clientWith(flows.hyperliquid)
      await expect(
        plan(client, sources.arbitrumUsdc, { route: passed })
      ).resolves.toMatchObject({
        steps: [{ kind: 'lifiSwap', route: passed }],
      })
      expect(routeRequests).toEqual([])
    })

    it('accepts a caller route whose fromAddress stands in for an absent toAddress', async () => {
      mockLifi()
      const passed = route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
        toAddress: undefined,
      })
      const { client } = clientWith(flows.hyperliquid)
      await expect(
        plan(client, sources.arbitrumUsdc, { route: passed })
      ).resolves.toMatchObject({ steps: [{ kind: 'lifiSwap', route: passed }] })
    })

    it.each([
      ['source chain', { fromChainId: 1 }],
      ['source amount', { fromAmount: '1' }],
      ['source token', { fromToken: token(42161, zeroAddress) }],
      ['destination chain', { toChainId: 1 }],
      [
        'destination token',
        { toToken: token(HYPERLIQUID_USDC.chainId, zeroAddress) },
      ],
      ['recipient', { toAddress: ondoDepositAddress }],
      ['sender', { fromAddress: ondoDepositAddress }],
    ])('rejects a caller route with another %s', async (_, overrides) => {
      mockLifi()
      const { client } = clientWith(flows.hyperliquid)
      await expect(
        plan(client, sources.arbitrumUsdc, {
          route: route(sources.arbitrumUsdc, HYPERLIQUID_USDC, overrides),
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
    })

    it.each([
      ['step', lifiStep('polymerStandard', 'stargate')],
      ['included step', lifiStep('lifi', 'polymerStandard')],
      [
        'step without included steps',
        {
          ...lifiStep('polymerStandard', 'stargate'),
          includedSteps: undefined,
        } as unknown as LiFiStep,
      ],
      [
        'step toolDetails key',
        {
          ...lifiStep('lifi', 'stargate'),
          toolDetails: { key: 'polymerStandard', name: 'Polymer', logoURI: '' },
        },
      ],
    ])('rejects a caller route whose %s uses a denied bridge', async (_, step) => {
      mockLifi()
      const { client } = clientWith(flows.hyperliquid)
      await expect(
        plan(client, sources.arbitrumUsdc, {
          route: route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
            id: 'caller-route',
            steps: [step],
          }),
        })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
        message:
          "Route 'caller-route' uses the denied bridge 'polymerStandard'.",
      })
    })

    it('rejects a caller route whose step names a denied bridge in another case', async () => {
      mockLifi()
      const { client } = clientWith(flows.hyperliquid)
      await expect(
        plan(client, sources.arbitrumUsdc, {
          route: route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
            id: 'caller-route',
            steps: [lifiStep('PolymerStandard', 'stargate')],
          }),
        })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
        message:
          "Route 'caller-route' uses the denied bridge 'PolymerStandard'.",
      })
    })

    it('accepts a caller route without included steps that uses no denied bridge', async () => {
      mockLifi()
      const passed = route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
        steps: [
          { ...lifiStep('stargate', 'stargate'), includedSteps: undefined },
        ] as unknown as LiFiStep[],
      })
      const { client } = clientWith(flows.hyperliquid)
      await expect(
        plan(client, sources.arbitrumUsdc, { route: passed })
      ).resolves.toMatchObject({ steps: [{ kind: 'lifiSwap', route: passed }] })
    })

    it('skips a recommended route that uses a denied bridge', async () => {
      const deniedRoute = route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
        id: 'denied-route',
        steps: [lifiStep('lifi', 'polymerStandard')],
      })
      const allowedRoute = route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
        id: 'allowed-route',
        steps: [lifiStep('stargate', 'stargate')],
      })
      mockLifi([deniedRoute, allowedRoute])
      const { client } = clientWith(flows.hyperliquid)
      await expect(plan(client, sources.arbitrumUsdc)).resolves.toMatchObject({
        steps: [{ kind: 'lifiSwap', route: allowedRoute }],
      })
    })

    it('throws RouteNotFound when every recommended route uses a denied bridge', async () => {
      mockLifi([
        route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
          steps: [lifiStep('polymerStandard', 'stargate')],
        }),
      ])
      const { client } = clientWith(flows.hyperliquid)
      await expect(plan(client, sources.arbitrumUsdc)).rejects.toMatchObject({
        code: PerpsErrorCode.RouteNotFound,
      })
    })

    it('accepts a caller route whose steps use no denied bridge', async () => {
      mockLifi()
      const passed = route(sources.arbitrumUsdc, HYPERLIQUID_USDC, {
        steps: [lifiStep('stargate', 'stargate')],
      })
      const { client } = clientWith(flows.hyperliquid)
      await expect(
        plan(client, sources.arbitrumUsdc, { route: passed })
      ).resolves.toMatchObject({ steps: [{ kind: 'lifiSwap', route: passed }] })
    })

    it('reads LI.FI with the client API key and the default integrator', async () => {
      let headers: Headers | undefined
      let body: { options?: { integrator?: string } } | undefined
      server.use(
        http.post(`${LIFI_API_URL}/advanced/routes`, async ({ request }) => {
          headers = request.headers
          body = (await request.json()) as { options?: { integrator?: string } }
          return HttpResponse.json({ routes: [hyperliquidRoute] })
        })
      )
      const client = new PerpsClient({
        apiKey: 'test-key',
        providers: [
          {
            type: 'venue',
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            accountExists: vi.fn(async () => true),
            getDepositFlow: vi.fn(async () => flows.hyperliquid),
          } as unknown as PerpsProviderPlugin,
        ],
      })
      await expect(plan(client, sources.arbitrumUsdc)).resolves.toMatchObject({
        steps: [{ kind: 'lifiSwap', route: hyperliquidRoute }],
      })
      expect(headers?.get('x-lifi-api-key')).toBe('test-key')
      expect(body?.options).toEqual({
        integrator: 'perps-sdk',
        bridges: { deny: ['polymerStandard'] },
      })
    })

    it('throws RouteNotFound when LI.FI offers no route', async () => {
      mockLifi()
      const { client } = clientWith(flows.hyperliquid)
      await expect(plan(client, sources.arbitrumUsdc)).rejects.toMatchObject({
        code: PerpsErrorCode.RouteNotFound,
      })
    })

    it('routes another source to the Ondo deposit address', async () => {
      const ondoRoute = route(sources.arbitrumUsdc, ETHEREUM_USDC, {
        toAddress: ondoDepositAddress,
      })
      const { routeRequests } = mockLifi([ondoRoute])
      const { client } = clientWith(flows.ondo, false)
      await expect(plan(client, sources.arbitrumUsdc)).resolves.toEqual({
        kind: 'ready',
        provider: 'venue',
        address,
        flow: flows.ondo,
        createsAccount: true,
        steps: [{ kind: 'lifiSwap', route: ondoRoute }],
      })
      expect(routeRequests).toMatchObject([{ toAddress: ondoDepositAddress }])
    })

    it('transfers the destination token itself to the Ondo deposit address', async () => {
      mockLifi()
      mockGasChain(1, {
        suggestion: { amount: '2000000000000000', amountUsd: '4' },
        balance: 2_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.ondo)
      await expect(plan(client, sources.ethereumUsdc)).resolves.toEqual({
        kind: 'ready',
        provider: 'venue',
        address,
        flow: flows.ondo,
        createsAccount: false,
        steps: [
          {
            kind: 'rawTransfer',
            chainId: 1,
            tokenAddress: ETHEREUM_USDC.address,
            amount: '100000000',
            toAddress: ondoDepositAddress,
          },
        ],
      })
    })

    it('refuels on the LI.FI suggestion ahead of the raw transfer', async () => {
      const refuelRoute = route(
        { ...sources.ethereumUsdc, amount: '2400000' },
        ETHEREUM_NATIVE_GAS
      )
      const { routeRequests } = mockLifi([refuelRoute])
      mockGasChain(1, {
        suggestion: { amount: '2000000000000000', amountUsd: '4' },
        balance: 1_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.ondo)
      await expect(plan(client, sources.ethereumUsdc)).resolves.toMatchObject({
        steps: [
          { kind: 'refuel', route: refuelRoute },
          { kind: 'rawTransfer', amount: '100000000' },
        ],
      })
      expect(routeRequests).toEqual([
        {
          fromChainId: 1,
          fromTokenAddress: ETHEREUM_USDC.address,
          fromAmount: '2400000',
          fromAddress: address,
          toChainId: 1,
          toTokenAddress: zeroAddress,
          toAddress: address,
          options: {
            integrator: 'test-app',
            bridges: { deny: ['polymerStandard'] },
          },
        },
      ])
    })

    it('transfers without a gas check on a chain LI.FI cannot source gas on', async () => {
      mockLifi()
      server.use(
        http.get(`${LIFI_API_URL}/gas/suggestion/1`, () =>
          HttpResponse.json({ available: false })
        )
      )
      const { client } = clientWith(flows.ondo)
      await expect(plan(client, sources.ethereumUsdc)).resolves.toMatchObject({
        steps: [{ kind: 'rawTransfer' }],
      })
    })
  })

  describe('input checks', () => {
    it.each([
      [''],
      ['0'],
      ['-1'],
      ['1.5'],
    ])("rejects the source amount '%s'", async (amount) => {
      const { client, plugin } = clientWith(flows.hyperliquid)
      await expect(
        plan(client, { ...sources.arbitrumUsdc, amount })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
      expect(plugin.getDepositFlow).not.toHaveBeenCalled()
    })

    it('rejects a source that is the venue collateral of a lifiSwap flow without a deposit address', async () => {
      const { routeRequests } = mockLifi()
      const { client } = clientWith(flows.hyperliquid)
      await expect(plan(client, sources.hyperliquidUsdc)).rejects.toMatchObject(
        { code: PerpsErrorCode.ValidationError }
      )
      expect(routeRequests).toEqual([])
    })

    it('lets the LI.FI SDK reject a gas chain without an RPC', async () => {
      mockLifi()
      server.use(
        http.get(`${LIFI_API_URL}/chains`, () =>
          HttpResponse.json({
            chains: [
              {
                id: 1,
                key: 'chain-1',
                chainType: 'EVM',
                name: 'Chain 1',
                coin: 'ETH',
                mainnet: true,
                logoURI: '',
                metamask: { rpcUrls: [] },
                nativeToken: token(1, zeroAddress),
              },
            ],
          })
        ),
        http.get(`${LIFI_API_URL}/gas/suggestion/1`, () =>
          HttpResponse.json({ available: false, message: 'none' })
        )
      )
      const { client } = clientWith(flows.lighterPipeline, false)
      await expect(plan(client, sources.ethereumUsdc)).rejects.toThrow(
        'RPC URL not found for chainId: 1'
      )
    })
  })

  describe('venueDepositPipeline flow', () => {
    const suggestion = { amount: '2000000000000000', amountUsd: '4' }

    it('refuels an Extended deposit on the LI.FI suggestion alone', async () => {
      const gasAsset = { chainId: 42161, address: zeroAddress, decimals: 18 }
      const flow = {
        kind: 'venueDepositPipeline',
        chainId: 42161,
        gasAsset,
        collateral: { chainId: 42161, address: ARBITRUM_USDC, decimals: 6 },
        bridgeAction: ActionType.DEPOSIT,
      } satisfies DepositFlow
      const refuelRoute = route(
        { ...sources.arbitrumUsdc, amount: '2400000' },
        gasAsset
      )
      mockLifi([refuelRoute])
      mockGasChain(42161, {
        suggestion,
        balance: 1_000_000_000_000_000n,
        baseFeePerGas: null,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flow)

      await expect(plan(client, sources.arbitrumUsdc)).resolves.toEqual({
        kind: 'ready',
        provider: 'venue',
        address,
        flow,
        createsAccount: false,
        steps: [
          { kind: 'refuel', route: refuelRoute },
          {
            kind: 'venueDeposit',
            chainId: 42161,
            tokenAddress: ARBITRUM_USDC,
            amount: '100000000',
          },
        ],
      })
    })

    // The requirement is the 0.002 ETH suggestion: 344,195 units × (2 × 1 gwei
    // + 2 gwei floor) = 0.00137678 ETH is below it.
    it('plans no refuel when the native source leaves the gas requirement', async () => {
      const fundingRoute = route(sources.ethereumNative, ETHEREUM_USDC)
      const { routeRequests } = mockLifi([fundingRoute])
      mockGasChain(1, {
        suggestion,
        balance: 1_002_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline, false)
      await expect(plan(client, sources.ethereumNative)).resolves.toMatchObject(
        {
          steps: [
            { kind: 'fundingSwap', route: fundingRoute },
            { kind: 'venueDeposit', amount: '99000000' },
          ],
        }
      )
      expect(routeRequests).toMatchObject([
        {
          fromTokenAddress: zeroAddress,
          toTokenAddress: ETHEREUM_USDC.address,
        },
      ])
    })

    it('throws InsufficientBalance when the native source leaves less than the gas requirement', async () => {
      const { routeRequests } = mockLifi()
      mockGasChain(1, {
        suggestion,
        balance: 1_001_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline, false)
      await expect(plan(client, sources.ethereumNative)).rejects.toMatchObject({
        code: PerpsErrorCode.InsufficientBalance,
      })
      expect(routeRequests).toEqual([])
    })

    it('throws InsufficientBalance when the wallet cannot pay the refuel beside the source amount', async () => {
      // The refuel needs 2.4 USDC beside the 100 USDC deposited (see the
      // suggestion case below); the wallet holds 0.000001 USDC less.
      const { routeRequests } = mockLifi()
      mockSourceChain(42161, { token: 102_399_999n })
      mockGasChain(1, {
        suggestion,
        balance: 1_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline, false)
      await expect(plan(client, sources.arbitrumUsdc)).rejects.toMatchObject({
        code: PerpsErrorCode.InsufficientBalance,
      })
      expect(routeRequests).toEqual([])
    })

    // `lighterDepositFlow` gives `lighter` this flow only without an account;
    // `lighter-rh` takes it in both cases, as the Robinhood cases below show.
    it('deposits held Ethereum USDC through the Lighter venue without an account', async () => {
      const accountExists = false
      mockLifi()
      mockGasChain(1, {
        suggestion,
        balance: 2_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline, accountExists)
      await expect(plan(client, sources.ethereumUsdc)).resolves.toEqual({
        kind: 'ready',
        provider: 'venue',
        address,
        flow: flows.lighterPipeline,
        createsAccount: !accountExists,
        steps: [
          {
            kind: 'venueDeposit',
            chainId: 1,
            tokenAddress: ETHEREUM_USDC.address,
            amount: '100000000',
          },
        ],
      })
    })

    it('swaps another source into the collateral and deposits the route minimum', async () => {
      const fundingRoute = route(sources.arbitrumUsdc, ETHEREUM_USDC, {
        toAmountMin: '99123456',
      })
      mockLifi([fundingRoute])
      mockGasChain(1, {
        suggestion,
        balance: 2_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline, false)
      await expect(plan(client, sources.arbitrumUsdc)).resolves.toMatchObject({
        createsAccount: true,
        steps: [
          { kind: 'fundingSwap', route: fundingRoute },
          {
            kind: 'venueDeposit',
            chainId: 1,
            tokenAddress: ETHEREUM_USDC.address,
            amount: '99123456',
          },
        ],
      })
    })

    it('uses the caller route for the funding swap', async () => {
      const { routeRequests } = mockLifi()
      mockGasChain(1, {
        suggestion,
        balance: 2_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const passed = route(sources.arbitrumUsdc, ETHEREUM_USDC, {
        id: 'caller-route',
        toAmountMin: '98000000',
      })
      const { client } = clientWith(flows.lighterPipeline)
      await expect(
        plan(client, sources.arbitrumUsdc, { route: passed })
      ).resolves.toMatchObject({
        steps: [
          { kind: 'fundingSwap', route: passed },
          { kind: 'venueDeposit', amount: '98000000' },
        ],
      })
      expect(routeRequests).toEqual([])
    })

    it('rejects a caller route for the funding swap that uses a denied bridge', async () => {
      mockLifi()
      mockGasChain(1, {
        suggestion,
        balance: 2_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline)
      await expect(
        plan(client, sources.arbitrumUsdc, {
          route: route(sources.arbitrumUsdc, ETHEREUM_USDC, {
            id: 'caller-route',
            steps: [lifiStep('polymerStandard', 'stargate')],
          }),
        })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
        message:
          "Route 'caller-route' uses the denied bridge 'polymerStandard'.",
      })
    })

    it('refuels on the LI.FI suggestion when it covers the declared gas', async () => {
      // 344,195 units × (2 × 1 gwei + 2 gwei floor) = 0.00137678 ETH, below
      // the 0.002 ETH suggestion. The deficit of 0.001 ETH is worth $2 pro
      // rata, plus the 20% margin.
      const refuelRoute = route(
        { ...sources.arbitrumUsdc, amount: '2400000' },
        ETHEREUM_NATIVE_GAS
      )
      const fundingRoute = route(sources.arbitrumUsdc, ETHEREUM_USDC)
      const { routeRequests } = mockLifi([refuelRoute, fundingRoute])
      mockGasChain(1, {
        suggestion,
        balance: 1_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline, false)
      await expect(plan(client, sources.arbitrumUsdc)).resolves.toMatchObject({
        steps: [
          { kind: 'refuel', route: refuelRoute },
          { kind: 'fundingSwap', route: fundingRoute },
          { kind: 'venueDeposit', amount: '99000000' },
        ],
      })
      expect(routeRequests).toMatchObject([
        {
          fromAmount: '2400000',
          toTokenAddress: zeroAddress,
          options: { bridges: { deny: ['polymerStandard'] } },
        },
        {
          fromAmount: '100000000',
          toTokenAddress: ETHEREUM_USDC.address,
          options: { bridges: { deny: ['polymerStandard'] } },
        },
      ])
    })

    it('refuels on the declared gas at the live fees when it exceeds the suggestion', async () => {
      // 344,195 units × (2 × 5 gwei + 2 gwei floor) = 0.00413034 ETH, above
      // the suggestion, valued at the suggestion's $2000/ETH: $8.26068, plus
      // the 20% margin.
      const refuelRoute = route(
        { ...sources.ethereumUsdc, amount: '9912816' },
        ETHEREUM_NATIVE_GAS
      )
      mockLifi([refuelRoute])
      mockGasChain(1, {
        suggestion,
        balance: 0n,
        baseFeePerGas: 5_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline, false)
      await expect(plan(client, sources.ethereumUsdc)).resolves.toMatchObject({
        steps: [
          { kind: 'refuel', route: refuelRoute },
          { kind: 'venueDeposit', amount: '100000000' },
        ],
      })
    })

    it.each([
      ['with', true],
      ['without', false],
    ])('prices the Robinhood gas at the LI.FI native price when LI.FI sources no gas there, %s an account', async (_, accountExists) => {
      // 352,382 units × (2 × 0.1 gwei + 3 gwei) = 0.0011276224 ETH at
      // $2000/ETH: $2.2552448, plus the 20% margin, rounded up to USDG.
      const refuelRoute = route(
        { ...sources.robinhoodUsdg, amount: '2706294' },
        ROBINHOOD_NATIVE_GAS
      )
      mockLifi([refuelRoute])
      mockGasChain(4663, {
        balance: 0n,
        baseFeePerGas: 100_000_000n,
        maxPriorityFeePerGas: 3_000_000_000n,
      })
      const { client } = clientWith(flows.lighterRh, accountExists)
      await expect(plan(client, sources.robinhoodUsdg)).resolves.toEqual({
        kind: 'ready',
        provider: 'venue',
        address,
        flow: flows.lighterRh,
        createsAccount: !accountExists,
        steps: [
          { kind: 'refuel', route: refuelRoute },
          {
            kind: 'venueDeposit',
            chainId: 4663,
            tokenAddress: ROBINHOOD_USDG.address,
            amount: '100000000',
          },
        ],
      })
    })

    it('deposits Robinhood USDG without a refuel when the wallet holds the declared gas', async () => {
      mockLifi()
      mockGasChain(4663, {
        balance: 1_127_622_400_000_000n,
        baseFeePerGas: 100_000_000n,
        maxPriorityFeePerGas: 3_000_000_000n,
      })
      const { client } = clientWith(flows.lighterRh)
      await expect(plan(client, sources.robinhoodUsdg)).resolves.toMatchObject({
        steps: [{ kind: 'venueDeposit', amount: '100000000' }],
      })
    })

    it('throws when the gas chain reports no base fee', async () => {
      mockLifi()
      mockGasChain(1, {
        suggestion,
        balance: 0n,
        baseFeePerGas: null,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline)
      await expect(plan(client, sources.ethereumUsdc)).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: /no base fee/,
      })
    })

    it('throws when the source has no price to value the gas deficit in', async () => {
      mockLifi()
      server.use(
        http.get(`${LIFI_API_URL}/token`, () =>
          HttpResponse.json({
            ...token(1, ETHEREUM_USDC.address),
            priceUSD: '0',
          })
        )
      )
      mockGasChain(1, {
        suggestion,
        balance: 0n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const { client } = clientWith(flows.lighterPipeline)
      await expect(plan(client, sources.ethereumUsdc)).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: 'The gas deficit on chain 1 cannot be valued in USDC.',
      })
    })

    it('forwards the request options to the plugin reads', async () => {
      mockLifi()
      mockGasChain(1, {
        suggestion,
        balance: 2_000_000_000_000_000n,
        baseFeePerGas: 1_000_000_000n,
        maxPriorityFeePerGas: 0n,
      })
      const options = { signal: new AbortController().signal }
      const { client, plugin } = clientWith(flows.lighterPipeline)
      await client.planDeposit(
        { provider: 'venue', address, source: sources.ethereumUsdc },
        options
      )
      expect(plugin.getDepositFlow).toHaveBeenCalledWith({ address }, options)
      expect(plugin.accountExists).toHaveBeenCalledWith({ address }, options)
    })
  })
})
