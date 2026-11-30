import {
  ACTIVE_ORDER_STATUSES,
  createWarnOnce,
  PerpsError,
  type SDKRequestOptions,
  toMarketDisplay,
} from '@lifi/perps-sdk'
import type {
  Address,
  Order,
  OrderStatus,
  OrdersResponse,
} from '@lifi/perps-types'
import { TXFLOW_DEFAULT_PAGE_LIMIT, TXFLOW_PROVIDER_KEY } from '../constants.js'
import { marketRegistry, readInfo, type TxflowContext } from '../context.js'
import type {
  TxflowHistoricalOrder,
  TxflowOrder,
  TxflowPage,
} from '../types/wire.js'
import { mapOrder } from '../utils/mapOrder.js'
import { marketByInstrument } from '../utils/markets.js'

/** @public */
export interface GetOrdersParams {
  address: Address
  statuses?: OrderStatus[]
  marketId?: string
  limit?: number
  /** Offset into the order history, from a previous page. */
  cursor?: string
}

const warnDroppedRow = createWarnOnce()

/** Map one order row, or drop it when its market is unknown or the mapper refuses it. @internal */
export const mapOrderRow = (
  context: TxflowContext,
  row: TxflowOrder,
  status: string,
  updatedAt?: number
): Order[] => {
  const market = marketByInstrument(
    marketRegistry(context),
    row.asset ?? row.instrumentId
  )
  if (market === undefined) {
    return []
  }
  try {
    return [mapOrder(row, status, toMarketDisplay(market), updatedAt)]
  } catch (error) {
    if (!(error instanceof PerpsError)) {
      throw error
    }
    const message = `[${TXFLOW_PROVIDER_KEY}] dropped order row: ${error.message}`
    warnDroppedRow(message, message)
    return []
  }
}

/**
 * Read open orders from `frontendOpenOrders` (first page only) and closed
 * orders from `historicalOrders`, which pages by offset.
 *
 * @public
 */
export const getOrders = async (
  context: TxflowContext,
  params: GetOrdersParams,
  opts?: SDKRequestOptions
): Promise<OrdersResponse> => {
  const statuses =
    params.statuses === undefined ? undefined : new Set(params.statuses)
  const wantsActive =
    statuses === undefined ||
    [...statuses].some((status) => ACTIVE_ORDER_STATUSES.has(status))
  const wantsClosed =
    statuses === undefined ||
    [...statuses].some((status) => !ACTIVE_ORDER_STATUSES.has(status))
  const limit = params.limit ?? TXFLOW_DEFAULT_PAGE_LIMIT
  const offset = params.cursor === undefined ? 0 : Number(params.cursor)
  const asset = params.marketId === undefined ? {} : { asset: params.marketId }

  const [open, history] = await Promise.all([
    wantsActive && params.cursor === undefined
      ? readInfo<TxflowOrder[]>(
          context,
          'frontendOpenOrders',
          params.address,
          asset,
          opts
        )
      : Promise.resolve([]),
    wantsClosed
      ? readInfo<TxflowPage<TxflowHistoricalOrder>>(
          context,
          'historicalOrders',
          params.address,
          {
            limit,
            offset,
            ...(params.marketId === undefined ? {} : { coin: params.marketId }),
          },
          opts
        )
      : Promise.resolve({ data: [], hasMore: false }),
    marketRegistry(context).sync(),
  ])

  const orders = [
    ...open.flatMap((row) => mapOrderRow(context, row, 'open')),
    ...history.data
      // An open order shows in both reads; the open read is the current one.
      .filter((row) => row.status !== 'open')
      .flatMap((row) =>
        mapOrderRow(context, row.order, row.status, row.statusTimestamp)
      ),
  ].filter((order) => statuses === undefined || statuses.has(order.status))

  return {
    provider: TXFLOW_PROVIDER_KEY,
    orders,
    pagination: {
      limit,
      hasMore: history.hasMore,
      ...(history.hasMore ? { cursor: String(offset + limit) } : {}),
    },
  }
}
