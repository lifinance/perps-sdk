import { PerpsError, subtractDecimalString } from '@lifi/perps-sdk'
import type {
  AccountResponse,
  AccountSummary,
  DecimalString,
} from '@lifi/perps-types'
import { PerpsErrorCode } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from './constants.js'
import type { TxflowMarginSummary } from './types/wire.js'

/** Unrealized PnL of a TxFlow account: equity minus the collateral. @internal */
export const calculateUnrealizedPnl = (
  summary: TxflowMarginSummary
): DecimalString =>
  subtractDecimalString(summary.accountValue, summary.totalRawUsd)

const ZERO_SUMMARY: AccountSummary = {
  portfolioValue: '0',
  availableMargin: '0',
  marginUsed: '0',
  unrealizedPnl: '0',
}

/**
 * Roll a TxFlow account up into an {@link AccountSummary} from the venue
 * balance figures. An account without a balance summarizes as zero.
 *
 * @throws {PerpsError} `SDKError` for an account of another provider.
 * @public
 */
export function getAccountSummary(account: AccountResponse): AccountSummary {
  if (account.config.provider !== TXFLOW_PROVIDER_KEY) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `TxFlow account summary received a '${account.config.provider}' account config`
    )
  }
  const balance = account.config.balance
  if (balance === undefined) {
    return ZERO_SUMMARY
  }
  return {
    portfolioValue: balance.accountValue,
    availableMargin: balance.availableToTrade,
    marginUsed: balance.totalMarginUsed,
    unrealizedPnl: balance.unrealizedPnl,
  }
}
