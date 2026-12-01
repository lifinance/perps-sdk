import {
  type AssetRegistry,
  ExplorerChainId,
  explorerTxUrl,
  type ProviderGetDepositStatusParams,
} from '@lifi/perps-sdk'
import type {
  DepositActivity,
  FundingActivity,
  LiquidationActivity,
  MarketDisplay,
  WithdrawalActivity,
} from '@lifi/perps-types'
import { ActivityType, DepositStatus } from '@lifi/perps-types'
import { ONDO_PROVIDER_KEY } from '../constants.js'
import type {
  OndoDepositStatus,
  OndoFundingFeeTransfer,
  OndoLiquidationEvent,
  OndoWalletDeposit,
  OndoWalletWithdrawal,
} from '../types/wire.js'
import { rowTimestampToIsoStringOrWarn } from './venueValues.js'

const activityTimestamp = (row: string, time: string): string | undefined =>
  rowTimestampToIsoStringOrWarn(row, 'time', time)

/**
 * Map an Ondo funding-fee transfer to a {@link FundingActivity}. Ondo carries
 * no transfer id on the wire, so a deterministic `funding:<market>:<ISO time>`
 * id is synthesized — funding settles at most once per market per interval,
 * so the pair is unique. A transfer with an invalid time gives `null`.
 *
 * @param market - Backend-resolved market identity for `transfer.market`.
 * @public
 */
export const mapFundingActivity = (
  transfer: OndoFundingFeeTransfer,
  market: MarketDisplay
): FundingActivity | null => {
  const timestamp = activityTimestamp('funding', transfer.time)
  if (timestamp === undefined) {
    return null
  }
  return {
    id: `funding:${transfer.market}:${timestamp}`,
    provider: ONDO_PROVIDER_KEY,
    timestamp,
    type: ActivityType.FUNDING,
    market,
    amount: transfer.amount,
    positionSize: transfer.positionSize,
    fundingRate: transfer.rate,
  }
}

/**
 * Map an Ondo liquidation event to a {@link LiquidationActivity}, or `null`
 * when the event names no triggering position or has an invalid time. Ondo margin accounts are
 * cross-only, so `leverageType` is always `'cross'`. Ondo reports no account
 * value at liquidation time, so `accountValue` stays absent. One Ondo event
 * carries the whole cross-margin cascade in `triggeringPositions`, so every
 * resolvable liquidated market and size reaches `liquidatedPositions`.
 *
 * @param resolveMarket - Market identity for an Ondo market id, or `undefined`
 * when the backend market list does not hold it. A triggering position the
 * resolver cannot identify is dropped.
 * @public
 */
export const mapLiquidationActivity = (
  event: OndoLiquidationEvent,
  resolveMarket: (market: string) => MarketDisplay | undefined
): LiquidationActivity | null => {
  const resolvedPositions = (event.triggeringPositions ?? []).flatMap((p) => {
    const market = resolveMarket(p.market)
    return market === undefined ? [] : [{ market, size: p.netQuantity }]
  })
  const [firstPosition, ...restPositions] = resolvedPositions
  if (firstPosition === undefined) {
    return null
  }
  const timestamp = activityTimestamp('liquidation', event.time)
  if (timestamp === undefined) {
    return null
  }
  return {
    id: event.id,
    provider: ONDO_PROVIDER_KEY,
    timestamp,
    type: ActivityType.LIQUIDATION,
    ...(event.filledQuoteSize === undefined
      ? {}
      : { liquidatedNotionalPosition: event.filledQuoteSize }),
    leverageType: 'cross',
    liquidatedPositions: [firstPosition, ...restPositions],
  }
}

// Ondo reports no transaction id on a deposit it has not yet matched to a
// chain transaction, so two such deposits would share the bare `deposit:`
// key. Fall back to the fields the venue does report.
const depositId = (deposit: OndoWalletDeposit): string => {
  if (deposit.txid === '') {
    return `deposit:${deposit.time}:${deposit.coin}:${deposit.size}`
  }
  return deposit.logIndex === undefined
    ? `deposit:${deposit.txid}`
    : `deposit:${deposit.txid}:${deposit.logIndex}`
}

/**
 * EVM chain per Ondo wire `chainId`. Ondo's REST spec enumerates the slug
 * values, but its response example sends the EVM chain id as a string, so both
 * forms resolve. The same id keys the explorer link. Ondo also settles on
 * Bitcoin, Solana and testnets, and a row on one of those resolves to no
 * EVM chain.
 */
const EVM_CHAIN_BY_ONDO_CHAIN_ID: Record<string, ExplorerChainId> = {
  'eth-mainnet': ExplorerChainId.ETHEREUM,
  'avax-c-chain': ExplorerChainId.AVALANCHE_C_CHAIN,
  'bsc-mainnet': ExplorerChainId.BNB_SMART_CHAIN,
  [String(ExplorerChainId.ETHEREUM)]: ExplorerChainId.ETHEREUM,
  [String(ExplorerChainId.AVALANCHE_C_CHAIN)]:
    ExplorerChainId.AVALANCHE_C_CHAIN,
  [String(ExplorerChainId.BNB_SMART_CHAIN)]: ExplorerChainId.BNB_SMART_CHAIN,
}

