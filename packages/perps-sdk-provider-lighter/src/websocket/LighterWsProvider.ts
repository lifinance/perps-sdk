import {
  addDecimalString,
  cachePromise,
  createSafeFunction,
  getMarketRegistry,
  isDecimalStringGreaterThan,
  isSpotCategory,
  type MarketRegistry,
  numberToDecimalString,
  PerpsError,
  type PerpsProvider,
  type PerpsSDKClient,
  type ProviderGetQuoteParams,
  type QuoteListener,
  ReconnectingWebSocket,
  resolveRetryPolicy,
  resolveSubscribeQuote,
  safeUnknownToDecimalString,
  subtractDecimalString,
  toPerpsMarketDisplay,
  unknownToDecimalString,
  WsProviderBase,
  type WsProviderFactory,
  type WsProviderFactoryParams,
  wsLog,
} from '@lifi/perps-sdk'
import {
  type AccountSummary,
  type Fill,
  type Market,
  type MarketContext,
  PerpsErrorCode,
  type Position,
  type Subscription,
} from '@lifi/perps-types'
import type { Address } from 'viem'
import { lighterPortfolioValue } from '../accountSummary.js'
import {
  DEFAULT_LIGHTER_REST_URL,
  DEFAULT_LIGHTER_WS_URL,
  LIGHTER_BASE_FEE_TIER,
  LIGHTER_COLLATERAL_ASSETS,
  LIGHTER_INVALID_AUTH_CODE,
  LIGHTER_PROVIDER_KEY,
  LIGHTER_RH_PROVIDER_KEY,
} from '../constants.js'
import type { LighterPerpsProvider } from '../LighterProvider.js'
import type {
  LtAccountPosition,
  LtOrder,
  LtTrade,
  LtWsAccountAllMessage,
  LtWsAccountAllOrdersMessage,
  LtWsAccountAllPositionsMessage,
  LtWsAccountAllTradesMessage,
  LtWsCandleMessage,
  LtWsMarketStats,
  LtWsMarketStatsAllMessage,
  LtWsMessage,
  LtWsOrderBookMessage,
  LtWsSpotMarketStats,
  LtWsSpotMarketStatsAllMessage,
  LtWsTradeMessage,
  LtWsUserStatsMessage,
} from '../types/index.js'
import { LIGHTER_RETRY_DEFAULTS, LighterApiClient } from '../utils/apiClient.js'
import {
  fetchDetailedAccount,
  isOpenPosition,
  mapFill,
  mapInterval,
  mapMarketContext,
  mapOrderUpdates,
  mapPosition,
} from '../utils/index.js'
import { spotPriceByAssetId, spotValuation } from '../utils/spotPrice.js'
import { resolveTradePrice } from '../utils/tradePrice.js'
import { askOrder, bidOrder, OrderBookSide } from './orderBookSide.js'

// Public channels: `marketsContext` (market_stats/all + spot_market_stats/all),
// `marketContext` (market_stats/N or spot_market_stats/N), `orderbook`
// (order_book/N), `trades` (trade/N), `candle` (candle/N/resolution),
// `fills` (account_all_trades/N), `positions` (account_all_positions/N),
// `accountSummary` (user_stats/N + account_all/N, priced by the
// `marketsContext` spot marks).
// Authenticated channels (resolve an auth token per subscribe send):
//   - orderUpdates → account_all_orders/{account_index}
//   - accountSummary spot balances → account_all_assets/{account_index}, when
//     a token resolves at subscribe time; else the public account_all/N
//
// Auth pattern (per Lighter WS spec): the subscribe payload carries the
// token directly — `{ type: "subscribe", channel: "...", auth: "<token>" }`.
// The token is resolved per send (default: the co-registered `lighterProvider`
// plugin's `resolveAuthToken`), so reconnects after the original token expires
// automatically pick up a fresh one.
//
// account_index is resolved per-address via `/api/v1/account?by=l1_address`
// and cached for the lifetime of the provider — Lighter's account index is
// stable for a given L1 wallet.
//
// The market identity for each `market_id` is resolved from the shared
// MarketRegistry. The canonical `Market.id` for Lighter is `String(market_id)`
// ("0", "1", …); the full market identity (base/quote `Asset`) is carried
// verbatim onto mapped orders/fills/positions.
//
// Orderbook is stateful: the first message is a full snapshot, subsequent
// messages are deltas where size=0 deletes a level.

const LIGHTER_ACCOUNT_CHANNEL = {
  orderUpdates: 'account_all_orders',
  fills: 'account_all_trades',
  positions: 'account_all_positions',
} as const

/** Channels whose wire name or handler reads market identity from the registry. */
function channelNeedsMarkets(channel: Subscription['channel']): boolean {
  return (
    channel === 'marketContext' ||
    channel === 'accountSummary' ||
    channel === 'orderUpdates' ||
    channel === 'fills' ||
    channel === 'positions'
  )
}

/**
 * Resolves a Lighter auth token for the given L1 address, or `undefined` when
 * no source can produce one. Called on the initial subscribe and again on
 * every reconnect, so it must return a token still valid a few minutes out.
 *
 * The default resolver — the co-registered `lighterProvider` plugin's
 * `resolveAuthToken` — satisfies that: it never yields an expired token.
 * Stored read-only tokens past expiry are filtered out and otherwise carry a
 * ~10-year lifetime; near-expiry standard tokens are re-created within their
 * renew buffer; and a server-rejected token self-heals on the next resolve. A
 * supplied override owns its own freshness.
 *
 * @public
 */
export type LighterAuthTokenResolver = (
  address: Address
) => Promise<string | undefined>

