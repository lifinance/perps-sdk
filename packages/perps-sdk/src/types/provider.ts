import type {
  AccountConfig,
  AccountConfigSetting,
  AccountResponse,
  AccountSummary,
  ActionParamsMap,
  ActionResult,
  ActionStep,
  ActionType,
  ActivitiesResponse,
  ActivityType,
  AvailableToTrade,
  DecimalString,
  DepositStatus,
  FeeTier,
  FillsResponse,
  MarginHealth,
  MarginMode,
  Market,
  MarketRef,
  MarketSettings,
  Order,
  OrderStatus,
  OrdersResponse,
  PerpsMarket,
  PerpsSigner,
  PortfolioHistoryBounds,
  PortfolioHistoryRange,
  PortfolioHistoryResponse,
  Position,
  PositionsResponse,
  Quote,
  QuoteSide,
  SetupAction,
  SignedActionStep,
  SigningMethod,
  TradeType,
} from '@lifi/perps-types'
import type { Address } from 'viem'
import type {
  PerpsBaseConfig,
  PerpsClientSigner,
  SDKRequestOptions,
} from './config.js'
import type { DepositFlow } from './deposit.js'
import type {
  ProviderWithdrawableBalance,
  WithdrawalSourceTypes,
  WithdrawFlow,
} from './withdrawal.js'

/**
 * Low-level SDK client: resolved config, the optional end-user wallet, and the
 * registered provider plugins. Returned by {@link createPerpsClient} and
 * consumed by every service function.
 *
 * @public
 */
export interface PerpsSDKClient {
  readonly config: PerpsBaseConfig
  /** End-user wallet for USER-signed or on-chain EVM legs, when configured. */
  readonly userWallet?: PerpsClientSigner
  /** Providers bound to this client, in registration order. */
  readonly providers: PerpsProvider[]
  /** Look up a bound provider by its wire `type` key. */
  getProvider(key: string): PerpsProvider | undefined
}

/**
 * Progress for one on-chain leg of an `EVM_TX` batch (e.g. a native deposit's
 * `approve` then `deposit`). Emitted twice per leg: `submitted` once the wallet
 * broadcasts and the hash is known, then `confirmed` once the receipt mines. A
 * consumer can render a live per-transaction stepper from these.
 *
 * @public
 */
export interface SignActionProgress {
  index: number
  total: number
  action: ActionType
  functionName: string
  chainId: number
  /** Whether the transaction was broadcast or its receipt confirmed. */
  status: 'submitted' | 'confirmed'
  txHash: string
}

/**
 * Output of {@link PerpsProviderPlugin.signActions}, in batch order.
 *
 * A plugin that executes a step itself while signing (a venue REST mutation,
 * a reverted on-chain leg) puts that step's real result in `executed` and
 * leaves it out of `signed`. The plugin stops at the first `executed` result
 * that is not `Submitted` or `Accepted`. Core submits `signed` to
 * `/executeAction` only when every `executed` result is `Submitted` or
 * `Accepted`, and reports `executed` before the `/executeAction` results.
 *
 * @public
 */
export interface SignActionsResult {
  signed: SignedActionStep[]
  executed: ActionResult[]
}

/**
 * Per-call context passed by `PerpsClient` to a provider's
 * {@link PerpsProviderPlugin.signActions} implementation. Carries the
 * configured end-user wallet, descriptor-declared signer roles, an optional
 * chain-switch helper, and an optional progress callback.
 *
 * @public
 */
