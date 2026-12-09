import type { PortfolioHistoryRange } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import type {
  OndoPortfolioGraphPoint,
  OndoPortfolioSummary,
} from '../types/wire.js'
import { mapPortfolioHistory } from './mapPortfolioHistory.js'

const point = (
  overrides: Partial<OndoPortfolioGraphPoint>
): OndoPortfolioGraphPoint => ({
  time: '2025-03-04T00:00:00Z',
  marginBalance: '4800.00',
  totalPnL: '180.00',
  realizedPnl: '200.00',
  netInvested: '4620.00',
  fillVolume: '240000.00',
  allTimeDeposits: '5000.00',
  allTimeWithdrawals: '500.00',
  ...overrides,
})

const SUMMARY: OndoPortfolioSummary = {
  marginBalance: '4950.00',
  netInvested: '4750.00',
  totalPnL: '9999.00',
  realizedPnl: '250.00',
  volume7d: '15000.00',
  volume30d: '85000.00',
  volumeAllTime: '250000.00',
}

const GRAPH = [
  point({}),
  point({
    time: '2025-03-05T00:00:00Z',
    marginBalance: '4950.00',
    totalPnL: '232.00',
  }),
]

describe('mapPortfolioHistory', () => {
  it.each<[PortfolioHistoryRange, string | undefined]>([
    ['24h', undefined],
    ['7d', '15000.00'],
    ['30d', '85000.00'],
    ['all', '250000.00'],
  ])('selects the %s volume field from the summary', (range, volume) => {
    expect(mapPortfolioHistory(range, GRAPH, SUMMARY).volume).toBe(volume)
  })

  it('maps each graph point and takes the window totalPnl from the last one', () => {
    expect(mapPortfolioHistory('7d', GRAPH, SUMMARY)).toEqual({
      range: '7d',
      points: [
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
      ],
      volume: '15000.00',
      totalPnl: '52',
    })
  })

  it('maps pnl as the change from the first point, so the series starts at 0', () => {
    const result = mapPortfolioHistory(
      '7d',
      [
        point({ totalPnL: '-1.82274' }),
        point({ time: '2025-03-05T00:00:00Z', totalPnL: '-1.85' }),
        point({ time: '2025-03-06T00:00:00Z', totalPnL: '-1.892537' }),
      ],
      SUMMARY
    )

    expect(result.points.map((p) => p.pnl)).toEqual([
      '0',
      '-0.02726',
      '-0.069797',
    ])
    expect(result.totalPnl).toBe('-0.069797')
  })

  it('reports no totalPnl without graph points', () => {
    expect(mapPortfolioHistory('30d', [], SUMMARY)).toEqual({
      range: '30d',
      points: [],
      volume: '85000.00',
      totalPnl: undefined,
    })
  })

  it('skips a point with an invalid time and warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const history = mapPortfolioHistory(
      '7d',
      [point({ time: 'yesterday' }), GRAPH[1]],
      SUMMARY
    )

    expect(history.points).toEqual([
      {
        timestamp: Date.parse('2025-03-05T00:00:00Z'),
        accountValue: '4950.00',
        pnl: '0',
        netTransfers: '0',
      },
    ])
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('keeps a point with an invalid marginBalance as the raw venue string', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const history = mapPortfolioHistory(
      '7d',
      [point({ marginBalance: 'n/a' }), GRAPH[1]],
      SUMMARY
    )

    expect(history.points).toEqual([
      {
        timestamp: Date.parse('2025-03-04T00:00:00Z'),
        accountValue: 'n/a',
        pnl: '0',
        netTransfers: '0',
      },
      {
        timestamp: Date.parse('2025-03-05T00:00:00Z'),
        accountValue: '4950.00',
        pnl: '52',
        netTransfers: '0',
      },
    ])
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  it.each([
    '',
    'n/a',
    '1e3',
  ])('skips a point with an invalid totalPnL: %j', (invalid) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const history = mapPortfolioHistory(
      '7d',
      [
        point({}),
        point({ time: '2025-03-05T00:00:00Z', totalPnL: invalid }),
        point({ time: '2025-03-06T00:00:00Z', totalPnL: '200.00' }),
      ],
      SUMMARY
    )

    expect(history.points.map((p) => [p.timestamp, p.pnl])).toEqual([
      [Date.parse('2025-03-04T00:00:00Z'), '0'],
      [Date.parse('2025-03-06T00:00:00Z'), '20'],
    ])
    expect(history.totalPnl).toBe('20')
    warn.mockRestore()
  })

  it('rebases on the first point with a valid totalPnL', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const history = mapPortfolioHistory(
      '7d',
      [point({ totalPnL: '' }), GRAPH[1]],
      SUMMARY
    )

    expect(history.points.map((p) => p.pnl)).toEqual(['0'])
    expect(history.totalPnl).toBe('0')
    warn.mockRestore()
  })

  it('reports no points or totalPnl when every totalPnL is invalid', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const history = mapPortfolioHistory(
      '7d',
      [point({ totalPnL: '' }), point({ time: '2025-03-05', totalPnL: '-' })],
      SUMMARY
    )

    expect(history.points).toEqual([])
    expect(history.totalPnl).toBeUndefined()
    warn.mockRestore()
  })

  it('keeps the sign when pnl crosses below the first point', () => {
    const history = mapPortfolioHistory(
      '7d',
      [
        point({}),
        point({ time: '2025-03-05T00:00:00Z', totalPnL: '232.00' }),
        point({ time: '2025-03-06T00:00:00Z', totalPnL: '100.00' }),
      ],
      SUMMARY
    )

    expect(history.points.map((p) => p.pnl)).toEqual(['0', '52', '-80'])
    expect(history.totalPnl).toBe('-80')
  })

  it('orders points by time and rebases on the earliest one', () => {
    const history = mapPortfolioHistory(
      '7d',
      [
        point({ time: '2025-03-06T00:00:00Z', totalPnL: '100.00' }),
        point({ time: '2025-03-05T00:00:00Z', totalPnL: '232.00' }),
        point({}),
      ],
      SUMMARY
    )

    expect(history.points.map((p) => [p.timestamp, p.pnl])).toEqual([
      [Date.parse('2025-03-04T00:00:00Z'), '0'],
      [Date.parse('2025-03-05T00:00:00Z'), '52'],
      [Date.parse('2025-03-06T00:00:00Z'), '-80'],
    ])
    expect(history.totalPnl).toBe('-80')
  })

  it('calculates exact inflow and outflow relative to the first retained point', () => {
    const result = mapPortfolioHistory(
      'all',
      [
        point({ time: 'invalid', allTimeDeposits: '9000' }),
        point({
          allTimeDeposits: '9007199254740993.1',
          allTimeWithdrawals: '0.1',
        }),
        point({
          time: '2025-03-05',
          allTimeDeposits: '9007199254740993.3',
          allTimeWithdrawals: '0.1',
        }),
        point({
          time: '2025-03-06',
          allTimeDeposits: '9007199254740993.3',
          allTimeWithdrawals: '0.5',
        }),
      ],
      SUMMARY
    )
    expect(result.points.map((p) => p.netTransfers)).toEqual([
      '0',
      '0.2',
      '-0.2',
    ])
  })

  it('retains other fields when transfer totals are invalid', () => {
    const result = mapPortfolioHistory(
      'all',
      [
        point({}),
        point({ time: '2025-03-05', allTimeWithdrawals: 'n/a' }),
        point({ time: '2025-03-06', allTimeDeposits: '5001' }),
      ],
      SUMMARY
    )
    expect(result.points.map((p) => p.netTransfers)).toEqual([
      '0',
      undefined,
      '1',
    ])
    expect(result.points[1]).toEqual({
      timestamp: Date.parse('2025-03-05'),
      accountValue: '4800.00',
      pnl: '0',
    })
  })

  it.each([
    '',
    'NaN',
    '1e3',
  ])('does not replace an invalid first baseline: %s', (invalid) => {
    const result = mapPortfolioHistory(
      'all',
      [point({ allTimeDeposits: invalid }), GRAPH[1]],
      SUMMARY
    )
    expect(result.points.every((p) => !('netTransfers' in p))).toBe(true)
    expect(result.totalPnl).toBe('52')
  })

  describe('with bounds', () => {
    const BOUNDED_GRAPH = [
      point({
        time: '2025-03-03T00:00:00Z',
        marginBalance: '4700.00',
        totalPnL: '0.00',
        allTimeDeposits: '4900.00',
      }),
      point({ allTimeDeposits: '5000.00' }),
      GRAPH[1],
      point({
        time: '2025-03-06T00:00:00Z',
        marginBalance: '4990.00',
        totalPnL: '300.00',
      }),
    ]
    const BOUNDS = {
      start: Date.parse('2025-03-04T12:00:00Z'),
      end: Date.parse('2025-03-05T12:00:00Z'),
    }

    it('returns the latest point at or before the start as the opening, rebased, and drops points after the end', () => {
      expect(mapPortfolioHistory('7d', BOUNDED_GRAPH, SUMMARY, BOUNDS)).toEqual(
        {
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
              pnl: '52',
              netTransfers: '0',
            },
          ],
          volume: '15000.00',
          totalPnl: '52',
        }
      )
    })

    it('gives the same window when the first point has a nonzero totalPnL', () => {
      const shifted = BOUNDED_GRAPH.map((p) => ({
        ...p,
        totalPnL: (Number(p.totalPnL) - 1.82274).toFixed(5),
      }))

      expect(mapPortfolioHistory('7d', shifted, SUMMARY, BOUNDS)).toEqual(
        mapPortfolioHistory('7d', BOUNDED_GRAPH, SUMMARY, BOUNDS)
      )
    })

    it('returns no opening when every point is after the start', () => {
      const result = mapPortfolioHistory(
        '7d',
        BOUNDED_GRAPH.slice(2),
        SUMMARY,
        BOUNDS
      )

      expect(result.opening).toBeUndefined()
      expect(result.points).toEqual([
        {
          timestamp: Date.parse('2025-03-05T00:00:00Z'),
          accountValue: '4950.00',
          pnl: '0',
          netTransfers: '0',
        },
      ])
    })

    it('keeps transfers unavailable after an invalid first baseline', () => {
      const result = mapPortfolioHistory(
        '7d',
        [
          point({ time: '2025-03-03T00:00:00Z', allTimeDeposits: 'NaN' }),
          ...BOUNDED_GRAPH.slice(1),
        ],
        SUMMARY,
        BOUNDS
      )

      expect(result.opening?.netTransfers).toBeUndefined()
      expect(result.points.every((p) => !('netTransfers' in p))).toBe(true)
    })
  })
})
