/**
 * Ondo REST wire types (`Ondo*`), mirroring the Ondo Perps OpenAPI schemas.
 * All numeric quantities arrive as strings; timestamps are ISO 8601 strings
 * unless a field says otherwise.
 */

/** Cursor pair Ondo returns as a sibling of `result` on paginated endpoints. */
export interface OndoPageInfo {
  prevCursor?: string
  nextCursor?: string
}

/** `GET /v1/api_keys` result row. The venue does not return the HMAC secret. @public */
export interface OndoApiKeyInfo {
  keyId: string
  name: string
  createdAt: string
  scopes: string[]
  whitelistedIPs?: string[]
}

/**
 * `POST /v1/api_keys` result. The HMAC key is revealed only at creation and
 * arrives as `secretKey`; the boundary maps it to the stored `OndoApiKey`
 * domain record's `apiSecret`. @public
 */
export interface OndoCreatedApiKey {
  keyId: string
  name: string
  createdAt: string
  scopes: string[]
  secretKey: string
}

/** @public */
export type OndoPositionDirection = 'long' | 'short' | 'neutral'

/** Mirrors Ondo's `ApiPosition`. @public */
export interface OndoPosition {
  market: string
  direction: OndoPositionDirection
  /** Position size in base currency (unsigned magnitude). */
  netQuantity: string
  averageEntryPrice: string
  usedMargin: string
  unrealizedPnl: string
  markPrice: string
  liquidationPrice: string
  bankruptcyPrice: string
  maintenanceMargin: string
  notionalValue: string
  leverage: string
  /**
   * Net funding accrued since the position last left neutral. Signed like
   * {@link OndoFundingFeeTransfer.amount}: positive = earned, negative = paid.
   */
  netFundingSinceNeutral: string
  /**
   * Interpreted as a fraction (`'0.022'` is 2.2%); Ondo states no unit.
   * Its Get Positions example sends `'0.022'` for PnL 25 on margin 1125.
   */
  returnOnEquity: string
  stopLossTriggerPrice?: string
  takeProfitTriggerPrice?: string
}

/** @public */
export type OndoOrderSide = 'buy' | 'sell'

/** @public */
export type OndoOrderStatus =
  | 'open'
  | 'fullyfilled'
  | 'canceled'
  | 'pending'
  | 'untriggered'

/** @public */
export type OndoOrderType =
  | 'limit'
  | 'market'
  | 'stopMarket'
  | 'takeProfitMarket'

/** @public */
export type OndoTimeInForce = 'GTC' | 'IOC'

/** @public */
export type OndoStopOrderType = 'stopLoss' | 'takeProfit'

/** Mirrors Ondo's `ApiOrder`. @public */
export interface OndoOrder {
  orderId: string
  side: OndoOrderSide
  price: string
  /** Omitted on a `closePosition` row. */
  size?: string
  market: string
  filledSize: string
  lastFillSize: string
  filledCost: string
  fee: string
  status: OndoOrderStatus
  createdAt: string
  type: OndoOrderType
  clientOrderId?: string
  parentOrderId?: string
  realizedPnl?: string
  feeRebate?: string
  filledAt?: string
  canceledAt?: string
  cancelReason?: string
  /** Not returned for market orders. */
  timeInForce?: OndoTimeInForce
  reduceOnly?: boolean
  liquidationId?: string
  /** Position-level TP/SL flag. */
  closePosition?: boolean
  stopOrderType?: OndoStopOrderType
  triggerPrice?: string
}

/**
 * Mirrors Ondo's `TWAPOrderApiResp`, returned by
 * `GET /v1/perps/twap/orders/running`, `GET /v1/perps/twap/orders/history` and
 * `GET /v1/perps/twap/order/{orderID}`. @public
 */
export interface OndoTwapOrder {
  twapId: string
  market: string
  side: OndoOrderSide
  startTime: string
  /** Requested execution duration in seconds. */
  runningTime: number
  /** Child-order interval in seconds. */
  frequency: number
  /** Volume-weighted average child-fill price; `'0'` before the first fill. */
  avgFilledPrice: string
  filledSize: string
  totalSize: string
  totalFees: string
  /** The venue declares no enum for this field; `'running'` on the running feed. */
  orderStatus: string
  reduceOnly: boolean
  finishTime?: string
  maxPrice?: string
  minPrice?: string
  successfulOrders?: number
  failedOrders?: number
  twapCancelReason?: 0 | 1 | 2
  lastChildOrderError?: string
}

