import {
  type AssetRegistry,
  addDecimalString,
  buildFill,
  calculateTransferable,
  compareDecimalStrings,
  DecodeChain,
  getAssetRegistry,
  getMarketRegistry,
  isActiveMarket,
  isActiveOrderStatus,
  isDecimalString,
  isDecimalStringZero,
  isSpotCategory,
  isTriggerOrder,
  type MarketRegistry,
  PerpsError,
  type PerpsSDKClient,
  type ProviderGetQuoteParams,
  type QuoteListener,
  ReconnectingWebSocket,
  resolveSubscribeQuote,
  retryWithBackoff,
  type SubscriptionErrorListener,
  type SubscriptionListener,
  safeAddDecimalString,
  safeDecimalStringToNumber,
  safeDivideDecimalString,
  safeIsDecimalStringGreaterThan,
  safeIsDecimalStringZero,
  safeMultiplyDecimalString,
  safeNumberToDecimalString,
  safeSubtractDecimalString,
  subtractDecimalString,
  toAssetDisplay,
  toPerpsMarketDisplay,
  unknownToDecimalString,
  WsProviderBase,
  type WsProviderFactory,
  type WsProviderFactoryParams,
  type WsStatusListener,
  wsLog,
} from '@lifi/perps-sdk'
import type {
  Balance,
  DecimalString,
  MarketContext,
  MarketDisplay,
  Order,
  OrderbookLevel,
  OrderbookResponse,
  Position,
  ProviderId,
  Subscription,
} from '@lifi/perps-types'
import { PerpsErrorCode } from '@lifi/perps-types'
import { type Address, isAddress } from 'viem'
import {
  DEFAULT_HYPERLIQUID_API_URL,
  HYPERLIQUID_FEE_TIER_FALLBACK,
  PROVIDER_KEY,
} from '../constants.js'
import { fetchFillLeverages } from '../services/fillLeverages.js'
import { requireAccountExists } from '../services/getAccountExists.js'
import type {
  HlActiveAssetData,
  HlAssetPosition,
  HlFrontendOpenOrders,
  HlOrderDetail,
  HlOrderStatusResponse,
  HlSpotClearinghouseState,
  HlUserFill,
  HlWsActiveAssetCtxData,
  HlWsActiveSpotAssetCtxData,
  HlWsAllDexsAssetCtxsData,
  HlWsAllDexsClearinghouseStateData,
  HlWsCandleData,
  HlWsCompressedL2Data,
  HlWsFastAssetCtx,
  HlWsL2BookData,
  HlWsL2Data,
  HlWsMessage,
  HlWsOrder,
  HlWsPacData,
  HlWsPerpAssetCtx,
  HlWsPerpAssetCtxPayload,
  HlWsSacData,
  HlWsSpotAssetCtx,
  HlWsSpotStateData,
  HlWsTrade,
  HlWsUserFillsData,
  HlWsUserTwapSliceFillsData,
} from '../types/index.js'
import { HlAbstractionMode } from '../types/index.js'
import {
  assetIsOutcome,
  decodeCompressedJson,
  decodeFastAssetCtxs,
  hlInfoOptions,
  infoRequest,
  isOpenAssetPosition,
  mapFill,
  mapMarketContext,
  mapOrder,
  mapPosition,
  partitionSpotBalances,
  perpsTotals,
  priceStepToAggregation,
  spotAssetFromToken,
  spotBalance,
  spotPriceById,
  sumUnrealizedPnl,
} from '../utils/index.js'
import { mapOrderRow } from '../utils/mapOrder.js'
import { resolveOpenOrdersDexName } from '../utils/marketDisplay.js'

/** HL's compact `l2` snapshot carries 20 levels per side. */
const HL_L2_BOOK_MAX_LEVELS_PER_SIDE = 20

/** `orderStatus` can answer `unknownOid` for an order that the stream just
 * reported, so the order update reads it again before it drops the row. With
 * these values the retries wait 250, 500 and 1,000 ms. */
const ORDER_STATUS_MAX_ATTEMPTS = 4
const ORDER_STATUS_RETRY_BASE_DELAY_MS = 250

const normalizeHlAddress = (address: string): string =>
  isAddress(address, { strict: false }) ? address.toLowerCase() : address

/** Venue buying power for the asset the main perps dex settles in. */
const availableAfterMaintenance = (
  spotState: { tokenToAvailableAfterMaintenance?: readonly [number, string][] },
  quoteAssetId: string | undefined
): string | undefined =>
  spotState.tokenToAvailableAfterMaintenance?.find(
    ([token]) => String(token) === quoteAssetId
  )?.[1]

/**
 * `WsProviderFactory` constructor for Hyperliquid — pass to
 * `new PerpsWsClient(client, { wsProviders: { hyperliquid: hyperliquidWsProvider() } })`.
 *
 * Higher-order shape mirrors `lighterWsProvider(options)` so the two factories
 * register identically.
 *
 * @public
 */
export const hyperliquidWsProvider = (): WsProviderFactory =>
  Object.assign(
    ({ provider, wsUrl, client }: WsProviderFactoryParams) =>
      new HyperliquidWsProvider(wsUrl, provider, client),
    { streamsCandles: true, streamsAvailableToTrade: true }
  )

/**
 * Hyperliquid WebSocket {@link WsProvider}: multiplexes markets context,
 * positions, orders, fills and spot balances over a single
 * {@link ReconnectingWebSocket}.
 * Construct via {@link hyperliquidWsProvider}.
 *
 * `orderUpdates` supports a single address per provider instance: HL delivers
 * those frames without a user field, so frames from two concurrent address
 * subscriptions on one socket cannot be attributed. Subscribing a second
 * address rejects while the first still has listeners; once the first is
 * released, an address switch reclaims the channel immediately.
 *
 * @public
 */
export class HyperliquidWsProvider extends WsProviderBase<object> {
  private orderUpdatesKey: string | undefined
  private orderUpdatesEpoch = 0
  private readonly orderApiUrl: string
  private readonly clearinghouseRefs = new Map<string, number>()
  private readonly client: PerpsSDKClient | undefined
  private readonly registry: MarketRegistry | undefined
  private readonly assetRegistry: AssetRegistry | undefined
  private readonly accountChecksByUser = new Map<string, Promise<void>>()
  // Spot-funded modes need both spot valuation and clearinghouse margin state.
  private readonly abstractionByUser = new Map<
    string,
    { mode: HlAbstractionMode | null; readAt: number } | 'pending'
  >()
  private readonly summaryUsers = new Set<string>()
  private readonly abstractionReadsByUser = new Map<string, symbol>()
  private readonly spotRefs = new Map<string, number>()
  private spotWireEpoch = 0
  private readonly latestSpotByUser = new Map<string, HlWsSpotStateData>()
  private readonly revalueSpotBalances = () => {
    for (const user of this.latestSpotByUser.keys()) {
      this.emitSpotBalances(user)
    }
  }
  // Unified/portfolio summary pipeline: collateral lives in spot, margin and
  // uPnL on the positions — the summary recomputes from the latest of both
  // envelopes with the same gross calculator the REST getAccountSummary uses.
  private readonly unifiedSummaryByUser = new Map<
    string,
    {
      releaseSpot: Promise<() => void>
      spot?: { collateralBalances: Balance[]; balances: Balance[] }
      availableMargin?: string
      availableMarginPending?: boolean
    }
  >()
  // Kept outside the pipeline entry: the first clearinghouse frame lands
  // while the mode read is still pending, before the pipeline exists.
  private readonly latestPerpsByUser = new Map<
    string,
    { positions: Position[]; marginUsed: string }
  >()
  private readonly heldSummaryByUser = new Map<
    string,
    {
      portfolioValue: string
      availableMargin: string
      marginUsed: string
      unrealizedPnl: string
    }
  >()
  private perpCtxBySubDex = new Map<string, Record<string, HlWsPerpAssetCtx>>()
  private spotCtxByMarketId: Record<string, HlWsSpotAssetCtx> = {}
  private marketsContextByMarketId: Record<string, MarketContext> = {}
  private orderbookKeysByMarketId = new Map<string, Set<string>>()
  private latestOrderbookByMarketId = new Map<string, OrderbookResponse>()
  // Latest mid/mark per `Market.id` from the high-frequency `fastAssetCtxs`
  // feed (all dexes, incl. builder/sub-dex coins). Merged incrementally —
  // frames carry only changed coins — and overlaid onto asset contexts that
  // carry oracle/funding/OI/metadata.
  private fastCtxByMarketId: Record<string, HlWsFastAssetCtx> = {}
  private readonly reportDecodeFailure = (error: unknown) =>
    wsLog.handlerFailure(this.providerKey, error)
  // Compressed payloads (base64 + raw-DEFLATE) decode async, so each channel
  // chains decodes to apply frames in arrival order. Only the fast feed
  // coalesces a stall backlog to its newest frame: a coin's dropped tick is
  // refreshed by its next one. pac/sac field-merges and l2 deltas depend on
  // every frame, so they must not coalesce.
  private readonly fastDecodeChain = new DecodeChain(
    'latest',
    this.reportDecodeFailure
  )
  private readonly pacDecodeChain = new DecodeChain(
    'every',
    this.reportDecodeFailure
  )
  private readonly sacDecodeChain = new DecodeChain(
    'every',
    this.reportDecodeFailure
  )
  private readonly orderbookDecodeChain = new DecodeChain(
    'every',
    this.reportDecodeFailure
  )
  private readonly orderUpdateChain = new DecodeChain(
    'every',
    this.reportDecodeFailure
  )
  // A closing fill waits for a leverage read, so fills frames emit in order.
  private readonly fillChain = new DecodeChain(
    'every',
    this.reportDecodeFailure
  )

