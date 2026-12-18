import {
  createMemoryStorage,
  PerpsError,
  type PerpsSDKClient,
} from '@lifi/perps-sdk'
import {
  FillClassification,
  LiquidityRole,
  MarginMode,
  OrderSide,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  type PerpsMarket,
  TriggerCondition,
} from '@lifi/perps-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ADDRESS,
  API_URL,
  AUTH_TOKEN,
  authHeaderOf,
  FILL_RESULT,
  fetchMock,
  loggedInProvider,
  MARKET_DISPLAY,
  MARKETS_RESPONSE,
  ORDER_OPEN,
  type Recorded,
  recorded,
  respond,
  venueMock,
} from '../test/OndoProviderFixtures.js'
import { OndoTokenStore } from './auth/OndoTokenStore.js'
import { ondoProvider } from './OndoProvider.js'
import type { OndoFill } from './types/wire.js'

describe('OndoProvider — order snapping and liquidation surface', () => {
  const market: PerpsMarket = MARKETS_RESPONSE.markets[0]

  it('snaps prices half-up and sizes truncated against the market decimals', () => {
    const provider = ondoProvider()
    expect(provider.snapOrderPrice(market, '201.555')).toBe('201.56')
    expect(provider.snapOrderSize(market, '0.129')).toBe('0.12')
  })

  it('estimates liquidation from the market maintenanceMarginRate', () => {
    const provider = ondoProvider()
    // entry * (1 - 1/leverage) / (1 - mmr) = 200 * 0.8 / 0.98
    const liq = provider.estimateLiquidationPrice(market, {
      entryPrice: '200',
      leverage: '5',
      isLong: true,
      marginMode: MarginMode.ISOLATED,
    })
    expect(liq).toBe('163.2653061224489795918367346938775510204082')
  })
})

describe('OndoProvider — getOrders', () => {
  it('maps active orders into the union and preserves the endpoint cursor', async () => {
    const { provider } = await loggedInProvider()
    const orders = await provider.getOrders({
      address: ADDRESS,
      marketId: 'AAPL-USD.P',
      limit: 10,
      cursor: JSON.stringify({ active: { cursor: 'orders-cur-1', offset: 0 } }),
    })

    expect(orders.provider).toBe('ondo')
    expect(orders.orders).toEqual([
      expect.objectContaining({
        orderId: 'ord-1',
        type: OrderType.LIMIT,
        status: OrderStatus.PARTIALLY_FILLED,
        originalSize: '10',
        remainingSize: '6',
        filledSize: '4',
      }),
      expect.objectContaining({
        orderId: 'ord-2',
        type: OrderType.STOP_MARKET,
        status: OrderStatus.OPEN,
        triggerPrice: '190',
        triggerCondition: TriggerCondition.BELOW,
      }),
    ])
    expect(orders.pagination).toEqual({
      limit: 10,
      hasMore: true,
      cursor: JSON.stringify({ active: { offset: 0, cursor: 'orders-cur-2' } }),
    })

    const call = recorded.find((r) => r.url.includes('/v1/perps/orders'))
    expect(call?.url).toContain('market=AAPL-USD.P')
    expect(call?.url).toContain('limit=10')
    expect(call?.url).toContain('cursor=orders-cur-1')
    expect(authHeaderOf(call as Recorded)).toBe('Bearer ondo-jwt-token')
  })
})

