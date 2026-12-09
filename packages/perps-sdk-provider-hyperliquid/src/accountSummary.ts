import {
  addDecimalString,
  PerpsError,
  subtractDecimalString,
  unknownToDecimalString,
} from '@lifi/perps-sdk'
import type {
  AccountResponse,
  AccountSummary,
  Balance,
  DecimalString,
  HyperliquidAccountConfig,
  Position,
} from '@lifi/perps-types'
import { PerpsErrorCode } from '@lifi/perps-types'
import { PROVIDER_KEY } from './constants.js'
import { isUnifiedAbstraction } from './utils/abstractionMode.js'
import { perpsTotals, sumUnrealizedPnl } from './utils/venueTotals.js'

const sumValueUsd = (balances: readonly Balance[]): DecimalString =>
  balances.reduce(
    (sum, balance) =>
      addDecimalString(
        sum,
        unknownToDecimalString(
          balance.valueUsd,
          'balance.valueUsd',
          PROVIDER_KEY
        )
      ),
    '0'
  )

const hyperliquidConfig = (
  account: AccountResponse
): HyperliquidAccountConfig => {
  if (account.config.provider !== 'hyperliquid') {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `Hyperliquid account summary received a '${account.config.provider}' account config`
    )
  }
  return account.config
}

const getAvailableMargin = (
  config: HyperliquidAccountConfig,
  accountValue: DecimalString,
  marginUsed: DecimalString
): DecimalString => {
  if (!isUnifiedAbstraction(config.abstractionMode)) {
    return subtractDecimalString(accountValue, marginUsed)
  }
  if (config.spotAvailableMargin === undefined) {
    const error = new PerpsError(
      PerpsErrorCode.SDKError,
      `Hyperliquid '${config.abstractionMode}' account snapshot is missing \`spotAvailableMargin\`.`
    )
    error.tool = PROVIDER_KEY
    throw error
  }
  return unknownToDecimalString(
    config.spotAvailableMargin,
    'spotAvailableMargin',
    PROVIDER_KEY
  )
}

/**
 * Roll a Hyperliquid account and its open positions up into an
 * {@link AccountSummary}, from the venue figures the response carries.
 *
 * @throws {PerpsError} `SDKError` for a non-Hyperliquid account, a pooled
 * account without `spotAvailableMargin`, or an invalid venue figure.
 * @public
 */
export function getAccountSummary(
  account: AccountResponse,
  positions: Position[]
): AccountSummary {
  const config = hyperliquidConfig(account)
  const { accountValue, marginUsed } = perpsTotals(config.dexStates)

  return {
    portfolioValue: addDecimalString(
      sumValueUsd(account.collateralBalances),
      sumValueUsd(account.balances)
    ),
    availableMargin: getAvailableMargin(config, accountValue, marginUsed),
    marginUsed,
    unrealizedPnl: sumUnrealizedPnl(positions),
  }
}