  constructor(wsUrl: string, providerKey: string, client?: PerpsSDKClient) {
    super(
      new ReconnectingWebSocket(wsUrl, { pingPayload: '{"method":"ping"}' }),
      providerKey
    )
    this.client = client
    this.registry = client && getMarketRegistry(client, providerKey)
    this.assetRegistry = client && getAssetRegistry(client, providerKey)
    const orderApiUrl = new URL(wsUrl)
    orderApiUrl.protocol = orderApiUrl.protocol === 'wss:' ? 'https:' : 'http:'
    this.orderApiUrl = orderApiUrl.origin
  }

  private ensureAccountExists(address: Address): Promise<void> {
    const user = normalizeHlAddress(address)
    const existing = this.accountChecksByUser.get(user)
    if (existing !== undefined) {
      return existing
    }
    const check = requireAccountExists(
      this.orderApiUrl,
      address,
      this.client === undefined ? undefined : hlInfoOptions(this.client)
    )
    this.accountChecksByUser.set(user, check)
    void check.catch(() => {
      if (this.accountChecksByUser.get(user) === check) {
        this.accountChecksByUser.delete(user)
      }
    })
    return check
  }

  override async subscribe(
    sub: Subscription,
    listener: SubscriptionListener,
    onStatus?: WsStatusListener,
    onError?: SubscriptionErrorListener
  ): Promise<() => void> {
    const unsubscribe = await super.subscribe(sub, listener, onStatus, onError)
    // The summary source is decided by the abstraction mode, so every
    // summary subscribe (re-)reads it — consumers resubscribe when they
    // observe an account-config change, and the wire channel is usually
    // reused (multiplexed listeners, teardown linger), so openChannel cannot
    // carry this trigger. Coalesced so one React commit's burst of
    // resubscribing hooks fires a single read.
    if (sub.channel === 'accountSummary') {
      const user = sub.address.toLowerCase()
      const entry = this.abstractionByUser.get(user)
      if (entry === undefined) {
        this.fetchAbstractionMode(sub.address, user)
      } else if (
        entry !== 'pending' &&
        Date.now() - entry.readAt > HyperliquidWsProvider.REFRESH_COALESCE_MS
      ) {
        this.fetchAbstractionMode(sub.address, user, entry)
      }
    }
    return unsubscribe
  }

  async subscribeQuote(
    params: ProviderGetQuoteParams,
    onQuote: QuoteListener
  ): Promise<() => void> {
    const client = this.client
    if (client === undefined) {
      throw new Error(
        'HyperliquidWsProvider: PerpsSDKClient not provided; cannot stream quotes. ' +
          'Construct via `hyperliquidWsProvider()` and register with PerpsWsClient.'
      )
    }
    return resolveSubscribeQuote(
      client,
      this.providerKey,
      this,
      params,
      HYPERLIQUID_FEE_TIER_FALLBACK,
      onQuote
    )
  }

  protected async openChannel(sub: Subscription): Promise<() => void> {
    const registry = this.registry
    let marketValidated = false
    if (
      registry !== undefined &&
      (sub.channel === 'marketContext' ||
        sub.channel === 'orderbook' ||
        sub.channel === 'candle' ||
        sub.channel === 'trades' ||
        sub.channel === 'availableToTrade')
    ) {
      await registry.sync()
      marketValidated = true
      const market = registry.requireActive(sub.marketId)
      if (
        sub.channel === 'availableToTrade' &&
        isSpotCategory(market.categoryId)
      ) {
        const error = new PerpsError(
          PerpsErrorCode.ValidationError,
          `Hyperliquid spot market '${sub.marketId}' carries no availableToTrade state.`
        )
        error.tool = this.providerKey
        throw error
      }
    }

    if ('address' in sub) {
      await this.ensureAccountExists(sub.address)
    }

    if (sub.channel === 'orderUpdates') {
      this.claimOrderUpdatesKey(this.toKey(sub))
    }

    if (registry !== undefined && !marketValidated) {
      await registry.sync()
    }

    // Markets context aggregates slower asset-context feeds with fast mid/mark
    // ticks from `fastAssetCtxs`.
    if (sub.channel === 'marketsContext') {
      return this.openWireEntries(this.getMarketsContextSubEntries(), () => {
        this.perpCtxBySubDex.clear()
        this.spotCtxByMarketId = {}
        this.fastCtxByMarketId = {}
        this.marketsContextByMarketId = {}
      })
    }

    // `fills` merges the regular and the TWAP slice fill feeds of one address.
    if (sub.channel === 'fills') {
      return this.openWireEntries(this.getFillsSubEntries(sub.address))
    }

    // The spot wire is shared between the public spotBalances channel and
    // the unified-summary pipeline; refcounted like the clearinghouse sub.
    if (sub.channel === 'spotBalances') {
      return this.acquireSpotWire(sub.address)
    }

    // `positions` and `accountSummary` are two views over the same wire
    // subscription; refcount it so neither's teardown starves the other.
    if (sub.channel === 'positions' || sub.channel === 'accountSummary') {
      const user = sub.address.toLowerCase()
      const wireKey = `clearinghouse:${user}`
      const payload = this.toHlPayload(sub)
      const count = this.clearinghouseRefs.get(user) ?? 0
      this.clearinghouseRefs.set(user, count + 1)
      if (sub.channel === 'accountSummary') {
        this.summaryUsers.add(user)
      }
      const register = async () => {
        if (count === 0) {
          await this.registerSub(wireKey, payload)
        }
      }
      return this.openWires(register, () => {
        if (sub.channel === 'accountSummary') {
          this.summaryUsers.delete(user)
          this.abstractionReadsByUser.delete(user)
          this.abstractionByUser.delete(user)
          this.heldSummaryByUser.delete(user)
          this.syncUnifiedPipeline(user, user, null)
        }
        const remaining = (this.clearinghouseRefs.get(user) ?? 1) - 1
        if (remaining <= 0) {
          this.clearinghouseRefs.delete(user)
          this.latestPerpsByUser.delete(user)
          this.unregisterSub(wireKey)
          this.rws.send(
            JSON.stringify({ method: 'unsubscribe', subscription: payload })
          )
        } else {
          this.clearinghouseRefs.set(user, remaining)
        }
      })
    }

    // All other channels: single WS subscription per key
    const key = this.toKey(sub)
    if (sub.channel === 'orderbook') {
      this.claimOrderbookKey(sub.marketId, key)
    }
    const payload = this.toHlPayload(sub)
    const register = async () => {
      await this.registerSub(key, payload)
      if (sub.channel === 'orderbook') {
        this.registerOrderbook(sub.marketId, key)
      }
    }
    return this.openWires(register, () => {
      this.unregisterSub(key)
      if (this.orderUpdatesKey === key) {
        this.orderUpdatesKey = undefined
        this.orderUpdatesEpoch++
      }
      this.rws.send(
        JSON.stringify({
          method: 'unsubscribe',
          subscription: payload,
        })
      )
      if (sub.channel === 'orderbook') {
        this.releaseOrderbook(sub.marketId, key)
      }
    })
  }

