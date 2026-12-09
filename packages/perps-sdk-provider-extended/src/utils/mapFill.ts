import {
  buildFill,
  isDecimalStringGreaterThan,
  timestampToIsoString,
} from '@lifi/perps-sdk'
import {
  type Fill,
  FillClassification,
  type FillLiquidation,
  LiquidationMethod,
  LiquidityRole,
  type MarketDisplay,
  OrderSide,
} from '@lifi/perps-types'
import { type ExtendedTrade, ExtendedTradeType } from '../types/wire.js'
import { mapSide } from './mapSide.js'

// The liquidated account trades as the taker; the maker of a forced trade is
// its counterparty (the Extended Vault, or the deleveraged profitable trader).
// Extended reports no liquidation method and no mark price on a forced trade.
const mapFillLiquidation = (
  trade: ExtendedTrade
): FillLiquidation | undefined => {
  if (!trade.isTaker) {
    return undefined
  }
  switch (trade.tradeType) {
    case ExtendedTradeType.LIQUIDATION:
      return {}
    case ExtendedTradeType.DELEVERAGE:
      return { method: LiquidationMethod.DELEVERAGE }
    default:
      return undefined
  }
}

/**
 * Map an Extended trade to a {@link Fill}. Extended charges the fee in the
 * market's quote asset. The trade does not say how it changed the position,
 * so the classification is the bare side. The taker side of a liquidation or
 * deleverage trade carries {@link Fill.liquidation}.
 *
 * @public
 */
export const mapFill = (trade: ExtendedTrade, market: MarketDisplay): Fill => {
  const asset = market.quoteAsset.displaySymbol
  const side = mapSide(trade.side)
  const liquidation = mapFillLiquidation(trade)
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
      ...(liquidation === undefined ? {} : { liquidation }),
    },
    undefined
  )
}
