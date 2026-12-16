import {
  createMemoryStorage,
  createPerpsClient,
  PerpsError,
  type ProviderGetOrdersParams,
} from '@lifi/perps-sdk'
import {
  type Market,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  PositionMarginAdjustment,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_PAYLOAD,
  ADDRESS,
  ASSETS_RESPONSE,
  apiKeyStorageKey,
  fetchMock,
  MARKETS_CONTEXT_RESPONSE,
  MARKETS_RESPONSE,
  overrideFetch,
  PROVIDERS_RESPONSE,
  type Recorded,
  readOnlyTokenResponse,
  recorded,
  respond,
  STORED_API_KEY,
  STUB_CLIENT,
  sentToken,
  storageWithReadOnlyToken,
} from '../test/LighterProviderFixtures.js'
import {
  LIGHTER_ALL_MARKETS_WILDCARD,
  LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX,
  LIGHTER_PROVIDER_KEY,
} from './constants.js'
import {
  type LighterPerpsProvider,
  lighterProvider,
} from './LighterProvider.js'
import { storageWithReadOnlyToken as storageWithOrderToken } from './readOnlyTokenStorage.mock.js'
import type { LtOrder } from './types/order.js'

describe('Lighter getOrders lifecycle reads', () => {
  const ADDRESS = '0x1234567890123456789012345678901234567890' as const

  const MARKET: Market = {
    providerId: 'lighter',
    id: '1',
    categoryId: 'lighter',
    baseAsset: {
      providerId: 'lighter',
      id: '1',
      displaySymbol: 'ETH',
      logoURI: '',
      displayName: 'Ether',
      decimals: 18,
    },
    quoteAsset: {
      providerId: 'lighter',
      id: '3',
      displaySymbol: 'USDC',
      logoURI: '',
      displayName: 'USD Coin',
      decimals: 6,
    },
    szDecimals: 4,
    priceDecimals: 2,
    maxLeverage: 20,
    onlyIsolated: false,
    positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
  }

  const order = (overrides: Partial<LtOrder> = {}): LtOrder => ({
    order_index: 88,
    client_order_index: 0,
    order_id: '88',
    client_order_id: '0',
    market_index: 1,
    owner_account_index: 42,
    initial_base_amount: '0.5',
    price: '0',
    nonce: 10,
    remaining_base_amount: '0.3',
    is_ask: false,
    filled_base_amount: '0.2',
    filled_quote_amount: '700',
    side: 'buy',
    type: 'twap',
    time_in_force: 'good-till-time',
    reduce_only: false,
    trigger_price: '0',
    order_expiry: 1_775_000_900_000,
    status: 'open',
    trigger_status: 'na',
    trigger_time: 0,
    parent_order_index: 0,
    parent_order_id: '',
    to_trigger_order_id_0: '',
    to_trigger_order_id_1: '',
    to_cancel_order_id_0: '',
    block_height: 1,
    timestamp: 1_775_000_000,
    created_at: 1_775_000_000,
    updated_at: 1_775_000_100,
    transaction_time: 1_775_000_000_000_000,
    ...overrides,
  })

  async function setup(
    active: LtOrder[] | null,
    inactive: LtOrder[] | null = [],
    nextCursor = '',
    markets: Market[] = [MARKET]
  ) {
    const requests: { url: URL; init?: RequestInit }[] = []
    const fetchImpl: typeof fetch = async (input, init) => {
      const url = new URL(String(input))
      requests.push({ url, init })
      if (url.pathname.endsWith('/markets')) {
        return Response.json({ markets })
      }
      if (url.pathname === '/api/v1/account') {
        return Response.json({
          code: 200,
          accounts: [{ index: 42, positions: [] }],
        })
      }
      if (url.pathname === '/api/v1/accountActiveOrders') {
        return Response.json({ code: 0, orders: active })
      }
      if (url.pathname === '/api/v1/accountInactiveOrders') {
        return Response.json({
          code: 0,
          orders: inactive,
          next_cursor: nextCursor,
        })
      }
      if (url.pathname === '/api/v1/accountOrders') {
        return Response.json({ code: 0, orders: inactive })
      }
      throw new Error(`Unhandled URL: ${url}`)
    }
    const client = createPerpsClient({
      integrator: 'order-test',
      apiKey: 'test-key',
      retry: false,
      fetch: fetchImpl,
      providers: [
        lighterProvider({
          restUrl: 'https://lighter.test',
          storage: await storageWithOrderToken({
            address: ADDRESS,
            token: 'read-token',
            accountIndex: 42,
          }),
        }),
      ],
    })
    const provider = client.getProvider('lighter')
    if (provider === undefined) {
      throw new Error('Lighter provider was not registered')
    }
    return { provider, requests }
  }

  it('returns running TWAP parents and regular children from the active endpoint', async () => {
    const { provider, requests } = await setup([
      order(),
      order({
        order_index: 90,
        order_id: '90',
        filled_base_amount: '0',
        filled_quote_amount: '0',
      }),
      order({
        type: 'twap-sub',
        order_index: 89,
        order_id: '89',
        parent_order_id: '88',
      }),
    ])
    const result = await provider.getOrders({ address: ADDRESS, marketId: '1' })
    expect(result.orders).toMatchObject([
      {
        orderId: '88',
        type: OrderType.TWAP,
        status: OrderStatus.PARTIALLY_FILLED,
        averagePrice: '3500',
        durationSeconds: 900,
      },
      { orderId: '90', type: OrderType.TWAP, status: OrderStatus.OPEN },
      { orderId: '89', type: OrderType.LIMIT, parentOrderId: '88' },
    ])
    expect(result.orders[1]).not.toHaveProperty('averagePrice')
    const activeRequest = requests.find(
      ({ url }) => url.pathname === '/api/v1/accountActiveOrders'
    )
    expect(activeRequest?.url.searchParams.get('market_id')).toBe('1')
    expect(new Headers(activeRequest?.init?.headers).get('Authorization')).toBe(
      'read-token'
    )
    expect(
      requests.some(
        ({ url }) => url.pathname === '/api/v1/accountInactiveOrders'
      )
    ).toBe(false)
  })

  it('reads terminal TWAPs and expired orders from history and preserves pagination', async () => {
    const { provider, requests } = await setup(
      [],
      [
        order({ status: 'filled' }),
        order({
          type: 'limit',
          order_index: 91,
          order_id: '91',
          status: 'canceled-expired',
        }),
        order({ order_index: 92, order_id: '92', status: 'canceled' }),
      ],
      'next-page'
    )
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.FILLED, OrderStatus.EXPIRED],
      limit: 10,
      cursor: 'page-one',
    })
    expect(
      result.orders.map(({ orderId, status }) => [orderId, status])
    ).toEqual([
      ['88', OrderStatus.FILLED],
      ['91', OrderStatus.EXPIRED],
    ])
    expect(result.orders[0].type).toBe(OrderType.TWAP)
    expect(result.pagination).toEqual({
      limit: 10,
      cursor: 'next-page',
      hasMore: true,
    })
    const history = requests.find(
      ({ url }) => url.pathname === '/api/v1/accountInactiveOrders'
    )
    expect(history?.url.searchParams.get('limit')).toBe('10')
    expect(history?.url.searchParams.get('cursor')).toBe('page-one')
    expect(
      requests.some(({ url }) => url.pathname === '/api/v1/accountActiveOrders')
    ).toBe(false)
  })

  it('combines active and terminal filters without retaining unrequested statuses', async () => {
    const { provider, requests } = await setup(
      [
        order(),
        order({ order_index: 89, order_id: '89', filled_base_amount: '0' }),
      ],
      [order({ order_index: 90, order_id: '90', status: 'filled' })]
    )
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.PARTIALLY_FILLED, OrderStatus.FILLED],
    })
    expect(result.orders.map(({ orderId }) => orderId)).toEqual(['88', '90'])
    expect(
      requests.filter(({ url }) =>
        /account(Active|Inactive)Orders$/.test(url.pathname)
      )
    ).toHaveLength(2)
  })

  it('does not repeat the active snapshot on a mixed history continuation page', async () => {
    const { provider, requests } = await setup(
      [order()],
      [order({ order_index: 90, order_id: '90', status: 'filled' })]
    )
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.PARTIALLY_FILLED, OrderStatus.FILLED],
      cursor: 'history-page-2',
    })
    expect(result.orders.map(({ orderId }) => orderId)).toEqual(['90'])
    expect(
      requests.some(({ url }) => url.pathname === '/api/v1/accountActiveOrders')
    ).toBe(false)
    const history = requests.find(
      ({ url }) => url.pathname === '/api/v1/accountInactiveOrders'
    )
    expect(history?.url.searchParams.get('cursor')).toBe('history-page-2')
  })

  it('preserves the history cursor when the status filter removes the entire page', async () => {
    const { provider } = await setup(
      [],
      [order({ status: 'filled' })],
      'continue'
    )
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.CANCELLED],
    })
    expect(result.orders).toEqual([])
    expect(result.pagination).toMatchObject({
      cursor: 'continue',
      hasMore: true,
    })
  })

  it.each([
    undefined,
    [OrderStatus.FILLED],
  ])('accepts null venue lists with statuses %s', async (statuses) => {
    const { provider } = await setup(null, null)
    expect(
      (await provider.getOrders({ address: ADDRESS, statuses })).orders
    ).toEqual([])
  })

  it('does not request an endpoint for an empty status filter', async () => {
    const { provider, requests } = await setup([])
    const result = await provider.getOrders({ address: ADDRESS, statuses: [] })
    expect(result.orders).toEqual([])
    expect(requests).toEqual([])
  })

  it('drops a history row whose market the registry cannot resolve', async () => {
    const { provider } = await setup(
      [],
      [
        order({ status: 'filled' }),
        order({
          order_index: 91,
          order_id: '91',
          market_index: 999,
          status: 'filled',
        }),
      ]
    )
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.FILLED],
    })
    expect(result.orders.map(({ orderId }) => orderId)).toEqual(['88'])
  })

  it('keeps a history row whose market is delisted', async () => {
    const { provider } = await setup(
      [],
      [
        order({
          order_index: 91,
          order_id: '91',
          market_index: 2,
          status: 'filled',
        }),
      ],
      '',
      [MARKET, { ...MARKET, id: '2', isDelisted: true }]
    )
    const result = await provider.getOrders({
      address: ADDRESS,
      statuses: [OrderStatus.FILLED],
    })
    expect(result.orders.map(({ orderId }) => orderId)).toEqual(['91'])
  })

  it('rejects a market id that the registry does not contain', async () => {
    const { provider } = await setup([])
    await expect(
      provider.getOrders({ address: ADDRESS, marketId: 'LIT/USDC' })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.MarketNotFound,
      tool: 'lighter',
    })
  })

  it('uses the same order shape for list reads and single-order reads', async () => {
    const { provider } = await setup(
      [],
      [order({ status: 'filled', client_order_index: 7, client_order_id: '7' })]
    )
    const params: ProviderGetOrdersParams = {
      address: ADDRESS,
      statuses: [OrderStatus.FILLED],
    }
    const result = await provider.getOrders(params)
    const single = await provider.getOrder({ address: ADDRESS, id: '88' })
    expect(single).toEqual(result.orders[0])
  })
})