  /**
   * Enforce the single-address `orderUpdates` invariant (HL frames carry no
   * user field, so concurrent address subscriptions are unattributable). A
   * listener-free lingering channel for another address is torn down eagerly
   * so a wallet switch needn't wait out the teardown linger; a live one throws.
   */
  private claimOrderUpdatesKey(key: string): void {
    const active = this.orderUpdatesKey
    if (
      active !== undefined &&
      active !== key &&
      !this.closeChannelIfIdle(active)
    ) {
      throw new Error(
        `Hyperliquid supports one orderUpdates address per provider instance ` +
          `(frames carry no user field). Unsubscribe ` +
          `${active.slice('orderUpdates:'.length)} before subscribing ` +
          `${key.slice('orderUpdates:'.length)}.`
      )
    }
    if (active !== key) {
      this.orderUpdatesEpoch++
    }
    this.orderUpdatesKey = key
  }

  private claimOrderbookKey(marketId: string, key: string): void {
    const activeKeys = this.orderbookKeysByMarketId.get(marketId)
    if (activeKeys === undefined) {
      return
    }

    for (const activeKey of [...activeKeys]) {
      if (activeKey === key) {
        continue
      }
      if (!this.closeChannelIfIdle(activeKey)) {
        throw new Error(
          `Hyperliquid supports one orderbook aggregation per market per ` +
            `provider instance. Unsubscribe ${activeKey} before subscribing ${key}.`
        )
      }
    }
  }

  /**
   * Sub-key + payload pairs for the markets-context aggregation: compressed
   * all-perp (`pac`) and all-spot (`sac`) asset contexts plus the documented
   * `fastAssetCtxs` feed (high-frequency mid + mark across every dex).
   */
  private getMarketsContextSubEntries(): Array<{
    subKey: string
    payload: object
  }> {
    return [
      { subKey: 'pac', payload: { type: 'pac' } },
      { subKey: 'sac', payload: { type: 'sac' } },
      { subKey: 'fastAssetCtxs', payload: { type: 'fastAssetCtxs' } },
    ]
  }

  /** Sub-key + payload pairs of the `fills` channel: regular and TWAP slice fills. */
  private getFillsSubEntries(
    address: string
  ): Array<{ subKey: string; payload: object }> {
    const user = normalizeHlAddress(address)
    return [
      { subKey: `userFills:${user}`, payload: { type: 'userFills', user } },
      {
        subKey: `userTwapSliceFills:${user}`,
        payload: { type: 'userTwapSliceFills', user },
      },
    ]
  }

  /**
   * Register each wire entry in order and return a release that unregisters
   * the acquired ones. A failed register releases the acquired entries first.
   * A release after `close()` sends no frame.
   */
  private async openWireEntries(
    entries: Array<{ subKey: string; payload: object }>,
    onRelease?: () => void
  ): Promise<() => void> {
    const epoch = this.spotWireEpoch
    let acquired = 0
    const release = () => {
      if (epoch !== this.spotWireEpoch) {
        return
      }
      for (let index = 0; index < acquired; index++) {
        const { subKey, payload } = entries[index]
        this.unregisterSub(subKey)
        this.rws.send(
          JSON.stringify({ method: 'unsubscribe', subscription: payload })
        )
      }
      acquired = 0
      onRelease?.()
    }
    try {
      for (const { subKey, payload } of entries) {
        await this.registerSub(subKey, payload)
        acquired++
      }
      await this.rws.ready()
      return release
    } catch (error) {
      release()
      throw error
    }
  }

  private registerOrderbook(marketId: string, orderbookKey: string): void {
    let activeKeys = this.orderbookKeysByMarketId.get(marketId)
    if (activeKeys === undefined) {
      activeKeys = new Set()
      this.orderbookKeysByMarketId.set(marketId, activeKeys)
    }

    activeKeys.add(orderbookKey)
  }

  private releaseOrderbook(marketId: string, orderbookKey: string): void {
    const activeKeys = this.orderbookKeysByMarketId.get(marketId)
    if (activeKeys === undefined) {
      return
    }

    activeKeys.delete(orderbookKey)
    if (activeKeys.size > 0) {
      return
    }

    this.orderbookKeysByMarketId.delete(marketId)
  }

  protected override onClose(): void {
    this.spotWireEpoch++
    this.perpCtxBySubDex.clear()
    this.spotCtxByMarketId = {}
    this.fastCtxByMarketId = {}
    this.latestSpotByUser.clear()
    this.spotRefs.clear()
    this.clearinghouseRefs.clear()
    this.summaryUsers.clear()
    this.abstractionReadsByUser.clear()
    this.abstractionByUser.clear()
    this.heldSummaryByUser.clear()
    this.latestPerpsByUser.clear()
    this.unifiedSummaryByUser.clear()
    this.marketsContextByMarketId = {}
    this.orderbookKeysByMarketId.clear()
    this.latestOrderbookByMarketId.clear()
    this.fastDecodeChain.reset()
    this.pacDecodeChain.reset()
    this.sacDecodeChain.reset()
    this.orderbookDecodeChain.reset()
    this.orderUpdateChain.reset()
    this.fillChain.reset()
    this.orderUpdatesEpoch++
    this.orderUpdatesKey = undefined
  }

  protected sendSubscribe(payload: object): void {
    this.rws.send(
      JSON.stringify({ method: 'subscribe', subscription: payload })
    )
  }

  protected toKey(sub: Subscription): string {
    switch (sub.channel) {
      case 'marketsContext':
        return 'marketsContext'
      case 'marketContext':
        return `marketContext:${sub.marketId}`
      case 'orderbook':
        return `l2:${sub.marketId}:${this.orderbookAggregationKey(
          sub.marketId,
          sub.priceStep
        )}`
      case 'candle':
        return `candle:${sub.marketId}:${sub.interval}`
      case 'trades':
        return `trades:${sub.marketId}`
      case 'orderUpdates':
        return `orderUpdates:${sub.address.toLowerCase()}`
      case 'fills':
        return `fills:${sub.address.toLowerCase()}`
      case 'positions':
        return `positions:${sub.address.toLowerCase()}`
      case 'accountSummary':
        return `accountSummary:${sub.address.toLowerCase()}`
      case 'spotBalances':
        return `spotState:${sub.address.toLowerCase()}`
      case 'availableToTrade':
        return `activeAssetData:${sub.address.toLowerCase()}:${sub.marketId}`
    }
  }

  private orderbookAggregation(
    marketId: string,
    priceStep: number | undefined
  ): { nSigFigs?: number; mantissa?: number } {
    if (priceStep === undefined) {
      return {}
    }
    const referencePrice = this.orderbookReferencePrice(marketId)
    const referencePriceNumber =
      referencePrice === undefined
        ? undefined
        : safeDecimalStringToNumber(referencePrice)
    if (referencePriceNumber === undefined) {
      return {}
    }
    return priceStepToAggregation(priceStep, referencePriceNumber)
  }

  private orderbookAggregationKey(
    marketId: string,
    priceStep: number | undefined
  ): string {
    const aggregation = this.orderbookAggregation(marketId, priceStep)
    const nSigFigs = aggregation.nSigFigs ?? null
    const mantissa = aggregation.mantissa ?? null
    if (nSigFigs === null && mantissa === null) {
      return 'full'
    }
    return `s:${nSigFigs}:m:${mantissa}`
  }

  private toHlPayload(sub: Subscription): object {
    switch (sub.channel) {
      case 'marketsContext':
        // Handled via getMarketsContextSubEntries in openChannel; never reaches
        // toHlPayload, but TS requires an exhaustive switch.
        return { type: 'allDexsAssetCtxs' }
      case 'marketContext':
        return {
          type: 'activeAssetCtx',
          coin: sub.marketId,
        }
      case 'orderbook': {
        const aggregation = this.orderbookAggregation(
          sub.marketId,
          sub.priceStep
        )
        return {
          type: 'l2',
          c: sub.marketId,
          s: aggregation.nSigFigs ?? null,
          m: aggregation.mantissa ?? null,
        }
      }
      case 'candle':
        return {
          type: 'candle',
          coin: sub.marketId,
          interval: sub.interval,
        }
      case 'trades':
        return {
          type: 'trades',
          coin: sub.marketId,
        }
      case 'orderUpdates':
        return { type: 'orderUpdates', user: normalizeHlAddress(sub.address) }
      case 'fills':
        // Handled via getFillsSubEntries in openChannel; never reaches
        // toHlPayload, but TS requires an exhaustive switch.
        return { type: 'userFills', user: normalizeHlAddress(sub.address) }
      case 'positions':
      case 'accountSummary':
        return {
          type: 'allDexsClearinghouseState',
          user: normalizeHlAddress(sub.address),
        }
      case 'spotBalances':
        return { type: 'spotState', user: normalizeHlAddress(sub.address) }
      case 'availableToTrade':
        return {
          type: 'activeAssetData',
          user: normalizeHlAddress(sub.address),
          coin: sub.marketId,
        }
    }
  }

