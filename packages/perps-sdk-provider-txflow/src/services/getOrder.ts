import { PerpsError, type SDKRequestOptions } from '@lifi/perps-sdk'
import type { Address, Order } from '@lifi/perps-types'
import { PerpsErrorCode } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import { marketRegistry, readInfo, type TxflowContext } from '../context.js'
import type {
  TxflowHistoricalOrder,
  TxflowOrder,
  TxflowPage,
} from '../types/wire.js'
import { mapOrderRow } from './getOrders.js'

/** @public */
export interface GetOrderParams {
  address: Address
  /** Venue order id (`oid`). */
  id: string
}

// The newest history rows hold a just-placed order; older orders need a page walk.
const HISTORY_LOOKUP_LIMIT = 500

/**
 * Find one order by its venue id: first in the open orders, then in the
 * newest order history.
 *
 * @throws {PerpsError} `OrderNotFound` when neither read holds the order.
 * @public
 */
export const getOrder = async (
  context: TxflowContext,
  params: GetOrderParams,
  opts?: SDKRequestOptions
): Promise<Order> => {
  const [open, history] = await Promise.all([
    readInfo<TxflowOrder[]>(
      context,
      'frontendOpenOrders',
      params.address,
      {},
      opts
    ),
    readInfo<TxflowPage<TxflowHistoricalOrder>>(
      context,
      'historicalOrders',
      params.address,
      { limit: HISTORY_LOOKUP_LIMIT },
      opts
    ),
    marketRegistry(context).sync(),
  ])
  const openRow = open.find((row) => String(row.oid) === params.id)
  const historyRow = history.data.find(
    (row) => String(row.order.oid) === params.id
  )
  const [order] =
    openRow !== undefined
      ? mapOrderRow(context, openRow, 'open')
      : historyRow !== undefined
        ? mapOrderRow(
            context,
            historyRow.order,
            historyRow.status,
            historyRow.statusTimestamp
          )
        : []
  if (order === undefined) {
    const error = new PerpsError(
      PerpsErrorCode.OrderNotFound,
      `TxFlow order ${params.id} not found`
    )
    error.tool = TXFLOW_PROVIDER_KEY
    throw error
  }
  return order
}
