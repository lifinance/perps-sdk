import type {
  AccountConfigSetting,
  AccountResponse,
  ActionAnalytics,
  CancelTwapOrderParams as ActionCancelTwapOrderParams,
  CreateReferralCodeParams as ActionCreateReferralCodeParams,
  ActionParamsMap,
  PlaceTwapOrderParams as ActionPlaceTwapOrderParams,
  ActionResult,
  ActionStep,
  ActionType,
  DecimalString,
  ExecuteActionResponse,
  MarketRef,
  MetaActionType,
  ModifyOrderInput,
  OnboardParams,
  Order,
  OrderSide,
  OrderType,
  PerpsErrorCode,
  PortfolioHistoryBounds,
  PortfolioHistoryRange,
  Position,
  SetupAction,
  SetupOption,
  TimeInForce,
  TriggerOrderInput,
  WithdrawalParams,
} from '@lifi/perps-types'
import type { Route } from '@lifi/sdk'
import type { Account, Address, WalletClient } from 'viem'
import type { StorageAdapter } from '../storage/types.js'
import type { RetryConfig } from '../transport/retryPolicy.js'
import type { RequestInterceptor, SwitchChainHook } from './config.js'
import type { DepositSource } from './deposit.js'
import type { DepositRunState } from './depositRun.js'
import type { PerpsProviderPlugin } from './provider.js'

/**
 * Configuration for {@link createPerpsClient}.
 *
 * @public
 */
export interface PerpsConfig {
  /**
   * Optional integrator assertion. Sent as `x-lifi-integrator` only when
   * `apiKey` is non-empty. The backend rejects an integrator that disagrees
   * with the key.
   */
  integrator?: string
  /**
   * Optional LI.FI API key. The production host `https://li.quest/v1/perps`
   * accepts anonymous requests, so a key is not required there. The
   * `develop.li.quest` and `staging.li.quest` hosts require a key. Get one at
   * https://portal.li.fi/.
   */
  apiKey?: string
  /** Perps API base URL; defaults to {@link DEFAULT_API_URL}. */
  apiUrl?: string
  /** Hook that can rewrite URL/request options before transport. */
  requestInterceptor?: RequestInterceptor
  /**
   * Provider plugins, one per DEX. Bound to the client at construction and
   * looked up at runtime as bound {@link PerpsProvider}s via
   * `client.getProvider(key)`. Modelled on `@lifi/sdk`'s
   * `providers: SDKProvider[]`.
   */
  providers?: PerpsProviderPlugin[]
  /**
   * The end-user's wallet, used whenever an action's descriptor names
   * `PerpsSigner.USER` as its `signer`. Accepts any viem-compatible WalletClient:
   *   - Browser wallet: wagmi's useWalletClient() result
   *   - Private key:    createWalletClient({ account: privateKeyToAccount('0x...'), transport: http() })
   *   - Mnemonic:       createWalletClient({ account: mnemonicToAccount('word1 ...'), transport: http() })
   */
  userWallet?: WalletClient<any, any, Account>
  /**
   * Retry behaviour for HTTP requests. Pass `false` to disable retries
   * everywhere (single-shot — useful when wrapping with TanStack Query or
   * similar consumer-side retry). Pass a flat {@link RetryPolicy} to apply
   * one policy across providers, or a per-provider object keyed by provider
   * type (`'lifi'`, `'hyperliquid'`, `'lighter'`) with an optional `default`
   * fallback. Per-provider built-in defaults apply when omitted.
   */
  retry?: RetryConfig
  /**
   * Replace the global `fetch` used by the SDK and provider HTTP clients —
   * for instrumentation, custom proxying, or test injection. Does not affect
   * retry policy.
   */
  fetch?: typeof fetch
}

/**
 * Options for PerpsClient constructor.
 *
 * @public
 */
export interface PerpsClientOptions {
  /**
   * Optional integrator assertion. Sent as `x-lifi-integrator` only when
   * `apiKey` is non-empty. The backend rejects an integrator that disagrees
   * with the key.
   */
  integrator?: string
  /**
   * Optional LI.FI API key. The production host `https://li.quest/v1/perps`
   * accepts anonymous requests, so a key is not required there. The
   * `develop.li.quest` and `staging.li.quest` hosts require a key. Get one at
   * https://portal.li.fi/.
   */
  apiKey?: string
  /** Perps API base URL; defaults to {@link DEFAULT_API_URL}. */
  apiUrl?: string
  /** Provider plugins; see {@link PerpsConfig.providers}. */
  providers?: PerpsProviderPlugin[]
  /**
   * Hook invoked before a USER-signed EIP-712 action is signed, to switch the
   * user's wallet to the action's target chain. Also settable at runtime via
   * `setSwitchChain`.
   */
  switchChain?: SwitchChainHook
  /**
   * Holds the state of a deposit run that is not `credited` or `failed`, so
   * `getPendingDeposit` and `resumeDeposit` can continue it. Defaults to the
   * encrypted `localStorageAdapter`.
   */
  storage?: StorageAdapter
}

