import {
  paginateActivity,
  type SDKRequestOptions,
  toMarketDisplay,
} from '@lifi/perps-sdk'
import {
  type ActivitiesResponse,
  type ActivityItem,
  ActivityType,
  type Address,
  PerpsErrorCode,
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
import { buildTxflowError } from '../utils/txflowError.js'

/** @public */
export interface GetActivityParams {
  address: Address
  limit?: number
  /** Cursor from a previous page. */
  cursor?: string
  startTime?: number
  endTime?: number
  type?: ActivityType[]
}

type Source = 'funding' | 'ledger'

const parseCursor = (cursor: string | undefined): Record<Source, number> => {
  const [funding, ledger, ...rest] = cursor?.split(':') ?? ['0', '0']
  if (ledger === undefined || rest.length > 0) {
    throw buildTxflowError(
      PerpsErrorCode.ValidationError,
      `TxFlow activity cursor is not valid: ${cursor}`
    )
  }
  return {
    funding: parseOffsetCursor(funding),
    ledger: parseOffsetCursor(ledger),
  }
}

/**
 * Funding payments from `userFundings`, and deposits and withdrawals from
 * `userNonFundingLedgerUpdates`, merged newest-first. The cursor holds the
 * offset of each read: `${fundingOffset}:${ledgerOffset}`. Other activity
 * types give an empty page.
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
  const wantsFunding = wanted(ActivityType.FUNDING)
  const wantsLedger =
    wanted(ActivityType.DEPOSIT) || wanted(ActivityType.WITHDRAWAL)
  const limit = params.limit ?? TXFLOW_DEFAULT_PAGE_LIMIT
  const offsets = parseCursor(params.cursor)
  const window = (offset: number) => ({
    limit,
    offset,
    ...(params.startTime === undefined
      ? {}
      : { startTimeMs: params.startTime }),
    ...(params.endTime === undefined ? {} : { endTimeMs: params.endTime }),
  })
  const noPage = { data: [], hasMore: false }

  const [fundings, ledger, collateral] = await Promise.all([
    wantsFunding
      ? readInfo<TxflowPage<TxflowFunding>>(
          context,
          'userFundings',
          params.address,
          window(offsets.funding),
          opts
        )
      : Promise.resolve<TxflowPage<TxflowFunding>>(noPage),
    wantsLedger
      ? readInfo<TxflowPage<TxflowLedgerUpdate>>(
          context,
          'userNonFundingLedgerUpdates',
          params.address,
          {
            ...window(offsets.ledger),
            deltaTypes: [
              TxflowLedgerDeltaType.DEPOSIT,
              TxflowLedgerDeltaType.WITHDRAW,
            ],
          },
          opts
        )
      : Promise.resolve<TxflowPage<TxflowLedgerUpdate>>(noPage),
    wantsLedger
      ? requireCollateralAsset(context.client, opts)
      : Promise.resolve(undefined),
    wantsFunding ? marketRegistry(context).sync() : Promise.resolve(),
  ])

  // The row index of each item, so the next offset starts at the first row
  // that this page does not show.
  const origin = new Map<ActivityItem, { source: Source; index: number }>()
  const registry = marketRegistry(context)
  const items: ActivityItem[] = [
    ...fundings.data.flatMap((row, index) => {
      const market = marketByBaseName(registry, row.coin)
      if (market === undefined) {
        return []
      }
      const item = mapFunding(row, toMarketDisplay(market))
      origin.set(item, { source: 'funding', index })
      return [item]
    }),
    ...ledger.data.flatMap((row, index) => {
      const item =
        collateral === undefined ? null : mapLedgerUpdate(row, collateral)
      if (item === null) {
        return []
      }
      origin.set(item, { source: 'ledger', index })
      return [item]
    }),
  ]

  const page = paginateActivity(items, [], { ...params, limit }, (tail) => {
    const next = {
      funding: offsets.funding + fundings.data.length,
      ledger: offsets.ledger + ledger.data.length,
    }
    const more = { funding: fundings.hasMore, ledger: ledger.hasMore }
    for (const item of tail) {
      const row = origin.get(item)
      if (row !== undefined) {
        next[row.source] = Math.min(
          next[row.source],
          offsets[row.source] + row.index
        )
        more[row.source] = true
      }
    }
    return more.funding || more.ledger
      ? `${next.funding}:${next.ledger}`
      : undefined
  })
  return { provider: TXFLOW_PROVIDER_KEY, ...page }
}