interface SubState {
  /** Raw Lighter WS channel name (e.g. `order_book/5`, `account_all_orders/42`). */
  channel: string
  /** L1 address that triggered this sub (auth channels only). */
  address?: Address
  /** Whether this channel needs an `auth` field on each subscribe send. */
  needsAuth: boolean
  key?: string
  token?: string
  failure?: PerpsError
}

/** Settlement equity and per-asset route quantities for account valuation. */
interface AccountSummaryInputs {
  perps?: { equity: string } & Omit<AccountSummary, 'portfolioValue'>
  balances?: Map<number, { spot: string; margin: string }>
  lastPortfolioValue?: string
}

interface OrderbookState {
  bids: OrderBookSide
  asks: OrderBookSide
  assetId: string
}

/**
 * Options for {@link lighterWsProvider} / {@link LighterWsProvider}.
 *
 * @public
 */
export interface LighterWsProviderOptions {
  /**
   * REST base URL for `/api/v1/account` lookups when no `lighterProvider`
   * plugin is registered for the provider key on the same
   * {@link PerpsSDKClient}. Defaults to mainnet. A registered plugin does the
   * lookup on its own REST host, under its request hold.
   */
  restUrl?: string
  /**
   * Override for auth-token resolution on authenticated channels
   * (orderUpdates, accountSummary spot balances). Defaults to the co-registered
   * `lighterProvider` plugin's `resolveAuthToken`; supply this only for a
   * standalone WS client with no Lighter REST plugin on the same
   * {@link PerpsSDKClient}.
   */
  resolveAuthToken?: LighterAuthTokenResolver
}

/**
 * Perps equity plus the USD value of every positive held balance. A non-
 * settlement asset counts its spot and margin routes; the settlement asset
 * counts its spot route only, because the equity already holds its margin.
 *
 * @throws {PerpsError} `SDKError` when a held asset's spot mark does not
 *   match the decimal pattern.
 */
const heldPortfolioValue = (
  perpsEquity: string,
  balances: ReadonlyMap<number, { spot: string; margin: string }>,
  settlementAssetIndex: number,
  markets: readonly Market[],
  contexts: readonly MarketContext[]
): string => {
  const held = [...balances]
    .map(
      ([assetId, { spot, margin }]) =>
        [
          assetId,
          assetId === settlementAssetIndex
            ? spot
            : addDecimalString(spot, margin),
        ] as const
    )
    .filter(([, balance]) => isDecimalStringGreaterThan(balance, '0'))
  const spotPrices = spotPriceByAssetId(
    markets,
    contexts,
    new Set(
      held
        .filter(([assetId]) => assetId !== settlementAssetIndex)
        .map(([assetId]) => String(assetId))
    )
  )
  return lighterPortfolioValue(
    perpsEquity,
    held.map(
      ([assetId, balance]) =>
        spotValuation(assetId, balance, settlementAssetIndex, spotPrices)
          .valueUsd
    )
  )
}

const safeHeldPortfolioValue = createSafeFunction(
  'heldPortfolioValue',
  heldPortfolioValue
)

/**
 * Lighter WebSocket provider (extends {@link WsProviderBase}): subscribes to
 * Lighter's WS channels (orderbook, candle, marketsContext, orders,
 * positions), attaching auth tokens to gated channels. Construct via {@link lighterWsProvider}.
 *
 * @public
 */
export class LighterWsProvider extends WsProviderBase<SubState> {
  private readonly api: LighterApiClient
  private readonly resolveAuthTokenOverride:
    | LighterAuthTokenResolver
    | undefined
  private readonly client: PerpsSDKClient | undefined

  private readonly orderbooks = new Map<number, OrderbookState>()
  private marketsContext: Record<string, MarketContext> = {}

  /**
   * `address → market_id → Position`. `subscribed/...` frames reseed it and
   * `update/...` frames upsert into it (zero size deletes), so every emission
   * is a full open-position snapshot per the `PositionsEvent` contract.
   */
  private readonly positionsByAddress = new Map<string, Map<number, Position>>()

  private readonly accountSummaryInputs = new Map<
    string,
    AccountSummaryInputs
  >()

  private readonly registry: MarketRegistry | undefined

  private readonly accountIndexCache = new Map<string, number>()
  private readonly accountIndexPromises = new Map<string, Promise<number>>()
  private readonly rejectedTokens = new Map<string, Set<string>>()

  constructor(
    wsUrl: string = DEFAULT_LIGHTER_WS_URL,
    providerKey: string = LIGHTER_PROVIDER_KEY,
    options: LighterWsProviderOptions = {},
    client?: PerpsSDKClient
  ) {
    super(
      new ReconnectingWebSocket(wsUrl, { pingPayload: '{"type":"ping"}' }),
      providerKey
    )
    this.api = new LighterApiClient(
      options.restUrl ?? DEFAULT_LIGHTER_REST_URL,
      {
        policy: resolveRetryPolicy(
          LIGHTER_RETRY_DEFAULTS,
          client?.config.retry,
          providerKey
        ),
        fetchImpl: client?.config.fetch,
      }
    )
    this.resolveAuthTokenOverride = options.resolveAuthToken
    this.client = client
    this.registry = client && getMarketRegistry(client, providerKey)
  }

  /**
   * Auth-token resolver for gated channels: the explicit `resolveAuthToken`
   * override if supplied, else the co-registered Lighter plugin's
   * `resolveAuthToken`. `undefined` when neither is available.
   */
  private authTokenResolver(): LighterAuthTokenResolver | undefined {
    if (this.resolveAuthTokenOverride !== undefined) {
      return this.resolveAuthTokenOverride
    }
    const provider = this.client?.getProvider(this.providerKey)
    if (provider !== undefined && hasAuthTokenResolver(provider)) {
      return (address) => provider.resolveAuthToken(address)
    }
    return undefined
  }