export interface SignActionsContext {
  /** End-user wallet used for USER-signed or EVM transaction legs. */
  userWallet?: PerpsClientSigner
  /**
   * The signing batch's declared signer, from the action's `ProviderAction`
   * descriptor. The plugin branches on this to pick WHO signs (e.g.
   * Hyperliquid: `USER` → end-user wallet, `SDK` → session keypair). Core
   * forwards the descriptor's `signer` as data; it does not branch on it.
   */
  signer?: PerpsSigner
  /**
   * Switch `userWallet` to `chainId` and resolve the client to broadcast with.
   * Bound by core to the consumer's `switchChain` hook and the resolved
   * `userWallet`: a no-op returning the same client when already on `chainId`,
   * else it switches and re-verifies, rejecting with `PerpsErrorCode.SDKError`
   * when the switch cannot be completed. Present only when a `switchChain` hook
   * is configured; a plugin whose legs broadcast on-chain (Lighter's `EVM_TX`)
   * calls it per leg, and falls back to a fail-loud wrong-chain guard when it is
   * absent (local/private-key signer, or no hook).
   */
  switchToChain?: (chainId: number) => Promise<PerpsClientSigner>
  /**
   * Optional progress sink for on-chain legs. A plugin whose legs broadcast
   * transactions (Lighter's `EVM_TX`) calls it as each leg is submitted and
   * confirmed, so a consumer can show a live per-transaction stepper. Bound by
   * core from the `onProgress` passed to {@link PerpsClient.execute}.
   */
  onProgress?: (progress: SignActionProgress) => void
}

/** Caller action and parameters before the provider contributes wire fields. @public */
export interface ActionValidationRequest {
  action: ActionType
  params: ActionParamsMap[ActionType]
  signingMethod: SigningMethod
}

/**
 * Signer-bearing wire fields a provider plugin contributes to an action's
 * `createAction` / `executeAction` requests — resolved by the plugin because
 * signer identity (WHO signs) is provider-owned. Returned by
 * {@link PerpsProviderPlugin.resolveActionRequest}.
 *
 * @public
 */
export interface ActionSignerContribution {
  /**
   * The on-wire `signerAddress` for an action a provider signs on the user's
   * behalf — the address of the provider-owned session keypair (Hyperliquid's
   * approved agent wallet). Sent on both `createAction` (so the backend builds
   * the right typed data) and `executeAction`. Omitted when the provider signs
   * as the user or with a non-EVM session credential (Lighter's API key).
   */
  signerAddress?: Address
  /**
   * Extra action params the plugin injects from its own signer state (e.g.
   * Hyperliquid's `agentAddress` for `APPROVE_AGENT`) or from the caller's
   * params (Lighter's `initialMarginFractionBps` for a leverage action).
   * Merged over the caller's params.
   */
  params?: Record<string, unknown>
}

/**
 * Inputs for {@link PerpsProviderPlugin.estimateLiquidationPrice}: the order
 * and, when the order adds to one, the open position on the market.
 * `leverage` is the user-selected leverage for the new position, `isLong`
 * carries direction.
 *
 * @public
 */
export interface LiquidationEstimateParams {
  /** Entry price in quote currency per base unit. */
  entryPrice: string
  leverage: string
  /** `true` for long, `false` for short. */
  isLong: boolean
  marginMode: MarginMode
  /**
   * Order size in base-asset units. The estimate reads it only with
   * `position`, to blend the order into that position.
   */
  size?: DecimalString
  /** Open position on the market that the order joins. */
  position?: Position
}

/**
 * Read-side params for {@link PerpsProvider.getAccount}. The `provider`
 * field is implicit in the provider instance and so is not duplicated here.
 *
 * @public
 */
export interface ProviderGetAccountParams {
  address: Address
}

/** Identifies the account and market for a venue fee read. @public */
export interface ProviderGetFeeTierForMarketParams {
  address: Address
  market: MarketRef
}

/**
 * Read params for {@link PerpsProviderPlugin.accountExists}.
 *
 * @public
 */
export interface ProviderAccountExistsParams {
  address: Address
}

/**
 * Read params for {@link PerpsProviderPlugin.getDepositFlow}.
 *
 * @public
 */
export interface ProviderGetDepositFlowParams {
  address: Address
}

/**
 * Read params for {@link PerpsProviderPlugin.getDepositStatus}.
 *
 * @public
 */
