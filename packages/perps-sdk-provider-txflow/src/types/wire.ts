/**
 * TxFlow `/info` response shapes, as recorded from the testnet API. Only the
 * fields that the SDK reads are declared.
 */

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
    leverage: { type: 'Cross' | 'Isolated'; value: number }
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
  agents: { agentAddress: string; agentName: string | null }[]
}

/** @public */
export interface TxflowApprovedBuilders {
  approvals: {
    builder: string
    /** Tenths of a basis point. */
    maxFeeRate: number
    status: string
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
  coin: string
  leverage: { type: 'Cross' | 'Isolated'; value: number }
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
  /** `B` buy, `A` sell. */
  side: 'B' | 'A'
  limitPx: string
  /** Remaining size. */
  sz: string
  origSz: string
  oid: number
  timestamp: number
  orderType: string
  tif: string
  reduceOnly: boolean
  isTrigger: boolean
  triggerPx: string
  isPositionTpsl: boolean
  /** `Take Profit` or `Stop Loss` on a TP/SL child; absent on a standalone trigger order. */
  triggerType?: string | null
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
  side: 'B' | 'A'
  sz: string
  limitPx: string
  triggerPx: string
  orderType: 'Market' | 'Limit'
  reduceOnly: boolean
  createTime: number
  cloid?: string | null
  triggerState: string
}

/** TP/SL pair on a whole position, from `tpslOrders`. An empty price means no leg. @public */
export interface TxflowPositionTpsl {
  coin: string
  asset: string
  side: 'B' | 'A'
  quantity: string
  slOid: string
  tpOid: string
  slTriggerPrice: string
  tpTriggerPrice: string
  slOrderPrice: string
  tpOrderPrice: string
  slOrderType: 'Market' | 'Limit'
  tpOrderType: 'Market' | 'Limit'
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
  side: 'B' | 'A'
  time: number
  startPosition: string
  closedPnl: string
  hash: string
  oid: number
  tid: number
  fee: string
  feeToken: string
  /** `Maker` or `Taker`. The legacy `crossed` field is always `null`. */
  tradeSide?: 'Maker' | 'Taker'
  leverage?: number
  instrumentId: number
  /** Present only when the fill paid a builder fee. */
  builderFee?: string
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
      type: 'deposit'
      amount: string
      status: string
      chain: string
    }
  | {
      type: 'withdraw'
      amount: string
      fee: string
      status: string
      chain: string
    }
  | {
      type:
        | 'tokenSend'
        | 'vaultEvent'
        | 'multiChainDeposit'
        | 'multiChainWithdraw'
    }

/** @public */
export interface TxflowLedgerUpdate {
  time: number
  hash: string
  delta: TxflowLedgerDelta
}