  protected handleMessage(raw: string) {
    let msg: HlWsMessage
    try {
      msg = JSON.parse(raw)
    } catch {
      wsLog.parseFailure(this.providerKey, raw)
      return
    }
    if (
      !msg.channel ||
      msg.channel === 'pong' ||
      msg.channel === 'subscriptionResponse'
    ) {
      return
    }

    if (msg.channel === 'error') {
      wsLog.serverError(this.providerKey, String(msg.data))
      return
    }

    if (!isValidHlFrame(msg.channel, msg.data)) {
      wsLog.parseFailure(this.providerKey, raw)
      return
    }

    try {
      switch (msg.channel) {
        case 'allDexsAssetCtxs':
          this.handleAllDexsAssetCtxs(msg.data as HlWsAllDexsAssetCtxsData)
          break
        case 'pac':
          this.handlePac(msg.data as string)
          break
        case 'sac':
          this.handleSac(msg.data as string)
          break
        case 'fastAssetCtxs':
          this.handleFastAssetCtxs(msg.data as string)
          break
        case 'activeAssetCtx':
          this.handleActiveAssetCtx(msg.data as HlWsActiveAssetCtxData, raw)
          break
        case 'activeSpotAssetCtx':
          this.handleActiveSpotAssetCtx(msg.data as HlWsActiveSpotAssetCtxData)
          break
        case 'l2':
          this.handleL2(msg.data as HlWsL2Data)
          break
        case 'l2Book':
          this.handleL2Book(msg.data as HlWsL2BookData)
          break
        case 'candle':
          this.handleCandle(msg.data as HlWsCandleData)
          break
        case 'trades':
          this.handleTrades(msg.data as HlWsTrade[])
          break
        case 'orderUpdates':
          this.handleOrderUpdates(msg.data as HlWsOrder[])
          break
        case 'userFills':
          this.handleUserFills(msg.data as HlWsUserFillsData)
          break
        case 'userTwapSliceFills':
          this.handleUserTwapSliceFills(msg.data as HlWsUserTwapSliceFillsData)
          break
        case 'allDexsClearinghouseState':
          this.handleAllDexsClearinghouseState(
            msg.data as HlWsAllDexsClearinghouseStateData
          )
          break
        case 'spotState':
          this.handleSpotState(msg.data as HlWsSpotStateData)
          break
        case 'activeAssetData':
          this.handleActiveAssetData(msg.data as HlActiveAssetData)
          break
      }
    } catch (error) {
      wsLog.handlerFailure(this.providerKey, error)
    }
  }

  private handleAllDexsAssetCtxs(data: HlWsAllDexsAssetCtxsData) {
    this.updateMarketsContext(
      this.mergePerpAssetCtxEntries(allDexsAssetCtxEntries(data))
    )
  }

  private handlePac(base64: string) {
    this.pacDecodeChain.push(async () => {
      this.updateMarketsContext(
        this.mergePerpAssetCtxEntries(
          await decodeCompressedJson<HlWsPacData>(base64)
        )
      )
    })
  }

  /** Merge perp asset contexts in place; returns the marketIds this frame touched. */
  private mergePerpAssetCtxEntries(
    entries: [string, HlWsPerpAssetCtxPayload[]][]
  ): Set<string> {
    const touched = new Set<string>()
    for (const [dex, ctxs] of entries) {
      let byMarketId = this.perpCtxBySubDex.get(dex || 'default')
      if (byMarketId === undefined) {
        byMarketId = {}
        this.perpCtxBySubDex.set(dex || 'default', byMarketId)
      }
      for (const ctx of ctxs) {
        const marketId = ctx.coin
        if (marketId === undefined || assetIsOutcome(marketId)) {
          continue
        }
        const merged = mergePerpAssetCtx(byMarketId[marketId], marketId, ctx)
        if (merged !== undefined) {
          byMarketId[marketId] = merged
          touched.add(marketId)
        }
      }
    }
    return touched
  }

  private handleSac(base64: string) {
    this.sacDecodeChain.push(async () => {
      const spotMarketIdBySacKey = this.spotMarketIdBySacKey()
      const ctxs = await decodeCompressedJson<HlWsSacData>(base64)
      const touched = new Set<string>()
      for (const [sacKey, ctx] of Object.entries(ctxs)) {
        if (assetIsOutcome(sacKey)) {
          continue
        }
        const marketId = spotMarketIdBySacKey.get(sacKey)
        if (marketId === undefined) {
          continue
        }
        this.spotCtxByMarketId[marketId] = {
          ...this.spotCtxByMarketId[marketId],
          ...ctx,
        }
        touched.add(marketId)
      }
      this.updateMarketsContext(touched)
    })
  }

  private spotMarketIdBySacKey(): Map<string, string> {
    const map = new Map<string, string>()
    for (const market of this.registry?.activeMarkets ?? []) {
      if (!isSpotCategory(market.categoryId)) {
        continue
      }
      map.set(market.id, market.id)
      map.set(
        `${market.baseAsset.displaySymbol}/${market.quoteAsset.displaySymbol}`,
        market.id
      )
    }
    return map
  }

  /**
   * Decode a `fastAssetCtxs` frame (base64 + raw-DEFLATE) and merge its changed
   * coins into the per-market fast-context store. Frames are incremental, so a
   * field absent from this frame keeps its prior value. Decodes are chained to
   * preserve arrival order across the async boundary; a backlog coalesces to
   * its newest frame (see the chain's mode).
   */
  private handleFastAssetCtxs(base64: string) {
    this.fastDecodeChain.push(async () => {
      const ctxs = await decodeFastAssetCtxs(base64)
      const touched: string[] = []
      for (const [marketId, ctx] of Object.entries(ctxs)) {
        if (assetIsOutcome(marketId)) {
          continue
        }
        const prev = this.fastCtxByMarketId[marketId]
        this.fastCtxByMarketId[marketId] = {
          markPx: 'markPx' in ctx ? ctx.markPx : prev?.markPx,
          midPx: 'midPx' in ctx ? ctx.midPx : prev?.midPx,
        }
        touched.push(marketId)
      }
      this.updateMarketsContext(touched)
    })
  }

  /**
   * Re-map only the markets the incoming frame touched, then hand the map to
   * the base's throttled emit. The delivered event is a fresh snapshot built
   * at delivery time, so a listener holding an earlier snapshot never observes
   * later-frame mutation.
   */
  private updateMarketsContext(touchedMarketIds: Iterable<string>) {
    for (const marketId of touchedMarketIds) {
      const context = this.computeMarketContext(marketId)
      if (context === undefined) {
        delete this.marketsContextByMarketId[marketId]
      } else {
        this.marketsContextByMarketId[marketId] = context
      }
    }
    this.emitMarketsContext(() => ({ ...this.marketsContextByMarketId }))
  }

  /**
   * Context for one market from the cached feeds: spot asset context when it
   * maps, else perp asset context with mid + mark overlaid from
   * `fastAssetCtxs`, else the fast feed alone — each price standing in for the
   * other where it carries only one of mid/mark. An attached registry gates the
   * market id: an id it does not list, or lists as delisted, yields no context.
   */
  private computeMarketContext(marketId: string): MarketContext | undefined {
    if (this.registry !== undefined) {
      const market = this.registry.get(marketId)
      if (market === undefined || !isActiveMarket(market)) {
        return undefined
      }
    }
    const fast = this.fastCtxByMarketId[marketId]
    const spotCtx = this.spotCtxByMarketId[marketId]
    if (spotCtx !== undefined) {
      const context = mapSpotMarketContext(
        this.providerKey,
        marketId,
        spotCtx,
        fast
      )
      if (context !== undefined) {
        return context
      }
    }
    let perpCtx: HlWsPerpAssetCtx | undefined
    for (const byMarketId of this.perpCtxBySubDex.values()) {
      perpCtx = byMarketId[marketId] ?? perpCtx
    }
    if (perpCtx !== undefined) {
      return mapMarketContext(this.providerKey, marketId, perpCtx, fast)
    }
    const midPrice = fast?.midPx ?? fast?.markPx
    const markPrice = fast?.markPx ?? fast?.midPx
    if (midPrice != null && markPrice != null) {
      return { provider: this.providerKey, marketId, midPrice, markPrice }
    }
    return undefined
  }

  private handleActiveAssetCtx(data: HlWsActiveAssetCtxData, raw: string) {
    if (assetIsOutcome(data.coin)) {
      return
    }
    const ctx = activePerpAssetCtx(data.coin, data.ctx)
    if (ctx === undefined) {
      wsLog.parseFailure(this.providerKey, raw)
      return
    }
    this.emit(`marketContext:${data.coin}`, {
      channel: 'marketContext',
      data: mapMarketContext(this.providerKey, data.coin, ctx),
    })
  }