export interface ProviderGetDepositStatusParams {
  address: Address
  /** Chain of the source-chain transaction `txHash`. */
  chainId: number
  /** Source-chain transaction that funded the deposit. */
  txHash: string
}

/**
 * Read params for {@link PerpsProviderPlugin.getWithdrawFlow}.
 *
 * @public
 */
export interface ProviderGetWithdrawFlowParams {
  address: Address
}

/**
 * Read params for {@link PerpsProviderPlugin.getWithdrawableBalances}.
 *
 * @public
 */
export interface ProviderGetWithdrawableBalancesParams {
  address: Address
}

/**
 * Read params for {@link PerpsProviderPlugin.getWithdrawalTypes}.
 *
 * @public
 */
export interface ProviderGetWithdrawalTypesParams {
  address: Address
}

/**
 * Read params for {@link PerpsProvider.getPositions}.
 *
 * @public
 */
export interface ProviderGetPositionsParams {
  address: Address
  /** Optional opaque `Market.id` filter (not a display symbol). */
  marketId?: string
  /** Maximum items returned; provider defaults and caps apply. */
  limit?: number
  /** Opaque pagination cursor from the previous response. */
  cursor?: string
}

/**
 * Read params for {@link PerpsProviderPlugin.getMarketSettings}.
 *
 * @public
 */
export interface ProviderGetMarketSettingsParams {
  address: Address
  /** The market's `id` and `categoryId`; the category identifies spot
   * markets, which carry no venue leverage state. */
  market: MarketRef
}

/**
 * Read params for {@link PerpsProviderPlugin.getMarginHealth}.
 *
 * @public
 */
export interface ProviderGetMarginHealthParams {
  address: Address
  /**
   * The `Balance.categoryId` of the cross pool, for a venue with one cross pool
   * per category. A venue with one cross pool ignores it.
   */
  categoryId?: string
}

/**
 * Read params for {@link PerpsProviderPlugin.getAvailableToTrade}.
 *
 * @public
 */
export interface ProviderGetAvailableToTradeParams {
  address: Address
  /** The market's opaque `Market.id` (not a display symbol). */
  marketId: string
}

/**
 * Read params for {@link PerpsProvider.getOrders}.
 *
 * @public
 */
export interface ProviderGetOrdersParams {
  address: Address
  statuses?: OrderStatus[]
  /** Optional opaque `Market.id` filter (not a display symbol). */
  marketId?: string
  /** Maximum items returned; provider defaults and caps apply. */
  limit?: number
  /** Opaque pagination cursor from the previous response. */
  cursor?: string
}

/**
 * Read params for {@link PerpsProvider.getOrder}.
 *
 * @public
 */
export interface ProviderGetOrderParams {
  address: Address
  /** Venue order id, opaque to the SDK. */
  id: string
}

/**
 * Read params for {@link PerpsProvider.getFills}.
 *
 * @public
 */
export interface ProviderGetFillsParams {
  address: Address
  /** Maximum items returned; provider defaults and caps apply. */
  limit?: number
  /** Opaque pagination cursor from the previous response. */
  cursor?: string
  /** Include fills at or after this Unix timestamp in milliseconds. */
  startTime?: number
  /** Include fills at or before this Unix timestamp in milliseconds. */
  endTime?: number
}

/**
 * Read params for {@link PerpsProvider.getActivity}.
 *
 * @public
 */
export interface ProviderGetActivityParams {
  address: Address
  /** Maximum items returned; provider defaults and caps apply. */
  limit?: number
  /** Opaque pagination cursor from the previous response. */
  cursor?: string
  /** Include activity at or after this Unix timestamp in milliseconds. */
  startTime?: number
  /** Include activity at or before this Unix timestamp in milliseconds. */
  endTime?: number
  /** Optional filter for activity types. */
  type?: ActivityType[]
}

/**
 * Read params for {@link PerpsProvider.getPortfolioHistory}.
 *
 * @public
 */
