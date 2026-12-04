import type { Asset, AssetDisplay } from './asset.js'
import type { DecimalString } from './decimal.js'
import type {
  ActionType,
  ActivityType,
  DepositStatus,
  FillClassification,
  LiquidationMethod,
  LiquidityRole,
  MarginMode,
  OrderSide,
  OrderStatus,
  OrderType,
  PositionSide,
  TimeInForce,
  TriggerCondition,
} from './enums.js'
import type { MarketDisplay, PerpsMarketDisplay } from './market.js'
import type { Address, ProviderId } from './primitives.js'

/**
 * Maker and taker fee rates for the account's current venue tier.
 * Values are decimal fractions represented as strings (for example, `"0.0002"`).
 *
 * @public
 */
export interface FeeTier {
  /** Decimal fraction charged to maker fills, represented as a string. */
  maker: DecimalString
  /** Decimal fraction charged to taker fills, represented as a string. */
  taker: DecimalString
}

/**
 * Normalized open perpetual position with prices, margin, and PnL expressed as
 * decimal strings to preserve provider precision.
 *
 * @public
 */
export interface Position {
  market: PerpsMarketDisplay
  side: PositionSide
  /** Position quantity in base-asset units. */
  size: DecimalString
  /** Average entry price in quote-asset units. */
  entryPrice: DecimalString
  /** Current provider mark price in quote-asset units. */
  markPrice?: DecimalString
  /**
   * Estimated liquidation price in quote-asset units. Absent when the venue
   * gives no liquidation price, for example a cross position that no price
   * liquidates.
   */
  liquidationPrice?: DecimalString
  /** Unrealized PnL in quote-currency units. */
  unrealizedPnl: DecimalString
  /**
   * Funding this position accrued since it opened, in quote-currency units.
   * Positive means the account received funding and negative means the account
   * paid it, matching {@link FundingActivity} amounts. Every venue resets the
   * value when the position returns to flat.
   */
  accruedFunding?: DecimalString
  /** Display leverage multiple; Lighter rounds half-up to one decimal place. */
  leverage?: DecimalString
  /** Initial margin fraction in basis points as an integer decimal string; '667' means 6.67%. */
  initialMarginFractionBps?: DecimalString
  /**
   * Margin reserved by this position as a decimal string: the venue figure of
   * each provider, unchanged. Its unrealized-PnL treatment differs by venue.
   * Hyperliquid isolated `marginUsed` includes the unrealized PnL of the
   * position; Lighter `allocated_margin` excludes it.
   */
  marginUsed: DecimalString
  /**
   * Exact initial margin the venue currently requires for this position.
   * Unlike `leverage`, this decimal string is safe for risk calculations.
   */
  initialMarginRequirement?: DecimalString
  /**
   * Absolute position value in quote-asset units: `size × markPrice`. The
   * venue figure when the venue sends a decimal one. Absent when the venue
   * sends none and the position has no positive `markPrice`.
   */
  positionValue?: DecimalString
  /** Percent (`'10'` is 10%), without display rounding.
   * Lighter uses entry notional and its native IMF, not display leverage.
   * Hyperliquid and Ondo fractions become percents; provider remarking recalculates.
   * Absent when the provider cannot calculate it from usable inputs.
   */
  returnOnEquity?: DecimalString
  /** Display multiple: `positionValue ÷ marginUsed`, rounded half-up to two decimals.
   * Re-marking retains snapshot margin. Absent without position value or
   * a positive margin.
   */
  effectiveLeverage?: DecimalString
  /** Absolute distance to liquidation as a percent of mark (`'10'` is 10%).
   * Rounded half-up to two decimals for display. Absent without a positive
   * liquidation price or mark price.
   */
  liquidationDistance?: DecimalString
  marginMode: MarginMode
}

