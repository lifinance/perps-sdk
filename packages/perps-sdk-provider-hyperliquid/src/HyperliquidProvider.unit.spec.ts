import {
  createMemoryStorage,
  createPerpsClient,
  HYPERLIQUID_USDC,
  type PerpsProvider,
  type PerpsProviderPlugin,
  type ProviderGetOrdersParams,
  safeSnapOrderPrice,
} from '@lifi/perps-sdk'
import type {
  Eip712ActionStep,
  PerpsMarket,
  Position,
  SpotMarket,
} from '@lifi/perps-types'
import {
  ActionType,
  MarginMode,
  OrderSide,
  OrderStatus,
  PerpsErrorCode,
  PerpsSigner,
  PositionMarginAdjustment,
  PositionSide,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import type { Account, Address, Hex, WalletClient } from 'viem'
import { createWalletClient, http, recoverTypedDataAddress } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet } from 'viem/chains'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { HL_FRONTEND_OPEN_ORDERS, HL_MARKETS } from '../test/fixtures.js'
import { installInfoFetchMock } from '../test/mockFetch.js'
import {
  HYPE_PERP_MARKET,
  STANDARD_MARKETS,
  STANDARD_PRICES,
  STANDARD_SNAPSHOT,
} from '../test/venueFixtures.js'
import { DEFAULT_HYPERLIQUID_API_URL } from './constants.js'
import { hyperliquidProvider } from './HyperliquidProvider.js'

const ADDRESS = '0x1111111111111111111111111111111111111111'

