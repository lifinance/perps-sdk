// Extended REST response rows. Numbers above 2^53 (ids) arrive as decimal
// strings through `parseVenueJson`, so each id field is `string | number`.

type VenueId = string | number

/** Extended's `tradeType` on a trade row. @internal */
export const ExtendedTradeType = {
  TRADE: 'TRADE',
  LIQUIDATION: 'LIQUIDATION',
  DELEVERAGE: 'DELEVERAGE',
  FORCE_CLOSE: 'FORCE_CLOSE',
  CONVERSION: 'CONVERSION',
} as const

/** Union of Extended's `tradeType` wire values. @public */
export type ExtendedTradeType =
  (typeof ExtendedTradeType)[keyof typeof ExtendedTradeType]

/** `GET /api/v1/user/balance`. @public */
export interface ExtendedBalance {
  collateralName: string
  balance: string
  equity: string
  availableForTrade: string
  availableForWithdrawal: string
  unrealisedPnl: string
  initialMargin: string
  updatedTime: number
}

/** `GET /api/v1/user/positions`. @public */
export interface ExtendedPosition {
  id: VenueId
  market: string
  side: 'LONG' | 'SHORT'
  leverage: string
  size: string
  value: string
  openPrice: string
  markPrice: string
  liquidationPrice?: string
  margin: string
  unrealisedPnl: string
  realisedPnl: string
  createdTime: number
  updatedTime: number
}

/** Conditional-order trigger. @public */
export interface ExtendedOrderTrigger {
  triggerPrice: string
  triggerPriceType: string
  triggerPriceDirection: 'UP' | 'DOWN'
  executionPriceType: 'LIMIT' | 'MARKET'
}

/** One take-profit or stop-loss leg of a TPSL order. @public */
export interface ExtendedOrderTpslLeg {
  triggerPrice: string
  triggerPriceType: string
  price: string
  priceType: 'LIMIT' | 'MARKET'
}

/** TWAP parameters. Extended sends zeros on a row that is not a TWAP. @public */
export interface ExtendedOrderTwap {
  durationSeconds: number
  frequencySeconds: number
  randomise: boolean
}

/** @public */
export type ExtendedOrderStatus =
  | 'NEW'
  | 'PARTIALLY_FILLED'
  | 'FILLED'
  | 'UNTRIGGERED'
  | 'TRIGGERED'
  | 'CANCELLED'
  | 'REJECTED'
  | 'EXPIRED'

/** `TOB` is a post-only limit pegged one tick inside the best opposite price. @public */
export type ExtendedTimeInForce = 'GTT' | 'IOC' | 'TOB'

/** `GET /api/v1/user/orders`, `/orders/history` and `/orders/{id}`. @public */
export interface ExtendedOrder {
  id: VenueId
  externalId?: string
  market: string
  type: 'LIMIT' | 'MARKET' | 'CONDITIONAL' | 'TPSL' | 'TWAP'
  side: 'BUY' | 'SELL'
  status: ExtendedOrderStatus
  statusReason?: string
  price?: string
  averagePrice?: string
  qty: string
  filledQty?: string
  reduceOnly?: boolean
  postOnly?: boolean
  trigger?: ExtendedOrderTrigger
  takeProfit?: ExtendedOrderTpslLeg
  stopLoss?: ExtendedOrderTpslLeg
  twap?: ExtendedOrderTwap
  timeInForce: ExtendedTimeInForce
  createdTime: number
  updatedTime: number
  expireTime?: number
}

/** `GET /api/v1/user/trades`. @public */
export interface ExtendedTrade {
  id: VenueId
  market: string
  orderId: VenueId
  side: 'BUY' | 'SELL'
  price: string
  qty: string
  value?: string
  fee: string
  builderFee?: string
  isTaker: boolean
  tradeType: ExtendedTradeType
  createdTime: number
}

/** `tradeType` of a trade that liquidated or deleveraged the account. @public */
export type ExtendedForcedTradeType = 'LIQUIDATION' | 'DELEVERAGE'

/** `type` query filter of `GET /api/v1/user/trades`. @public */
export type ExtendedTradeQueryType = 'trade' | 'liquidation' | 'deleverage'

/** `interval` query of the `/api/v1/portfolio/charts/*` routes. @public */
export type ExtendedChartInterval = 'DAY' | 'WEEK' | 'MONTH' | 'YEAR' | 'ALL'

/** `pnlType` query of `GET /api/v1/portfolio/charts/pnl/cumulative`. @public */
export type ExtendedPnlType = 'TOTAL_PNL' | 'REALISED_PNL'

/** One daily sample of a `/api/v1/portfolio/charts/*` route. @public */
export interface ExtendedChartPoint {
  /** Calendar day, `YYYY-MM-DD`. */
  date: string
  value: string
}

/** `GET /api/v1/user/assetOperations`. @public */
export interface ExtendedAssetOperation {
  id: VenueId
  type: 'DEPOSIT' | 'WITHDRAWAL' | 'TRANSFER' | 'CLAIM'
  status: 'CREATED' | 'IN_PROGRESS' | 'COMPLETED' | 'REJECTED'
  amount: string
  fee: string
  time: number
  transactionHash?: string
  chain?: string
}

/**
 * A row of `GET /api/v1/user/funding/history`. `fundingFee` is negative when
 * the account paid and positive when it received. `size` is in the example
 * of the API docs but not in their field table. @public
 */
export interface ExtendedFundingPayment {
  id: VenueId
  market: string
  side: 'LONG' | 'SHORT'
  size?: string
  value: string
  markPrice: string
  fundingFee: string
  fundingRate: string
  paidTime: number
}

/** `GET /api/v1/user/leverage`. @public */
export interface ExtendedLeverage {
  market: string
  leverage: string
}

/** `GET /api/v1/user/fees`: the account's rates, discounts included. @public */
export interface ExtendedFeeRate {
  market: string
  makerFeeRate: string
  takerFeeRate: string
  builderFeeRate: string
}

/** `error` of a v2 WebSocket JSON-RPC reply. @public */
export interface ExtendedRpcError {
  code?: number
  message?: string
}

/** JSON-RPC error code that Extended returns for a refused account API key. */
export const INVALID_AUTH_TOKEN_CODE = -32602