/**
 * Event that {@link PerpsClient.onSetupStale} sends when a venue refuses a
 * write because the trading credential is not valid. The cached `checkSetup`
 * result of `provider` and `address` is then out of date.
 *
 * @public
 */
export interface SetupStaleEvent {
  provider: string
  address: Address
  /** The action that the write asked the client to run. */
  action: ActionType
  /** A code in `SETUP_STALE_ERROR_CODES`. */
  errorCode: PerpsErrorCode
}

/**
 * Listener for {@link SetupStaleEvent}. The client does not wait for the
 * listener. It logs a warning if the listener throws or returns a rejection.
 *
 * @public
 */
export type SetupStaleListener = (event: SetupStaleEvent) => void

/**
 * Parameters for the internal `buildProviderSetup` helper that materialises
 * typed-data envelopes for the setup descriptors.
 *
 * @public
 */
export interface BuildProviderSetupParams {
  provider: string
  address: Address
}

/**
 * Parameters for placing an order.
 *
 * @public
 */
export interface PlaceOrderParams {
  provider: string
  address: Address
  /** Opaque provider market reference. */
  market: MarketRef
  side: OrderSide
  type: Exclude<OrderType, OrderType.TWAP>
  /** Base-asset size as a decimal wire string. */
  size: DecimalString
  /**
   * Price as a decimal wire string; required by limit-style orders.
   * On a `MARKET` order, Hyperliquid and Lighter use it as the worst fill
   * price. Ondo ignores it and sends no price to the venue.
   */
  price: DecimalString
  /** Whether the order may only reduce an existing position. */
  reduceOnly?: boolean
  /** Time-in-force policy; provider defaults apply when omitted. */
  timeInForce?: TimeInForce
  /** Optional Unix timestamp or provider wire expiry string. */
  expiresAt?: string
  takeProfit?: TriggerOrderInput
  stopLoss?: TriggerOrderInput
}

/**
 * Sends `ActionType.PLACE_TRIGGER_ORDER` with
 * `{ market, side, takeProfit?, stopLoss? }`.
 *
 * @public
 */
export interface PlaceTriggerOrderParams {
  provider: string
  address: Address
  /** Opaque provider market reference. */
  market: MarketRef
  side: OrderSide
  takeProfit?: TriggerOrderInput
  stopLoss?: TriggerOrderInput
}

/**
 * Client parameters for placing a TWAP order.
 *
 * @public
 */
export interface PlaceTwapOrderParams extends ActionPlaceTwapOrderParams {
  provider: string
  address: Address
}

/**
 * Client parameters for cancelling a running TWAP order.
 *
 * @public
 */
export interface CancelTwapOrderParams extends ActionCancelTwapOrderParams {
  provider: string
  address: Address
}

/**
 * Parameters for withdrawing funds.
 *
 * @public
 */
export interface WithdrawParams {
  provider: string
  address: Address
  /** Provider-specific withdrawal payload, including amount/destination. */
  withdrawal: WithdrawalParams
}

/**
 * Options of the {@link PerpsClient} action methods. They are not action
 * parameters, so `createAction` never receives them.
 *
 * @public
 */
export interface ActionOptions {
  analytics?: ActionAnalytics
}

/**
 * Parameters for {@link PerpsClient.sendAsset}. The send-asset fields are held
 * flat (not nested) to avoid colliding with `@lifi/perps-types`'
 * `SendAssetParams`, which types the underlying action payload.
 *
 * @public
 */
export interface SendAssetActionParams {
  provider: string
  address: Address
  /** Canonical `Asset.id` (Hyperliquid spot uses the token index as a string); never a display symbol. */
  collateral: string
  /** Source DEX/account identifier understood by the provider. */
  sourceDex: string
  /** Destination DEX/account identifier understood by the provider. */
  destinationDex: string
  /** Transfer amount as a provider-compatible decimal wire string. */
  amount: DecimalString
}

