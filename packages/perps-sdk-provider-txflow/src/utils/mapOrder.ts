import {
  isDecimalStringGreaterThan,
  PerpsError,
  subtractDecimalString,
  timestampToIsoString,
  triggerConditionFor,
} from '@lifi/perps-sdk'
import {
  type MarketDisplay,
  type Order,
  type OrderBase,
  OrderSide,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  TimeInForce,
  type TriggerOrder,
} from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import type { TxflowOrder } from '../types/wire.js'

const venueError = (message: string): PerpsError => {
  const error = new PerpsError(PerpsErrorCode.ThirdPartyError, message)
  error.tool = TXFLOW_PROVIDER_KEY
  return error
}

const TRIGGER_TYPES: Readonly<Record<string, TriggerOrder['type']>> = {
  'Take Profit Market': OrderType.TAKE_PROFIT_MARKET,
  'Take Profit Limit': OrderType.TAKE_PROFIT_LIMIT,
  'Stop Market': OrderType.STOP_MARKET,
  'Stop Limit': OrderType.STOP_LIMIT,
}

// A trigger row names its kind in `triggerType` and its execution in
// `orderType`. A standalone stop carries no `triggerType`.
const triggerOrderType = (row: TxflowOrder): TriggerOrder['type'] => {
  const isMarket = row.orderType === 'Market'
  if (row.triggerType === 'Take Profit') {
    return isMarket ? OrderType.TAKE_PROFIT_MARKET : OrderType.TAKE_PROFIT_LIMIT
  }
  return isMarket ? OrderType.STOP_MARKET : OrderType.STOP_LIMIT
}

/**
 * Map a TxFlow order status. Open rows carry `Open`; history rows carry
 * lower-case statuses. An unknown `...canceled` or `...rejected` status maps by
 * its suffix; any other unknown status throws.
 *
 * @public
 */
export const mapOrderStatus = (
  status: string
): Pick<OrderBase, 'status' | 'statusReason'> => {
  const value = status.toLowerCase()
  switch (value) {
    case 'open':
    case 'pending':
    case 'untriggered':
      return { status: OrderStatus.OPEN }
    case 'filled':
      return { status: OrderStatus.FILLED }
    case 'triggered':
      return { status: OrderStatus.TRIGGERED }
    case 'canceled':
      return { status: OrderStatus.CANCELLED, statusReason: 'Cancelled.' }
    case 'rejected':
      return { status: OrderStatus.REJECTED, statusReason: 'Rejected.' }
    default:
      if (value.endsWith('canceled')) {
        return {
          status: OrderStatus.CANCELLED,
          statusReason: 'Cancelled by the venue.',
        }
      }
      if (value.endsWith('rejected')) {
        return {
          status: OrderStatus.REJECTED,
          statusReason: 'Rejected by the venue.',
        }
      }
      throw venueError(`Unknown TxFlow order status: ${status}`)
  }
}

const mapTimeInForce = (tif: string): TimeInForce => {
  switch (tif.toUpperCase()) {
    case 'GTC':
    case 'GTD':
      return TimeInForce.GTC
    case 'IOC':
    case 'FRONTENDMARKET':
      return TimeInForce.IOC
    case 'ALO':
      return TimeInForce.POST_ONLY
    default:
      throw venueError(`Unknown TxFlow time in force: ${tif}`)
  }
}

/**
 * Map a TxFlow order row from `frontendOpenOrders` or `historicalOrders`.
 * `sz` is the remaining size, so the filled size is `origSz - sz`. The
 * `filledAmount` field is a notional, not a size, and is not read.
 *
 * @throws {PerpsError} `ThirdPartyError` for an unknown status, order type or
 *   time in force. The caller drops the row.
 * @public
 */
export function mapOrder(
  row: TxflowOrder,
  status: string,
  market: MarketDisplay,
  updatedAt: number = row.timestamp
): Order {
  const filledSize = subtractDecimalString(row.origSz, row.sz)
  const base: OrderBase = {
    orderId: String(row.oid),
    ...(row.cloid ? { clientOrderId: row.cloid } : {}),
    market,
    side: row.side === 'B' ? OrderSide.BUY : OrderSide.SELL,
    ...mapOrderStatus(status),
    originalSize: row.origSz,
    remainingSize: row.sz,
    filledSize,
    ...(isDecimalStringGreaterThan(filledSize, '0') && row.avgFillPrice
      ? { averagePrice: row.avgFillPrice }
      : {}),
    reduceOnly: row.reduceOnly,
    createdAt: timestampToIsoString(row.timestamp),
    updatedAt: timestampToIsoString(updatedAt),
  }

  const triggerType = row.isTrigger
    ? triggerOrderType(row)
    : TRIGGER_TYPES[row.orderType]
  if (triggerType !== undefined) {
    const isLimit =
      triggerType === OrderType.TAKE_PROFIT_LIMIT ||
      triggerType === OrderType.STOP_LIMIT
    return {
      ...base,
      type: triggerType,
      triggerPrice: row.triggerPx,
      triggerCondition: triggerConditionFor(triggerType, base.side),
      ...(isLimit ? { limitPrice: row.limitPx } : {}),
    }
  }
  if (row.orderType !== 'Limit' && row.orderType !== 'Market') {
    throw venueError(`Unknown TxFlow order type: ${row.orderType}`)
  }
  return {
    ...base,
    type: row.orderType === 'Market' ? OrderType.MARKET : OrderType.LIMIT,
    price: row.limitPx,
    timeInForce:
      row.orderType === 'Market' ? TimeInForce.IOC : mapTimeInForce(row.tif),
  }
}
