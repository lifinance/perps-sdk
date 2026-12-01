import {
  absDecimalString,
  divideDecimalString,
  timestampToIsoString,
} from '@lifi/perps-sdk'
import {
  ActivityType,
  type Asset,
  type DepositActivity,
  type FundingActivity,
  type MarketDisplay,
  type WithdrawalActivity,
} from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import {
  TXFLOW_LEDGER_COMPLETED_STATUS,
  type TxflowFunding,
  TxflowLedgerDeltaType,
  type TxflowLedgerUpdate,
} from '../types/wire.js'

/**
 * Map a completed TxFlow deposit or withdrawal ledger row, or `null` for
 * another row type or a row that is not complete. A withdrawal row's
 * `amount` is what left for the destination; TxFlow takes the flat fee from
 * the requested amount and reports it as `fee`.
 *
 * @public
 */
export const mapLedgerUpdate = (
  row: TxflowLedgerUpdate,
  collateral: Asset
): DepositActivity | WithdrawalActivity | null => {
  const { delta } = row
  if (
    delta.type !== TxflowLedgerDeltaType.DEPOSIT &&
    delta.type !== TxflowLedgerDeltaType.WITHDRAW
  ) {
    return null
  }
  if (delta.status.toLowerCase() !== TXFLOW_LEDGER_COMPLETED_STATUS) {
    return null
  }
  const base = {
    id: row.hash,
    provider: TXFLOW_PROVIDER_KEY,
    timestamp: timestampToIsoString(row.time),
    asset: collateral,
    amount: absDecimalString(delta.amount),
  }
  if (delta.type === TxflowLedgerDeltaType.DEPOSIT) {
    return { ...base, type: ActivityType.DEPOSIT }
  }
  return {
    ...base,
    type: ActivityType.WITHDRAWAL,
    fee: { amount: delta.fee, asset: collateral.displaySymbol },
  }
}

/**
 * Map a TxFlow funding row. `amount` is signed as the activity is: negative
 * when the account paid.
 *
 * @public
 */
export const mapFunding = (
  row: TxflowFunding,
  market: MarketDisplay
): FundingActivity => ({
  id: `${row.coin}-${row.time}`,
  provider: TXFLOW_PROVIDER_KEY,
  timestamp: timestampToIsoString(row.time),
  type: ActivityType.FUNDING,
  market,
  amount: row.amount,
  positionSize: row.szi,
  // TxFlow reports the rate in percent.
  fundingRate: divideDecimalString(row.fundingRate, '100'),
})
