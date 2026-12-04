import {
  getProviders,
  isDecimalStringGreaterThan,
  type ProviderWithdrawableBalance,
  type SDKRequestOptions,
  unknownToDecimalString,
} from '@lifi/perps-sdk'
import type { Address } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import { readInfo, type TxflowContext } from '../context.js'
import type { TxflowClearinghouseState } from '../types/wire.js'
import { requireCollateralAsset } from '../utils/markets.js'

/** @public */
export interface GetWithdrawableBalancesParams {
  address: Address
}

/**
 * The USDC that `withdraw3` can send out now. TxFlow takes its flat fee, the
 * backend's `rules.transfers.withdrawalFeeUsd`, out of the requested amount.
 *
 * @public
 */
export const getWithdrawableBalances = async (
  context: TxflowContext,
  params: GetWithdrawableBalancesParams,
  opts?: SDKRequestOptions
): Promise<ProviderWithdrawableBalance[]> => {
  const [state, collateral, { providers }] = await Promise.all([
    readInfo<TxflowClearinghouseState>(
      context,
      'clearinghouseState',
      params.address,
      {},
      opts
    ),
    requireCollateralAsset(context.client, opts),
    getProviders(context.client, opts),
  ])
  if (!isDecimalStringGreaterThan(state.withdrawable, '0')) {
    return []
  }
  const feeUsd = providers.find(({ key }) => key === TXFLOW_PROVIDER_KEY)?.rules
    ?.transfers.withdrawalFeeUsd
  return [
    {
      assetId: collateral.id,
      categoryId: TXFLOW_PROVIDER_KEY,
      available: state.withdrawable,
      max: state.withdrawable,
      ...(feeUsd == null
        ? {}
        : {
            withdrawalFee: unknownToDecimalString(
              feeUsd,
              'providers.rules.transfers.withdrawalFeeUsd',
              TXFLOW_PROVIDER_KEY
            ),
            isFeeDeducted: true,
          }),
    },
  ]
}