  private handleActiveSpotAssetCtx(data: HlWsActiveSpotAssetCtxData) {
    if (assetIsOutcome(data.coin)) {
      return
    }
    const context = mapSpotMarketContext(this.providerKey, data.coin, data.ctx)
    if (context === undefined) {
      return
    }
    this.emit(`marketContext:${data.coin}`, {
      channel: 'marketContext',
      data: context,
    })
  }

  /** Latest mid per `Market.id` across asset-context and fast feeds. */
  /** Latest mid per `Market.id` across asset-context and fast feeds; a mid
   * that does not match the decimal pattern is left out. */
  private mergedMids(): Map<string, DecimalString> {
    const map = new Map<string, DecimalString>()
    const setMid = (id: string, mid: string | number | null | undefined) => {
      const decimal = mid == null ? undefined : wsFigureToDecimalString(mid)
      if (isDecimalString(decimal)) {
        map.set(id, decimal)
      }
    }
    for (const byMarketId of this.perpCtxBySubDex.values()) {
      for (const [id, ctx] of Object.entries(byMarketId)) {
        setMid(id, ctx.midPx ?? ctx.markPx)
      }
    }
    for (const [id, ctx] of Object.entries(this.spotCtxByMarketId)) {
      setMid(id, ctx.midPx ?? ctx.markPx)
    }
    for (const [id, fast] of Object.entries(this.fastCtxByMarketId)) {
      setMid(id, fast.midPx ?? fast.markPx)
    }
    return map
  }

  private orderbookReferencePrice(marketId: string): DecimalString | undefined {
    const mid = this.mergedMids().get(marketId)
    if (mid !== undefined) {
      return mid
    }

    const book = this.latestOrderbookByMarketId.get(marketId)
    const bid = book?.bids[0]?.price
    const ask = book?.asks[0]?.price
    if (bid === undefined || ask === undefined) {
      return undefined
    }
    const sum = safeAddDecimalString(bid, ask)
    return sum === undefined ? undefined : safeDivideDecimalString(sum, '2')
  }

  private handleL2Book(data: HlWsL2BookData) {
    const book = {
      provider: this.providerKey,
      marketId: data.coin,
      bids: data.levels[0]
        .flatMap((l) => toOrderbookLevel(data.coin, l.px, l.sz))
        .slice(0, HL_L2_BOOK_MAX_LEVELS_PER_SIDE),
      asks: data.levels[1]
        .flatMap((l) => toOrderbookLevel(data.coin, l.px, l.sz))
        .slice(0, HL_L2_BOOK_MAX_LEVELS_PER_SIDE),
      timestamp: data.time,
    }
    this.latestOrderbookByMarketId.set(data.coin, book)
    this.emitOrderbook(data.coin, book)
  }

  private handleL2(data: HlWsL2Data) {
    if (data.s !== undefined) {
      this.handleL2Book(data.s)
    }
    if (data.u !== undefined) {
      this.handleCompactL2Delta(data.u)
    }
    if (data.c === undefined) {
      return
    }
    const compressed = data.c
    this.orderbookDecodeChain.push(async () => {
      this.handleCompactL2Delta(
        await decodeCompressedJson<HlWsCompressedL2Data>(compressed)
      )
    })
  }

  private handleCompactL2Delta(delta: HlWsCompressedL2Data) {
    const previous = this.latestOrderbookByMarketId.get(delta.c)
    if (previous === undefined) {
      return
    }

    // Compact deltas decode asynchronously via `orderbookDecodeChain`, so one
    // can resolve after a newer frame (sync snapshot/update, or a later delta)
    // has already been applied. A delta no newer than the maintained book is
    // stale; applying it would overwrite fresher state with older levels.
    if (delta.t <= previous.timestamp) {
      return
    }

    const book: OrderbookResponse = {
      provider: this.providerKey,
      marketId: delta.c,
      bids: applyCompressedL2Side(
        delta.c,
        previous.bids,
        delta.l[0],
        delta.r?.[0] ?? [],
        'bid'
      ),
      asks: applyCompressedL2Side(
        delta.c,
        previous.asks,
        delta.l[1],
        delta.r?.[1] ?? [],
        'ask'
      ),
      timestamp: delta.t,
    }
    this.latestOrderbookByMarketId.set(delta.c, book)
    this.emitOrderbook(delta.c, book)
  }

  private emitOrderbook(marketId: string, book: OrderbookResponse) {
    const keys = this.orderbookKeysByMarketId.get(marketId)
    if (keys === undefined) {
      return
    }
    for (const key of keys) {
      this.emit(key, { channel: 'orderbook', data: book })
    }
  }

  private handleCandle(data: HlWsCandleData) {
    if (assetIsOutcome(data.s)) {
      return
    }
    this.emit(`candle:${data.s}:${data.i}`, {
      channel: 'candle',
      data: {
        t: data.t,
        o: data.o,
        h: data.h,
        l: data.l,
        c: data.c,
        v: data.v,
      },
    })
  }

  private handleTrades(data: HlWsTrade[]) {
    for (const trade of data) {
      if (assetIsOutcome(trade.coin)) {
        continue
      }
      this.emit(`trades:${trade.coin}`, {
        channel: 'trades',
        data: [
          {
            provider: this.providerKey,
            marketId: trade.coin,
            price: trade.px,
            size: trade.sz,
            timestamp: trade.time,
            side: trade.side === 'B' ? 'buy' : 'sell',
            id: trade.tid !== undefined ? String(trade.tid) : trade.hash,
          },
        ],
      })
    }
  }

  private handleOrderUpdates(data: HlWsOrder[]) {
    const key = this.orderUpdatesKey
    const client = this.client
    const epoch = this.orderUpdatesEpoch
    if (key === undefined || client === undefined) {
      return
    }
    this.orderUpdateChain.push(async () => {
      if (epoch !== this.orderUpdatesEpoch || key !== this.orderUpdatesKey) {
        return
      }
      const user = key.slice('orderUpdates:'.length)
      const openOrderReads = new Map<
        string,
        Promise<HlFrontendOpenOrders | undefined>
      >()
      const mapped = await Promise.all(
        data.map(async (update) => {
          const basic = update.order
          if (
            assetIsOutcome(basic.coin) ||
            this.registry?.get(basic.coin) === undefined
          ) {
            return undefined
          }
          let detail: HlOrderDetail
          try {
            detail = await this.readOrderDetail(user, client, update)
          } catch (error) {
            if (!(error instanceof PerpsError)) {
              throw error
            }
            wsLog.droppedRow(
              this.providerKey,
              'order',
              `${basic.oid}: ${error.message}`
            )
            return undefined
          }
          const order = mapOrderRow(basic.coin, this.registry, (resolved) =>
            mapOrder(detail, resolved)
          )
          if (
            order === undefined ||
            detail.status !== 'open' ||
            detail.order.isPositionTpsl === true ||
            !isTriggerOrder(order)
          ) {
            return order
          }
          const parentOrderId = await this.readParentOrderId(
            user,
            client,
            order.market,
            basic.oid,
            openOrderReads
          )
          return parentOrderId === undefined
            ? order
            : mapOrder(detail, order.market, parentOrderId)
        })
      )
      if (epoch !== this.orderUpdatesEpoch || key !== this.orderUpdatesKey) {
        return
      }
      const orders: Order[] = []
      const terminated: string[] = []
      for (const order of mapped) {
        if (order === undefined) {
          continue
        }
        orders.push(order)
        if (!isActiveOrderStatus(order.status)) {
          terminated.push(order.orderId)
        }
      }
      this.emit(key, { channel: 'orderUpdates', data: { orders, terminated } })
    })
  }

  // REST supplies execution metadata; the stream owns this event's lifecycle and quantities.
  private async readOrderDetail(
    user: string,
    client: PerpsSDKClient,
    update: HlWsOrder
  ): Promise<HlOrderDetail> {
    const basic = update.order
    const metadata = await retryWithBackoff(
      async () => {
        const response = await infoRequest<HlOrderStatusResponse>(
          this.orderApiUrl,
          { type: 'orderStatus', user, oid: basic.oid },
          hlInfoOptions(client)
        )
        if (response.status !== 'order') {
          throw new PerpsError(
            PerpsErrorCode.OrderNotFound,
            `Hyperliquid order metadata not found: ${basic.oid}`
          )
        }
        return response.order.order
      },
      {
        maxAttempts: ORDER_STATUS_MAX_ATTEMPTS,
        baseDelayMs: ORDER_STATUS_RETRY_BASE_DELAY_MS,
        shouldRetry: (error) =>
          error instanceof PerpsError &&
          error.code === PerpsErrorCode.OrderNotFound,
      }
    )
    return {
      status: update.status,
      statusTimestamp: update.statusTimestamp,
      order: {
        ...metadata,
        coin: basic.coin,
        side: basic.side,
        limitPx: basic.limitPx,
        sz: basic.sz,
        oid: basic.oid,
        timestamp: basic.timestamp,
        origSz: basic.origSz,
        cloid: basic.cloid ?? metadata.cloid,
      },
    }
  }

