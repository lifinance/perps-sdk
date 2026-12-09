import {
  absDecimalString,
  divideDecimalString,
  safeAbsDecimalString,
  timestampToIsoString,
} from '@lifi/perps-sdk'
import {
  ActivityType,
  type Asset,
  type DepositActivity,
  type FundingActivity,
  type LiquidationActivity,
  type MarketDisplay,
  type WithdrawalActivity,
} from '@lifi/perps-types'
import { EXTENDED_PROVIDER_KEY } from '../constants.js'
import type {
  ExtendedAssetOperation,
  ExtendedForcedTradeType,
  ExtendedFundingPayment,
  ExtendedTrade,
} from '../types/wire.js'

/**
 * Map a completed Extended deposit or withdrawal to an activity, or `null`
 * for another operation type or a status under which no value moved yet.
 * Extended holds one collateral asset, so every operation is in `collateral`.
 * Extended signs withdrawal amounts negative; the activity amount is absolute.
 *
 * @public
 */
export const mapAssetOperation = (
  operation: ExtendedAssetOperation,
  collateral: Asset
): DepositActivity | WithdrawalActivity | null => {
  if (operation.status !== 'COMPLETED') {
    return null
  }
  const base = {
    id: String(operation.id),
    provider: EXTENDED_PROVIDER_KEY,
    timestamp: timestampToIsoString(operation.time),
    asset: collateral,
    amount: absDecimalString(operation.amount),
  }
  switch (operation.type) {
    case 'DEPOSIT':
      return { ...base, type: ActivityType.DEPOSIT }
    case 'WITHDRAWAL':
      return {
        ...base,
        type: ActivityType.WITHDRAWAL,
        fee: { amount: operation.fee, asset: collateral.displaySymbol },
      }
    default:
      return null
  }
}

/**
 * Map an Extended funding payment to a funding activity. Extended signs
 * `fundingFee` as the activity does: negative when the account paid. The
 * position size is signed by side; without `size`, it is `value / markPrice`.
 *
 * @public
 */
export const mapFundingPayment = (
  payment: ExtendedFundingPayment,
  market: MarketDisplay
): FundingActivity => {
  const size = absDecimalString(
    payment.size ?? divideDecimalString(payment.value, payment.markPrice)
  )
  return {
    id: String(payment.id),
    provider: EXTENDED_PROVIDER_KEY,
    timestamp: timestampToIsoString(payment.paidTime),
    type: ActivityType.FUNDING,
    market,
    amount: payment.fundingFee,
    positionSize: payment.side === 'SHORT' ? `-${size}` : size,
    fundingRate: payment.fundingRate,
  }
}

const FORCED_TRADE_TYPES: ReadonlySet<string> =
  new Set<ExtendedForcedTradeType>(['LIQUIDATION', 'DELEVERAGE'])

/**
 * Map the taker side of an Extended liquidation or deleverage trade to a
 * liquidation activity for its market and size, or `null` for another trade.
 * The maker side is the counterparty, like in {@link mapFill}. Extended
 * reports no account value or margin mode on the trade.
 *
 * @public
 */
export const mapLiquidationTrade = (
  trade: ExtendedTrade,
  market: MarketDisplay
): LiquidationActivity | null => {
  if (!trade.isTaker || !FORCED_TRADE_TYPES.has(trade.tradeType)) {
    return null
  }
  const notional =
    trade.value === undefined ? undefined : safeAbsDecimalString(trade.value)
  return {
    id: `liquidation-${trade.id}`,
    provider: EXTENDED_PROVIDER_KEY,
    timestamp: timestampToIsoString(trade.createdTime),
    type: ActivityType.LIQUIDATION,
    ...(notional === undefined ? {} : { liquidatedNotionalPosition: notional }),
    liquidatedPositions: [{ market, size: trade.qty }],
  }
}
