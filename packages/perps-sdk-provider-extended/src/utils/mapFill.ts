import {
  buildFill,
  isDecimalStringGreaterThan,
  timestampToIsoString,
} from '@lifi/perps-sdk'
import {
  type Fill,
  FillClassification,
  LiquidityRole,
  type MarketDisplay,
  OrderSide,
} from '@lifi/perps-types'
import type { ExtendedTrade } from '../types/wire.js'
import { mapSide } from './mapSide.js'

/**
 * Map an Extended trade to a {@link Fill}. Extended charges the fee in the
 * market's quote asset. The trade does not say how it changed the position,
 * so the classification is the bare side.
 *
 * @public
 */
export const mapFill = (trade: ExtendedTrade, market: MarketDisplay): Fill => {
  const asset = market.quoteAsset.displaySymbol
  const side = mapSide(trade.side)
  return buildFill(
    {
      id: String(trade.id),
      orderId: String(trade.orderId),
      market,
      side,
      size: trade.qty,
      price: trade.price,
      liquidity: trade.isTaker ? LiquidityRole.TAKER : LiquidityRole.MAKER,
      fee: { amount: trade.fee, asset },
      ...(trade.builderFee !== undefined &&
      isDecimalStringGreaterThan(trade.builderFee, '0')
        ? { builderFee: { amount: trade.builderFee, asset } }
        : {}),
      classification:
        side === OrderSide.BUY
          ? FillClassification.BUY
          : FillClassification.SELL,
      createdAt: timestampToIsoString(trade.createdTime),
    },
    undefined
  )
}
