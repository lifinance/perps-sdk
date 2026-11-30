import {
  isDecimalStringGreaterThan,
  type ProviderWithdrawableBalance,
  type SDKRequestOptions,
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

/** The USDC that `withdraw3` can send out now. @public */
export const getWithdrawableBalances = async (
  context: TxflowContext,
  params: GetWithdrawableBalancesParams,
  opts?: SDKRequestOptions
): Promise<ProviderWithdrawableBalance[]> => {
  const [state, collateral] = await Promise.all([
    readInfo<TxflowClearinghouseState>(
      context,
      'clearinghouseState',
      params.address,
      {},
      opts
    ),
    requireCollateralAsset(context.client, opts),
  ])
  if (!isDecimalStringGreaterThan(state.withdrawable, '0')) {
    return []
  }
  return [
    {
      assetId: collateral.id,
      categoryId: TXFLOW_PROVIDER_KEY,
      available: state.withdrawable,
      max: state.withdrawable,
    },
  ]
}
