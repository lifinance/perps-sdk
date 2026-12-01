import {
  type ActionSignerContribution,
  type DepositFlow,
  estimateLiquidationPriceAtMarketRate,
  isDecimalStringEqual,
  isDecimalStringGreaterThan,
  isSubmittedOrAccepted,
  PerpsError,
  PerpsErrorMessage,
  type PerpsProviderPlugin,
  type PerpsSDKClient,
  resolveQuote,
  type SignActionsContext,
  type SignActionsResult,
  type StorageAdapter,
} from '@lifi/perps-sdk'
import {
  type AccountConfig,
  type AccountConfigSetting,
  type ActionResult,
  type ActionStep,
  ActionType,
  type Address,
  PerpsErrorCode,
  PerpsSigner,
  type SetupAction,
  type SigningMethod,
} from '@lifi/perps-types'
import type { Hex } from 'viem'
import { projectTxflowConfigSettings } from './accountConfig.js'
import { getAccountSummary } from './accountSummary.js'
import {
  DEFAULT_TXFLOW_API_URL,
  TXFLOW_DEPOSIT_ASSETS,
  TXFLOW_FEE_TIER_FALLBACK,
  TXFLOW_PROVIDER_KEY,
  TXFLOW_TESTNET_API_URL,
  type TxflowNetwork,
} from './constants.js'
import { TxflowContextRef } from './context.js'
import { getAccount } from './services/getAccount.js'
import { getAccountExists } from './services/getAccountExists.js'
import { getActivity } from './services/getActivity.js'
import { getAvailableToTrade } from './services/getAvailableToTrade.js'
import { getFills } from './services/getFills.js'
import { getMarketSettings } from './services/getMarketSettings.js'
import { getOrder } from './services/getOrder.js'
import { getOrders } from './services/getOrders.js'
import { getPositions } from './services/getPositions.js'
import { getWithdrawableBalances } from './services/getWithdrawableBalances.js'
import { txflowSignActions } from './signers/signActions.js'
import {
  type TxflowAgentKey,
  TxflowAgentStore,
} from './signers/TxflowAgentStore.js'
import { calculateRoe, remarkPosition } from './utils/mapPosition.js'
import { snapOrderPrice, snapOrderSize } from './utils/orderFormatting.js'

/**
 * Options for {@link txflowProvider}.
 *
 * @public
 */
export interface TxflowProviderOptions {
  /** TxFlow network. It sets the default host and the deposit chain. Defaults to `mainnet`. */
  network?: TxflowNetwork
  /** TxFlow host for the `/info` reads. Defaults to the host of `network`. */
  apiUrl?: string
  /** Storage for the per-address agent keypair. Defaults to browser `localStorage`. */
  storage?: StorageAdapter
}

/**
 * TxFlow provider plugin with the agent-keypair lifecycle methods.
 *
 * @public
 */
export interface TxflowPerpsProvider extends PerpsProviderPlugin {
  /**
   * The stored agent address of a user.
   * @throws {PerpsError} With `AgentNotFound` when no agent exists.
   */
  getAgentAddress(address: Address): Promise<Address>
  hasAgent(address: Address): Promise<boolean>
  /** Remove the stored agent keypair. This sends no revocation to TxFlow. */
  removeAgent(address: Address): Promise<void>
  /** Validate, store and return an existing agent private key for a user. */
  importAgent(address: Address, privateKey: Hex): Promise<TxflowAgentKey>
}

/**
 * Label of the TxFlow agent of one device. TxFlow keys agents by label and
 * replaces the agent of a label again approved, so each device keypair takes
 * its own label: the first 8 hex digits (32 bits) of the agent address.
 *
 * @internal
 */
export const agentNameFor = (agentAddress: Address): string =>
  `lifi-${agentAddress.slice(2, 10).toLowerCase()}`

