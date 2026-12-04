/**
 * TxFlow `/info` response shapes, as recorded from the testnet API. Only the
 * fields that the SDK reads are declared.
 */

/** Order and fill side. @public */
export enum TxflowSide {
  BUY = 'B',
  SELL = 'A',
}

/**
 * Order status. The reads differ in case (`Open`, `filled`), so the SDK
 * compares the lower-case form.
 * @public
 */
export enum TxflowOrderStatus {
  OPEN = 'open',
  PENDING = 'pending',
  UNTRIGGERED = 'untriggered',
  PARTIAL_FILLED = 'partialfilled',
  FILLED = 'filled',
  TRIGGERED = 'triggered',
  CANCELED = 'canceled',
  REJECTED = 'rejected',
}

/** Order type. A row that names its trigger kind in `orderType` uses the long forms. @public */
export enum TxflowOrderType {
  MARKET = 'Market',
  LIMIT = 'Limit',
  TAKE_PROFIT_MARKET = 'Take Profit Market',
  TAKE_PROFIT_LIMIT = 'Take Profit Limit',
  STOP_MARKET = 'Stop Market',
  STOP_LIMIT = 'Stop Limit',
}

/** Trigger kind of a TP/SL order. @public */
export enum TxflowTriggerType {
  TAKE_PROFIT = 'Take Profit',
  STOP_LOSS = 'Stop Loss',
}

/**
 * Time in force. The reads differ in case (`GTC`, `Gtc`), so the SDK compares
 * the upper-case form. `NONE` is the value of a trigger order.
 * @public
 */
export enum TxflowTimeInForce {
  GTC = 'GTC',
  GTD = 'GTD',
  IOC = 'IOC',
  ALO = 'ALO',
  FRONTEND_MARKET = 'FRONTENDMARKET',
  NONE = 'NONE',
}

/** Liquidity role of a fill. @public */
export enum TxflowTradeSide {
  MAKER = 'Maker',
  TAKER = 'Taker',
}

/** Margin type of a position or a market setting. @public */
export enum TxflowMarginType {
  CROSS = 'Cross',
  ISOLATED = 'Isolated',
}

/** Builder approval status. @public */
export enum TxflowBuilderApprovalStatus {
  ACTIVE = 'ACTIVE',
  REVOKED = 'REVOKED',
}

/** Ledger update type. @public */
export enum TxflowLedgerDeltaType {
  DEPOSIT = 'deposit',
  WITHDRAW = 'withdraw',
  TOKEN_SEND = 'tokenSend',
  VAULT_EVENT = 'vaultEvent',
  MULTI_CHAIN_DEPOSIT = 'multiChainDeposit',
  MULTI_CHAIN_WITHDRAW = 'multiChainWithdraw',
}

/** Status of a completed ledger update, compared in lower case (`Completed`). @public */
export const TXFLOW_LEDGER_COMPLETED_STATUS = 'completed'

/** One `/info` page: newest row first, offset paging. @public */
export interface TxflowPage<T> {
  data: T[]
  hasMore: boolean
  total?: number
}

/** @public */
export interface TxflowMarginSummary {
  accountValue: string
  totalMarginUsed: string
  totalNtlPos: string
  totalRawUsd: string
}

/** @public */
export interface TxflowAssetPosition {
  position: {
    coin: string
    /** Instrument id (`perpMeta.index`), a numeric string here. */
    asset: string | number
    entryPx: string
    leverage: { type: TxflowMarginType; value: number }
    liquidationPx: string | null
    marginUsed: string
    positionValue: string
    returnOnEquity: string
    /** Signed size: negative for a short. */
    szi: string
    unrealizedPnl: string
    maxLeverage: number
    markPx: string
  }
  type: string
}

/** @public */
export interface TxflowClearinghouseState {
  assetPositions: TxflowAssetPosition[]
  marginSummary: TxflowMarginSummary
  crossMarginSummary: TxflowMarginSummary
  crossMaintenanceMarginUsed: string
  withdrawable: string
  availableToTrade: string
  time: number
}

/** `clearinghouseState` stream frame, which names its user. @public */
export interface TxflowClearinghouseStateFrame
  extends TxflowClearinghouseState {
  user: string
}

/** @public */
export interface TxflowAccountAccessStatus {
  user: string
  /** Bound referral code; an empty string when unbound. */
  rc: string
  allowExchange: boolean
  reason: string | null
}

/** @public */
export interface TxflowApprovedAgents {
  user: string
  /** An unnamed agent has the empty label. */
  agents: { agentAddress: string; agentName: string }[]
}

/** @public */
export interface TxflowApprovedBuilders {
  approvals: {
    builder: string
    /** Tenths of a basis point. */
    maxFeeRate: number
    status: TxflowBuilderApprovalStatus
  }[]
  total: number
  limit: number
}

/** @public */
export interface TxflowUserFees {
  /** Maker rate, a fraction. */
  userAddRate: string
  /** Taker rate, a fraction. */
  userCrossRate: string
}