  // The stream row does not name the parent of a TP/SL leg; the open-order read lists the leg under it.
  private async readParentOrderId(
    user: string,
    client: PerpsSDKClient,
    market: MarketDisplay,
    oid: number,
    openOrderReads: Map<string, Promise<HlFrontendOpenOrders | undefined>>
  ): Promise<string | undefined> {
    const dex = resolveOpenOrdersDexName(market)
    let read = openOrderReads.get(dex)
    if (read === undefined) {
      read = this.readFrameEnrichment('open order parent', (signal) =>
        infoRequest<HlFrontendOpenOrders>(
          this.orderApiUrl,
          { type: 'frontendOpenOrders', user, ...(dex ? { dex } : {}) },
          hlInfoOptions(client, { signal })
        )
      )
      openOrderReads.set(dex, read)
    }
    const parent = (await read)?.find((order) =>
      order.children?.some((child) => child.oid === oid)
    )
    return parent === undefined ? undefined : String(parent.oid)
  }

  private handleUserFills(data: HlWsUserFillsData) {
    this.emitFills(data.user, data.isSnapshot, data.fills)
  }

  private handleUserTwapSliceFills(data: HlWsUserTwapSliceFillsData) {
    this.emitFills(
      data.user,
      data.isSnapshot,
      data.twapSliceFills.map(({ fill }) => fill)
    )
  }

  private emitFills(
    user: string,
    isSnapshot: boolean | undefined,
    fills: HlUserFill[]
  ) {
    // The snapshot frame carries up to ~2000 historical fills and is replayed
    // on every reconnect via `replaySubs`; emitting them would surface old
    // fills as live events on each network blip. Suppress it to an empty event
    // (fill history is available via REST `getFills`) so only live fills are
    // delivered as events.
    const items = isSnapshot
      ? []
      : fills.flatMap((f) => {
          if (assetIsOutcome(f.coin)) {
            return []
          }
          const market = this.registry?.get(f.coin)
          const mapped = market && mapFill(f, market, user)
          return mapped ? [mapped] : []
        })
    const client = this.client
    this.fillChain.push(async () => {
      const leverages =
        client === undefined || !isAddress(user, { strict: false })
          ? undefined
          : await this.readFrameEnrichment('fill leverage', (signal) =>
              fetchFillLeverages(
                { client, apiUrl: this.orderApiUrl },
                user,
                items,
                { signal }
              )
            )
      this.emit(`fills:${user.toLowerCase()}`, {
        channel: 'fills',
        data: items.map((fill) =>
          buildFill(fill, leverages?.get(fill.market.id))
        ),
      })
    })
  }

  private handleAllDexsClearinghouseState(
    data: HlWsAllDexsClearinghouseStateData
  ) {
    const positions = data.clearinghouseStates.flatMap(([, state]) =>
      state.assetPositions.flatMap((ap) => {
        if (
          assetIsOutcome(ap.position.coin) ||
          !isOpenAssetPosition(ap as HlAssetPosition)
        ) {
          return []
        }
        const market = this.registry?.get(ap.position.coin)
        const position =
          market === undefined
            ? undefined
            : mapPosition(ap as HlAssetPosition, toPerpsMarketDisplay(market))
        return position === undefined ? [] : [position]
      })
    )
    this.emit(`positions:${data.user.toLowerCase()}`, {
      channel: 'positions',
      data: positions,
    })

    const { accountValue, marginUsed } = perpsTotals(
      data.clearinghouseStates.map(([, state]) => state)
    )

    const key = data.user.toLowerCase()
    this.latestPerpsByUser.set(key, { positions, marginUsed })
    this.emitUnifiedSummary(key)

    // Equity semantics, matching the REST summary: `accountValue` already
    // carries locked margin and unrealized PnL. Spot balances stream apart,
    // so this portfolio value covers perps equity only — which is why the
    // frame is gated on the abstraction mode below.
    this.emitSummaryIfModeAllows(data.user, {
      portfolioValue: accountValue,
      availableMargin: subtractDecimalString(accountValue, marginUsed),
      marginUsed,
      unrealizedPnl: sumUnrealizedPnl(positions),
    })
  }

  /** Whether the mode's collateral lives per-dex, making the perps-only
   * summary frame honest. Unified/portfolio hold collateral in spot. */
  private static summaryComputableFor(mode: HlAbstractionMode | null): boolean {
    return (
      mode !== HlAbstractionMode.UNIFIED_ACCOUNT &&
      mode !== HlAbstractionMode.PORTFOLIO_MARGIN
    )
  }

  private async acquireSpotWire(address: string): Promise<() => void> {
    // Lowercased in the payload too, so releases from either holder (public
    // channel or pipeline) unsubscribe with an identical payload.
    const user = address.toLowerCase()
    const epoch = this.spotWireEpoch
    const wireKey = `spot:${user}`
    const payload = { type: 'spotState', user }
    const count = this.spotRefs.get(user) ?? 0
    this.spotRefs.set(user, count + 1)
    let releasePrices: (() => void) | undefined
    let released = false
    const release = () => {
      if (released || epoch !== this.spotWireEpoch) {
        return
      }
      released = true
      releasePrices?.()
      const remaining = (this.spotRefs.get(user) ?? 1) - 1
      if (remaining <= 0) {
        this.spotRefs.delete(user)
        this.latestSpotByUser.delete(user)
        this.unregisterSub(wireKey)
        this.rws.send(
          JSON.stringify({ method: 'unsubscribe', subscription: payload })
        )
      } else {
        this.spotRefs.set(user, remaining)
      }
    }
    try {
      await this.assetRegistry?.sync()
      if (count === 0) {
        await this.registerSub(wireKey, payload)
      }
      if (epoch === this.spotWireEpoch) {
        releasePrices = await super.subscribe(
          { channel: 'marketsContext', dex: this.providerKey },
          this.revalueSpotBalances
        )
      }
      return release
    } catch (error) {
      release()
      throw error
    }
  }

  /** Start or stop the spot-fed unified pipeline to match the resolved mode. */
  private syncUnifiedPipeline(
    key: string,
    address: string,
    mode: HlAbstractionMode | null
  ) {
    const unified = !HyperliquidWsProvider.summaryComputableFor(mode)
    const existing = this.unifiedSummaryByUser.get(key)
    if (unified && existing === undefined) {
      const epoch = this.spotWireEpoch
      const releaseSpot = this.acquireSpotWire(address).catch((error) => {
        if (this.unifiedSummaryByUser.get(key)?.releaseSpot === releaseSpot) {
          this.unifiedSummaryByUser.delete(key)
        }
        wsLog.handlerFailure(this.providerKey, error)
        return () => {}
      })
      if (epoch !== this.spotWireEpoch) {
        return
      }
      this.unifiedSummaryByUser.set(key, { releaseSpot })
      const spot = this.latestSpotByUser.get(key)
      if (spot !== undefined) {
        this.handleSpotState(spot)
      }
    } else if (!unified && existing !== undefined) {
      this.unifiedSummaryByUser.delete(key)
      void existing.releaseSpot.then((release) => release())
    }
  }

  private emitUnifiedSummary(key: string) {
    const pipeline = this.unifiedSummaryByUser.get(key)
    const perps = this.latestPerpsByUser.get(key)
    // Both envelopes must have arrived: a spot-only summary would report
    // zero margin used against real positions.
    if (
      pipeline?.spot === undefined ||
      pipeline.availableMargin === undefined ||
      perps === undefined
    ) {
      return
    }
    const portfolioValue = [
      ...pipeline.spot.collateralBalances,
      ...pipeline.spot.balances,
    ].reduce(
      (sum, balance) =>
        addDecimalString(
          sum,
          unknownToDecimalString(
            balance.valueUsd,
            'spotBalance.valueUsd',
            this.providerKey
          )
        ),
      '0'
    )
    this.emit(`accountSummary:${key}`, {
      channel: 'accountSummary',
      data: {
        portfolioValue,
        availableMargin: pipeline.availableMargin,
        marginUsed: perps.marginUsed,
        unrealizedPnl: sumUnrealizedPnl(perps.positions),
      },
    })
  }

