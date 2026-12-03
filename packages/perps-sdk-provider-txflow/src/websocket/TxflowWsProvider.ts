import {
  ACTIVE_ORDER_STATUSES,
  DecodeChain,
  divideDecimalString,
  getMarketRegistry,
  type MarketRegistry,
  PerpsError,
  type PerpsSDKClient,
  type ProviderGetQuoteParams,
  type QuoteListener,
  ReconnectingWebSocket,
  resolveSubscribeQuote,
  toMarketDisplay,
  WsProviderBase,
  type WsProviderFactory,
  type WsProviderFactoryParams,
  wsLog,
} from '@lifi/perps-sdk'
import {
  type Address,
  type Fill,
  type MarketContext,
  type Order,
  type OrderbookLevel,
  OrderSide,
  OrderStatus,
  PerpsErrorCode,
  type Subscription,
} from '@lifi/perps-types'
import { calculateUnrealizedPnl } from '../accountSummary.js'
import {
  DEFAULT_TXFLOW_WS_URL,
  TXFLOW_FEE_TIER_FALLBACK,
  TXFLOW_PROVIDER_KEY,
} from '../constants.js'
import type { TxflowContext } from '../context.js'
import { mapAvailableToTrade } from '../services/getAvailableToTrade.js'
import { getFills } from '../services/getFills.js'
import { mapPositions } from '../services/getPositions.js'
import {
  type TxflowActiveAssetData,
  type TxflowClearinghouseStateFrame,
  type TxflowOrder,
  type TxflowOrderDetails,
  TxflowOrderType,
  type TxflowSide,
  type TxflowTwapStatesFrame,
} from '../types/wire.js'
import { infoRequest, txflowInfoOptions } from '../utils/infoClient.js'
import { mapOrder, mapOrderStatus } from '../utils/mapOrder.js'
import { mapTwapState } from '../utils/mapTwap.js'
import { toOrderSide } from '../utils/side.js'

// The node pings back `{"method":"PONG"}` and closes a socket that sent
// nothing for about 16 s.
const PING_PAYLOAD = '{"method":"ping"}'
const PING_INTERVAL_MS = 10_000
const ORDER_DETAILS_CONCURRENCY = 4
// `orderDetails` finds an order that just left the book after about 2.5 s.
const ORDER_DETAILS_RETRY_DELAYS_MS = [1_000, 2_000, 3_000]
// `userFills` lists a fill about 20 s after its `orderUpdates` frame.
const FILL_READ_DELAYS_MS = [2_000, 8_000, 15_000, 25_000, 35_000, 50_000]
const FILL_READ_LIMIT = 50

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms))

/** Subscription object of one `/ws` channel; `type` names the channel. */
interface SubState {
  payload: { type: string } & Record<string, string>
}

interface AssetCtxFrame {
  coin: string
  ctx: {
    funding: string
    openInterest: string
    oraclePx: string
    markPx: string
    midPx?: string
    nextFundingTime: number
  }
}

interface BookFrame {
  /** Instrument id. The node sends `null` when it cannot resolve one. */
  id: number | null
  time: number
  levels: [{ px: string; sz: string }[], { px: string; sz: string }[]]
}

interface TradeFrame {
  instrumentId: number
  side: TxflowSide
  px: string
  sz: string
  time: number
  tid: number
}

interface OrderUpdateFrame {
  order: Omit<TxflowOrder, 'tif' | 'isPositionTpsl' | 'triggerPx'> & {
    triggerPx?: string
  }
  status: string
  statusTimestamp: number
}

/**
 * Options for {@link txflowWsProvider} / {@link TxflowWsProvider}.
 *
 * @public
 */
export interface TxflowWsProviderOptions {
  /**
   * TxFlow host for the `/info` reads of the stream: positions and the time in
   * force of streamed orders. Defaults to the host of the WebSocket URL.
   */
  apiUrl?: string
}