/** @public */
export type OndoFillDirection =
  | 'openLong'
  | 'openShort'
  | 'closeLong'
  | 'closeShort'
  | 'flipLongToShort'
  | 'flipShortToLong'

/** Mirrors Ondo's `ApiFill`. @public */
export interface OndoFill {
  id: string
  orderId: string
  market: string
  price: string
  size: string
  side: OndoOrderSide
  filledCost: string
  fee: string
  time: string
  isMaker: boolean
  clientOrderId?: string
  parentOrderID?: string
  direction?: OndoFillDirection
  feeRebate?: string
  pnl?: string
  isADL?: boolean
}

/**
 * Mirrors Ondo's `MarginAccountBalanceSummary`. Invariants per the docs:
 * `marginBalance = walletBalance + unrealizedPnl`,
 * `availableMargin = marginBalance − usedMargin`.
 * @public
 */
export interface OndoBalanceSummary {
  walletBalance: string
  realizedPnl: string
  unrealizedPnl: string
  marginBalance: string
  usedMargin: string
  availableMargin: string
  withdrawableMargin: string
  maintenanceMarginRequirement: string
  totalMaintenanceMargin: string
  marginRatio: string
  leverage: string
  underLiquidation: boolean
  totalFundingPayments: string
  totalTradingFees: string
  totalPnL: string
}

/**
 * `GET /v1/account/referral` result: the referral applied to the account.
 * The endpoint is absent from Ondo's published OpenAPI spec; shape mirrors the
 * venue web app. `result` is `null` when no referral is applied.
 * @public
 */
export interface OndoAccountReferral {
  /** The referrer's code applied to this account. */
  code: string
  /** Rebate share of trading fees returned to the referred account. Ondo sends decimal text, for example `"0.05"`. */
  rebate?: string | number
}

interface OndoMarketFees {
  makerFee: string
  takerFee: string
}

/** Market rates from `GET /v1/perps/fee_tier`, before referral discounts. */
export interface OndoAccountFeeTier {
  perpsFeesByMarket: Record<string, OndoMarketFees>
  spotFeesByMarket: Record<string, OndoMarketFees>
}

/** Mirrors Ondo's `Contract` (perps contract ticker row). @public */
export interface OndoContract {
  market: string
  productType: string
  contractType: string
  baseCurrency: string
  quoteCurrency: string
  disabled: boolean
  displayName?: string
  lastPrice?: string
  indexPrice?: string
  fundingRate?: string
  nextFundingRate?: string
  nextFundingRateTimestamp?: string
  makerFee?: string
  takerFee?: string
  openInterest?: string
  openInterestUsd?: string
  priceChangePercent?: string
  isClosed?: boolean
}

/** Mirrors Ondo's `FundingFeeTransfer`. Carries no id — callers synthesize one. @public */
export interface OndoFundingFeeTransfer {
  market: string
  time: string
  markPrice: string
  positionSize: string
  positionDirection: OndoPositionDirection
  rate: string
  /** Which side paid this interval. */
  payer: OndoPositionDirection
  /** Signed: positive = earned, negative = paid. */
  amount: string
}

/** @public */
export type OndoLiquidationStatus = 'queued' | 'start' | 'retry' | 'stop'

/** Mirrors Ondo's `LiquidationEvent`. @public */
export interface OndoLiquidationEvent {
  id: string
  time: string
  initiatedAt: string
  accountId: string
  status: OndoLiquidationStatus
  insuranceFundUsed: string
  adl: boolean
  retryCount: number
  triggeringPositions?: OndoPosition[]
  filledQuoteSize?: string
  filledQuantity?: string
  reclaimOrderMargin?: boolean
}

/** @public */
export type OndoAccountState = 'open' | 'disabled' | 'offboarding' | 'closed'

/** Mirrors Ondo's `AccountInfo` (the `/v1/account` result). @public */
export interface OndoAccountInfo {
  accountID: string
  identifier: string
  authType: string
  accountState: OndoAccountState
  withdrawalFeeUSD: string
  termsVersion: number
  termsUnixSecs: number
  privacyVersion: number
  privacyUnixSecs: number
  marketingConsent: string
}

/** @public */
export type OndoDepositStatus = 'pending' | 'confirmed'

/**
 * Mirrors Ondo's `WalletDeposit` (the `GET /v1/wallet/deposits` result).
 * Carries no id of its own — Ondo addresses a single deposit by `txid`.
 * @public
 */