export interface ProviderGetPortfolioHistoryParams {
  address: Address
  range: PortfolioHistoryRange
  /** Valid bounds: the client checks them before the provider read. */
  bounds?: PortfolioHistoryBounds
}

/**
 * Read params for {@link PerpsProviderPlugin.getQuote}. `provider` is implicit
 * in the provider instance and so is not duplicated here.
 *
 * @public
 */
export interface ProviderGetQuoteParams {
  /** Human `displaySymbol`, resolved against this provider and `type`. */
  symbol: string
  /** Trade direction used to choose asks for buys or bids for sells. */
  side: QuoteSide
  /** USD notional to fill. */
  size: string
  /** Product family used to disambiguate spot and perpetual markets. */
  type: TradeType
}

/**
 * Listener invoked with each freshly computed {@link Quote} on a streaming
 * quote subscription.
 *
 * @public
 */
export type QuoteListener = (quote: Quote) => void

/**
 * Unbound provider plugin passed to {@link createPerpsClient}, modelled on
 * `@lifi/sdk`'s `SDKProvider`. Each provider is identified by `type` (the wire
 * key — `'hyperliquid'`, `'lighter'`, …) and implements the read-side surface
 * area for one DEX. Read methods are clientless — `(params, options?)`; the
 * runtime context they need is injected once via {@link bind} when
 * {@link createPerpsClient} calls {@link bindProvider}, and captured in the
 * factory's closure.
 *
 * Concrete implementations live in dedicated packages
 * (`@lifi/perps-sdk-provider-hyperliquid`, `@lifi/perps-sdk-provider-lighter`).
 * Consumers register providers up-front:
 *
 * ```ts
 * const client = createPerpsClient({
 *   apiKey: 'key',
 *   providers: [hyperliquidProvider(), lighterProvider()],
 * })
 * const account = await client.getProvider('hyperliquid')!.getAccount({ address })
 * ```
 *
 * Write-side actions (`createAction`, `executeAction`) remain on the core
 * client because they go through the LI.FI backend's generic action
 * pipeline — they are not per-provider plugin surface.
 *
 * @public
 */
export interface PerpsProviderPlugin {
  /**
   * Provider key, matching `Provider.key` from the backend's
   * `/providers` response (e.g. `'hyperliquid'`, `'lighter'`). Used to
   * look the provider up via {@link PerpsSDKClient.getProvider}.
   */
  readonly type: string

  /**
   * Non-choice setup actions that stage work only when the account needs
   * remediation (e.g. Hyperliquid's REVOKE_AGENT frees an agent slot only
   * when every named slot is taken). When such a step stages no actions,
   * `PerpsClient.checkSetup` omits it from `ProviderSetup.checklist` instead
   * of rendering it as satisfied. Choices are always rendered because they
   * are never staged. Omit when every setup step is unconditional.
   */
  readonly conditionalSetupActions?: readonly ActionType[]

  /**
   * Inject the runtime {@link PerpsSDKClient} into the plugin once, during
   * {@link createPerpsClient}. The plugin captures it (config, fetch, retry,
   * provider registry) in its factory closure so the clientless read methods
   * can resolve their runtime deps at call time. Called exactly once per
   * registered plugin by {@link bindProvider}.
   */
  bind(client: PerpsSDKClient): void

  getAccount(
    params: ProviderGetAccountParams,
    options?: SDKRequestOptions
  ): Promise<AccountResponse>

  /** Venue fee rates for the market, including any applicable referral discount. */
  getFeeTierForMarket?(
    params: ProviderGetFeeTierForMarketParams,
    options?: SDKRequestOptions
  ): Promise<FeeTier>

