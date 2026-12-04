import {
  absDecimalString,
  buildPosition,
  calculatePositionRoe,
  isDecimalString,
  isDecimalStringGreaterThan,
  warnSkippedVenueRow,
} from '@lifi/perps-sdk'
import type { PerpsMarketDisplay, Position } from '@lifi/perps-types'
import { MarginMode, PositionSide } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import { type TxflowAssetPosition, TxflowMarginType } from '../types/wire.js'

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
  const roe = calculatePositionRoe(mapped)
  return roe === undefined ? mapped : { ...mapped, returnOnEquity: roe }
}