// Backend asset list the account reads fetch (via core getAssets) for the
// sub-dex fan-out and display fields before issuing the /info calls.
const MARKETS_RESPONSE = {
  markets: [
    {
      providerId: 'hyperliquid',
      id: 'BTC',
      categoryId: 'hyperliquid',
      baseAsset: {
        providerId: 'hyperliquid',
        id: 'BTC',
        displaySymbol: 'BTC',
        logoURI: '',
      },
      quoteAsset: {
        providerId: 'hyperliquid',
        id: 'USDC',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      szDecimals: 5,
      maxLeverage: 50,
      onlyIsolated: false,
      positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
    },
  ],
}

/**
 * Mock fetch that serves the backend `/markets` route and records every other
 * (HL `/info`) request. HL responses are empty — the account read may reject
 * downstream, but the requests are still captured so we can assert their host.
 */
const installSplitMock = () => {
  const infoRequests: string[] = []
  const spy = vi
    .spyOn(globalThis, 'fetch')
    .mockImplementation(async (input, init) => {
      const url = typeof input === 'string' ? input : input.toString()
      if (url.includes('/marketsContext')) {
        return new Response(JSON.stringify({ prices: [] }), { status: 200 })
      }
      if (url.includes('/markets')) {
        return new Response(JSON.stringify(MARKETS_RESPONSE), { status: 200 })
      }
      infoRequests.push(url)
      void init
      return new Response('{}', { status: 200 })
    })
  return { infoRequests, restore: () => spy.mockRestore() }
}

describe('hyperliquidProvider', () => {
  let restore: () => void

  afterEach(() => {
    restore?.()
  })

  it('declares type=hyperliquid', () => {
    expect(hyperliquidProvider().type).toBe('hyperliquid')
  })

  it('exposes no explorer hook — HyperCore assigns its hash at block inclusion, so execute results carry none', () => {
    expect(hyperliquidProvider().resolveExplorerLink).toBeUndefined()
  })

  it('discovers a venue-chain USDC swap regardless of account state', async () => {
    await expect(
      hyperliquidProvider().getDepositFlow?.({ address: ADDRESS })
    ).resolves.toEqual({ kind: 'lifiSwap', destination: HYPERLIQUID_USDC })
  })

  describe('order formatting and liquidation surface', () => {
    const btcMarket: PerpsMarket = MARKETS_RESPONSE.markets[0]
    const perpMarket: PerpsMarket = {
      ...btcMarket,
      szDecimals: 2,
      maxLeverage: 50,
    }
    const spotMarket: SpotMarket = {
      providerId: 'hyperliquid',
      id: '@142',
      categoryId: 'spot',
      baseAsset: {
        providerId: 'hyperliquid',
        id: 'PURR',
        displaySymbol: 'PURR',
        logoURI: '',
      },
      quoteAsset: btcMarket.quoteAsset,
      szDecimals: 2,
    }

    it('snaps prices with the HL 5-sig-fig + decimal-budget rules', () => {
      const provider = hyperliquidProvider()
      // szDecimals 5 => 1 price decimal, then capped to 5 significant figures
      expect(provider.snapOrderPrice(btcMarket, '50000.25')).toBe('50000')
      expect(provider.snapOrderPrice(btcMarket, '1234.5')).toBe('1234.5')
    })

    it('snaps an off-grid price through safeSnapOrderPrice', () => {
      const client = createPerpsClient({
        integrator: 'test',
        apiKey: 'k',
        providers: [hyperliquidProvider()],
      })
      expect(safeSnapOrderPrice(client, btcMarket, '50000.25')).toBe('50000')
    })

    it('grants spot markets the wider 8-decimal budget', () => {
      const provider = hyperliquidProvider()
      // szDecimals 2: perps budget is 4 decimals, spot budget is 6
      expect(provider.snapOrderPrice(perpMarket, '0.00012345')).toBe('0.0001')
      expect(provider.snapOrderPrice(spotMarket, '0.00012345')).toBe('0.000123')
    })

    it('truncates sizes to szDecimals', () => {
      const provider = hyperliquidProvider()
      expect(provider.snapOrderSize(btcMarket, '0.123456')).toBe('0.12345')
    })

    it('lets a modify change the trigger type and takes no market slippage', () => {
      expect(hyperliquidProvider().triggerOrders).toEqual({
        modifyCanChangeType: true,
      })
    })

    it('estimates liquidation with mmr derived from the market maxLeverage', () => {
      const provider = hyperliquidProvider()
      // mmr = 1/(2*50) = 0.01; entry * (1 - 1/leverage) / (1 - mmr)
      const liq = provider.estimateLiquidationPrice(perpMarket, {
        entryPrice: '50000',
        leverage: '10',
        isLong: true,
        marginMode: MarginMode.ISOLATED,
      })
      expect(liq).toBe('45454.5454545454545454545454545454545454545455')
    })

    it('gives no estimate for a cross order', () => {
      const provider = hyperliquidProvider()
      expect(
        provider.estimateLiquidationPrice(perpMarket, {
          entryPrice: '50000',
          leverage: '10',
          isLong: true,
          marginMode: MarginMode.CROSS,
        })
      ).toBeUndefined()
    })

    it('blends an isolated add into the open position on the market', () => {
      const provider = hyperliquidProvider()
      const position: Position = {
        market: perpMarket,
        side: PositionSide.LONG,
        size: '1',
        entryPrice: '45000',
        markPrice: '50000',
        liquidationPrice: '40909.09',
        unrealizedPnl: '5000',
        marginUsed: '9500',
        marginMode: MarginMode.ISOLATED,
      }
      // collateral 4500; equity at 50000 = 4500 + 5000 + 5000 = 14500
      // marginAvail/unit = (14500 − 0.01 × 2 × 50000) / 2 = 6750
      // liq = 50000 − 6750 / 0.99
      expect(
        provider.estimateLiquidationPrice(perpMarket, {
          entryPrice: '50000',
          leverage: '10',
          isLong: true,
          marginMode: MarginMode.ISOLATED,
          size: '1',
          position,
        })
      ).toBe('43181.8181818181818181818181818181818181818182')
    })

    it('throws a ValidationError when it estimates liquidation at zero leverage', () => {
      const provider = hyperliquidProvider()
      expect(() =>
        provider.estimateLiquidationPrice(perpMarket, {
          entryPrice: '50000',
          leverage: '0',
          isLong: true,
          marginMode: MarginMode.ISOLATED,
        })
      ).toThrow('`leverage` must not be zero.')
    })
  })

  it('routes account-level reads through the default api.hyperliquid.xyz base URL', async () => {
    const mock = installSplitMock()
    restore = mock.restore

    const client = createPerpsClient({
      integrator: 'test',
      apiKey: 'k',
      retry: false,
      providers: [hyperliquidProvider()],
    })

    await client
      .getProvider('hyperliquid')!
      .getAccount({ address: ADDRESS })
      .catch(() => undefined)

    expect(mock.infoRequests.length).toBeGreaterThan(0)
    for (const url of mock.infoRequests) {
      expect(url.startsWith(`${DEFAULT_HYPERLIQUID_API_URL}/info`)).toBe(true)
    }
  })

  it('honours a custom apiUrl for account-level reads', async () => {
    const customUrl = 'https://api.hyperliquid-testnet.xyz'
    const mock = installSplitMock()
    restore = mock.restore

    const client = createPerpsClient({
      integrator: 'test',
      apiKey: 'k',
      retry: false,
      providers: [hyperliquidProvider({ apiUrl: customUrl })],
    })

    await client
      .getProvider('hyperliquid')!
      .getAccount({ address: ADDRESS })
      .catch(() => undefined)

    expect(mock.infoRequests.length).toBeGreaterThan(0)
    for (const url of mock.infoRequests) {
      expect(url.startsWith(`${customUrl}/info`)).toBe(true)
    }
  })

  describe('account access', () => {
    const reads: {
      name: string
      run: (provider: PerpsProvider) => Promise<unknown>
    }[] = [
      {
        name: 'getAccount',
        run: (provider) => provider.getAccount({ address: ADDRESS }),
      },
      {
        name: 'getWithdrawableBalances',
        run: (provider) =>
          provider.getWithdrawableBalances!({ address: ADDRESS }),
      },
      {
        name: 'getPositions',
        run: (provider) => provider.getPositions({ address: ADDRESS }),
      },
      {
        name: 'getMarketSettings',
        run: (provider) =>
          provider.getMarketSettings({
            address: ADDRESS,
            market: { marketId: 'BTC', categoryId: 'hyperliquid' },
          }),
      },
      {
        name: 'getAvailableToTrade',
        run: (provider) =>
          provider.getAvailableToTrade!({
            address: ADDRESS,
            marketId: 'BTC',
          }),
      },
      {
        name: 'getOrders',
        run: (provider) => provider.getOrders({ address: ADDRESS }),
      },
      {
        name: 'getOrders with an empty status filter',
        run: (provider) =>
          provider.getOrders({ address: ADDRESS, statuses: [] }),
      },
      {
        name: 'getOrder',
        run: (provider) => provider.getOrder({ address: ADDRESS, id: '1' }),
      },
      {
        name: 'getFills',
        run: (provider) => provider.getFills({ address: ADDRESS }),
      },
      {
        name: 'getActivity',
        run: (provider) => provider.getActivity({ address: ADDRESS }),
      },
      {
        name: 'getPortfolioHistory',
        run: (provider) =>
          provider.getPortfolioHistory!({
            address: ADDRESS,
            range: '24h',
          }),
      },
    ]

    it.each(
      reads
    )('$name throws AccountNotFound before reading account data', async ({
      run,
    }) => {
      const mock = installInfoFetchMock(
        {
          preTransferCheck: { userExists: false, fee: '1.0' },
        },
        MARKETS_RESPONSE.markets
      )
      restore = mock.restore
      const client = createPerpsClient({
        integrator: 'test',
        apiKey: 'k',
        retry: false,
        providers: [hyperliquidProvider()],
      })

      await expect(
        run(client.getProvider('hyperliquid')!)
      ).rejects.toMatchObject({
        code: PerpsErrorCode.AccountNotFound,
        tool: 'hyperliquid',
      })
      expect(mock.requests.map(({ body }) => body.type)).toEqual([
        'preTransferCheck',
      ])
    })

    it('does not classify a malformed account status as AccountNotFound', async () => {
      const mock = installInfoFetchMock({
        preTransferCheck: { userExists: 'false', fee: '0.0' },
      })
      restore = mock.restore
      const client = createPerpsClient({
        integrator: 'test',
        apiKey: 'k',
        retry: false,
        providers: [hyperliquidProvider()],
      })

      await expect(
        client.getProvider('hyperliquid')!.getPositions({ address: ADDRESS })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.ThirdPartyError,
        tool: 'hyperliquid',
      })
    })
  })

  describe('agent session ownership', () => {
    const eip712Step = (): Eip712ActionStep => ({
      action: ActionType.PLACE_ORDER,
      typedData: {
        domain: { name: 'HL', chainId: 1 },
        types: { Agent: [{ name: 'who', type: 'address' }] },
        primaryType: 'Agent',
        message: { who: '0x0000000000000000000000000000000000000000' },
      },
    })

    it('resolveActionRequest provisions APPROVE_AGENT and injects the agent address as a param', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })

      const contribution = await provider.resolveActionRequest!(
        ActionType.APPROVE_AGENT,
        ADDRESS,
        PerpsSigner.USER
      )
      // APPROVE_AGENT is user-signed: agent rides as a param, not signerAddress.
      expect(contribution.signerAddress).toBeUndefined()
      const agentAddress = contribution.params?.agentAddress as string
      expect(agentAddress).toMatch(/^0x[a-fA-F0-9]{40}$/)

      // The provisioned agent is stable and surfaced via the lifecycle methods.
      expect(await provider.getAgentAddress(ADDRESS)).toBe(agentAddress)
      expect(await provider.hasAgent(ADDRESS)).toBe(true)

      // An agent-signed action carries the same agent as signerAddress, and
      // the leverage params of the caller gain no venue IMF.
      const place = await provider.resolveActionRequest!(
        ActionType.PLACE_ORDER,
        ADDRESS,
        PerpsSigner.SDK,
        {
          market: { marketId: 'ETH', categoryId: 'hyperliquid' },
          side: OrderSide.BUY,
          size: '1',
          leverage: 15,
        }
      )
      expect(place).toEqual({ signerAddress: agentAddress })
      await expect(
        provider.resolveActionRequest!(
          ActionType.UPDATE_LEVERAGE,
          ADDRESS,
          PerpsSigner.SDK,
          {
            market: { marketId: 'ETH', categoryId: 'hyperliquid' },
            leverage: 15,
            marginMode: MarginMode.CROSS,
          }
        )
      ).resolves.toEqual({ signerAddress: agentAddress })
    })

    it('resolveActionRequest throws for an agent-signed action when no agent exists', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })
      await expect(
        provider.resolveActionRequest!(
          ActionType.PLACE_ORDER,
          ADDRESS,
          PerpsSigner.SDK
        )
      ).rejects.toThrow()
    })

    it('resolveActionRequest targets REVOKE_SESSION_AGENT at the stored agent address and provisions nothing', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })
      const { params } = await provider.resolveActionRequest!(
        ActionType.APPROVE_AGENT,
        ADDRESS,
        PerpsSigner.USER
      )
      const stored = params?.agentAddress

      await expect(
        provider.resolveActionRequest!(
          ActionType.REVOKE_SESSION_AGENT,
          ADDRESS,
          PerpsSigner.USER
        )
      ).resolves.toEqual({ params: { agentAddress: stored } })
      expect(await provider.getAgentAddress(ADDRESS)).toBe(stored)
    })

    it('rejects REVOKE_SESSION_AGENT with nothing to revoke when no agent is stored, and provisions none', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })

      await expect(
        provider.resolveActionRequest!(
          ActionType.REVOKE_SESSION_AGENT,
          ADDRESS,
          PerpsSigner.USER
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringMatching(/^Nothing to revoke/),
      })
      expect(await provider.hasAgent(ADDRESS)).toBe(false)
    })

    it('clears the stored agent only once a REVOKE_SESSION_AGENT result succeeds', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })
      await provider.resolveActionRequest!(
        ActionType.APPROVE_AGENT,
        ADDRESS,
        PerpsSigner.USER
      )

      await provider.onExecuteResults!(ADDRESS, [
        {
          action: ActionType.REVOKE_SESSION_AGENT,
          status: UserActionStatus.Failed,
          error: 'x',
        },
        { action: ActionType.REVOKE_AGENT, status: UserActionStatus.Accepted },
      ])
      expect(await provider.hasAgent(ADDRESS)).toBe(true)

      await provider.onExecuteResults!(ADDRESS, [
        {
          action: ActionType.REVOKE_SESSION_AGENT,
          status: UserActionStatus.Submitted,
        },
      ])
      expect(await provider.hasAgent(ADDRESS)).toBe(false)
    })

    it('keeps the stored agent when a REVOKE_SESSION_AGENT result is indeterminate or unproven', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })
      await provider.resolveActionRequest!(
        ActionType.APPROVE_AGENT,
        ADDRESS,
        PerpsSigner.USER
      )

      await provider.onExecuteResults!(ADDRESS, [
        {
          action: ActionType.REVOKE_SESSION_AGENT,
          status: UserActionStatus.Indeterminate,
          error: 'timeout',
        },
      ])
      expect(await provider.hasAgent(ADDRESS)).toBe(true)

      await provider.onExecuteResults!(ADDRESS, [
        {
          action: ActionType.REVOKE_SESSION_AGENT,
          status: UserActionStatus.Failed,
          error: 'no proof',
        },
      ])
      expect(await provider.hasAgent(ADDRESS)).toBe(true)

      await provider.onExecuteResults!(ADDRESS, [
        {
          action: ActionType.REVOKE_SESSION_AGENT,
          status: UserActionStatus.Accepted,
        },
      ])
      expect(await provider.hasAgent(ADDRESS)).toBe(false)
    })

    it('signs REVOKE_SESSION_AGENT with the user wallet, never the session agent, like REVOKE_AGENT', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })
      const { params } = await provider.resolveActionRequest!(
        ActionType.APPROVE_AGENT,
        ADDRESS,
        PerpsSigner.USER
      )
      const agentAddress = params?.agentAddress as string
      const userAccount = privateKeyToAccount(`0x${'22'.repeat(32)}` as Hex)
      const userWallet = createWalletClient({
        account: userAccount,
        chain: mainnet,
        transport: http(),
      }) as WalletClient<never, never, Account>
      // The backend's approveAgent typed data naming the agent it revokes.
      const revokeStep = (action: ActionType): Eip712ActionStep => ({
        action,
        typedData: {
          domain: { name: 'HyperliquidSignTransaction', chainId: 42161 },
          types: {
            'HyperliquidTransaction:ApproveAgent': [
              { name: 'agentAddress', type: 'address' },
              { name: 'agentName', type: 'string' },
            ],
          },
          primaryType: 'HyperliquidTransaction:ApproveAgent',
          message: {
            agentAddress: '0x0000000000000000000000000000000000000000',
            agentName: 'session valid_until 1800000000000',
          },
        },
      })

      for (const action of [
        ActionType.REVOKE_AGENT,
        ActionType.REVOKE_SESSION_AGENT,
      ]) {
        const step = revokeStep(action)
        const {
          signed: [signed],
          executed,
        } = await provider.signActions!(SigningMethod.EIP712, [step], ADDRESS, {
          signer: PerpsSigner.USER,
          userWallet,
        })
        expect(executed).toEqual([])
        if (!('signature' in signed)) {
          throw new Error('expected an EIP-712 signed step')
        }
        const recovered = await recoverTypedDataAddress({
          ...step.typedData,
          signature: signed.signature,
        } as Parameters<typeof recoverTypedDataAddress>[0])
        expect(recovered).toBe(userAccount.address)
        expect(recovered).not.toBe(agentAddress)
      }
    })

    it('rotates the local agent when the matching remote extra-agent is expired', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })
      createPerpsClient({
        integrator: 'test',
        apiKey: 'k',
        retry: false,
        providers: [provider],
      })

      const first = await provider.resolveActionRequest!(
        ActionType.APPROVE_AGENT,
        ADDRESS,
        PerpsSigner.USER
      )
      const firstAgent = first.params?.agentAddress as string

      const expiredAgents = [
        { address: firstAgent, validUntil: Date.now() - 60_000 },
      ]
      const spy = vi
        .spyOn(globalThis, 'fetch')
        .mockImplementation(async (_input, init) => {
          const body = JSON.parse((init?.body as string) ?? '{}') as Record<
            string,
            unknown
          >
          if (body.type === 'extraAgents') {
            return new Response(JSON.stringify(expiredAgents), { status: 200 })
          }
          return new Response('[]', { status: 200 })
        })
      restore = () => spy.mockRestore()

      const second = await provider.resolveActionRequest!(
        ActionType.APPROVE_AGENT,
        ADDRESS,
        PerpsSigner.USER
      )
      const secondAgent = second.params?.agentAddress as string

      expect(spy).toHaveBeenCalled()
      expect(secondAgent).not.toBe(firstAgent)
      expect(await provider.getAgentAddress(ADDRESS)).toBe(secondAgent)
    })

    it('signActions signs the EIP712 agent arm and removeAgent revokes it', async () => {
      const provider = hyperliquidProvider({ storage: createMemoryStorage() })
      // Provision the agent via the user-signed APPROVE_AGENT path.
      await provider.resolveActionRequest!(
        ActionType.APPROVE_AGENT,
        ADDRESS,
        PerpsSigner.USER
      )

      const {
        signed: [signed],
      } = await provider.signActions!(
        SigningMethod.EIP712,
        [eip712Step()],
        ADDRESS,
        { signer: PerpsSigner.SDK }
      )
      expect(signed.action).toBe(ActionType.PLACE_ORDER)
      expect('signature' in signed && signed.signature).toMatch(
        /^0x[0-9a-f]+$/i
      )

      await provider.removeAgent(ADDRESS)
      expect(await provider.hasAgent(ADDRESS)).toBe(false)
    })
  })
})