/** Shared identity, quantities, and lifecycle of a venue order. */
export interface OrderBase {
  /** Venue-assigned id: Hyperliquid `oid`, Lighter `order_index`, Ondo `orderId`. */
  orderId: string
  /** Client-set id, absent when the placer set none. */
  clientOrderId?: string
  market: MarketDisplay
  side: OrderSide
  status: OrderStatus
  /**
   * Short display text for why a REJECTED or CANCELLED order ended, when the
   * venue gives a reason. Never the raw venue code.
   */
  statusReason?: string
  originalSize: DecimalString
  remainingSize: DecimalString
  /** `null` when the venue order data does not establish the filled size. */
  filledSize: DecimalString | null
  averagePrice?: DecimalString
  reduceOnly: boolean
  /** Parent of a placement TP/SL leg or TWAP child; absent on position-level triggers. */
  parentOrderId?: string
  /** Set only when the venue row carries a transaction hash. */
  explorerLink?: string
  createdAt: string
  updatedAt: string
}

/** Market or limit order with a time-in-force policy. */
export interface RegularOrder extends OrderBase {
  type: OrderType.MARKET | OrderType.LIMIT
  price?: DecimalString
  timeInForce: TimeInForce
  expiresAt?: string
  /**
   * Set when the venue placed the order to liquidate the account. Absent on
   * an ordinary order. `price` stays the order limit; the fills carry the
   * execution prices.
   */
  isLiquidation?: true
}

/** Price-activated take-profit or stop-loss order. */
export interface TriggerOrder extends OrderBase {
  type:
    | OrderType.STOP_MARKET
    | OrderType.STOP_LIMIT
    | OrderType.TAKE_PROFIT_MARKET
    | OrderType.TAKE_PROFIT_LIMIT
  triggerPrice?: DecimalString
  triggerCondition: TriggerCondition
  /**
   * For a `*_LIMIT` type, the limit price. For a `*_MARKET` type, the
   * slippage-adjusted limit price that the venue holds, when the venue holds
   * one.
   */
  limitPrice?: DecimalString
}

/** Time-weighted execution parent. */
export interface TwapOrder extends OrderBase {
  type: OrderType.TWAP
  filledSize: DecimalString
  durationSeconds: number
  startedAt: string
}

/** Venue order discriminated only by its execution type. */
export type Order = RegularOrder | TriggerOrder | TwapOrder

/**
 * Asset balance normalized across providers. `units`, `price` and `valueUsd`
 * are decimal strings; `valueUsd` is the balance's USD valuation.
 *
 * @public
 */
export interface Balance {
  /** Which category/venue this balance sits in — references a {@link ProviderCategory}. */
  categoryId: string
  asset: Asset
  units: DecimalString
  /** USD value the SDK fills from the prices map; consumers render with zero math. */
  valueUsd: DecimalString
  /** USD price of one unit. Absent when the provider holds no price for the asset. */
  price?: DecimalString
  /**
   * Part of `units` the venue releases from this category, as a decimal
   * string clamped to `[0, units]`. Every collateral row and every spot row
   * carries it. It is not the withdrawal ceiling: read
   * `PerpsClient.getWithdrawableBalances` for that.
   */
  transferable?: DecimalString
}

/**
 * Account snapshot returned by a provider, including balances, positions,
 * aggregate margin/PnL, and provider-specific configuration.
 *
 * @public
 */
export interface AccountResponse {
  provider: string
  address: Address
  /** Flat, NON-collateral entries; non-zero `units` only. */
  balances: Balance[]
  /**
   * SDK-determined collateral subset; non-zero `units` only. An entry is a
   * held collateral balance: it can be a non-quote asset and can be unpriced
   * (`price` absent, `valueUsd` `'0'`). It is not buying power; read
   * {@link AccountSummary.availableMargin} for that.
   */
  collateralBalances: Balance[]
  /** Open positions the snapshot already computed; equals the unfiltered `getPositions` output. */
  positions: Position[]
  /** Margin reserved across the account, represented as a decimal string. */
  marginUsed?: DecimalString
  /** Unrealized account PnL, represented as a decimal string. */
  unrealizedPnl?: DecimalString
  feeTier: FeeTier
  config: AccountConfig
}

/**
 * Aggregate account values for a provider stream or response. Monetary values
 * are decimal strings in USD.
 *
 * @public
 */
export interface AccountSummary {
  /** Total account portfolio value in USD. */
  portfolioValue: DecimalString
  /** Margin currently available for new orders in USD. */
  availableMargin: DecimalString
  /** Margin currently reserved by open positions/orders in USD. */
  marginUsed: DecimalString
  /** Aggregate unrealized PnL in USD. */
  unrealizedPnl: DecimalString
}

