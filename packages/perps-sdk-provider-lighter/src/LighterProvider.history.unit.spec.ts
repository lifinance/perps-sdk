import { PerpsError, type PerpsSDKClient } from '@lifi/perps-sdk'
import {
  ActivityType,
  LiquidityRole,
  OrderSide,
  PerpsErrorCode,
  type PortfolioHistoryRange,
} from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_PAYLOAD,
  ADDRESS,
  ASSETS_RESPONSE,
  authHeader,
  fetchMock,
  MARKETS_CONTEXT_RESPONSE,
  MARKETS_RESPONSE,
  overrideFetch,
  PROVIDERS_RESPONSE,
  RH_STORED_API_KEY,
  recorded,
  respond,
  STORED_API_KEY,
  STUB_CLIENT,
  sentToken,
  storageWithApiKey,
  storageWithReadOnlyToken,
  TRADES_RESPONSE,
} from '../test/LighterProviderFixtures.js'
import { LIGHTER_ALL_MARKETS_WILDCARD } from './constants.js'
import { lighterProvider, lighterRhProvider } from './LighterProvider.js'
import type { LtAccountPnL, LtPnLEntry } from './types/index.js'

describe('LighterProvider — getFills authed path', () => {
  it('forwards the read-only token to /api/v1/trades and maps fills', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('pre-created-token'),
    })
    provider.bind(STUB_CLIENT)
    const fills = await provider.getFills({ address: ADDRESS })

    const tradesCall = recorded.find((r) => r.url.includes('/api/v1/trades'))
    expect(tradesCall).toBeDefined()
    expect(authHeader(tradesCall)).toBe('pre-created-token')

    expect(fills.items).toHaveLength(1)
    expect(fills.items[0]).toMatchObject({
      id: '7',
      side: OrderSide.BUY,
      size: '0.5',
      price: '50000',
      liquidity: LiquidityRole.TAKER,
    })
    expect(fills.pagination.hasMore).toBe(false)
  })
})

