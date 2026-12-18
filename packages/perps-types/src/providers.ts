import type { ActionParamsMap } from './action.js'
import type { Asset } from './asset.js'
import type { DecimalString } from './decimal.js'
import type {
  ActionRelay,
  ActionType,
  MarginMode,
  OrderSide,
  PerpsSigner,
  SigningMethod,
} from './enums.js'
import type { FundingHistoryRange } from './funding.js'
import type { OhlcvInterval } from './market.js'
import type { PortfolioHistoryRange } from './portfolioHistory.js'
import type { TradeType } from './quote.js'

/** A fixed option value presented for a provider action parameter. @public */
export interface ParamOption {
  value: string
  label: string
}

/**
 * Metadata describing one provider action parameter and its UI constraints.
 *
 * @public
 */
export interface Param {
  /** Wire key for the action params object: `{ [param.name]: value }`. */
  name: string
  /**
   * Primitive type of the wire value. `ParamOption.value` and `default`
   * stay stringified regardless of type; clients parse per `type`
   * (`'true'`/`'false'` for booleans, decimal strings for numbers) before
   * writing the typed value into the action params object.
   */
  type: 'string' | 'boolean' | 'number'
  /** Present if and only if the parameter has a fixed enumeration of admissible values. */
  values?: ParamOption[]
  default?: ParamOption
  readOnly?: boolean
}

/**
 * A single provider action. The same shape backs `Provider.setup` and
 * `Provider.actions` — categorisation lives in which array it sits in, not in
 * the type. `type`, `signer`, `signingMethod` and `relay` are always present;
 * the rest are presentation/ordering hints provided per-action in the
 * provider's hardcoded metadata.
 * @public
 */
export interface ProviderAction {
  type: ActionType
  signer: PerpsSigner
  signingMethod: SigningMethod
  relay: ActionRelay
  /**
   * Human label. Drives the card heading in the setup modal, and may
   * also front an in-flight trading action ("{title} is working…").
   */
  title?: string
  description?: string
  /** UI form fields the widget renders to collect input for this action. */
  params?: Param[]
  /**
   * Ascending order in which the user satisfies setup steps. Cloud-init
   * convention: 10, 20, 30, … with 99 reserved for "always last"; the gaps
   * leave room to insert steps later without renumbering. Lower runs first;
   * a step may depend on every lower-sequenced step already being satisfied.
   */
  sequence?: number
  /**
   * `true` marks the step whose satisfaction lets the venue authenticate
   * account reads and account streams for the address. While a step that
   * carries the flag stays unsatisfied, those reads and streams cannot start.
   * Only `true` is a gate marker: `false` and absent both mean the step gates
   * nothing, so a consumer tests `=== true` rather than truthiness.
   */
  gatesAccountReads?: boolean
  /**
   * A link to the venue's own documentation for this action, which a UI can
   * show as a "Documentation" link.
   */
  docsUrl?: string
}

/**
 * One selectable value of a choice setup step, bound to the action that
 * applies it.
 *
 * @public
 */
export interface SetupOption<T extends ActionType = ActionType> {
  /** Display title, e.g. `'Plus'`. */
  title: string
  /**
   * Option-specific prose a UI shows beside the option in its selector.
   * `SetupAction.description` stays the general prose for the whole choice.
   */
  description?: string
  /** The action executed when the option is chosen. */
  type: T
  /** The action's sole param, bound, e.g. `{ tier: 'plus' }`. */
  params: ActionParamsMap[T]
  /**
   * The recommended option a UI pre-selects. The SDK never executes it on its
   * own; at most one option per step marks it.
   */
  default?: true
}

/**
 * One `Provider.setup` step. A choice step (`options !== null`) declares no
 * `params`: each option carries its own bound params.
 *
 * @public
 */
export interface SetupAction extends ProviderAction {
  /** `null` when the step is not a choice. */
  options: SetupOption[] | null
  /** A `Provider.actions` entry that undoes the satisfied step, or `null`. */
  revoke: ActionType | null
}

/**
 * Provider-attached advisory shown against a market. Provider-agnostic: the
 * producer decides when to emit one (e.g. an HL HIP-3 sub-dex risk warning).
 * @public
 */
export interface TradeNotice {
  /** Maps to the widget's panel styling: `warn` → warning, `info` → info. */
  level: 'info' | 'warn'
  /** Plaintext; any URL is rendered as text, not a hyperlink. */
  message: string
}

/**
 * Provider category metadata, including quote asset and optional market notice.
 *
 * @public
 */
export interface ProviderCategory {
  id: string
  logoURI?: string
  /** `null` for the "spot" category — no single fixed quote. */
  quoteAsset: Asset | null
  /**
   * Precision of the category's collateral on the perps ledger. It can differ
   * from `quoteAsset.decimals` (spot token precision) and is not an order-size
   * precision (`Market.szDecimals`). Absent when the backend publishes none:
   * do not substitute `quoteAsset.decimals`.
   */
  collateralLedgerDecimals?: number
  tradeNotice?: TradeNotice
}

/** Provider-wide funding cadence metadata, expressed in seconds. @public */
export interface ProviderFunding {
  /** Number of seconds represented by the provider's funding rate. */
  ratePeriodSeconds: number
  /** Number of seconds between funding payouts. */
  payoutCadenceSeconds: number
}