  /**
   * Whether a provider account exists for `params.address`. Each venue owns its
   * own existence signal: Hyperliquid probes `preTransferCheck.userExists` (an
   * account exists once it has been funded, paying the one-time creation fee),
   * whereas Lighter resolves it from its `getAccount` → `AccountNotFound`
   * semantics. Used by `PerpsClient.checkSetup` to gate the deposit-first flow,
   * except for a venue that opens the account in setup (SIWE or
   * `CREATE_ACCOUNT`), where `checkSetup` does not call it.
   */
  accountExists(
    params: ProviderAccountExistsParams,
    options?: SDKRequestOptions
  ): Promise<boolean>

  /**
   * The deposit flow this venue offers `params.address`, resolved from the
   * venue's own account and setup state — which collateral token a deposit must
   * land in, whether the address first needs the account-opening pipeline, and
   * whether venue setup gates naming a destination at all.
   *
   * Optional: a provider that cannot be funded through the SDK omits it, and
   * `PerpsClient.getDepositFlow` then resolves `undefined`.
   */
  getDepositFlow?(
    params: ProviderGetDepositFlowParams,
    options?: SDKRequestOptions
  ): Promise<DepositFlow>

  /**
   * Status of the deposit that `params.txHash` funded for `params.address`.
   * Resolves `undefined` when the venue has no record of the transaction yet,
   * and a caller treats that as not yet credited. Optional: a provider that
   * cannot report a deposit status omits it.
   *
   * @throws {PerpsError} `SetupRequired` when the venue needs a credential for
   *   the read and none is stored.
   */
  getDepositStatus?(
    params: ProviderGetDepositStatusParams,
    options?: SDKRequestOptions
  ): Promise<DepositStatus | undefined>

  /**
   * The withdrawal flow this venue offers `params.address`, resolved from the
   * venue's own account and setup state — the destination a withdrawal goes
   * to, or the venue setup that must come first.
   *
   * Optional: a provider without a gated withdrawal destination omits it, and
   * `PerpsClient.getWithdrawFlow` then resolves `undefined`.
   */
  getWithdrawFlow?(
    params: ProviderGetWithdrawFlowParams,
    options?: SDKRequestOptions
  ): Promise<WithdrawFlow>

  /**
   * The `(asset, category)` pairs `params.address` currently has something to
   * withdraw from, keyed by provider-native asset id. Only the venue knows how
   * its balance payload splits across categories, so the split is owned here; the
   * per-asset venue minimum is applied by `PerpsClient.getWithdrawableBalances`,
   * which holds the core asset registry.
   *
   * Optional: a provider whose withdrawals are not a per-category selection
   * omits it, and `PerpsClient.getWithdrawableBalances` then resolves
   * `undefined`.
   */
  getWithdrawableBalances?(
    params: ProviderGetWithdrawableBalancesParams,
    options?: SDKRequestOptions
  ): Promise<ProviderWithdrawableBalance[]>

  /**
   * The withdrawal types `params.address` can choose per withdrawable holding,
   * each with its cap and the `withdrawalOptions` to send with it.
   *
   * Optional: a provider with one withdrawal type omits it, and
   * `PerpsClient.getWithdrawalTypes` then resolves `undefined`.
   */
  getWithdrawalTypes?(
    params: ProviderGetWithdrawalTypesParams,
    options?: SDKRequestOptions
  ): Promise<WithdrawalSourceTypes[]>

  getPositions(
    params: ProviderGetPositionsParams,
    options?: SDKRequestOptions
  ): Promise<PositionsResponse>

  /** Calculate position ROE as a percentage without I/O; omit it for unusable inputs. */
  calculateRoe(position: Position): DecimalString | undefined

  /** Recalculate mark-dependent position fields under the venue's financial rules, without I/O. */
  remarkPosition(position: Position, markPrice: DecimalString): Position

  /**
   * Return the margin mode and leverage for the account's next order on a perps market.
   * Set `isDefault` to `true` only if the venue stores no setting for this account and market.
   * In that case, return the market defaults. A stored setting can match the defaults.
   *
   * @throws {PerpsError} `ValidationError` for a spot market; any other
   *   `PerpsError` when the venue read fails or carries no usable value.
   */
  getMarketSettings(
    params: ProviderGetMarketSettingsParams,
    options?: SDKRequestOptions
  ): Promise<MarketSettings>

