import {
  divideDecimalString,
  isDecimalStringGreaterThan,
  numberToDecimalString,
  subtractDecimalString,
  timestampToIsoString,
} from '@lifi/perps-sdk'
import {
  type MarketDisplay,
  OrderStatus,
  OrderType,
  type TwapOrder,
} from '@lifi/perps-types'
import type { TxflowTwapState } from '../types/wire.js'
import { toOrderSide } from './side.js'

/**
 * Map a running TWAP from a `twapStates` frame. The frame lists only running
 * TWAPs, so the status is open, or partly filled once a slice executed.
 *
 * @throws {PerpsError} `ValidationError` for a size that is not a finite
 *   number. The caller drops the row.
 * @public
 */
export const mapTwapState = (
  twapId: string,
  state: TxflowTwapState,
  market: MarketDisplay
): TwapOrder => {
  const originalSize = numberToDecimalString(state.sz)
  const filledSize = numberToDecimalString(state.executedSz)
  const executed = isDecimalStringGreaterThan(filledSize, '0')
  const startedAt = timestampToIsoString(state.timestamp)
  return {
    orderId: twapId,
    market,
    type: OrderType.TWAP,
    side: toOrderSide(state.side),
    status: executed ? OrderStatus.PARTIALLY_FILLED : OrderStatus.OPEN,
    originalSize,
    remainingSize: subtractDecimalString(originalSize, filledSize),
    filledSize,
    ...(executed
      ? {
          averagePrice: divideDecimalString(
            numberToDecimalString(state.executedNtl),
            filledSize
          ),
        }
      : {}),
    reduceOnly: state.reduceOnly,
    createdAt: startedAt,
    updatedAt: startedAt,
    startedAt,
    durationSeconds: state.minutes * 60,
  }
}