/** @public */
export interface TxflowActiveAssetData {
  user: string
  coin: string
  leverage: { type: TxflowMarginType; value: number }
  maxTradeSzs: string[]
  availableToTrade: string[]
  markPx: string
}

/**
 * Order fields shared by `frontendOpenOrders` rows and the `order` of
 * `historicalOrders` rows.
 * @public
 */
export interface TxflowOrder {
  coin: string
  side: TxflowSide
  limitPx: string
  /** Remaining size. */
  sz: string
  origSz: string
  /** A JSON integer, or a numeric string on a `tpslOrders` leg. */
  oid: number | string
  timestamp: number
  orderType: TxflowOrderType
  tif: string
  reduceOnly: boolean
  isTrigger: boolean
  triggerPx: string
  isPositionTpsl: boolean
  /** Set on a TP/SL child; absent on a standalone trigger order. */
  triggerType?: TxflowTriggerType | null
  /** TP/SL orders attached to this order (`normalTpsl` grouping). */
  children?: TxflowOrder[]
  cloid?: string | null
  avgFillPrice?: string | null
  /** Open rows only. */
  asset?: number | string
  /** History rows only. */
  instrumentId?: number
}

/** Standalone trigger (stop) order from `triggerOrders`. @public */
export interface TxflowTriggerOrder {
  oid: number
  coin: string
  asset: string
  side: TxflowSide
  sz: string
  limitPx: string
  triggerPx: string
  orderType: TxflowOrderType.MARKET | TxflowOrderType.LIMIT
  reduceOnly: boolean
  createTime: number
  cloid?: string | null
  triggerState: string
}

/** TP/SL pair on a whole position, from `tpslOrders`. An empty price means no leg. @public */
export interface TxflowPositionTpsl {
  coin: string
  asset: string
  side: TxflowSide
  quantity: string
  slOid: string
  tpOid: string
  slTriggerPrice: string
  tpTriggerPrice: string
  slOrderPrice: string
  tpOrderPrice: string
  slOrderType: TxflowOrderType.MARKET | TxflowOrderType.LIMIT
  tpOrderType: TxflowOrderType.MARKET | TxflowOrderType.LIMIT
  reduceOnly: boolean
  createTime: number
}

/** @public */
export interface TxflowHistoricalOrder {
  order: TxflowOrder
  /** Lower-case lifecycle status, for example `filled` or `canceled`. */
  status: string
  statusTimestamp: number
}

/** `orderDetails` response: one order with the `historicalOrders` row shape. @public */
export interface TxflowOrderDetails {
  orderDetails: TxflowHistoricalOrder
}

/** @public */
export interface TxflowFill {
  coin: string
  px: string
  sz: string
  side: TxflowSide
  time: number
  startPosition: string
  closedPnl: string
  hash: string
  oid: number
  tid: number
  fee: string
  feeToken: string
  /** Absent when the venue recorded no role. The legacy `crossed` field is always `null`. */
  tradeSide?: TxflowTradeSide
  leverage?: number
  instrumentId: number
  /** Present only when the fill paid a builder fee. */
  builderFee?: string
}

/**
 * A running TWAP in a `/ws` `twapStates` frame. Sizes and the executed
 * notional are JSON numbers; `coin` is the instrument id.
 * @public
 */
export interface TxflowTwapState {
  coin: string
  side: TxflowSide
  sz: number
  executedSz: number
  executedNtl: number
  minutes: number
  reduceOnly: boolean
  /** Start time in milliseconds. */
  timestamp: number
}

/**
 * `/ws` `twapStates` frame: every running TWAP of the user, sent on subscribe
 * and after each change. The TWAP id is a string above 2^53.
 * @public
 */
export interface TxflowTwapStatesFrame {
  user: string
  states: [twapId: string, state: TxflowTwapState][]
}

/** @public */
export interface TxflowFunding {
  time: number
  /** Base asset name, for example `BTC`. */
  coin: string
  usdc: string
  szi: string
  fundingRate: string
  /** Signed: positive when the account received funding. */
  amount: string
}

/** @public */
export type TxflowLedgerDelta =
  | {
      type: TxflowLedgerDeltaType.DEPOSIT
      amount: string
      status: string
      chain: string
    }
  | {
      type: TxflowLedgerDeltaType.WITHDRAW
      amount: string
      fee: string
      status: string
      chain: string
    }
  | {
      type:
        | TxflowLedgerDeltaType.TOKEN_SEND
        | TxflowLedgerDeltaType.VAULT_EVENT
        | TxflowLedgerDeltaType.MULTI_CHAIN_DEPOSIT
        | TxflowLedgerDeltaType.MULTI_CHAIN_WITHDRAW
    }

/** @public */
export interface TxflowLedgerUpdate {
  time: number
  hash: string
  delta: TxflowLedgerDelta
}