  /** Compare a requested leverage with the venue setting, without I/O.
   * `requestedInitialMarginFractionBps` is the exact native source that the
   * request carried, when the caller sent one; a venue that stores an IMF
   * compares it instead of encoding `requested`.
   * Throw `ValidationError` for unusable or unsupported values or missing required source data. */
  isLeverageEqual(
    requested: DecimalString,
    reported: MarketSettings,
    requestedInitialMarginFractionBps?: DecimalString
  ): boolean

  /**
   * The amounts the account can still buy and sell on one market, in that
   * market's margin asset. Optional because venues expose this unevenly:
   * Hyperliquid (`activeAssetData`) and Ondo (`max_order_size`) read it
   * directly, other venues publish only an account-scoped figure. `undefined`
   * means the venue has nothing to read for this market, and the caller falls
   * back to the account summary.
   */
  getAvailableToTrade?(
    params: ProviderGetAvailableToTradeParams,
    options?: SDKRequestOptions
  ): Promise<AvailableToTrade | undefined>

  /**
   * Current cross-margin health of the account. Optional because each venue
   * calculates it differently. `undefined` means the venue gives no health for
   * the account in its current mode.
   */
  getMarginHealth?(
    params: ProviderGetMarginHealthParams,
    options?: SDKRequestOptions
  ): Promise<MarginHealth | undefined>

  getOrders(
    params: ProviderGetOrdersParams,
    options?: SDKRequestOptions
  ): Promise<OrdersResponse>

  getOrder(
    params: ProviderGetOrderParams,
    options?: SDKRequestOptions
  ): Promise<Order>

  getFills(
    params: ProviderGetFillsParams,
    options?: SDKRequestOptions
  ): Promise<FillsResponse>

  getActivity(
    params: ProviderGetActivityParams,
    options?: SDKRequestOptions
  ): Promise<ActivitiesResponse>

  /**
   * Read the account's portfolio value and cumulative PnL over
   * `params.range`, oldest point first, directly from the venue.
   */
  getPortfolioHistory?(
    params: ProviderGetPortfolioHistoryParams,
    options?: SDKRequestOptions
  ): Promise<PortfolioHistoryResponse>

  /**
   * Produce a one-shot fill {@link Quote} for `params.symbol` at `params.size`
   * USD notional on this venue. The provider resolves the symbol against its
   * own markets (matching `baseAsset.displaySymbol`, scoped by `params.type`),
   * walks its orderbook for the VWAP fill, and applies its public base fee
   * tier. Throws when no market matches the symbol+type.
   */
  getQuote(
    params: ProviderGetQuoteParams,
    options?: SDKRequestOptions
  ): Promise<Quote>

  /**
   * Roll an already-fetched {@link AccountResponse} (plus its positions) up
   * into an {@link AccountSummary}. Owned by the provider because the
   * margin/PnL content of the collateral rows is venue-specific: Hyperliquid
   * branches on its abstraction mode (in `disabled`/`dexAbstraction` the
   * venue rows are total equity — locked margin and unrealized PnL included;
   * in `unifiedAccount`/`portfolioMargin` spot holds the whole account),
   * whereas Lighter has a single flat collateral model. Pure — does no I/O.
   */
  getAccountSummary(
    account: AccountResponse,
    positions: Position[]
  ): AccountSummary

  /**
   * Snap an order price onto the venue's tick grid for `market`, rounding
   * half-up. This is the canonical, provider-correct price surface — venue
   * tick rules differ per provider, so provider-agnostic consumers must route
   * every order price through the market's own provider instead of applying
   * one venue's rules to another's markets. Pure — does no I/O.
   *
   * Takes and gives a {@link DecimalString}. Never pass a `number`: above 15
   * significant digits the value has already lost digits by the time it
   * arrives.
   *
   * @returns The price as a wire-ready decimal string, trailing zeros
   *   stripped.
   * @throws {PerpsError} `ValidationError` when `market` lacks the tick
   *   metadata the venue's rules need (e.g. `Market.priceDecimals` absent).
   */
  snapOrderPrice(market: Market, price: DecimalString): DecimalString