/**
 * Parameters for canceling orders.
 *
 * @public
 */
export interface CancelOrdersParams {
  provider: string
  address: Address
  /** Venue order ids. Market-scoped venues such as Lighter also accept `"<market_id>:<order_id>"`. */
  ids: string[]
  /** Market context for per-market order ids; use the order's opaque `market.id`. */
  assetId?: string
}

/**
 * Parameters for modifying orders.
 *
 * @public
 */
export interface ModifyOrdersParams {
  provider: string
  address: Address
  /** Provider-specific order modifications. */
  modifications: ModifyOrderInput[]
  /** Market context for per-market order ids; use the order's opaque `market.id`. */
  assetId?: string
}

/**
 * Parameters for {@link PerpsClient.updatePositionTpSl}: the complete desired
 * take-profit and stop-loss state of an open position.
 *
 * @public
 */
export interface UpdatePositionTpSlParams {
  provider: string
  address: Address
  position: Position
  /** The account's working orders, as `getOrders` returns them. */
  orders: Order[]
  /** The desired take-profit leg, or `null` to remove it. */
  takeProfit: TriggerOrderInput | null
  /** The desired stop-loss leg, or `null` to remove it. */
  stopLoss: TriggerOrderInput | null
}

/**
 * Outcome of {@link PerpsClient.updatePositionTpSl}:
 * - `unchanged`: the desired state matches the open orders, so nothing was sent.
 * - `applied`: the venue took every action.
 * - `partial`: the venue took some actions and refused a later one.
 * - `failed`: the venue took no action.
 * - `indeterminate`: the venue may have taken an action; read the orders again.
 *
 * @public
 */
export type PositionTpSlUpdateStatus =
  | 'unchanged'
  | 'applied'
  | 'partial'
  | 'failed'
  | 'indeterminate'

/**
 * Result of {@link PerpsClient.updatePositionTpSl}. `results` holds every
 * action result in send order.
 *
 * @public
 */
export interface UpdatePositionTpSlResponse extends ExecuteActionResponse {
  status: PositionTpSlUpdateStatus
  /** The result that stopped the update. Absent when it succeeded, or when the venue answered with no result. */
  failure?: ActionResult
}

/**
 * Parameters for {@link PerpsClient.checkSetup}.
 *
 * @public
 */
export interface GetSetupParams {
  provider: string
  address: Address
}

/**
 * Parameters for {@link PerpsClient.getDepositFlow}.
 *
 * @public
 */
export interface GetDepositFlowParams {
  provider: string
  address: Address
}

/**
 * Parameters for {@link PerpsClient.planDeposit}.
 *
 * @public
 */
export interface PlanDepositParams {
  provider: string
  address: Address
  source: DepositSource
  /**
   * A LI.FI route from `source` to the deposit destination, for the
   * `lifiSwap` or `fundingSwap` step. Omit it to take the recommended route.
   * A plan without such a step ignores it.
   */
  route?: Route
}

/**
 * Options for {@link PerpsClient.executeDeposit} and
 * {@link PerpsClient.resumeDeposit}.
 *
 * @public
 */
export interface ExecuteDepositOptions {
  /** Receives the run state after each change. */
  onUpdate?: (state: DepositRunState) => void
  /** Stops the run and its polling. The saved state is kept. */
  signal?: AbortSignal
}

/**
 * Parameters for {@link PerpsClient.getPendingDeposit}.
 *
 * @public
 */
export interface GetPendingDepositParams {
  provider: string
  address: Address
}

/**
 * Parameters for {@link PerpsClient.getDepositStatus}.
 *
 * @public
 */
export interface GetDepositStatusParams {
  provider: string
  address: Address
  /** Chain of the source-chain transaction `txHash`. */
  chainId: number
  /** Source-chain transaction that funded the deposit. */
  txHash: string
}

/**
 * Parameters for {@link PerpsClient.getMarginHealth}.
 *
 * @public
 */
export interface GetMarginHealthParams {
  provider: string
  address: Address
  /** The `Balance.categoryId` of the cross pool, for a venue with one cross pool per category. */
  categoryId?: string
}

/**
 * Parameters for {@link PerpsClient.getWithdrawFlow}.
 *
 * @public
 */
export interface GetWithdrawFlowParams {
  provider: string
  address: Address
}

/**
 * Parameters for {@link PerpsClient.getWithdrawableBalances}.
 *
 * @public
 */
export interface GetWithdrawableBalancesParams {
  provider: string
  address: Address
}