describe('LighterProvider — getPortfolioHistory', () => {
  const HOUR_SECONDS = 60 * 60
  const DAY_SECONDS = 24 * HOUR_SECONDS
  const HOUR_MS = HOUR_SECONDS * 1_000
  const NOW_SECONDS = 1_741_100_000
  const NOW_MS = NOW_SECONDS * 1_000
  function pnlSnapshot(
    overrides: Partial<LtPnLEntry> & Pick<LtPnLEntry, 'timestamp'>
  ): LtPnLEntry {
    return {
      trade_pnl: 0,
      inflow: 0,
      outflow: 0,
      pool_pnl: 0,
      pool_inflow: 0,
      pool_outflow: 0,
      pool_total_shares: 0,
      spot_inflow: 0,
      spot_outflow: 0,
      staked_lit: 0,
      staking_inflow: 0,
      staking_outflow: 0,
      staking_pnl: 0,
      trade_spot_pnl: 0,
      volume: 0,
      ...overrides,
    }
  }
  /** Two cumulative snapshots ending at the account `portfolioValue` 500. */
  const PNL_PAYLOAD: LtAccountPnL = {
    code: 200,
    resolution: '1h',
    pnl: [
      pnlSnapshot({
        timestamp: NOW_SECONDS - 2 * HOUR_SECONDS,
        trade_pnl: 12.5,
        inflow: 100,
        volume: 2_000,
      }),
      pnlSnapshot({
        timestamp: NOW_SECONDS - HOUR_SECONDS,
        trade_pnl: 9.5,
        trade_spot_pnl: 1.25,
        inflow: 100,
        outflow: 40,
        volume: 2_500,
      }),
    ],
  }
  const EXPECTED_HISTORY = {
    points: [
      {
        timestamp: NOW_MS - 2 * HOUR_MS,
        accountValue: '541.75',
        pnl: '0',
        netTransfers: '0',
      },
      {
        timestamp: NOW_MS - HOUR_MS,
        accountValue: '500',
        pnl: '-1.75',
        netTransfers: '-40',
      },
    ],
    volume: '500',
    totalPnl: '-1.75',
  }
  const pnlCalls = () => recorded.filter((r) => r.url.includes('/api/v1/pnl'))

  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW_MS)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each<[PortfolioHistoryRange, string, number, number]>([
    ['24h', '1h', 25, NOW_SECONDS - 25 * HOUR_SECONDS],
    ['7d', '1h', 169, NOW_SECONDS - 169 * HOUR_SECONDS],
    ['30d', '1d', 31, NOW_SECONDS - 31 * DAY_SECONDS],
    ['all', '1d', 1000, 0],
  ])('reads /api/v1/pnl for %s at resolution %s and derives the account value', async (range, resolution, countBack, startTimestamp) => {
    overrideFetch((url) =>
      url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('pre-created-token'),
    })
    provider.bind(STUB_CLIENT)

    const history = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range,
    })

    expect(history).toEqual({ range, ...EXPECTED_HISTORY })
    const [call] = pnlCalls()
    expect(pnlCalls()).toHaveLength(1)
    expect(authHeader(call)).toBe('pre-created-token')
    const query = Object.fromEntries(new URL(call.url).searchParams)
    expect(query).toEqual({
      by: 'index',
      value: '42',
      resolution,
      start_timestamp: String(startTimestamp),
      end_timestamp: String(NOW_SECONDS),
      count_back: String(countBack),
      ignore_transfers: 'false',
    })
  })

  describe.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('range reads on %s', (_key, makeProvider, record) => {
    const START_SECONDS = NOW_SECONDS - 30 * DAY_SECONDS + 71_040
    const START_MS = START_SECONDS * 1_000

    it.each<[PortfolioHistoryRange, string, number, number]>([
      ['24h', '1h', 24, HOUR_SECONDS],
      ['7d', '1h', 168, HOUR_SECONDS],
      ['30d', '1d', 30, DAY_SECONDS],
    ])('includes the first partial bucket in %s PnL with and without bounds', async (range, resolution, buckets, bucketSeconds) => {
      const start = NOW_SECONDS - buckets * bucketSeconds
      const baseline = start - (start % bucketSeconds)
      const snapshots = [
        pnlSnapshot({ timestamp: baseline, volume: 100 }),
        ...Array.from({ length: buckets - 1 }, (_, index) =>
          pnlSnapshot({
            timestamp: baseline + (index + 1) * bucketSeconds,
            trade_pnl: -0.041541,
            volume: 150,
          })
        ),
        pnlSnapshot({
          timestamp: baseline + buckets * bucketSeconds,
          trade_pnl: -1.38018,
          volume: 500,
        }),
      ]
      overrideFetch((url) => {
        if (!url.includes('/api/v1/pnl')) {
          return undefined
        }
        const query = new URL(url).searchParams
        const from = Number(query.get('start_timestamp'))
        const countBack = Number(query.get('count_back'))
        expect(countBack).toBe(buckets + 1)
        // Stress the sizing hint: one fewer snapshot drops the baseline.
        const pnl = snapshots
          .filter(({ timestamp }) => timestamp > from)
          .slice(-countBack)
        return respond({ code: 200, resolution, pnl })
      })
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range,
      })
      const bounded = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range,
        bounds: { start: start * 1_000, end: NOW_MS },
      })

      expect(history.opening).toBeUndefined()
      expect(history.points[0]).toMatchObject({
        timestamp: baseline * 1_000,
        pnl: '0',
        netTransfers: '0',
      })
      expect(history.points[0]).toEqual(bounded.opening)
      expect(history.totalPnl).toBe('-1.38018')
      expect(history.totalPnl).toBe(bounded.totalPnl)
      expect(history.volume).toBe('400')
    })

    it.each<[PortfolioHistoryRange, string, number, number]>([
      ['24h', '1h', 25, START_SECONDS - HOUR_SECONDS],
      ['7d', '1h', 169, START_SECONDS - HOUR_SECONDS],
      ['30d', '1d', 31, START_SECONDS - DAY_SECONDS],
      ['all', '1d', 1000, START_SECONDS - DAY_SECONDS],
    ])('requests %s at resolution %s from one bucket before the start through the end, with count_back %s', async (range, resolution, countBack, startTimestamp) => {
      overrideFetch((url) =>
        url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
      )
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range,
        bounds: { start: START_MS, end: NOW_MS },
      })

      expect(history.opening).toBeUndefined()
      expect(history.points).toEqual(EXPECTED_HISTORY.points)
      const [call] = pnlCalls()
      expect(pnlCalls()).toHaveLength(1)
      expect(Object.fromEntries(new URL(call.url).searchParams)).toEqual({
        by: 'index',
        value: '42',
        resolution,
        start_timestamp: String(startTimestamp),
        end_timestamp: String(NOW_SECONDS),
        count_back: String(countBack),
        ignore_transfers: 'false',
      })
    })

    it('returns the latest snapshot at or before the start as the opening', async () => {
      overrideFetch((url) =>
        url.includes('/api/v1/pnl')
          ? respond({
              code: 200,
              resolution: '1d',
              pnl: [
                pnlSnapshot({ timestamp: START_SECONDS - 71_040, inflow: 100 }),
                pnlSnapshot({
                  timestamp: START_SECONDS - 71_040 + DAY_SECONDS,
                  trade_pnl: 20,
                  inflow: 100,
                }),
              ],
            })
          : undefined
      )
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '30d',
        bounds: { start: START_MS, end: NOW_MS },
      })

      expect(history).toEqual({
        range: '30d',
        opening: {
          timestamp: (START_SECONDS - 71_040) * 1_000,
          accountValue: '480',
          pnl: '0',
          netTransfers: '0',
        },
        points: [
          {
            timestamp: (START_SECONDS - 71_040 + DAY_SECONDS) * 1_000,
            accountValue: '500',
            pnl: '20',
            netTransfers: '0',
          },
        ],
        volume: '0',
        totalPnl: '20',
      })
    })

    it('floors sub-second bounds to whole seconds', async () => {
      overrideFetch((url) =>
        url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
      )
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '30d',
        bounds: { start: START_MS + 999, end: NOW_MS - 1 },
      })

      const [call] = pnlCalls()
      const query = new URL(call.url).searchParams
      expect(query.get('start_timestamp')).toBe(
        String(START_SECONDS - DAY_SECONDS)
      )
      expect(query.get('end_timestamp')).toBe(String(NOW_SECONDS - 1))
    })

    it('sends a start_timestamp of 0 when the bucket before the start is before the epoch', async () => {
      overrideFetch((url) =>
        url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
      )
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '30d',
        bounds: { start: 0, end: NOW_MS },
      })

      const [call] = pnlCalls()
      const query = new URL(call.url).searchParams
      expect(query.get('start_timestamp')).toBe('0')
      expect(query.get('end_timestamp')).toBe(String(NOW_SECONDS))
      expect(query.get('count_back')).toBe('31')
    })
  })

  it('falls back to the standard token when /api/v1/pnl rejects the read-only token', async () => {
    overrideFetch((url, init) => {
      if (!url.includes('/api/v1/pnl')) {
        return undefined
      }
      return sentToken(init)?.startsWith('ro-')
        ? respond({ code: 21100, message: 'account not found' }, 401)
        : respond(PNL_PAYLOAD)
    })
    const provider = lighterProvider({ storage: await storageWithApiKey() })
    provider.bind(STUB_CLIENT)

    const history = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range: '24h',
    })

    expect(history).toEqual({ range: '24h', ...EXPECTED_HISTORY })
    const calls = pnlCalls()
    expect(calls).toHaveLength(2)
    expect(authHeader(calls[0])).toBe('ro-readonly-lighter')
    expect(authHeader(calls[1])).toMatch(/^std-\d+$/)
  })

  it('falls back to the standard token when /api/v1/pnl answers 200 with code 20013', async () => {
    overrideFetch((url, init) => {
      if (!url.includes('/api/v1/pnl')) {
        return undefined
      }
      return sentToken(init)?.startsWith('ro-')
        ? respond({ code: 20013, message: 'invalid auth string' })
        : respond(PNL_PAYLOAD)
    })
    const provider = lighterProvider({ storage: await storageWithApiKey() })
    provider.bind(STUB_CLIENT)

    const history = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range: '24h',
    })

    expect(history).toEqual({ range: '24h', ...EXPECTED_HISTORY })
    const calls = pnlCalls()
    expect(calls).toHaveLength(2)
    expect(authHeader(calls[0])).toBe('ro-readonly-lighter')
    expect(authHeader(calls[1])).toMatch(/^std-\d+$/)
  })

  it('rejects when the getAccount read fails, although /api/v1/pnl answers', async () => {
    overrideFetch((url) => {
      if (url.includes('/api/v1/accountLimits')) {
        return new Response('boom', { status: 500 })
      }
      return url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
    })
    const provider = lighterProvider({ storage: await storageWithApiKey() })
    provider.bind(STUB_CLIENT)

    const err = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range: '24h',
    })
      .then(() => undefined)
      .catch((e) => e)
    expect(err).toBeInstanceOf(PerpsError)
    expect(err.code).toBe(PerpsErrorCode.ThirdPartyError)
  })

  it('returns no points when Lighter answers a null pnl list', async () => {
    overrideFetch((url) =>
      url.includes('/api/v1/pnl')
        ? respond({ code: 200, resolution: '1h', pnl: null })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('pre-created-token'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getPortfolioHistory!({ address: ADDRESS, range: '24h' })
    ).resolves.toEqual({
      range: '24h',
      points: [],
      volume: '0',
      totalPnl: undefined,
    })
    expect(pnlCalls()).toHaveLength(1)
  })
})

