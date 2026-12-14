import {
  type ActionSignerContribution,
  type DepositFlow,
  HYPERLIQUID_USDC,
  isDecimalStringEqual,
  isDecimalStringGreaterThan,
  isSpotCategory,
  isSubmittedOrAccepted,
  type LiquidationEstimateParams,
  PerpsError,
  PerpsErrorMessage,
  type PerpsProviderPlugin,
  type PerpsSDKClient,
  type ProviderAccountExistsParams,
  type ProviderGetAccountParams,
  type ProviderGetActivityParams,
  type ProviderGetAvailableToTradeParams,
  type ProviderGetFeeTierForMarketParams,
  type ProviderGetFillsParams,
  type ProviderGetMarginHealthParams,
  type ProviderGetMarketSettingsParams,
  type ProviderGetOrderParams,
  type ProviderGetOrdersParams,
  type ProviderGetPortfolioHistoryParams,
  type ProviderGetPositionsParams,
  type ProviderGetQuoteParams,
  type ProviderGetWithdrawableBalancesParams,
  type ProviderWithdrawableBalance,
  resolveQuote,
  type SDKRequestOptions,
  type SignActionsContext,
  type SignActionsResult,
  type StorageAdapter,
} from '@lifi/perps-sdk'
import {
  type AccountConfig,
  type AccountConfigSetting,
  type AccountResponse,
  type AccountSummary,
  type ActionResult,
  type ActionStep,
  ActionType,
  type ActivitiesResponse,
  type AvailableToTrade,
  type DecimalString,
  type FeeTier,
  type FillsResponse,
  type MarginHealth,
  type Market,
  type MarketSettings,
  type Order,
  type OrdersResponse,
  PerpsErrorCode,
  type PerpsMarket,
  PerpsSigner,
  type PortfolioHistoryResponse,
  type Position,
  type PositionsResponse,
  type Quote,
  type SetupAction,
  type SigningMethod,
} from '@lifi/perps-types'
import { type Address, type Hex, isAddress } from 'viem'
import { projectHyperliquidConfigSettings } from './accountConfig.js'
import { getAccountSummary } from './accountSummary.js'
import { DEFAULT_HYPERLIQUID_API_URL, PROVIDER_KEY } from './constants.js'
import { HyperliquidContextRef } from './context.js'
import { getAccount, getFeeTierForMarket } from './services/getAccount.js'
import { getAccountExists } from './services/getAccountExists.js'
import { getActivity } from './services/getActivity.js'
import { getAvailableToTrade } from './services/getAvailableToTrade.js'
import { getFills } from './services/getFills.js'
import { getMarginHealth } from './services/getMarginHealth.js'
import { getMarketSettings } from './services/getMarketSettings.js'
import { getOrder } from './services/getOrder.js'
import { getOrders } from './services/getOrders.js'
import { getPortfolioHistory } from './services/getPortfolioHistory.js'
import { getPositions } from './services/getPositions.js'
import { getWithdrawableBalances } from './services/getWithdrawableBalances.js'
import {
  type HyperliquidAgent,
  HyperliquidAgentStore,
} from './signers/HyperliquidAgentStore.js'
import { hyperliquidSignActions } from './signers/signActions.js'
import { validateHyperliquidTransferSteps } from './signers/validateTransferSteps.js'
import type { HlExtraAgents } from './types/index.js'
import { hlInfoOptions, infoRequest } from './utils/infoClient.js'
import { calculateLiquidationPrice } from './utils/liquidation.js'
import { calculateRoe, remarkPosition } from './utils/mapPosition.js'
import { snapOrderPrice, snapOrderSize } from './utils/orderFormatting.js'
import { positionRemovableMargin } from './utils/transferMargin.js'

/**
 * Options for {@link hyperliquidProvider}.
 *
 * @public
 */
export interface HyperliquidProviderOptions {
  /**
   * Base URL for the Hyperliquid REST surface. Defaults to
   * `https://api.hyperliquid.xyz`. Override to point at a custom or
   * third-party endpoint — e.g. a reverse proxy, a self-hosted mirror, or a
   * rate-limit-managed gateway in front of Hyperliquid.
   */
  apiUrl?: string
  /**
   * Storage adapter for the user's per-address Hyperliquid agent keypair.
   * Defaults to browser `localStorage`. Pass a custom adapter for SSR /
   * non-browser hosts or encrypted storage.
   */
  storage?: StorageAdapter
}

