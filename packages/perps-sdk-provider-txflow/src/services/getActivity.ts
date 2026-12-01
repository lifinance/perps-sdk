import { type SDKRequestOptions, toMarketDisplay } from '@lifi/perps-sdk'
import {
  type ActivitiesResponse,
  type ActivityItem,
  ActivityType,
  type Address,
} from '@lifi/perps-types'
import { TXFLOW_DEFAULT_PAGE_LIMIT, TXFLOW_PROVIDER_KEY } from '../constants.js'
import { marketRegistry, readInfo, type TxflowContext } from '../context.js'
import {
  type TxflowFunding,
  TxflowLedgerDeltaType,
  type TxflowLedgerUpdate,
  type TxflowPage,
} from '../types/wire.js'
import { mapFunding, mapLedgerUpdate } from '../utils/mapActivity.js'
import { marketByBaseName, requireCollateralAsset } from '../utils/markets.js'
import { parseOffsetCursor } from '../utils/paging.js'

/** @public */
export interface GetActivityParams {
  address: Address
  limit?: number
  /** Offset from a previous page. */
  cursor?: string
  startTime?: number
  endTime?: number
  type?: ActivityType[]
}

/**
 * Deposits and withdrawals from `userNonFundingLedgerUpdates`, or funding
 * payments from `userFundings` when asked without deposits and withdrawals.
 * Other activity types give an empty page.
 *
 * @public
 */
export const getActivity = async (
  context: TxflowContext,
  params: GetActivityParams,
  opts?: SDKRequestOptions
): Promise<ActivitiesResponse> => {
  const wanted = (type: ActivityType) =>
    params.type === undefined || params.type.includes(type)
  const limit = params.limit ?? TXFLOW_DEFAULT_PAGE_LIMIT
  const offset = parseOffsetCursor(params.cursor)
  const window = {
    limit,
    offset,
    ...(params.startTime === undefined
      ? {}
      : { startTimeMs: params.startTime }),
    ...(params.endTime === undefined ? {} : { endTimeMs: params.endTime }),
  }
  const response = (
    items: ActivityItem[],
    hasMore: boolean
  ): ActivitiesResponse => ({
    provider: TXFLOW_PROVIDER_KEY,
    items,
    pagination: {
      limit,
      hasMore,
      ...(hasMore ? { cursor: String(offset + limit) } : {}),
    },
  })

  if (!wanted(ActivityType.DEPOSIT) && !wanted(ActivityType.WITHDRAWAL)) {
    if (!wanted(ActivityType.FUNDING)) {
      return response([], false)
    }
    const [page] = await Promise.all([
      readInfo<TxflowPage<TxflowFunding>>(
        context,
        'userFundings',
        params.address,
        window,
        opts
      ),
      marketRegistry(context).sync(),
    ])
    const registry = marketRegistry(context)
    const items = page.data.flatMap((row) => {
      const market = marketByBaseName(registry, row.coin)
      return market === undefined
        ? []
        : [mapFunding(row, toMarketDisplay(market))]
    })
    return response(items, page.hasMore)
  }

  const [page, collateral] = await Promise.all([
    readInfo<TxflowPage<TxflowLedgerUpdate>>(
      context,
      'userNonFundingLedgerUpdates',
      params.address,
      {
        ...window,
        deltaTypes: [
          TxflowLedgerDeltaType.DEPOSIT,
          TxflowLedgerDeltaType.WITHDRAW,
        ],
      },
      opts
    ),
    requireCollateralAsset(context.client, opts),
  ])
  const items = page.data.flatMap((row) => {
    const activity = mapLedgerUpdate(row, collateral)
    return activity === null || !wanted(activity.type) ? [] : [activity]
  })
  return response(items, page.hasMore)
}
