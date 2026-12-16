import {
  createMemoryStorage,
  PerpsError,
  type PerpsSDKClient,
} from '@lifi/perps-sdk'
import {
  ActivityType,
  DepositStatus,
  PerpsErrorCode,
  type PortfolioHistoryRange,
} from '@lifi/perps-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ADDRESS,
  API_URL,
  AUTH_TOKEN,
  authHeaderOf,
  DEPOSIT_RESULT,
  envelope,
  FUNDING_RESULT,
  fetchMock,
  LIQUIDATION_RESULT,
  loggedInProvider,
  MARKET_DISPLAY,
  MARKETS_RESPONSE,
  ONDO_COLLATERAL_ASSET,
  PORTFOLIO_GRAPH_RESULT,
  PORTFOLIO_SUMMARY_RESULT,
  POSITION_RESULT,
  type Recorded,
  recorded,
  respond,
  sessionRejectedError,
  venueMock,
  WITHDRAWAL_RESULT,
} from '../test/OndoProviderFixtures.js'
import { OndoTokenStore } from './auth/OndoTokenStore.js'
import { ondoProvider } from './OndoProvider.js'
import type { OndoPortfolioGraphPoint } from './types/wire.js'

describe('OndoProvider — getPortfolioHistory', () => {
  const EXPECTED_POINTS = [
    {
      timestamp: Date.parse('2025-03-04T00:00:00Z'),
      accountValue: '4800.00',
      pnl: '0',
      netTransfers: '0',
    },
    {
      timestamp: Date.parse('2025-03-05T00:00:00Z'),
      accountValue: '4950.00',
      pnl: '52',
      netTransfers: '0',
    },
  ]

  it.each<[PortfolioHistoryRange, string | undefined]>([
    ['24h', undefined],
    ['7d', '15000.00'],
    ['30d', '85000.00'],
    ['all', '250000.00'],
  ])('reads the %s graph and summary inside the session and maps the window volume', async (range, volume) => {
    const { provider } = await loggedInProvider()
    const history = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range,
    })

    expect(history).toEqual({
      range,
      points: EXPECTED_POINTS,
      volume,
      totalPnl: '52',
    })

    const graphCall = recorded.find((r) =>
      r.url.includes('/v1/portfolio/summary/graph')
    ) as Recorded
    const summaryCall = recorded.find(
      (r) =>
        r.url.includes('/v1/portfolio/summary') && !r.url.includes('/graph')
    ) as Recorded
    expect(new URL(graphCall.url).searchParams.get('range')).toBe(range)
    expect(authHeaderOf(graphCall)).toBe('Bearer ondo-jwt-token')
    expect(authHeaderOf(summaryCall)).toBe('Bearer ondo-jwt-token')
  })

  describe('with bounds', () => {
    const graphPoint = (
      time: string,
      marginBalance: string,
      totalPnL: string,
      allTimeDeposits: string
    ): OndoPortfolioGraphPoint => ({
      ...PORTFOLIO_GRAPH_RESULT[0],
      time,
      marginBalance,
      totalPnL,
      allTimeDeposits,
    })
    /** Each preset starts at its own first day; the venue has no point before 03-03. */
    const GRAPH_BY_RANGE: Record<
      string,
      OndoPortfolioGraphPoint[] | undefined
    > = {
      '24h': [
        graphPoint('2025-03-05T00:00:00Z', '4950.00', '52.00', '5000.00'),
      ],
      '7d': [
        graphPoint('2025-03-03T00:00:00Z', '4700.00', '0.00', '4900.00'),
        graphPoint('2025-03-04T00:00:00Z', '4800.00', '100.00', '5000.00'),
        graphPoint('2025-03-05T00:00:00Z', '4950.00', '250.00', '5000.00'),
        graphPoint('2025-03-06T00:00:00Z', '4990.00', '290.00', '5000.00'),
      ],
    }
    const START = Date.parse('2025-03-04T12:00:00Z')
    const END = Date.parse('2025-03-05T12:00:00Z')
    const graphRanges = () =>
      recorded
        .filter((r) => r.url.includes('/v1/portfolio/summary/graph'))
        .map((r) => new URL(r.url).searchParams.get('range'))

    /** Answer each graph preset from `GRAPH_BY_RANGE`, unless `override` answers it. */
    const installGraphFetch = (
      override: (range: string) => Response | undefined = () => undefined
    ) =>
      fetchMock.mockImplementation(async (url: string | URL, init) => {
        const u = String(url)
        recorded.push({ url: u, init })
        if (u.includes('/v1/portfolio/summary/graph')) {
          const range = new URL(u).searchParams.get('range') ?? ''
          return (
            override(range) ?? respond(envelope(GRAPH_BY_RANGE[range] ?? null))
          )
        }
        if (u.includes('/v1/portfolio/summary')) {
          return respond(envelope(PORTFOLIO_SUMMARY_RESULT))
        }
        return respond(envelope([]))
      })

    beforeEach(() => {
      installGraphFetch()
    })

    it('reads one graph when the native preset holds the opening point, and drops points after the end', async () => {
      const { provider } = await loggedInProvider()
      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '7d',
        bounds: { start: START, end: END },
      })

      expect(history).toEqual({
        range: '7d',
        opening: {
          timestamp: Date.parse('2025-03-04T00:00:00Z'),
          accountValue: '4800.00',
          pnl: '0',
          netTransfers: '0',
        },
        points: [
          {
            timestamp: Date.parse('2025-03-05T00:00:00Z'),
            accountValue: '4950.00',
            pnl: '150',
            netTransfers: '0',
          },
        ],
        volume: '15000.00',
        totalPnl: '150',
      })
      expect(graphRanges()).toEqual(['7d'])
    })

    it('reads the next wider preset when the native preset starts after the bounds start', async () => {
      const { provider } = await loggedInProvider()
      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '24h',
        bounds: { start: START, end: END },
      })

      expect(history).toEqual({
        range: '24h',
        opening: {
          timestamp: Date.parse('2025-03-04T00:00:00Z'),
          accountValue: '4800.00',
          pnl: '0',
          netTransfers: '0',
        },
        points: [
          {
            timestamp: Date.parse('2025-03-05T00:00:00Z'),
            accountValue: '4950.00',
            pnl: '150',
            netTransfers: '0',
          },
        ],
        volume: undefined,
        totalPnl: '150',
      })
      expect(graphRanges()).toEqual(['24h', '7d'])
    })

    it('returns the native points without an opening when no preset reaches the bounds start', async () => {
      const { provider } = await loggedInProvider()
      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '24h',
        bounds: {
          start: Date.parse('2025-03-01T00:00:00Z'),
          end: Date.parse('2025-03-05T12:00:00Z'),
        },
      })

      expect(history).toEqual({
        range: '24h',
        points: [
          {
            timestamp: Date.parse('2025-03-05T00:00:00Z'),
            accountValue: '4950.00',
            pnl: '0',
            netTransfers: '0',
          },
        ],
        volume: undefined,
        totalPnl: '0',
      })
      expect(history.opening).toBeUndefined()
      expect(graphRanges()).toEqual(['24h', '7d', '30d', 'all'])
    })

    it('skips a wider graph read that fails, warns, and keeps the next wider preset', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      installGraphFetch((range) => {
        if (range === '7d') {
          return respond({ success: false, error: 'graph unavailable' }, 500)
        }
        return range === '30d'
          ? respond(envelope(GRAPH_BY_RANGE['7d']))
          : undefined
      })
      const { provider } = await loggedInProvider()

      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '24h',
        bounds: { start: START, end: END },
      })

      expect(history.opening).toEqual({
        timestamp: Date.parse('2025-03-04T00:00:00Z'),
        accountValue: '4800.00',
        pnl: '0',
        netTransfers: '0',
      })
      expect(history.points.map((p) => p.pnl)).toEqual(['150'])
      expect(graphRanges()).toEqual(['24h', '7d', '30d'])
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "[ondo] portfolio graph '7d' read failed, so it gives no opening sample"
        )
      )
      warn.mockRestore()
    })

    it('evicts the token and throws Unauthorized when the venue rejects the session on a wider graph read', async () => {
      installGraphFetch((range) =>
        range === '7d'
          ? respond({ success: false, error: 'token expired' }, 401)
          : undefined
      )
      const { provider, store } = await loggedInProvider()

      await expect(
        provider.getPortfolioHistory!({
          address: ADDRESS,
          range: '24h',
          bounds: { start: START, end: END },
        })
      ).rejects.toMatchObject(sessionRejectedError('portfolio history read'))
      await expect(store.get(ADDRESS)).resolves.toBeNull()
    })

    it('rejects with the abort reason when the caller aborts during a wider graph read', async () => {
      const controller = new AbortController()
      const reason = new Error('stopped')
      installGraphFetch((range) => {
        if (range === '7d') {
          controller.abort(reason)
          throw reason
        }
        return undefined
      })
      const { provider } = await loggedInProvider()

      await expect(
        provider.getPortfolioHistory!(
          {
            address: ADDRESS,
            range: '24h',
            bounds: { start: START, end: END },
          },
          { signal: controller.signal }
        )
      ).rejects.toBe(reason)
      expect(graphRanges()).toEqual(['24h', '7d'])
    })
  })
})

