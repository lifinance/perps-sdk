import {
  absDecimalString,
  buildPosition,
  calculateInitialMarginRoe,
  isDecimalString,
  isDecimalStringGreaterThan,
  remarkPositionValues,
  warnSkippedVenueRow,
} from '@lifi/perps-sdk'
import type { PerpsMarketDisplay, Position } from '@lifi/perps-types'
import { MarginMode, PositionSide } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import { type TxflowAssetPosition, TxflowMarginType } from '../types/wire.js'

/** ROE percentage from entry notional and the venue leverage. @public */
export const calculateRoe = (position: Position): string | undefined => {
  const { unrealizedPnl, size, entryPrice, leverage } = position
  if (
    !isDecimalString(unrealizedPnl) ||
    !isDecimalStringGreaterThan(size, '0') ||
    !isDecimalStringGreaterThan(entryPrice, '0') ||
    leverage === undefined ||
    !isDecimalString(leverage) ||
    !isDecimalStringGreaterThan(leverage, '0')
  ) {
    return undefined
  }
  return calculateInitialMarginRoe(unrealizedPnl, size, entryPrice, leverage)
}

/** Recalculate mark fields and ROE without changing the snapshot margin. @public */
export const remarkPosition = (
  position: Position,
  markPrice: string
): Position => {
  const remarked = remarkPositionValues(position, markPrice)
  if (remarked === position) {
    return position
  }
  const roe = calculateRoe(remarked)
  if (roe !== undefined) {
    remarked.returnOnEquity = roe
  }
  return remarked
}

/**
 * Map a TxFlow `clearinghouseState` position. The sign of `szi` gives the
 * side. A row with an invalid or zero size gives `undefined`.
 *
 * @public
 */
export const mapPosition = (
  row: TxflowAssetPosition,
  market: PerpsMarketDisplay
): Position | undefined => {
  const { position } = row
  if (
    !isDecimalString(position.szi) ||
    !isDecimalStringGreaterThan(absDecimalString(position.szi), '0')
  ) {
    warnSkippedVenueRow(TXFLOW_PROVIDER_KEY, 'position', 'szi', position.szi, {
      marketId: market.id,
    })
    return undefined
  }
  const mapped = buildPosition({
    market,
    side: isDecimalStringGreaterThan('0', position.szi)
      ? PositionSide.SHORT
      : PositionSide.LONG,
    size: absDecimalString(position.szi),
    entryPrice: position.entryPx,
    markPrice: position.markPx,
    positionValue: position.positionValue,
    ...(position.liquidationPx !== null &&
    isDecimalStringGreaterThan(position.liquidationPx, '0')
      ? { liquidationPrice: position.liquidationPx }
      : {}),
    unrealizedPnl: position.unrealizedPnl,
    leverage: String(position.leverage.value),
    marginUsed: position.marginUsed,
    marginMode:
      position.leverage.type === TxflowMarginType.ISOLATED
        ? MarginMode.ISOLATED
        : MarginMode.CROSS,
  })
  const roe = calculateRoe(mapped)
  return roe === undefined ? mapped : { ...mapped, returnOnEquity: roe }
}
