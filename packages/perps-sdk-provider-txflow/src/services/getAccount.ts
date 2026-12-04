import {
  calculateTransferable,
  isDecimalStringGreaterThan,
  type SDKRequestOptions,
} from '@lifi/perps-sdk'
import type {
  AccountResponse,
  Address,
  FeeTier,
  TxflowAccountConfig,
} from '@lifi/perps-types'
import { getAddress } from 'viem'
import { calculateUnrealizedPnl } from '../accountSummary.js'
import { TXFLOW_FEE_TIER_FALLBACK, TXFLOW_PROVIDER_KEY } from '../constants.js'
import { marketRegistry, readInfo, type TxflowContext } from '../context.js'
import {
  type TxflowAccountAccessStatus,
  type TxflowApprovedAgents,
  type TxflowApprovedBuilders,
  TxflowBuilderApprovalStatus,
  type TxflowClearinghouseState,
  type TxflowUserFees,
} from '../types/wire.js'
import { requireCollateralAsset } from '../utils/markets.js'
import { mapPositions } from './getPositions.js'

/** @public */
export interface GetAccountParams {
  address: Address
}

// TxFlow publishes fee rates per instrument; every perps market shares the
// account's VIP tier, so any live market gives the account rates.
const readFeeTier = async (
  context: TxflowContext,
  address: Address,
  opts?: SDKRequestOptions
): Promise<FeeTier> => {
  const asset = marketRegistry(context).markets.find(
    (market) => market.isDelisted !== true
  )?.id
  if (asset === undefined) {
    return TXFLOW_FEE_TIER_FALLBACK
  }
  const fees = await readInfo<TxflowUserFees>(
    context,
    'userFees',
    address,
    { asset },
    opts
  )
  return { maker: fees.userAddRate, taker: fees.userCrossRate }
}

/**
 * Read the TxFlow account: balance and positions from `clearinghouseState`,
 * trading access and referral from `accountAccessStatus`, agents, builder
 * approvals, and the fee tier from `userFees`.
 *
 * @public
 */
export const getAccount = async (
  context: TxflowContext,
  params: GetAccountParams,
  opts?: SDKRequestOptions
): Promise<AccountResponse> => {
  const { address } = params
  const [state, access, agents, builders, collateral, feeTier] =
    await Promise.all([
      readInfo<TxflowClearinghouseState>(
        context,
        'clearinghouseState',
        address,
        {},
        opts
      ),
      readInfo<TxflowAccountAccessStatus>(
        context,
        'accountAccessStatus',
        address,
        {},
        opts
      ),
      readInfo<TxflowApprovedAgents>(
        context,
        'approvedAgents',
        address,
        {},
        opts
      ),
      readInfo<TxflowApprovedBuilders>(
        context,
        'approvedBuilders',
        address,
        {},
        opts
      ),
      requireCollateralAsset(context.client, opts),
      marketRegistry(context)
        .sync()
        .then(() => readFeeTier(context, address, opts)),
    ])

  const units = state.marginSummary.totalRawUsd
  const unrealizedPnl = calculateUnrealizedPnl(state.marginSummary)
  const hasBalance = isDecimalStringGreaterThan(
    state.marginSummary.accountValue,
    '0'
  )
  const config: TxflowAccountConfig = {
    provider: TXFLOW_PROVIDER_KEY,
    tradingAccess: access.allowExchange,
    agents: agents.agents.map((agent) => ({
      address: getAddress(agent.agentAddress),
      name: agent.agentName,
    })),
    builderApprovals: builders.approvals
      .filter(
        (approval) => approval.status === TxflowBuilderApprovalStatus.ACTIVE
      )
      .map((approval) => ({
        builder: getAddress(approval.builder),
        maxFeeRate: approval.maxFeeRate,
      })),
    builderApprovalLimit: builders.limit,
    referralCode: access.rc,
    ...(hasBalance
      ? {
          balance: {
            accountValue: state.marginSummary.accountValue,
            totalMarginUsed: state.marginSummary.totalMarginUsed,
            withdrawable: state.withdrawable,
            availableToTrade: state.availableToTrade,
            crossMaintenanceMarginUsed: state.crossMaintenanceMarginUsed,
            unrealizedPnl,
          },
        }
      : {}),
  }
  const positions = mapPositions(context, state.assetPositions)
  return {
    provider: TXFLOW_PROVIDER_KEY,
    address,
    balances: [],
    collateralBalances: isDecimalStringGreaterThan(units, '0')
      ? [
          {
            categoryId: TXFLOW_PROVIDER_KEY,
            asset: collateral,
            units,
            valueUsd: units,
            price: '1',
            transferable: calculateTransferable(state.withdrawable, units),
          },
        ]
      : [],
    positions,
    marginUsed: state.marginSummary.totalMarginUsed,
    unrealizedPnl,
    feeTier,
    config,
  }
}