describe('LighterProvider — authed read body-error handling (getOrders)', () => {
  const accountWithOpenOrder = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '5.00',
            open_order_count: 1,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '1.0',
            avg_entry_price: '50000',
            position_value: '50000',
            unrealized_pnl: '10',
            realized_pnl: '0',
            liquidation_price: '40000',
            total_funding_paid_out: '0',
            margin_mode: 0,
            allocated_margin: '2500',
            total_discount: '0',
          },
        ],
      },
    ],
  }

  it('surfaces a 200-with-error-code authed response as a PerpsError, not a TypeError', async () => {
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(accountWithOpenOrder)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({ code: 21100, message: 'account not found' })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)

    const err = await provider
      .getOrders({ address: ADDRESS })
      .then(() => undefined)
      .catch((e) => e)
    expect(err).toBeInstanceOf(PerpsError)
    expect(err).not.toBeInstanceOf(TypeError)
    expect(err.code).toBe(PerpsErrorCode.ThirdPartyError)
  })

  it('routes a revoked-token response through the replace-and-retry flow', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )

    let createCount = 0
    let activeOrderCalls = 0
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/account?')) {
        return respond(accountWithOpenOrder)
      }
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(
          readOnlyTokenResponse(createCount === 1 ? 'ro-stale' : 'ro-fresh')
        )
      }
      if (url.includes('/api/v1/accountActiveOrders')) {
        activeOrderCalls += 1
        return sentToken(init) === 'ro-stale'
          ? respond({ code: 61006, message: 'revoked' }, 400)
          : respond({ code: 0, next_cursor: '', orders: [] })
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const orders = await provider.getOrders({ address: ADDRESS })

    expect(createCount).toBe(2) // stale, then fresh after eviction
    expect(activeOrderCalls).toBe(2) // rejected once, retried once
    expect(orders.orders).toEqual([])
  })

  it('replaces a rejected read token on the next resolve and retains the trading key', async () => {
    const storage = createMemoryStorage()
    const key = apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS)
    await storage.set(key, JSON.stringify(STORED_API_KEY))
    let created = 0
    overrideFetch((url) => {
      if (url.includes('/api/v1/tokens/create')) {
        created += 1
        return respond(
          readOnlyTokenResponse(created === 1 ? 'ro-old' : 'ro-new')
        )
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)
    expect(await provider.resolveAuthToken(ADDRESS)).toBe('ro-old')
    provider.rejectAuthToken?.(ADDRESS, 'ro-old')
    expect(created).toBe(1)
    expect(await provider.resolveAuthToken(ADDRESS)).toBe('ro-new')
    provider.rejectAuthToken?.(ADDRESS, 'ro-old')
    expect(await provider.resolveAuthToken(ADDRESS)).toBe('ro-new')
    expect(created).toBe(2)
    expect(await storage.get(key)).toBe(JSON.stringify(STORED_API_KEY))
  })

  it.each([
    false,
    true,
  ])('does not reuse a rejected standard token (replacement rejected: %s)', async (replacementRejected) => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    overrideFetch((url) =>
      url.includes('/api/v1/tokens/create')
        ? respond({ code: 20013, message: 'invalid auth' }, 400)
        : undefined
    )
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)
    const rejected = await provider.resolveAuthToken(ADDRESS)
    expect(rejected).toBe('std-1')
    provider.rejectAuthToken?.(ADDRESS, 'std-1')
    if (replacementRejected) {
      provider.rejectAuthToken?.(ADDRESS, 'std-2')
      await expect(provider.resolveAuthToken(ADDRESS)).rejects.toMatchObject({
        code: PerpsErrorCode.Unauthorized,
      })
    } else {
      expect(await provider.resolveAuthToken(ADDRESS)).toBe('std-2')
    }
    warning.mockRestore()
  })

  it('throws Unauthorized without a retry when the venue rejects an SDK-owned token that is not revoked', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )

    let createCount = 0
    let activeOrderCalls = 0
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        return respond(accountWithOpenOrder)
      }
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(readOnlyTokenResponse('ro-rejected'))
      }
      if (url.includes('/api/v1/accountActiveOrders')) {
        activeOrderCalls += 1
        return respond({ message: 'unauthorized' }, 401)
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrders({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
    expect(createCount).toBe(1)
    expect(activeOrderCalls).toBe(1)
  })
})