  /**
   * Snap an order size onto the venue's lot grid for `market`, truncating
   * toward zero (never rounding up) so the snapped size cannot exceed the
   * user's intended size or available balance. Pure — does no I/O.
   *
   * Takes and gives a {@link DecimalString}. Never pass a `number`: above 15
   * significant digits the value has already lost digits by the time it
   * arrives.
   *
   * @param size - Size in base-asset units as a non-negative magnitude.
   * @returns The size as a wire-ready decimal string, trailing zeros
   *   stripped.
   */
  snapOrderSize(market: Market, size: DecimalString): DecimalString

  /**
   * Estimate the liquidation price of the position that the order leaves on
   * `market` using the venue's margin model: a new position, or the blend of
   * the order into `params.position`. A preview helper — for existing
   * positions, prefer `Position.liquidationPrice` from the venue. Pure —
   * does no I/O.
   *
   * @returns The estimated liquidation price, or `undefined` when `market`
   *   lacks the margin metadata the model needs, `leverage` leaves no
   *   margin above the maintenance requirement, or the venue model cannot
   *   give a correct price for the margin mode and position, such as a cross
   *   position whose liquidation depends on the whole account.
   * @throws {PerpsError} `ValidationError` when an input does not match the
   *   decimal pattern or is degenerate, such as a zero leverage or a
   *   `position` without a `size`.
   */
  estimateLiquidationPrice(
    market: PerpsMarket,
    params: LiquidationEstimateParams
  ): string | undefined

  /**
   * Margin that can be removed from `position` under the venue margin rules,
   * as an exact decimal string rounded down to the venue amount increment.
   * Pure — each provider reads its own venue meaning of `Position.marginUsed`.
   *
   * @returns `undefined` when the position has no individual margin
   *   adjustment (for example a cross position or a cross-only venue), and
   *   `'0'` when the venue accepts no margin removal for it.
   * @throws {PerpsError} `ValidationError` when a `Position` decimal that the
   *   venue formula reads is malformed.
   */
  positionRemovableMargin(position: Position): DecimalString | undefined

  /**
   * Project a typed {@link AccountConfig} against the provider's `setup`
   * descriptors into `AccountConfigSetting[]`. Used by
   * `PerpsClient.getAccount` to attach a `settings` array to the response —
   * one entry per descriptor, in `setup` order. Every choice descriptor
   * (`options` is not `null`) carries a boolean `satisfied`, because
   * `PerpsClient.checkSetup` reads a choice's satisfied state and `selected`
   * option from this projection alone.
   *
   * Implementations receive the union-typed `AccountConfig` and narrow on
   * `config.provider` themselves; the dispatcher in `PerpsClient` does not
   * narrow before calling.
   */
  projectConfig(
    config: AccountConfig,
    setup: SetupAction[]
  ): AccountConfigSetting[]

  /**
   * Per-setup-action params the SDK should inject into `createAction` calls
   * when staging the provider setup. Used for plugin-side state the backend
   * needs to make a correct idempotency decision (e.g. Lighter's known local
   * API public key). Returns an empty object when the plugin has no params
   * to contribute for the action. A choice option runs with its bound params
   * alone and never reads these. Optional — providers without local state
   * can omit it entirely.
   */
  resolveSetupParams?(
    action: ActionType,
    address: Address
  ): Promise<Record<string, unknown>>

