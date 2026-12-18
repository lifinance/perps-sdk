import {
  ActionType,
  DepositStatus,
  MarginMode,
  OrderStatus,
  PerpsErrorCode,
  type Position,
  PositionMarginAdjustment,
  PositionSide,
} from '@lifi/perps-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestAgentProvider } from '../../test/agentProvider.js'
import { mockAccount, mockOrder, mockProviders } from '../../test/handlers.js'
import {
  client,
  MARKET,
  provider,
  userAddress,
} from '../../test/PerpsClientFixtures.js'
import { PerpsError } from '../errors/PerpsError.js'
import type { PerpsProviderPlugin } from '../types/provider.js'
import { PerpsClient } from './PerpsClient.js'

describe('PerpsClient', () => {
  describe('getFeeTierForMarket', () => {
    it('returns undefined for a plugin that reports only the account tier', async () => {
      const getAccount = vi.fn(async () => mockAccount)
      const reader = new PerpsClient({
        providers: [createTestAgentProvider({ type: provider, getAccount })],
      })

      await expect(
        reader.getFeeTierForMarket({
          provider,
          address: userAddress,
          market: MARKET,
        })
      ).resolves.toBeUndefined()
      expect(getAccount).not.toHaveBeenCalled()
    })

    it('returns the market tier from the registered plugin', async () => {
      const market = { marketId: '@107', categoryId: 'spot' }
      const reader = new PerpsClient({
        providers: [
          createTestAgentProvider({
            type: provider,
            getFeeTierForMarket: async (params) =>
              params.market.marketId === market.marketId
                ? { maker: '0.0004', taker: '0.0007' }
                : { maker: '0.0001', taker: '0.0002' },
          }),
        ],
      })

      await expect(
        reader.getFeeTierForMarket({ provider, address: userAddress, market })
      ).resolves.toEqual({ maker: '0.0004', taker: '0.0007' })
    })
  })

  describe('order reads', () => {
    it('reads active orders by default and terminal orders on request', async () => {
      const rows = [
        { ...mockOrder, orderId: 'live', status: OrderStatus.OPEN },
        { ...mockOrder, orderId: 'done', status: OrderStatus.FILLED },
      ]
      const reader = new PerpsClient({
        providers: [
          createTestAgentProvider({
            type: provider,
            getOrders: async ({ statuses }) => ({
              provider,
              orders: rows.filter((order) => statuses?.includes(order.status)),
              pagination: { limit: 2, hasMore: false },
            }),
            getOrder: async ({ id }) => {
              const order = rows.find((row) => row.orderId === id)
              if (order === undefined) {
                throw new PerpsError(
                  PerpsErrorCode.OrderNotFound,
                  'Order not found'
                )
              }
              return order
            },
          }),
        ],
      })
      expect(
        (await reader.getOrders({ provider, address: userAddress })).orders.map(
          (order) => order.orderId
        )
      ).toEqual(['live'])
      expect(
        (
          await reader.getOrders({
            provider,
            address: userAddress,
            statuses: [OrderStatus.FILLED],
          })
        ).orders.map((order) => order.orderId)
      ).toEqual(['done'])
      expect(
        await reader.getOrder({ provider, address: userAddress, id: 'done' })
      ).toMatchObject({ orderId: 'done', status: OrderStatus.FILLED })
    })
  })

  // ---------------------------------------------------------------------------
  // getAccount — projects AccountConfigSetting[] onto the response
  // ---------------------------------------------------------------------------

  describe('getAccount — settings projection', () => {
    const sentinelSettings = [
      { type: ActionType.APPROVE_AGENT, values: [] },
    ] as const
    const buildStubProvider = (): PerpsProviderPlugin & {
      projectConfig: ReturnType<typeof vi.fn>
    } =>
      ({
        type: 'hyperliquid',
        bind: vi.fn(),
        getAccount: vi.fn(async () => mockAccount),
        projectConfig: vi.fn(() => [...sentinelSettings]),
      }) as unknown as PerpsProviderPlugin & {
        projectConfig: ReturnType<typeof vi.fn>
      }

    it('delegates to the registered plugin and merges its result onto the response', async () => {
      const stub = buildStubProvider()
      const stubbedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [stub],
      })

      const result = await stubbedClient.getAccount({
        provider,
        address: userAddress,
      })

      const hlMeta = mockProviders.providers.find((d) => d.key === provider)!
      expect(stub.projectConfig).toHaveBeenCalledOnce()
      expect(stub.projectConfig).toHaveBeenCalledWith(
        mockAccount.config,
        hlMeta.setup
      )
      // The dispatcher merges projectConfig's output into the AccountResponse.
      expect(result.settings).toEqual(sentinelSettings)
      // Non-`settings` fields pass through unchanged.
      expect(result.provider).toBe('hyperliquid')
      expect(result.address).toBe(mockAccount.address)
      expect(result.config).toEqual(mockAccount.config)
      expect(result.marginUsed).toBe(mockAccount.marginUsed)
    })

    it('delegates the request options to the plugin account read', async () => {
      const stub = buildStubProvider()
      const stubbedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [stub],
      })
      const options = {
        signal: new AbortController().signal,
      }
      await stubbedClient.getAccount(
        { provider, address: userAddress },
        options
      )
      expect(stub.getAccount).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      await expect(
        noProviderClient.getAccount({ provider, address: userAddress })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  // ---------------------------------------------------------------------------
  // accountExists — thin delegate to the provider plugin's own signal
  // ---------------------------------------------------------------------------

  describe('accountExists', () => {
    const stubAccountExists = vi.fn()
    let stubbedClient: PerpsClient

    beforeEach(() => {
      stubAccountExists.mockReset()
      stubbedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: 'hyperliquid',
            bind: vi.fn(),
            accountExists: stubAccountExists,
            projectConfig: vi.fn(() => []),
          } as unknown as PerpsProviderPlugin,
        ],
      })
    })

    it('delegates to the plugin with the address and returns its result', async () => {
      stubAccountExists.mockResolvedValue(true)
      await expect(
        stubbedClient.accountExists(provider, userAddress)
      ).resolves.toBe(true)
      expect(stubAccountExists).toHaveBeenCalledWith(
        { address: userAddress },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      stubAccountExists.mockResolvedValue(true)
      const options = {
        signal: new AbortController().signal,
      }
      await stubbedClient.accountExists(provider, userAddress, options)
      expect(stubAccountExists).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('returns false when the plugin reports the account does not exist', async () => {
      stubAccountExists.mockResolvedValue(false)
      await expect(
        stubbedClient.accountExists(provider, userAddress)
      ).resolves.toBe(false)
    })

    it('propagates the plugin probe error', async () => {
      stubAccountExists.mockRejectedValue(
        new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      )
      await expect(
        stubbedClient.accountExists(provider, userAddress)
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })
  })

  // ---------------------------------------------------------------------------
  // getDepositFlow — optional plugin method, undefined when unimplemented
  // ---------------------------------------------------------------------------

  describe('getMarginHealth', () => {
    const health = { ratio: '0.47', liquidationThreshold: '1' }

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

    it('delegates the address and categoryId to the plugin and returns its health', async () => {
      const getMarginHealth = vi.fn(async () => health)
      await expect(
        clientWith({ getMarginHealth }).getMarginHealth({
          provider,
          address: userAddress,
          categoryId: 'xyz',
        })
      ).resolves.toEqual(health)
      expect(getMarginHealth).toHaveBeenCalledWith(
        { address: userAddress, categoryId: 'xyz' },
        undefined
      )
    })

    it('resolves undefined when the plugin does not implement the read', async () => {
      await expect(
        clientWith({}).getMarginHealth({ provider, address: userAddress })
      ).resolves.toBeUndefined()
    })
  })

  describe('getDepositFlow', () => {
    const flow = {
      kind: 'lifiSwap',
      destination: { chainId: 1337, address: userAddress, decimals: 6 },
    } as const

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
      const getDepositFlow = vi.fn(async () => flow)
      await expect(
        clientWith({ getDepositFlow }).getDepositFlow({
          provider,
          address: userAddress,
        })
      ).resolves.toEqual(flow)
      expect(getDepositFlow).toHaveBeenCalledWith(
        { address: userAddress },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      const getDepositFlow = vi.fn(async () => flow)
      const options = {
        signal: new AbortController().signal,
      }
      await clientWith({ getDepositFlow }).getDepositFlow(
        { provider, address: userAddress },
        options
      )
      expect(getDepositFlow).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('resolves undefined when the plugin does not implement discovery', async () => {
      await expect(
        clientWith({}).getDepositFlow({ provider, address: userAddress })
      ).resolves.toBeUndefined()
    })

    it('propagates the plugin error', async () => {
      const getDepositFlow = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      })
      await expect(
        clientWith({ getDepositFlow }).getDepositFlow({
          provider,
          address: userAddress,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })
  })

  describe('getDepositStatus', () => {
    const chainId = 42161
    const txHash =
      '0x9b2f4c1e7a3d5b6c8e0f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f'

    const clientWith = (
      getDepositStatus: PerpsProviderPlugin['getDepositStatus']
    ): PerpsClient =>
      new PerpsClient({
        providers: [
          createTestAgentProvider({ type: provider, getDepositStatus }),
        ],
      })

    it('delegates the address, chain and transaction to the plugin and returns its status', async () => {
      const getDepositStatus = vi.fn(async () => DepositStatus.CREDITED)
      const options = { signal: new AbortController().signal }
      await expect(
        clientWith(getDepositStatus).getDepositStatus(
          { provider, address: userAddress, chainId, txHash },
          options
        )
      ).resolves.toBe(DepositStatus.CREDITED)
      expect(getDepositStatus).toHaveBeenCalledWith(
        { address: userAddress, chainId, txHash },
        options
      )
    })

    it('resolves undefined when the venue has no record of the transaction', async () => {
      await expect(
        clientWith(async () => undefined).getDepositStatus({
          provider,
          address: userAddress,
          chainId,
          txHash,
        })
      ).resolves.toBeUndefined()
    })

    it('resolves undefined when the plugin does not implement the read', async () => {
      await expect(
        client.getDepositStatus({
          provider,
          address: userAddress,
          chainId,
          txHash,
        })
      ).resolves.toBeUndefined()
    })

    it('propagates the plugin error', async () => {
      const getDepositStatus = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      })
      await expect(
        clientWith(getDepositStatus).getDepositStatus({
          provider,
          address: userAddress,
          chainId,
          txHash,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })
  })

  // ---------------------------------------------------------------------------
  // getAvailableToTrade — per-market read with an account-summary fallback
  // ---------------------------------------------------------------------------

  describe('getAvailableToTrade', () => {
    const USDC_DISPLAY = {
      providerId: 'hyperliquid',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: 'https://example.com/usdc.png',
    }

    const clientWith = (plugin: Partial<PerpsProviderPlugin>): PerpsClient =>
      new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          createTestAgentProvider({
            type: provider,
            getAccount: async () => mockAccount,
            getAccountSummary: () => ({
              portfolioValue: '10000.00',
              availableMargin: '9500.00',
              marginUsed: '500.00',
              unrealizedPnl: '125.50',
            }),
            ...plugin,
          }),
        ],
      })

    it('falls back to the account summary availableMargin on both sides', async () => {
      await expect(
        clientWith({}).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).resolves.toEqual({
        providerId: 'hyperliquid',
        marketId: 'BTC',
        asset: USDC_DISPLAY,
        buy: '9500.00',
        sell: '9500.00',
      })
    })

    it('reports the per-market figure when the plugin implements the read', async () => {
      const perMarket = {
        providerId: 'hyperliquid',
        marketId: 'BTC',
        asset: USDC_DISPLAY,
        buy: '431.749348',
        sell: '182.319517',
      }
      const getAvailableToTrade = vi.fn(async () => perMarket)
      const getAccount = vi.fn(async () => mockAccount)
      await expect(
        clientWith({ getAvailableToTrade, getAccount }).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).resolves.toEqual(perMarket)
      expect(getAvailableToTrade).toHaveBeenCalledWith(
        { address: userAddress, marketId: 'BTC' },
        undefined
      )
      expect(getAccount).not.toHaveBeenCalled()
    })

    it('falls back when the plugin read resolves undefined for the market', async () => {
      const getAvailableToTrade = vi.fn(async () => undefined)
      await expect(
        clientWith({ getAvailableToTrade }).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'ETH',
        })
      ).resolves.toMatchObject({
        marketId: 'ETH',
        buy: '9500.00',
        sell: '9500.00',
      })
    })

    it('propagates a plugin read that throws instead of falling back', async () => {
      const getAvailableToTrade = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.SetupRequired, 'no session')
      })
      const getAccount = vi.fn(async () => mockAccount)
      await expect(
        clientWith({ getAvailableToTrade, getAccount }).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
      expect(getAccount).not.toHaveBeenCalled()
    })

    it('propagates the account read that the summary fallback runs', async () => {
      const getAvailableToTrade = vi.fn(async () => undefined)
      const getAccount = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.AccountNotFound, 'no account')
      })
      await expect(
        clientWith({ getAvailableToTrade, getAccount }).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
      expect(getAccount).toHaveBeenCalled()
    })

    it('reports an unknown market against the provider registry', async () => {
      await expect(
        clientWith({}).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'NOPE',
        })
      ).rejects.toThrow(/No hyperliquid market found for marketId 'NOPE'/)
    })
  })

  describe('getMarketSettings', () => {
    const market = { marketId: 'BTC', categoryId: 'perps' }
    const clientWith = (plugin: Record<string, unknown>): PerpsClient =>
      new PerpsClient({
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

    it('delegates the address and complete market identity', async () => {
      const settings = { marginMode: MarginMode.CROSS, leverage: '20' }
      const getMarketSettings = vi.fn(async () => settings)

      await expect(
        clientWith({ getMarketSettings }).getMarketSettings({
          provider,
          address: userAddress,
          market,
        })
      ).resolves.toEqual(settings)
      expect(getMarketSettings).toHaveBeenCalledWith(
        { address: userAddress, market },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      const getMarketSettings = vi.fn(async () => ({
        marginMode: MarginMode.CROSS,
        leverage: '20',
      }))
      const options = {
        signal: new AbortController().signal,
      }
      await clientWith({ getMarketSettings }).getMarketSettings(
        { provider, address: userAddress, market },
        options
      )
      expect(getMarketSettings).toHaveBeenCalledWith(
        { address: userAddress, market },
        options
      )
    })

    it('propagates the provider validation error for a spot market', async () => {
      const getMarketSettings = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ValidationError, 'spot market')
      })

      await expect(
        clientWith({ getMarketSettings }).getMarketSettings({
          provider,
          address: userAddress,
          market: { marketId: 'HYPE', categoryId: 'spot' },
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
    })

    it('propagates provider errors', async () => {
      const getMarketSettings = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      })

      await expect(
        clientWith({ getMarketSettings }).getMarketSettings({
          provider,
          address: userAddress,
          market,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })
  })

  describe('getPortfolioHistory', () => {
    const clientWith = (plugin: Partial<PerpsProviderPlugin>): PerpsClient => {
      const stub: PerpsProviderPlugin = {
        type: provider,
        bind: vi.fn(),
        getAccount: vi.fn(),
        accountExists: vi.fn(),
        getPositions: vi.fn(),
        getOrders: vi.fn(),
        getOrder: vi.fn(),
        getFills: vi.fn(),
        getActivity: vi.fn(),
        getQuote: vi.fn(),
        getAccountSummary: vi.fn(),
        snapOrderPrice: vi.fn(),
        snapOrderSize: vi.fn(),
        isLeverageEqual: vi.fn(),
        calculateRoe: vi.fn(),
        remarkPosition: vi.fn(),
        estimateLiquidationPrice: vi.fn(),
        positionRemovableMargin: vi.fn(),
        getMarketSettings: vi.fn(),
        projectConfig: vi.fn(() => []),
        ...plugin,
      }
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [stub],
      })
    }
    const history = {
      range: '7d' as const,
      points: [{ timestamp: 1_741_046_400_000, accountValue: '100', pnl: '5' }],
    }

    it('delegates the address, range, and request options', async () => {
      const getPortfolioHistory = vi.fn(async () => history)
      const options = { signal: new AbortController().signal }

      await expect(
        clientWith({ getPortfolioHistory }).getPortfolioHistory(
          { provider, address: userAddress, range: '7d' },
          options
        )
      ).resolves.toEqual(history)
      expect(getPortfolioHistory).toHaveBeenCalledWith(
        { address: userAddress, range: '7d' },
        options
      )
    })

    it('delegates the bounds unchanged', async () => {
      const getPortfolioHistory = vi.fn(async () => history)
      const bounds = { start: 1_741_046_400_000, end: 1_741_050_000_000 }

      await clientWith({ getPortfolioHistory }).getPortfolioHistory({
        provider,
        address: userAddress,
        range: '7d',
        bounds,
      })

      expect(getPortfolioHistory).toHaveBeenCalledWith(
        { address: userAddress, range: '7d', bounds },
        undefined
      )
    })

    it.each([
      ['a start after the end', { start: 2, end: 1 }],
      ['a non-finite start', { start: Number.NaN, end: 1 }],
      ['a non-finite end', { start: 1, end: Number.POSITIVE_INFINITY }],
    ])('throws a ValidationError for %s without a provider read', async (_name, bounds) => {
      const getPortfolioHistory = vi.fn(async () => history)

      await expect(
        clientWith({ getPortfolioHistory }).getPortfolioHistory({
          provider,
          address: userAddress,
          range: '7d',
          bounds,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
      expect(getPortfolioHistory).not.toHaveBeenCalled()
    })

    it('throws an SDKError when the plugin has no portfolio history read', async () => {
      await expect(
        clientWith({}).getPortfolioHistory({
          provider,
          address: userAddress,
          range: '24h',
        })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining(
          'does not implement getPortfolioHistory'
        ),
      })
    })

    it('propagates provider errors', async () => {
      const getPortfolioHistory = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      })

      await expect(
        clientWith({ getPortfolioHistory }).getPortfolioHistory({
          provider,
          address: userAddress,
          range: 'all',
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })
  })

  describe('getPositionRemovableMargin', () => {
    const position: Position = {
      market: {
        providerId: provider,
        id: 'BTC',
        categoryId: 'perps',
        baseAsset: {
          providerId: provider,
          id: 'BTC',
          displaySymbol: 'BTC',
          logoURI: 'https://example.com/btc.png',
        },
        quoteAsset: {
          providerId: provider,
          id: 'USDC',
          displaySymbol: 'USDC',
          logoURI: 'https://example.com/usdc.png',
        },
        positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
      },
      side: PositionSide.LONG,
      size: '1',
      entryPrice: '10000',
      markPrice: '10000',
      liquidationPrice: '8000',
      unrealizedPnl: '0',
      accruedFunding: '0',
      leverage: '10',
      marginUsed: '1500',
      initialMarginRequirement: '1000',
      marginMode: MarginMode.ISOLATED,
    }

    it('delegates the complete position to its registered provider', () => {
      const positionRemovableMargin = vi.fn(() => '500')
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            positionRemovableMargin,
          } as unknown as PerpsProviderPlugin,
        ],
      })

      expect(client.getPositionRemovableMargin(position)).toBe('500')
      expect(positionRemovableMargin).toHaveBeenCalledWith(position)
    })
  })
})