  /** Re-read the abstraction mode this long after the previous read, so an
   * in-session account-mode switch flips the gate within one refresh. */
  private static readonly ABSTRACTION_TTL_MS = 15_000

  /** Subscribe-triggered re-reads younger than this are skipped: a config
   * change resubscribes every consumer hook in one React commit, and one
   * read serves them all. */
  private static readonly REFRESH_COALESCE_MS = 200

  private emitSummaryIfModeAllows(
    user: string,
    summary: {
      portfolioValue: string
      availableMargin: string
      marginUsed: string
      unrealizedPnl: string
    }
  ) {
    const key = user.toLowerCase()
    if (!this.summaryUsers.has(key)) {
      return
    }
    // Without a client there is no way to read the mode; keep the historic
    // always-emit behavior rather than silencing every standalone consumer.
    if (this.client === undefined) {
      this.emit(`accountSummary:${key}`, {
        channel: 'accountSummary',
        data: summary,
      })
      return
    }
    const entry = this.abstractionByUser.get(key)
    if (entry === undefined || entry === 'pending') {
      this.heldSummaryByUser.set(key, summary)
      if (entry === undefined) {
        this.fetchAbstractionMode(user, key)
      }
      return
    }
    if (Date.now() - entry.readAt > HyperliquidWsProvider.ABSTRACTION_TTL_MS) {
      // Refresh in the background; the current mode keeps gating meanwhile,
      // so frames neither stall nor mis-emit while the read is in flight.
      this.fetchAbstractionMode(user, key, entry)
    }
    if (!HyperliquidWsProvider.summaryComputableFor(entry.mode)) {
      return
    }
    this.emit(`accountSummary:${key}`, {
      channel: 'accountSummary',
      data: summary,
    })
  }

  private fetchAbstractionMode(
    user: string,
    key: string,
    refreshing?: { mode: HlAbstractionMode | null; readAt: number }
  ) {
    const client = this.client
    if (client === undefined || !this.summaryUsers.has(key)) {
      return
    }
    // A background refresh keeps the current entry live (stamped now so
    // frames don't re-kick the read); the first read holds frames instead.
    this.abstractionByUser.set(
      key,
      refreshing ? { ...refreshing, readAt: Date.now() } : 'pending'
    )
    const read = Symbol()
    this.abstractionReadsByUser.set(key, read)
    // "Never set abstraction" is a successful 200 `null` body — only a fetch
    // failure clears a first read so the next frame retries it. A failed
    // refresh keeps the previous mode until the TTL passes again.
    infoRequest<HlAbstractionMode | null>(
      DEFAULT_HYPERLIQUID_API_URL,
      { type: 'userAbstraction', user },
      hlInfoOptions(client)
    ).then(
      (mode) => {
        if (this.abstractionReadsByUser.get(key) !== read) {
          return
        }
        this.abstractionReadsByUser.delete(key)
        this.abstractionByUser.set(key, { mode, readAt: Date.now() })
        this.syncUnifiedPipeline(key, user, mode)
        const held = this.heldSummaryByUser.get(key)
        this.heldSummaryByUser.delete(key)
        if (held && HyperliquidWsProvider.summaryComputableFor(mode)) {
          this.emit(`accountSummary:${key}`, {
            channel: 'accountSummary',
            data: held,
          })
        }
      },
      (error) => {
        if (this.abstractionReadsByUser.get(key) !== read) {
          return
        }
        this.abstractionReadsByUser.delete(key)
        if (!refreshing) {
          this.abstractionByUser.delete(key)
        }
        wsLog.handlerFailure(this.providerKey, error)
      }
    )
  }

  private handleActiveAssetData(data: HlActiveAssetData) {
    const market = this.registry?.get(data.coin)
    if (market === undefined) {
      throw new PerpsError(
        PerpsErrorCode.ValidationError,
        `[${this.providerKey}] activeAssetData frame names unknown market '${data.coin}'.`
      )
    }
    const [buy, sell] = data.availableToTrade
    this.emit(`activeAssetData:${data.user.toLowerCase()}:${data.coin}`, {
      channel: 'availableToTrade',
      data: {
        providerId: market.providerId,
        marketId: market.id,
        asset: toAssetDisplay(market.quoteAsset),
        buy,
        sell,
      },
    })
  }

  private handleSpotState(data: HlWsSpotStateData) {
    const user = data.user.toLowerCase()
    this.latestSpotByUser.set(user, data)
    const markets = this.registry?.activeMarkets ?? []
    const pipeline = this.unifiedSummaryByUser.get(user)
    if (pipeline !== undefined) {
      const settlementAssetId = markets.find(
        (m) => m.categoryId === this.providerKey
      )?.quoteAsset.id
      const available = availableAfterMaintenance(
        data.spotState,
        settlementAssetId
      )
      if (available === undefined) {
        this.fetchAvailableAfterMaintenance(user, data.user, settlementAssetId)
      } else {
        pipeline.availableMargin = available
      }
    }
    this.emitSpotBalances(user)
  }

  private emitSpotBalances(user: string) {
    const data = this.latestSpotByUser.get(user)
    if (data === undefined) {
      return
    }
    const markets = this.registry?.activeMarkets ?? []
    const priceById = spotPriceById(markets, this.mergedMids())
    const balances = data.spotState.balances
      .filter((balance) => !assetIsOutcome(balance.coin))
      .filter(
        (balance) => safeIsDecimalStringGreaterThan(balance.total, '0') === true
      )
      .map((balance) => ({ balance, total: balance.total }))
    const pipeline = this.unifiedSummaryByUser.get(user)
    // Known spot markets await a price; unlisted tokens keep their unpriced balance.
    if (
      balances.some(({ balance }) => {
        const price = priceById.get(String(balance.token))
        return price !== undefined && isDecimalStringZero(price)
      })
    ) {
      if (pipeline !== undefined) {
        pipeline.spot = undefined
      }
      return
    }
    const rows = balances.map(({ balance, total }) => {
      const free = safeSubtractDecimalString(total, balance.hold)
      return {
        ...spotBalance(
          spotAssetFromToken(
            balance,
            this.assetRegistry?.get(String(balance.token))
          ),
          total,
          priceById
        ),
        locked: balance.hold,
        transferable:
          free === undefined ? '0' : calculateTransferable(free, total),
      }
    })
    this.emit(`spotState:${user}`, {
      channel: 'spotBalances',
      data: rows,
    })
    if (pipeline !== undefined) {
      pipeline.spot = partitionSpotBalances(
        rows,
        new Set(markets.map((market) => market.quoteAsset.id))
      )
      this.emitUnifiedSummary(user)
    }
  }

