import {
  isDecimalStringGreaterThan,
  isUnsignedIntegerString,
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
import {
  type TxflowOrder,
  TxflowOrderStatus,
  TxflowOrderType,
  TxflowSide,
  TxflowTimeInForce,
  TxflowTriggerType,
} from '../types/wire.js'
import { buildTxflowError } from './txflowError.js'

const venueError = (message: string) =>
  buildTxflowError(PerpsErrorCode.ThirdPartyError, message)

const TRIGGER_TYPES: Readonly<
  Partial<Record<TxflowOrderType, TriggerOrder['type']>>
> = {
  [TxflowOrderType.TAKE_PROFIT_MARKET]: OrderType.TAKE_PROFIT_MARKET,
  [TxflowOrderType.TAKE_PROFIT_LIMIT]: OrderType.TAKE_PROFIT_LIMIT,
  [TxflowOrderType.STOP_MARKET]: OrderType.STOP_MARKET,
  [TxflowOrderType.STOP_LIMIT]: OrderType.STOP_LIMIT,
}

// A trigger row names its kind in `triggerType` and its execution in
// `orderType`. A standalone stop carries no `triggerType`.
const triggerOrderType = (row: TxflowOrder): TriggerOrder['type'] => {
  const isMarket = row.orderType === TxflowOrderType.MARKET
  if (row.triggerType === TxflowTriggerType.TAKE_PROFIT) {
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
    case TxflowOrderStatus.OPEN:
    case TxflowOrderStatus.PENDING:
    case TxflowOrderStatus.UNTRIGGERED:
      return { status: OrderStatus.OPEN }
    case TxflowOrderStatus.PARTIAL_FILLED:
      return { status: OrderStatus.PARTIALLY_FILLED }
    case TxflowOrderStatus.FILLED:
      return { status: OrderStatus.FILLED }
    case TxflowOrderStatus.TRIGGERED:
      return { status: OrderStatus.TRIGGERED }
    case TxflowOrderStatus.CANCELED:
      return { status: OrderStatus.CANCELLED, statusReason: 'Cancelled.' }
    case TxflowOrderStatus.REJECTED:
      return { status: OrderStatus.REJECTED, statusReason: 'Rejected.' }
    default:
      if (value.endsWith(TxflowOrderStatus.CANCELED)) {
        return {
          status: OrderStatus.CANCELLED,
          statusReason: 'Cancelled by the venue.',
        }
      }
      if (value.endsWith(TxflowOrderStatus.REJECTED)) {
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
    case TxflowTimeInForce.GTC:
    case TxflowTimeInForce.GTD:
      return TimeInForce.GTC
    case TxflowTimeInForce.IOC:
    case TxflowTimeInForce.FRONTEND_MARKET:
      return TimeInForce.IOC
    case TxflowTimeInForce.ALO:
      return TimeInForce.POST_ONLY
    default:
      throw venueError(`Unknown TxFlow time in force: ${tif}`)
  }
}

/**
 * Parse a TxFlow order id. The venue sends ids as JSON integers, so an id above
 * `Number.MAX_SAFE_INTEGER` lost its precision before the SDK read it.
 *
 * @throws {PerpsError} `ThirdPartyError` for an id that is not a safe
 *   non-negative integer.
 * @internal
 */
export const parseOrderId = (oid: number | string): string => {
  const value = typeof oid === 'number' ? oid : Number(oid)
  if (
    (typeof oid === 'string' && !isUnsignedIntegerString(oid)) ||
    !Number.isSafeInteger(value) ||
    value < 0
  ) {
    throw venueError(`TxFlow order id is not a safe integer: ${oid}`)
  }
  return String(value)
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
    orderId: parseOrderId(row.oid),
    ...(row.cloid ? { clientOrderId: row.cloid } : {}),
    market,
    side: row.side === TxflowSide.BUY ? OrderSide.BUY : OrderSide.SELL,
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
  if (
    row.orderType !== TxflowOrderType.LIMIT &&
    row.orderType !== TxflowOrderType.MARKET
  ) {
    throw venueError(`Unknown TxFlow order type: ${row.orderType}`)
  }
  const isMarket = row.orderType === TxflowOrderType.MARKET
  return {
    ...base,
    type: isMarket ? OrderType.MARKET : OrderType.LIMIT,
    price: row.limitPx,
    timeInForce: isMarket ? TimeInForce.IOC : mapTimeInForce(row.tif),
  }
}
