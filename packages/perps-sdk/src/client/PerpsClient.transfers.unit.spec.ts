import {
  ActionType,
  type Asset,
  type CreateActionRequest,
  type CreateActionResponse,
  type Eip712SignedActionStep,
  type ExecuteActionRequest,
  type ExecuteActionResponse,
  OrderSide,
  OrderType,
  PerpsErrorCode,
  UserActionStatus,
  WithdrawalType,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { createWalletClient, custom, type Hex, http as viemHttp } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet } from 'viem/chains'
import { describe, expect, it, vi } from 'vitest'
import { createTestAgentProvider } from '../../test/agentProvider.js'
import {
  mockCreateWithdrawalResponse,
  mockSubmitWithdrawalResponse,
  server,
} from '../../test/handlers.js'
import {
  client,
  MARKET,
  provider,
  userAddress,
} from '../../test/PerpsClientFixtures.js'
import { PerpsError } from '../errors/PerpsError.js'
import type { PerpsProviderPlugin } from '../types/provider.js'
import type {
  ProviderWithdrawableBalance,
  WithdrawalSourceTypes,
} from '../types/withdrawal.js'
import { DEFAULT_API_URL } from './createPerpsClient.js'
import { PerpsClient } from './PerpsClient.js'

describe('PerpsClient', () => {
  describe('withdraw — descriptor-driven user-wallet signing', () => {
    const BASE_URL = DEFAULT_API_URL
    const userPrivateKey = `0x${'11'.repeat(32)}` as Hex
    const account = privateKeyToAccount(userPrivateKey)

    it('signs with the configured WalletClient and posts with signerAddress=user', async () => {
      const signer = createWalletClient({
        account,
        chain: mainnet,
        transport: viemHttp(),
      })

      const withdrawClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [createTestAgentProvider({ type: provider })],
      })
      withdrawClient.setUserWallet(signer)

      let capturedRequest: ExecuteActionRequest | undefined

      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json(mockCreateWithdrawalResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          capturedRequest = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json(mockSubmitWithdrawalResponse)
        })
      )

      const result = await withdrawClient.withdraw({
        provider,
        address: account.address,
        withdrawal: { destination: account.address, amount: '10' },
      })

      expect(result.results[0].status).toBe(UserActionStatus.Submitted)
      expect(capturedRequest).toBeDefined()
      expect(capturedRequest!.action).toBe(ActionType.WITHDRAWAL)
      expect(capturedRequest!.signerAddress).toBe(account.address)
      expect(
        (capturedRequest!.actions[0] as Eip712SignedActionStep).signature
      ).toMatch(/^0x[0-9a-f]+$/i)
    })

    it('throws a clear error when no user wallet is configured', async () => {
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json(mockCreateWithdrawalResponse)
        )
      )

      await expect(
        client.withdraw({
          provider,
          address: userAddress,
          withdrawal: { destination: userAddress, amount: '10' },
        })
      ).rejects.toThrow(/userWallet/i)
    })
  })

  // ---------------------------------------------------------------------------
  // getWithdrawFlow — optional plugin method, undefined when unimplemented
  // ---------------------------------------------------------------------------

  describe('getWithdrawFlow', () => {
    const flow = { kind: 'ready', destination: userAddress } as const

    const clientWith = (plugin: Record<string, unknown>): PerpsClient =>
      new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: 'hyperliquid',
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })

    it('delegates to the plugin with the address and returns its flow', async () => {
      const getWithdrawFlow = vi.fn(async () => flow)
      await expect(
        clientWith({ getWithdrawFlow }).getWithdrawFlow({
          provider,
          address: userAddress,
        })
      ).resolves.toEqual(flow)
      expect(getWithdrawFlow).toHaveBeenCalledWith(
        { address: userAddress },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      const getWithdrawFlow = vi.fn(async () => flow)
      const options = {
        signal: new AbortController().signal,
      }
      await clientWith({ getWithdrawFlow }).getWithdrawFlow(
        { provider, address: userAddress },
        options
      )
      expect(getWithdrawFlow).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('resolves undefined when the plugin does not implement discovery', async () => {
      await expect(
        clientWith({}).getWithdrawFlow({ provider, address: userAddress })
      ).resolves.toBeUndefined()
    })
  })

  // ---------------------------------------------------------------------------
  // getWithdrawableBalances — provider category split joined with core asset metadata
  // ---------------------------------------------------------------------------

  describe('getWithdrawableBalances', () => {
    // Per-asset precision and minimums as live
    // `GET https://mainnet.zklighter.elliot.ai/api/v1/assetDetails` reports them.
    const ASSETS: Asset[] = [
      {
        providerId: provider,
        id: '1',
        displaySymbol: 'ETH',
        logoURI: '',
        decimals: 8,
        l1Decimals: 18,
        l1Address: '0x0000000000000000000000000000000000000000',
        minWithdrawalAmount: '0.00100000',
      },
      {
        providerId: provider,
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
        decimals: 6,
        l1Decimals: 6,
        l1Address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        minWithdrawalAmount: '1.000000',
      },
      { providerId: provider, id: '9', displaySymbol: 'LDO', logoURI: '' },
    ]

    const clientWith = (
      plugin: Record<string, unknown>,
      assets: Asset[] = ASSETS
    ): PerpsClient => {
      server.use(
        http.get(`${DEFAULT_API_URL}/assets`, () =>
          HttpResponse.json({ assets })
        )
      )
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })
    }

    const withRows = (rows: ProviderWithdrawableBalance[]) => ({
      getWithdrawableBalances: vi.fn(async () => rows),
    })

    it('joins core asset metadata onto every actionable row', async () => {
      const plugin = withRows([
        {
          assetId: '1',
          categoryId: 'spot',
          available: '0.00609091',
          max: '0.00609091',
        },
        {
          assetId: '3',
          categoryId: 'spot',
          available: '10.9886',
          max: '10.9886',
        },
        {
          assetId: '3',
          categoryId: 'perps',
          available: '11.009697536',
          max: '11.009697536',
        },
      ])
      await expect(
        clientWith(plugin).getWithdrawableBalances({
          provider,
          address: userAddress,
        })
      ).resolves.toEqual([
        {
          asset: ASSETS[0],
          categoryId: 'spot',
          available: '0.00609091',
          max: '0.00609091',
        },
        {
          asset: ASSETS[1],
          categoryId: 'spot',
          available: '10.9886',
          max: '10.9886',
        },
        {
          asset: ASSETS[1],
          categoryId: 'perps',
          available: '11.009697536',
          max: '11.009697536',
        },
      ])
      expect(plugin.getWithdrawableBalances).toHaveBeenCalledWith(
        { address: userAddress },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      const plugin = withRows([
        {
          assetId: '3',
          categoryId: 'perps',
          available: '10.9886',
          max: '10.9886',
        },
      ])
      const options = {
        signal: new AbortController().signal,
      }
      await clientWith(plugin).getWithdrawableBalances(
        { provider, address: userAddress },
        options
      )
      expect(plugin.getWithdrawableBalances).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('propagates a plugin read that throws', async () => {
      const plugin = {
        getWithdrawableBalances: vi.fn(async () => {
          throw new PerpsError(PerpsErrorCode.AccountNotFound, 'no account')
        }),
      }
      await expect(
        clientWith(plugin).getWithdrawableBalances({
          provider,
          address: userAddress,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
    })

    it('carries the provider withdrawal fee onto the row, and no fee key where the provider sets none', async () => {
      const plugin = withRows([
        {
          assetId: '3',
          categoryId: 'perps',
          available: '11',
          max: '11',
          withdrawalFee: '1',
        },
        { assetId: '3', categoryId: 'spot', available: '5', max: '5' },
      ])
      const rows = await clientWith(plugin).getWithdrawableBalances({
        provider,
        address: userAddress,
      })
      expect(rows).toEqual([
        {
          asset: ASSETS[1],
          categoryId: 'perps',
          available: '11',
          max: '11',
          withdrawalFee: '1',
        },
        { asset: ASSETS[1], categoryId: 'spot', available: '5', max: '5' },
      ])
      expect(rows?.[1]).not.toHaveProperty('withdrawalFee')
    })

    it.each([
      [true, '11'],
      [false, '10'],
    ] as const)('carries the provider isFeeDeducted %s and its max %s onto the row unchanged', async (isFeeDeducted, max) => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '3',
              categoryId: 'perps',
              available: '11',
              max,
              withdrawalFee: '1',
              isFeeDeducted,
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: ASSETS[1],
          categoryId: 'perps',
          available: '11',
          max,
          withdrawalFee: '1',
          isFeeDeducted,
        },
      ])
    })

    it('sets no isFeeDeducted key where the provider sets none', async () => {
      const rows = await clientWith(
        withRows([
          {
            assetId: '3',
            categoryId: 'perps',
            available: '11',
            max: '11',
            withdrawalFee: '1',
          },
          { assetId: '3', categoryId: 'spot', available: '5', max: '5' },
        ])
      ).getWithdrawableBalances({ provider, address: userAddress })
      expect(rows).toHaveLength(2)
      for (const row of rows ?? []) {
        expect(row).not.toHaveProperty('isFeeDeducted')
      }
    })

    it('drops isFeeDeducted from a row without a fee', async () => {
      const rows = await clientWith(
        withRows([
          {
            assetId: '3',
            categoryId: 'perps',
            available: '11',
            max: '11',
            isFeeDeducted: false,
          },
        ])
      ).getWithdrawableBalances({ provider, address: userAddress })
      expect(rows).toEqual([
        { asset: ASSETS[1], categoryId: 'perps', available: '11', max: '11' },
      ])
    })

    it('carries a zero withdrawal fee onto the row', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '3',
              categoryId: 'perps',
              available: '11',
              max: '11',
              withdrawalFee: '0',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: ASSETS[1],
          categoryId: 'perps',
          available: '11',
          max: '11',
          withdrawalFee: '0',
        },
      ])
    })

    it.each([
      '-1',
      'not-a-decimal',
    ])('rejects a row whose withdrawal fee is %s', async (withdrawalFee) => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '3',
              categoryId: 'perps',
              available: '11',
              max: '11',
              withdrawalFee,
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: `Provider '${provider}' row for asset '3' has a \`withdrawalFee\` that is not a non-negative decimal: '${withdrawalFee}'.`,
      })
    })

    it('excludes rows below the asset minimum', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '1',
              categoryId: 'spot',
              available: '0.000040752',
              max: '0.000040752',
            },
            {
              assetId: '3',
              categoryId: 'spot',
              available: '0.008924170612',
              max: '0.008924170612',
            },
            {
              assetId: '3',
              categoryId: 'perps',
              available: '0.003226339915',
              max: '0.003226339915',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([])
    })

    it('identifies malformed minimum metadata by asset and field', async () => {
      const assets = [
        { ...ASSETS[0], minWithdrawalAmount: 'not-a-decimal' },
        ...ASSETS.slice(1),
      ]
      await expect(
        clientWith(
          withRows([
            {
              assetId: '1',
              categoryId: 'spot',
              available: '0.00609091',
              max: '0.00609091',
            },
          ]),
          assets
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message:
          "Asset '1' field `minWithdrawalAmount` is not a valid decimal.",
      })
    })

    it('keeps a row sitting exactly on the asset minimum', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '1',
              categoryId: 'spot',
              available: '0.001',
              max: '0.001',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: ASSETS[0],
          categoryId: 'spot',
          available: '0.001',
          max: '0.001',
        },
      ])
    })

    it('keeps rows for an asset that publishes no minimum', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '9',
              categoryId: 'spot',
              available: '0.05153',
              max: '0.05153',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: ASSETS[2],
          categoryId: 'spot',
          available: '0.05153',
          max: '0.05153',
        },
      ])
    })

    it('omits a row whose asset the provider registry does not carry', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '2',
              categoryId: 'spot',
              available: '6.00005017',
              max: '6.00005017',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([])
    })

    it('applies the venue minimum to the recorded Hyperliquid unified rows', async () => {
      const hyperliquidAssets: Asset[] = [
        {
          providerId: provider,
          id: '0',
          displaySymbol: 'USDC',
          logoURI: '',
          decimals: 8,
          l1Decimals: 6,
          l1Address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
          minWithdrawalAmount: '2',
        },
        {
          providerId: provider,
          id: '73',
          displaySymbol: 'BRIDGE',
          logoURI: '',
        },
        { providerId: provider, id: '150', displaySymbol: 'HYPE', logoURI: '' },
      ]
      await expect(
        clientWith(
          withRows([
            {
              assetId: '0',
              categoryId: 'spot',
              available: '102.54975228',
              max: '102.54975228',
            },
            {
              assetId: '73',
              categoryId: 'spot',
              available: '6.15',
              max: '6.15',
            },
            {
              assetId: '150',
              categoryId: 'spot',
              available: '2.10613124',
              max: '2.10613124',
            },
            {
              assetId: '339',
              categoryId: 'spot',
              available: '40.230704',
              max: '40.230704',
            },
            {
              assetId: '0',
              categoryId: 'perps',
              available: '0.6975',
              max: '0.6975',
            },
          ]),
          hyperliquidAssets
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: hyperliquidAssets[0],
          categoryId: 'spot',
          available: '102.54975228',
          max: '102.54975228',
        },
        {
          asset: hyperliquidAssets[1],
          categoryId: 'spot',
          available: '6.15',
          max: '6.15',
        },
        {
          asset: hyperliquidAssets[2],
          categoryId: 'spot',
          available: '2.10613124',
          max: '2.10613124',
        },
      ])
    })

    it('resolves undefined when the plugin declares no withdrawable read', async () => {
      await expect(
        clientWith({}).getWithdrawableBalances({
          provider,
          address: userAddress,
        })
      ).resolves.toBeUndefined()
    })
  })

  describe('getWithdrawalTypes', () => {
    const USDC: Asset = {
      providerId: provider,
      id: '3',
      displaySymbol: 'USDC',
      logoURI: '',
      decimals: 6,
      l1Decimals: 6,
      l1Address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      minWithdrawalAmount: '1.000000',
    }

    const pluginWith = (
      plugin: Record<string, unknown>,
      assets: Asset[] = [USDC]
    ): PerpsClient => {
      server.use(
        http.get(`${DEFAULT_API_URL}/assets`, () =>
          HttpResponse.json({ assets })
        )
      )
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })
    }

    const standardAndFast = (fastMax: string): WithdrawalSourceTypes[] => [
      {
        source: { categoryId: 'perps', asset: { id: '3' } },
        options: [
          {
            type: WithdrawalType.STANDARD,
            max: '11.009697',
            withdrawalOptions: { mode: 'standard' },
          },
          {
            type: WithdrawalType.FAST,
            max: fastMax,
            withdrawalOptions: { mode: 'fast', toAccountIndex: 7, fee: 3 },
          },
        ],
      },
    ]

    const typesFor = (
      rows: WithdrawalSourceTypes[],
      assets?: Asset[]
    ): Promise<WithdrawalSourceTypes[] | undefined> =>
      pluginWith(
        { getWithdrawalTypes: vi.fn(async () => rows) },
        assets
      ).getWithdrawalTypes({ provider, address: userAddress })

    it('removes an option whose max is below the asset minimum', async () => {
      const rows = standardAndFast('0.134502')
      await expect(typesFor(rows)).resolves.toEqual([
        { source: rows[0]?.source, options: [rows[0]?.options[0]] },
      ])
    })

    it('keeps every option whose max is at or above the asset minimum', async () => {
      await expect(typesFor(standardAndFast('25'))).resolves.toEqual(
        standardAndFast('25')
      )
      await expect(typesFor(standardAndFast('1'))).resolves.toEqual(
        standardAndFast('1')
      )
    })

    it('keeps the options when the asset has no minimum', async () => {
      const { minWithdrawalAmount: _, ...noMinimum } = USDC
      await expect(
        typesFor(standardAndFast('0.134502'), [noMinimum])
      ).resolves.toEqual(standardAndFast('0.134502'))
    })

    it('keeps the options when the registry does not carry the asset', async () => {
      await expect(typesFor(standardAndFast('0.134502'), [])).resolves.toEqual(
        standardAndFast('0.134502')
      )
    })

    it('throws when the asset minimum is not a decimal', async () => {
      await expect(
        typesFor(standardAndFast('25'), [
          { ...USDC, minWithdrawalAmount: 'not-a-decimal' },
        ])
      ).rejects.toThrow(
        "Asset '3' field `minWithdrawalAmount` is not a valid decimal."
      )
    })

    it('returns the plugin rows and passes the address and options', async () => {
      const rows: WithdrawalSourceTypes[] = [
        {
          source: { categoryId: 'perps', asset: { id: '3' } },
          options: [
            {
              type: WithdrawalType.FAST,
              max: '25',
              withdrawalOptions: { mode: 'fast', toAccountIndex: 7, fee: 3 },
            },
          ],
        },
      ]
      const getWithdrawalTypes = vi.fn(async () => rows)
      const options = { signal: new AbortController().signal }

      await expect(
        pluginWith({ getWithdrawalTypes }).getWithdrawalTypes(
          { provider, address: userAddress },
          options
        )
      ).resolves.toEqual(rows)
      expect(getWithdrawalTypes).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('resolves undefined when the plugin does not implement it', async () => {
      await expect(
        pluginWith({}).getWithdrawalTypes({ provider, address: userAddress })
      ).resolves.toBeUndefined()
    })
  })

  describe('switchChain — SDK-owned wallet chain switching', () => {
    const BASE_URL = DEFAULT_API_URL
    const account = privateKeyToAccount(`0x${'33'.repeat(32)}` as Hex)
    const ARBITRUM = 42161

    // Wallet backed by a viem `custom` transport answering eth_chainId +
    // eth_signTypedData_v4, so viem's real `getChainId` runs against the mock.
    // The returned `request` spy lets a test assert which RPCs were issued.
    function walletOnChain(chainId: number) {
      const request = vi.fn(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') {
          return `0x${chainId.toString(16)}`
        }
        if (method === 'eth_signTypedData_v4') {
          return `0x${'ab'.repeat(65)}`
        }
        throw new Error(`unexpected RPC: ${method}`)
      })
      const wallet = createWalletClient({
        account,
        transport: custom({ request: request as any }),
      })
      return { wallet, request }
    }

    // /createAction returns a USER-signed EIP-712 step for `chainId` (omit to
    // stage a step with no domain.chainId); /executeAction echoes success and
    // is captured.
    function stageUserEip712Action(chainId?: number) {
      const executeCalls: ExecuteActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [
              {
                action: body.action,
                typedData: {
                  domain: chainId === undefined ? { name: 'HL' } : { chainId },
                  types: { X: [{ name: 'x', type: 'uint256' }] },
                  primaryType: 'X',
                  message: { x: 0 },
                },
              },
            ],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          executeCalls.push(body)
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )
      return executeCalls
    }

    function newClient() {
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [createTestAgentProvider({ type: 'hyperliquid' })],
      })
    }

    const withdrawal = { destination: account.address, amount: '10' }

    it('switches a json-rpc wallet once and leaves sdkClient.userWallet unmutated', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await client.withdraw({
        provider: 'hyperliquid',
        address: account.address,
        withdrawal,
      })

      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
      // The switch is transient — the configured wallet is untouched.
      expect(client.client.userWallet).toBe(wallet)
    })

    it('takes the fast path without calling the hook when already on target', async () => {
      const { wallet } = walletOnChain(ARBITRUM)
      const hook = vi.fn()

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await client.withdraw({
        provider: 'hyperliquid',
        address: account.address,
        withdrawal,
      })

      expect(hook).not.toHaveBeenCalled()
    })

    it('does not probe the chain or throw for a wrong-chain wallet with no hook', async () => {
      const { wallet, request } = walletOnChain(1)

      const client = newClient()
      client.setUserWallet(wallet)
      stageUserEip712Action(ARBITRUM)

      await expect(
        client.withdraw({
          provider: 'hyperliquid',
          address: account.address,
          withdrawal,
        })
      ).resolves.toBeDefined()

      const probed = request.mock.calls.some(
        ([{ method }]) => method === 'eth_chainId'
      )
      expect(probed).toBe(false)
    })

    it('throws SDKError when the hook resolves to undefined', async () => {
      const { wallet } = walletOnChain(1)
      const hook = vi.fn(async () => undefined)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await expect(
        client.withdraw({
          provider: 'hyperliquid',
          address: account.address,
          withdrawal,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    })

    it('throws SDKError when the hook returns a client on the wrong chain', async () => {
      const { wallet } = walletOnChain(1)
      const stillWrong = walletOnChain(10)
      const hook = vi.fn(async () => stillWrong.wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await expect(
        client.withdraw({
          provider: 'hyperliquid',
          address: account.address,
          withdrawal,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    })

    it('does not call the hook for an AGENT-signed batch', async () => {
      const { wallet } = walletOnChain(1)
      const hook = vi.fn(async () => wallet)
      const agentProvider = createTestAgentProvider({ type: 'hyperliquid' })
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [agentProvider],
      })
      await agentProvider.createAgent(account.address)
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)

      await client.placeOrder({
        address: account.address,
        provider: 'hyperliquid',
        market: MARKET,
        side: 'BUY' as any,
        type: 'MARKET' as any,
        size: '0.1',
        price: '95000.00',
      })

      expect(hook).not.toHaveBeenCalled()
    })

    it('switches per descriptor group so a USER-signed group gets its own chain', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)
      const agentProvider = createTestAgentProvider({ type: 'hyperliquid' })
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [agentProvider],
      })
      await agentProvider.createAgent(account.address)
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)

      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [
              {
                action: ActionType.APPROVE_BUILDER_FEE,
                typedData: {
                  domain: { chainId: ARBITRUM },
                  types: { X: [{ name: 'x', type: 'uint256' }] },
                  primaryType: 'X',
                  message: { x: 0 },
                },
              },
              {
                action: ActionType.PLACE_ORDER,
                typedData: {
                  domain: { chainId: 1337 },
                  types: { X: [{ name: 'x', type: 'uint256' }] },
                  primaryType: 'X',
                  message: { x: 0 },
                },
              },
            ],
          } satisfies CreateActionResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json({
            results: body.actions.map((step) => ({
              action: step.action,
              status: UserActionStatus.Submitted,
            })),
          } satisfies ExecuteActionResponse)
        })
      )

      await client.placeOrder({
        address: account.address,
        provider: 'hyperliquid',
        market: MARKET,
        side: OrderSide.BUY,
        type: OrderType.MARKET,
        size: '0.1',
        price: '95000.00',
      })

      // Only the USER-signed group carries a chain target; the SDK-signed
      // PLACE_ORDER group signs with the agent keypair and asks for none.
      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
    })

    it('does not call the hook when the batch carries no domain.chainId', async () => {
      const { wallet } = walletOnChain(1)
      const hook = vi.fn(async () => wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action()

      await client.withdraw({
        provider: 'hyperliquid',
        address: account.address,
        withdrawal,
      })

      expect(hook).not.toHaveBeenCalled()
    })

    it('wires the hook via the constructor option too', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)

      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [createTestAgentProvider({ type: 'hyperliquid' })],
        switchChain: hook,
      })
      client.setUserWallet(wallet)
      stageUserEip712Action(ARBITRUM)

      await client.withdraw({
        provider: 'hyperliquid',
        address: account.address,
        withdrawal,
      })

      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
    })

    it('triggers the switch through sendAsset', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await client.sendAsset({
        provider: 'hyperliquid',
        address: account.address,
        collateral: 'USDC',
        sourceDex: 'a',
        destinationDex: 'b',
        amount: '5',
      })

      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
    })

    it('triggers the switch through executeProviderSetupAction', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      server.use(
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )

      await client.executeProviderSetupAction({
        provider: 'hyperliquid',
        address: account.address,
        step: {
          action: ActionType.APPROVE_AGENT,
          typedData: {
            domain: { name: 'HL', chainId: ARBITRUM },
            types: { X: [{ name: 'x', type: 'uint256' }] },
            primaryType: 'X',
            message: { x: 0 },
          },
        },
        checklist: [],
      })

      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
    })
  })
})