describe('LighterProvider — direct-REST (no LI.FI backend fallback)', () => {
  it('hits Lighter mainnet by default', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await provider.getAccount({ address: ADDRESS })
    for (const call of recorded) {
      expect(call.url).toMatch(/^https:\/\/mainnet\.zklighter\.elliot\.ai\//)
    }
  })

  it('respects a custom `restUrl` override', async () => {
    const provider = lighterProvider({
      restUrl: 'https://testnet.zklighter.elliot.ai',
    })
    provider.bind(STUB_CLIENT)
    await provider.getAccount({ address: ADDRESS })
    for (const call of recorded) {
      expect(call.url).toMatch(/^https:\/\/testnet\.zklighter\.elliot\.ai\//)
    }
  })
})

describe('LighterProvider — normalisation', () => {
  // getMarketsContext / getAssets normalisation now happens server-side (LI.FI backend
  // calls Lighter directly, maps to generic types, caches in Valkey, returns
  // post-mapped shape). Plugin delegates these methods to the core SDK
  // service, so there's nothing left to normalise in this package.

  it('emits a base64url cursor on getActivity when upstream provides one', async () => {
    // Re-stub fetch to return a deposits cursor
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/deposit/history')) {
        return respond({
          code: 0,
          deposits: [
            {
              id: 'd1',
              asset_id: 3,
              amount: '100',
              timestamp: 1700000000000,
              status: 'completed',
              l1_tx_hash: '0xabc',
            },
          ],
          cursor: 'next-deposits-cursor',
        })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({ code: 0, withdraws: [] })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: [] })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: [] })
      }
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
      throw new Error(`Unhandled URL in test: ${u}`)
    })

    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const result = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT],
    })
    expect(result.pagination.hasMore).toBe(true)
    expect(result.pagination.cursor).toBeTypeOf('string')
    expect(result.items).toHaveLength(1)
    const [item] = result.items
    expect(item.type).toBe(ActivityType.DEPOSIT)
    if (item.type !== ActivityType.DEPOSIT) {
      throw new Error('expected a deposit activity')
    }
    expect(item.explorerLink).toBe('https://etherscan.io/tx/0xabc')
  })
})