  /**
   * Subscribe to a live quote stream resolved through the registered Lighter
   * market registry. Returns an unsubscribe function; quote subscription
   * requires the provider to be constructed through `lighterWsProvider` with a
   * bound {@link PerpsSDKClient}.
   */
  async subscribeQuote(
    params: ProviderGetQuoteParams,
    onQuote: QuoteListener
  ): Promise<() => void> {
    const client = this.client
    if (client === undefined) {
      throw new Error(
        'LighterWsProvider: PerpsSDKClient not provided; cannot stream quotes. ' +
          'Construct via `lighterWsProvider({...})` and register with PerpsWsClient.'
      )
    }
    return resolveSubscribeQuote(
      client,
      this.providerKey,
      this,
      params,
      LIGHTER_BASE_FEE_TIER,
      onQuote
    )
  }

  protected async openChannel(sub: Subscription): Promise<() => void> {
    // `marketsContext` resolves to two fixed `/all` channels and `orderbook` is
    // keyed purely by `String(market_id)`, so neither needs the registry;
    // gating them on the sync would let a failed `/markets` fetch kill live
    // price ticks.
    if (channelNeedsMarkets(sub.channel)) {
      await this.registry?.sync()
    }

    const wireChannels: SubState[] = (await this.resolveChannel(sub)).map(
      (state) => ({ ...state, key: this.toKey(sub) })
    )
    const summaryInputs = {}

    // Acquired before the wire subs register, so a rejected spot-mark open
    // leaves no `user_stats`/`account_all` entry behind for the next replay.
    const releaseSpotMarks =
      sub.channel === 'accountSummary'
        ? await this.subscribeSpotMarks(sub)
        : undefined
    if (sub.channel === 'accountSummary') {
      this.accountSummaryInputs.set(sub.address.toLowerCase(), summaryInputs)
    }

    try {
      // Registry keyed by the wire channel (unique per sub), so replay-failure
      // logs name the channel the venue knows. A logical sub may fan out to
      // several wire channels (e.g. `marketsContext`), each registered independently.
      for (const state of wireChannels) {
        await this.registerSub(state.channel, state)
        if (state.failure !== undefined) {
          throw state.failure
        }
      }
      await this.rws.ready()
      const failure = wireChannels.find((state) => state.failure)?.failure
      if (failure !== undefined) {
        throw failure
      }
    } catch (error) {
      releaseSpotMarks?.()
      for (const state of wireChannels) {
        if (this.wireSubs.get(state.channel) === state) {
          this.unregisterSub(state.channel)
        }
      }
      if (
        sub.channel === 'accountSummary' &&
        this.accountSummaryInputs.get(sub.address.toLowerCase()) ===
          summaryInputs
      ) {
        this.accountSummaryInputs.delete(sub.address.toLowerCase())
      }
      throw error
    }

    return () => {
      releaseSpotMarks?.()
      for (const state of wireChannels) {
        if (this.wireSubs.get(state.channel) === state) {
          this.unregisterSub(state.channel)
          this.rws.send(
            JSON.stringify({
              type: 'unsubscribe',
              channel: state.channel,
            })
          )
        }
      }
      if (sub.channel === 'orderbook') {
        const id = Number(sub.marketId)
        if (Number.isFinite(id)) {
          this.orderbooks.delete(id)
        }
      }
      if (sub.channel === 'positions') {
        this.positionsByAddress.delete(sub.address.toLowerCase())
      }
      if (
        sub.channel === 'accountSummary' &&
        this.accountSummaryInputs.get(sub.address.toLowerCase()) ===
          summaryInputs
      ) {
        this.accountSummaryInputs.delete(sub.address.toLowerCase())
      }
    }
  }

  /**
   * Hold a `marketsContext` subscription for the spot marks that price the
   * account's spot balances. The ref-counted base shares the wire channels
   * with any consumer `marketsContext` subscription.
   */
  private subscribeSpotMarks(
    sub: Extract<Subscription, { channel: 'accountSummary' }>
  ): Promise<() => void> {
    const address = sub.address.toLowerCase()
    return this.subscribe({ channel: 'marketsContext', dex: sub.dex }, () =>
      this.emitAccountSummary(address, true)
    )
  }

  protected override onClose(): void {
    this.orderbooks.clear()
    this.marketsContext = {}
    this.positionsByAddress.clear()
    this.accountSummaryInputs.clear()
  }

  protected override resolveChannelKeys(
    _key: string,
    state: SubState
  ): string[] {
    return state.key === undefined ? [] : [state.key]
  }

  protected async sendSubscribe(state: SubState): Promise<void> {
    const { channel, needsAuth, address } = state
    const payload: { type: 'subscribe'; channel: string; auth?: string } = {
      type: 'subscribe',
      channel,
    }
    if (needsAuth) {
      payload.auth = await this.requireAuthToken(channel, address)
      if (this.wireSubs.get(channel) !== state) {
        return
      }
      state.token = payload.auth
    }
    this.rws.send(JSON.stringify(payload))
  }