/**
 * The amount an account can still buy or sell on one market, in that market's
 * margin asset. The order panel reads this per-market figure. It differs from
 * {@link AccountSummary.availableMargin}, which stays account-scoped.
 *
 * @public
 */
export interface AvailableToTrade {
  providerId: string
  /** The market this figure applies to, equal to `Market.id`. */
  marketId: string
  /** The market's margin asset, which both amounts are denominated in. */
  asset: AssetDisplay
  /** Amount the account can still buy, represented as a decimal string. */
  buy: DecimalString
  /** Amount the account can still sell, represented as a decimal string. */
  sell: DecimalString
}

/**
 * Cross-margin health of one collateral pool. `ratio` is maintenance margin
 * divided by equity, as a fraction: a higher ratio means a greater liquidation
 * risk, and the venue liquidates when `ratio` exceeds `liquidationThreshold`.
 *
 * @public
 */
export interface MarginHealth {
  ratio: DecimalString
  liquidationThreshold: DecimalString
}

/**
 * The user's complete venue-side settings for one perps market: the margin
 * mode and request-compatible leverage the next order on it will use.
 * @public
 */
export interface MarketSettings {
  marginMode: MarginMode
  leverage: DecimalString
  /** Provider-calculated display multiple when presentation precision differs from the order value. */
  displayLeverage?: DecimalString
  /** Initial margin fraction in basis points as an integer decimal string. Lighter supplies it; other providers omit it. */
  initialMarginFractionBps?: DecimalString
}

/**
 * Paginated open-position response for one provider and account.
 *
 * @public
 */
export interface PositionsResponse {
  provider: string
  positions: Position[]
  pagination: Pagination
}

/** Paginated order response for the requested lifecycle statuses. */
export interface OrdersResponse {
  provider: ProviderId
  orders: Order[]
  pagination: Pagination
}

/**
 * Fee a venue charged, in the asset the venue charged it in. A venue does not
 * always charge a fee in the asset the record is otherwise denominated in, so
 * a consumer must format the amount against `asset` and never against the
 * fill's quote asset or the activity's own `asset`.
 *
 * @public
 */
export interface Fee {
  /**
   * Net amount charged, after rebates, in `asset`'s units. Negative when the
   * rebate exceeds the fee.
   */
  amount: DecimalString
  /**
   * Part the venue gave back, in the same asset. Never negative. Absent when
   * not reported.
   */
  rebate?: DecimalString
  /**
   * Display symbol the fee is denominated in, resolved by the provider
   * adapter. Falls back to the venue's own asset id when the registry knows no
   * symbol.
   */
  asset: string
}

/**
 * Liquidation detail of a fill that closed the account's own position in a
 * venue liquidation.
 *
 * @public
 */
export interface FillLiquidation {
  /** Absent when the venue reports no method, or one that the SDK does not know. */
  method?: LiquidationMethod
  /**
   * Mark price of the liquidation. Absent when the venue reports none.
   * `Fill.price` stays the execution price.
   */
  markPrice?: DecimalString
}

/**
 * Normalized execution/fill record for an order.
 *
 * @public
 */