describe('LighterProvider — getFills logos and realized PnL', () => {
  const BTC_LOGO = 'https://cdn.test/btc.svg'
  const MARKETS_WITH_LOGO = {
    markets: [
      {
        ...MARKETS_RESPONSE.markets[0],
        baseAsset: {
          ...MARKETS_RESPONSE.markets[0].baseAsset,
          logoURI: BTC_LOGO,
        },
      },
    ],
  }

  // Viewer (account 42) closes a long: was long 1 @ entry 40000, sells 1 @
  // 50000 → realized PnL (50000 - 40000) × 1 = 10000.
  const REDUCING_TRADE = {
    trade_id: 9,
    trade_id_str: '9',
    tx_hash: '0xfeed',
    type: 'trade',
    market_id: 0,
    size: '1',
    price: '50000',
    usd_amount: '50000',
    ask_id: 7,
    bid_id: 8,
    ask_id_str: '7',
    bid_id_str: '8',
    ask_client_id_str: '0',
    bid_client_id_str: '0',
    ask_account_id: 42,
    bid_account_id: 0,
    is_maker_ask: false,
    block_height: 1,
    timestamp: 1_700_000_000_000,
    taker_fee: 0.5,
    maker_fee: 0.2,
    // µs, not ms — `timestamp` above is the millisecond field.
    transaction_time: 1_700_000_000_034_471,
    taker_position_size_before: '1',
    maker_position_size_before: '0',
    taker_entry_quote_before: '40000',
    maker_entry_quote_before: '0',
  }

  it('threads the backend registry logoURI onto fills and derives realizedPnl', async () => {
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_LOGO)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/trades')) {
        return respond({ code: 0, next_cursor: '', trades: [REDUCING_TRADE] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const result = await provider.getFills({ address: ADDRESS })

    expect(result.items).toHaveLength(1)
    expect(result.items[0].market.baseAsset.logoURI).toBe(BTC_LOGO)
    expect(result.items[0].realizedPnl).toBe('10000')
  })
})

describe('LighterProvider — getFills unresolvable market rows', () => {
  // The market registry is cached per client and warns once per unresolved id,
  // so every test needs its own client to see its own warning.
  let client: PerpsSDKClient
  beforeEach(() => {
    client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
  })

  const DELISTED_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: '1',
    isDelisted: true,
    baseAsset: {
      ...MARKETS_RESPONSE.markets[0].baseAsset,
      id: '1',
      displaySymbol: 'OLD',
    },
  }

  const tradeRow = (tradeId: number, marketId: number) => ({
    ...TRADES_RESPONSE.trades[0],
    trade_id: tradeId,
    trade_id_str: String(tradeId),
    market_id: marketId,
  })

  interface TradesStub {
    trades?: unknown[]
    markets?: unknown
    tradesStatus?: number
  }

  const stubTrades = (stub: TradesStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(stub.markets ?? MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/trades')) {
        if (stub.tradesStatus !== undefined) {
          return respond(
            { code: 500, message: 'upstream down' },
            stub.tradesStatus
          )
        }
        return respond({ code: 0, next_cursor: '', trades: stub.trades ?? [] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('drops a trade row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubTrades({ trades: [tradeRow(7, 999), tradeRow(8, 0)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getFills({ address: ADDRESS })

    expect(items.map((i) => i.id)).toEqual(['8'])
    expect(warn).toHaveBeenCalledWith("[lighter] unknown market id '999'")
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('keeps a fill on a delisted market', async () => {
    stubTrades({
      markets: { markets: [...MARKETS_RESPONSE.markets, DELISTED_MARKET] },
      trades: [tradeRow(9, 1)],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getFills({ address: ADDRESS })

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id: '9',
      market: { id: '1', isDelisted: true },
    })
  })

  it('propagates a failed trades fetch instead of returning an empty page', async () => {
    stubTrades({ tradesStatus: 400 })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    await expect(provider.getFills({ address: ADDRESS })).rejects.toThrow(
      PerpsError
    )
  })
})

describe('LighterProvider — null wire lists', () => {
  const ACCOUNT_WITH_NULL_LISTS = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      { ...ACCOUNT_PAYLOAD.accounts[0], positions: null, assets: null },
    ],
  }

  const ACCOUNT_WITH_OPEN_ORDER = {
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

  it('getPositions returns no positions when the account lists are null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/account?')
        ? respond(ACCOUNT_WITH_NULL_LISTS)
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(provider.getPositions({ address: ADDRESS })).resolves.toEqual(
      expect.objectContaining({ positions: [] })
    )
  })

  it('getAccount reports a zero balance when the account assets are null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/account?')
        ? respond(ACCOUNT_WITH_NULL_LISTS)
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.positions).toEqual([])
  })

  it('getOrders returns no orders when the active-orders list is null', async () => {
    overrideFetch((u) => {
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_WITH_OPEN_ORDER)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({ code: 0, next_cursor: '', orders: null })
      }
      return undefined
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const orders = await provider.getOrders({ address: ADDRESS })
    expect(orders.orders).toEqual([])
  })

  it('getOrder reports OrderNotFound when both order lists are null', async () => {
    overrideFetch((u) => {
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_WITH_OPEN_ORDER)
      }
      if (
        u.includes('/api/v1/accountActiveOrders') ||
        u.includes('/api/v1/accountInactiveOrders')
      ) {
        return respond({ code: 0, next_cursor: '', orders: null })
      }
      return undefined
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrder({ address: ADDRESS, id: '404' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
  })

  it('getFills returns no fills when the trades list is null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/trades')
        ? respond({ code: 0, next_cursor: '', trades: null })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const fills = await provider.getFills({ address: ADDRESS })
    expect(fills.items).toEqual([])
    expect(fills.pagination.hasMore).toBe(false)
  })

  it('getActivity returns no items when every history list is null', async () => {
    overrideFetch((u) => {
      if (u.includes('/api/v1/deposit/history')) {
        return respond({ code: 0, deposits: null })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({ code: 0, withdraws: null })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: null })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: null })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: null })
      }
      return undefined
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const activity = await provider.getActivity({ address: ADDRESS })
    expect(activity.items).toEqual([])
    expect(activity.pagination.hasMore).toBe(false)
  })

  it.each([
    [ActivityType.DEPOSIT, '/api/v1/deposit/history', { deposits: null }],
    [ActivityType.WITHDRAWAL, '/api/v1/withdraw/history', { withdraws: null }],
    [
      ActivityType.FUNDING,
      '/api/v1/positionFunding',
      { position_fundings: null },
    ],
    [ActivityType.LIQUIDATION, '/api/v1/liquidations', { liquidations: null }],
    [ActivityType.TRANSFER, '/api/v1/transfer/history', { transfers: null }],
  ])('getActivity tolerates a null list on %s', async (type, path, body) => {
    overrideFetch((u) =>
      u.includes(path) ? respond({ code: 0, ...body }) : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [type],
    })
    expect(activity.items).toEqual([])
  })

  it('maps a liquidation row whose nested position list is null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/liquidations')
        ? respond({
            code: 0,
            liquidations: [
              {
                id: 5,
                market_id: 0,
                type: 'partial',
                trade: {
                  price: '30000.5',
                  size: '0.25',
                  taker_fee: '1.5',
                  maker_fee: '0',
                  transaction_time: 1700000000000000,
                },
                info: {
                  positions: null,
                  risk_info_before: {
                    cross_risk_parameters: {
                      total_account_value: '4821.75',
                    },
                  },
                },
                executed_at: 1700000000000,
              },
            ],
          })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })
    expect(items).toHaveLength(1)
    const [item] = items
    if (item.type !== ActivityType.LIQUIDATION) {
      throw new Error('expected a liquidation activity')
    }
    expect(item.leverageType).toBeUndefined()
  })
})

describe('LighterProvider — history market filters', () => {
  it('sends no market filter on positionFunding and keeps the wildcard on liquidations', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING, ActivityType.LIQUIDATION],
    })

    const funding = recorded.find((r) =>
      r.url.includes('/api/v1/positionFunding')
    )
    expect(funding).toBeDefined()
    expect(funding?.url).not.toContain('market_id')

    const liquidations = recorded.find((r) =>
      r.url.includes('/api/v1/liquidations')
    )
    expect(liquidations?.url).toContain(
      `market_id=${LIGHTER_ALL_MARKETS_WILDCARD}`
    )
  })

  it('keeps the wildcard market filter on accountInactiveOrders', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountInactiveOrders')
        ? respond({ code: 0, next_cursor: '', orders: [] })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrder({ address: ADDRESS, id: '404' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })

    const inactive = recorded.find((r) =>
      r.url.includes('/api/v1/accountInactiveOrders')
    )
    expect(inactive?.url).toContain(`market_id=${LIGHTER_ALL_MARKETS_WILDCARD}`)
  })
})