describe('OndoProvider — getActivity', () => {
  it('merges every movement history newest-first', async () => {
    const { provider } = await loggedInProvider()
    const activity = await provider.getActivity({ address: ADDRESS })

    expect(activity.items.map((i) => i.type)).toEqual([
      ActivityType.WITHDRAWAL,
      ActivityType.LIQUIDATION,
      ActivityType.FUNDING,
      ActivityType.DEPOSIT,
    ])
    expect(activity.items[0]).toMatchObject({
      id: 'w_1',
      asset: ONDO_COLLATERAL_ASSET,
      amount: '500.00',
    })
    expect(activity.items[1]).toMatchObject({
      id: 'liq-1',
      liquidatedNotionalPosition: '1820',
      liquidatedPositions: [{ market: MARKET_DISPLAY, size: '10' }],
    })
    expect(activity.items[2]).toMatchObject({
      id: 'funding:AAPL-USD.P:2026-07-01T12:00:00.000Z',
      amount: '-0.12',
      fundingRate: '0.0001',
    })
    expect(activity.items[3]).toMatchObject({
      id: 'deposit:0xabc123',
      asset: ONDO_COLLATERAL_ASSET,
      amount: '1000.00',
    })
    expect(activity.pagination.hasMore).toBe(false)
  })

  it.each([
    ActivityType.DEPOSIT,
    ActivityType.WITHDRAWAL,
  ])('rejects a legacy %s overflow row instead of returning its display string', async (type) => {
    const { provider } = await loggedInProvider()
    const cursor = Buffer.from(
      JSON.stringify({
        overflow: [
          {
            id: 'legacy',
            provider: 'ondo',
            timestamp: '2026-01-01T00:00:00Z',
            type,
            asset: 'USDC',
            amount: '1',
          },
        ],
      })
    ).toString('base64url')
    await expect(
      provider.getActivity({ address: ADDRESS, cursor, type: [type] })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('emits a base64url cursor carrying the overflow when limit < merged count', async () => {
    const { provider } = await loggedInProvider()
    const first = await provider.getActivity({ address: ADDRESS, limit: 1 })

    expect(first.items).toHaveLength(1)
    expect(first.items[0]?.type).toBe(ActivityType.WITHDRAWAL)
    expect(first.pagination.hasMore).toBe(true)
    expect(first.pagination.cursor).toBeTypeOf('string')

    const second = await provider.getActivity({
      address: ADDRESS,
      limit: 1,
      cursor: first.pagination.cursor,
    })
    expect(second.items[0]?.type).toBe(ActivityType.LIQUIDATION)
  })

  it('filters to the requested activity types', async () => {
    const { provider } = await loggedInProvider()
    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING],
    })
    expect(activity.items).toHaveLength(1)
    expect(activity.items[0]?.type).toBe(ActivityType.FUNDING)
  })
})

