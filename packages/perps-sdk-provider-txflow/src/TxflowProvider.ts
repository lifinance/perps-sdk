import {
  type ActionSignerContribution,
  agentKeyMethods,
  calculatePositionRoe,
  type DepositFlow,
  estimateLiquidationPriceAtMarketRate,
  getAgentToRevoke,
  isLeverageEqualToSetting,
  PerpsError,
  type PerpsProviderPlugin,
  type PerpsSDKClient,
  remarkPositionRoe,
  removeAgentOnRevoke,
  resolveQuote,
  type SDKRequestOptions,
  type SignActionsContext,
  type SignActionsResult,
  type StorageAdapter,
  snapPriceToMarketGrid,
  snapSizeToMarketGrid,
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
import { TXFLOW_FEE_TIER_FALLBACK, TXFLOW_PROVIDER_KEY } from './constants.js'
import type { TxflowContext } from './context.js'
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
import { requireVenue } from './utils/venue.js'

/**
 * Options for {@link txflowProvider}.
 *
 * @public
 */
export interface TxflowProviderOptions {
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
 * Account reads go directly to TxFlow's `/info`, on the host and network that
 * the backend publishes in its provider metadata. Write actions are EIP-712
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
  const agentStore = new TxflowAgentStore(options.storage)
  let boundClient: PerpsSDKClient | undefined

  const requireClient = (): PerpsSDKClient => {
    if (boundClient === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        'txflowProvider used before binding. Register it via ' +
          'createPerpsClient({ providers: [txflowProvider()] }).'
      )
    }
    return boundClient
  }

  const context = async (opts?: SDKRequestOptions): Promise<TxflowContext> => {
    const client = requireClient()
    return { client, apiUrl: (await requireVenue(client, opts)).apiUrl }
  }

  return {
    type: TXFLOW_PROVIDER_KEY,

    // REVOKE_AGENT stages a step only when every agent label is taken, so
    // `checkSetup` omits it from `ProviderSetup.checklist`.
    conditionalSetupActions: [ActionType.REVOKE_AGENT],

    bind: (client: PerpsSDKClient): void => {
      boundClient = client
    },

    ...agentKeyMethods(agentStore),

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
      // The backend frees a label only when this device's label is not
      // listed, so it never revokes the live agent of another device.
      if (action === ActionType.REVOKE_AGENT) {
        const agent = await agentStore.getOrCreate(address)
        return { params: { agentName: agentNameFor(agent.address) } }
      }
      // TxFlow revokes an agent by its label, so the label rides with the
      // address. With no stored agent there is nothing to revoke.
      if (action === ActionType.REVOKE_SESSION_AGENT) {
        const agent = await getAgentToRevoke(
          agentStore,
          address,
          TXFLOW_PROVIDER_KEY
        )
        return {
          params: {
            agentAddress: agent.address,
            agentName: agentNameFor(agent.address),
          },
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

    onExecuteResults: (
      address: Address,
      results: ActionResult[]
    ): Promise<void> => removeAgentOnRevoke(agentStore, address, results),

    getAccount: async (params, opts) =>
      getAccount(await context(opts), { address: params.address }, opts),

    accountExists: async (params, opts) =>
      getAccountExists(await context(opts), { address: params.address }, opts),

    // Bridge2 credits the address that sends the USDC, so the user's wallet
    // must send it: a LI.FI route that paid Bridge2 would credit LI.FI.
    getDepositFlow: async (_params, opts): Promise<DepositFlow> => {
      const { deposit } = await requireVenue(requireClient(), opts)
      return {
        kind: 'venueDepositPipeline',
        chainId: deposit.collateral.chainId,
        gasAsset: deposit.gas,
        collateral: deposit.collateral,
        bridgeAction: ActionType.DEPOSIT,
      }
    },

    getWithdrawableBalances: async (params, opts) =>
      getWithdrawableBalances(
        await context(opts),
        { address: params.address },
        opts
      ),

    getPositions: async (params, opts) =>
      getPositions(
        await context(opts),
        {
          address: params.address,
          marketId: params.marketId,
          limit: params.limit,
        },
        opts
      ),

    getMarketSettings: async (params, opts) =>
      getMarketSettings(
        await context(opts),
        { address: params.address, market: params.market },
        opts
      ),

    getAvailableToTrade: async (params, opts) =>
      getAvailableToTrade(
        await context(opts),
        { address: params.address, marketId: params.marketId },
        opts
      ),

    getOrders: async (params, opts) =>
      getOrders(
        await context(opts),
        {
          address: params.address,
          statuses: params.statuses,
          marketId: params.marketId,
          limit: params.limit,
          cursor: params.cursor,
        },
        opts
      ),

    getOrder: async (params, opts) =>
      getOrder(
        await context(opts),
        { address: params.address, id: params.id },
        opts
      ),

    getFills: async (params, opts) =>
      getFills(
        await context(opts),
        {
          address: params.address,
          limit: params.limit,
          cursor: params.cursor,
          startTime: params.startTime,
          endTime: params.endTime,
        },
        opts
      ),

    getActivity: async (params, opts) =>
      getActivity(
        await context(opts),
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
        requireClient(),
        TXFLOW_PROVIDER_KEY,
        params,
        TXFLOW_FEE_TIER_FALLBACK,
        opts
      ),

    getAccountSummary: (account) => getAccountSummary(account),

    snapOrderPrice: (market, price) =>
      snapPriceToMarketGrid(market, price, 'TxFlow'),

    snapOrderSize: snapSizeToMarketGrid,

    calculateRoe: calculatePositionRoe,

    remarkPosition: remarkPositionRoe,

    isLeverageEqual: isLeverageEqualToSetting,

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