/**
 * Factory for the TxFlow {@link PerpsProviderPlugin}.
 *
 * Account reads go directly to TxFlow's `/info`. Write actions are EIP-712
 * typed data that the LI.FI backend builds: the user's agent keypair signs
 * trading actions, and the wallet signs approvals and withdrawals. The
 * backend sends every signed action to TxFlow. A deposit is a USDC transfer
 * to TxFlow's Bridge2 contract on Arbitrum, sent from the user's wallet.
 *
 * @example
 * ```ts
 * const client = createPerpsClient({
 *   apiKey: 'your-api-key',
 *   providers: [txflowProvider()],
 * })
 * ```
 * @public
 */
export function txflowProvider(
  options: TxflowProviderOptions = {}
): TxflowPerpsProvider {
  const network = options.network ?? 'mainnet'
  const deposit = TXFLOW_DEPOSIT_ASSETS[network]
  const apiUrl = (
    options.apiUrl ??
    (network === 'testnet' ? TXFLOW_TESTNET_API_URL : DEFAULT_TXFLOW_API_URL)
  ).replace(/\/$/, '')
  const agentStore = new TxflowAgentStore(options.storage)
  const contextRef = new TxflowContextRef(apiUrl)

  return {
    type: TXFLOW_PROVIDER_KEY,

    // REVOKE_AGENT stages a step only when every agent label is taken, so
    // `checkSetup` omits it from `ProviderSetup.checklist`.
    conditionalSetupActions: [ActionType.REVOKE_AGENT],

    bind: (client: PerpsSDKClient): void => contextRef.bind(client),

    getAgentAddress: async (address) => (await agentStore.get(address)).address,

    hasAgent: (address) => agentStore.has(address),

    removeAgent: (address) => agentStore.remove(address),

    importAgent: (address, privateKey) =>
      agentStore.import(address, privateKey),

    resolveActionRequest: async (
      action: ActionType,
      address: Address,
      signer: PerpsSigner
    ): Promise<ActionSignerContribution> => {
      // The wallet approves the agent, so the agent rides as a param. The
      // agent is created on first use so the backend can build the typed data.
      if (action === ActionType.APPROVE_AGENT) {
        const agent = await agentStore.getOrCreate(address)
        return {
          params: {
            agentAddress: agent.address,
            agentName: agentNameFor(agent.address),
          },
        }
      }
      // TxFlow revokes an agent by its label, so the label rides with the
      // address. With no stored agent there is nothing to revoke.
      if (action === ActionType.REVOKE_SESSION_AGENT) {
        try {
          const agent = await agentStore.get(address)
          return {
            params: {
              agentAddress: agent.address,
              agentName: agentNameFor(agent.address),
            },
          }
        } catch (error) {
          if (
            error instanceof PerpsError &&
            error.message === PerpsErrorMessage.AgentNotFound
          ) {
            throw new PerpsError(
              PerpsErrorCode.SDKError,
              `Nothing to revoke for '${action}' on '${TXFLOW_PROVIDER_KEY}': no session agent is stored for ${address}.`
            )
          }
          throw error
        }
      }
      if (signer === PerpsSigner.SDK) {
        const agent = await agentStore.get(address)
        return { signerAddress: agent.address }
      }
      return {}
    },

    signActions: (
      method: SigningMethod,
      steps: ActionStep[],
      address: Address,
      ctx?: SignActionsContext
    ): Promise<SignActionsResult> =>
      txflowSignActions(agentStore, method, steps, address, ctx),

    // A revoke that TxFlow accepted leaves the stored key unusable. An
    // indeterminate or failed revoke keeps it.
    onExecuteResults: async (
      address: Address,
      results: ActionResult[]
    ): Promise<void> => {
      if (
        results.some(
          (result) =>
            result.action === ActionType.REVOKE_SESSION_AGENT &&
            isSubmittedOrAccepted(result)
        )
      ) {
        await agentStore.remove(address)
      }
    },

    getAccount: (params, opts) =>
      getAccount(contextRef.require(), { address: params.address }, opts),

    accountExists: (params, opts) =>
      getAccountExists(contextRef.require(), { address: params.address }, opts),

    // Bridge2 credits the address that sends the USDC, so the user's wallet
    // must send it: a LI.FI route that paid Bridge2 would credit LI.FI.
    getDepositFlow: async (): Promise<DepositFlow> => ({
      kind: 'venueDepositPipeline',
      chainId: deposit.collateral.chainId,
      gasAsset: deposit.gas,
      collateral: deposit.collateral,
      bridgeAction: ActionType.DEPOSIT,
    }),

    getWithdrawableBalances: (params, opts) =>
      getWithdrawableBalances(
        contextRef.require(),
        { address: params.address },
        opts
      ),

    getPositions: (params, opts) =>
      getPositions(
        contextRef.require(),
        {
          address: params.address,
          marketId: params.marketId,
          limit: params.limit,
        },
        opts
      ),

    getMarketSettings: (params, opts) =>
      getMarketSettings(
        contextRef.require(),
        { address: params.address, market: params.market },
        opts
      ),

    getAvailableToTrade: (params, opts) =>
      getAvailableToTrade(
        contextRef.require(),
        { address: params.address, marketId: params.marketId },
        opts
      ),

    getOrders: (params, opts) =>
      getOrders(
        contextRef.require(),
        {
          address: params.address,
          statuses: params.statuses,
          marketId: params.marketId,
          limit: params.limit,
          cursor: params.cursor,
        },
        opts
      ),

    getOrder: (params, opts) =>
      getOrder(
        contextRef.require(),
        { address: params.address, id: params.id },
        opts
      ),

    getFills: (params, opts) =>
      getFills(
        contextRef.require(),
        {
          address: params.address,
          limit: params.limit,
          cursor: params.cursor,
          startTime: params.startTime,
          endTime: params.endTime,
        },
        opts
      ),

    getActivity: (params, opts) =>
      getActivity(
        contextRef.require(),
        {
          address: params.address,
          limit: params.limit,
          cursor: params.cursor,
          startTime: params.startTime,
          endTime: params.endTime,
          type: params.type,
        },
        opts
      ),

    getQuote: (params, opts) =>
      resolveQuote(
        contextRef.require().client,
        TXFLOW_PROVIDER_KEY,
        params,
        TXFLOW_FEE_TIER_FALLBACK,
        opts
      ),

    getAccountSummary: (account) => getAccountSummary(account),

    snapOrderPrice,

    snapOrderSize,

    calculateRoe,

    remarkPosition,

    isLeverageEqual: (requested, reported) => {
      if (
        !isDecimalStringGreaterThan(requested, '0') ||
        !isDecimalStringGreaterThan(reported.leverage, '0')
      ) {
        throw new PerpsError(
          PerpsErrorCode.ValidationError,
          'Leverage must be above zero'
        )
      }
      return isDecimalStringEqual(requested, reported.leverage)
    },

    triggerOrders: { modifyCanChangeType: true },

    estimateLiquidationPrice: estimateLiquidationPriceAtMarketRate,

    // TxFlow's isolated-margin floor is not published; it has its own
    // `preCheckIsolatedMarginAdjust` read for that.
    positionRemovableMargin: () => undefined,

    projectConfig: (
      config: AccountConfig,
      setup: SetupAction[]
    ): AccountConfigSetting[] => {
      if (config.provider !== TXFLOW_PROVIDER_KEY) {
        throw new PerpsError(
          PerpsErrorCode.SDKError,
          `txflowProvider.projectConfig received config for provider '${config.provider}'.`
        )
      }
      return projectTxflowConfigSettings(setup)
    },
  }
}

/**
 * Alias matching `@lifi/sdk`'s capitalised factory naming.
 *
 * @public
 */
export const TxFlow = txflowProvider