describe('LighterProvider — getOrders pagination contract', () => {
  const accountWithManyOrders = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '5.00',
            open_order_count: 200,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '1.0',
            avg_entry_price: '50000',
            position_value: '50000',
            unrealized_pnl: '10',
            realized_pnl: '0',
            liquidation_price: '40000',
            total_funding_paid_out: '0',
            margin_mode: 0,
            allocated_margin: '2500',
            total_discount: '0',
          },
        ],
      },
    ],
  }

  const makeActiveOrder = (orderIndex: number) => ({
    order_index: orderIndex,
    client_order_index: 0,
    order_id: String(orderIndex),
    client_order_id: '0',
    market_index: 0,
    owner_account_index: 42,
    initial_base_amount: '0.1',
    price: '50000',
    nonce: orderIndex,
    remaining_base_amount: '0.1',
    is_ask: false,
    filled_base_amount: '0',
    filled_quote_amount: '0',
    side: 'buy',
    type: 'limit',
    time_in_force: 'good_till_time',
    reduce_only: false,
    trigger_price: '',
    order_expiry: 0,
    status: 'open',
    trigger_status: 'na',
    trigger_time: 0,
    parent_order_index: 0,
    parent_order_id: '',
    to_trigger_order_id_0: '',
    to_trigger_order_id_1: '',
    to_cancel_order_id_0: '',
    block_height: 1,
    timestamp: 1700000000000,
    created_at: 1700000000,
    updated_at: 1700000000,
    transaction_time: 1_700_000_000_000_000,
  })

  it('returns a payload whose size, hasMore and cursor agree when the active-orders response exceeds the requested limit', async () => {
    const activeOrders = Array.from({ length: 200 }, (_, i) =>
      makeActiveOrder(i + 1)
    )
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(accountWithManyOrders)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({ code: 0, next_cursor: '', orders: activeOrders })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)

    const orders = await provider.getOrders({ address: ADDRESS, limit: 50 })

    const returned = orders.orders.length
    expect(returned).toBe(200)
    expect(orders.pagination.hasMore).toBe(false)
    expect(orders.pagination.cursor).toBeUndefined()
    expect(orders.pagination.limit).toBe(returned)
  })

  it('rejects a marketId the Lighter market list does not know', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrders({ address: ADDRESS, marketId: 'LIT/USDC' })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.MarketNotFound,
      tool: 'lighter',
    })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountActiveOrders'))
    ).toBeUndefined()
  })
})

