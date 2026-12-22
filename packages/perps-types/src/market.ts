import type { Asset } from './asset.js'
import type { DecimalString } from './decimal.js'
import type { PositionMarginAdjustment } from './enums.js'
import type { ProviderId } from './primitives.js'

/**
 * Current funding rate and next funding timestamp for a perpetual market.
 * `rate` is a decimal fraction; `nextFundingTime` is Unix milliseconds.
 *
 * @public
 */
export interface FundingInfo {
  /** Funding rate as a decimal fraction. */
  rate: DecimalString
  /** Next funding timestamp in Unix milliseconds. */
  nextFundingTime: number
}

/**
 * Provider-qualified reference to one market listing. `marketId` is the
 * opaque {@link BaseMarket.id}, unique only within `providerId`.
 *
 * @public
 */
export interface ProviderMarketRef {
  providerId: ProviderId
  marketId: string
}

/**
 * Limits of a limit price around the reference price, as plain decimal ratios
 * of it (e.g. `'0.15'` for 15%). See {@link BaseMarket.limitPriceBand}.
 *
 * @public
 */
export interface LimitPriceBand {
  /** A limit buy may sit at most this ratio above the reference price. */
  buyMaxAbove: DecimalString
  /** A limit sell may sit at most this ratio below the reference price. */
  sellMaxBelow: DecimalString
}

/**
 * Shared market metadata for perpetual and spot instruments.
 *
 * @public
 */
export interface BaseMarket {
  providerId: string
  /** Opaque provider market id; referenced elsewhere as `marketId`. */
  id: string
  isDelisted?: boolean
  /**
   * The venue fills orders on this market through RFQ: market makers quote
   * each order, and the order book does not set the fill price. Absent means
   * order-book execution.
   */
  isRfq?: boolean
  /** References a {@link ProviderCategory} by id. */
  categoryId: string
  baseAsset: Asset
  quoteAsset: Asset
  /** Maximum fractional precision accepted for order sizes. */
  szDecimals: number
  /**
   * Maximum decimal places the venue accepts for order prices on this market.
   * Some venues impose further constraints on top of this budget (e.g. a
   * significant-figure cap), so always snap prices through the provider's
   * `snapOrderPrice` rather than applying this field directly.
   */
  priceDecimals?: number
  /**
   * Exact price tick as a plain decimal string (e.g. `'0.25'`). Present when
   * the venue's grid is not a power of ten, where `priceDecimals` alone cannot
   * describe the tick. Snap prices through the provider's `snapOrderPrice`
   * rather than applying this field directly.
   */
  priceIncrement?: DecimalString
  /**
   * Exact size lot as a plain decimal string (e.g. `'0.05'`). Present when the
   * venue's grid is not a power of ten, where `szDecimals` alone cannot
   * describe the lot. Snap sizes through the provider's `snapOrderSize`
   * rather than applying this field directly.
   */
  sizeIncrement?: DecimalString
  /**
   * Minimum order size in base units, as a plain decimal string (e.g.
   * `'0.0001'`). Present when the venue refuses an order below a size that is
   * larger than one lot, for every order type. Absent means the minimum size
   * is one lot.
   */
  minOrderSize?: DecimalString
  /**
   * Minimum order notional in USD, as a plain decimal string. Absent means no
   * minimum. `Provider.rules.orders.minOrderValueScope` names the orders that
   * it applies to.
   */
  minOrderValueUsd?: DecimalString
  /**
   * Minimum notional in USD of a reduce-only order, as a plain decimal
   * string. Absent means that a reduce-only order uses `minOrderValueUsd`.
   */
  minReduceOrderValueUsd?: DecimalString
  /**
   * How far a limit price may sit from the reference price (the mark price on
   * a perpetual market), as ratios of it. A limit buy must be at most
   * `reference × (1 + buyMaxAbove)` and a limit sell at least
   * `reference × (1 − sellMaxBelow)`. The venue may accept a small tolerance
   * beyond it. Absent means the venue sets no band.
   */
  limitPriceBand?: LimitPriceBand
  /**
   * Listings that must never share a group with this market. One declaration
   * excludes the pair in both directions. The pair never shares a group, even
   * through an intermediate listing. An absent list adds no exclusions.
   */
  neverAliases?: ProviderMarketRef[]
}

/**
 * Category id of spot markets and spot balances on every provider.
 *
 * @public
 */
export const SPOT_CATEGORY_ID = 'spot'

/**
 * Perpetual market metadata, including leverage and margin constraints.
 *
 * @public
 */