describe('OndoProvider — getActivity surface coverage', () => {
  /** Records the backend reference-data routes the default mock hides. */
  const recordAll = (
    fundings: unknown[],
    liquidations: unknown[],
    deposits: unknown = [],
    withdrawals: unknown = []
  ): string[] => {
    const urls: string[] = []
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      urls.push(u)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond({ assets: [ONDO_COLLATERAL_ASSET] })
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: venueMock.providersResult })
      }
      if (u.includes('/v1/perps/funding_fees')) {
        return respond({ success: true, result: fundings })
      }
      if (u.includes('/v1/perps/liquidation_history')) {
        return respond({ success: true, result: liquidations })
      }
      if (u.includes('/v1/wallet/deposits')) {
        return respond({ success: true, result: deposits })
      }
      if (u.includes('/v1/wallet/withdrawals')) {
        return respond({ success: true, result: withdrawals })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })
    return urls
  }

  it('maps deposits and withdrawals without pulling the market list', async () => {
    const { provider } = await loggedInProvider()
    const urls = recordAll(
      [FUNDING_RESULT],
      [LIQUIDATION_RESULT],
      [DEPOSIT_RESULT],
      [WITHDRAWAL_RESULT]
    )

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(activity.items).toEqual([
      {
        id: 'w_1',
        provider: 'ondo',
        timestamp: '2026-07-02T15:45:00.000Z',
        type: ActivityType.WITHDRAWAL,
        asset: ONDO_COLLATERAL_ASSET,
        amount: '500.00',
        fee: { amount: '1.50', asset: 'USD' },
        explorerLink: 'https://etherscan.io/tx/0xdef456',
      },
      {
        id: 'deposit:0xabc123',
        provider: 'ondo',
        timestamp: '2026-07-01T10:30:00.000Z',
        type: ActivityType.DEPOSIT,
        asset: ONDO_COLLATERAL_ASSET,
        amount: '1000.00',
        counterpartyAddress: '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF',
        explorerLink: 'https://etherscan.io/tx/0xabc123',
        txHash: '0xabc123',
        status: DepositStatus.CREDITED,
      },
    ])
    expect(urls.some((u) => u.includes('backend.test/v1/perps/markets'))).toBe(
      false
    )
  })

  it('reports no transfer activity and calls nothing upstream', async () => {
    const { provider } = await loggedInProvider()
    const urls = recordAll(
      [FUNDING_RESULT],
      [LIQUIDATION_RESULT],
      [DEPOSIT_RESULT],
      [WITHDRAWAL_RESULT]
    )

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    expect(activity.items).toEqual([])
    expect(urls).toEqual([])
  })

  it('drops a withdrawal Ondo reports as cancelled', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [], [], [{ ...WITHDRAWAL_RESULT, status: 'cancelled' }])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.WITHDRAWAL],
    })

    expect(activity.items).toEqual([])
  })

  it('pages the unpaged deposit list once without dropping or duplicating a row', async () => {
    const { provider } = await loggedInProvider()
    const urls = recordAll(
      [],
      [],
      [
        DEPOSIT_RESULT,
        { ...DEPOSIT_RESULT, txid: '0xabc124', time: '2026-07-01T11:30:00Z' },
        { ...DEPOSIT_RESULT, txid: '0xabc125', time: '2026-07-01T12:30:00Z' },
      ]
    )

    const seen: string[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const page = await provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.DEPOSIT],
        limit: 1,
        ...(cursor === undefined ? {} : { cursor }),
      })
      for (const item of page.items) {
        seen.push(item.id)
      }
      cursor = page.pagination.hasMore ? page.pagination.cursor : undefined
      pages += 1
      expect(pages).toBeLessThan(10)
    } while (cursor !== undefined)

    expect(seen).toEqual([
      'deposit:0xabc125',
      'deposit:0xabc124',
      'deposit:0xabc123',
    ])
    expect(urls.filter((u) => u.includes('/v1/wallet/deposits'))).toHaveLength(
      1
    )
  })

  it('reads a null deposit result as no deposits', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [], null, [WITHDRAWAL_RESULT])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(activity.items.map((i) => i.type)).toEqual([ActivityType.WITHDRAWAL])
  })

  it('reads a null withdrawal result as no withdrawals', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [], [DEPOSIT_RESULT], null)

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(activity.items.map((i) => i.type)).toEqual([ActivityType.DEPOSIT])
  })

  it('skips the funding call and keeps the market list for a liquidation-only request', async () => {
    const { provider } = await loggedInProvider()
    const urls = recordAll([FUNDING_RESULT], [LIQUIDATION_RESULT])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items.map((i) => i.type)).toEqual([
      ActivityType.LIQUIDATION,
    ])
    expect(urls.some((u) => u.includes('/v1/perps/funding_fees'))).toBe(false)
    expect(urls.some((u) => u.includes('backend.test/v1/perps/markets'))).toBe(
      true
    )
  })

  it('omits unavailable liquidation metrics instead of reporting zero', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [{ ...LIQUIDATION_RESULT, filledQuoteSize: undefined }])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items).toHaveLength(1)
    expect(activity.items[0]).not.toHaveProperty('liquidatedNotionalPosition')
    expect(activity.items[0]).not.toHaveProperty('accountValue')
  })

  it('drops a liquidation event that identifies no position', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [{ ...LIQUIDATION_RESULT, triggeringPositions: [] }])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items).toEqual([])
  })

  it('pages the funding and liquidation filters independently without leaking rows', async () => {
    const { provider } = await loggedInProvider()
    recordAll(
      [FUNDING_RESULT],
      [LIQUIDATION_RESULT, { ...LIQUIDATION_RESULT, id: 'liq-2' }]
    )

    const drain = async (type: ActivityType[]): Promise<string[]> => {
      const seen: string[] = []
      let cursor: string | undefined
      let pages = 0
      do {
        const page = await provider.getActivity({
          address: ADDRESS,
          type,
          limit: 1,
          ...(cursor === undefined ? {} : { cursor }),
        })
        for (const item of page.items) {
          seen.push(item.id)
        }
        cursor = page.pagination.hasMore ? page.pagination.cursor : undefined
        pages += 1
        expect(pages).toBeLessThan(10)
      } while (cursor !== undefined)
      return seen
    }

    expect(await drain([ActivityType.LIQUIDATION])).toEqual(['liq-1', 'liq-2'])
    expect(await drain([ActivityType.FUNDING])).toEqual([
      'funding:AAPL-USD.P:2026-07-01T12:00:00.000Z',
    ])
  })
})