export interface Fill {
  id: string
  orderId: string
  market: MarketDisplay
  side: OrderSide
  /**
   * The originating order type, when derivable from the fill. Absent when a
   * provider's fill payload doesn't carry it and it can't be inferred (e.g. a
   * Hyperliquid fill: a maker fill may come from a limit or a triggered limit
   * order, and a taker fill from a market or an aggressive limit order).
   */
  type?: OrderType
  size: DecimalString
  price: DecimalString
  liquidity: LiquidityRole
  filledSize?: DecimalString
  /** Absent when the venue reports no fee for the fill. */
  fee?: Fee
  /**
   * Portion of `fee` the venue reports as the builder portion, denominated in
   * its own asset. Absent when the venue reports no builder portion.
   */
  builderFee?: Fee
  /**
   * Client order ID of the order that produced the fill, as the venue echoes
   * it. Absent when the order carried none or the venue omits it.
   */
  clientOrderId?: string
  /**
   * Leverage the account had set on the fill's market at the moment the venue
   * executed the fill, as a decimal string multiple (`'10'` means 10x). Absent when the
   * venue reports no leverage on its fill payload. Unlike `Position.leverage`
   * this field carries no fallback: a provider omits it rather than substitute
   * a sentinel value.
   */
  leverage?: DecimalString
  realizedPnl?: DecimalString | null
  startPosition?: DecimalString
  /**
   * Part of `size` that reduced the position held before the fill, in
   * base-asset units. Absent on a fill that opens or increases a position,
   * and on a flip that carries no `startPosition`.
   */
  closedSize?: DecimalString
  /**
   * Average entry price of the position before the fill, in quote-asset units.
   * Present only with `closedSize`. Lighter sends the entry basis. Without
   * one, as on Hyperliquid and Ondo, the SDK calculates it from `realizedPnl`,
   * `closedSize` and `price`. Absent when no source is usable.
   */
  entryPrice?: DecimalString
  /**
   * Return on equity of the closed part as a percent (`'10'` is 10%):
   * `realizedPnl ÷ (closedSize × entryPrice ÷ leverage) × 100`, with
   * `realizedPnl` as the venue sends it, fees not deducted. A `null`
   * `realizedPnl` counts as zero. The leverage is `Fill.leverage` on Lighter,
   * and the current leverage setting of the market on Hyperliquid and Ondo.
   * Absent without `entryPrice`, or when `realizedPnl` or the leverage is not
   * usable.
   */
  returnOnEquity?: DecimalString
  classification: FillClassification
  createdAt: string
  /** Fully-resolved block-explorer URL for the settling on-chain tx. Absent when
   * the fill has no on-chain settlement tx. */
  explorerLink?: string
  /**
   * Present only on a fill of the liquidated account. The counterparty fill
   * of the same trade never carries it.
   */
  liquidation?: FillLiquidation
}

/**
 * Cursor pagination metadata. `cursor` and `nextUrl` are provider-specific
 * continuation values and are absent when no further page exists.
 *
 * @public
 */
export interface Pagination {
  limit: number
  hasMore: boolean
  cursor?: string
  nextUrl?: string
}

/**
 * Paginated fill response for one provider and account.
 *
 * @public
 */
export interface FillsResponse {
  provider: string
  items: Fill[]
  pagination: Pagination
}

/**
 * Common identity and timestamp fields shared by account activity records.
 * `timestamp` is an ISO-8601 timestamp string.
 *
 * @public
 */
export interface BaseActivity {
  id: string
  provider: string
  timestamp: string
}

/**
 * Account activity representing a deposit. `amount` is a decimal string in
 * `asset`'s units.
 *
 * @public
 */
export interface DepositActivity extends BaseActivity {
  type: ActivityType.DEPOSIT
  asset: Asset
  amount: DecimalString
  /**
   * Address the deposited funds came from, as the venue reports it. Absent
   * when the venue's deposit payload names no source address.
   */
  counterpartyAddress?: string
  /** Fully-resolved block-explorer URL for the on-chain deposit tx. */
  explorerLink?: string
  /**
   * Source-chain transaction that funded the deposit, as the venue reports it.
   * Absent when the venue reports none.
   */
  txHash?: string
  /** Absent when the venue reports no status. */
  status?: DepositStatus
}

/**
 * Account activity representing a completed withdrawal. `amount` is a decimal
 * string in `asset`'s units.
 *
 * @public
 */
export interface WithdrawalActivity extends BaseActivity {
  type: ActivityType.WITHDRAWAL
  asset: Asset
  amount: DecimalString
  /** Absent when the venue reports no fee for the withdrawal. */
  fee?: Fee
  /** Fully-resolved block-explorer URL for the on-chain withdrawal tx. */
  explorerLink?: string
}

/**
 * Position details attached to a liquidation activity.
 *
 * @public
 */
export interface LiquidatedPosition {
  market: MarketDisplay
  /** Absent when the venue reports no liquidated size for the position. */
  size?: DecimalString
}

