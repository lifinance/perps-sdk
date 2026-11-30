import type { SDKRequestOptions } from '@lifi/perps-sdk'
import type { Address, AvailableToTrade, Market } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import { marketRegistry, readInfo, type TxflowContext } from '../context.js'
import type { TxflowActiveAssetData } from '../types/wire.js'

/** @public */
export interface GetAvailableToTradeParams {
  address: Address
  marketId: string
}

/**
 * The margin the account can still use on one market, from
 * `activeAssetData`. TxFlow gives one figure for both sides.
 *
 * @public
 */
export const getAvailableToTrade = async (
  context: TxflowContext,
  params: GetAvailableToTradeParams,
  opts?: SDKRequestOptions
): Promise<AvailableToTrade | undefined> => {
  const registry = marketRegistry(context)
  const [data] = await Promise.all([
    readInfo<TxflowActiveAssetData>(
      context,
      'activeAssetData',
      params.address,
      { coin: params.marketId },
      opts
    ),
    registry.sync(),
  ])
  const market = registry.get(params.marketId)
  return market === undefined ? undefined : mapAvailableToTrade(data, market)
}

/** Map `activeAssetData` for its market. TxFlow gives one figure for both sides. @internal */
export const mapAvailableToTrade = (
  data: TxflowActiveAssetData,
  market: Market
): AvailableToTrade | undefined => {
  const [available] = data.availableToTrade
  if (available === undefined) {
    return undefined
  }
  return {
    providerId: TXFLOW_PROVIDER_KEY,
    marketId: market.id,
    asset: market.quoteAsset,
    buy: available,
    sell: available,
  }
}
