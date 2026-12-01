import {
  buildFill,
  classifyFillFromPosition,
  isDecimalStringZero,
  timestampToIsoString,
} from '@lifi/perps-sdk'
import {
  type Fill,
  LiquidityRole,
  type MarketDisplay,
  OrderSide,
} from '@lifi/perps-types'
import { type TxflowFill, TxflowSide, TxflowTradeSide } from '../types/wire.js'

/**
 * Map a TxFlow fill. `tradeSide` gives the liquidity role; the legacy
 * `crossed` field is always `null`. `fee` excludes the builder fee, which
 * comes as `builderFee` only on a fill that paid it.
 *
 * @public
 */
export const mapFill = (fill: TxflowFill, market: MarketDisplay): Fill => {
  const asset = fill.feeToken
  const side = fill.side === TxflowSide.BUY ? OrderSide.BUY : OrderSide.SELL
  return buildFill(
    {
      id: String(fill.tid),
      orderId: String(fill.oid),
      market,
      side,
      size: fill.sz,
      price: fill.px,
      liquidity:
        fill.tradeSide === TxflowTradeSide.MAKER
          ? LiquidityRole.MAKER
          : LiquidityRole.TAKER,
      filledSize: fill.sz,
      fee: { amount: fill.fee, asset },
      ...(fill.builderFee === undefined
        ? {}
        : { builderFee: { amount: fill.builderFee, asset } }),
      realizedPnl: isDecimalStringZero(fill.closedPnl) ? null : fill.closedPnl,
      startPosition: fill.startPosition,
      ...(fill.leverage === undefined
        ? {}
        : { leverage: String(fill.leverage) }),
      classification: classifyFillFromPosition(
        fill.startPosition,
        side,
        fill.sz
      ),
      createdAt: timestampToIsoString(fill.time),
    },
    fill.leverage === undefined ? undefined : String(fill.leverage)
  )
}