/**
 * Account activity representing a liquidation event. A venue that liquidates
 * several cross-margin positions in one cascade reports them as one activity
 * with several entries, so consumers must never group activities by
 * timestamp.
 *
 * @public
 */
export interface LiquidationActivity extends BaseActivity {
  type: ActivityType.LIQUIDATION
  /** Absent when the venue reports no liquidated notional. */
  liquidatedNotionalPosition?: DecimalString
  /** Absent when the venue reports no account value at liquidation time. */
  accountValue?: DecimalString
  /**
   * Margin mode the liquidated account ran under, in the venue's own
   * vocabulary — typically `cross` or `isolated`, but the venue may report
   * any string. Absent when the venue reports no margin mode on a
   * liquidation row.
   */
  leverageType?: string
  /**
   * At least one entry is guaranteed — a provider adapter drops any
   * liquidation record whose positions it cannot resolve to a known market.
   */
  liquidatedPositions: [LiquidatedPosition, ...LiquidatedPosition[]]
}

/**
 * Account activity representing a periodic funding payment. Amount and rate
 * retain provider precision as decimal strings.
 *
 * @public
 */
export interface FundingActivity extends BaseActivity {
  type: ActivityType.FUNDING
  market: MarketDisplay
  /**
   * Signed, in quote-currency units. Positive means the account received
   * funding; negative means the account paid it.
   */
  amount: DecimalString
  positionSize: DecimalString
  fundingRate: DecimalString
}

/** A standalone charge in asset units; amount retains the venue's decimal string. @public */
export interface FeeActivity extends BaseActivity {
  type: ActivityType.FEE
  asset: Asset
  amount: DecimalString
  meta?: Record<string, unknown>
  explorerLink?: string
}

/** Reward income in asset units; amount retains the venue's decimal string. @public */
export interface RewardActivity extends BaseActivity {
  type: ActivityType.REWARD
  asset: Asset
  amount: DecimalString
  meta?: Record<string, unknown>
  explorerLink?: string
}

// At least one of `counterpartyAccountIndex` / `counterpartyAddress` is always
// present; both may appear together.
/**
 * Account activity representing an inbound or outbound transfer between two
 * distinct accounts. At least one counterparty identifier is required by the
 * type-level union below. Same-account movements — a venue's own route or
 * margin-location moves — are never reported as transfers.
 *
 * @public
 */
export type TransferActivity = BaseActivity & {
  type: ActivityType.TRANSFER
  direction: 'IN' | 'OUT'
  asset: Asset
  amount: DecimalString
  /**
   * Every fee the venue charged for the transfer, in the order the venue
   * reports them. A venue may charge several fees for one transfer, each in a
   * different asset — a transfer fee plus a separate gas fee in the chain's
   * native token — so this is a list and not a single amount. Absent when the
   * venue reports no fee.
   */
  fees?: Fee[]
  meta?: Record<string, unknown>
  /** Fully-resolved block-explorer URL for the on-chain transfer tx. */
  explorerLink?: string
} & (
    | { counterpartyAccountIndex: number; counterpartyAddress?: string }
    | { counterpartyAccountIndex?: number; counterpartyAddress: string }
  )

/** Balance kinds within one account, not provider trading-category identifiers. */
export type InternalTransferBalance =
  | 'spot'
  | 'perps'
  | 'staking'
  | 'borrowLend'

/**
 * Movement between balances of one account, not income or an external transfer.
 * The venue amount stays unchanged; the balance pair determines direction.
 */
export interface InternalTransferActivity extends BaseActivity {
  type: ActivityType.INTERNAL_TRANSFER
  asset: Asset
  amount: DecimalString
  sourceBalance: InternalTransferBalance
  destinationBalance: InternalTransferBalance
  meta?: Record<string, unknown>
  explorerLink?: string
}

/**
 * Discriminated union of all activity records returned by a provider.
 *
 * @public
 */
export type ActivityItem =
  | DepositActivity
  | WithdrawalActivity
  | LiquidationActivity
  | FundingActivity
  | TransferActivity
  | FeeActivity
  | RewardActivity
  | InternalTransferActivity

/**
 * Paginated account-activity response for one provider and account.
 *
 * @public
 */
export interface ActivitiesResponse {
  provider: string
  items: ActivityItem[]
  pagination: Pagination
}

