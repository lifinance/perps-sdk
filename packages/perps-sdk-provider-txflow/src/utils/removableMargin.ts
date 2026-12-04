import {
  isPositionMarginAdjustable,
  isPositionMarginRemovable,
  safeAddDecimalString,
  safeDivideDecimalString,
  safeIsDecimalStringGreaterThan,
  safeMultiplyDecimalString,
  safeRoundDecimalString,
  safeSubtractDecimalString,
} from '@lifi/perps-sdk'
import type { DecimalString, Position } from '@lifi/perps-types'

const USDC_DECIMALS = 6

/**
 * TxFlow removable isolated margin: `marginUsed − entryPrice × size / leverage`,
 * less any unrealized loss (a profit adds nothing).
 *
 * @returns `undefined` for cross positions or unreadable position fields;
 *   `'0'` when nothing is removable.
 * @see https://docs.txflow.com/api/exchange/updateIsolatedMargin
 * @public
 */
export const positionRemovableMargin = (
  position: Position
): DecimalString | undefined => {
  if (!isPositionMarginAdjustable(position)) {
    return undefined
  }
  if (!isPositionMarginRemovable(position)) {
    return '0'
  }
  const notional = safeMultiplyDecimalString(position.entryPrice, position.size)
  const initialMargin =
    notional === undefined || position.leverage === undefined
      ? undefined
      : safeDivideDecimalString(notional, position.leverage)
  const headroom =
    initialMargin === undefined
      ? undefined
      : safeSubtractDecimalString(position.marginUsed, initialMargin)
  const loss = safeIsDecimalStringGreaterThan('0', position.unrealizedPnl)
  if (headroom === undefined || loss === undefined) {
    return undefined
  }
  const removable = loss
    ? safeAddDecimalString(headroom, position.unrealizedPnl)
    : headroom
  if (removable === undefined) {
    return undefined
  }
  if (safeIsDecimalStringGreaterThan(removable, '0') !== true) {
    return '0'
  }
  return safeRoundDecimalString(removable, USDC_DECIMALS, 'truncate')
}