describe('OndoProvider — getActivity unresolvable market rows', () => {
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

  interface HistoryStub {
    fundings?: unknown[]
    liquidations?: unknown[]
    markets?: unknown
    fundingStatus?: number
    liquidationStatus?: number
  }

  const stubHistory = (history: HistoryStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(history.markets ?? MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: venueMock.providersResult })
      }
      if (u.includes('/v1/perps/funding_fees')) {
        if (history.fundingStatus !== undefined) {
          return respond(
            { success: false, error: 'upstream down' },
            history.fundingStatus
          )
        }
        return respond({ success: true, result: history.fundings ?? [] })
      }
      if (u.includes('/v1/perps/liquidation_history')) {
        if (history.liquidationStatus !== undefined) {
          return respond(
            { success: false, error: 'upstream down' },
            history.liquidationStatus
          )
        }
        return respond({ success: true, result: history.liquidations ?? [] })
      }
      if (u.includes('/v1/wallet/deposits')) {
        return respond({ success: true, result: [DEPOSIT_RESULT] })
      }
      if (u.includes('/v1/wallet/withdrawals')) {
        return respond({ success: true, result: [WITHDRAWAL_RESULT] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('drops a funding row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({
      fundings: [{ ...FUNDING_RESULT, market: UNKNOWN_MARKET }, FUNDING_RESULT],
    })
    const provider = await boundProvider()

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING],
    })

    expect(activity.items).toHaveLength(1)
    expect(activity.items[0]).toMatchObject({
      id: 'funding:AAPL-USD.P:2026-07-01T12:00:00.000Z',
      market: { id: 'AAPL-USD.P' },
    })
    expect(warn).toHaveBeenCalledWith(
      `[ondo] unknown market id '${UNKNOWN_MARKET}'`
    )
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('drops a liquidation row whose only market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({
      liquidations: [
        {
          ...LIQUIDATION_RESULT,
          triggeringPositions: [{ ...POSITION_RESULT, market: UNKNOWN_MARKET }],
        },
        { ...LIQUIDATION_RESULT, id: 'liq-known' },
      ],
    })
    const provider = await boundProvider()

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items.map((i) => i.id)).toEqual(['liq-known'])
    expect(warn).toHaveBeenCalledWith(
      `[ondo] unknown market id '${UNKNOWN_MARKET}'`
    )
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('keeps the resolvable legs of a multi-market liquidation', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({
      liquidations: [
        {
          ...LIQUIDATION_RESULT,
          triggeringPositions: [
            { ...POSITION_RESULT, market: UNKNOWN_MARKET },
            POSITION_RESULT,
          ],
        },
      ],
    })
    const provider = await boundProvider()

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items).toHaveLength(1)
    expect(activity.items[0]).toMatchObject({
      id: 'liq-1',
      liquidatedPositions: [{ market: { id: 'AAPL-USD.P' } }],
    })
    warn.mockRestore()
  })

  it('keeps a funding row and a liquidation row on a delisted market', async () => {
    stubHistory({
      markets: { markets: [...MARKETS_RESPONSE.markets, DELISTED_MARKET] },
      fundings: [{ ...FUNDING_RESULT, market: DELISTED_MARKET.id }],
      liquidations: [
        {
          ...LIQUIDATION_RESULT,
          triggeringPositions: [
            { ...POSITION_RESULT, market: DELISTED_MARKET.id },
          ],
        },
      ],
    })
    const provider = await boundProvider()

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING, ActivityType.LIQUIDATION],
    })

    expect(activity.items).toHaveLength(2)
    expect(
      activity.items.find((i) => i.type === ActivityType.FUNDING)
    ).toMatchObject({ market: { id: DELISTED_MARKET.id, isDelisted: true } })
    expect(
      activity.items.find((i) => i.type === ActivityType.LIQUIDATION)
    ).toMatchObject({
      liquidatedPositions: [
        { market: { id: DELISTED_MARKET.id, isDelisted: true } },
      ],
    })
  })

  it('propagates a failed funding fetch instead of returning an empty page', async () => {
    stubHistory({ fundingStatus: 500 })
    const provider = await boundProvider()

    await expect(
      provider.getActivity({ address: ADDRESS, type: [ActivityType.FUNDING] })
    ).rejects.toThrow(PerpsError)
  })

  it('propagates a failed liquidation fetch instead of returning an empty page', async () => {
    stubHistory({ liquidationStatus: 500 })
    const provider = await boundProvider()

    await expect(
      provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.LIQUIDATION],
      })
    ).rejects.toThrow(PerpsError)
  })
})
