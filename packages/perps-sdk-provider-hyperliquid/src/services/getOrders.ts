import {
  ACTIVE_ORDER_STATUSES,
  getMarketRegistry,
  isActiveOrderStatus,
  PerpsError,
  type ProviderGetOrdersParams,
  type SDKRequestOptions,
} from '@lifi/perps-sdk'
import {
  type Order,
  OrderStatus,
  type OrdersResponse,
  PerpsErrorCode,
} from '@lifi/perps-types'
import { PROVIDER_KEY } from '../constants.js'
import type { HyperliquidContext } from '../context.js'
import type {
  HlFrontendOpenOrders,
  HlHistoricalOrders,
  HlTwapHistoryEntry,
} from '../types/index.js'
import { withExplorerLinks } from '../utils/explorer.js'
import { mapOrder, perpsDexNames } from '../utils/index.js'
import { hlInfoOptions, infoRequest } from '../utils/infoClient.js'
import { mapOrderRow } from '../utils/mapOrder.js'
import {
  resolveLatestTwapEntries,
  resolveTwapExecution,
} from '../utils/twapHistory.js'
import { requireAccountExists } from './getAccountExists.js'
import { getHistoryLimit } from './historyPagination.js'
import { fetchTwapSliceFills } from './twapSliceFills.js'

/** Parameters for a lifecycle-filtered Hyperliquid order read. */
export type GetOrdersParams = ProviderGetOrdersParams

interface OrderRow {
  key: string
  time: number
  order: Order
}

// Row keys are decimal ids, some with a `twap:` prefix, so within one prefix a longer key holds the larger id.
const compareRowKeys = (a: string, b: string): number =>
  b.length - a.length || (a < b ? 1 : a > b ? -1 : 0)

const decodeOrderCursor = (cursor: string): Pick<OrderRow, 'key' | 'time'> => {
  let value: unknown
  try {
    value = JSON.parse(cursor)
  } catch {
    value = undefined
  }
  if (
    !Array.isArray(value) ||
    value.length !== 2 ||
    !Number.isSafeInteger(value[0]) ||
    typeof value[1] !== 'string'
  ) {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      'Invalid Hyperliquid order cursor'
    )
  }
  return { time: value[0], key: value[1] }
}

/**
 * Read regular, trigger, and TWAP orders from the requested lifecycle feeds,
 * newest `createdAt` first. Without `limit`, the page holds every matching row.
 */
export const getOrders = async (
  { client, apiUrl }: HyperliquidContext,
  params: GetOrdersParams,
  options?: SDKRequestOptions
): Promise<OrdersResponse> => {
  const statuses = params.statuses ?? [...ACTIVE_ORDER_STATUSES]
  const limit =
    params.limit === undefined ? undefined : getHistoryLimit(params.limit)
  const after =
    params.cursor === undefined ? undefined : decodeOrderCursor(params.cursor)
  const infoOpts = hlInfoOptions(client, options)
  await requireAccountExists(apiUrl, params.address, infoOpts)
  if (statuses.length === 0) {
    return {
      provider: PROVIDER_KEY,
      orders: [],
      pagination: { limit: limit ?? 0, hasMore: false },
    }
  }
  const registry = getMarketRegistry(client, PROVIDER_KEY)
  const markets = await registry.sync()
  const active = statuses.some(isActiveOrderStatus)
  const terminal = statuses.some((status) => !isActiveOrderStatus(status))
  const [open, historical, twaps] = await Promise.all([
    active
      ? Promise.all(
          perpsDexNames(markets).map((name) =>
            infoRequest<HlFrontendOpenOrders>(
              apiUrl,
              {
                type: 'frontendOpenOrders',
                user: params.address,
                ...(name ? { dex: name } : {}),
              },
              infoOpts
            )
          )
        )
      : [],
    terminal
      ? infoRequest<HlHistoricalOrders>(
          apiUrl,
          { type: 'historicalOrders', user: params.address },
          infoOpts
        )
      : [],
    infoRequest<HlTwapHistoryEntry[]>(
      apiUrl,
      { type: 'twapHistory', user: params.address },
      infoOpts
    ),
  ])
  const latestTwaps = resolveLatestTwapEntries(twaps)
  const sliceFills =
    active || statuses.includes(OrderStatus.FILLED)
      ? await fetchTwapSliceFills(apiUrl, params.address, latestTwaps, infoOpts)
      : []
  const rows = new Map<string, Order>()
  const keep = (key: string, order: Order | undefined): void => {
    if (order !== undefined) {
      rows.set(key, order)
    }
  }
  const seenHistorical = new Set<string>()
  for (const detail of historical) {
    const key = String(detail.order.oid)
    // The feed carries one row per lifecycle transition, newest first, and a
    // terminal row shares its timestamp with the `open` row beneath it, so
    // only the first row of an id states that order's current status, even
    // when the mapper skips that row.
    if (seenHistorical.has(key)) {
      continue
    }
    seenHistorical.add(key)
    keep(
      key,
      mapOrderRow(detail.order.coin, registry, (market) =>
        mapOrder(detail, market)
      )
    )
  }
  const raw = open.flat()
  const childIds = new Set(
    raw.flatMap((order) => (order.children ?? []).map((child) => child.oid))
  )
  for (const order of raw) {
    if (!childIds.has(order.oid)) {
      keep(
        String(order.oid),
        mapOrderRow(order.coin, registry, (market) => mapOrder(order, market))
      )
    }
    for (const child of order.children ?? []) {
      keep(
        String(child.oid),
        mapOrderRow(child.coin, registry, (market) =>
          mapOrder(child, market, String(order.oid))
        )
      )
    }
  }
  // TWAP ids and regular order ids occupy separate venue namespaces.
  for (const twap of resolveTwapExecution(latestTwaps, sliceFills)) {
    keep(
      `twap:${twap.twapId}`,
      mapOrderRow(twap.state.coin, registry, (market) => mapOrder(twap, market))
    )
  }
  // The venue never changes `createdAt`, so a cursor on it survives a status change.
  const matching = [...rows]
    .flatMap(([key, order]): OrderRow[] => {
      const time = Date.parse(order.createdAt)
      return statuses.includes(order.status) &&
        (params.marketId === undefined ||
          order.market.id === params.marketId) &&
        (after === undefined ||
          time < after.time ||
          (time === after.time && compareRowKeys(key, after.key) > 0))
        ? [{ key, time, order }]
        : []
    })
    .sort((a, b) => b.time - a.time || compareRowKeys(a.key, b.key))
  const page = limit === undefined ? matching : matching.slice(0, limit)
  const last = page.length < matching.length ? page.at(-1) : undefined
  const orders = await withExplorerLinks(
    page.map((row) => row.order),
    params.address,
    infoOpts
  )
  return {
    provider: PROVIDER_KEY,
    orders,
    pagination: {
      limit: limit ?? orders.length,
      hasMore: last !== undefined,
      ...(last === undefined
        ? {}
        : { cursor: JSON.stringify([last.time, last.key]) }),
    },
  }
}