// Account configuration state — typed `AccountResponse.config`.

/**
 * Provider-specific Hyperliquid agent configuration. The record contents are
 * provider-defined and intentionally left opaque to the shared type package.
 *
 * @public
 */
export type HyperliquidAgent = Record<string, unknown>

/**
 * Hyperliquid builder-fee approval state for an account.
 *
 * @public
 */
export interface HyperliquidBuilderFeeApproval {
  builderAddress: string
  /** Basis points as a string. */
  maxFeeRate: DecimalString
  approved: boolean
}

/**
 * Hyperliquid `marginSummary` block, copied from the venue wire response.
 * Every member is a decimal string in quote-asset units.
 *
 * @public
 */
export interface HyperliquidMarginSummary {
  /** Total equity: locked margin and unrealized PnL included. */
  accountValue: DecimalString
  totalNtlPos: DecimalString
  totalRawUsd: DecimalString
  totalMarginUsed: DecimalString
}

/**
 * Venue account figures for one Hyperliquid perps sub-dex.
 *
 * @public
 */
export interface HyperliquidDexAccountState {
  /** Sub-dex name; the empty string is the main perps dex. */
  dex: string
  /** Whole account, cross and isolated positions together. */
  marginSummary: HyperliquidMarginSummary
  /** Cross-margin subset of {@link HyperliquidDexAccountState.marginSummary}. */
  crossMarginSummary: HyperliquidMarginSummary
  crossMaintenanceMarginUsed: DecimalString
  withdrawable: DecimalString
}

/**
 * Hyperliquid account configuration returned in {@link AccountResponse.config}.
 *
 * @public
 */
export interface HyperliquidAccountConfig {
  provider: 'hyperliquid'
  /** `null` means abstraction has never been set. */
  abstractionMode: string | null
  agents: HyperliquidAgent[]
  builderFeeApproval?: HyperliquidBuilderFeeApproval
  /** One entry per perps sub-dex that still has a live market. */
  dexStates: HyperliquidDexAccountState[]
  /**
   * Venue buying power: the quote-asset entry of the spot
   * `tokenToAvailableAfterMaintenance` list. Unified and portfolio-margin
   * accounts only; other modes derive buying power from `marginSummary`.
   */
  availableAfterMaintenance?: DecimalString
  /** `true` when the account holds spot and perps collateral in one balance. */
  pooledCollateral: boolean
}

/**
 * Lighter spot-asset collateral setting for a single asset.
 *
 * @public
 */
export interface LighterAssetCollateral {
  /** Provider-native spot asset id (matches `Asset.id`). */
  assetId: string
  /** Whether this asset's balance counts toward the cross-margin collateral pool. */
  enabled: boolean
}

/**
 * Provider keys for the Lighter instances the SDK supports: mainnet
 * (`'lighter'`) and the Robinhood-chain deployment (`'lighter-rh'`). Both are
 * served by the same provider implementation and carry the same account-config
 * shape, so they discriminate the Lighter arm of {@link AccountConfig} jointly.
 *
 * @public
 */
export type LighterProviderKey = 'lighter' | 'lighter-rh'

/**
 * Lighter account configuration returned in {@link AccountResponse.config}.
 * Numeric identifiers and account modes use the provider's wire values.
 *
 * @public
 */
