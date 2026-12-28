import type {
  AccountConfigSetting,
  AccountResponse,
  AccountSummary,
  ActionAnalytics,
  ActionParamsMap,
  ActionResult,
  ActionStep,
  Asset,
  AvailableToTrade,
  CreateActionResponse,
  DecimalString,
  DepositStatus,
  Eip712ActionStep,
  ExecuteActionResponse,
  FeeTier,
  MarginHealth,
  MarketRef,
  MarketSettings,
  MetaActionType,
  Order,
  OrdersResponse,
  PerpsTypedData,
  PortfolioHistoryResponse,
  Position,
  Provider,
  ProviderAction,
  SetupAction,
  SetupOption,
  SignedActionStep,
  TypedDataParameter,
} from '@lifi/perps-types'
import {
  ActionRelay,
  ActionType,
  acceptTermsTypeFields,
  createReferralCodeTypeFields,
  META_PROVIDER,
  onboardTypeFields,
  PerpsErrorCode,
  PerpsSigner,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import type { SDKClient } from '@lifi/sdk'
import { type Address, isAddress, isAddressEqual, maxUint256 } from 'viem'
import { isDecimalStringGreaterThan } from '../decimal/compare.js'
import { unknownToDecimalString } from '../decimal/parse.js'
import { PerpsError } from '../errors/PerpsError.js'
import {
  PerpsExecutionError,
  rethrowWithKnownResults,
} from '../errors/PerpsExecutionError.js'
import { getAssetRegistry, toAssetDisplay } from '../registry/assetRegistry.js'
import { getMarketRegistry } from '../registry/marketRegistry.js'
import { createAction } from '../services/createAction.js'
import { executeAction } from '../services/executeAction.js'
import { getAccount as fetchAccount } from '../services/getAccount.js'
import { LIFI_API_URL } from '../services/getGasRecommendation.js'
import {
  getOrder as fetchOrder,
  type GetOrderParams,
} from '../services/getOrder.js'
import {
  getOrders as fetchOrders,
  type GetOrdersParams,
} from '../services/getOrders.js'
import { getProviders } from '../services/getProviders.js'
import { localStorageAdapter } from '../storage/encryptedStorage.js'
import type { StorageAdapter } from '../storage/types.js'
import type {
  ActionOptions,
  BuildProviderSetupParams,
  CancelOrdersParams,
  CancelTwapOrderParams,
  CreateReferralCodeActionParams,
  ExecuteDepositOptions,
  ExecuteMetaActionParams,
  GetAccountResult,
  GetDepositFlowParams,
  GetDepositStatusParams,
  GetMarginHealthParams,
  GetPendingDepositParams,
  GetPortfolioHistoryParams,
  GetSetupParams,
  GetWithdrawableBalancesParams,
  GetWithdrawalTypesParams,
  GetWithdrawFlowParams,
  ModifyOrdersParams,
  PerpsClientOptions,
  PlaceOrderParams,
  PlaceTriggerOrderParams,
  PlaceTwapOrderParams,
  PlanDepositParams,
  ProviderSetup,
  SendAssetActionParams,
  SetupChecklistItem,
  SetupStaleListener,
  SubmitOnboardingParams,
  UpdatePositionTpSlParams,
  UpdatePositionTpSlResponse,
  WithdrawParams,
} from '../types/api.js'
import type {
  PerpsClientSigner,
  SDKRequestOptions,
  SwitchChainHook,
} from '../types/config.js'
import type {
  DepositFlow,
  DepositPlan,
  DepositPlanReady,
} from '../types/deposit.js'
import type { DepositRunState } from '../types/depositRun.js'
import type {
  ActionSignerContribution,
  ActionValidationRequest,
  PerpsProvider,
  PerpsSDKClient,
  SignActionProgress,
  SignActionsContext,
  SignActionsResult,
} from '../types/provider.js'
import type {
  WithdrawableBalance,
  WithdrawalSourceTypes,
  WithdrawFlow,
} from '../types/withdrawal.js'
import {
  isSubmittedOrAccepted,
  sentBeforeExecuteResults,
} from '../utils/actionResult.js'
import { isUserFacingSetupStep } from '../utils/setupActions.js'
import { signTypedDataWithSigner } from '../utils/signTypedData.js'
import {
  switchSigningChain,
  userEip712TargetChainId,
} from '../utils/switchChain.js'
import { createPerpsClient } from './createPerpsClient.js'
import {
  buildDepositRunState,
  buildDepositRunStorageKey,
  readPendingDeposit,
} from './depositRunRecord.js'
import { requireProvider as resolveProvider } from './requireProvider.js'
import {
  buildPositionTpSlPlan,
  runPositionTpSlPlan,
} from './updatePositionTpSl.js'

/** LI.FI integrator of a client built without an `integrator`. */
const DEFAULT_LIFI_INTEGRATOR = 'perps-sdk'

/** Absent `sequence` sorts last, so an unordered step gates nothing. */
function sequenceOf(descriptor: ProviderAction): number {
  return descriptor.sequence ?? Number.MAX_SAFE_INTEGER
}

const SIGNERS: ReadonlySet<string> = new Set(Object.values(PerpsSigner))
const RELAYS: ReadonlySet<string> = new Set(Object.values(ActionRelay))

const META_ACTION_DOMAIN = { name: 'LIFI Perps', version: '1', chainId: 1 }
const META_ACTION_TYPES = {
  [ActionType.META_ONBOARD]: {
    primaryType: 'Onboard',
    fields: onboardTypeFields,
  },
  [ActionType.META_ACCEPT_TERMS]: {
    primaryType: 'AcceptTerms',
    fields: acceptTermsTypeFields,
  },
  [ActionType.META_CREATE_REFERRAL_CODE]: {
    primaryType: 'CreateReferralCode',
    fields: createReferralCodeTypeFields,
  },
} satisfies Record<
  MetaActionType,
  { primaryType: string; fields: readonly TypedDataParameter[] }
>

function isMetaActionField(
  field: TypedDataParameter,
  value: unknown,
  address: Address
): boolean {
  switch (field.type) {
    case 'address':
      return (
        typeof value === 'string' &&
        isAddress(value) &&
        isAddress(address, { strict: false }) &&
        isAddressEqual(value, address)
      )
    case 'string':
      return typeof value === 'string'
    case 'uint256':
      return field.name === 'nonce'
        ? typeof value === 'string' &&
            value.length > 0 &&
            value.length <= 78 &&
            !/\D/.test(value) &&
            BigInt(value) <= maxUint256
        : typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
    default:
      return false
  }
}

function validateMetaActionTypedData(
  step: Eip712ActionStep,
  action: MetaActionType,
  address: Address
): PerpsTypedData {
  const typedData = step.typedData
  const { primaryType, fields } = META_ACTION_TYPES[action]
  const domain = typedData?.domain
  if (
    step.action !== action ||
    !domain ||
    domain.name !== META_ACTION_DOMAIN.name ||
    domain.version !== META_ACTION_DOMAIN.version ||
    domain.chainId !== META_ACTION_DOMAIN.chainId ||
    Object.keys(domain).length !== 3 ||
    typedData.primaryType !== primaryType
  ) {
    throw new PerpsError(
      PerpsErrorCode.PayloadMismatch,
      'The meta action response does not match the requested action or signing domain.'
    )
  }

  const { types, message } = typedData
  const receivedFields = types?.[primaryType]
  if (
    !Array.isArray(receivedFields) ||
    Object.keys(types).length !== 1 ||
    receivedFields.length !== fields.length ||
    !message ||
    Object.keys(message).length !== fields.length ||
    !fields.every((field, index) => {
      const received: TypedDataParameter | undefined = receivedFields[index]
      return (
        received?.name === field.name &&
        received.type === field.type &&
        Object.keys(received).length === 2 &&
        Object.hasOwn(message, field.name) &&
        isMetaActionField(field, message[field.name], address)
      )
    })
  ) {
    throw new PerpsError(
      PerpsErrorCode.PayloadMismatch,
      'The meta action response has an invalid field schema or message for the requested address.'
    )
  }
  return typedData
}

function validateMetaSigningWallet(
  wallet: PerpsClientSigner,
  address: Address
): PerpsClientSigner {
  if (!isAddressEqual(wallet.account.address, address)) {
    throw new PerpsError(
      PerpsErrorCode.PayloadMismatch,
      'The wallet account does not match the requested meta action address.'
    )
  }
  return wallet
}

/**
 * The codes that tell that a venue refused a write because the trading
 * credential is not valid. A `Failed` result or a thrown `PerpsError` with
 * one of these codes calls the {@link PerpsClient.onSetupStale} listeners.
 *
 * @public
 */
export const SETUP_STALE_ERROR_CODES: ReadonlySet<PerpsErrorCode> = new Set([
  PerpsErrorCode.SetupRequired,
  PerpsErrorCode.AgentUnauthorized,
  PerpsErrorCode.Unauthorized,
  PerpsErrorCode.SignatureInvalid,
])

/** The code of the first `Failed` result with a setup-stale code. */
function resolveSetupStaleCode(
  results: ActionResult[]
): PerpsErrorCode | undefined {
  return results.find(
    (result) =>
      result.status === UserActionStatus.Failed &&
      result.errorCode !== undefined &&
      SETUP_STALE_ERROR_CODES.has(result.errorCode)
  )?.errorCode
}

function resolveThrownSetupStaleCode(
  error: unknown
): PerpsErrorCode | undefined {
  if (!(error instanceof PerpsError)) {
    return undefined
  }
  if (SETUP_STALE_ERROR_CODES.has(error.code)) {
    return error.code
  }
  return error instanceof PerpsExecutionError
    ? resolveSetupStaleCode(error.response.results)
    : undefined
}

function reportSetupStaleListenerFailure(): void {
  console.warn('[perps-sdk] A setup-stale listener failed.')
}

/**
 * Reject provider metadata whose steps the SDK cannot classify. A step with no
 * known `signer`, `relay`, `options` or `revoke` would otherwise read as
 * satisfied and report a not-onboarded account as ready.
 */
function assertSetupContract(metadata: Provider): void {
  const reject = (step: ActionType, problem: string): never => {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `Provider '${metadata.key}' step '${step}' ${problem}; this SDK needs a ` +
        `backend that emits signer, relay, options and revoke.`
    )
  }
  for (const descriptor of [...metadata.setup, ...metadata.actions]) {
    if (!SIGNERS.has(descriptor.signer)) {
      reject(descriptor.type, 'declares no known signer')
    }
    if (!RELAYS.has(descriptor.relay)) {
      reject(descriptor.type, 'declares no known relay')
    }
  }
  const actionTypes = new Set(metadata.actions.map((d) => d.type))
  for (const descriptor of metadata.setup) {
    if (descriptor.options === undefined) {
      reject(descriptor.type, 'declares no options')
    }
    if (descriptor.options !== null && descriptor.options.length === 0) {
      reject(descriptor.type, 'declares an empty options list')
    }
    if (descriptor.revoke === undefined) {
      reject(descriptor.type, 'declares no revoke')
    }
    if (descriptor.revoke !== null && !actionTypes.has(descriptor.revoke)) {
      reject(
        descriptor.type,
        `revokes with '${descriptor.revoke}', which Provider.actions does not declare`
      )
    }
    const defaults = (descriptor.options ?? []).filter(
      (option) => option.default === true
    )
    if (defaults.length > 1) {
      reject(descriptor.type, 'marks more than one option default')
    }
  }
}