describe('LighterProvider — getOrder', () => {
  it('rejects tx-hash-shaped ids with OrderNotFound + guidance', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const txHashShape = '0'.repeat(80) // valid 80-hex shape
    await expect(
      provider.getOrder({ address: ADDRESS, id: txHashShape })
    ).rejects.toThrow(/looks like a tx hash/)
  })
})

describe('LighterProvider — one-call order reads', () => {
  // A market 33 order index above 2^53: `JSON.parse` rounds the numeric twin
  // to ...276, so only the string twin carries the exact id.
  const UNSAFE_ORDER_ID = '9570149379440277'
  const UNSAFE_ORDER_ID_PARSED = 9570149379440276

  const TWO_MARKETS_RESPONSE = {
    markets: [
      MARKETS_RESPONSE.markets[0],
      {
        ...MARKETS_RESPONSE.markets[0],
        id: '1',
        baseAsset: {
          providerId: 'lighter',
          id: '1',
          displaySymbol: 'ETH',
          logoURI: '',
        },
      },
    ],
  }

  const makePosition = (marketId: number) => ({
    market_id: marketId,
    symbol: marketId === 0 ? 'BTC' : 'ETH',
    initial_margin_fraction: '5.00',
    open_order_count: 1,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '1.0',
    avg_entry_price: '50000',
    position_value: '50000',
    unrealized_pnl: '10',
    realized_pnl: '0',
    liquidation_price: '40000',
    total_funding_paid_out: '0',
    margin_mode: 0,
    allocated_margin: '2500',
    total_discount: '0',
  })

  const ACCOUNT_IN_TWO_MARKETS = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [makePosition(0), makePosition(1)],
      },
    ],
  }

  const makeOrder = (overrides: Record<string, unknown>) => ({
    order_index: 900,
    client_order_index: 7,
    order_id: '900',
    client_order_id: '7',
    market_index: 0,
    owner_account_index: 42,
    initial_base_amount: '0.1',
    price: '50000',
    nonce: 1,
    remaining_base_amount: '0.1',
    is_ask: false,
    filled_base_amount: '0',
    filled_quote_amount: '0',
    side: 'buy',
    type: 'limit',
    time_in_force: 'good_till_time',
    reduce_only: false,
    trigger_price: '',
    order_expiry: 0,
    status: 'open',
    trigger_status: 'na',
    trigger_time: 0,
    parent_order_index: 0,
    parent_order_id: '',
    to_trigger_order_id_0: '',
    to_trigger_order_id_1: '',
    to_cancel_order_id_0: '',
    block_height: 1,
    timestamp: 1700000000000,
    created_at: 1700000000,
    updated_at: 1700000000,
    transaction_time: 1_700_000_000_000_000,
    ...overrides,
  })

  const requestsTo = (path: string): Recorded[] =>
    recorded.filter((r) => r.url.includes(path))

  const boundProvider = async (): Promise<LighterPerpsProvider> => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    return provider
  }

  it('reads every market through a single wildcard accountActiveOrders request', async () => {
    overrideFetch((u) => {
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(TWO_MARKETS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_IN_TWO_MARKETS)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({
          code: 0,
          next_cursor: '',
          orders: [
            makeOrder({ order_index: 900, order_id: '900', market_index: 0 }),
            makeOrder({ order_index: 901, order_id: '901', market_index: 1 }),
          ],
        })
      }
      return undefined
    })

    const orders = await (await boundProvider()).getOrders({ address: ADDRESS })

    const active = requestsTo('/api/v1/accountActiveOrders')
    expect(active).toHaveLength(1)
    expect(active[0].url).toContain(`market_id=${LIGHTER_ALL_MARKETS_WILDCARD}`)
    expect(orders.orders.map((o) => o.orderId)).toEqual(['900', '901'])
    expect(orders.orders.map((o) => o.market.baseAsset.displaySymbol)).toEqual([
      'BTC',
      'ETH',
    ])
  })

  it('keeps a single filtered request when a marketId is given', async () => {
    overrideFetch((u) => {
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(TWO_MARKETS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_IN_TWO_MARKETS)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({
          code: 0,
          next_cursor: '',
          orders: [
            makeOrder({ order_index: 901, order_id: '901', market_index: 1 }),
          ],
        })
      }
      return undefined
    })

    const orders = await (await boundProvider()).getOrders({
      address: ADDRESS,
      marketId: '1',
    })

    const active = requestsTo('/api/v1/accountActiveOrders')
    expect(active).toHaveLength(1)
    expect(active[0].url).toContain('market_id=1')
    expect(orders.orders.map((o) => o.orderId)).toEqual(['901'])
  })

  it('resolves an active order by client order index through one accountOrders request', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({ client_order_index: 7, client_order_id: '7' }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}7`,
    })

    expect(order.orderId).toBe('900')
    expect(order.status).toBe(OrderStatus.OPEN)
    const lookups = requestsTo('/api/v1/accountOrders')
    expect(lookups).toHaveLength(1)
    expect(lookups[0].url).toContain('client_order_indexes=7')
    expect(requestsTo('/api/v1/accountActiveOrders')).toEqual([])
    expect(requestsTo('/api/v1/accountInactiveOrders')).toEqual([])
  })

  it('resolves a filled order by client order index through one accountOrders request', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({
                client_order_index: 8,
                client_order_id: '8',
                status: 'filled',
                remaining_base_amount: '0',
                filled_base_amount: '0.1',
                filled_quote_amount: '5000',
              }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}8`,
    })

    expect(order.status).toBe(OrderStatus.FILLED)
    expect(order.filledSize).toBe('0.1')
    expect(requestsTo('/api/v1/accountOrders')).toHaveLength(1)
    expect(requestsTo('/api/v1/accountActiveOrders')).toEqual([])
    expect(requestsTo('/api/v1/accountInactiveOrders')).toEqual([])
  })

  it('prefers the live row when a client order index matches more than one', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({
                client_order_index: 7,
                client_order_id: '7',
                order_index: 800,
                order_id: '800',
                status: 'canceled',
              }),
              makeOrder({
                client_order_index: 7,
                client_order_id: '7',
                order_index: 901,
                order_id: '901',
              }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}7`,
    })

    expect(order.orderId).toBe('901')
    expect(order.status).toBe(OrderStatus.OPEN)
    expect(requestsTo('/api/v1/accountOrders')).toHaveLength(1)
  })

  it('ignores an accountOrders row whose client order index differs', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({ client_order_index: 9, client_order_id: '9' }),
            ],
          })
        : undefined
    )

    await expect(
      (await boundProvider()).getOrder({
        address: ADDRESS,
        id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}7`,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
  })

  it('reports OrderNotFound when the accountOrders list is null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({ code: 200, orders: null })
        : undefined
    )

    await expect(
      (await boundProvider()).getOrder({
        address: ADDRESS,
        id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}7`,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
    expect(requestsTo('/api/v1/accountOrders')).toHaveLength(1)
  })

  it('rejects a client-order-index id whose suffix is not a decimal integer', async () => {
    await expect(
      (await boundProvider()).getOrder({
        address: ADDRESS,
        id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}abc`,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    expect(requestsTo('/api/v1/accountOrders')).toEqual([])
  })

  it('resolves a bare order_index off the active orders without an accountOrders request', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountActiveOrders')
        ? respond({ code: 0, next_cursor: '', orders: [makeOrder({})] })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: '900',
    })

    expect(order.orderId).toBe('900')
    expect(requestsTo('/api/v1/accountActiveOrders')).toHaveLength(1)
    expect(requestsTo('/api/v1/accountOrders')).toEqual([])
  })

  it('matches a bare order id above 2^53 on order_id, not the rounded order_index', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountActiveOrders')
        ? respond({
            code: 0,
            next_cursor: '',
            orders: [
              makeOrder({
                order_index: UNSAFE_ORDER_ID_PARSED,
                order_id: UNSAFE_ORDER_ID,
              }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: UNSAFE_ORDER_ID,
    })

    expect(order.orderId).toBe(UNSAFE_ORDER_ID)
    expect(requestsTo('/api/v1/accountInactiveOrders')).toEqual([])
  })

  it('matches a client order index above 2^53 on client_order_id', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({
                client_order_index: UNSAFE_ORDER_ID_PARSED,
                client_order_id: UNSAFE_ORDER_ID,
              }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}${UNSAFE_ORDER_ID}`,
    })

    expect(order.clientOrderId).toBe(UNSAFE_ORDER_ID)
  })

  it('falls back to the inactive orders for an order_index that no longer rests', async () => {
    overrideFetch((u) => {
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({ code: 0, next_cursor: '', orders: [] })
      }
      if (u.includes('/api/v1/accountInactiveOrders')) {
        return respond({
          code: 0,
          next_cursor: '',
          orders: [makeOrder({ status: 'filled' })],
        })
      }
      return undefined
    })

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: '900',
    })

    expect(order.status).toBe(OrderStatus.FILLED)
    expect(requestsTo('/api/v1/accountInactiveOrders')).toHaveLength(1)
    expect(requestsTo('/api/v1/accountOrders')).toEqual([])
  })
})