export interface LighterAccountConfig {
  provider: LighterProviderKey
  accountIndex: number
  /**
   * Slot of the API key the SDK holds for this address, as named by the
   * backend when it registered the key. Absent while the SDK holds no key.
   */
  apiKeyIndex?: number
  apiKeyRegistered: boolean
  /**
   * Lighter `account_type`: the `SubAccountType` of this account
   * (`Main` = 0, `Sub` = 1, `Public` = 2, `LighterPublic` = 3,
   * `Staking` = 4). It is not an account tier — the tier is
   * {@link LighterAccountConfig.userTierName}.
   */
  accountType: number
  /**
   * Lighter `available_balance`: the withdrawable total, already marked to
   * market. It is not the buying power: it adds each isolated position's
   * equity above its initial margin requirement and subtracts the shortfall
   * below it. A decimal string in quote-asset units.
   */
  availableBalance: DecimalString
  /**
   * Lighter `cross_asset_value`: cross-margin collateral plus the unrealized
   * PnL of the cross positions. A decimal string in quote-asset units.
   */
  crossAssetValue: DecimalString
  /**
   * Lighter `cross_initial_margin_requirement`: the initial margin the cross
   * positions lock. A decimal string in quote-asset units.
   */
  crossInitialMarginRequirement: DecimalString
  /**
   * Lighter `total_asset_value`: perps-route equity, isolated allocations and
   * unrealized PnL included. It excludes the spot-route balances. A decimal
   * string in quote-asset units.
   */
  totalAssetValue: DecimalString
  /**
   * Lighter spot-route `balance` of the collateral asset: the part of its
   * holding that `totalAssetValue` excludes. A decimal string in quote-asset
   * units.
   */
  collateralSpotBalance: DecimalString
  /**
   * Lighter `user_tier_name` from `/accountLimits`, in the tier vocabulary
   * `changeAccountTier` accepts. Absent on an unauthenticated read, which
   * fetches no limits.
   */
  userTierName?: string
  /** Lighter `account_trading_mode`: 0 = Classic/Simple, 1 = Unified. */
  accountTradingMode: number
  /** `true` when the account holds spot and perps collateral in one balance. */
  pooledCollateral: boolean
  /**
   * Per-asset cross-margin collateral flags for held spot assets, decoded from
   * each asset's `margin_mode`. Meaningful only when `accountTradingMode === 1`;
   * assets whose `margin_mode` Lighter omits are not listed.
   */
  assetCollateral: LighterAssetCollateral[]
  readOnlyTokenApproved: boolean
  /** Unix seconds. Present if and only if `readOnlyTokenApproved === true`. */
  readOnlyTokenExpiry?: number
  /** Present if and only if `readOnlyTokenApproved === true`. */
  readOnlyTokenScope?: 'single' | 'all'
  /**
   * `true` if and only if a referral code is applied to the account, recorded
   * by a confirmed `SET_REFERRAL` action. Lighter applies a referral code
   * permanently at sign-up, so any applied code — whichever integrator owns it
   * — satisfies `SET_REFERRAL`. A `false` keeps the step gateable.
   */
  referralPresent: boolean
}

/**
 * Ondo `MarginAccountBalanceSummary` figures, copied from the venue wire
 * response. Every member is a decimal string in quote-asset units. Ondo
 * publishes two invariants: `marginBalance = walletBalance + unrealizedPnl`
 * and `availableMargin = marginBalance - usedMargin`.
 *
 * @public
 */
export interface OndoAccountBalance {
  /** Collateral only: locked margin included, unrealized PnL excluded. */
  walletBalance: DecimalString
  unrealizedPnl: DecimalString
  /** Total equity. */
  marginBalance: DecimalString
  usedMargin: DecimalString
  /** Venue buying power. */
  availableMargin: DecimalString
  /** Venue withdrawable figure, at or below {@link OndoAccountBalance.availableMargin}. */
  withdrawableMargin: DecimalString
}

/**
 * Ondo account/session configuration returned in {@link AccountResponse.config}.
 * Expiry values are Unix timestamps in seconds.
 *
 * @public
 */
export interface OndoAccountConfig {
  provider: 'ondo'
  loggedIn: boolean
  /** Venue balance figures. Absent when logged out, which reads no balance. */
  balance?: OndoAccountBalance
  /** Unix seconds. Present iff `loggedIn === true`. The token itself never appears here. */
  authTokenExpiry?: number
  /** Venue terms accepted, inferred from the login token's `newAccount` flag. Always `false` when logged out. */
  termsAccepted: boolean
  /** A venue API key is present in local storage. Local presence only — venue-side validity is not verified. */
  apiKeyRegistered: boolean
  /** A referral code (any referrer's) is already applied to the account. Always `false` when logged out. */
  referralSet: boolean
  /**
   * Current fraction of eligible trading fees Ondo credits back under the applied referral (`0.1` is 10%).
   * Absent when logged out, when no referral applies, or when Ondo omits the rate or sends a non-finite value. Not a historical fill amount.
   */
  referralRebateRate?: number
  /** Canonical Ethereum USDC deposit address, or `null` when none is provisioned. */
  depositAddress: string | null
  /** `true` when the account holds spot and perps collateral in one balance. */
  pooledCollateral: boolean
}