/** Only a USER-signed non-choice step is staged for the user to sign. */
function isStageable(descriptor: SetupAction): boolean {
  return descriptor.options === null && descriptor.signer === PerpsSigner.USER
}

function satisfiedTypes(settings: AccountConfigSetting[]): Set<ActionType> {
  return new Set(
    settings.filter((setting) => setting.satisfied).map((s) => s.type)
  )
}

/** The choice option whose every bound param equals the projected value. */
function selectedOption(
  descriptor: SetupAction,
  settings: AccountConfigSetting[]
): SetupOption | null {
  if (descriptor.options === null) {
    return null
  }
  const values =
    settings.find((setting) => setting.type === descriptor.type)?.values ?? []
  return (
    descriptor.options.find((option) => {
      const bound = Object.entries(option.params)
      return (
        bound.length > 0 &&
        bound.every(([name, value]) =>
          values.some((v) => v.name === name && v.value === value)
        )
      )
    }) ?? null
  )
}

/**
 * The projected value of the param a choice's options bind, as the venue
 * names it, whether or not an option binds that value.
 */
function currentChoiceValue(
  descriptor: SetupAction,
  settings: AccountConfigSetting[]
): string | null {
  if (descriptor.options === null) {
    return null
  }
  const names = new Set(
    descriptor.options.flatMap((option) => Object.keys(option.params))
  )
  const value =
    settings
      .find((setting) => setting.type === descriptor.type)
      ?.values.find((v) => names.has(v.name))?.value ?? null
  return value === null ? null : String(value)
}

function isNonNegativeDecimal(value: string): boolean {
  try {
    return !isDecimalStringGreaterThan(
      '0',
      unknownToDecimalString(value, 'withdrawalFee', 'perps-sdk')
    )
  } catch {
    return false
  }
}

/** @throws {PerpsError} When `asset.minWithdrawalAmount` is not a decimal. */
function minWithdrawalAmountOf(asset: Asset): DecimalString | undefined {
  if (asset.minWithdrawalAmount === undefined) {
    return undefined
  }
  try {
    return unknownToDecimalString(
      asset.minWithdrawalAmount,
      'minWithdrawalAmount',
      'perps-sdk'
    )
  } catch {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `Asset '${asset.id}' field \`minWithdrawalAmount\` is not a valid decimal.`
    )
  }
}

/**
 * Look up an action's descriptor in the provider's metadata. Throws if the
 * action isn't declared — defensive: better to fail loudly than to mis-sign.
 */
function findActionDescriptor(
  metadata: Provider,
  action: ActionType
): ProviderAction {
  const descriptor = [...metadata.setup, ...metadata.actions].find(
    (d) => d.type === action
  )
  if (!descriptor) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `Provider '${metadata.key}' does not declare action '${action}'.`
    )
  }
  return descriptor
}

type ActionStepGroup = { descriptor: ProviderAction; steps: ActionStep[] }

/**
 * Split an ordered `createAction` batch into consecutive runs of steps that
 * share one descriptor. A batch is a chain and may mix descriptors — a
 * Hyperliquid `placeOrder` can arrive with a USER-signed builder-fee approval
 * ahead of the SDK-signed order — and each run must be signed by its own
 * descriptor's signer.
 *
 * @throws {PerpsError} When a step's action is not declared by the provider.
 */
function groupStepsByDescriptor(
  metadata: Provider,
  steps: ActionStep[]
): ActionStepGroup[] {
  const groups: ActionStepGroup[] = []
  for (const step of steps) {
    const descriptor = findActionDescriptor(metadata, step.action)
    const current = groups.at(-1)
    if (current !== undefined && current.descriptor.type === descriptor.type) {
      current.steps.push(step)
      continue
    }
    groups.push({ descriptor, steps: [step] })
  }
  return groups
}

/**
 * The primary high-level perps API: wraps a {@link PerpsSDKClient} and owns the
 * end-to-end signing pipeline for provider setup, orders, and account-level
 * actions. Construct via `new PerpsClient(options)` or the SDK's higher-level
 * wiring.
 *
 * @public
 */
export class PerpsClient {
  private sdkClient: PerpsSDKClient
  private providerMetadataCache: Map<string, Provider> = new Map()
  private _userWallet: PerpsSDKClient['userWallet'] | undefined
  private _switchChain: SwitchChainHook | undefined
  private lifiClient: Promise<SDKClient> | undefined
  private lifiExecutionClient: Promise<SDKClient> | undefined
  private readonly storage: StorageAdapter
  private readonly activeDepositRuns = new Set<string>()
  private readonly setupStaleListeners = new Set<SetupStaleListener>()
  private readonly pendingSetupChecks = new Map<
    string,
    Promise<ProviderSetup>
  >()

  constructor(options: PerpsClientOptions) {
    this.sdkClient = createPerpsClient({
      integrator: options.integrator,
      apiKey: options.apiKey,
      apiUrl: options.apiUrl,
      providers: options.providers,
    })
    this._switchChain = options.switchChain
    this.storage = options.storage ?? localStorageAdapter
  }

  /**
   * Set or update the end-user's wallet. Used whenever an action's descriptor
   * names `PerpsSigner.USER` as its `signer`. Pass undefined to clear.
   *
   * @public
   */
  setUserWallet(userWallet: PerpsSDKClient['userWallet']): void {
    this._userWallet = userWallet
    Object.defineProperty(this.sdkClient, 'userWallet', {
      get: () => this._userWallet,
      configurable: true,
    })
  }

  /**
   * Set or replace the wallet chain-switch hook invoked before a USER-signed
   * EIP-712 action is signed. Mirrors {@link setUserWallet}. Pass undefined to
   * clear — cleared, a wallet on the wrong chain signs offline without a switch.
   *
   * @public
   */
  setSwitchChain(switchChain: SwitchChainHook | undefined): void {
    this._switchChain = switchChain
  }

  /**
   * Register `listener` for the setup-stale signal. The client calls it when
   * a venue refuses a write with a code in {@link SETUP_STALE_ERROR_CODES}:
   * one time for each execution report, and one time for each thrown error.
   * Mark the cached setup result as stale. Read {@link checkSetup} outside
   * the listener because it can run setup steps that send the signal.
   *
   * @returns A function that removes this registration.
   * @public
   */
  onSetupStale(listener: SetupStaleListener): () => void {
    // One entry per registration, so a removal never drops a second
    // registration of the same function.
    const registration: SetupStaleListener = (event) => listener(event)
    this.setupStaleListeners.add(registration)
    return () => {
      this.setupStaleListeners.delete(registration)
    }
  }

  private notifySetupStale(
    provider: string,
    address: Address,
    action: ActionType,
    errorCode: PerpsErrorCode | undefined
  ): void {
    if (errorCode === undefined) {
      return
    }
    const event = { provider, address, action, errorCode }
    for (const listener of this.setupStaleListeners) {
      try {
        const result: unknown = listener(event)
        if (
          ((typeof result === 'object' && result !== null) ||
            typeof result === 'function') &&
          'then' in result
        ) {
          void Promise.resolve(result).catch(reportSetupStaleListenerFailure)
        }
      } catch {
        reportSetupStaleListenerFailure()
      }
    }
  }

  /**
   * The underlying low-level {@link PerpsSDKClient} (config, user wallet,
   * provider registry) backing this instance.
   *
   * @public
   */
  get client(): PerpsSDKClient {
    return this.sdkClient
  }

  /**
   * The LI.FI SDK client for route and token reads, built once with this
   * client's integrator and API key. `@lifi/sdk` is an optional peer, so it
   * loads on first use and a client that never plans a deposit does not need it.
   */
  private getLifiClient(): Promise<SDKClient> {
    this.lifiClient ??= import('@lifi/sdk')
      .then(({ createClient }) =>
        createClient({
          integrator:
            this.sdkClient.config.integrator ?? DEFAULT_LIFI_INTEGRATOR,
          apiKey: this.sdkClient.config.apiKey || undefined,
          apiUrl: LIFI_API_URL,
          disableVersionCheck: true,
        })
      )
      .catch((error: unknown) => {
        this.lifiClient = undefined
        throw error
      })
    return this.lifiClient
  }

