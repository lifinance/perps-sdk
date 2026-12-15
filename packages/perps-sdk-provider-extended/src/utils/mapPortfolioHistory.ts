import {
  buildPortfolioHistoryWindow,
  isDecimalString,
  warnSkippedVenueRow,
} from '@lifi/perps-sdk'
import type {
  PortfolioHistoryBounds,
  PortfolioHistoryPoint,
  PortfolioHistoryRange,
  PortfolioHistoryResponse,
} from '@lifi/perps-types'
import { EXTENDED_PROVIDER_KEY } from '../constants.js'
import type { ExtendedChartPoint } from '../types/wire.js'

const POINT_ROW = 'portfolio chart point'

const toResponse = (
  range: PortfolioHistoryRange,
  points: PortfolioHistoryPoint[],
  bounds: PortfolioHistoryBounds | undefined
): PortfolioHistoryResponse => {
  if (bounds === undefined) {
    return { range, points, totalPnl: points.at(-1)?.pnl }
  }
  const window = buildPortfolioHistoryWindow(
    EXTENDED_PROVIDER_KEY,
    points,
    bounds
  )
  return { range, ...window, totalPnl: window.points.at(-1)?.pnl }
}

/**
 * Join Extended's daily equity and cumulative PnL charts on their dates, oldest
 * first. Each date becomes its midnight UTC. A date without a valid sample in
 * both charts is skipped with a warning. Extended's cumulative PnL already
 * starts at the window's start, so it passes through unchanged.
 */
export const mapPortfolioHistory = (
  range: PortfolioHistoryRange,
  equities: ExtendedChartPoint[],
  pnl: ExtendedChartPoint[],
  bounds?: PortfolioHistoryBounds
): PortfolioHistoryResponse => {
  const pnlByDate = new Map(pnl.map((point) => [point.date, point.value]))
  const points = equities
    .flatMap((equity): PortfolioHistoryPoint[] => {
      const timestamp = Date.parse(`${equity.date}T00:00:00Z`)
      if (Number.isNaN(timestamp)) {
        warnSkippedVenueRow(
          EXTENDED_PROVIDER_KEY,
          POINT_ROW,
          'date',
          equity.date,
          {
            expected: 'timestamp',
          }
        )
        return []
      }
      const value = pnlByDate.get(equity.date)
      if (!isDecimalString(equity.value)) {
        warnSkippedVenueRow(
          EXTENDED_PROVIDER_KEY,
          POINT_ROW,
          'equity',
          equity.value
        )
        return []
      }
      if (!isDecimalString(value)) {
        warnSkippedVenueRow(EXTENDED_PROVIDER_KEY, POINT_ROW, 'pnl', value)
        return []
      }
      return [{ timestamp, accountValue: equity.value, pnl: value }]
    })
    .sort((a, b) => a.timestamp - b.timestamp)
  return toResponse(range, points, bounds)
}
