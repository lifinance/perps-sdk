import { type SDKRequestOptions, toPerpsMarketDisplay } from '@lifi/perps-sdk'
import type { Address, Position, PositionsResponse } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import { marketRegistry, readInfo, type TxflowContext } from '../context.js'
import type {
  TxflowAssetPosition,
  TxflowClearinghouseState,
} from '../types/wire.js'
import { mapPosition } from '../utils/mapPosition.js'
import { marketByInstrument } from '../utils/markets.js'

/** @public */
export interface GetPositionsParams {
  address: Address
  marketId?: string
  limit?: number
}

/** Map the `clearinghouseState` positions whose market the backend lists. @internal */
export const mapPositions = (
  context: TxflowContext,
  rows: TxflowAssetPosition[]
): Position[] => {
  const registry = marketRegistry(context)
  return rows.flatMap((row) => {
    const market = marketByInstrument(registry, row.position.asset)
    const position =
      market === undefined
        ? undefined
        : mapPosition(row, toPerpsMarketDisplay(market))
    return position === undefined ? [] : [position]
  })
}

/** Read the open positions from `clearinghouseState`. @public */
export const getPositions = async (
  context: TxflowContext,
  params: GetPositionsParams,
  opts?: SDKRequestOptions
): Promise<PositionsResponse> => {
  const [state] = await Promise.all([
    readInfo<TxflowClearinghouseState>(
      context,
      'clearinghouseState',
      params.address,
      {},
      opts
    ),
    marketRegistry(context).sync(),
  ])
  const positions = mapPositions(context, state.assetPositions).filter(
    (position) =>
      params.marketId === undefined || position.market.id === params.marketId
  )
  return {
    provider: TXFLOW_PROVIDER_KEY,
    positions,
    pagination: { limit: params.limit ?? positions.length, hasMore: false },
  }
}