  /**
   * Contribute the signer-bearing wire fields for an action — the plugin owns
   * signer identity (WHO signs), so core asks the plugin rather than resolving
   * a `signerAddress` itself. The descriptor's `signer` is forwarded so the
   * plugin can branch on signer role: a provider that signs on the user's
   * behalf with a session keypair (Hyperliquid's agent) resolves — provisioning
   * one if needed — and returns the agent address as `signerAddress`; for
   * `APPROVE_AGENT` (user-signed) it returns the agent address only as the
   * `agentAddress` param. The agent address must be known pre-build so the
   * backend builds the right typed data, so core calls this before
   * `createAction` and threads the same result into `executeAction`.
   * The caller's `params` are forwarded so a plugin can contribute a venue
   * encoding of a caller value (Lighter's `initialMarginFractionBps`). A setup
   * step runs with the backend-staged params and forwards none.
   *
   * Optional: providers that sign as the user or with a non-EVM session
   * credential and contribute no params omit it — core then sends no
   * `signerAddress` and no injected params.
   */
  resolveActionRequest?(
    action: ActionType,
    address: Address,
    signer: PerpsSigner,
    params?: ActionParamsMap[ActionType]
  ): Promise<ActionSignerContribution>

  /**
   * Check the complete staged batch before any group switches chains or signs.
   * A backend-staged setup step has no caller request.
   * If the plugin omits this hook, the client delegates signing without this check.
   */
  validateActionSteps?(
    steps: readonly ActionStep[],
    address: Address,
    request?: ActionValidationRequest
  ): void | Promise<void>

  /**
   * Sign a batch of unsigned {@link ActionStep}s belonging to one
   * `SigningMethod` arm. Returns the matching {@link SignedActionStep}s in
   * the same order — the core `PerpsClient.execute` then forwards them to
   * `/executeAction`.
   *
   * Optional: providers that do not implement write actions (read-only
   * plugins) may omit it. `PerpsClient.execute` throws `PerpsErrorCode.SDKError`
   * when an action requires a delegated signing method but the resolved
   * provider has no `signActions`.
   *
   * `method` mirrors the descriptor's `signingMethod`. The plugin owns every
   * arm, branching on the descriptor's `signer` internally: the EIP712 arm
   * signs with the user's wallet (read from `ctx.userWallet`) or the provider's
   * session keypair (Hyperliquid's agent), and `WASM_BLOB` / `EVM_TX` sign with
   * the provider's local credential (Lighter).
   */
  signActions?(
    method: SigningMethod,
    steps: ActionStep[],
    address: Address,
    ctx?: SignActionsContext
  ): Promise<SignActionsResult>

  /**
   * Observe the execution report of each `execute` call: the results of the
   * steps the plugin executed while signing, then the `/executeAction`
   * results. Lets a provider react to structured statuses — e.g. evicting a
   * locally stored credential the venue refused. Resolve to `'retry'` to have
   * core create, sign and execute the action once more; core retries at most
   * once per `execute`, and only when every result is `Failed`.
   */
  onExecuteResults?(
    address: Address,
    results: ActionResult[]
  ): Promise<'retry' | void>

  /**
   * Resolve a venue transaction hash to a block-explorer URL. Core calls it for
   * every `/executeAction` result the backend returned a `txHash` on, so the
   * explorer target stays provider-owned.
   *
   * Optional: a venue with no explorer (Ondo settles offchain) omits it, and
   * results then carry the hash alone. May also return `undefined` for an
   * instance whose explorer is not configured.
   */
  resolveExplorerLink?(txHash: string): string | undefined
}

/**
 * Runtime provider returned by {@link PerpsSDKClient.getProvider} and
 * {@link requireProvider}: a {@link PerpsProviderPlugin} that has been bound to
 * its client via {@link bindProvider}. The read methods are already clientless
 * on the plugin (`getX(params, options?)`); binding only drops the one-shot
 * {@link PerpsProviderPlugin.bind} hook so consumers cannot re-bind a live
 * provider.
 *
 * @public
 */
export type PerpsProvider = Omit<PerpsProviderPlugin, 'bind'>
