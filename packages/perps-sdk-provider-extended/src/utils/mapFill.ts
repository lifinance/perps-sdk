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

// Extended reports no liquidation method and no mark price on a forced trade.
const LIQUIDATIONS: Partial<Record<ExtendedTradeType, FillLiquidation>> = {
  [ExtendedTradeType.LIQUIDATION]: {},
  [ExtendedTradeType.DELEVERAGE]: { method: LiquidationMethod.DELEVERAGE },
}

/**
 * Map an Extended trade to a {@link Fill}. Extended charges the fee in the
 * market's quote asset. The trade does not say how it changed the position,
 * so the classification is the bare side. A liquidation or deleverage trade
 * carries {@link Fill.liquidation}.
 *
 * @public
 */
export const mapFill = (trade: ExtendedTrade, market: MarketDisplay): Fill => {
  const asset = market.quoteAsset.displaySymbol
  const isBuy = trade.side === 'BUY'
  const liquidation = LIQUIDATIONS[trade.tradeType]
  return buildFill(
    {
      id: String(trade.id),
      orderId: String(trade.orderId),
      market,
      side: isBuy ? OrderSide.BUY : OrderSide.SELL,
      size: trade.qty,
      price: trade.price,
      liquidity: trade.isTaker ? LiquidityRole.TAKER : LiquidityRole.MAKER,
      fee: { amount: trade.fee, asset },
      ...(trade.builderFee !== undefined &&
      isDecimalStringGreaterThan(trade.builderFee, '0')
        ? { builderFee: { amount: trade.builderFee, asset } }
        : {}),
      classification: isBuy ? FillClassification.BUY : FillClassification.SELL,
      createdAt: timestampToIsoString(trade.createdTime),
      ...(liquidation === undefined ? {} : { liquidation: { ...liquidation } }),
    },
    undefined
  )
}
