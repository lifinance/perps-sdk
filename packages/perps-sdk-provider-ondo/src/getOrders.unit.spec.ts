import {
  createMemoryStorage,
  createPerpsClient,
  PerpsError,
} from '@lifi/perps-sdk'
import {
  type Market,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  PositionMarginAdjustment,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import { OndoTokenStore } from './auth/OndoTokenStore.js'
import { ondoProvider } from './OndoProvider.js'
import type { OndoOrder, OndoTwapOrder } from './types/wire.js'

const ADDRESS = '0x1234567890123456789012345678901234567890' as const
const API_URL = 'https://ondo.test'
const MARKET: Market = {
  providerId: 'ondo',
  id: 'TSLA-USD.P',
  categoryId: 'ondo',
  baseAsset: {
    providerId: 'ondo',
    id: 'TSLA',
    displaySymbol: 'TSLA',
    logoURI: '',
    displayName: 'Tesla',
    decimals: 18,
  },
  quoteAsset: {
    providerId: 'ondo',
    id: 'USD',
    displaySymbol: 'USD',
    logoURI: '',
    displayName: 'US Dollar',
    decimals: 6,
  },
  szDecimals: 3,
  priceDecimals: 2,
  maxLeverage: 20,
  onlyIsolated: false,
  positionMarginAdjustment: PositionMarginAdjustment.NONE,
}
const orderFixture = (overrides: Partial<OndoOrder> = {}): OndoOrder => ({
  orderId: 'order-1',
  market: MARKET.id,
  side: 'buy',
  price: '250',
  size: '12',
  filledSize: '0',
  lastFillSize: '0',
  filledCost: '0',
  fee: '0',
  status: 'open',
  createdAt: '2026-04-01T14:30:00Z',
  type: 'limit',
  timeInForce: 'GTC',
  ...overrides,
})
const twapFixture = (
  overrides: Partial<OndoTwapOrder> = {}
): OndoTwapOrder => ({
  twapId: 'twap-1',
  market: MARKET.id,
  side: 'sell',
  startTime: '2026-04-01T14:30:00Z',
  runningTime: 1800,
  frequency: 60,
  avgFilledPrice: '248.25',
  filledSize: '3',
  totalSize: '12',
  totalFees: '1.14',
  orderStatus: 'running',
  reduceOnly: false,
  ...overrides,
})
type Page = {
  result: (OndoOrder | OndoTwapOrder)[] | OndoOrder | OndoTwapOrder | null
  pageInfo?: { nextCursor: string }
}
const TERMINAL_STATUSES = [
  OrderStatus.FILLED,
  OrderStatus.CANCELLED,
  OrderStatus.REJECTED,
  OrderStatus.EXPIRED,
]
const venuePage = (rows: (OndoOrder | OndoTwapOrder)[], url: URL): Page => {
  const start = Number(url.searchParams.get('cursor') ?? 0)
  const end = start + Number(url.searchParams.get('limit'))
  return {
    result: rows.slice(start, end),
    pageInfo: { nextCursor: end < rows.length ? String(end) : '' },
  }
}

const setup = async (
  route: (url: URL) => Page | Response,
  authenticated = true
) => {
  const storage = createMemoryStorage()
  if (authenticated) {
    await new OndoTokenStore(storage, API_URL).set(ADDRESS, {
      identifier: ADDRESS,
      authType: 'siwe',
      accountId: 'account-1',
      issuedAtSecs: Math.floor(Date.now() / 1000) - 60,
      expirationSecs: Math.floor(Date.now() / 1000) + 3600,
      token: 'session-jwt',
    })
  }
  const requests: { url: URL; authorization: string | null }[] = []
  const client = createPerpsClient({
    integrator: 'order-test',
    apiKey: 'test-key',
    retry: false,
    fetch: async (input, init) => {
      const url = new URL(String(input))
      if (url.pathname.endsWith('/markets')) {
        return Response.json({ markets: [MARKET] })
      }
      requests.push({
        url,
        authorization: new Headers(init?.headers).get('Authorization'),
      })
      const response = route(url)
      return response instanceof Response
        ? response
        : Response.json({ success: true, ...response })
    },
    providers: [ondoProvider({ apiUrl: API_URL, storage })],
  })
  const provider = client.getProvider('ondo')
  if (provider === undefined) {
    throw new Error('Ondo provider was not registered')
  }
  return { provider, requests }
}

describe('Ondo getOrders', () => {
  it('combines active regular orders and running TWAPs with the default status filter', async () => {
    const { provider, requests } = await setup((url) => ({
      result:
        url.pathname === '/v1/perps/orders'
          ? [
              orderFixture(),
              orderFixture({ orderId: 'terminal', status: 'canceled' }),
            ]
          : [
              twapFixture(),
              twapFixture({
                twapId: 'twap-unfilled',
                filledSize: '0',
                avgFilledPrice: '0',
              }),
            ],
    }))
    const result = await provider.getOrders({
      address: ADDRESS,
      marketId: MARKET.id,
    })
    expect(result.orders.map((order) => [order.orderId, order.status])).toEqual(
      [
        ['order-1', OrderStatus.OPEN],
        ['twap-1', OrderStatus.PARTIALLY_FILLED],
        ['twap-unfilled', OrderStatus.OPEN],
      ]
    )
    expect(result.orders[1]).toMatchObject({
      type: OrderType.TWAP,
      remainingSize: '9',
      averagePrice: '248.25',
      durationSeconds: 1800,
    })
    expect(result.orders[2]).not.toHaveProperty('averagePrice')
    expect(requests.map(({ url }) => url.pathname)).toEqual([
      '/v1/perps/orders',
      '/v1/perps/twap/orders/running',
    ])
    expect(requests[0]?.url.searchParams.get('activeOnly')).toBe('true')
    expect(requests[0]?.url.searchParams.has('status')).toBe(false)
    for (const request of requests) {
      expect(request.url.searchParams.get('market')).toBe(MARKET.id)
      expect(request.authorization).toBe('Bearer session-jwt')
    }
  })
  it.each([
    'completed',
    'finished',
  ])('reads terminal regular orders and %s TWAPs from the history queries', async (orderStatus) => {
    const { provider, requests } = await setup((url) => ({
      result:
        url.pathname === '/v1/perps/twap/orders/history'
          ? [
              twapFixture({
                orderStatus,
                filledSize: '12',
                finishTime: '2026-04-01T15:00:00Z',
              }),
            ]
          : [orderFixture({ status: 'fullyfilled', filledSize: '12' })],
    }))
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.FILLED],
    })
    expect(requests.map(({ url }) => url.pathname)).toEqual([
      '/v1/perps/orders',
      '/v1/perps/twap/orders/history',
    ])
    expect(requests[0]?.url.searchParams.has('activeOnly')).toBe(false)
    expect(requests[0]?.url.searchParams.has('status')).toBe(false)
    expect(result.orders.map((order) => [order.type, order.status])).toEqual([
      [OrderType.LIMIT, OrderStatus.FILLED],
      [OrderType.TWAP, OrderStatus.FILLED],
    ])
  })
  it('returns an ended TWAP before an older regular order', async () => {
    const { provider } = await setup((url) => ({
      result:
        url.pathname === '/v1/perps/twap/orders/history'
          ? [
              twapFixture({
                orderStatus: 'completed',
                filledSize: '12',
                finishTime: '2026-04-01T15:00:00Z',
              }),
            ]
          : [
              orderFixture({
                status: 'fullyfilled',
                filledSize: '12',
                createdAt: '2026-03-31T14:30:00Z',
              }),
            ],
    }))
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: TERMINAL_STATUSES,
    })
    expect(result.orders.map((order) => [order.orderId, order.type])).toEqual([
      ['twap-1', OrderType.TWAP],
      ['order-1', OrderType.LIMIT],
    ])
  })
  it('pages regular, trigger, and TWAP rows newest first with each row once', async () => {
    const at = (minute: number) =>
      `2026-04-01T14:${String(minute).padStart(2, '0')}:00Z`
    const filled = { status: 'fullyfilled', filledSize: '12' } as const
    const regular = [
      orderFixture({ orderId: 'limit-12', createdAt: at(12), ...filled }),
      orderFixture({ orderId: 'open-11', createdAt: at(11) }),
      orderFixture({
        orderId: 'stop-9',
        createdAt: at(9),
        type: 'stopMarket',
        stopOrderType: 'stopLoss',
        triggerPrice: '240',
        ...filled,
      }),
      orderFixture({
        orderId: 'limit-8',
        createdAt: at(8),
        status: 'canceled',
      }),
      orderFixture({
        orderId: 'limit-4',
        createdAt: at(4),
        status: 'canceled',
      }),
      orderFixture({ orderId: 'limit-2', createdAt: at(2), ...filled }),
    ]
    const twaps = [10, 6, 3].map((minute) =>
      twapFixture({
        twapId: `twap-${minute}`,
        orderStatus: 'completed',
        startTime: at(minute),
        finishTime: at(minute + 1),
      })
    )
    const { provider } = await setup((url) =>
      venuePage(url.pathname === '/v1/perps/orders' ? regular : twaps, url)
    )
    const pages: [string[], boolean][] = []
    let cursor: string | undefined
    do {
      const page = await provider.getOrders({
        address: ADDRESS,
        statuses: TERMINAL_STATUSES,
        limit: 2,
        cursor,
      })
      pages.push([
        page.orders.map((order) => order.orderId),
        page.pagination.hasMore,
      ])
      cursor = page.pagination.cursor
    } while (cursor !== undefined && pages.length < 10)
    expect(pages).toEqual([
      [['limit-12'], true],
      [['twap-10', 'stop-9'], true],
      [['limit-8'], true],
      [['twap-6'], true],
      [['limit-4', 'twap-3'], true],
      [['limit-2'], false],
    ])
    const ids = pages.flatMap(([page]) => page)
    expect(new Set(ids).size).toBe(ids.length)
  })
  it('resumes after a dropped row inside a partly read venue page', async () => {
    const at = (minute: number) =>
      `2026-04-01T14:${String(minute).padStart(2, '0')}:00Z`
    const filled = { status: 'fullyfilled', filledSize: '12' } as const
    const regular = [
      orderFixture({ orderId: 'limit-12', createdAt: at(12), ...filled }),
      orderFixture({ orderId: 'open-11', createdAt: at(11) }),
      orderFixture({ orderId: 'limit-10', createdAt: at(10), ...filled }),
      orderFixture({ orderId: 'limit-7', createdAt: at(7), ...filled }),
    ]
    const twaps = [13, 11, 9, 8].map((minute) =>
      twapFixture({
        twapId: `twap-${minute}`,
        orderStatus: 'completed',
        startTime: at(minute),
      })
    )
    const { provider } = await setup((url) =>
      venuePage(url.pathname === '/v1/perps/orders' ? regular : twaps, url)
    )
    const first = await provider.getOrders({
      address: ADDRESS,
      statuses: TERMINAL_STATUSES,
      limit: 4,
    })
    expect(first.orders.map((order) => order.orderId)).toEqual([
      'twap-13',
      'limit-12',
      'twap-11',
      'limit-10',
    ])
    expect(first.pagination.hasMore).toBe(true)
    const second = await provider.getOrders({
      address: ADDRESS,
      statuses: TERMINAL_STATUSES,
      limit: 4,
      cursor: first.pagination.cursor,
    })
    expect(second.orders.map((order) => order.orderId)).toEqual([
      'twap-9',
      'twap-8',
      'limit-7',
    ])
    expect(second.pagination.hasMore).toBe(false)
  })
  it('returns an empty page with hasMore when a dropped row fills the venue page', async () => {
    const filled = { status: 'fullyfilled', filledSize: '12' } as const
    const regular = [
      orderFixture({
        orderId: 'limit-12',
        createdAt: '2026-04-01T14:12:00Z',
        ...filled,
      }),
      orderFixture({ orderId: 'open-11', createdAt: '2026-04-01T14:11:00Z' }),
      orderFixture({
        orderId: 'limit-10',
        createdAt: '2026-04-01T14:10:00Z',
        ...filled,
      }),
    ]
    const twaps = [
      twapFixture({
        twapId: 'twap-11',
        orderStatus: 'completed',
        startTime: '2026-04-01T14:11:00Z',
      }),
    ]
    const { provider } = await setup((url) =>
      venuePage(url.pathname === '/v1/perps/orders' ? regular : twaps, url)
    )
    const pages: [string[], boolean][] = []
    let cursor: string | undefined
    do {
      const page = await provider.getOrders({
        address: ADDRESS,
        statuses: TERMINAL_STATUSES,
        limit: 1,
        cursor,
      })
      pages.push([
        page.orders.map((order) => order.orderId),
        page.pagination.hasMore,
      ])
      cursor = page.pagination.cursor
    } while (cursor !== undefined && pages.length < 10)
    expect(pages).toEqual([
      [['limit-12'], true],
      [[], true],
      [['twap-11'], true],
      [['limit-10'], false],
    ])
  })
  it('returns tied rows of the three sources once, in source sequence, across pages', async () => {
    const createdAt = '2026-04-01T14:30:00Z'
    const { provider } = await setup((url) => {
      if (url.pathname === '/v1/perps/twap/orders/running') {
        return {
          result: [
            twapFixture({
              twapId: 'running',
              filledSize: '0',
              avgFilledPrice: '0',
            }),
          ],
        }
      }
      return venuePage(
        url.pathname === '/v1/perps/orders'
          ? [orderFixture({ orderId: 'regular', createdAt })]
          : [
              twapFixture({
                twapId: 'ended',
                orderStatus: 'completed',
                filledSize: '12',
              }),
            ],
        url
      )
    })
    const pages: [string[], boolean][] = []
    let cursor: string | undefined
    do {
      const page = await provider.getOrders({
        address: ADDRESS,
        statuses: [OrderStatus.OPEN, OrderStatus.FILLED],
        limit: 1,
        cursor,
      })
      pages.push([
        page.orders.map((order) => order.orderId),
        page.pagination.hasMore,
      ])
      cursor = page.pagination.cursor
    } while (cursor !== undefined && pages.length < 10)
    expect(pages).toEqual([
      [['regular'], true],
      [['running'], true],
      [['ended'], false],
    ])
  })
  it('resumes from a cursor that a client stored', async () => {
    const { provider, requests } = await setup((url) => {
      if (url.pathname === '/v1/perps/orders') {
        return {
          result: [
            orderFixture({
              orderId: 'read',
              status: 'fullyfilled',
              createdAt: '2026-04-01T14:20:00Z',
            }),
            orderFixture({
              orderId: 'unread',
              status: 'fullyfilled',
              createdAt: '2026-04-01T14:10:00Z',
            }),
          ],
        }
      }
      return {
        result: [
          twapFixture({
            twapId: 'ended',
            orderStatus: 'completed',
            startTime: '2026-04-01T14:00:00Z',
          }),
        ],
      }
    })
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.FILLED],
      limit: 2,
      cursor: JSON.stringify({
        all: { cursor: 'regular-2', offset: 1, limit: 2 },
        history: { cursor: 'history-2', offset: 0 },
      }),
    })
    expect(result.orders.map((order) => order.orderId)).toEqual([
      'unread',
      'ended',
    ])
    expect(result.pagination.hasMore).toBe(false)
    expect(
      requests.map(({ url }) => [
        url.pathname,
        url.searchParams.get('cursor'),
        url.searchParams.get('limit'),
      ])
    ).toEqual([
      ['/v1/perps/orders', 'regular-2', '2'],
      ['/v1/perps/twap/orders/history', 'history-2', '2'],
    ])
  })
  it.each([
    0, -1, 1.5,
  ])('rejects the limit %s before an order request', async (limit) => {
    const { provider, requests } = await setup(() => ({ result: [] }))
    await expect(
      provider.getOrders({ address: ADDRESS, limit })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
    expect(requests).toEqual([])
  })
  it('reads the unfiltered order list once for a mixed filter and keeps only the requested statuses', async () => {
    const { provider, requests } = await setup((url) => ({
      result:
        url.pathname === '/v1/perps/orders'
          ? [
              orderFixture(),
              orderFixture({
                orderId: 'terminal',
                status: 'canceled',
                cancelReason: 'liquidation',
              }),
              orderFixture({
                orderId: 'filled',
                status: 'fullyfilled',
                filledSize: '12',
              }),
            ]
          : [],
    }))
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.OPEN, OrderStatus.CANCELLED],
    })
    expect(requests.map(({ url }) => url.pathname + url.search)).toEqual([
      '/v1/perps/orders',
      '/v1/perps/twap/orders/running',
      '/v1/perps/twap/orders/history',
    ])
    expect(result.orders.map((order) => [order.orderId, order.status])).toEqual(
      [
        ['order-1', OrderStatus.OPEN],
        ['terminal', OrderStatus.CANCELLED],
      ]
    )
    expect(result.orders[1]).toMatchObject({
      statusReason: 'Cancelled: the account was liquidated.',
    })
  })
  it('filters open rows by partial fill status and excludes other markets', async () => {
    const { provider } = await setup((url) => ({
      result:
        url.pathname === '/v1/perps/orders'
          ? [
              orderFixture(),
              orderFixture({ orderId: 'partial', filledSize: '1' }),
              orderFixture({
                orderId: 'other',
                market: 'OTHER',
                filledSize: '1',
              }),
            ]
          : [],
    }))
    expect(
      (
        await provider.getOrders({
          address: ADDRESS,
          marketId: MARKET.id,
          statuses: [OrderStatus.PARTIALLY_FILLED],
        })
      ).orders
    ).toEqual([
      expect.objectContaining({
        orderId: 'partial',
        status: OrderStatus.PARTIALLY_FILLED,
      }),
    ])
  })
  it('retains independent regular and TWAP cursors without dropping a partial page', async () => {
    const { provider, requests } = await setup((url) => {
      if (url.pathname === '/v1/perps/orders') {
        return url.searchParams.has('cursor')
          ? {
              result: [
                orderFixture({
                  orderId: 'order-2',
                  createdAt: '2026-04-01T14:10:00Z',
                }),
              ],
            }
          : {
              result: [orderFixture()],
              pageInfo: { nextCursor: 'regular-next' },
            }
      }
      return {
        result: [
          twapFixture({ twapId: 'twap-2', startTime: '2026-04-01T14:00:00Z' }),
          twapFixture({ startTime: '2026-04-01T14:20:00Z' }),
        ],
      }
    })
    const first = await provider.getOrders({ address: ADDRESS, limit: 2 })
    expect(first.orders.map((order) => order.orderId)).toEqual(['order-1'])
    const second = await provider.getOrders({
      address: ADDRESS,
      limit: 2,
      cursor: first.pagination.cursor,
    })
    expect(second.orders.map((order) => order.orderId)).toEqual([
      'twap-1',
      'order-2',
    ])
    const third = await provider.getOrders({
      address: ADDRESS,
      limit: 2,
      cursor: second.pagination.cursor,
    })
    expect(third.orders.map((order) => order.orderId)).toEqual(['twap-2'])
    expect(third.pagination.hasMore).toBe(false)
    const regular = requests.filter(
      ({ url }) => url.pathname === '/v1/perps/orders'
    )
    expect(regular[1]?.url.searchParams.get('cursor')).toBe('regular-next')
    expect(
      requests
        .filter(({ url }) => url.pathname.includes('/twap/'))
        .every(({ url }) => !url.searchParams.has('cursor'))
    ).toBe(true)
  })
  it('preserves the unconsumed running TWAP snapshot when an earlier order completes', async () => {
    let runningReads = 0
    const { provider, requests } = await setup((url) => {
      if (url.pathname === '/v1/perps/orders') {
        return { result: [] }
      }
      runningReads++
      return {
        result:
          runningReads === 1
            ? [twapFixture({ twapId: 'A' }), twapFixture({ twapId: 'B' })]
            : [twapFixture({ twapId: 'B' })],
      }
    })
    const first = await provider.getOrders({ address: ADDRESS, limit: 1 })
    expect(first.orders.map((order) => order.orderId)).toEqual(['A'])
    expect(first.pagination.hasMore).toBe(true)
    const second = await provider.getOrders({
      address: ADDRESS,
      limit: 1,
      cursor: first.pagination.cursor,
    })
    expect(second.orders.map((order) => order.orderId)).toEqual(['B'])
    expect(second.pagination.hasMore).toBe(false)
    expect(
      requests.filter(
        ({ url }) => url.pathname === '/v1/perps/twap/orders/running'
      )
    ).toHaveLength(1)
  })
  it('preserves independent history cursors and skips an exhausted regular source', async () => {
    const { provider, requests } = await setup((url) => {
      if (url.pathname === '/v1/perps/orders') {
        return { result: [orderFixture({ status: 'fullyfilled' })] }
      }
      return url.searchParams.has('cursor')
        ? {
            result: [
              twapFixture({ twapId: 'twap-2', orderStatus: 'completed' }),
            ],
          }
        : {
            result: [twapFixture({ orderStatus: 'completed' })],
            pageInfo: { nextCursor: 'twap-next' },
          }
    })
    const first = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.FILLED],
      limit: 2,
    })
    const second = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.FILLED],
      limit: 2,
      cursor: first.pagination.cursor,
    })
    expect(second.orders.map((order) => order.orderId)).toEqual(['twap-2'])
    expect(
      requests.filter(({ url }) => url.pathname === '/v1/perps/orders')
    ).toHaveLength(1)
    expect(requests.at(-1)?.url.searchParams.get('cursor')).toBe('twap-next')
  })
  it('returns a running TWAP when the open order list ends with an empty cursor', async () => {
    const { provider } = await setup((url) =>
      url.pathname === '/v1/perps/orders'
        ? { result: [], pageInfo: { nextCursor: '' } }
        : { result: [twapFixture()] }
    )
    const result = await provider.getOrders({ address: ADDRESS })
    expect(result.orders.map((order) => order.orderId)).toEqual(['twap-1'])
    expect(result.pagination).toEqual({ limit: 1, hasMore: false })
  })
  it('returns the rows of one source when the other source ends with an empty cursor', async () => {
    const filled = { status: 'fullyfilled', filledSize: '12' } as const
    const { provider } = await setup((url) =>
      url.pathname === '/v1/perps/orders'
        ? {
            result: [
              orderFixture({
                orderId: 'limit-30',
                createdAt: '2026-04-01T14:30:00Z',
                ...filled,
              }),
              orderFixture({
                orderId: 'limit-20',
                createdAt: '2026-04-01T14:20:00Z',
                ...filled,
              }),
            ],
            pageInfo: { nextCursor: 'regular-2' },
          }
        : { result: [], pageInfo: { nextCursor: '' } }
    )
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: TERMINAL_STATUSES,
      limit: 2,
    })
    expect(result.orders.map((order) => order.orderId)).toEqual([
      'limit-30',
      'limit-20',
    ])
    expect(result.pagination.hasMore).toBe(true)
    expect(JSON.parse(result.pagination.cursor ?? '')).toEqual({
      all: { offset: 0, cursor: 'regular-2' },
    })
  })
  it('returns empty null feeds and makes no requests for an empty filter', async () => {
    const { provider, requests } = await setup(() => ({ result: null }))
    expect((await provider.getOrders({ address: ADDRESS })).orders).toEqual([])
    requests.length = 0
    expect(
      (await provider.getOrders({ address: ADDRESS, statuses: [] })).orders
    ).toEqual([])
    expect(requests).toEqual([])
  })
  it('throws SetupRequired without a request for an absent session', async () => {
    const loggedOut = await setup(() => {
      throw new Error('Unexpected request')
    }, false)
    await expect(
      loggedOut.provider.getOrders({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
    await expect(
      loggedOut.provider.getOrders({ address: ADDRESS, statuses: [] })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
    expect(loggedOut.requests).toEqual([])
  })
  it('rejects malformed cursors before an authenticated order request', async () => {
    const { provider, requests } = await setup(() => ({ result: [] }))
    await expect(
      provider.getOrders({ address: ADDRESS, cursor: 'invalid' })
    ).rejects.toThrow(PerpsError)
    expect(requests).toEqual([])
  })
  it('keeps the source page size when a later request changes the result limit', async () => {
    const { provider, requests } = await setup((url) => {
      if (url.pathname === '/v1/perps/orders') {
        return {
          result: [orderFixture()],
        }
      }
      if (url.pathname === '/v1/perps/twap/orders/running') {
        return { result: [] }
      }
      return {
        result: [
          twapFixture({ orderStatus: 'completed' }),
          twapFixture({ twapId: 'twap-2', orderStatus: 'completed' }),
        ].slice(0, Number(url.searchParams.get('limit'))),
      }
    })
    const statuses = [OrderStatus.OPEN, OrderStatus.FILLED]
    const first = await provider.getOrders({
      address: ADDRESS,
      statuses,
      limit: 2,
    })
    const second = await provider.getOrders({
      address: ADDRESS,
      statuses,
      limit: 1,
      cursor: first.pagination.cursor,
    })
    expect(second.orders.map((order) => order.orderId)).toEqual(['twap-2'])
    expect(requests.at(-1)?.url.searchParams.get('limit')).toBe('2')
    expect(second.pagination.hasMore).toBe(false)
  })
  it('returns the same union from single regular and TWAP reads', async () => {
    const { provider, requests } = await setup((url) => {
      if (url.pathname === '/v1/perps/orders/client%3Aclient-1') {
        return { result: orderFixture({ clientOrderId: 'client-1' }) }
      }
      if (url.pathname === '/v1/perps/orders/twap-1') {
        return Response.json(
          {
            success: false,
            error: 'Order not found',
            error_code: 'order_not_found',
          },
          { status: 400 }
        )
      }
      if (url.pathname === '/v1/perps/twap/order/twap-1') {
        return { result: twapFixture() }
      }
      throw new Error(`Unexpected path ${url.pathname}`)
    })
    expect(
      await provider.getOrder({ address: ADDRESS, id: 'client:client-1' })
    ).toMatchObject({
      orderId: 'order-1',
      clientOrderId: 'client-1',
      type: OrderType.LIMIT,
    })
    expect(
      await provider.getOrder({ address: ADDRESS, id: 'twap-1' })
    ).toMatchObject({
      orderId: 'twap-1',
      type: OrderType.TWAP,
      status: OrderStatus.PARTIALLY_FILLED,
    })
    expect(requests.map(({ url }) => url.pathname)).toEqual([
      '/v1/perps/orders/client%3Aclient-1',
      '/v1/perps/orders/twap-1',
      '/v1/perps/twap/order/twap-1',
    ])
  })
  it('drops an unmappable row and keeps the rest of the page', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const unmappable = (orderId: string): OndoOrder =>
      JSON.parse(
        JSON.stringify({ ...orderFixture({ orderId }), status: 'unknown' })
      )
    const { provider } = await setup((url) => ({
      result:
        url.pathname === '/v1/perps/orders'
          ? [
              unmappable('unmappable'),
              unmappable('unmappable-2'),
              orderFixture(),
            ]
          : [],
    }))
    const result = await provider.getOrders({
      address: ADDRESS,
      marketId: MARKET.id,
    })
    expect(result.orders.map((order) => order.orderId)).toEqual(['order-1'])
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
  it('does not try the TWAP endpoint for an unrelated regular read error', async () => {
    const { provider, requests } = await setup(() =>
      Response.json(
        {
          success: false,
          error: 'Invalid order',
          error_code: 'bad_query_param',
        },
        { status: 400 }
      )
    )
    await expect(
      provider.getOrder({ address: ADDRESS, id: 'order-1' })
    ).rejects.toThrow(PerpsError)
    expect(requests.map(({ url }) => url.pathname)).toEqual([
      '/v1/perps/orders/order-1',
    ])
  })
})