  /** Read the venue buying power over REST when the spot frame omits it. */
  private fetchAvailableAfterMaintenance(
    key: string,
    user: string,
    quoteAssetId: string | undefined
  ) {
    const client = this.client
    const pipeline = this.unifiedSummaryByUser.get(key)
    if (
      client === undefined ||
      pipeline === undefined ||
      pipeline.availableMarginPending
    ) {
      return
    }
    pipeline.availableMarginPending = true
    infoRequest<HlSpotClearinghouseState>(
      DEFAULT_HYPERLIQUID_API_URL,
      { type: 'spotClearinghouseState', user },
      hlInfoOptions(client)
    ).then(
      (state) => {
        const current = this.unifiedSummaryByUser.get(key)
        if (current === undefined) {
          return
        }
        current.availableMarginPending = false
        current.availableMargin = availableAfterMaintenance(state, quoteAssetId)
        this.emitUnifiedSummary(key)
      },
      (error) => {
        const current = this.unifiedSummaryByUser.get(key)
        if (current !== undefined) {
          current.availableMarginPending = false
        }
        wsLog.handlerFailure(this.providerKey, error)
      }
    )
  }
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null

/** A WebSocket figure as a string; a venue number is spelled as a decimal
 * string, and a non-finite number gives `undefined`. */
function wsFigureToDecimalString(value: string | number): string | undefined {
  return typeof value === 'number' ? safeNumberToDecimalString(value) : value
}

function optionalWsFigureToDecimalString(
  value: string | number | null | undefined
): string | undefined {
  return value == null ? undefined : wsFigureToDecimalString(value)
}

const toMarketCapString = (
  price: string,
  circulatingSupply: string | number | undefined
): string | undefined => {
  const supply = optionalWsFigureToDecimalString(circulatingSupply)
  if (
    supply === undefined ||
    safeIsDecimalStringGreaterThan(price, '0') !== true ||
    safeIsDecimalStringGreaterThan(supply, '0') !== true
  ) {
    return undefined
  }
  return safeMultiplyDecimalString(price, supply)
}

function mergePerpAssetCtx(
  previous: HlWsPerpAssetCtx | undefined,
  marketId: string,
  update: HlWsPerpAssetCtxPayload
): HlWsPerpAssetCtx | undefined {
  const funding = update.funding ?? previous?.funding
  const openInterest = update.openInterest ?? previous?.openInterest
  const dayNtlVlm = update.dayNtlVlm ?? previous?.dayNtlVlm
  const prevDayPx = update.prevDayPx ?? previous?.prevDayPx
  const markPx = update.markPx ?? previous?.markPx
  const midPx = 'midPx' in update ? update.midPx : previous?.midPx
  const oraclePx = update.oraclePx ?? previous?.oraclePx

  if (
    funding === undefined ||
    openInterest === undefined ||
    dayNtlVlm === undefined ||
    prevDayPx === undefined ||
    markPx === undefined ||
    midPx === undefined ||
    oraclePx === undefined
  ) {
    return undefined
  }

  return {
    coin: marketId,
    funding,
    openInterest,
    dayNtlVlm,
    prevDayPx,
    markPx,
    midPx,
    oraclePx,
  }
}

function allDexsAssetCtxEntries(
  data: HlWsAllDexsAssetCtxsData
): [string, HlWsPerpAssetCtxPayload[]][] {
  return data.assetCtxs ?? data.ctxs ?? []
}

function activePerpAssetCtx(
  marketId: string,
  ctx: HlWsActiveAssetCtxData['ctx']
): HlWsPerpAssetCtx | undefined {
  const funding = optionalWsFigureToDecimalString(ctx.funding)
  const openInterest = optionalWsFigureToDecimalString(ctx.openInterest)
  const dayNtlVlm = optionalWsFigureToDecimalString(ctx.dayNtlVlm)
  const prevDayPx = optionalWsFigureToDecimalString(ctx.prevDayPx)
  const markPx = optionalWsFigureToDecimalString(ctx.markPx)
  const midPx = optionalWsFigureToDecimalString(ctx.midPx) ?? null
  const oraclePx = optionalWsFigureToDecimalString(ctx.oraclePx)

  if (
    funding === undefined ||
    openInterest === undefined ||
    dayNtlVlm === undefined ||
    prevDayPx === undefined ||
    markPx === undefined ||
    oraclePx === undefined
  ) {
    return undefined
  }

  return {
    coin: marketId,
    funding,
    openInterest,
    dayNtlVlm,
    prevDayPx,
    markPx,
    midPx,
    oraclePx,
  }
}

function mapSpotMarketContext(
  providerKey: ProviderId,
  marketId: string,
  ctx: HlWsSpotAssetCtx,
  fast?: HlWsFastAssetCtx
): MarketContext | undefined {
  const midPrice = optionalWsFigureToDecimalString(ctx.midPx ?? ctx.markPx)
  const markPrice = optionalWsFigureToDecimalString(ctx.markPx)
  if (midPrice === undefined || markPrice === undefined) {
    return undefined
  }

  const emittedMarkPrice = fast?.markPx != null ? fast.markPx : markPrice
  return {
    provider: providerKey,
    marketId,
    midPrice: fast?.midPx != null ? fast.midPx : midPrice,
    markPrice: emittedMarkPrice,
    prevDayPrice: optionalWsFigureToDecimalString(ctx.prevDayPx),
    volume24h: optionalWsFigureToDecimalString(ctx.dayNtlVlm),
    marketCap: toMarketCapString(emittedMarkPrice, ctx.circulatingSupply),
  }
}

const BOOK_LEVEL_ROW = 'order book level'

/** The venue price when it is a decimal string, or `undefined` after a logged skip. */
function bookLevelPrice(
  marketId: string,
  price: string
): DecimalString | undefined {
  if (!isDecimalString(price)) {
    wsLog.skippedRow(PROVIDER_KEY, BOOK_LEVEL_ROW, 'price', price, marketId)
    return undefined
  }
  return price
}

/** The venue size when it is a decimal string, or `undefined` after a logged skip. */
function bookLevelSize(
  marketId: string,
  size: string
): DecimalString | undefined {
  if (!isDecimalString(size)) {
    wsLog.skippedRow(PROVIDER_KEY, BOOK_LEVEL_ROW, 'size', size, marketId)
    return undefined
  }
  return size
}

/** One order-book level, or none when the venue price or size is invalid. */
function toOrderbookLevel(
  marketId: string,
  price: string,
  size: string
): OrderbookLevel[] {
  const levelPrice = bookLevelPrice(marketId, price)
  const levelSize =
    levelPrice === undefined ? undefined : bookLevelSize(marketId, size)
  return levelPrice === undefined || levelSize === undefined
    ? []
    : [{ price: levelPrice, size: levelSize }]
}

function compactRemovalPrice(
  levels: OrderbookLevel[],
  value: number | string | { p: string }
): string | undefined {
  if (typeof value === 'number') {
    return levels[value]?.price
  }
  return typeof value === 'string' ? value : value.p
}

function applyCompressedL2Side(
  marketId: string,
  previous: OrderbookLevel[],
  updates: HlWsCompressedL2Data['l'][number],
  removals: NonNullable<HlWsCompressedL2Data['r']>[number],
  side: 'bid' | 'ask'
): OrderbookLevel[] {
  const byPrice = new Map(previous.map((level) => [level.price, level.size]))
  for (const removal of removals) {
    const price = compactRemovalPrice(previous, removal)
    if (price !== undefined) {
      byPrice.delete(price)
    }
  }
  for (const update of updates) {
    const price = bookLevelPrice(marketId, update.p)
    if (price === undefined) {
      continue
    }
    const size = bookLevelSize(marketId, update.s)
    // A level whose new size is unknown must not keep its old size.
    if (size === undefined || safeIsDecimalStringZero(size) !== false) {
      byPrice.delete(price)
    } else {
      byPrice.set(price, size)
    }
  }

  return [...byPrice.entries()]
    .map(([price, size]) => ({ price, size }))
    .sort((a, b) =>
      side === 'bid'
        ? compareDecimalStrings(b.price, a.price)
        : compareDecimalStrings(a.price, b.price)
    )
    .slice(0, HL_L2_BOOK_MAX_LEVELS_PER_SIDE)
}

/**
 * Minimal presence/type check of the channel-discriminating and required
 * fields the matching handler dereferences without its own guard. A frame
 * that parses but fails this is a bad frame (log + skip), distinct from a
 * handler that throws on otherwise-shaped data. Unknown channels pass through
 * to the dispatch switch, which silently ignores them.
 */
function isValidHlFrame(channel: string, data: unknown): boolean {
  // `fastAssetCtxs` carries a base64 string payload, not an object.
  if (channel === 'fastAssetCtxs' || channel === 'pac' || channel === 'sac') {
    return typeof data === 'string'
  }
  if (!isObject(data)) {
    return false
  }
  switch (channel) {
    case 'allDexsAssetCtxs':
      return Array.isArray(data.assetCtxs) || Array.isArray(data.ctxs)
    case 'activeAssetCtx':
    case 'activeSpotAssetCtx':
      return typeof data.coin === 'string' && isObject(data.ctx)
    case 'l2Book':
      return (
        typeof data.coin === 'string' &&
        Array.isArray(data.levels) &&
        Array.isArray(data.levels[0]) &&
        Array.isArray(data.levels[1]) &&
        typeof data.time === 'number'
      )
    case 'l2':
      return typeof data.c === 'string' || isObject(data.s) || isObject(data.u)
    case 'candle':
      return typeof data.s === 'string' && typeof data.i === 'string'
    case 'trades':
      return Array.isArray(data)
    case 'orderUpdates':
      return Array.isArray(data)
    case 'userFills':
      return typeof data.user === 'string' && Array.isArray(data.fills)
    case 'userTwapSliceFills':
      return typeof data.user === 'string' && Array.isArray(data.twapSliceFills)
    case 'allDexsClearinghouseState':
      return (
        typeof data.user === 'string' && Array.isArray(data.clearinghouseStates)
      )
    case 'spotState':
      return (
        typeof data.user === 'string' &&
        isObject(data.spotState) &&
        Array.isArray(data.spotState.balances)
      )
    case 'activeAssetData':
      return (
        typeof data.user === 'string' &&
        typeof data.coin === 'string' &&
        Array.isArray(data.availableToTrade) &&
        data.availableToTrade.length === 2
      )
    default:
      return true
  }
}