/**
 * Parameters for {@link PerpsClient.getWithdrawalTypes}.
 *
 * @public
 */
export interface GetWithdrawalTypesParams {
  provider: string
  address: Address
}

/**
 * Parameters for {@link PerpsClient.getPortfolioHistory}.
 *
 * @public
 */
export interface GetPortfolioHistoryParams {
  provider: string
  address: Address
  range: PortfolioHistoryRange
  /**
   * Cut the read to `start` through `end` and ask for the opening sample at
   * or before `start`. Absent bounds keep the preset `range` read.
   */
  bounds?: PortfolioHistoryBounds
}

/**
 * One entry on {@link ProviderSetup.checklist}: a user-facing setup
 * descriptor plus its satisfied state for the queried account.
 *
 * @public
 */
export interface SetupChecklistItem {
  /** The `Provider.setup` descriptor for this step. */
  descriptor: SetupAction
  /** Whether the step is already satisfied for this account. */
  satisfied: boolean
  /**
   * For a choice step, the option whose bound params match the projected
   * account value. `null` when none matches or the step is not a choice.
   */
  selected: SetupOption | null
  /**
   * For a choice step, the account's current value as the venue names it
   * (the raw projected value, e.g. `standard` or `dexAbstraction`), even when
   * no option binds it. `null` when the venue reports none or the value is
   * unreadable, and always `null` for a non-choice step.
   */
  currentValue: string | null
}

/**
 * Result from {@link PerpsClient.checkSetup}.
 *
 * Reports the unsatisfied entries on `Provider.setup` for the queried account
 * as a flat list — each `ActionStep` is self-describing (its action keys back
 * to the provider's `setup` descriptor, which declares the step's signer and
 * scheme), so no signer-role partition is exposed here.
 *
 * A non-choice step with `signer: SDK` is NEVER included here — the SDK
 * drains it itself. A choice step is listed on `checklist` but never staged or
 * executed: the user picks an option through
 * `PerpsClient.executeProviderOption`.
 *
 * @public
 */
export interface ProviderSetup {
  /**
   * Whether a provider account exists at all. `false` for a brand-new address
   * whose account has not yet been funded (Hyperliquid accounts are created by
   * their first deposit). When `false`, `setup` is empty and `isReady` is
   * `false` — the consumer prompts the deposit flow before any setup steps.
   * Always `true` for a venue that opens the account in setup (a SIWE step, or
   * a `CREATE_ACCOUNT` step as on Extended): `setup` then stages the opening.
   */
  accountExists: boolean
  /** Unsatisfied setup steps, ordered by descriptor `sequence`. */
  setup: ActionStep[]
  /**
   * `true` only when nothing is staged and every choice on `checklist` is
   * satisfied: the account is ready to trade.
   */
  isReady: boolean
  /**
   * The renderable onboarding list: every choice step and every `USER`-signed
   * setup step with its satisfied state, ordered by `sequence`. SDK-drained
   * steps and conditional steps that staged no work for this account (see
   * `PerpsProviderPlugin.conditionalSetupActions`) are omitted. Consumers
   * render this list directly instead of joining `Provider.setup` metadata
   * with the staged `setup` steps.
   */
  checklist: SetupChecklistItem[]
}

/**
 * Result envelope returned by {@link PerpsClient.getAccount} — wraps the
 * backend's `AccountResponse` with a single SDK-projected `settings` array.
 *
 * `settings` contains exactly one `AccountConfigSetting` per descriptor on
 * `Provider.setup`, in that order. Index the projection by
 * `setting.type === descriptor.type` and read `setting.values[i].value` for
 * each `Param` the descriptor declared.
 *
 * @public
 */
export interface GetAccountResult extends AccountResponse {
  /** SDK-projected current state of every `Provider.setup` descriptor. */
  settings: AccountConfigSetting[]
}

/**
 * Parameters for {@link PerpsClient.submitOnboarding}.
 *
 * @public
 */
export interface SubmitOnboardingParams extends OnboardParams {
  address: Address
}

/**
 * Parameters for {@link PerpsClient.createReferralCode}.
 *
 * @public
 */
export interface CreateReferralCodeActionParams
  extends ActionCreateReferralCodeParams {
  address: Address
}

/**
 * Parameters for {@link PerpsClient.executeMetaAction}.
 *
 * @public
 */
export interface ExecuteMetaActionParams<T extends MetaActionType> {
  address: Address
  action: T
  params: ActionParamsMap[T]
}
