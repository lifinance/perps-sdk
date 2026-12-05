import {
  buildPortfolioHistoryWindow,
  isDecimalString,
  safeSubtractDecimalString,
  subtractDecimalString,
  warnSkippedVenueRow,
} from '@lifi/perps-sdk'
import type {
  DecimalString,
  PortfolioHistoryBounds,
  PortfolioHistoryPoint,
  PortfolioHistoryRange,
  PortfolioHistoryResponse,
} from '@lifi/perps-types'
import { ONDO_PROVIDER_KEY } from '../constants.js'
import type {
  OndoPortfolioGraphPoint,
  OndoPortfolioSummary,
} from '../types/wire.js'

const summaryVolume = (
  summary: OndoPortfolioSummary,
  range: PortfolioHistoryRange
): string | undefined => {
  switch (range) {
    case '7d':
      return summary.volume7d
    case '30d':
      return summary.volume30d
    case 'all':
      return summary.volumeAllTime
    case '24h':
      return undefined
  }
}

const POINT_ROW = 'portfolio point'

interface TimedPoint {
  timestamp: number
  point: OndoPortfolioGraphPoint & { totalPnL: DecimalString }
}

/** A point with a valid time and `totalPnL`, or `undefined` with a warning. A
 * point without a decimal `totalPnL` cannot give a rebased `pnl`. */
const toTimedPoint = (
  point: OndoPortfolioGraphPoint
): TimedPoint | undefined => {
  const timestamp = Date.parse(point.time)
  if (Number.isNaN(timestamp)) {
    warnSkippedVenueRow(ONDO_PROVIDER_KEY, POINT_ROW, 'time', point.time, {
      expected: 'timestamp',
    })
    return undefined
  }
  if (!isDecimalString(point.totalPnL)) {
    warnSkippedVenueRow(
      ONDO_PROVIDER_KEY,
      POINT_ROW,
      'totalPnL',
      point.totalPnL,
      { expected: 'decimal' }
    )
    return undefined
  }
  return { timestamp, point: { ...point, totalPnL: point.totalPnL } }
}

const mapPoint = (
  { timestamp, point }: TimedPoint,
  baseline: string | undefined,
  pnlBaseline: DecimalString
): PortfolioHistoryPoint => {
  const netFlow = getCumulativeNetFlow(point)
  const netTransfers =
    baseline === undefined || netFlow === undefined
      ? undefined
      : safeSubtractDecimalString(netFlow, baseline)
  return {
    timestamp,
    accountValue: point.marginBalance,
    // Both inputs passed `isDecimalString`, so the subtraction cannot throw.
    pnl: subtractDecimalString(point.totalPnL, pnlBaseline),
    ...(netTransfers === undefined ? {} : { netTransfers }),
  }
}

const getCumulativeNetFlow = (
  point: OndoPortfolioGraphPoint
): string | undefined =>
  isDecimalString(point.allTimeDeposits) &&
  isDecimalString(point.allTimeWithdrawals)
    ? safeSubtractDecimalString(point.allTimeDeposits, point.allTimeWithdrawals)
    : undefined

/**
 * Join the `/v1/portfolio/summary/graph` series with the `/v1/portfolio/summary`
 * totals for `range`.
 *
 * - Points are returned oldest first. A point with an invalid time or
 *   `totalPnL` is skipped with a warning.
 * - Ondo's graph `totalPnL` is all-time, so each `pnl` is its change from the
 *   earliest retained point. `netTransfers` uses the same point as its
 *   baseline.
 * - `totalPnl` is the `pnl` of the last returned point. The summary route
 *   takes no range parameter, so its own `totalPnL` is all-time and unused.
 * - Ondo reports no 24-hour volume, so `volume` is absent for `'24h'`.
 * - With `bounds`, the graph can come from a wider preset than `range`: the
 *   latest point at or before `start` is the opening, and only the points
 *   after `start` through `end` remain.
 */
export const mapPortfolioHistory = (
  range: PortfolioHistoryRange,
  graph: OndoPortfolioGraphPoint[],
  summary: OndoPortfolioSummary,
  bounds?: PortfolioHistoryBounds
): PortfolioHistoryResponse => {
  const timed = graph
    .flatMap((point) => toTimedPoint(point) ?? [])
    .sort((a, b) => a.timestamp - b.timestamp)
  const first = timed[0]
  const baseline =
    first === undefined ? undefined : getCumulativeNetFlow(first.point)
  const points =
    first === undefined
      ? []
      : timed.map((entry) => mapPoint(entry, baseline, first.point.totalPnL))
  if (bounds === undefined) {
    return {
      range,
      points,
      volume: summaryVolume(summary, range),
      totalPnl: points.at(-1)?.pnl,
    }
  }
  const window = buildPortfolioHistoryWindow(ONDO_PROVIDER_KEY, points, bounds)
  return {
    range,
    ...window,
    volume: summaryVolume(summary, range),
    totalPnl: window.points.at(-1)?.pnl,
  }
}