describe('hyperliquidProvider — per-user reads without setup', () => {
  let restore: (() => void) | undefined
  afterEach(() => restore?.())

  const address = STANDARD_SNAPSHOT.address as Address
  const hypeMarket = {
    marketId: HYPE_PERP_MARKET.id,
    categoryId: HYPE_PERP_MARKET.categoryId,
  }

  it.each<[string, (p: PerpsProviderPlugin) => Promise<unknown>]>([
    ['getPositions', (p) => p.getPositions({ address })],
    ['getOrders', (p) => p.getOrders({ address })],
    ['getFills', (p) => p.getFills({ address })],
    ['getActivity', (p) => p.getActivity({ address })],
    [
      'getPortfolioHistory',
      (p) => p.getPortfolioHistory!({ address, range: '7d' }),
    ],
    ['getWithdrawableBalances', (p) => p.getWithdrawableBalances!({ address })],
    [
      'getAvailableToTrade',
      (p) => p.getAvailableToTrade!({ address, marketId: HYPE_PERP_MARKET.id }),
    ],
    [
      'getMarketSettings',
      (p) => p.getMarketSettings({ address, market: hypeMarket }),
    ],
  ])('%s resolves from public info reads with no stored agent', async (_read, call) => {
    const installed = installInfoFetchMock(
      {
        preTransferCheck: { userExists: true, fee: '0.0' },
        clearinghouseState: STANDARD_SNAPSHOT.clearinghouseState,
        spotClearinghouseState: STANDARD_SNAPSHOT.spotClearinghouseState,
        activeAssetData: STANDARD_SNAPSHOT.activeAssetData.HYPE,
        userAbstraction: STANDARD_SNAPSHOT.userAbstraction,
        frontendOpenOrders: [],
        historicalOrders: [],
        twapHistory: [],
        userTwapSliceFills: [],
        userFills: [],
        userFillsByTime: [],
        userFunding: [],
        userNonFundingLedgerUpdates: [],
        portfolio: [
          ['week', { accountValueHistory: [], pnlHistory: [], vlm: '0.0' }],
          ['perpWeek', { accountValueHistory: [], pnlHistory: [], vlm: '0.0' }],
        ],
      },
      STANDARD_MARKETS,
      STANDARD_PRICES
    )
    restore = installed.restore
    const provider = hyperliquidProvider({ storage: createMemoryStorage() })
    createPerpsClient({
      integrator: 'test',
      apiKey: 'k',
      retry: false,
      providers: [provider],
    })

    await expect(provider.hasAgent(address)).resolves.toBe(false)
    await expect(call(provider)).resolves.not.toBeUndefined()
    expect(installed.requests.map(({ url }) => new URL(url).pathname)).toEqual(
      installed.requests.map(() => '/info')
    )
  })
})

