import type { SDKRequestOptions } from '@lifi/perps-sdk'
import type { Address, MarketRef, MarketSettings } from '@lifi/perps-types'
import { MarginMode, PerpsErrorCode } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import { readInfo, type TxflowContext } from '../context.js'
import { type TxflowActiveAssetData, TxflowMarginType } from '../types/wire.js'
import { buildTxflowError } from '../utils/txflowError.js'

/** @public */
export interface GetMarketSettingsParams {
  address: Address
  market: MarketRef
}

/** Read the margin mode and leverage the next order on a market uses. @public */
export const getMarketSettings = async (
  context: TxflowContext,
  params: GetMarketSettingsParams,
  opts?: SDKRequestOptions
): Promise<MarketSettings> => {
  const { marketId: id, categoryId } = params.market
  if (categoryId !== TXFLOW_PROVIDER_KEY) {
    throw buildTxflowError(
      PerpsErrorCode.ValidationError,
      `TxFlow market '${id}' in category '${categoryId}' is not a perps market`
    )
  }
  const data = await readInfo<TxflowActiveAssetData>(
    context,
    'activeAssetData',
    params.address,
    { coin: id },
    opts
  )
  return {
    marginMode:
      data.leverage.type === TxflowMarginType.ISOLATED
        ? MarginMode.ISOLATED
        : MarginMode.CROSS,
    leverage: String(data.leverage.value),
  }
}