  /**
   * The auth token a gated channel's subscribe frame carries, or a throw when
   * no resolver is wired or the resolver yields none. Shared by the
   * subscribe-time guard and the per-send resolve so both report one message.
   * Throws {@link PerpsError}: `SetupRequired` when the resolver yields no
   * token, the code the REST reads throw for the same missing credential, and
   * `SDKError` when no resolver is wired, which no account setup can fix.
   */
  private async requireAuthToken(
    channel: string,
    address: Address | undefined
  ): Promise<string> {
    const resolve = this.authTokenResolver()
    if (!resolve || !address) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Lighter WS channel '${channel}' requires authentication but no auth-token resolver was available. ` +
          'Register `lighterProvider()` on the same client, or pass `resolveAuthToken` to `lighterWsProvider`.'
      )
    }
    const token = await resolve(address)
    if (!token) {
      throw new PerpsError(
        PerpsErrorCode.SetupRequired,
        `Lighter WS channel '${channel}' requires authentication but no token was available for ${address}.`
      )
    }
    if (this.rejectedTokens.get(address.toLowerCase())?.has(token)) {
      throw new PerpsError(
        PerpsErrorCode.Unauthorized,
        'Lighter rejected the read credential. Authenticate again before subscribing.'
      )
    }
    return token
  }

  /** Whether a token resolves for the address; a resolver that throws counts as no token. */
  private async canResolveAuthToken(address: Address): Promise<boolean> {
    const resolve = this.authTokenResolver()
    if (!resolve) {
      return false
    }
    try {
      return Boolean(await resolve(address))
    } catch {
      return false
    }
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
        return `orderUpdates:${sub.address.toLowerCase()}`
      case 'fills':
        return `fills:${sub.address.toLowerCase()}`
      case 'positions':
        return `positions:${sub.address.toLowerCase()}`
      case 'accountSummary':
        return `accountSummary:${sub.address.toLowerCase()}`
      case 'candle':
        return `candle:${sub.marketId}:${sub.interval}`
      case 'spotBalances':
      case 'availableToTrade':
        throw new Error(`Lighter WS does not support channel: ${sub.channel}.`)
    }
  }

  private async resolveChannel(sub: Subscription): Promise<
    Array<{
      channel: string
      needsAuth: boolean
      address?: Address
    }>
  > {
    if (sub.channel === 'marketsContext') {
      // Lighter splits stats across two wire channels: perp markets on
      // `market_stats/all`, spot markets on `spot_market_stats/all`. Both feed
      // the single aggregated `marketsContext` emit.
      return [
        { channel: 'market_stats/all', needsAuth: false },
        { channel: 'spot_market_stats/all', needsAuth: false },
      ]
    }
    if (sub.channel === 'marketContext') {
      // Lighter market ids carry no type information, so the wire channel comes
      // from the registry row's category, not from the numeric id.
      if (this.registry === undefined) {
        throw new PerpsError(
          PerpsErrorCode.MarketNotFound,
          `Lighter WS: no market registry for marketId '${sub.marketId}'. ` +
            'Construct via `lighterWsProvider({...})` and register with PerpsWsClient.'
        )
      }
      const market = this.registry.require(sub.marketId)
      const prefix = isSpotCategory(market.categoryId)
        ? 'spot_market_stats'
        : 'market_stats'
      return [{ channel: `${prefix}/${market.id}`, needsAuth: false }]
    }
    if (sub.channel === 'orderbook') {
      const id = numericMarketId(sub.marketId)
      return [{ channel: `order_book/${id}`, needsAuth: false }]
    }
    if (sub.channel === 'trades') {
      const id = numericMarketId(sub.marketId)
      return [{ channel: `trade/${id}`, needsAuth: false }]
    }
    if (sub.channel === 'candle') {
      const id = numericMarketId(sub.marketId)
      const resolution = mapInterval(sub.interval)
      return [{ channel: `candle/${id}/${resolution}`, needsAuth: false }]
    }
    if (sub.channel === 'accountSummary') {
      // Rejects the subscribe for a provider key with no settlement asset,
      // instead of every later frame.
      this.settlementAssetIndex()
      const accountIndex = await this.resolveAccountIndex(sub.address)
      // `account_all_assets` requires auth; `account_all` is publicly readable.
      const hasToken = await this.canResolveAuthToken(sub.address)
      const assetsChannel = hasToken ? 'account_all_assets' : 'account_all'
      return [
        {
          channel: `user_stats/${accountIndex}`,
          needsAuth: false,
          address: sub.address,
        },
        {
          channel: `${assetsChannel}/${accountIndex}`,
          needsAuth: hasToken,
          address: sub.address,
        },
      ]
    }
    if (
      sub.channel === 'orderUpdates' ||
      sub.channel === 'fills' ||
      sub.channel === 'positions'
    ) {
      const lighterChannel = LIGHTER_ACCOUNT_CHANNEL[sub.channel]
      // Lighter serves `account_all_trades` and `account_all_positions` without
      // a token; of these three, only `account_all_orders` needs a valid token.
      const needsAuth = sub.channel === 'orderUpdates'
      // Before the account lookup and before registration: a registered sub
      // with no token would fail on every reopen without the caller seeing it.
      if (needsAuth) {
        await this.requireAuthToken(lighterChannel, sub.address)
      }
      const accountIndex = await this.resolveAccountIndex(sub.address)
      return [
        {
          channel: `${lighterChannel}/${accountIndex}`,
          needsAuth,
          address: sub.address,
        },
      ]
    }
    throw new Error(
      `Lighter WS does not support channel: ${(sub as { channel: string }).channel}.`
    )
  }

  private async resolveAccountIndex(address: Address): Promise<number> {
    const addressKey = address.toLowerCase()
    const cached = this.accountIndexCache.get(addressKey)
    if (cached !== undefined) {
      return cached
    }
    const idx = await cachePromise(
      () => this.accountIndexPromises.get(addressKey),
      (p) => {
        if (p === undefined) {
          this.accountIndexPromises.delete(addressKey)
        } else {
          this.accountIndexPromises.set(addressKey, p)
        }
      },
      () => this.fetchAccountIndex(address)
    )
    this.accountIndexCache.set(addressKey, idx)
    return idx
  }

  private async fetchAccountIndex(address: Address): Promise<number> {
    const provider = this.client?.getProvider(this.providerKey)
    if (provider !== undefined && hasAccountIndexReader(provider)) {
      return provider.getAccountIndex(address)
    }
    const account = await fetchDetailedAccount(this.api, address)
    return account.index
  }

  protected handleMessage(raw: string): void {
    let msg: unknown
    try {
      msg = JSON.parse(raw)
    } catch {
      wsLog.parseFailure(this.providerKey, raw)
      return
    }

    if (isObject(msg) && isObject(msg.error)) {
      this.handleSubscriptionError(msg.error)
      return
    }

    if (!isValidLighterFrame(msg)) {
      wsLog.parseFailure(this.providerKey, raw)
      return
    }

    try {
      this.dispatch(msg)
    } catch (error) {
      wsLog.handlerFailure(this.providerKey, error)
    }
  }

  private handleSubscriptionError(error: Record<string, unknown>): void {
    const { code, message } = error
    const target =
      code === LIGHTER_INVALID_AUTH_CODE &&
      typeof message === 'string' &&
      message.startsWith('invalid auth: ')
        ? [...this.wireSubs.values()].find(
            (state) =>
              state.needsAuth &&
              state.token !== undefined &&
              message.endsWith(`: ${state.channel.replaceAll('/', ':')}`)
          )
        : undefined
    if (target?.address === undefined || target.token === undefined) {
      wsLog.serverError(this.providerKey, `Venue error code: ${String(code)}`)
      return
    }
    const address = target.address.toLowerCase()
    let rejected = this.rejectedTokens.get(address)
    if (rejected === undefined) {
      rejected = new Set()
      this.rejectedTokens.set(address, rejected)
    }
    rejected.add(target.token)
    const provider = this.client?.getProvider(this.providerKey)
    if (provider !== undefined && hasAuthTokenResolver(provider)) {
      provider.rejectAuthToken?.(target.address, target.token)
    }
    const failure = new PerpsError(
      PerpsErrorCode.Unauthorized,
      'Lighter rejected the read credential. Authenticate again before subscribing.'
    )
    failure.tool = this.providerKey
    const affected = [...this.wireSubs.values()].filter(
      (state) =>
        state.needsAuth &&
        state.address?.toLowerCase() === address &&
        state.token === target.token
    )
    // Unregister before the channel teardown runs, so a wire the venue never
    // accepted gets no `unsubscribe` frame.
    for (const state of affected) {
      state.failure = failure
      this.unregisterSub(state.channel)
    }
    for (const state of affected) {
      if (state.key !== undefined) {
        this.rejectChannel(state.key, failure)
      }
    }
  }

  private dispatch(msg: LtWsMessage): void {
    if (msg.type === 'ping') {
      this.rws.send(JSON.stringify({ type: 'pong' }))
      return
    }

    if (
      msg.type === 'subscribed/market_stats' ||
      msg.type === 'update/market_stats'
    ) {
      this.handleMarketStats(
        (msg as LtWsMarketStatsAllMessage).market_stats,
        msg.channel,
        'market_stats'
      )
      return
    }

    if (
      msg.type === 'subscribed/spot_market_stats' ||
      msg.type === 'update/spot_market_stats'
    ) {
      this.handleMarketStats(
        (msg as LtWsSpotMarketStatsAllMessage).spot_market_stats,
        msg.channel,
        'spot_market_stats'
      )
      return
    }

    if (
      msg.type === 'subscribed/order_book' ||
      msg.type === 'update/order_book'
    ) {
      this.handleOrderBook(
        msg as LtWsOrderBookMessage,
        msg.type === 'subscribed/order_book'
      )
      return
    }

    if (msg.type === 'subscribed/trade' || msg.type === 'update/trade') {
      this.handleTrades(msg as LtWsTradeMessage)
      return
    }

    if (msg.type === 'subscribed/candle' || msg.type === 'update/candle') {
      this.handleCandles(msg as LtWsCandleMessage)
      return
    }

    if (
      msg.type === 'subscribed/account_all_orders' ||
      msg.type === 'update/account_all_orders'
    ) {
      this.handleAccountOrders(msg as LtWsAccountAllOrdersMessage)
      return
    }

    if (
      msg.type === 'subscribed/account_all_trades' ||
      msg.type === 'update/account_all_trades'
    ) {
      this.handleAccountTrades(msg as LtWsAccountAllTradesMessage)
      return
    }

    if (
      msg.type === 'subscribed/user_stats' ||
      msg.type === 'update/user_stats'
    ) {
      this.handleUserStats(msg as LtWsUserStatsMessage)
      return
    }

    if (
      msg.type === 'subscribed/account_all' ||
      msg.type === 'update/account_all'
    ) {
      this.handleAccountAll(
        msg as LtWsAccountAllMessage,
        'account_all',
        msg.type === 'subscribed/account_all'
      )
      return
    }

    if (
      msg.type === 'subscribed/account_all_assets' ||
      msg.type === 'update/account_all_assets'
    ) {
      this.handleAccountAll(
        msg as LtWsAccountAllMessage,
        'account_all_assets',
        msg.type === 'subscribed/account_all_assets'
      )
      return
    }

    if (
      msg.type === 'subscribed/account_all_positions' ||
      msg.type === 'update/account_all_positions'
    ) {
      this.handleAccountPositions(
        msg as LtWsAccountAllPositionsMessage,
        msg.type === 'subscribed/account_all_positions'
      )
      return
    }
  }

  private handleAccountOrders(msg: LtWsAccountAllOrdersMessage): void {
    const address = this.addressFromChannel(msg.channel, 'account_all_orders')
    if (!address) {
      return
    }
    const raw = collectAuthChannelItems<LtOrder>(msg, 'orders')
    // Unknown market id (absent from the synced snapshot); the order is skipped.
    const data = mapOrderUpdates(raw, (marketIndex) =>
      this.registry?.get(String(marketIndex))
    )
    this.emit(`orderUpdates:${address}`, {
      channel: 'orderUpdates',
      data,
    })
  }

  private handleUserStats(msg: LtWsUserStatsMessage): void {
    const address = this.addressFromChannel(msg.channel, 'user_stats')
    if (!address) {
      return
    }
    const stats = msg.stats
    if (stats === undefined) {
      return
    }

    const read = (value: unknown, field: string): string | undefined =>
      safeUnknownToDecimalString(value, field, this.providerKey)
    const portfolio = read(stats.portfolio_value, 'stats.portfolio_value')
    const collateral = read(stats.collateral, 'stats.collateral')

    let available: string | undefined
    let marginUsed: string | undefined
    if (stats.cross_stats === undefined) {
      // Compatibility with legacy gateways that omitted the entire
      // cross_stats object.
      available = read(stats.available_balance, 'stats.available_balance')
      marginUsed =
        portfolio === undefined || available === undefined
          ? undefined
          : subtractDecimalString(portfolio, available)
    } else {
      const crossCollateral = read(
        stats.cross_stats.collateral,
        'stats.cross_stats.collateral'
      )
      const crossPortfolio = read(
        stats.cross_stats.portfolio_value,
        'stats.cross_stats.portfolio_value'
      )
      available = read(
        stats.cross_stats.available_balance,
        'stats.cross_stats.available_balance'
      )
      marginUsed =
        collateral === undefined ||
        crossCollateral === undefined ||
        crossPortfolio === undefined ||
        available === undefined
          ? undefined
          : addDecimalString(
              subtractDecimalString(collateral, crossCollateral),
              subtractDecimalString(crossPortfolio, available)
            )
    }
    // Every AccountSummary field is required, so the last summary stays.
    if (
      portfolio === undefined ||
      collateral === undefined ||
      available === undefined ||
      marginUsed === undefined
    ) {
      return
    }

    const inputs = this.accountSummaryInputs.get(address)
    if (inputs === undefined) {
      return
    }
    inputs.perps = {
      equity: portfolio,
      availableMargin: available,
      marginUsed,
      unrealizedPnl: subtractDecimalString(portfolio, collateral),
    }
    this.emitAccountSummary(address)
  }

  /** Snapshots replace all route quantities; deltas upsert changed assets. */
  private handleAccountAll(
    msg: LtWsAccountAllMessage,
    prefix: 'account_all' | 'account_all_assets',
    isSnapshot: boolean
  ): void {
    const address = this.addressFromChannel(msg.channel, prefix)
    if (!address) {
      return
    }
    const inputs = this.accountSummaryInputs.get(address)
    if (inputs === undefined || (!isSnapshot && !msg.assets)) {
      return
    }
    const parsed = Object.values(msg.assets ?? {}).map((asset) => ({
      assetId: asset.asset_id,
      spot: unknownToDecimalString(asset.balance, 'balance', this.providerKey),
      margin:
        asset.margin_balance === undefined
          ? undefined
          : unknownToDecimalString(
              asset.margin_balance,
              'margin_balance',
              this.providerKey
            ),
    }))
    const balances = isSnapshot
      ? new Map<number, { spot: string; margin: string }>()
      : inputs.balances
    if (balances === undefined) {
      return
    }
    for (const { assetId, spot, margin } of parsed) {
      balances.set(assetId, {
        spot,
        margin: margin ?? balances.get(assetId)?.margin ?? '0',
      })
    }
    inputs.balances = balances
    this.emitAccountSummary(address)
  }

  /** Unrelated mark ticks do not emit an unchanged portfolio value. */
  private emitAccountSummary(address: string, onlyOnChange = false): void {
    const inputs = this.accountSummaryInputs.get(address)
    if (inputs?.perps === undefined || inputs.balances === undefined) {
      return
    }
    const portfolioValue = safeHeldPortfolioValue(
      inputs.perps.equity,
      inputs.balances,
      this.settlementAssetIndex(),
      this.registry?.markets ?? [],
      Object.values(this.marketsContext)
    )
    if (portfolioValue === undefined) {
      return
    }
    if (onlyOnChange && portfolioValue === inputs.lastPortfolioValue) {
      return
    }
    inputs.lastPortfolioValue = portfolioValue
    const { equity: _equity, ...perps } = inputs.perps
    this.emit(`accountSummary:${address}`, {
      channel: 'accountSummary',
      data: { portfolioValue, ...perps },
    })
  }

  private settlementAssetIndex(): number {
    const key = this.providerKey
    if (key === LIGHTER_PROVIDER_KEY || key === LIGHTER_RH_PROVIDER_KEY) {
      return LIGHTER_COLLATERAL_ASSETS[key].assetIndex
    }
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `Lighter WS: no settlement asset for provider '${key}'.`
    )
  }

  private handleAccountTrades(msg: LtWsAccountAllTradesMessage): void {
    const address = this.addressFromChannel(msg.channel, 'account_all_trades')
    if (!address) {
      return
    }
    const accountIndex = this.accountIndexCache.get(address)
    if (accountIndex === undefined) {
      return
    }
    const raw = collectAuthChannelItems<LtTrade>(msg, 'trades')
    const fills: Fill[] = raw.flatMap((t) => {
      const market = this.registry?.get(String(t.market_id))
      const mapped = market && mapFill(t, accountIndex, market)
      return mapped ? [mapped] : []
    })
    this.emit(`fills:${address}`, { channel: 'fills', data: fills })
  }

  private handleAccountPositions(
    msg: LtWsAccountAllPositionsMessage,
    isSnapshot: boolean
  ): void {
    const address = this.addressFromChannel(
      msg.channel,
      'account_all_positions'
    )
    if (!address) {
      return
    }
    const raw = collectAuthChannelItems<LtAccountPosition>(msg, 'positions')
    let state = this.positionsByAddress.get(address)
    if (!state || isSnapshot) {
      state = new Map()
      this.positionsByAddress.set(address, state)
    }
    for (const p of raw) {
      if (isOpenPosition(p)) {
        const market = this.registry?.get(String(p.market_id))
        const position = market
          ? mapPosition(p, toPerpsMarketDisplay(market))
          : undefined
        if (position) {
          state.set(p.market_id, position)
        } else {
          state.delete(p.market_id)
        }
      } else {
        state.delete(p.market_id)
      }
    }
    this.emit(`positions:${address}`, {
      channel: 'positions',
      data: [...state.values()],
    })
  }

  /**
   * Reverse-lookup the L1 address from an auth-channel message. The subscribe
   * payload uses `/` (e.g. `account_all_orders/42`) but the server sends
   * responses with `:` (e.g. `account_all_orders:42`) — both forms are
   * accepted here so reconnect resubscriptions and live updates both route
   * correctly.
   */
  private addressFromChannel(
    channel: string | undefined,
    prefix: string
  ): string | null {
    if (!channel?.startsWith(prefix)) {
      return null
    }
    const sep = channel[prefix.length]
    if (sep !== '/' && sep !== ':') {
      return null
    }
    const idx = Number(channel.slice(prefix.length + 1))
    if (!Number.isFinite(idx)) {
      return null
    }
    for (const [addr, cachedIdx] of this.accountIndexCache) {
      if (cachedIdx === idx) {
        return addr
      }
    }
    return null
  }

  private handleMarketStats(
    stats:
      | LtWsMarketStats
      | LtWsSpotMarketStats
      | Record<string, LtWsMarketStats | LtWsSpotMarketStats>
      | undefined,
    channel: string | undefined,
    prefix: 'market_stats' | 'spot_market_stats'
  ): void {
    if (!stats) {
      return
    }
    const entries = marketStatsEntries(stats)
    if (entries.length === 0) {
      return
    }
    const channelMarketId = this.marketIdFromChannel(channel, prefix)
    if (channelMarketId !== null) {
      for (const entry of entries) {
        const ctx = mapMarketContext(this.providerKey, entry)
        if (ctx.marketId === String(channelMarketId)) {
          this.emit(`marketContext:${ctx.marketId}`, {
            channel: 'marketContext',
            data: ctx,
          })
        }
      }
      return
    }
    for (const entry of entries) {
      const ctx = mapMarketContext(this.providerKey, entry)
      this.marketsContext[ctx.marketId] = ctx
    }
    this.emitMarketsContext(() => this.marketsContext)
  }

  private handleOrderBook(
    msg: LtWsOrderBookMessage,
    isSnapshot: boolean
  ): void {
    const marketId = this.marketIdFromChannel(msg.channel)
    if (marketId === null) {
      return
    }
    const assetId = String(marketId)

    let state = this.orderbooks.get(marketId)
    if (!state || isSnapshot) {
      state = {
        bids: new OrderBookSide(bidOrder, this.providerKey, assetId),
        asks: new OrderBookSide(askOrder, this.providerKey, assetId),
        assetId,
      }
      this.orderbooks.set(marketId, state)
    }

    state.bids.apply(msg.order_book.bids)
    state.asks.apply(msg.order_book.asks)

    this.emit(`orderbook:${assetId}`, {
      channel: 'orderbook',
      data: {
        provider: this.providerKey,
        marketId: assetId,
        bids: state.bids.toLevels(),
        asks: state.asks.toLevels(),
        timestamp: Date.now(),
      },
    })
  }

  private handleTrades(msg: LtWsTradeMessage): void {
    const marketId = this.marketIdFromChannel(msg.channel, 'trade')
    if (marketId === null) {
      return
    }
    const trades = msg.trades ?? []
    if (trades.length === 0) {
      return
    }
    const assetId = String(marketId)
    this.emit(`trades:${assetId}`, {
      channel: 'trades',
      data: trades.map((t) => ({
        provider: this.providerKey,
        marketId: assetId,
        price: resolveTradePrice(t),
        size: t.size,
        timestamp: t.timestamp,
        side: t.is_maker_ask ? 'buy' : 'sell',
        id: t.trade_id_str ?? String(t.trade_id),
      })),
    })
  }

  /**
   * One emit per bar. The reply channel (`candle:1:1m`) names the interval,
   * because Lighter resolution strings equal the `OhlcvInterval` values.
   */
  private handleCandles(msg: LtWsCandleMessage): void {
    const [prefix, rawMarketId, interval] = msg.channel?.split(/[:/]/) ?? []
    const marketId = Number(rawMarketId)
    if (
      prefix !== 'candle' ||
      !rawMarketId ||
      !Number.isFinite(marketId) ||
      !interval
    ) {
      return
    }
    const key = `candle:${marketId}:${interval}`
    for (const bar of msg.candles ?? []) {
      this.emit(key, {
        channel: 'candle',
        data: {
          t: bar.t,
          o: numberToDecimalString(bar.o),
          h: numberToDecimalString(bar.h),
          l: numberToDecimalString(bar.l),
          c: numberToDecimalString(bar.c),
          v: numberToDecimalString(bar.v),
        },
      })
    }
  }

  private marketIdFromChannel(
    channel: string | undefined,
    prefix = 'order_book'
  ): number | null {
    if (!channel?.startsWith(prefix)) {
      return null
    }
    const tail = channel.slice(prefix.length)
    if (tail.length < 2 || (tail[0] !== '/' && tail[0] !== ':')) {
      return null
    }
    const n = Number(tail.slice(1))
    return Number.isFinite(n) ? n : null
  }
}

/**
 * Narrow a co-registered {@link PerpsProvider} to the Lighter plugin that
 * exposes `resolveAuthToken`. The base plugin contract is provider-agnostic,
 * so the WS layer must feature-detect rather than assume the capability.
 */
function hasAuthTokenResolver(
  provider: PerpsProvider
): provider is LighterPerpsProvider {
  return (
    'resolveAuthToken' in provider &&
    typeof (provider as LighterPerpsProvider).resolveAuthToken === 'function'
  )
}

function hasAccountIndexReader(
  provider: PerpsProvider
): provider is PerpsProvider &
  Required<Pick<LighterPerpsProvider, 'getAccountIndex'>> {
  return (
    'getAccountIndex' in provider &&
    typeof provider.getAccountIndex === 'function'
  )
}

/** The numeric Lighter `market_id` of a public-channel subscription. */
function numericMarketId(marketId: string): number {
  const id = Number(marketId)
  if (!Number.isFinite(id)) {
    throw new Error(
      `Lighter WS: unknown market for marketId '${marketId}'. ` +
        'MarketId must be a numeric market_id string.'
    )
  }
  return id
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null

/**
 * Minimal presence/type check of the discriminating `type` and the required
 * fields the matching handler dereferences without its own guard (currently
 * only `order_book`, whose handler reads `order_book.bids`/`.asks`). A frame
 * that parses but fails this is a bad frame (log + skip), distinct from a
 * handler that throws on otherwise-shaped data. Frames for other types pass
 * through to `dispatch`, which ignores types it does not recognise.
 */
function isValidLighterFrame(msg: unknown): msg is LtWsMessage {
  if (!isObject(msg) || typeof msg.type !== 'string') {
    return false
  }
  if (
    msg.type === 'subscribed/order_book' ||
    msg.type === 'update/order_book'
  ) {
    const book = msg.order_book
    return (
      isObject(book) && Array.isArray(book.bids) && Array.isArray(book.asks)
    )
  }
  return true
}

function marketStatsEntries(
  stats:
    | LtWsMarketStats
    | LtWsSpotMarketStats
    | Record<string, LtWsMarketStats | LtWsSpotMarketStats>
): Array<LtWsMarketStats | LtWsSpotMarketStats> {
  return isMarketStatsEntry(stats) ? [stats] : Object.values(stats)
}

function isMarketStatsEntry(
  value: unknown
): value is LtWsMarketStats | LtWsSpotMarketStats {
  return isObject(value) && typeof value.market_id === 'number'
}

/**
 * Extract items from an auth-channel payload field. The field may be:
 *   - a flat array (e.g. `trades: []` on the initial subscribed snapshot)
 *   - an object indexed by market index with array values
 *     (e.g. `orders: { "0": [Order] }` on update messages)
 *   - an object indexed by market index with single-object values
 *     (e.g. `positions: { "0": Position }` — one position per market)
 *
 * All three shapes are flattened to a single T[] for uniform downstream
 * handling. Returns undefined when the field is absent, so the caller can
 * fall back to a nested `data` wrapper (kept for compatibility with older
 * Lighter WS versions).
 */
function extractItems<T>(value: unknown): T[] | undefined {
  if (value === undefined || value === null) {
    return undefined
  }
  if (Array.isArray(value)) {
    return value as T[]
  }
  if (typeof value === 'object') {
    return Object.values(value as Record<string, unknown>).flatMap((v) =>
      Array.isArray(v) ? (v as T[]) : [v as T]
    )
  }
  return undefined
}

function collectAuthChannelItems<T>(
  msg: { [k: string]: unknown },
  field: string
): T[] {
  return (
    extractItems<T>(msg[field]) ??
    extractItems<T>(
      (msg.data as Record<string, unknown> | undefined)?.[field]
    ) ??
    []
  )
}

/**
 * `WsProviderFactory` constructor for Lighter — register with
 * `new PerpsWsClient(client, { wsProviders: { lighter: lighterWsProvider() } })`.
 *
 * Bare construction is the default path: authenticated channels resolve their
 * auth token through the `lighterProvider()` plugin co-registered on the same
 * {@link PerpsSDKClient}, so no wiring is needed. Pass `resolveAuthToken` only
 * as the exception — a standalone WS client with no Lighter REST plugin on
 * that client.
 *
 * Closes over the per-instance options (`resolveAuthToken` override, `restUrl`)
 * so `PerpsWsClient` can call the returned factory with just
 * `({ provider, wsUrl, client })` at subscribe time.
 *
 * @public
 */
export const lighterWsProvider = (
  options?: LighterWsProviderOptions
): WsProviderFactory =>
  Object.assign(
    ({ provider, wsUrl, client }: WsProviderFactoryParams) =>
      new LighterWsProvider(wsUrl, provider, options, client),
    { streamsCandles: true, streamsAvailableToTrade: false }
  )