describe('OndoProvider — getOrder', () => {
  it('fetches the order by id and maps the full Order detail', async () => {
    const { provider } = await loggedInProvider()
    const order = await provider.getOrder({ address: ADDRESS, id: 'ord-1' })

    expect(order).toEqual({
      orderId: 'ord-1',
      market: MARKET_DISPLAY,
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: '200',
      originalSize: '10',
      remainingSize: '6',
      filledSize: '4',
      timeInForce: 'GTC',
      reduceOnly: false,
      status: OrderStatus.PARTIALLY_FILLED,
      averagePrice: '200.5',
      createdAt: '2026-07-01T12:00:00.000Z',
      updatedAt: '2026-07-01T12:00:00.000Z',
    })

    const call = recorded.find((r) => r.url.includes('/v1/perps/orders/ord-1'))
    expect(call).toBeDefined()
  })

  it('keeps a venue row with an invalid price as the raw venue string', async () => {
    venueMock.orderDetailResult = { ...ORDER_OPEN, price: 'bad' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getOrder({ address: ADDRESS, id: 'ord-1' })
    ).resolves.toMatchObject({ orderId: 'ord-1', price: 'bad' })
  })

  it('rejects with OrderNotFound when the venue row size is invalid', async () => {
    venueMock.orderDetailResult = { ...ORDER_OPEN, size: 'bad' }
    const { provider } = await loggedInProvider()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(
      provider.getOrder({ address: ADDRESS, id: 'ord-1' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
    warn.mockRestore()
  })
})

describe('OndoProvider — getFills', () => {
  it('maps venue fills, netting the fee rebate, and pages on nextCursor', async () => {
    const { provider } = await loggedInProvider()
    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toEqual([
      {
        id: 'fill-1',
        orderId: 'ord-1',
        market: MARKET_DISPLAY,
        side: OrderSide.BUY,
        size: '4',
        price: '200.5',
        liquidity: LiquidityRole.TAKER,
        fee: { amount: '0.3', rebate: '0.1', asset: 'USDC' },
        realizedPnl: undefined,
        classification: FillClassification.OPENED_LONG,
        createdAt: '2026-07-01T12:01:00.000Z',
      },
    ])
    expect(fills.pagination).toEqual({
      limit: 20,
      hasMore: true,
      cursor: 'fills-cur-2',
    })
    expect(recorded.some((r) => r.url.includes('/v1/perps/leverage'))).toBe(
      false
    )
  })

  const CLOSE_LONG_FILL: OndoFill = {
    ...FILL_RESULT,
    side: 'sell',
    price: '205',
    direction: 'closeLong',
    pnl: '20',
  }

  it('gives a closing fill the ROE at the current leverage of its market', async () => {
    venueMock.fillsResult = [CLOSE_LONG_FILL, FILL_RESULT]
    const { provider } = await loggedInProvider()
    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items[0]).toMatchObject({
      closedSize: '4',
      entryPrice: '200',
      returnOnEquity: '12.5',
    })
    expect(fills.items[0]).not.toHaveProperty('leverage')
    expect(fills.items[1]).not.toHaveProperty('returnOnEquity')
    const leverageReads = recorded.filter((r) =>
      r.url.includes('/v1/perps/leverage')
    )
    expect(leverageReads).toHaveLength(1)
    expect(leverageReads[0].url).not.toContain('market=')
  })

  it('keeps a closing fill without ROE when the leverage read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    venueMock.fillsResult = [CLOSE_LONG_FILL]
    venueMock.leverageResponse = {
      body: { success: false, error: 'bad request', error_code: 'unknown' },
      status: 400,
    }
    const { provider } = await loggedInProvider()
    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items[0]).toMatchObject({ closedSize: '4', entryPrice: '200' })
    expect(fills.items[0]).not.toHaveProperty('returnOnEquity')
    warn.mockRestore()
  })

  it('ends the fills pages when Ondo sends an empty nextCursor', async () => {
    venueMock.fillsNextCursor = ''
    const { provider } = await loggedInProvider()
    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toHaveLength(1)
    expect(fills.pagination).toEqual({ limit: 20, hasMore: false })
  })
})

describe('OndoProvider — getFills unresolvable market rows', () => {
  // The market registry is cached per client and warns once per unresolved id,
  // so every test needs its own client to see its own warning.
  let client: PerpsSDKClient

  beforeEach(() => {
    client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
  })

  const UNKNOWN_MARKET = 'GHOST-USD.P'

  const DELISTED_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: 'OLD-USD.P',
    isDelisted: true,
  }

  const boundProvider = async () => {
    const storage = createMemoryStorage()
    await new OndoTokenStore(storage, API_URL).set(ADDRESS, AUTH_TOKEN)
    const provider = ondoProvider({ apiUrl: API_URL, storage })
    provider.bind(client)
    return provider
  }

  interface FillsStub {
    fills?: unknown[]
    markets?: unknown
    fillsStatus?: number
  }

  const stubFills = (stub: FillsStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(stub.markets ?? MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: venueMock.providersResult })
      }
      if (u.includes('/v1/perps/fills')) {
        if (stub.fillsStatus !== undefined) {
          return respond(
            { success: false, error: 'upstream down' },
            stub.fillsStatus
          )
        }
        return respond({
          success: true,
          result: stub.fills ?? [],
          pageInfo: { nextCursor: 'fills-cur-2' },
        })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('drops a fill row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFills({
      fills: [
        { ...FILL_RESULT, id: 'fill-unknown', market: UNKNOWN_MARKET },
        FILL_RESULT,
      ],
    })
    const provider = await boundProvider()

    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toHaveLength(1)
    expect(fills.items[0]).toMatchObject({
      id: 'fill-1',
      market: { id: 'AAPL-USD.P' },
    })
    expect(warn).toHaveBeenCalledWith(
      `[ondo] unknown market id '${UNKNOWN_MARKET}'`
    )
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('keeps a fill row on a delisted market while dropping an unresolvable one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFills({
      markets: { markets: [...MARKETS_RESPONSE.markets, DELISTED_MARKET] },
      fills: [
        { ...FILL_RESULT, id: 'fill-unknown', market: UNKNOWN_MARKET },
        { ...FILL_RESULT, id: 'fill-delisted', market: DELISTED_MARKET.id },
      ],
    })
    const provider = await boundProvider()

    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toHaveLength(1)
    expect(fills.items[0]).toMatchObject({
      id: 'fill-delisted',
      market: { id: DELISTED_MARKET.id, isDelisted: true },
    })
    warn.mockRestore()
  })

  it('keeps paging on the venue cursor when a row drops', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFills({
      fills: [{ ...FILL_RESULT, id: 'fill-unknown', market: UNKNOWN_MARKET }],
    })
    const provider = await boundProvider()

    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toHaveLength(0)
    expect(fills.pagination).toEqual({
      limit: 20,
      hasMore: true,
      cursor: 'fills-cur-2',
    })
    warn.mockRestore()
  })

  it('propagates a failed fills fetch instead of returning an empty page', async () => {
    stubFills({ fillsStatus: 500 })
    const provider = await boundProvider()

    await expect(
      provider.getFills({ address: ADDRESS, limit: 20 })
    ).rejects.toThrow(PerpsError)
  })
})