/**
 * Extended balance figures, copied from the venue `/user/balance` response.
 * Every member is a decimal string in collateral (USD) units.
 *
 * @public
 */
export interface ExtendedAccountBalance {
  /** Collateral only: unrealized PnL excluded. */
  balance: DecimalString
  /** Total equity: `balance` plus unrealized PnL. */
  equity: DecimalString
  /** Venue buying power. */
  availableForTrade: DecimalString
  availableForWithdrawal: DecimalString
  unrealizedPnl: DecimalString
  initialMargin: DecimalString
}

/**
 * Extended account configuration returned in {@link AccountResponse.config}.
 * The credentials themselves never appear here.
 *
 * @public
 */
export interface ExtendedAccountConfig {
  provider: 'extended'
  /** This device holds the account's Stark key and API key. */
  apiKeyRegistered: boolean
  /**
   * The wallet has an Extended account: this device holds its credentials, or
   * saw the backend confirm the onboarding. The API-key setup step can run.
   */
  accountCreated: boolean
  /** Venue balance figures. Absent without credentials, which read no balance. */
  balance?: ExtendedAccountBalance
  /** `true` when the account holds spot and perps collateral in one balance. */
  pooledCollateral: boolean
}

/**
 * TxFlow balance figures, copied from the venue `clearinghouseState`
 * response. Every member is a decimal string in USDC units.
 *
 * @public
 */
export interface TxflowAccountBalance {
  /** Total equity: collateral plus unrealized PnL. */
  accountValue: DecimalString
  totalMarginUsed: DecimalString
  withdrawable: DecimalString
  /** Venue buying power. */
  availableToTrade: DecimalString
  crossMaintenanceMarginUsed: DecimalString
  /** `accountValue` minus the collateral (`totalRawUsd`). */
  unrealizedPnl: DecimalString
}

/**
 * Agent that a TxFlow account approved to sign its trading actions.
 *
 * @public
 */
export interface TxflowAgent {
  address: Address
  /** Agent label. TxFlow keys the agents of an account by this label. */
  name: string
}

/**
 * Builder that a TxFlow account approved to charge a builder fee.
 *
 * @public
 */
export interface TxflowBuilderApproval {
  builder: Address
  /** Maximum fee rate in tenths of a basis point (`100` is 10 bps). */
  maxFeeRate: number
}

/**
 * TxFlow account configuration returned in {@link AccountResponse.config}.
 *
 * @public
 */
export interface TxflowAccountConfig {
  provider: 'txflow'
  /**
   * TxFlow lets the account place orders. `false` means that TxFlow refuses
   * every order until the account gets trading access.
   */
  tradingAccess: boolean
  agents: TxflowAgent[]
  /** Active builder approvals. */
  builderApprovals: TxflowBuilderApproval[]
  /** Maximum number of builders that one account can approve. */
  builderApprovalLimit: number
  /** Bound referral code. An empty string when no code is bound. */
  referralCode: string
  /** Venue balance figures. Absent when the account has no balance. */
  balance?: TxflowAccountBalance
}

/**
 * Provider-specific account configuration discriminated by its `provider` key.
 *
 * @public
 */
export type AccountConfig =
  | HyperliquidAccountConfig
  | LighterAccountConfig
  | OndoAccountConfig
  | ExtendedAccountConfig
  | TxflowAccountConfig

/**
 * Named account-configuration value exposed to clients.
 *
 * @public
 */
export interface AccountConfigValue {
  name: string
  /** `null` means no current value — consumers fall back to the descriptor default. */
  value: string | number | boolean | null
}

/**
 * Account-configuration action and its available values, optionally including
 * whether the setting is currently satisfied.
 *
 * @public
 */
export interface AccountConfigSetting {
  type: ActionType
  values: AccountConfigValue[]
  /**
   * `undefined` means the account state carries no answer, so satisfaction is
   * decided from staging instead. Every choice setup step carries a boolean.
   */
  satisfied?: boolean
}
