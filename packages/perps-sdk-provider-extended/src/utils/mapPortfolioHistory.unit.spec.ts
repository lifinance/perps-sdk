import { describe, expect, it } from 'vitest'
import { mapPortfolioHistory } from './mapPortfolioHistory.js'

const DAY_9 = Date.UTC(2026, 11, 9)
const DAY_10 = Date.UTC(2026, 11, 10)
const DAY_11 = Date.UTC(2026, 11, 11)

describe('mapPortfolioHistory', () => {
  it('skips a date without a valid sample in both charts', () => {
    const history = mapPortfolioHistory(
      '7d',
      [
        { date: '2026-12-11', value: '3' },
        { date: 'not-a-date', value: '9' },
        { date: '2026-12-09', value: '1' },
        { date: '2026-12-10', value: 'NaN' },
        { date: '2026-12-12', value: '4' },
      ],
      [
        { date: '2026-12-09', value: '0' },
        { date: '2026-12-10', value: '0.5' },
        { date: '2026-12-11', value: '2' },
      ]
    )

    expect(history.points).toEqual([
      { timestamp: DAY_9, accountValue: '1', pnl: '0' },
      { timestamp: DAY_11, accountValue: '3', pnl: '2' },
    ])
    expect(history.totalPnl).toBe('2')
  })

  it('cuts a bounded read and makes PnL relative to the opening sample', () => {
    const history = mapPortfolioHistory(
      '30d',
      [
        { date: '2026-12-09', value: '1' },
        { date: '2026-12-10', value: '2' },
        { date: '2026-12-11', value: '3' },
      ],
      [
        { date: '2026-12-09', value: '0.5' },
        { date: '2026-12-10', value: '1.5' },
        { date: '2026-12-11', value: '2.5' },
      ],
      { start: DAY_9, end: DAY_10 }
    )

    expect(history).toEqual({
      range: '30d',
      opening: { timestamp: DAY_9, accountValue: '1', pnl: '0' },
      points: [{ timestamp: DAY_10, accountValue: '2', pnl: '1' }],
      totalPnl: '1',
    })
  })
})