/**
 * TxFlow WebSocket provider on the node stream (`/ws`). One connection carries
 * every channel. Each subscribe frame names its channel `type` at the top
 * level too, because the node ignores a frame without it. Market context
 * funding arrives in percent per hour and is sent as a fraction.
 *
 * Candles are not streamed: TxFlow serves them only on its API-service
 * socket (`/api-ws`), as snapshots. TxFlow streams no fills either, so the
 * `fills` channel re-reads `userFills` after each fill that `orderUpdates`
 * reports, and emits the fills it had not seen. Order updates and fills
 * follow one address per provider, because order frames do not name the
 * user. Running TWAPs come from `twapStates` on the `orderUpdates` channel.
 *
 * @public
 */
export class TxflowWsProvider extends WsProviderBase<SubState> {
  private readonly client: PerpsSDKClient | undefined
  private readonly registry: MarketRegistry | undefined
  private readonly apiUrl: string
  /** Channels that hold each wire, so the last release unsubscribes it. */
  private readonly wireRefs = new Map<string, number>()
  private contexts: Record<string, MarketContext> = {}
  private orderUpdatesAddress: string | undefined
  /** Running TWAP ids of the last `twapStates` frame, to report the ended ones. */
  private twapIds = new Set<string>()
  private fillChannels = 0
  /** Fill ids already read; `undefined` until the first read. */
  private seenFillIds: Set<string> | undefined
  /** Fills that `orderUpdates` reported and `userFills` does not list yet. */
  private pendingFills = 0
  private fillReadTimers: ReturnType<typeof setTimeout>[] = []
  private readonly orderUpdateChain = new DecodeChain('every', (error) =>
    wsLog.handlerFailure(this.providerKey, error)
  )