/**
 * Hyperliquid provider plugin extended with agent-keypair lifecycle methods.
 * Hyperliquid signs trading actions with a per-user agent wallet the user
 * approves via `APPROVE_AGENT`; the plugin owns that keypair's generation,
 * persistence, and revocation. The base {@link PerpsProviderPlugin} contract
 * stays provider-agnostic — this extension is opt-in for callers that
 * explicitly type against it (e.g. to surface a "revoke agent" affordance).
 * @public
 */
export interface HyperliquidPerpsProvider extends PerpsProviderPlugin {
  /**
   * Resolve the stored agent wallet address for a user.
   * @throws {PerpsError} With `AgentNotFound` when no agent has been created.
   */
  getAgentAddress(address: Address): Promise<Address>
  /** Return whether a persisted agent keypair exists for the user address. */
  hasAgent(address: Address): Promise<boolean>
  /**
   * Remove the user's persisted agent keypair and local authorization.
   * This does not submit an on-chain `APPROVE_AGENT` revocation.
   */
  removeAgent(address: Address): Promise<void>
  /**
   * Validate, persist, and return an existing agent private key for a user.
   * The returned private key is stored by the configured {@link StorageAdapter}.
   */
  importAgent(address: Address, privateKey: Hex): Promise<HyperliquidAgent>
}

/**
 * Factory for the Hyperliquid {@link PerpsProviderPlugin}.
 *
 * Account-specific state is read direct from `${apiUrl}/info`; enriched asset
 * metadata and public/shared data come from the LI.FI backend (Valkey-cached).
 * Pass to `createPerpsClient({ providers: [hyperliquidProvider()] })` and look
 * up via `client.getProvider('hyperliquid')`.
 *
 * Write actions are EIP-712 typed data signed by the user's Hyperliquid agent
 * keypair; the plugin owns that keypair (generation, storage, revocation) and
 * dispatches the agent-signed arm via `signActions`.
 *
 * @example
 * ```ts
 * const client = createPerpsClient({
 *   apiKey: 'your-api-key',
 *   providers: [hyperliquidProvider()],
 * })
 * ```
 * @public
 */