/**
 * One tier of a venue taker fee schedule. Rates are decimal fractions.
 *
 * @public
 */
export interface VenueFeeScheduleTier {
  /** Stable id of the tier. A client can store it to remember a picked tier. */
  id: string
  label: string
  /** Volume that the tier needs, for example `'>$25M'`. */
  threshold: string | null
  /** Note on the tier, for example the end of a promo rate. */
  note: string | null
  /** Unix epoch milliseconds from which the tier no longer applies. */
  endsAt: number | null
  /** Taker fee fraction. `null` means that the tier does not apply to the trade type. */
  taker: Record<TradeType, DecimalString | null>
  /** Decimal fractions keyed by `Market.feeGroup`. A group cannot override a `null` trade type. */
  takerByFeeGroup?: Record<string, DecimalString>
}

/**
 * Published maker rate and taker tiers of a venue.
 *
 * @public
 */
export interface VenueFeeSchedule {
  /** Maker fee fraction of the public base tier. */
  baseMaker: DecimalString
  /** The first tier is the public base tier. */
  tiers: VenueFeeScheduleTier[]
  footnote: string | null
}

/**
 * Static venue rules of a provider. A `null` value means that the venue has
 * no such rule. USD values are decimal strings.
 *
 * @public
 */
export interface ProviderRuleSet {
  orders: {
    /** Orders that `Market.minOrderValueUsd` applies to: every order, or resting orders only. */
    minOrderValueScope: 'all' | 'resting'
    /** The venue runs a reduce-only limit order as Immediate or Cancel. */
    reduceOnlyLimitIsIoc: boolean
    trigger: {
      /** A modify can change a trigger order between `MARKET` and `LIMIT`. */
      modifyChangesType: boolean
      /**
       * The venue keeps a position's take profit and stop loss as one order,
       * and a new position TP/SL order replaces it with both legs. False
       * means each leg is its own order.
       */
      positionTpSlIsOneOrder: boolean
      /**
       * Slippage input range of a trigger market order, in percent (`'1'` is
       * 1%). `null` when a market trigger leg takes no slippage-adjusted
       * `limitPrice`.
       */
      marketSlippagePct: {
        min: DecimalString
        max: DecimalString
        step: DecimalString
        default: DecimalString
      } | null
    }
    twap: {
      /** Range of child orders that the venue accepts for one TWAP order. */
      childOrders: { min: number; max: number } | null
    }
  }
  margin: {
    /** Margin modes that the venue accepts. `Market.onlyIsolated` narrows the list for one market. */
    modes: MarginMode[]
    /** Decimal places of leverage. */
    leveragePrecision: number
  }
  fees: {
    /** LI.FI builder fee as a decimal fraction, for each trade type. */
    builderFeeRate: Record<TradeType, DecimalString | null>
    /** Builder fee applies only to these sides. If absent, the applicable sides are unknown. */
    builderFeeSides?: Record<TradeType, OrderSide[]>
    schedule: VenueFeeSchedule
  }
  transfers: {
    minDepositUsd: DecimalString | null
    depositFeeUsd: DecimalString | null
    minWithdrawalUsd: DecimalString | null
    withdrawalFeeUsd: DecimalString | null
    /** `Asset.id` values that a user can withdraw. `null` means every balance asset. */
    withdrawableAssetIds: string[] | null
  }
  funding: ProviderFunding
  /** Omit this rule to use the SDK's full portfolio history range list. */
  portfolio?: {
    /** Ranges with correct PnL and equity history, shortest first. An empty list means none. */
    historyRanges: PortfolioHistoryRange[]
  }
}

/**
 * Provider descriptor containing capabilities, actions, categories, and
 * venue rules.
 *
 * @public
 */
export interface Provider {
  key: string
  name: string
  /**
   * Compact display name for a narrow UI place, for example a venue tab or a
   * badge. Absent means the client shows `name`.
   */
  shortName?: string
  logoURI: string
  /**
   * The current `GET /providers` response omits this field, so `getProviders`
   * does not return it. This field remains for type compatibility.
   */
  referralCode?: string
  signingMethod: SigningMethod
  /** When false, the provider is announced but not yet selectable in clients. */
  active: boolean
  setup: SetupAction[]
  actions: ProviderAction[]
  categories: ProviderCategory[]
  wsUrl?: string
  /** Static venue rules. `null` only for a provider with `active: false`. */
  rules: ProviderRuleSet | null
  /**
   * Settlement chain id for this venue, aligned to `@lifi/types` `ChainId`
   * values. Absent when the provider has no settlement chain.
   */
  chainId?: number
  /**
   * Candle intervals this provider supports for OHLCV/chart requests, in
   * ascending order. Drives the client's chart interval selector. Empty for
   * providers that expose no candle data.
   */
  supportedIntervals: OhlcvInterval[]
  /** Funding history ranges that the backend serves for this provider. Empty when it serves none. */
  fundingHistoryRanges: FundingHistoryRange[]
}

/** Response containing provider descriptors available to the client. @public */
export interface ProvidersResponse {
  providers: Provider[]
}