const ondoExplorerLink = (
  chainId: string,
  txid: string
): string | undefined => {
  const explorerChainId = EVM_CHAIN_BY_ONDO_CHAIN_ID[chainId]
  return explorerChainId === undefined
    ? undefined
    : explorerTxUrl(explorerChainId, txid)
}

const DEPOSIT_STATUS_BY_ONDO_STATUS: Record<OndoDepositStatus, DepositStatus> =
  {
    pending: DepositStatus.PENDING,
    confirmed: DepositStatus.CREDITED,
  }

/**
 * `undefined` for a status outside the REST spec. The live API drifts from the
 * spec, as the withdrawal statuses show.
 */
const parseDepositStatus = (
  status: OndoDepositStatus
): DepositStatus | undefined => DEPOSIT_STATUS_BY_ONDO_STATUS[status]

/**
 * Map a wallet deposit with registry asset identity and its on-chain
 * transaction, or `null` when its time is invalid.
 *
 * @public
 */
export const mapDepositActivity = (
  deposit: OndoWalletDeposit,
  assetRegistry: AssetRegistry
): DepositActivity | null => {
  const timestamp = activityTimestamp('deposit', deposit.time)
  if (timestamp === undefined) {
    return null
  }
  const explorerLink = ondoExplorerLink(deposit.chainId, deposit.txid)
  const status = parseDepositStatus(deposit.status)
  return {
    id: depositId(deposit),
    provider: ONDO_PROVIDER_KEY,
    timestamp,
    type: ActivityType.DEPOSIT,
    asset: assetRegistry.require(deposit.coin),
    amount: deposit.size,
    ...(deposit.fromAddress === ''
      ? {}
      : { counterpartyAddress: deposit.fromAddress }),
    ...(explorerLink === undefined ? {} : { explorerLink }),
    ...(deposit.txid === '' ? {} : { txHash: deposit.txid }),
    ...(status === undefined ? {} : { status }),
  }
}

/**
 * Status of the wallet deposits whose `txid` matches `txHash`, compared
 * without case, on the EVM chain `chainId`. One transaction can carry several
 * deposits (`logIndex`): it is `PENDING` while any of them is pending, and
 * `CREDITED` when all of them are confirmed. `undefined` when Ondo reports no
 * such deposit, or a status outside the REST spec.
 */
export const resolveDepositStatus = (
  deposits: readonly OndoWalletDeposit[],
  {
    chainId,
    txHash,
  }: Pick<ProviderGetDepositStatusParams, 'chainId' | 'txHash'>
): DepositStatus | undefined => {
  // Ondo writes '' for a deposit not yet matched to a chain transaction.
  if (txHash === '') {
    return undefined
  }
  const hash = txHash.toLowerCase()
  const statuses = deposits
    .filter(
      (row) =>
        row.txid.toLowerCase() === hash &&
        EVM_CHAIN_BY_ONDO_CHAIN_ID[row.chainId] === chainId
    )
    .map((row) => parseDepositStatus(row.status))
  if (statuses.includes(DepositStatus.PENDING)) {
    return DepositStatus.PENDING
  }
  return statuses.length > 0 &&
    statuses.every((status) => status === DepositStatus.CREDITED)
    ? DepositStatus.CREDITED
    : undefined
}

const SETTLING_WITHDRAWAL_STATUSES = new Set<string>([
  'WITHDRAWAL_PENDING',
  'WITHDRAWAL_SUCCESS',
  'complete',
  'pending',
  'unknown',
])

/** Ondo denominates a withdrawal fee in USD, whatever asset it withdraws. */
const ONDO_WITHDRAWAL_FEE_SYMBOL = 'USD'

/**
 * Map an Ondo wallet withdrawal to a {@link WithdrawalActivity}, or `null`
 * when the venue reports a status under which no value left the account or
 * the time is invalid. Ondo
 * charges the fee in USD, so `fee.asset` is `USD` and not the withdrawn asset.
 *
 * @public
 */
export const mapWithdrawalActivity = (
  withdrawal: OndoWalletWithdrawal,
  assetRegistry: AssetRegistry
): WithdrawalActivity | null => {
  if (!SETTLING_WITHDRAWAL_STATUSES.has(withdrawal.status)) {
    return null
  }
  const timestamp = activityTimestamp('withdrawal', withdrawal.time)
  if (timestamp === undefined) {
    return null
  }
  const explorerLink = ondoExplorerLink(withdrawal.chainId, withdrawal.txid)
  return {
    id: withdrawal.withdrawal_id,
    provider: ONDO_PROVIDER_KEY,
    timestamp,
    type: ActivityType.WITHDRAWAL,
    asset: assetRegistry.require(withdrawal.coin),
    amount: withdrawal.size,
    // Loose equality also drops a `null` the live API may send for "no fee".
    ...(withdrawal.usdFee == null
      ? {}
      : {
          fee: {
            amount: withdrawal.usdFee,
            asset: ONDO_WITHDRAWAL_FEE_SYMBOL,
          },
        }),
    ...(explorerLink === undefined ? {} : { explorerLink }),
  }
}