  constructor(
    wsUrl: string = DEFAULT_TXFLOW_WS_URL,
    providerKey = TXFLOW_PROVIDER_KEY,
    options: TxflowWsProviderOptions = {},
    client?: PerpsSDKClient
  ) {
    super(
      new ReconnectingWebSocket(wsUrl, {
        pingPayload: PING_PAYLOAD,
        pingIntervalMs: PING_INTERVAL_MS,
      }),
      providerKey
    )
    this.client = client
    this.registry = client && getMarketRegistry(client, providerKey)
    // `wss://host/ws` serves `/info` at `https://host`: swap the scheme and
    // drop the `/ws` path.
    this.apiUrl =
      options.apiUrl ??
      wsUrl.replace(/^ws(s?):\/\//, 'http$1://').replace(/\/ws\/?$/, '')
  }

  async subscribeQuote(
    params: ProviderGetQuoteParams,
    onQuote: QuoteListener
  ): Promise<() => void> {
    if (this.client === undefined) {
      throw new Error(
        'TxflowWsProvider: PerpsSDKClient not provided; cannot stream quotes. ' +
          'Construct via `txflowWsProvider()` and register with PerpsWsClient.'
      )
    }
    return resolveSubscribeQuote(
      this.client,
      this.providerKey,
      this,
      params,
      TXFLOW_FEE_TIER_FALLBACK,
      onQuote
    )
  }

  protected toKey(sub: Subscription): string {
    switch (sub.channel) {
      case 'marketsContext':
        return 'marketsContext'
      case 'marketContext':
        return `marketContext:${sub.marketId}`
      case 'orderbook':
        return `orderbook:${sub.marketId}`
      case 'trades':
        return `trades:${sub.marketId}`
      case 'orderUpdates':
      case 'fills':
      case 'positions':
      case 'accountSummary':
        return `${sub.channel}:${sub.address.toLowerCase()}`
      case 'availableToTrade':
        return `availableToTrade:${sub.address.toLowerCase()}:${sub.marketId}`
      case 'candle':
      case 'spotBalances':
        throw new Error(`TxFlow WS does not support channel: ${sub.channel}.`)
    }
  }

  protected async openChannel(sub: Subscription): Promise<() => void> {
    if (sub.channel === 'orderUpdates' || sub.channel === 'fills') {
      this.claimOrderStream(sub.address)
    }
    await this.registry?.sync()
    const payloads = wirePayloads(sub)
    const wires = payloads.map((payload) => {
      const key = JSON.stringify(payload)
      const count = this.wireRefs.get(key) ?? 0
      this.wireRefs.set(key, count + 1)
      return { key, payload, first: count === 0 }
    })
    const isFills = sub.channel === 'fills'
    if (isFills) {
      this.fillChannels += 1
    }
    return this.openWires(
      async () => {
        for (const wire of wires) {
          if (wire.first) {
            await this.registerSub(wire.key, { payload: wire.payload })
          }
        }
        if (isFills && this.seenFillIds === undefined) {
          await this.readNewFills(sub.address.toLowerCase())
        }
      },
      () => {
        for (const { key, payload } of wires) {
          const remaining = (this.wireRefs.get(key) ?? 1) - 1
          if (remaining > 0) {
            this.wireRefs.set(key, remaining)
            continue
          }
          this.wireRefs.delete(key)
          this.unregisterSub(key)
          this.send('unsubscribe', payload)
          if (payload.type === 'orderUpdates') {
            this.orderUpdatesAddress = undefined
          }
          if (payload.type === 'twapStates') {
            this.twapIds = new Set()
          }
        }
        if (isFills) {
          this.fillChannels -= 1
          if (this.fillChannels === 0) {
            this.resetFills()
          }
        }
      }
    )
  }

  /** Same rule as Hyperliquid: a released address in its linger window gives way at once. */
  private claimOrderStream(address: Address): void {
    const user = address.toLowerCase()
    const active = this.orderUpdatesAddress
    if (
      active !== undefined &&
      active !== user &&
      !(
        this.closeChannelIfIdle(`orderUpdates:${active}`) &&
        this.closeChannelIfIdle(`fills:${active}`)
      )
    ) {
      throw new PerpsError(
        PerpsErrorCode.ValidationError,
        'TxFlow order updates and fills follow one address per provider. Release the other address first.'
      )
    }
    if (active !== user) {
      this.resetFills()
    }
    this.orderUpdatesAddress = user
  }

  protected sendSubscribe(state: SubState): void {
    this.send('subscribe', state.payload)
  }

  private send(
    method: 'subscribe' | 'unsubscribe',
    payload: SubState['payload']
  ): void {
    this.rws.send(
      JSON.stringify({ method, type: payload.type, subscription: payload })
    )
  }

  protected override onClose(): void {
    this.orderUpdateChain.reset()
    this.wireRefs.clear()
    this.contexts = {}
    this.orderUpdatesAddress = undefined
    this.twapIds = new Set()
    this.fillChannels = 0
    this.resetFills()
  }

  protected handleMessage(raw: string): void {
    try {
      const message = JSON.parse(raw) as {
        method?: string
        channel?: string
        data?: unknown
      }
      if (message.method === 'PONG' || message.channel === undefined) {
        return
      }
      this.route(message.channel, message.data)
    } catch (error) {
      wsLog.handlerFailure(this.providerKey, error)
    }
  }

  private route(channel: string, data: unknown): void {
    switch (channel) {
      case 'activeAssetCtx':
        this.handleAssetCtx(data as AssetCtxFrame, true)
        return
      case 'allAssetCtxs':
        for (const frame of (data as { ctxs: AssetCtxFrame[] }).ctxs) {
          this.handleAssetCtx(frame, false)
        }
        this.emitMarketsContext(() => ({ ...this.contexts }))
        return
      case 'l2Book':
        this.handleBook(data as BookFrame)
        return
      case 'trades':
        this.handleTrades(data as TradeFrame[])
        return
      case 'orderUpdates':
        this.handleOrderUpdates(data as OrderUpdateFrame[])
        return
      case 'twapStates':
        this.handleTwapStates(data as TxflowTwapStatesFrame)
        return
      case 'clearinghouseState':
        this.handleClearinghouseState(data as TxflowClearinghouseStateFrame)
        return
      case 'activeAssetData':
        this.handleActiveAssetData(data as TxflowActiveAssetData)
        return
    }
  }

  private handleAssetCtx(frame: AssetCtxFrame, single: boolean): void {
    const { ctx } = frame
    const context: MarketContext = {
      provider: this.providerKey,
      marketId: frame.coin,
      markPrice: ctx.markPx,
      oraclePrice: ctx.oraclePx,
      ...(ctx.midPx === undefined ? {} : { midPrice: ctx.midPx }),
      openInterest: ctx.openInterest,
      funding: {
        rate: divideDecimalString(ctx.funding, '100'),
        nextFundingTime: ctx.nextFundingTime,
      },
    }
    this.contexts[frame.coin] = context
    if (single) {
      this.emit(`marketContext:${frame.coin}`, {
        channel: 'marketContext',
        data: context,
      })
    }
  }

  private handleBook(frame: BookFrame): void {
    if (frame.id === null) {
      return
    }
    const marketId = String(frame.id)
    const [bids, asks] = frame.levels
    this.emit(`orderbook:${marketId}`, {
      channel: 'orderbook',
      data: {
        provider: this.providerKey,
        marketId,
        bids: toLevels(bids),
        asks: toLevels(asks),
        timestamp: frame.time,
      },
    })
  }

  private handleTrades(trades: TradeFrame[]): void {
    const byMarket = new Map<string, TradeFrame[]>()
    for (const trade of trades) {
      const marketId = String(trade.instrumentId)
      byMarket.set(marketId, [...(byMarket.get(marketId) ?? []), trade])
    }
    for (const [marketId, batch] of byMarket) {
      this.emit(`trades:${marketId}`, {
        channel: 'trades',
        data: batch.map((trade) => ({
          provider: this.providerKey,
          marketId,
          price: trade.px,
          size: trade.sz,
          timestamp: trade.time,
          side: toOrderSide(trade.side) === OrderSide.BUY ? 'buy' : 'sell',
          id: String(trade.tid),
        })),
      })
    }
  }

  private handleOrderUpdates(updates: OrderUpdateFrame[]): void {
    const address = this.orderUpdatesAddress
    if (address === undefined) {
      return
    }
    this.expectFills(address, updates)
    this.orderUpdateChain.push(async () => {
      const timesInForce = await this.readTimesInForce(address, updates)
      if (this.orderUpdatesAddress !== address) {
        return
      }
      this.emitOrderUpdates(address, updates, timesInForce)
    })
  }

  // The frames carry no time in force. The open orders give it for a resting
  // order, and `orderDetails` gives it for an order that left the book.
  private async readTimesInForce(
    user: string,
    updates: OrderUpdateFrame[]
  ): Promise<Map<string, string>> {
    const client = this.client
    const oids = updates
      .filter(
        (update) =>
          !update.order.isTrigger &&
          update.order.orderType === TxflowOrderType.LIMIT
      )
      .map((update) => String(update.order.oid))
    const timesInForce = new Map<string, string>()
    if (oids.length === 0 || client === undefined) {
      return timesInForce
    }
    const open = await this.readFrameEnrichment(
      'frontendOpenOrders',
      (signal) =>
        infoRequest<TxflowOrder[]>(
          this.apiUrl,
          { type: 'frontendOpenOrders', user },
          txflowInfoOptions(client, { signal })
        )
    )
    for (const row of open ?? []) {
      timesInForce.set(String(row.oid), row.tif)
    }
    // The decode chain runs one frame at a time, so a frame only needs its
    // own order ids made unique.
    const missing = [...new Set(oids)].filter((oid) => !timesInForce.has(oid))
    for (
      let start = 0;
      start < missing.length;
      start += ORDER_DETAILS_CONCURRENCY
    ) {
      await Promise.all(
        missing
          .slice(start, start + ORDER_DETAILS_CONCURRENCY)
          .map(async (oid) => {
            const tif = await this.readTimeInForce(client, oid)
            if (tif !== undefined) {
              timesInForce.set(oid, tif)
            }
          })
      )
    }
    return timesInForce
  }

  // An order that filled at once is in `orderDetails` only a few seconds after
  // its frame, so the read retries before it gives up and logs.
  private async readTimeInForce(
    client: PerpsSDKClient,
    oid: string
  ): Promise<string | undefined> {
    const read = (signal?: AbortSignal) =>
      infoRequest<TxflowOrderDetails>(
        this.apiUrl,
        { type: 'orderDetails', orderId: oid },
        txflowInfoOptions(client, signal === undefined ? {} : { signal })
      )
    for (const delay of ORDER_DETAILS_RETRY_DELAYS_MS) {
      try {
        return (await read()).orderDetails.order.tif
      } catch {
        await sleep(delay)
      }
    }
    const details = await this.readFrameEnrichment('orderDetails', read)
    return details?.orderDetails.order.tif
  }

  private emitOrderUpdates(
    address: string,
    updates: OrderUpdateFrame[],
    timesInForce: Map<string, string>
  ): void {
    const orders: Order[] = []
    const terminated: string[] = []
    for (const update of updates) {
      const id = String(update.order.oid)
      try {
        if (!ACTIVE_ORDER_STATUSES.has(mapOrderStatus(update.status).status)) {
          terminated.push(id)
        }
        // A trigger frame without its trigger price cannot make a full order.
        if (update.order.isTrigger && update.order.triggerPx === undefined) {
          continue
        }
        const tif = timesInForce.get(id)
        if (
          !update.order.isTrigger &&
          update.order.orderType === TxflowOrderType.LIMIT &&
          tif === undefined
        ) {
          wsLog.droppedRow(this.providerKey, 'order', `${id}: no time in force`)
          continue
        }
        const found = this.registry?.get(String(update.order.asset))
        if (found !== undefined) {
          orders.push(
            mapOrder(
              {
                ...update.order,
                // A market or trigger order reads no time in force.
                tif: tif ?? '',
                isPositionTpsl: false,
                triggerPx: update.order.triggerPx ?? '',
              },
              update.status,
              toMarketDisplay(found),
              update.statusTimestamp
            )
          )
        }
      } catch (error) {
        if (!(error instanceof PerpsError)) {
          throw error
        }
        wsLog.droppedRow(this.providerKey, 'order', `${id}: ${error.message}`)
      }
    }
    this.emit(`orderUpdates:${address}`, {
      channel: 'orderUpdates',
      data: { orders, terminated },
    })
  }

  private handleTwapStates(frame: TxflowTwapStatesFrame): void {
    const address = frame.user.toLowerCase()
    if (address !== this.orderUpdatesAddress) {
      return
    }
    const orders: Order[] = []
    const running = new Set<string>()
    for (const [twapId, state] of frame.states) {
      running.add(twapId)
      const found = this.registry?.get(state.coin)
      if (found === undefined) {
        continue
      }
      try {
        orders.push(mapTwapState(twapId, state, toMarketDisplay(found)))
      } catch (error) {
        if (!(error instanceof PerpsError)) {
          throw error
        }
        wsLog.droppedRow(
          this.providerKey,
          'TWAP',
          `${twapId}: ${error.message}`
        )
      }
    }
    const terminated = [...this.twapIds].filter((id) => !running.has(id))
    this.twapIds = running
    this.emit(`orderUpdates:${address}`, {
      channel: 'orderUpdates',
      data: { orders, terminated },
    })
  }

  /** Schedule `userFills` reads for the fills that a frame reports. */
  private expectFills(address: string, updates: OrderUpdateFrame[]): void {
    if (this.fillChannels === 0) {
      return
    }
    const fills = updates.filter((update) => {
      try {
        const { status } = mapOrderStatus(update.status)
        return (
          status === OrderStatus.FILLED ||
          status === OrderStatus.PARTIALLY_FILLED
        )
      } catch {
        return false
      }
    }).length
    if (fills === 0) {
      return
    }
    this.pendingFills += fills
    this.clearFillReads()
    this.fillReadTimers = FILL_READ_DELAYS_MS.map((delay) =>
      setTimeout(() => void this.readNewFills(address), delay)
    )
  }

  /**
   * Read the newest fills and emit the ones not seen before. The first read
   * only records what is already there.
   */
  private async readNewFills(address: string): Promise<void> {
    const context = this.context()
    if (context === undefined) {
      return
    }
    const page = await this.readFrameEnrichment('userFills', (signal) =>
      getFills(
        context,
        { address: address as Address, limit: FILL_READ_LIMIT },
        { signal }
      )
    )
    if (page === undefined || address !== this.orderUpdatesAddress) {
      return
    }
    const seen = this.seenFillIds
    this.seenFillIds = new Set([...(seen ?? []), ...page.items.map(fillId)])
    if (seen === undefined) {
      return
    }
    const fresh = page.items.filter((fill) => !seen.has(fillId(fill)))
    if (fresh.length === 0) {
      return
    }
    this.pendingFills -= fresh.length
    if (this.pendingFills <= 0) {
      this.pendingFills = 0
      this.clearFillReads()
    }
    this.emit(`fills:${address}`, { channel: 'fills', data: fresh })
  }

  private clearFillReads(): void {
    for (const timer of this.fillReadTimers) {
      clearTimeout(timer)
    }
    this.fillReadTimers = []
  }

  private resetFills(): void {
    this.clearFillReads()
    this.seenFillIds = undefined
    this.pendingFills = 0
  }

  private handleClearinghouseState(state: TxflowClearinghouseStateFrame): void {
    const context = this.context()
    if (context === undefined) {
      return
    }
    const user = state.user.toLowerCase()
    this.emit(`positions:${user}`, {
      channel: 'positions',
      data: mapPositions(context, state.assetPositions),
    })
    const summary = state.marginSummary
    this.emit(`accountSummary:${user}`, {
      channel: 'accountSummary',
      data: {
        portfolioValue: summary.accountValue,
        availableMargin: state.availableToTrade,
        marginUsed: summary.totalMarginUsed,
        unrealizedPnl: calculateUnrealizedPnl(summary),
      },
    })
  }

  private handleActiveAssetData(data: TxflowActiveAssetData): void {
    const market = this.registry?.get(data.coin)
    const available =
      market === undefined ? undefined : mapAvailableToTrade(data, market)
    if (available === undefined) {
      return
    }
    this.emit(`availableToTrade:${data.user.toLowerCase()}:${data.coin}`, {
      channel: 'availableToTrade',
      data: available,
    })
  }

  private context(): TxflowContext | undefined {
    return this.client === undefined
      ? undefined
      : { client: this.client, apiUrl: this.apiUrl }
  }
}

const wirePayloads = (sub: Subscription): SubState['payload'][] => {
  switch (sub.channel) {
    case 'marketsContext':
      return [{ type: 'allAssetCtxs' }]
    case 'marketContext':
      return [{ type: 'activeAssetCtx', coin: sub.marketId }]
    case 'orderbook':
      return [{ type: 'l2Book', coin: sub.marketId }]
    case 'trades':
      return [{ type: 'trades', coin: sub.marketId }]
    case 'orderUpdates': {
      const user = sub.address.toLowerCase()
      return [
        { type: 'orderUpdates', user },
        { type: 'twapStates', user },
      ]
    }
    case 'fills':
      return [{ type: 'orderUpdates', user: sub.address.toLowerCase() }]
    case 'positions':
    case 'accountSummary':
      return [{ type: 'clearinghouseState', user: sub.address.toLowerCase() }]
    case 'availableToTrade':
      return [
        {
          type: 'activeAssetData',
          user: sub.address.toLowerCase(),
          coin: sub.marketId,
        },
      ]
    case 'candle':
    case 'spotBalances':
      throw new Error(`TxFlow WS does not support channel: ${sub.channel}.`)
  }
}

const fillId = (fill: Fill): string => fill.id

const toLevels = (rows: { px: string; sz: string }[]): OrderbookLevel[] =>
  rows.map((row) => ({ price: row.px, size: row.sz }))

/**
 * Factory for registering the TxFlow WS provider with `PerpsWsClient`:
 * `new PerpsWsClient(client, { wsProviders: { txflow: txflowWsProvider() } })`.
 *
 * @public
 */
export const txflowWsProvider = (
  options?: TxflowWsProviderOptions
): WsProviderFactory =>
  Object.assign(
    ({ provider, wsUrl, client }: WsProviderFactoryParams) =>
      new TxflowWsProvider(wsUrl, provider, options, client),
    { streamsCandles: false, streamsAvailableToTrade: true }
  )