export interface OndoWalletDeposit {
  coin: string
  size: string
  status: OndoDepositStatus
  txid: string
  fromAddress: string
  time: string
  chainId: string
  usdValue: string
  currentConfirmations?: number
  requiredConfirmations?: number
  accountId?: string
  /** Disambiguates two deposits carried by one transaction. */
  logIndex?: string
}

/**
 * The REST spec lists the lowercase values. The live API sends the
 * `WITHDRAWAL_`-prefixed values.
 * @public
 */
export type OndoWithdrawalStatus =
  | 'WITHDRAWAL_PENDING'
  | 'WITHDRAWAL_SUCCESS'
  | 'complete'
  | 'failure'
  | 'pending'
  | 'cancelled'
  | 'unknown'

/**
 * Mirrors Ondo's `WalletWithdrawal` (the `GET /v1/wallet/withdrawals` result).
 * @public
 */
export interface OndoWalletWithdrawal {
  coin: string
  size: string
  status: OndoWithdrawalStatus
  address: string
  withdrawal_id: string
  txid: string
  customer_withdrawal_id: string
  time: string
  chainId: string
  accountId?: string
  usdValue?: string
  /** Fee in USD, not in the withdrawn asset. */
  usdFee?: string
  from?: OndoAccountWalletKey
}

/** Mirrors Ondo's `AddressBookEntry` (one `GET /v1/wallet/address_book` row). @public */
export interface OndoAddressBookEntry {
  withdrawalAddress: string
  label: string
  lastUpdated: string
}

/**
 * Mirrors Ondo's `AddressBookResult`. The venue sends `null` for an empty
 * address book.
 * @public
 */
export interface OndoAddressBookResult {
  addressBook: OndoAddressBookEntry[] | null
}

/**
 * One side of an Ondo value movement: an account id plus which of that
 * account's two wallets held the value.
 * @public
 */
export interface OndoAccountWalletKey {
  id: string
  wallet: 'main' | 'margin'
}

/**
 * Mirrors Ondo's `PortfolioGraphPoint` (one `GET /v1/portfolio/summary/graph`
 * row). `time` is an ISO-8601 timestamp; `fillVolume` is cumulative.
 * @public
 */
export interface OndoPortfolioGraphPoint {
  time: string
  marginBalance: string
  /** All-time cumulative PnL at `time`, not relative to the requested `range`:
   * unbounded live reads on 26 Nov and 3 Dec 2026 started at the account's
   * lifetime PnL. */
  totalPnL: string
  realizedPnl: string
  netInvested: string
  fillVolume: string
  allTimeDeposits: string
  allTimeWithdrawals: string
}

/**
 * Mirrors Ondo's `PortfolioSummaryRes` (the `GET /v1/portfolio/summary`
 * result). The venue reports no 24-hour volume.
 * @public
 */
export interface OndoPortfolioSummary {
  marginBalance: string
  netInvested: string
  totalPnL: string
  realizedPnl: string
  volume7d: string
  volume30d: string
  volumeAllTime: string
}

/** Mirrors Ondo's `OrderSizes`: one `MaxOrderSizesRes` tier, in base-asset units. @public */
export interface OndoOrderSizes {
  maxBidBaseSize: string
  maxAskBaseSize: string
}

/**
 * Mirrors Ondo's `MaxOrderSizesRes` (the `/v1/perps/max_order_size` result).
 * The request `buffer` scales every tier. @public
 */
export interface OndoMaxOrderSizesRes {
  percent100: OndoOrderSizes
  percent75: OndoOrderSizes
  percent50: OndoOrderSizes
  percent25: OndoOrderSizes
}

/** Mirrors Ondo's `ApiLeverage` (a `/v1/perps/leverage` result row). @public */
export interface OndoLeverage {
  market: string
  leverage: string
}

/** Mirrors Ondo's `MarkPrice` (a `/v1/perps/mark_prices` result value). @public */
export interface OndoRestMarkPrice {
  market: string
  pair: { base: string; quote: string }
  price: string
  markPrice: string
  oraclePrice: string
  lastExternalPrice: string
  lastUpdatedTime: string
}

/** Mirrors Ondo's `StatusResult` (the `/status` result). @public */
export interface OndoStatus {
  marketStatus: string
  /** Ondo's clock, in Unix milliseconds. */
  serverTime: number
}