describe('hyperliquidProvider — getOrders paging', () => {
  let restore: (() => void) | undefined
  afterEach(() => restore?.())

  it('forwards the cursor, so the second page continues after the first', async () => {
    const historicalOrders = [3, 2, 1].map((oid) => ({
      order: {
        ...HL_FRONTEND_OPEN_ORDERS[0],
        oid,
        sz: '0',
        timestamp: 1_775_000_000_000 + oid,
      },
      status: 'filled',
      statusTimestamp: 1_775_000_000_000 + oid,
    }))
    const installed = installInfoFetchMock(
      { historicalOrders, twapHistory: [] },
      HL_MARKETS
    )
    restore = installed.restore
    const provider = hyperliquidProvider({ storage: createMemoryStorage() })
    createPerpsClient({
      integrator: 'test',
      apiKey: 'k',
      retry: false,
      providers: [provider],
    })
    const params: ProviderGetOrdersParams = {
      address: ADDRESS,
      statuses: [OrderStatus.FILLED],
      limit: 2,
    }

    const first = await provider.getOrders(params)
    const second = await provider.getOrders({
      ...params,
      cursor: first.pagination.cursor,
    })

    expect(
      [first, second].map(({ orders }) => orders.map((o) => o.orderId))
    ).toEqual([['3', '2'], ['1']])
    expect(second.pagination).toEqual({ limit: 2, hasMore: false })
  })
})

describe('Hyperliquid leverage comparison', () => {
  it.each([
    ['15', '15.00', true],
    ['15', '14.99', false],
    ['1.0000000000000001', '1', false],
  ])('compares %sx with %sx exactly', (requested, reported, expected) => {
    expect(
      hyperliquidProvider().isLeverageEqual(requested, {
        marginMode: MarginMode.CROSS,
        leverage: reported,
      })
    ).toBe(expected)
  })

  it.each([
    '0',
    '-1',
    '',
    'NaN',
    '1e1',
  ])('rejects invalid leverage %j on either side', (value) => {
    const provider = hyperliquidProvider()
    const error = expect.objectContaining({
      code: PerpsErrorCode.ValidationError,
    })
    expect(() =>
      provider.isLeverageEqual(value, {
        marginMode: MarginMode.CROSS,
        leverage: '15',
      })
    ).toThrow(error)
    expect(() =>
      provider.isLeverageEqual('15', {
        marginMode: MarginMode.CROSS,
        leverage: value,
      })
    ).toThrow(error)
  })
})