export function hyperliquidProvider(
  options: HyperliquidProviderOptions = {}
): HyperliquidPerpsProvider {
  const apiUrl = options.apiUrl ?? DEFAULT_HYPERLIQUID_API_URL
  const agentStore = new HyperliquidAgentStore(options.storage)
  const contextRef = new HyperliquidContextRef(apiUrl)

  const toLowerAddress = (value: unknown): string | null =>
    typeof value === 'string' && isAddress(value) ? value.toLowerCase() : null

  const toValidUntilMs = (value: unknown): number | null => {
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value
    }
    if (typeof value === 'string') {
      const parsed = Number(value)
      return Number.isFinite(parsed) ? parsed : null
    }
    return null
  }

  const isKnownExpiredRemoteAgent = async (
    address: Address,
    localAgentAddress: Address
  ): Promise<boolean> => {
    let context: ReturnType<typeof contextRef.require> | null = null
    try {
      context = contextRef.require()
    } catch {
      // Unbound provider (e.g. direct unit tests) cannot query /info.
      return false
    }
    const agents = await infoRequest<HlExtraAgents>(
      apiUrl,
      { type: 'extraAgents', user: address },
      hlInfoOptions(context.client)
    )
    const local = localAgentAddress.toLowerCase()
    const match = agents.find(
      (agent) => toLowerAddress(agent.address) === local
    ) as Record<string, unknown> | undefined
    if (!match) {
      return false
    }
    const validUntilMs = toValidUntilMs(match.validUntil)
    return validUntilMs !== null && validUntilMs <= Date.now()
  }

  const resolveApproveAgentAddress = async (
    address: Address
  ): Promise<Address> => {
    try {
      const localAgent = await agentStore.get(address)
      try {
        if (await isKnownExpiredRemoteAgent(address, localAgent.address)) {
          await agentStore.remove(address)
          return (await agentStore.getOrCreate(address)).address
        }
      } catch {
        // If the upstream extra-agent probe fails, keep the existing local key.
      }
      return localAgent.address
    } catch (error) {
      if (
        error instanceof PerpsError &&
        error.message === PerpsErrorMessage.AgentNotFound
      ) {
        return (await agentStore.getOrCreate(address)).address
      }
      throw error
    }
  }

  return {
    type: PROVIDER_KEY,

    // REVOKE_AGENT stages a step only when every named agent slot is taken,
    // so `checkSetup` omits it from `ProviderSetup.checklist` instead of
    // rendering it as a satisfied step.
    conditionalSetupActions: [ActionType.REVOKE_AGENT],

    bind: (client: PerpsSDKClient): void => contextRef.bind(client),

    getAgentAddress: async (address: Address): Promise<Address> =>
      (await agentStore.get(address)).address,

    hasAgent: (address: Address): Promise<boolean> => agentStore.has(address),

    removeAgent: (address: Address): Promise<void> =>
      agentStore.remove(address),

    importAgent: (
      address: Address,
      privateKey: Hex
    ): Promise<HyperliquidAgent> => agentStore.import(address, privateKey),

    resolveActionRequest: async (
      action: ActionType,
      address: Address,
      signer: PerpsSigner
    ): Promise<ActionSignerContribution> => {
      // APPROVE_AGENT is user-signed: the user authorises the agent, so the
      // agent address rides as a param (not signerAddress). The agent is
      // provisioned on first use so its address is known before the backend
      // builds the typed data.
      if (action === ActionType.APPROVE_AGENT) {
        const agentAddress = await resolveApproveAgentAddress(address)
        return { params: { agentAddress } }
      }
      // REVOKE_SESSION_AGENT targets the stored agent by address and never
      // provisions one: with no stored agent there is nothing to revoke.
      if (action === ActionType.REVOKE_SESSION_AGENT) {
        try {
          const agent = await agentStore.get(address)
          return { params: { agentAddress: agent.address } }
        } catch (error) {
          if (
            error instanceof PerpsError &&
            error.message === PerpsErrorMessage.AgentNotFound
          ) {
            throw new PerpsError(
              PerpsErrorCode.SDKError,
              `Nothing to revoke for '${action}' on '${PROVIDER_KEY}': no session agent is stored for ${address}.`
            )
          }
          throw error
        }
      }
      // SDK-signed actions (trades) carry the agent as the on-wire
      // signerAddress. User-signed actions (builder-fee, account mode,
      // withdrawal) contribute nothing — core submits under the user's own
      // address.
      if (signer === PerpsSigner.SDK) {
        const agent = await agentStore.get(address)
        return { signerAddress: agent.address }
      }
      return {}
    },

    validateActionSteps(steps, address, request) {
      return validateHyperliquidTransferSteps(steps, address, request, () =>
        contextRef.require()
      )
    },

    signActions: async (
      method: SigningMethod,
      steps: ActionStep[],
      address: Address,
      ctx?: SignActionsContext
    ): Promise<SignActionsResult> => ({
      signed: await hyperliquidSignActions(
        agentStore,
        method,
        steps,
        address,
        ctx
      ),
      executed: [],
    }),

    // A session-agent revoke the venue acknowledged leaves the stored key
    // unusable. An indeterminate or failed revoke keeps it.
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

    getAccount: (
      params: ProviderGetAccountParams,
      opts?: SDKRequestOptions
    ): Promise<AccountResponse> =>
      getAccount(contextRef.require(), { address: params.address }, opts),

    getFeeTierForMarket: (
      params: ProviderGetFeeTierForMarketParams,
      opts?: SDKRequestOptions
    ): Promise<FeeTier> =>
      getFeeTierForMarket(contextRef.require(), params, opts),

    accountExists: (
      params: ProviderAccountExistsParams,
      opts?: SDKRequestOptions
    ): Promise<boolean> =>
      getAccountExists(contextRef.require(), { address: params.address }, opts),

    // Hyperliquid credits the venue account from a deposit of its venue-chain
    // USDC whether or not the account exists yet, so the flow does not depend on
    // account state.
    getDepositFlow: async (): Promise<DepositFlow> => ({
      kind: 'lifiSwap',
      destination: HYPERLIQUID_USDC,
    }),

    getWithdrawableBalances: (
      params: ProviderGetWithdrawableBalancesParams,
      opts?: SDKRequestOptions
    ): Promise<ProviderWithdrawableBalance[]> =>
      getWithdrawableBalances(
        contextRef.require(),
        { address: params.address },
        opts
      ),

    getPositions: (
      params: ProviderGetPositionsParams,
      opts?: SDKRequestOptions
    ): Promise<PositionsResponse> =>
      getPositions(
        contextRef.require(),
        {
          address: params.address,
          marketId: params.marketId,
          limit: params.limit,
        },
        opts
      ),

    getMarketSettings: (
      params: ProviderGetMarketSettingsParams,
      opts?: SDKRequestOptions
    ): Promise<MarketSettings> =>
      getMarketSettings(
        contextRef.require(),
        { address: params.address, market: params.market },
        opts
      ),

    getAvailableToTrade: (
      params: ProviderGetAvailableToTradeParams,
      opts?: SDKRequestOptions
    ): Promise<AvailableToTrade | undefined> =>
      getAvailableToTrade(
        contextRef.require(),
        { address: params.address, marketId: params.marketId },
        opts
      ),

    getMarginHealth: (
      params: ProviderGetMarginHealthParams,
      opts?: SDKRequestOptions
    ): Promise<MarginHealth | undefined> =>
      getMarginHealth(
        contextRef.require(),
        { address: params.address, categoryId: params.categoryId },
        opts
      ),

    getOrders: (
      params: ProviderGetOrdersParams,
      opts?: SDKRequestOptions
    ): Promise<OrdersResponse> =>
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

    getOrder: (
      params: ProviderGetOrderParams,
      opts?: SDKRequestOptions
    ): Promise<Order> =>
      getOrder(
        contextRef.require(),
        { address: params.address, id: params.id },
        opts
      ),

    getFills: (
      params: ProviderGetFillsParams,
      opts?: SDKRequestOptions
    ): Promise<FillsResponse> =>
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

    getActivity: (
      params: ProviderGetActivityParams,
      opts?: SDKRequestOptions
    ): Promise<ActivitiesResponse> =>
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

    getPortfolioHistory: (
      params: ProviderGetPortfolioHistoryParams,
      opts?: SDKRequestOptions
    ): Promise<PortfolioHistoryResponse> =>
      getPortfolioHistory(contextRef.require(), params, opts),

    getQuote: (
      params: ProviderGetQuoteParams,
      opts?: SDKRequestOptions
    ): Promise<Quote> =>
      resolveQuote(
        contextRef.require().client,
        PROVIDER_KEY,
        params,
        undefined,
        opts
      ),

    getAccountSummary: (
      account: AccountResponse,
      positions: Position[]
    ): AccountSummary => getAccountSummary(account, positions),

    snapOrderPrice: (market: Market, price: DecimalString): DecimalString =>
      snapOrderPrice(
        price,
        market.szDecimals,
        isSpotCategory(market.categoryId) ? 'spot' : undefined
      ),

    snapOrderSize: (market: Market, size: DecimalString): DecimalString =>
      snapOrderSize(size, market.szDecimals),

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

    estimateLiquidationPrice: (
      market: PerpsMarket,
      params: LiquidationEstimateParams
    ): string | undefined =>
      calculateLiquidationPrice(params, market.maxLeverage),

    positionRemovableMargin,

    projectConfig: (
      config: AccountConfig,
      setup: SetupAction[]
    ): AccountConfigSetting[] => {
      if (config.provider !== PROVIDER_KEY) {
        throw new PerpsError(
          PerpsErrorCode.SDKError,
          `hyperliquidProvider.projectConfig received config for provider ` +
            `'${config.provider}'.`
        )
      }
      return projectHyperliquidConfigSettings(config, setup)
    },
  }
}
