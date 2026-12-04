import { type SDKRequestOptions, toMarketDisplay } from '@lifi/perps-sdk'
import type { Address, FillsResponse } from '@lifi/perps-types'
import { TXFLOW_DEFAULT_PAGE_LIMIT, TXFLOW_PROVIDER_KEY } from '../constants.js'
import { marketRegistry, readInfo, type TxflowContext } from '../context.js'
import type { TxflowFill, TxflowPage } from '../types/wire.js'
import { mapFill } from '../utils/mapFill.js'
import { marketByInstrument } from '../utils/markets.js'
import { parseOffsetCursor } from '../utils/paging.js'

/** @public */
export interface GetFillsParams {
  address: Address
  limit?: number
  /** Offset from a previous page. */
  cursor?: string
  startTime?: number
  endTime?: number
}

/** Read the fills from `userFills`, newest first, paged by offset. @public */
export const getFills = async (
  context: TxflowContext,
  params: GetFillsParams,
  opts?: SDKRequestOptions
): Promise<FillsResponse> => {
  const limit = params.limit ?? TXFLOW_DEFAULT_PAGE_LIMIT
  const offset = parseOffsetCursor(params.cursor)
  const [page] = await Promise.all([
    readInfo<TxflowPage<TxflowFill>>(
      context,
      'userFills',
      params.address,
      {
        limit,
        offset,
        ...(params.startTime === undefined
          ? {}
          : { startTimeMs: params.startTime }),
        ...(params.endTime === undefined ? {} : { endTimeMs: params.endTime }),
      },
      opts
    ),
    marketRegistry(context).sync(),
  ])
  const registry = marketRegistry(context)
  const items = page.data.flatMap((fill) => {
    const market = marketByInstrument(registry, fill.instrumentId)
    return market === undefined ? [] : [mapFill(fill, toMarketDisplay(market))]
  })
  return {
    provider: TXFLOW_PROVIDER_KEY,
    items,
    pagination: {
      limit,
      hasMore: page.hasMore,
      ...(page.hasMore ? { cursor: String(offset + limit) } : {}),
    },
  }
}
