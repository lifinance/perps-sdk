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
import {
  type TxflowHistoricalOrder,
  type TxflowOrder,
  TxflowOrderStatus,
  type TxflowPage,
  type TxflowPositionTpsl,
  TxflowTimeInForce,
  type TxflowTriggerOrder,
  TxflowTriggerType,
} from '../types/wire.js'
import { mapOrder } from '../utils/mapOrder.js'
import { mapTwapState } from '../utils/mapTwap.js'
import { marketByInstrument } from '../utils/markets.js'
import { parseOffsetCursor } from '../utils/paging.js'
import { readRunningTwaps } from './readRunningTwaps.js'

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

const dropRow = (error: unknown, what: string): [] => {
  if (!(error instanceof PerpsError)) {
    throw error
  }
  const message = `[${TXFLOW_PROVIDER_KEY}] dropped ${what}: ${error.message}`
  warnDroppedRow(message, message)
  return []
}

/**
 * The running TWAPs as orders. A failed `twapStates` read leaves them out with
 * a warning rather than failing the other open orders.
 */
const readTwapOrders = async (
  context: TxflowContext,
  address: Address,
  marketId: string | undefined
): Promise<Order[]> => {
  let states: Awaited<ReturnType<typeof readRunningTwaps>>
  try {
    states = await readRunningTwaps(context.apiUrl, address)
  } catch (error) {
    return dropRow(error, 'running TWAPs')
  }
  await marketRegistry(context).sync()
  return states.flatMap(([twapId, state]) => {
    if (marketId !== undefined && state.coin !== marketId) {
      return []
    }
    const market = marketByInstrument(marketRegistry(context), state.coin)
    if (market === undefined) {
      return []
    }
    try {
      return [mapTwapState(twapId, state, toMarketDisplay(market))]
    } catch (error) {
      return dropRow(error, `TWAP ${twapId}`)
    }
  })
}

const fromTriggerOrder = (row: TxflowTriggerOrder): TxflowOrder => ({
  coin: row.coin,
  asset: row.asset,
  side: row.side,
  limitPx: row.limitPx,
  sz: row.sz,
  origSz: row.sz,
  oid: row.oid,
  timestamp: row.createTime,
  orderType: row.orderType,
  tif: TxflowTimeInForce.NONE,
  reduceOnly: row.reduceOnly,
  isTrigger: true,
  triggerPx: row.triggerPx,
  isPositionTpsl: false,
  cloid: row.cloid,
})

const fromPositionTpsl = (pair: TxflowPositionTpsl): TxflowOrder[] => {
  const leg = (
    oid: string,
    triggerType: TxflowTriggerType,
    triggerPx: string,
    limitPx: string,
    orderType: TxflowPositionTpsl['slOrderType']
  ): TxflowOrder[] =>
    triggerPx === ''
      ? []
      : [
          {
            coin: pair.coin,
            asset: pair.asset,
            side: pair.side,
            limitPx,
            sz: pair.quantity,
            origSz: pair.quantity,
            oid,
            timestamp: pair.createTime,
            orderType,
            tif: TxflowTimeInForce.NONE,
            reduceOnly: pair.reduceOnly,
            isTrigger: true,
            triggerType,
            triggerPx,
            isPositionTpsl: true,
          },
        ]
  return [
    ...leg(
      pair.slOid,
      TxflowTriggerType.STOP_LOSS,
      pair.slTriggerPrice,
      pair.slOrderPrice,
      pair.slOrderType
    ),
    ...leg(
      pair.tpOid,
      TxflowTriggerType.TAKE_PROFIT,
      pair.tpTriggerPrice,
      pair.tpOrderPrice,
      pair.tpOrderType
    ),
  ]
}

/**
 * Read every open order. TxFlow splits them over three reads:
 * `frontendOpenOrders` (orders, with attached TP/SL as `children`),
 * `tpslOrders` (TP/SL on a whole position) and `triggerOrders` (stops).
 *
 * @internal
 */
export const readOpenOrderRows = async (
  context: TxflowContext,
  address: Address,
  marketId: string | undefined,
  opts?: SDKRequestOptions
): Promise<TxflowOrder[]> => {
  const asset = marketId === undefined ? {} : { asset: marketId }
  const [orders, positionTpsl, triggers] = await Promise.all([
    readInfo<TxflowOrder[]>(
      context,
      'frontendOpenOrders',
      address,
      asset,
      opts
    ),
    readInfo<TxflowPositionTpsl[]>(context, 'tpslOrders', address, asset, opts),
    readInfo<TxflowTriggerOrder[]>(
      context,
      'triggerOrders',
      address,
      asset,
      opts
    ),
  ])
  return [
    ...orders.flatMap((row) => [row, ...(row.children ?? [])]),
    ...positionTpsl.flatMap(fromPositionTpsl),
    ...triggers.map(fromTriggerOrder),
  ]
}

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
    return dropRow(error, 'order row')
  }
}

/**
 * Read open orders from `frontendOpenOrders` and running TWAPs from
 * `twapStates` (first page only), and closed orders from `historicalOrders`,
 * which pages by offset.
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
  const offset = parseOffsetCursor(params.cursor)

  const firstActivePage = wantsActive && params.cursor === undefined
  const [open, twaps, history] = await Promise.all([
    firstActivePage
      ? readOpenOrderRows(context, params.address, params.marketId, opts)
      : Promise.resolve([]),
    firstActivePage
      ? readTwapOrders(context, params.address, params.marketId)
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
    ...open.flatMap((row) => mapOrderRow(context, row, TxflowOrderStatus.OPEN)),
    ...twaps,
    ...history.data
      // An open order shows in both reads; the open read is the current one.
      .filter(
        (row) =>
          row.status.toLowerCase() !== TxflowOrderStatus.OPEN &&
          (params.marketId === undefined ||
            String(row.order.instrumentId) === params.marketId)
      )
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