export interface PerpsMarket extends BaseMarket {
  maxLeverage: number
  /**
   * The display leverage the venue applies to a market with no stored user
   * setting. Absent when the venue publishes no default.
   */
  defaultLeverage?: number
  /** Maximum market-order notional in USD, as a plain decimal string. */
  maxMarketOrderUsd?: DecimalString
  /** Maximum limit-order notional in USD, as a plain decimal string. */
  maxLimitOrderUsd?: DecimalString
  onlyIsolated: boolean
  /** Whether individual position margin can be added and/or removed. */
  positionMarginAdjustment: PositionMarginAdjustment
  /**
   * Venue maintenance margin rate for this market as a fraction (`'0.012'`
   * = 1.2%). Feeds client-side liquidation-price estimates via the `estimateLiquidationPriceAtMarketRate`
   * in `@lifi/perps-sdk`.
   */
  maintenanceMarginRate?: DecimalString
}

/**
 * Spot markets cannot expose perpetual-position margin capabilities.
 * @public
 */
export interface SpotMarket extends BaseMarket {
  positionMarginAdjustment?: never
}

/** Union of perpetual and spot market representations. @public */
export type Market = PerpsMarket | SpotMarket

/**
 * UI-safe market projection containing identity, category, assets, and
 * delisting state without provider-specific trading constraints.
 *
 * @public
 */
export type MarketDisplay = Pick<
  BaseMarket,
  | 'providerId'
  | 'id'
  | 'categoryId'
  | 'baseAsset'
  | 'quoteAsset'
  | 'isDelisted'
  | 'isRfq'
>

/** Perpetual-market identity embedded on an open {@link Position}. @public */
export type PerpsMarketDisplay = Pick<
  PerpsMarket,
  | 'providerId'
  | 'id'
  | 'categoryId'
  | 'baseAsset'
  | 'quoteAsset'
  | 'isDelisted'
  | 'isRfq'
  | 'positionMarginAdjustment'
>

/**
 * Minimal market reference for write-action params: identifies a market by
 * its opaque `marketId` within a `categoryId`. Embeds no Assets — write
 * params reference by id, not value.
 * @public
 */
export interface MarketRef {
  marketId: string
  categoryId: string
}

/** Response containing all markets returned for a provider. @public */
export interface MarketsResponse {
  markets: Market[]
}

/**
 * Live per-market context: `midPrice` is the order-book mid and is absent
 * when the source gives no order-book midpoint, `markPrice` the
 * venue mark, `oraclePrice` the venue oracle/index price where the venue
 * publishes one. `prevDayPrice`, `priceChange24h` and `volume24h` apply to
 * every market type; `marketCap` is present when the venue publishes
 * circulating supply, while `openInterest` and `funding` are perp-only and
 * absent for spot.
 * @public
 */
export interface MarketContext {
  /** Provider key that emitted this context. */
  provider: ProviderId
  /** Opaque provider market identifier, unique only within `provider`. */
  marketId: string
  /**
   * Current order-book midpoint, as a decimal quote string. Absent when the
   * source gives no order-book midpoint in this message.
   */
  midPrice?: DecimalString
  /** Provider mark price, as a decimal quote string. */
  markPrice: DecimalString
  oraclePrice?: DecimalString
  prevDayPrice?: DecimalString
  priceChange24h?: DecimalString
  volume24h?: DecimalString
  marketCap?: DecimalString
  /** Quote-asset open-interest notional as a decimal string. */
  openInterest?: DecimalString
  funding?: FundingInfo
}

/** Response containing live context for requested markets. @public */
export interface PricesResponse {
  prices: MarketContext[]
}

/**
 * OHLCV candle with Unix-millisecond open time and decimal-string OHLCV
 * values. Field names follow the compact provider response shape.
 *
 * @public
 */
export interface Candle {
  t: number
  o: DecimalString
  h: DecimalString
  l: DecimalString
  c: DecimalString
  v: DecimalString
}

/** Response containing candles for one provider market and interval. @public */
export interface OhlcvResponse {
  provider: string
  marketId: string
  interval: OhlcvInterval
  candles: Candle[]
}

/**
 * Supported OHLCV intervals. Values are wire interval strings (`1M` is one
 * month; lowercase `m` values are minutes).
 *
 * @public
 */
export type OhlcvInterval =
  | '1m'
  | '3m'
  | '5m'
  | '15m'
  | '30m'
  | '1h'
  | '2h'
  | '4h'
  | '8h'
  | '12h'
  | '1d'
  | '3d'
  | '1w'
  | '1M'

/** One price/size level in an order book; both values are decimal strings. @public */
export interface OrderbookLevel {
  price: DecimalString
  size: DecimalString
}

/** Snapshot of bids and asks for one market. `timestamp` is Unix milliseconds. @public */
export interface OrderbookResponse {
  provider: string
  marketId: string
  bids: OrderbookLevel[]
  asks: OrderbookLevel[]
  timestamp: number
}

/** Recent trade normalized for a market; `timestamp` is Unix milliseconds. @public */
export interface Trade {
  provider: string
  marketId: string
  price: DecimalString
  size: DecimalString
  timestamp: number
  side: 'buy' | 'sell'
  id?: string
}