  /**
   * {@link getLifiClient} with the EVM execution provider that signs with
   * the configured user wallet and switches chains through the `switchChain`
   * hook. `@lifi/sdk-provider-ethereum` is an optional peer, so it loads on
   * the first deposit run.
   */
  private getLifiExecutionClient(): Promise<SDKClient> {
    this.lifiExecutionClient ??= Promise.all([
      this.getLifiClient(),
      import('@lifi/sdk-provider-ethereum'),
    ])
      .then(([lifi, { EthereumProvider }]) => {
        lifi.setProviders([
          EthereumProvider({
            getWalletClient: async () => this.requireUserWallet(),
            switchChain: (chainId) =>
              switchSigningChain(
                this.requireUserWallet(),
                chainId,
                this._switchChain
              ),
          }),
        ])
        return lifi
      })
      .catch((error: unknown) => {
        this.lifiExecutionClient = undefined
        throw error
      })
    return this.lifiExecutionClient
  }

  /** @throws {PerpsError} `SDKError` when no user wallet is configured. */
  private requireUserWallet(): PerpsClientSigner {
    const wallet = this.sdkClient.userWallet
    if (!wallet) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        'No user wallet configured; call setUserWallet() before a deposit.'
      )
    }
    return wallet
  }

  private async getProviderMetadata(provider: string): Promise<Provider> {
    let metadata = this.providerMetadataCache.get(provider)
    if (!metadata) {
      const { providers } = await getProviders(this.sdkClient)
      for (const d of providers) {
        this.providerMetadataCache.set(d.key, d)
      }
      metadata = this.providerMetadataCache.get(provider)
    }

    if (!metadata) {
      const error = new PerpsError(
        PerpsErrorCode.SDKError,
        `Unsupported provider: ${provider}`
      )
      error.tool = '@lifi/perps-sdk'
      throw error
    }
    assertSetupContract(metadata)
    return metadata
  }

  /**
   * Resolve the registered provider plugin for `provider`, throwing a
   * `PerpsError` when the caller has not registered one via the SDK's
   * `providers` option. The plugin owns signer identity and write-side signing.
   */
  private requireProvider(provider: string): PerpsProvider {
    return resolveProvider(this.sdkClient, provider)
  }

  /**
   * Read active or historical orders from the selected venue.
   *
   * @throws {PerpsError} `SetupRequired` when the venue needs a credential (a
   *   Lighter auth token or an Ondo session) and none is stored.
   * @throws {PerpsError} `Unauthorized` when the venue rejects the credential.
   * @throws {PerpsError} `AccountNotFound` when the wallet has no venue account.
   */
  async getOrders(
    params: GetOrdersParams,
    options?: SDKRequestOptions
  ): Promise<OrdersResponse> {
    return fetchOrders(this.sdkClient, params, options)
  }

  /**
   * Read one venue order through the provider's unified mapper.
   *
   * @throws {PerpsError} `SetupRequired` when the venue needs a credential (a
   *   Lighter auth token or an Ondo session) and none is stored.
   * @throws {PerpsError} `Unauthorized` when the venue rejects the credential.
   * @throws {PerpsError} `AccountNotFound` when the wallet has no venue account.
   */
  async getOrder(
    params: GetOrderParams,
    options?: SDKRequestOptions
  ): Promise<Order> {
    return fetchOrder(this.sdkClient, params, options)
  }

  /**
   * Ask the provider plugin for the signer-bearing wire fields of `action` —
   * the on-wire `signerAddress` and any signer-derived params (e.g.
   * Hyperliquid's `agentAddress` for `APPROVE_AGENT`). Forwards the descriptor's
   * `signer` so the plugin can branch on signer role, and the caller's `params`
   * so the plugin can contribute a venue encoding of a caller value. Returns
   * empty when the plugin signs as the user or with a non-EVM credential. Core
   * constructs no `signerAddress` itself; signer identity is plugin-owned.
   */
  private async resolveActionRequest(
    provider: string,
    descriptor: ProviderAction,
    address: Address,
    params?: ActionParamsMap[ActionType]
  ): Promise<ActionSignerContribution> {
    const plugin = this.requireProvider(provider)
    if (typeof plugin.resolveActionRequest !== 'function') {
      return {}
    }
    return plugin.resolveActionRequest(
      descriptor.type,
      address,
      descriptor.signer,
      params
    )
  }

  private async validateActionSteps(
    provider: string,
    address: Address,
    steps: ActionStep[],
    request?: ActionValidationRequest
  ): Promise<void> {
    const validation = this.requireProvider(provider).validateActionSteps?.(
      steps,
      address,
      request
    )
    if (validation !== undefined) {
      await validation
    }
  }

  /**
   * Sign each group with its descriptor and keep the step order. Stop after
   * the first group that executes a step without an acknowledgment.
   */
  private async delegateSignActions(
    provider: string,
    address: Address,
    groups: ActionStepGroup[],
    onProgress?: (progress: SignActionProgress) => void
  ): Promise<SignActionsResult> {
    const plugin = this.requireProvider(provider)
    const signActions = plugin.signActions?.bind(plugin)
    if (signActions === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Provider '${provider}' does not implement signActions.`
      )
    }
    const signed: SignedActionStep[] = []
    const executed: ActionResult[] = []
    for (const group of groups) {
      try {
        const userWallet = await this.resolveSigningWallet(
          group.descriptor,
          group.steps
        )
        const result = await signActions(
          group.descriptor.signingMethod,
          group.steps,
          address,
          this.buildSignActionsContext(group.descriptor, userWallet, onProgress)
        )
        signed.push(...result.signed)
        executed.push(...result.executed)
      } catch (error) {
        rethrowWithKnownResults(executed, error)
      }
      if (!executed.every(isSubmittedOrAccepted)) {
        break
      }
    }
    return { signed, executed }
  }

  /**
   * Submit `signed` to `/executeAction` when every step the plugin executed
   * while signing was acknowledged, then resolve explorer links and notify the
   * plugin. Resolves to the full report: `executed`, then the `/executeAction`
   * results, with `retry` set when the plugin asked for one more attempt. An
   * empty report means nothing executed.
   *
   * @throws {PerpsExecutionError} When the submission or the plugin callback
   *   throws after a result is known. A failed submission reports the signed
   *   steps that already moved funds as `Submitted`.
   */
  private async submitSignedActions(
    provider: string,
    address: Address,
    action: ActionType,
    signerAddress: Address | undefined,
    { signed, executed }: SignActionsResult,
    analytics?: ActionAnalytics
  ): Promise<{ results: ActionResult[]; retry: boolean }> {
    let results = executed
    if (signed.length > 0 && executed.every(isSubmittedOrAccepted)) {
      try {
        const response = await executeAction(this.sdkClient, {
          provider,
          address,
          // The submitting account: the plugin-resolved signer (Hyperliquid's
          // agent) when present, else the end-user's address.
          signerAddress: signerAddress ?? address,
          action,
          actions: signed,
          analytics,
        })
        results = [...executed, ...response.results]
      } catch (error) {
        rethrowWithKnownResults(
          [...executed, ...sentBeforeExecuteResults(signed)],
          error
        )
      }
    }
    if (results.length === 0) {
      return { results, retry: false }
    }

    let retry = false
    try {
      results = this.resolveExplorerLinks(provider, results)
      retry = await this.notifyExecuteResults(provider, address, results)
    } catch (error) {
      rethrowWithKnownResults(results, error)
    }
    this.notifySetupStale(
      provider,
      address,
      action,
      resolveSetupStaleCode(results)
    )
    return { results, retry }
  }

  /**
   * Let the plugin observe an execution report before the core returns it —
   * e.g. to evict a locally stored credential the venue refused. Resolves
   * `true` when the plugin asks for one more attempt.
   */
  private async notifyExecuteResults(
    provider: string,
    address: Address,
    results: ActionResult[]
  ): Promise<boolean> {
    const plugin = this.requireProvider(provider)
    if (typeof plugin.onExecuteResults !== 'function') {
      return false
    }
    return (await plugin.onExecuteResults(address, results)) === 'retry'
  }

  /**
   * Attach a provider-built explorer URL to every result that carries a venue
   * `txHash`, whatever its status: an unacknowledged hash is what the user
   * inspects. The provider owns its explorer target, so core only asks — a
   * plugin without the hook leaves results untouched.
   */
  private resolveExplorerLinks(
    provider: string,
    results: ActionResult[]
  ): ActionResult[] {
    const plugin = this.requireProvider(provider)
    const resolveLink = plugin.resolveExplorerLink?.bind(plugin)
    if (resolveLink === undefined) {
      return results
    }
    return results.map((result) => {
      if (result.txHash === undefined) {
        return result
      }
      const explorerLink = resolveLink(result.txHash)
      return explorerLink === undefined ? result : { ...result, explorerLink }
    })
  }

  /**
   * Resolve the wallet that signs `actions`. For a USER-signed EIP-712 batch,
   * switch the configured wallet to the action's target chain via the
   * `switchChain` hook and return the switched client; the switch is transient
   * — `sdkClient.userWallet` is never mutated. All other batches (agent-signed,
   * non-EIP-712, or no configured wallet) return the configured wallet as-is.
   */
  private async resolveSigningWallet(
    descriptor: ProviderAction,
    actions: ActionStep[]
  ): Promise<PerpsClientSigner | undefined> {
    const wallet = this.sdkClient.userWallet
    if (!wallet) {
      return undefined
    }
    const targetChainId = userEip712TargetChainId(descriptor, actions)
    if (targetChainId === undefined) {
      return wallet
    }
    return switchSigningChain(wallet, targetChainId, this._switchChain)
  }

  private async resolveMetaSigningWallet(
    address: Address
  ): Promise<PerpsClientSigner> {
    const wallet = this.sdkClient.userWallet
    if (!wallet) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        'No user wallet configured; call setUserWallet() before signing a meta action.'
      )
    }
    const signingWallet = await switchSigningChain(
      validateMetaSigningWallet(wallet, address),
      META_ACTION_DOMAIN.chainId,
      this._switchChain
    )
    return validateMetaSigningWallet(signingWallet, address)
  }

  /**
   * Assemble the per-call context the provider plugin needs in order to sign:
   * the end-user's wallet and the descriptor's declared `signer`. Core
   * forwards `signer` as data so the plugin can pick WHO signs; it does not
   * branch on it. Provider-owned session credentials (the Hyperliquid agent
   * keypair, Lighter's API key) are resolved inside the provider's
   * `signActions`, not threaded through here.
   *
   * `userWallet` overrides the configured wallet for this signing pass only —
   * `resolveSigningWallet` supplies the chain-switched client without mutating
   * `sdkClient.userWallet`.
   *
   * When a `switchChain` hook is configured, `switchToChain` is bound to the
   * resolved wallet so a plugin can switch per leg mid-batch (Lighter's
   * `EVM_TX` broadcasts); the switch stays transient — it never mutates
   * `sdkClient.userWallet`.
   */
  private buildSignActionsContext(
    descriptor: ProviderAction,
    userWallet?: PerpsClientSigner,
    onProgress?: (progress: SignActionProgress) => void
  ): SignActionsContext {
    const ctx: SignActionsContext = { signer: descriptor.signer }
    if (onProgress !== undefined) {
      ctx.onProgress = onProgress
    }
    const wallet = userWallet ?? this.sdkClient.userWallet
    if (wallet !== undefined) {
      ctx.userWallet = wallet
      const switchChain = this._switchChain
      if (switchChain !== undefined) {
        ctx.switchToChain = (chainId) =>
          switchSigningChain(wallet, chainId, switchChain)
      }
    }
    return ctx
  }

  /**
   * Sign one provider setup step through the provider plugin and submit it.
   * A step the plugin executed client-side (e.g. Lighter's token-authenticated
   * venue mutations) reports the plugin's own result instead of an
   * `/executeAction` result.
   *
   * @throws {PerpsError} When signing or submission fails before any result is
   *   known.
   * @throws {PerpsExecutionError} When a later stage fails after a result is
   *   known.
   */
  private async runProviderSetupStep(
    provider: string,
    address: Address,
    descriptor: SetupAction,
    step: ActionStep
  ): Promise<ActionResult[]> {
    try {
      await this.validateActionSteps(provider, address, [step])
      const signResult = await this.delegateSignActions(provider, address, [
        { descriptor, steps: [step] },
      ])
      let signerAddress: Address | undefined
      try {
        const request = await this.resolveActionRequest(
          provider,
          descriptor,
          address
        )
        signerAddress = request.signerAddress
      } catch (error) {
        rethrowWithKnownResults(signResult.executed, error)
      }
      const { results } = await this.submitSignedActions(
        provider,
        address,
        descriptor.type,
        signerAddress,
        signResult
      )
      return results
    } catch (error) {
      this.notifySetupStale(
        provider,
        address,
        descriptor.type,
        resolveThrownSetupStaleCode(error)
      )
      throw error
    }
  }

  /**
   * Build (but do not sign or submit) the unsigned action steps for `action`,
   * letting the provider plugin contribute any signer-bearing request fields.
   *
   * @public
   */
  async buildAction<T extends ActionType>(
    action: T,
    params: { provider: string; address: Address; params: ActionParamsMap[T] }
  ): Promise<CreateActionResponse> {
    const metadata = await this.getProviderMetadata(params.provider)
    const descriptor = findActionDescriptor(metadata, action)
    const { signerAddress, params: signerParams } =
      await this.resolveActionRequest(
        params.provider,
        descriptor,
        params.address,
        params.params
      )
    return createAction(this.sdkClient, {
      provider: params.provider,
      address: params.address,
      signerAddress,
      action,
      params: {
        ...params.params,
        ...signerParams,
      } as ActionParamsMap[T],
    })
  }

  /**
   * Fetch the user's account state from the backend and attach the
   * SDK-projected `settings` array — one `AccountConfigSetting` per
   * descriptor on `Provider.setup`. Callers read
   * `result.settings` directly without re-deriving values from the typed
   * `AccountConfig`.
   *
   * @throws {PerpsError} When the provider plugin is not registered, or the
   *   backend account fetch fails.
   * @public
   */
  async getAccount(
    params: {
      provider: string
      address: Address
    },
    options?: SDKRequestOptions
  ): Promise<GetAccountResult> {
    const plugin = this.requireProvider(params.provider)
    const [response, metadata] = await Promise.all([
      fetchAccount(this.sdkClient, params, options),
      this.getProviderMetadata(params.provider),
    ])
    const settings = plugin.projectConfig(response.config, metadata.setup)
    return { ...response, settings }
  }

  /** Returns market fee rates after referral discounts, or `undefined` if the plugin omits the read. */
  async getFeeTierForMarket(
    params: { provider: string; address: Address; market: MarketRef },
    options?: SDKRequestOptions
  ): Promise<FeeTier | undefined> {
    return this.requireProvider(params.provider).getFeeTierForMarket?.(
      { address: params.address, market: params.market },
      options
    )
  }

  /**
   * Read the margin mode and leverage for the account's next order on a perps market.
   * When `isDefault` is `true`, the venue stores no setting for this account and market.
   * The returned values are then the market defaults.
   *
   * @throws {PerpsError} When the provider plugin is not registered,
   *   `ValidationError` for a spot market, or any other `PerpsError` when the
   *   venue read fails or carries no usable value.
   * @throws {PerpsError} `SetupRequired` when the venue needs a credential (an
   *   Ondo session) and none is stored.
   * @throws {PerpsError} `Unauthorized` when the venue rejects the credential.
   * @public
   */
  async getMarketSettings(
    params: {
      provider: string
      address: Address
      market: MarketRef
    },
    options?: SDKRequestOptions
  ): Promise<MarketSettings> {
    const plugin = this.requireProvider(params.provider)
    return plugin.getMarketSettings(
      { address: params.address, market: params.market },
      options
    )
  }

  /**
   * The amounts `params.address` can still buy and sell on one market, in
   * that market's margin asset. The order panel reads this per-market figure;
   * account displays read the account-scoped
   * {@link AccountSummary.availableMargin} instead.
   *
   * Providers that read a per-market figure answer it directly. A provider
   * that has no per-market figure for the market (a Hyperliquid or Lighter
   * spot market) resolves `undefined`, and this falls back to the account
   * summary, so both sides equal `availableMargin` and the asset is the
   * market's quote asset. A provider read that throws propagates and never
   * falls back.
   *
   * @throws {PerpsError} When the provider plugin is not registered, or the
   *   market is unknown to the provider's market registry.
   * @throws {PerpsError} `SetupRequired` when the venue needs a credential (a
   *   Lighter auth token or an Ondo session) and none is stored.
   * @throws {PerpsError} `Unauthorized` when the venue rejects the credential.
   * @throws {PerpsError} `AccountNotFound` when the wallet has no venue account.
   * @public
   */
  async getAvailableToTrade(
    params: {
      provider: string
      address: Address
      marketId: string
    },
    options?: SDKRequestOptions
  ): Promise<AvailableToTrade> {
    const plugin = this.requireProvider(params.provider)
    const perMarket = await plugin.getAvailableToTrade?.(
      { address: params.address, marketId: params.marketId },
      options
    )
    if (perMarket !== undefined) {
      return perMarket
    }

    const registry = getMarketRegistry(this.sdkClient, params.provider)
    await registry.sync()
    const market = registry.require(params.marketId)
    const account = await fetchAccount(
      this.sdkClient,
      { provider: params.provider, address: params.address },
      options
    )
    const { availableMargin } = plugin.getAccountSummary(
      account,
      account.positions
    )
    return {
      providerId: market.providerId,
      marketId: market.id,
      asset: toAssetDisplay(market.quoteAsset),
      buy: availableMargin,
      sell: availableMargin,
    }
  }

  /**
   * Resolve the margin that can be removed from `position`, from the owning
   * provider's venue margin rules. Returns `undefined` when the position has
   * no individual margin adjustment and `'0'` when it accepts no removal.
   *
   * @throws {PerpsError} `ValidationError` when a `Position` decimal that the
   *   venue formula reads is malformed.
   * @public
   */
  getPositionRemovableMargin(position: Position): DecimalString | undefined {
    return this.requireProvider(
      position.market.providerId
    ).positionRemovableMargin(position)
  }

  /**
   * Roll an already-fetched {@link AccountResponse} (plus its positions) up
   * into an {@link AccountSummary}, delegating to the owning provider so the
   * venue-specific collateral and margin semantics are applied correctly.
   *
   * @public
   */
  getAccountSummary(
    account: AccountResponse,
    positions: Position[]
  ): AccountSummary {
    return this.requireProvider(account.provider).getAccountSummary(
      account,
      positions
    )
  }

  /**
   * Existence check for a provider account at `address`, delegated to the
   * provider plugin's own `accountExists` signal (Hyperliquid probes
   * `preTransferCheck.userExists`; Lighter its `getAccount` → `AccountNotFound`
   * semantics).
   *
   * @throws {PerpsError} When the provider plugin is not registered, or the
   *   plugin's existence probe fails.
   * @public
   */
  async accountExists(
    provider: string,
    address: Address,
    options?: SDKRequestOptions
  ): Promise<boolean> {
    return this.requireProvider(provider).accountExists({ address }, options)
  }

  /**
   * The deposit flow for `params.address` at `params.provider`, delegated to the
   * provider plugin — every deposit decision (the collateral destination, the
   * account-opening pipeline, an outstanding setup gate) is venue-owned.
   *
   * @returns `undefined` when the registered plugin declares no deposit flow.
   * @throws {PerpsError} When the provider plugin is not registered, or the
   *   plugin's flow resolution fails.
   * @public
   */
  async getDepositFlow(
    params: GetDepositFlowParams,
    options?: SDKRequestOptions
  ): Promise<DepositFlow | undefined> {
    const plugin = this.requireProvider(params.provider)
    return plugin.getDepositFlow?.({ address: params.address }, options)
  }

  /**
   * Status of the deposit that `params.txHash` funded for `params.address` at
   * `params.provider`, read from the provider plugin.
   *
   * @returns `undefined` when the plugin declares no read, or when the venue has
   *   no record of the transaction yet. Neither condition confirms credit.
   * @throws {PerpsError} When the provider plugin is not registered, or the
   *   venue read fails.
   * @throws {PerpsError} `SetupRequired` when the venue needs a credential (a
   *   Lighter auth token) and none is stored.
   * @public
   */
  async getDepositStatus(
    params: GetDepositStatusParams,
    options?: SDKRequestOptions
  ): Promise<DepositStatus | undefined> {
    const plugin = this.requireProvider(params.provider)
    return plugin.getDepositStatus?.(
      {
        address: params.address,
        chainId: params.chainId,
        txHash: params.txHash,
      },
      options
    )
  }

  /**
   * The ordered steps that fund `params.address` at `params.provider` from
   * `params.source`: the venue deposit flow, the wallet's native gas on the
   * flow's chain, and the LI.FI route decide them. The plan is plain data
   * that a runner executes and can save. Every LI.FI route request denies
   * the bridges in `DEPOSIT_DENIED_BRIDGES`.
   *
   * @returns A `setupRequired` plan when the venue flow needs setup first,
   *   else a `ready` plan with `createsAccount` set when the provider reports
   *   no account for the address.
   * @throws {PerpsError} When the provider plugin is not registered or
   *   declares no deposit flow, when a venue read fails, when LI.FI offers no
   *   route (`RouteNotFound`), when `params.route` moves another asset or
   *   uses a denied bridge, or when `source.amount` is not a positive
   *   base-unit integer (`ValidationError`),
   *   or when the wallet cannot pay the deposit gas or a refuel beside
   *   `source.amount` (`InsufficientBalance`). A LI.FI SDK or RPC read failure throws that
   *   library's own error. Without the optional `@lifi/sdk` peer, the import
   *   of that package rejects.
   * @public
   */
  async planDeposit(
    params: PlanDepositParams,
    options?: SDKRequestOptions
  ): Promise<DepositPlan> {
    const plugin = this.requireProvider(params.provider)
    const [{ buildDepositPlan }, lifi] = await Promise.all([
      import('./planDeposit.js'),
      this.getLifiClient(),
    ])
    return buildDepositPlan(
      { sdk: this.sdkClient, lifi, plugin },
      params,
      options
    )
  }

  /**
   * Run the steps of `plan` with the configured wallet and `switchChain` hook.
   * A route step completes at LI.FI `DONE`. A `rawTransfer` or `venueDeposit`
   * step completes at its transaction receipt.
   *
   * @returns `credited` when a final `lifiSwap` completes, the account that the
   *   plan creates exists, or {@link getDepositStatus} confirms credit. Returns
   *   `failed` on a terminal failure. A confirmed transfer or venue deposit to
   *   an existing account returns `sent` if the provider has no status read.
   *   `sent` keeps the transaction hash in storage and does not confirm credit.
   * @throws The abort reason of `options.signal`, with the saved state kept.
   * @throws {PerpsError} `SDKError` when no user wallet is configured, when
   *   the wallet holds another account than `plan.address`, when a wallet
   *   without a `switchChain` hook is on another chain than a step needs, or
   *   when this client already runs a deposit for the same provider and
   *   address. If an error leaves a completed or in-flight transaction,
   *   the run stays saved for a resume and the call rejects. Otherwise, a
   *   step error gives a `failed` state. Without the optional `@lifi/sdk` and
   *   `@lifi/sdk-provider-ethereum` peers, the import of those packages
   *   rejects.
   * @public
   */
  async executeDeposit(
    plan: DepositPlanReady,
    options: ExecuteDepositOptions = {}
  ): Promise<DepositRunState> {
    return this.resumeDeposit(buildDepositRunState(plan), options)
  }

  /**
   * Continue a run that {@link executeDeposit} saved, with the contract of
   * that method. A step whose transaction is broadcast waits for that
   * transaction instead of a second broadcast. A `credited` or `failed`
   * state resolves unchanged.
   * For a final `rawTransfer` or `venueDeposit` step to an existing account,
   * `sent` resolves unchanged if the provider has no status read.
   *
   * @public
   */
  async resumeDeposit(
    state: DepositRunState,
    options: ExecuteDepositOptions = {}
  ): Promise<DepositRunState> {
    const key = buildDepositRunStorageKey(
      state.plan.provider,
      state.plan.address
    )
    if (this.activeDepositRuns.has(key)) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `A deposit run for ${state.plan.provider} ${state.plan.address} is already active on this client.`
      )
    }
    this.activeDepositRuns.add(key)
    try {
      const [{ runDeposit }, lifi] = await Promise.all([
        import('./runDeposit.js'),
        this.getLifiExecutionClient(),
      ])
      return await runDeposit(
        {
          client: this,
          lifi,
          storage: this.storage,
          userWallet: () => this.requireUserWallet(),
          switchChain: this._switchChain,
          hasDepositStatus: (provider) =>
            this.requireProvider(provider).getDepositStatus !== undefined,
        },
        state,
        options
      )
    } finally {
      this.activeDepositRuns.delete(key)
    }
  }

  /**
   * The saved run of `params.provider` and `params.address` whose phase is
   * `sending` or `sent`, or `undefined`. A corrupt record, a terminal
   * record, and a record older than `DEPOSIT_RUN_MAX_AGE_MS` that broadcast
   * no transaction are removed.
   *
   * @public
   */
  async getPendingDeposit(
    params: GetPendingDepositParams
  ): Promise<DepositRunState | undefined> {
    return readPendingDeposit(this.storage, params.provider, params.address)
  }

  /**
   * Current cross-margin health of `params.address` at `params.provider`,
   * calculated by the provider plugin.
   *
   * @returns `undefined` when the plugin declares no margin health read, or
   *   when the venue gives no health for the account in its current mode.
   * @throws {PerpsError} When the provider plugin is not registered, or the
   *   venue read fails.
   * @public
   */
  async getMarginHealth(
    params: GetMarginHealthParams,
    options?: SDKRequestOptions
  ): Promise<MarginHealth | undefined> {
    const plugin = this.requireProvider(params.provider)
    return plugin.getMarginHealth?.(
      { address: params.address, categoryId: params.categoryId },
      options
    )
  }

  /**
   * The withdrawal flow for `params.address` at `params.provider`, delegated to
   * the provider plugin — the withdrawal destination and any setup gate before
   * it are venue-owned.
   *
   * @returns `undefined` when the registered plugin declares no withdrawal flow.
   * @throws {PerpsError} When the provider plugin is not registered, or the
   *   plugin's flow resolution fails.
   * @public
   */
  async getWithdrawFlow(
    params: GetWithdrawFlowParams,
    options?: SDKRequestOptions
  ): Promise<WithdrawFlow | undefined> {
    const plugin = this.requireProvider(params.provider)
    return plugin.getWithdrawFlow?.({ address: params.address }, options)
  }

  /**
   * The `(asset, category)` selections `params.address` can actually withdraw
   * at `params.provider`. The venue owns how its balances split across
   * categories;
   * this join adds the core `/assets` metadata — precision, L1 identity and
   * the per-asset minimum — and drops every row the minimum rules out, plus
   * any row whose asset the provider's registry does not carry, since without
   * that metadata the amount can be neither scaled nor validated.
   *
   * @returns `undefined` when the registered plugin declares no withdrawable
   *   read.
   * @throws {PerpsError} When the provider plugin is not registered, when
   *   either the plugin read or the asset sync fails, when a row's
   *   `withdrawalFee` is not a non-negative decimal.
   * @throws {PerpsError} `SetupRequired` when the venue needs a credential (a
   *   Lighter auth token or an Ondo session) and none is stored.
   * @throws {PerpsError} `Unauthorized` when the venue rejects the credential.
   * @throws {PerpsError} `AccountNotFound` when the wallet has no venue account.
   * @public
   */
  async getWithdrawableBalances(
    params: GetWithdrawableBalancesParams,
    options?: SDKRequestOptions
  ): Promise<WithdrawableBalance[] | undefined> {
    const plugin = this.requireProvider(params.provider)
    const rows = await plugin.getWithdrawableBalances?.(
      { address: params.address },
      options
    )
    if (rows === undefined) {
      return undefined
    }

    const registry = getAssetRegistry(this.sdkClient, params.provider)
    await registry.sync()
    return rows.flatMap((row) => {
      const asset = registry.get(row.assetId)
      if (asset === undefined) {
        return []
      }
      const minimum = minWithdrawalAmountOf(asset)
      if (
        minimum !== undefined &&
        isDecimalStringGreaterThan(minimum, row.available)
      ) {
        return []
      }
      if (row.withdrawalFee === undefined) {
        return [
          {
            asset,
            categoryId: row.categoryId,
            available: row.available,
            max: row.max,
          },
        ]
      }
      if (!isNonNegativeDecimal(row.withdrawalFee)) {
        throw new PerpsError(
          PerpsErrorCode.SDKError,
          `Provider '${params.provider}' row for asset '${asset.id}' has a \`withdrawalFee\` that is not a non-negative decimal: '${row.withdrawalFee}'.`
        )
      }
      return [
        {
          asset,
          categoryId: row.categoryId,
          available: row.available,
          max: row.max,
          withdrawalFee: row.withdrawalFee,
          ...(row.isFeeDeducted === undefined
            ? {}
            : { isFeeDeducted: row.isFeeDeducted }),
        },
      ]
    })
  }

  /**
   * The withdrawal types `params.address` can choose per holding at
   * `params.provider`, each with its cap and the `withdrawalOptions` to pass
   * unchanged in `WithdrawalParams`. Every option whose `max` is below the
   * source asset's core `/assets` `minWithdrawalAmount` is removed, since no
   * amount can satisfy both limits; a source asset the provider's registry
   * does not carry keeps its options.
   *
   * @returns `undefined` when the registered plugin declares no withdrawal
   *   types read.
   * @throws {PerpsError} When the provider plugin is not registered, when
   *   either the plugin read or the asset sync fails, or when a source asset's
   *   `minWithdrawalAmount` is not a decimal.
   * @public
   */
  async getWithdrawalTypes(
    params: GetWithdrawalTypesParams,
    options?: SDKRequestOptions
  ): Promise<WithdrawalSourceTypes[] | undefined> {
    const plugin = this.requireProvider(params.provider)
    const sources = await plugin.getWithdrawalTypes?.(
      { address: params.address },
      options
    )
    if (sources === undefined) {
      return undefined
    }

    const registry = getAssetRegistry(this.sdkClient, params.provider)
    await registry.sync()
    return sources.map((row) => {
      const asset = registry.get(row.source.asset.id)
      const minimum =
        asset === undefined ? undefined : minWithdrawalAmountOf(asset)
      if (minimum === undefined) {
        return row
      }
      return {
        ...row,
        options: row.options.filter(
          (option) => !isDecimalStringGreaterThan(minimum, option.max)
        ),
      }
    })
  }

  /**
   * The account's portfolio value and cumulative PnL over `params.range` at
   * `params.provider`, read directly from the venue. With `params.bounds`,
   * the read returns the opening sample at or before `bounds.start` when the
   * venue has one, and only the samples after `bounds.start` through
   * `bounds.end`.
   *
   * @throws {PerpsError} `ValidationError` when a bound is not a finite
   *   number, or when `bounds.start` is after `bounds.end`.
   * @throws {PerpsError} When the provider plugin is not registered, when it
   *   declares no portfolio history read, or when the venue read fails.
   * @throws {PerpsError} `SetupRequired` when the venue needs a credential (a
   *   Lighter auth token or an Ondo session) and none is stored.
   * @throws {PerpsError} `Unauthorized` when the venue rejects the credential.
   * @throws {PerpsError} `AccountNotFound` when the wallet has no venue account.
   * @public
   */
  async getPortfolioHistory(
    params: GetPortfolioHistoryParams,
    options?: SDKRequestOptions
  ): Promise<PortfolioHistoryResponse> {
    const plugin = this.requireProvider(params.provider)
    if (typeof plugin.getPortfolioHistory !== 'function') {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Provider '${params.provider}' does not implement getPortfolioHistory.`
      )
    }
    const { bounds } = params
    if (
      bounds !== undefined &&
      (!Number.isFinite(bounds.start) ||
        !Number.isFinite(bounds.end) ||
        bounds.start > bounds.end)
    ) {
      throw new PerpsError(
        PerpsErrorCode.ValidationError,
        'Portfolio history bounds need finite start and end, with start at or before end.'
      )
    }
    return plugin.getPortfolioHistory(
      {
        address: params.address,
        range: params.range,
        ...(bounds === undefined ? {} : { bounds }),
      },
      options
    )
  }

  /**
   * Return the setup steps this account must still sign as a flat,
   * self-describing list. Trading is gated on `isReady === true`.
   * `checklist` carries the renderable onboarding list: every choice step and
   * every `USER`-signed step with its satisfied state, with not-required
   * conditional steps omitted.
   *
   * A non-choice `SDK`-signed step is NEVER returned here — the SDK drains it
   * with the provider's own credentials. A choice is listed but never staged
   * or executed, whatever its `signer`: the user picks an option through
   * {@link executeProviderOption}, and `isReady` stays `false` until every
   * choice on `checklist` is satisfied.
   * Concurrent calls for the same provider and address share one result.
   *
   * @public
   */
  async checkSetup(params: GetSetupParams): Promise<ProviderSetup> {
    const key = `${params.provider}:${params.address.toLowerCase()}`
    const pending = this.pendingSetupChecks.get(key)
    if (pending !== undefined) {
      return pending
    }

    const check = this.resolveSetup(params)
    this.pendingSetupChecks.set(key, check)
    try {
      return await check
    } finally {
      this.pendingSetupChecks.delete(key)
    }
  }

  private async resolveSetup({
    provider,
    address,
  }: GetSetupParams): Promise<ProviderSetup> {
    const metadata = await this.getProviderMetadata(provider)
    const setupBeforeDeposit = metadata.setup.some(
      (descriptor) =>
        descriptor.signingMethod === SigningMethod.SIWE ||
        descriptor.type === ActionType.CREATE_ACCOUNT
    )

    // Gate on existence first: an unfunded account has no setup, so short-circuit
    // before any createAction round-trip and let the consumer prompt a deposit.
    //
    // Two exceptions must still stage setup. SIWE-first providers (Ondo) cannot
    // probe account existence before the user signs in. Providers with a
    // CREATE_ACCOUNT step (Extended) open the account in setup, before a deposit.
    if (!setupBeforeDeposit && !(await this.accountExists(provider, address))) {
      return {
        accountExists: false,
        setup: [],
        isReady: false,
        checklist: [],
      }
    }

    const settings = await this.resolveSetupSettings(provider, address)
    const satisfiedSetup = satisfiedTypes(settings)
    const pendingSetup = metadata.setup.filter(
      (descriptor) => !satisfiedSetup.has(descriptor.type)
    )

    const plugin = this.sdkClient.getProvider(provider)

    const stageable = pendingSetup.filter(isStageable)

    // The backend filters already-satisfied setup actions and returns typed
    // data for those still outstanding; each plugin contributes its own
    // signer-bearing request fields.
    const actions = await this.buildProviderSetupActions(
      provider,
      address,
      stageable
    )

    // A staged step is one the build produced actions for — a pending
    // descriptor the backend staged nothing for is either satisfied
    // (backend-gated) or not applicable to this account.
    const stagedTypes = new Set(actions.map((step) => step.action))
    const conditionalTypes = new Set(plugin?.conditionalSetupActions ?? [])
    const checklist = metadata.setup
      .filter(isUserFacingSetupStep)
      .filter(
        (descriptor) =>
          descriptor.options !== null ||
          !conditionalTypes.has(descriptor.type) ||
          stagedTypes.has(descriptor.type)
      )
      .sort((a, b) => sequenceOf(a) - sequenceOf(b))
      .map((descriptor) => ({
        descriptor,
        satisfied:
          descriptor.options !== null
            ? satisfiedSetup.has(descriptor.type)
            : !stagedTypes.has(descriptor.type),
        selected: selectedOption(descriptor, settings),
        currentValue: currentChoiceValue(descriptor, settings),
      }))

    await this.drainSetup(
      provider,
      address,
      pendingSetup.filter(
        (descriptor) =>
          descriptor.options === null && descriptor.signer === PerpsSigner.SDK
      ),
      stageable.filter((descriptor) => stagedTypes.has(descriptor.type))
    )

    return {
      accountExists: true,
      setup: actions,
      isReady:
        actions.length === 0 && checklist.every((item) => item.satisfied),
      checklist,
    }
  }

  /**
   * Project the provider's own typed account config onto its setup steps. This
   * catches client-held auth state (e.g. Ondo SIWE/JWT) that the backend
   * cannot observe, and carries the current value of each choice.
   */
  private async resolveSetupSettings(
    provider: string,
    address: Address
  ): Promise<AccountConfigSetting[]> {
    const metadata = await this.getProviderMetadata(provider)
    const plugin = this.sdkClient.getProvider(provider)
    if (!plugin || typeof plugin.getAccount !== 'function') {
      return []
    }
    const account = await plugin.getAccount({ address })
    return plugin.projectConfig(account.config, metadata.setup)
  }

  /**
   * Drain the pending `SDK`-signed non-choice steps: each is built, signed,
   * and executed in place with the provider's own credentials. A step is
   * deferred while any staged user-facing step with a lower `sequence` is
   * outstanding — it cannot succeed before its prerequisite (e.g. SET_REFERRAL
   * authenticates with the credential REGISTER_API_KEY installs) and each
   * doomed attempt is venue traffic. A drain failure, thrown or reported, is
   * swallowed so it never blocks setup — the step stays unsatisfied and is
   * retried on a later `checkSetup`.
   */
  private async drainSetup(
    provider: string,
    address: Address,
    drainable: SetupAction[],
    stagedVisible: SetupAction[]
  ): Promise<void> {
    for (const descriptor of drainable) {
      // A tie (equal sequences, or both absent) declares no order, so the
      // drained step defers to the next checkSetup rather than racing.
      const blocked = stagedVisible.some(
        (staged) => sequenceOf(staged) <= sequenceOf(descriptor)
      )
      if (blocked) {
        continue
      }
      try {
        const steps = await this.buildProviderSetupActions(provider, address, [
          descriptor,
        ])
        if (steps.some((step) => step.action !== descriptor.type)) {
          throw new PerpsError(
            PerpsErrorCode.SDKError,
            `Automatic setup response does not match the requested '${descriptor.type}' action.`
          )
        }
        for (const step of steps) {
          const results = await this.runProviderSetupStep(
            provider,
            address,
            descriptor,
            step
          )
          const failure = results.find(
            (result) => !isSubmittedOrAccepted(result)
          )
          if (failure !== undefined) {
            console.debug(
              `[perps-sdk] setup step '${descriptor.type}' for '${provider}' reported '${failure.status}'; will retry on the next checkSetup.`,
              failure
            )
            break
          }
        }
      } catch (error) {
        console.debug(
          `[perps-sdk] setup step '${descriptor.type}' for '${provider}' did not drain; will retry on the next checkSetup.`,
          error
        )
      }
    }
  }

  /**
   * Build unsigned setup steps for the supplied descriptor subset, preserving
   * provider sequence order with SIWE descriptors prioritized.
   */
  private async buildProviderSetupActions(
    provider: string,
    address: Address,
    descriptors: SetupAction[]
  ): Promise<ActionStep[]> {
    const setupPriority = (descriptor: ProviderAction): number =>
      descriptor.signingMethod === SigningMethod.SIWE ? 0 : 1
    const orderedSetup = [...descriptors].sort(
      (a, b) =>
        setupPriority(a) - setupPriority(b) ||
        (a.sequence ?? Number.MAX_SAFE_INTEGER) -
          (b.sequence ?? Number.MAX_SAFE_INTEGER)
    )

    const plugin = this.sdkClient.getProvider(provider)
    const allActions: ActionStep[] = []
    for (const descriptor of orderedSetup) {
      const action = descriptor.type
      const { signerAddress, params: signerParams } =
        await this.resolveActionRequest(provider, descriptor, address)
      const localParams = plugin?.resolveSetupParams
        ? await plugin.resolveSetupParams(action, address)
        : {}
      const { actions } = await createAction(this.sdkClient, {
        provider,
        address,
        signerAddress,
        action,
        params: {
          ...signerParams,
          ...localParams,
        } as Record<string, never>,
      })
      allActions.push(...actions)
    }

    return allActions
  }

  /**
   * Build the unsigned setup `ActionStep`s still outstanding for an account,
   * ordered by descriptor `sequence`. Only a `USER`-signed non-choice step is
   * staged: an `SDK`-signed non-choice step drains inside {@link checkSetup}
   * and a choice executes the option the user picks. The backend filters
   * already-satisfied setup; each plugin contributes its own signer-bearing
   * request fields and any local-state params (e.g. Lighter's known pubkey).
   *
   * @public
   */
  async buildProviderSetup(
    params: BuildProviderSetupParams
  ): Promise<CreateActionResponse> {
    const { provider, address } = params

    const metadata = await this.getProviderMetadata(provider)
    const actions = await this.buildProviderSetupActions(
      provider,
      address,
      metadata.setup.filter(isStageable)
    )
    return { actions }
  }

  /**
   * Sign and submit one pre-staged setup `ActionStep` end-to-end.
   *
   * `step` and `checklist` must come from the same {@link checkSetup} result.
   * This preserves the nonce allocated while staging and validates sequence
   * prerequisites against that same snapshot, without another `createAction`
   * round-trip.
   *
   * Resolves to the execution report. A `Failed` or `Indeterminate` action is
   * a result in the report, not an exception.
   *
   * @throws {PerpsError} When the step's action is not in the provider's
   *   `setup` descriptors, when a lower-`sequence` step on the same
   *   checklist, a choice included, is still unsatisfied, or when signing or
   *   submission fails before any result is known.
   * @throws {PerpsExecutionError} When a later stage fails after a result is
   *   known; its `response` holds the known results.
   * @public
   */
  async executeProviderSetupAction(params: {
    provider: string
    address: Address
    step: ActionStep
    checklist: SetupChecklistItem[]
  }): Promise<ExecuteActionResponse> {
    const { provider, address, step, checklist } = params

    const metadata = await this.getProviderMetadata(provider)
    const descriptor = metadata.setup.find((d) => d.type === step.action)
    if (!descriptor) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Action '${step.action}' is not in '${provider}'.setup`
      )
    }

    const blockingStep = checklist.find(
      (item) =>
        !item.satisfied && sequenceOf(item.descriptor) < sequenceOf(descriptor)
    )
    if (blockingStep) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Setup step '${step.action}' for '${provider}' is blocked: '${blockingStep.descriptor.type}' runs first and is not satisfied.`
      )
    }

    return {
      results: await this.runProviderSetupStep(
        provider,
        address,
        descriptor,
        step
      ),
    }
  }

  /**
   * Execute one option of a choice setup step (Lighter `ACCOUNT_TYPE`,
   * Hyperliquid `ACCOUNT_MODE`) end-to-end with its bound `{ type, params }`,
   * through the same {@link execute} pipeline as a trade.
   *
   * Resolves to the execution report. Read each result's `status`: a `Failed`
   * or `Indeterminate` selection is a result, not an exception. `Submitted` and
   * `Accepted` mean the selection took effect.
   *
   * @throws {PerpsError} The errors {@link execute} throws.
   * @public
   */
  async executeProviderOption(params: {
    provider: string
    address: Address
    option: SetupOption
  }): Promise<ExecuteActionResponse> {
    const { provider, address, option } = params
    return this.execute({
      provider,
      address,
      action: option.type,
      params: option.params,
    })
  }

  /**
   * Undo a satisfied setup step by executing its `revoke` action through
   * create, sign and execute, signed with that action's `Provider.actions`
   * descriptor. The step stages again on the next {@link checkSetup}.
   *
   * Resolves to the execution report.
   *
   * @throws {PerpsError} `SDKError` when `step.revoke` is `null` or when
   *   `createAction` stages nothing to revoke; otherwise the errors
   *   {@link execute} throws.
   * @public
   */
  async executeProviderRevoke(params: {
    provider: string
    address: Address
    step: SetupAction
  }): Promise<ExecuteActionResponse> {
    const { provider, address, step } = params
    if (step.revoke === null) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Setup step '${step.type}' for '${provider}' declares no revoke.`
      )
    }
    const { staged, results } = await this.runAction({
      provider,
      address,
      action: step.revoke,
      params: {},
    })
    if (staged.length === 0) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Nothing to revoke for setup step '${step.type}' on '${provider}'.`
      )
    }
    return { results }
  }

  /**
   * Place a market or limit order. Convenience wrapper over {@link execute}
   * with `ActionType.PLACE_ORDER`.
   *
   * @throws {PerpsError} When the provider is unregistered or the action
   *   cannot be signed/submitted.
   * @example
   * ```ts
   * await client.placeOrder({
   *   provider: 'hyperliquid',
   *   address: '0xUser',
   *   market: { symbol: 'ETH' },
   *   side: 'buy',
   *   size: '0.1',
   * })
   * ```
   * @public
   */
  async placeOrder(
    params: PlaceOrderParams,
    options?: ActionOptions
  ): Promise<ExecuteActionResponse> {
    return this.execute({
      ...params,
      action: ActionType.PLACE_ORDER,
      params,
      analytics: options?.analytics,
    })
  }

  /**
   * Place a trigger (take-profit / stop-loss) order. Convenience wrapper over
   * {@link execute} with `ActionType.PLACE_TRIGGER_ORDER`.
   *
   * @throws {PerpsError} When the provider is unregistered or the action
   *   cannot be signed/submitted.
   * @public
   */
  async placeTriggerOrder(
    params: PlaceTriggerOrderParams,
    options?: ActionOptions
  ): Promise<ExecuteActionResponse> {
    return this.execute({
      ...params,
      action: ActionType.PLACE_TRIGGER_ORDER,
      params,
      analytics: options?.analytics,
    })
  }

  /**
   * Place a time-weighted average price order through {@link execute}.
   *
   * @public
   */
  async placeTwapOrder(
    params: PlaceTwapOrderParams,
    options?: ActionOptions
  ): Promise<ExecuteActionResponse> {
    return this.execute({
      ...params,
      action: ActionType.PLACE_TWAP_ORDER,
      params,
      analytics: options?.analytics,
    })
  }

  /**
   * Cancel a running time-weighted average price order through {@link execute}.
   *
   * @public
   */
  async cancelTwapOrder(
    params: CancelTwapOrderParams,
    options?: ActionOptions
  ): Promise<ExecuteActionResponse> {
    return this.execute({
      ...params,
      action: ActionType.CANCEL_TWAP_ORDER,
      params,
      analytics: options?.analytics,
    })
  }

  /**
   * Cancel one or more open orders. Convenience wrapper over {@link execute}
   * with `ActionType.CANCEL_ORDER`.
   *
   * @throws {PerpsError} When the provider is unregistered or the action
   *   cannot be signed/submitted.
   * @public
   */
  async cancelOrders(
    params: CancelOrdersParams,
    options?: ActionOptions
  ): Promise<ExecuteActionResponse> {
    return this.execute({
      ...params,
      action: ActionType.CANCEL_ORDER,
      params,
      analytics: options?.analytics,
    })
  }

  /**
   * Modify one or more open orders. Convenience wrapper over {@link execute}
   * with `ActionType.MODIFY_ORDER`.
   *
   * @throws {PerpsError} When the provider is unregistered or the action
   *   cannot be signed/submitted.
   * @public
   */
  async modifyOrders(
    params: ModifyOrdersParams,
    options?: ActionOptions
  ): Promise<ExecuteActionResponse> {
    return this.execute({
      ...params,
      action: ActionType.MODIFY_ORDER,
      params,
      analytics: options?.analytics,
    })
  }

  /**
   * Move an open position's take profit and stop loss to the desired legs.
   * The SDK picks the venue actions from the provider rules: it leaves
   * unchanged legs alone, modifies or replaces changed ones, and cancels a
   * replaced or removed order only after the venue accepts the new ones.
   *
   * Every venue action carries the same `options`.
   *
   * Resolves to a status and every action result. It does not throw on a
   * venue refusal: read `status`.
   *
   * @throws {PerpsError} `ValidationError` when the position is on another
   *   provider, a price or size is not a positive decimal, or a side holds
   *   more than one order. `SDKError` when the provider publishes no order
   *   rules.
   * @throws {PerpsExecutionError} When an action throws after an earlier
   *   action gave results; its `response` holds every known result.
   * @public
   */
  async updatePositionTpSl(
    params: UpdatePositionTpSlParams,
    options?: ActionOptions
  ): Promise<UpdatePositionTpSlResponse> {
    if (params.position.market.providerId !== params.provider) {
      throw new PerpsError(
        PerpsErrorCode.ValidationError,
        `The position is on '${params.position.market.providerId}', not on '${params.provider}'.`
      )
    }
    const metadata = await this.getProviderMetadata(params.provider)
    if (metadata.rules === null) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Provider '${metadata.key}' publishes no order rules.`
      )
    }
    const plan = buildPositionTpSlPlan(params, {
      supportsModify: metadata.actions.some(
        (action) => action.type === ActionType.MODIFY_ORDER
      ),
      trigger: metadata.rules.orders.trigger,
    })
    return runPositionTpSlPlan(
      {
        modifyOrders: (request) => this.modifyOrders(request, options),
        placeTriggerOrder: (request) =>
          this.placeTriggerOrder(request, options),
        cancelOrders: (request) => this.cancelOrders(request, options),
      },
      params,
      plan
    )
  }

  /**
   * Add or remove isolated-position margin. Convenience wrapper over
   * {@link execute} with `ActionType.UPDATE_POSITION_MARGIN`.
   *
   * @throws {PerpsError} When the provider is unregistered or the action
   *   cannot be signed/submitted.
   * @public
   */
  async updatePositionMargin(params: {
    provider: string
    address: Address
    market: MarketRef
    action: 'add' | 'remove'
    amount: DecimalString
  }): Promise<ExecuteActionResponse> {
    return this.execute({
      ...params,
      action: ActionType.UPDATE_POSITION_MARGIN,
      params,
    })
  }

  /**
   * Withdraw funds from the provider account. Convenience wrapper over
   * {@link execute} with `ActionType.WITHDRAWAL`.
   *
   * @throws {PerpsError} When the provider is unregistered or the action
   *   cannot be signed/submitted.
   * @public
   */
  async withdraw(params: WithdrawParams): Promise<ExecuteActionResponse> {
    return this.execute({
      provider: params.provider,
      address: params.address,
      action: ActionType.WITHDRAWAL,
      params: params.withdrawal,
    })
  }

  /**
   * Move collateral between DEXes within the provider account. Convenience
   * wrapper over {@link execute} with `ActionType.SEND_ASSET`; like
   * {@link withdraw} it returns the raw {@link ExecuteActionResponse} and does
   * not throw on a venue rejection.
   *
   * @throws {PerpsError} When the provider is unregistered or the action
   *   cannot be signed/submitted.
   * @public
   */
  async sendAsset(
    params: SendAssetActionParams,
    options?: ActionOptions
  ): Promise<ExecuteActionResponse> {
    const { provider, address, ...sendAsset } = params
    return this.execute({
      provider,
      address,
      action: ActionType.SEND_ASSET,
      params: sendAsset,
      analytics: options?.analytics,
    })
  }

  /**
   * Execute any action through the SDK's signing pipeline: fetch the unsigned
   * steps, delegate signing to the provider plugin (which branches on the
   * descriptor's scheme and signer internally), and submit. Core stays
   * signer-agnostic — the plugin owns WHO signs and HOW.
   *
   * Resolves to the execution report: one result per executed step, in
   * execution order, each with its own `status`. An empty report means
   * nothing executed.
   *
   * @throws {PerpsError} When the action is not declared by the provider,
   *   the plugin cannot sign it, or submission fails before any result is
   *   known.
   * @throws {PerpsExecutionError} When a later stage fails after a result is
   *   known; its `response` holds the known results.
   * @public
   */
  async execute<T extends ActionType>(params: {
    provider: string
    address: Address
    action: T
    params: ActionParamsMap[T]
    /** Sent to `/executeAction` unchanged. */
    analytics?: ActionAnalytics
    /** Progress sink for on-chain legs (e.g. a native deposit's approve then
     * deposit); called as each leg is submitted and confirmed. */
    onProgress?: (progress: SignActionProgress) => void
  }): Promise<ExecuteActionResponse> {
    const { results } = await this.runAction(params)
    return { results }
  }

  /**
   * {@link execute}, also returning the steps `createAction` staged. Runs the
   * action once more when the plugin asks for it and nothing took effect; the
   * second attempt's report is the answer.
   */
  private async runAction<T extends ActionType>(params: {
    provider: string
    address: Address
    action: T
    params: ActionParamsMap[T]
    analytics?: ActionAnalytics
    onProgress?: (progress: SignActionProgress) => void
  }): Promise<{ staged: ActionStep[]; results: ActionResult[] }> {
    try {
      const first = await this.attemptAction(params)
      const nothingApplied = first.results.every(
        (result) => result.status === UserActionStatus.Failed
      )
      const { staged, results } =
        first.retry && nothingApplied ? await this.attemptAction(params) : first
      return { staged, results }
    } catch (error) {
      this.notifySetupStale(
        params.provider,
        params.address,
        params.action,
        resolveThrownSetupStaleCode(error)
      )
      throw error
    }
  }

  /** Create, sign and submit `action` once. */
  private async attemptAction<T extends ActionType>(params: {
    provider: string
    address: Address
    action: T
    params: ActionParamsMap[T]
    analytics?: ActionAnalytics
    onProgress?: (progress: SignActionProgress) => void
  }): Promise<{
    staged: ActionStep[]
    results: ActionResult[]
    retry: boolean
  }> {
    const { provider, address, action, analytics, onProgress } = params
    const metadata = await this.getProviderMetadata(provider)
    const descriptor = findActionDescriptor(metadata, action)

    const { signerAddress, params: signerParams } =
      await this.resolveActionRequest(
        provider,
        descriptor,
        address,
        params.params
      )

    const { actions } = await createAction(this.sdkClient, {
      provider,
      address,
      signerAddress,
      action,
      params: {
        ...params.params,
        ...signerParams,
      } as ActionParamsMap[T],
    })

    await this.validateActionSteps(provider, address, actions, {
      action,
      params: params.params,
      signingMethod: descriptor.signingMethod,
    })
    const signResult = await this.delegateSignActions(
      provider,
      address,
      groupStepsByDescriptor(metadata, actions),
      onProgress
    )

    const { results, retry } = await this.submitSignedActions(
      provider,
      address,
      action,
      signerAddress,
      signResult,
      analytics
    )
    return { staged: actions, results, retry }
  }

  /**
   * Accept the current terms and, when a code is supplied and the backend
   * accepts it, attach that internal referral code — in one signature.
   * Convenience wrapper over {@link executeMetaAction} with
   * `ActionType.META_ONBOARD`.
   *
   * Resolves to `{ results: [] }` when the backend requires no consent from
   * this address.
   *
   * @throws {PerpsError} When no user wallet is configured, or the action
   *   cannot be signed/submitted.
   * @public
   */
  async submitOnboarding(
    params: SubmitOnboardingParams
  ): Promise<ExecuteActionResponse> {
    const { address, ...onboard } = params
    return this.executeMetaAction({
      address,
      action: ActionType.META_ONBOARD,
      params: onboard,
    })
  }

  /**
   * Reserve the shareable internal referral code `address` owns. Convenience
   * wrapper over {@link executeMetaAction} with
   * `ActionType.META_CREATE_REFERRAL_CODE`.
   *
   * @throws {PerpsError} When no user wallet is configured, or the action
   *   cannot be signed/submitted.
   * @public
   */
  async createReferralCode(
    params: CreateReferralCodeActionParams
  ): Promise<ExecuteActionResponse> {
    const { address, ...createCode } = params
    return this.executeMetaAction({
      address,
      action: ActionType.META_CREATE_REFERRAL_CODE,
      params: createCode,
    })
  }

  /**
   * Execute a provider-independent action through the same
   * createAction/executeAction pipeline {@link execute} uses. Meta actions are
   * dispatched with the {@link META_PROVIDER} sentinel: they have no venue
   * plugin and no `ProviderAction` descriptor, so the step is signed as EIP-712
   * typed data with the configured user wallet.
   *
   * The backend returns at most one step. Resolves to `{ results: [] }` when it
   * returns none, meaning no consent is outstanding for this address. Else it
   * resolves to the backend's execution report; read each result's `status`.
   *
   * @throws {PerpsError} When the wallet is missing, the response does not
   * match the requested action or wallet, or the submission fails.
   * @public
   */
  async executeMetaAction<T extends MetaActionType>(
    params: ExecuteMetaActionParams<T>
  ): Promise<ExecuteActionResponse> {
    const { address, action } = params
    const { actions } = await createAction(this.sdkClient, {
      provider: META_PROVIDER,
      address,
      action,
      params: params.params,
    })

    if (actions.length === 0) {
      return { results: [] }
    }
    if (actions.length > 1) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Action '${action}' returned ${actions.length} steps; a meta action carries at most one.`
      )
    }

    const [step] = actions
    if (!step || typeof step !== 'object' || !('typedData' in step)) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Action '${action}' returned a step without typedData; meta actions are signed as EIP-712 typed data.`
      )
    }

    const typedData = validateMetaActionTypedData(step, action, address)
    const wallet = await this.resolveMetaSigningWallet(address)
    const signature = await signTypedDataWithSigner(wallet, typedData)

    return executeAction(this.sdkClient, {
      provider: META_PROVIDER,
      address,
      action,
      actions: [{ ...step, signature }],
    })
  }
}
