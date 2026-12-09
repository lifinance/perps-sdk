import {
  ACTIVE_ORDER_STATUSES,
  type ActionSignerContribution,
  buildFill,
  calculateTransferable,
  createWarnOnce,
  type DepositFlow,
  ETHEREUM_USDC,
  estimateLiquidationPriceAtMarketRate,
  getAssetRegistry,
  getBaseFeeTier,
  getMarketRegistry,
  getProviders,
  isAbortRejection,
  isDecimalStringEqual,
  isDecimalStringGreaterThan,
  isSpotCategory,
  localStorageAdapter,
  multiplyDecimalString,
  PerpsError,
  PerpsExecutionError,
  type PerpsProviderPlugin,
  type PerpsSDKClient,
  type ProviderAccountExistsParams,
  type ProviderGetAccountParams,
  type ProviderGetActivityParams,
  type ProviderGetAvailableToTradeParams,
  type ProviderGetDepositFlowParams,
  type ProviderGetDepositStatusParams,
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
  type ProviderGetWithdrawFlowParams,
  type ProviderWithdrawableBalance,
  paginateActivity,
  resolveBaseFeeTier,
  resolveQuote,
  resolveRetryPolicy,
  type SDKRequestOptions,
  type SignActionsContext,
  type SignActionsResult,
  type StorageAdapter,
  safeDecimalStringToNumber,
  subtractDecimalString,
  toAssetDisplay,
  toMarketDisplay,
  toPerpsMarketDisplay,
  unknownToDecimalString,
  type WithdrawFlow,
} from '@lifi/perps-sdk'
import type {
  AccountConfig,
  AccountConfigSetting,
  AccountResponse,
  AccountSummary,
  ActionResult,
  ActionStep,
  ActivitiesResponse,
  ActivityItem,
  AvailableToTrade,
  DepositActivity,
  DepositStatus,
  FeeTier,
  Fill,
  FillsResponse,
  FundingActivity,
  LiquidationActivity,
  MarginHealth,
  MarketDisplay,
  MarketSettings,
  OndoAccountConfig,
  Order,
  OrdersResponse,
  PerpsMarketDisplay,
  PortfolioHistoryRange,
  PortfolioHistoryResponse,
  Position,
  PositionsResponse,
  Quote,
  SetupAction,
  SigningMethod,
  WithdrawalActivity,
} from '@lifi/perps-types'
import {
  ActionType,
  ActivityType,
  MarginMode,
  PerpsErrorCode,
  UserActionStatus,
} from '@lifi/perps-types'
import { type Address, getAddress } from 'viem'
import { projectOndoConfigSettings } from './accountConfig.js'
import { getAccountSummary } from './accountSummary.js'
import { hasOndoApiKeyScopes, OndoApiKeyStore } from './auth/OndoApiKeyStore.js'
import { OndoClockDrift } from './auth/OndoClockDrift.js'
import { OndoTokenStore } from './auth/OndoTokenStore.js'
import {
  ondoSessionRejectedError,
  ondoSessionRequiredError,
  requireOndoSessionToken,
} from './auth/sessionToken.js'
import { ondoSignActions } from './auth/signActions.js'
import {
  DEFAULT_ONDO_API_URL,
  ONDO_PRIVACY_VERSION,
  ONDO_PROVIDER_KEY,
  ONDO_TERMS_VERSION,
} from './constants.js'
import type { OndoAuthToken } from './types/auth.js'
import type {
  OndoAccountFeeTier,
  OndoAccountInfo,
  OndoAccountReferral,
  OndoAddressBookResult,
  OndoBalanceSummary,
  OndoFill,
  OndoFundingFeeTransfer,
  OndoLeverage,
  OndoLiquidationEvent,
  OndoMaxOrderSizesRes,
  OndoOrder,
  OndoPortfolioGraphPoint,
  OndoPortfolioSummary,
  OndoPosition,
  OndoRestMarkPrice,
  OndoTwapOrder,
  OndoWalletDeposit,
  OndoWalletWithdrawal,
} from './types/wire.js'
import {
  decodeActivityCursor,
  encodeActivityCursor,
} from './utils/activityCursor.js'
import {
  type ApiParams,
  ONDO_RETRY_DEFAULTS,
  OndoApiClient,
  OndoApiError,
  type OndoPage,
  OndoSessionExpiredError,
} from './utils/apiClient.js'
import { fetchFillLeverages } from './utils/fillLeverages.js'
import {
  listOndoDepositAddress,
  mapDepositActivity,
  mapFill,
  mapFundingActivity,
  mapLiquidationActivity,
  mapOpenPositions,
  mapOrder,
  mapWithdrawalActivity,
  ondoAvailableToTrade,
  ondoWithdrawableBalances,
  positionRemovableMargin,
  requireOndoCollateralAsset,
  snapOrderPrice,
  snapOrderSize,
} from './utils/index.js'
import { resolveDepositStatus } from './utils/mapActivity.js'
import { mapPortfolioHistory } from './utils/mapPortfolioHistory.js'
import { calculateRoe, remarkPosition } from './utils/mapPosition.js'
import {
  decodeOrderCursor,
  encodeOrderCursor,
  isOrderPageLimit,
  type OndoOrderCursor,
  type OrderPageCursor,
  type OrderSource,
} from './utils/orderCursor.js'

interface OrderEntry {
  raw: OndoOrder | OndoTwapOrder
  order: Order
  time: number
}

/** The rows of one order source from `offset` of its venue page, `undefined` where a row is dropped. */
interface OrderFeed {
  source: OrderSource
  position: OrderPageCursor | undefined
  nextCursor: string | undefined
  offset: number
  entries: (OrderEntry | undefined)[]
  index: number
}

const resolveFeedHead = (feed: OrderFeed): OrderEntry | undefined => {
  for (; feed.index < feed.entries.length; feed.index++) {
    const entry = feed.entries[feed.index]
    if (entry !== undefined) {
      return entry
    }
  }
  return undefined
}

/** The venue graph presets, narrowest first. */
const PORTFOLIO_GRAPH_RANGES: readonly PortfolioHistoryRange[] = [
  '24h',
  '7d',
  '30d',
  'all',
]

/**
 * Construction options for the Ondo {@link PerpsProviderPlugin}.
 *
 * @public
 */
export interface OndoProviderOptions {
  /** Ondo REST base URL. Defaults to production; pass the sandbox URL to override. */
  apiUrl?: string
  /** Session-token persistence backend. Defaults to browser `localStorage`. */
  storage?: StorageAdapter
}

// `marginRatio` above 1 triggers liquidation (docs.ondoperps.xyz/risk-measures).
const LIQUIDATION_THRESHOLD = '1'

/**
 * Ondo provider plugin factory. Returns an object implementing
 * {@link PerpsProviderPlugin}, mirroring `lighterProvider()`.
 *
 * Per-user reads call Ondo's REST API directly — every one requires the
 * session JWT obtained through the SIWE login and stored in the token store.
 * A data read throws `PerpsErrorCode.SetupRequired` when no session is stored
 * and `PerpsErrorCode.Unauthorized` when Ondo rejects the stored session. A
 * status read (`getAccount`, `accountExists`, `getDepositFlow`,
 * `getDepositStatus`, `getWithdrawFlow`) returns the logged-out state instead.
 *
 * @example
 * ```ts
 * const client = createPerpsClient({
 *   apiKey: 'your-api-key',
 *   providers: [ondoProvider()],
 * })
 * ```
 * @public
 */
export const ondoProvider = (
  options: OndoProviderOptions = {}
): PerpsProviderPlugin => {
  // Late-bind slot: the factory runs before the client exists, so `bind`
  // assigns this once during createPerpsClient and the read methods read it.
  let boundClient: PerpsSDKClient | undefined

  const requireClient = (): PerpsSDKClient => {
    if (boundClient === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        'ondoProvider used before binding. Register it via ' +
          'createPerpsClient({ providers: [ondoProvider()] }).'
      )
    }
    return boundClient
  }

  const apiUrl = options.apiUrl ?? DEFAULT_ONDO_API_URL
  const storage = options.storage ?? localStorageAdapter
  const tokenStore = new OndoTokenStore(storage, apiUrl)
  const apiKeyStore = new OndoApiKeyStore(storage, apiUrl)

  const apiClient = (opts?: SDKRequestOptions): OndoApiClient => {
    const client = requireClient()
    return new OndoApiClient(apiUrl, {
      signal: opts?.signal,
      policy: resolveRetryPolicy(
        ONDO_RETRY_DEFAULTS,
        client.config.retry,
        ONDO_PROVIDER_KEY
      ),
      fetchImpl: client.config.fetch,
    })
  }

  const clockDrift = new OndoClockDrift(storage, apiUrl, apiClient)

  const marketRegistry = () =>
    getMarketRegistry(requireClient(), ONDO_PROVIDER_KEY)

  const warnDroppedOrder = createWarnOnce()
  const warnWiderGraphReadOnce = createWarnOnce()

  /**
   * Map one venue row, or drop it. A row the mapper rejects, such as a
   * lifecycle state the SDK does not carry, costs only its own row instead of
   * the whole page. Each distinct mapper message warns once.
   */
  const mapOrderOrDrop = (
    raw: OndoOrder | OndoTwapOrder,
    market: MarketDisplay
  ): Order | undefined => {
    try {
      return mapOrder(raw, market)
    } catch (error) {
      if (!(error instanceof PerpsError)) {
        throw error
      }
      warnDroppedOrder(
        error.message,
        `[${ONDO_PROVIDER_KEY}] dropped order row: ${error.message}`
      )
      return undefined
    }
  }

  const requireMarketDisplay = (marketId: string): MarketDisplay =>
    toMarketDisplay(marketRegistry().require(marketId))
  // The droppable-row counterpart of `requireMarketDisplay`, for the history
  // surfaces where an id the backend market list does not hold must cost only
  // its own row. The registry warns once per unresolved id.
  const marketDisplay = (marketId: string): MarketDisplay | undefined => {
    const market = marketRegistry().get(marketId)
    return market === undefined ? undefined : toMarketDisplay(market)
  }
  const requirePerpsMarketDisplay = (marketId: string): PerpsMarketDisplay =>
    toPerpsMarketDisplay(marketRegistry().require(marketId))

  const emptyConfig: OndoAccountConfig = {
    provider: ONDO_PROVIDER_KEY,
    loggedIn: false,
    termsAccepted: false,
    apiKeyRegistered: false,
    referralSet: false,
    depositAddress: null,
    pooledCollateral: false,
  }

  const loggedOutAccount = (
    address: Address,
    feeTier: FeeTier
  ): AccountResponse => ({
    provider: ONDO_PROVIDER_KEY,
    address,
    balances: [],
    collateralBalances: [],
    positions: [],
    marginUsed: '0',
    unrealizedPnl: '0',
    feeTier,
    config: emptyConfig,
  })

  const getReferral = (client: OndoApiClient, token: OndoAuthToken) =>
    client.get<OndoAccountReferral | null>('/v1/account/referral', {
      authToken: token.token,
    })

  // Runs an authenticated read against a live session. `noSession` answers
  // when no token is stored; `rejected` answers after the venue rejects the
  // stored token mid-call (`OndoSessionExpiredError`), which is evicted first
  // so a rotated session never soft-locks the UI behind a token that looks
  // valid locally.
  const withSession = async <T>(
    address: Address,
    fallback: {
      noSession: () => T | Promise<T>
      rejected: (cause: OndoSessionExpiredError) => T | Promise<T>
    },
    fn: (token: OndoAuthToken) => Promise<T>
  ): Promise<T> => {
    const token = await tokenStore.get(address)
    if (token === null) {
      return fallback.noSession()
    }
    try {
      return await fn(token)
    } catch (err) {
      if (err instanceof OndoSessionExpiredError) {
        await tokenStore.remove(address, token.token)
        return fallback.rejected(err)
      }
      throw err
    }
  }

  const sessionRequired = (read: string) => (): never => {
    throw ondoSessionRequiredError(
      `Ondo ${read} requires a session token. Run the SIWE login first.`
    )
  }

  const sessionRejected =
    (read: string) =>
    (cause: OndoSessionExpiredError): never => {
      throw ondoSessionRejectedError(read, cause)
    }

  // A data read throws the account's state: an empty result would be
  // indistinguishable from an account with no data.
  const dataRead = (read: string) => ({
    noSession: sessionRequired(read),
    rejected: sessionRejected(read),
  })

  // A status read reports the logged-out state whether the session is absent
  // or was rejected.
  const statusRead = <T>(loggedOut: () => T | Promise<T>) => ({
    noSession: loggedOut,
    rejected: loggedOut,
  })

  return {
    type: ONDO_PROVIDER_KEY,

    bind(client: PerpsSDKClient): void {
      boundClient = client
    },

    async getAccount(
      params: ProviderGetAccountParams,
      opts?: SDKRequestOptions
    ): Promise<AccountResponse> {
      const apiKey = await apiKeyStore.get(params.address)
      const apiKeyRegistered = apiKey !== null && hasOndoApiKeyScopes(apiKey)
      return withSession(
        params.address,
        statusRead(async () => {
          const feeTier = await getBaseFeeTier(
            requireClient(),
            ONDO_PROVIDER_KEY,
            'perps',
            opts
          )
          const account = loggedOutAccount(params.address, feeTier)
          return {
            ...account,
            config: { ...emptyConfig, apiKeyRegistered },
          }
        }),
        async (token) => {
          const client = apiClient(opts)
          const [
            { providers },
            balance,
            rawPositions,
            referral,
            account,
            depositAddress,
          ] = await Promise.all([
            getProviders(requireClient(), opts),
            client.get<OndoBalanceSummary>('/v1/perps/balance', {
              authToken: token.token,
            }),
            client.get<OndoPosition[] | null>('/v1/perps/positions', {
              authToken: token.token,
            }),
            getReferral(client, token),
            client.get<OndoAccountInfo>('/v1/account', {
              authToken: token.token,
            }),
            listOndoDepositAddress(client, token.token),
            marketRegistry().sync(),
          ])

          const collateralAsset = requireOndoCollateralAsset(providers)

          const positions: Position[] = mapOpenPositions(
            rawPositions ?? [],
            requirePerpsMarketDisplay
          )

          const walletBalance = unknownToDecimalString(
            balance.walletBalance,
            'balance.walletBalance',
            ONDO_PROVIDER_KEY
          )
          const referralRebateRate =
            typeof referral?.rebate === 'string'
              ? safeDecimalStringToNumber(referral.rebate)
              : referral?.rebate

          // The backend owns the collateral identity; the venue supplies its
          // wallet balance (locked margin in, unrealized PnL out).
          return {
            provider: ONDO_PROVIDER_KEY,
            address: params.address,
            balances: [],
            collateralBalances: isDecimalStringGreaterThan(walletBalance, '0')
              ? [
                  {
                    categoryId: ONDO_PROVIDER_KEY,
                    asset: collateralAsset,
                    units: balance.walletBalance,
                    valueUsd: balance.walletBalance,
                    price: '1',
                    transferable: calculateTransferable(
                      unknownToDecimalString(
                        balance.withdrawableMargin,
                        'balance.withdrawableMargin',
                        ONDO_PROVIDER_KEY
                      ),
                      walletBalance
                    ),
                  },
                ]
              : [],
            positions,
            marginUsed: balance.usedMargin,
            unrealizedPnl: balance.unrealizedPnl,
            feeTier: resolveBaseFeeTier(providers, ONDO_PROVIDER_KEY, 'perps'),
            config: {
              provider: ONDO_PROVIDER_KEY,
              loggedIn: true,
              authTokenExpiry: token.expirationSecs,
              termsAccepted:
                account.termsVersion === ONDO_TERMS_VERSION &&
                account.privacyVersion === ONDO_PRIVACY_VERSION,
              apiKeyRegistered,
              referralSet: referral !== null && referral !== undefined,
              ...(typeof referralRebateRate === 'number' &&
              Number.isFinite(referralRebateRate)
                ? { referralRebateRate }
                : {}),
              depositAddress,
              pooledCollateral: false,
              balance: {
                walletBalance: balance.walletBalance,
                unrealizedPnl: balance.unrealizedPnl,
                marginBalance: balance.marginBalance,
                usedMargin: balance.usedMargin,
                availableMargin: balance.availableMargin,
                withdrawableMargin: balance.withdrawableMargin,
              },
            },
          }
        }
      )
    },

    async getFeeTierForMarket(
      { address, market }: ProviderGetFeeTierForMarketParams,
      opts?: SDKRequestOptions
    ): Promise<FeeTier> {
      const type = isSpotCategory(market.categoryId) ? 'spot' : 'perps'
      return withSession(
        address,
        statusRead(() =>
          getBaseFeeTier(requireClient(), ONDO_PROVIDER_KEY, type, opts)
        ),
        async (token) => {
          const client = apiClient(opts)
          const [fees, referral] = await Promise.all([
            client.get<OndoAccountFeeTier>('/v1/perps/fee_tier', {
              authToken: token.token,
            }),
            type === 'perps' ? getReferral(client, token) : undefined,
          ])
          const feesByMarket =
            type === 'spot' ? fees.spotFeesByMarket : fees.perpsFeesByMarket
          if (
            feesByMarket == null ||
            !Object.hasOwn(feesByMarket, market.marketId)
          ) {
            const error = new PerpsError(
              PerpsErrorCode.ValidationError,
              `Ondo reports no fee rates for market ${market.marketId}.`
            )
            error.tool = ONDO_PROVIDER_KEY
            throw error
          }
          const { makerFee, takerFee } = feesByMarket[market.marketId]
          if (referral?.rebate === undefined) {
            return { maker: makerFee, taker: takerFee }
          }
          const discount = unknownToDecimalString(
            referral.rebate,
            'referral.rebate',
            ONDO_PROVIDER_KEY
          )
          if (
            isDecimalStringGreaterThan('0', discount) ||
            isDecimalStringGreaterThan(discount, '1')
          ) {
            const error = new PerpsError(
              PerpsErrorCode.SDKError,
              'Ondo referral.rebate must be between 0 and 1.'
            )
            error.tool = ONDO_PROVIDER_KEY
            throw error
          }
          const multiplier = subtractDecimalString('1', discount)
          const calculateNetFee = (fee: string) =>
            isDecimalStringGreaterThan(fee, '0')
              ? multiplyDecimalString(fee, multiplier)
              : fee
          return {
            maker: calculateNetFee(makerFee),
            taker: calculateNetFee(takerFee),
          }
        }
      )
    },

    async getWithdrawableBalances(
      params: ProviderGetWithdrawableBalancesParams,
      opts?: SDKRequestOptions
    ): Promise<ProviderWithdrawableBalance[]> {
      return withSession(
        params.address,
        dataRead('withdrawable balances read'),
        async (token) => {
          const client = apiClient(opts)
          const [{ providers }, balance, account] = await Promise.all([
            getProviders(requireClient(), opts),
            client.get<OndoBalanceSummary>('/v1/perps/balance', {
              authToken: token.token,
            }),
            client.get<OndoAccountInfo>('/v1/account', {
              authToken: token.token,
            }),
          ])
          return ondoWithdrawableBalances(
            requireOndoCollateralAsset(providers).id,
            balance,
            account.withdrawalFeeUSD
          )
        }
      )
    },

    /** Ondo is cross-only, so the venue reports leverage alone. */
    async getMarketSettings(
      params: ProviderGetMarketSettingsParams,
      opts?: SDKRequestOptions
    ): Promise<MarketSettings> {
      const { marketId, categoryId } = params.market
      if (categoryId !== ONDO_PROVIDER_KEY) {
        const error = new PerpsError(
          PerpsErrorCode.ValidationError,
          `Ondo market '${marketId}' in category '${categoryId}' is not a perps market`
        )
        error.tool = ONDO_PROVIDER_KEY
        throw error
      }
      return withSession(
        params.address,
        dataRead('market settings read'),
        async (token) => {
          const leverages = await apiClient(opts).get<OndoLeverage[]>(
            '/v1/perps/leverage',
            { params: { market: marketId }, authToken: token.token }
          )
          const row = leverages.find((r) => r.market === marketId)
          if (row === undefined) {
            const error = new PerpsError(
              PerpsErrorCode.SDKError,
              `Ondo returned no leverage for market '${marketId}'`
            )
            error.tool = ONDO_PROVIDER_KEY
            throw error
          }
          const leverage = unknownToDecimalString(
            row.leverage,
            'leverage',
            ONDO_PROVIDER_KEY
          )
          if (!isDecimalStringGreaterThan(leverage, '0')) {
            const error = new PerpsError(
              PerpsErrorCode.SDKError,
              `Ondo field \`leverage\` must be positive: '${row.leverage}'`
            )
            error.tool = ONDO_PROVIDER_KEY
            throw error
          }
          return {
            marginMode: MarginMode.CROSS,
            leverage,
          }
        }
      )
    },

    async getMarginHealth(
      params: ProviderGetMarginHealthParams,
      opts?: SDKRequestOptions
    ): Promise<MarginHealth> {
      return withSession(
        params.address,
        dataRead('margin health read'),
        async (token) => {
          const balance = await apiClient(opts).get<OndoBalanceSummary>(
            '/v1/perps/balance',
            { authToken: token.token }
          )
          // Ondo reports 9999 when the margin balance is zero or below.
          return {
            ratio: balance.marginRatio,
            liquidationThreshold: LIQUIDATION_THRESHOLD,
          }
        }
      )
    },

    async getAvailableToTrade(
      params: ProviderGetAvailableToTradeParams,
      opts?: SDKRequestOptions
    ): Promise<AvailableToTrade | undefined> {
      return withSession(
        params.address,
        dataRead('available-to-trade read'),
        async (token) => {
          const registry = marketRegistry()
          await registry.sync()
          const market = registry.require(params.marketId)
          const client = apiClient(opts)
          const [maxOrderSizes, leveragesRead, markPricesRead] =
            await Promise.allSettled([
              client
                .get<OndoMaxOrderSizesRes>('/v1/perps/max_order_size', {
                  params: { market: market.id, buffer: '1' },
                  authToken: token.token,
                })
                .catch((error: unknown) => {
                  if (
                    error instanceof OndoApiError &&
                    error.errorCode === 'insufficient_margin'
                  ) {
                    return null
                  }
                  throw error
                }),
              client.get<OndoLeverage[]>('/v1/perps/leverage', {
                params: { market: market.id },
                authToken: token.token,
              }),
              client.get<Record<string, OndoRestMarkPrice>>(
                '/v1/perps/mark_prices'
              ),
            ])
          if (maxOrderSizes.status === 'rejected') {
            throw maxOrderSizes.reason
          }
          const asset = toAssetDisplay(market.quoteAsset)
          // The zero result reads neither companion, so their failures do not apply.
          if (maxOrderSizes.value === null) {
            return {
              providerId: market.providerId,
              marketId: market.id,
              asset,
              buy: '0',
              sell: '0',
            }
          }
          if (leveragesRead.status === 'rejected') {
            throw leveragesRead.reason
          }
          if (markPricesRead.status === 'rejected') {
            throw markPricesRead.reason
          }
          const leverage = leveragesRead.value.find(
            (row) => row.market === market.id
          )
          const markPrice = markPricesRead.value[market.id]
          if (leverage === undefined || markPrice === undefined) {
            const error = new PerpsError(
              PerpsErrorCode.SDKError,
              `Ondo returned no ${leverage === undefined ? 'leverage' : 'mark price'} for market '${market.id}'`
            )
            error.tool = ONDO_PROVIDER_KEY
            throw error
          }
          return {
            providerId: market.providerId,
            marketId: market.id,
            asset,
            ...ondoAvailableToTrade(
              maxOrderSizes.value.percent100,
              leverage.leverage,
              markPrice.markPrice
            ),
          }
        }
      )
    },

    async accountExists(
      params: ProviderAccountExistsParams,
      opts?: SDKRequestOptions
    ): Promise<boolean> {
      return withSession(
        params.address,
        statusRead(() => false),
        async (token) => {
          await apiClient(opts).get('/v1/account', { authToken: token.token })
          return true
        }
      )
    },

    async getDepositFlow(
      params: ProviderGetDepositFlowParams,
      opts?: SDKRequestOptions
    ): Promise<DepositFlow> {
      // Ondo credits deposits to a per-user address the venue provisions behind
      // an authenticated session, so both the session and the address must exist
      // before a route has a recipient.
      return withSession<DepositFlow>(
        params.address,
        statusRead(
          (): DepositFlow => ({
            kind: 'setupRequired',
            setup: [ActionType.SIWE_LOGIN, ActionType.CREATE_DEPOSIT_ADDRESS],
          })
        ),
        async (token) => {
          const depositAddress = await listOndoDepositAddress(
            apiClient(opts),
            token.token
          )
          if (depositAddress === null) {
            return {
              kind: 'setupRequired',
              setup: [ActionType.CREATE_DEPOSIT_ADDRESS],
            }
          }
          return {
            kind: 'lifiSwap',
            destination: ETHEREUM_USDC,
            toAddress: depositAddress,
          }
        }
      )
    },

    async getDepositStatus(
      params: ProviderGetDepositStatusParams,
      opts?: SDKRequestOptions
    ): Promise<DepositStatus | undefined> {
      return withSession<DepositStatus | undefined>(
        params.address,
        statusRead(() => undefined),
        async (token) => {
          const deposits = await apiClient(opts).get<
            OndoWalletDeposit[] | null
          >('/v1/wallet/deposits', { authToken: token.token })
          return resolveDepositStatus(deposits ?? [], params)
        }
      )
    },

    async getWithdrawFlow(
      params: ProviderGetWithdrawFlowParams,
      opts?: SDKRequestOptions
    ): Promise<WithdrawFlow> {
      // Ondo sends a withdrawal only to an address-book entry, and the SDK
      // offers one destination: the login address.
      return withSession<WithdrawFlow>(
        params.address,
        statusRead(
          (): WithdrawFlow => ({
            kind: 'setupRequired',
            setup: [ActionType.SIWE_LOGIN, ActionType.ADD_WITHDRAWAL_ADDRESS],
          })
        ),
        async (token) => {
          const { addressBook } = await apiClient(
            opts
          ).get<OndoAddressBookResult>('/v1/wallet/address_book', {
            authToken: token.token,
          })
          const loginAddress = params.address.toLowerCase()
          const listed = (addressBook ?? []).some(
            (entry) => entry.withdrawalAddress.toLowerCase() === loginAddress
          )
          if (!listed) {
            return {
              kind: 'setupRequired',
              setup: [ActionType.ADD_WITHDRAWAL_ADDRESS],
            }
          }
          return { kind: 'ready', destination: getAddress(params.address) }
        }
      )
    },

    async getPositions(
      params: ProviderGetPositionsParams,
      opts?: SDKRequestOptions
    ): Promise<PositionsResponse> {
      return withSession<PositionsResponse>(
        params.address,
        dataRead('positions read'),
        async (token) => {
          const client = apiClient(opts)
          const [rawPositions] = await Promise.all([
            client.get<OndoPosition[] | null>('/v1/perps/positions', {
              authToken: token.token,
            }),
            marketRegistry().sync(),
          ])

          let positions: Position[] = mapOpenPositions(
            rawPositions ?? [],
            requirePerpsMarketDisplay
          )
          if (params.marketId !== undefined) {
            positions = positions.filter((p) => p.market.id === params.marketId)
          }

          return {
            provider: ONDO_PROVIDER_KEY,
            positions,
            pagination: {
              limit: params.limit ?? positions.length,
              hasMore: false,
            },
          }
        }
      )
    },

    async getOrders(
      params: ProviderGetOrdersParams,
      opts?: SDKRequestOptions
    ): Promise<OrdersResponse> {
      return withSession<OrdersResponse>(
        params.address,
        dataRead('orders read'),
        async (token) => {
          const statuses =
            params.statuses === undefined
              ? ACTIVE_ORDER_STATUSES
              : new Set(params.statuses)
          const active = [...statuses].some((status) =>
            ACTIVE_ORDER_STATUSES.has(status)
          )
          const terminal = [...statuses].some(
            (status) => !ACTIVE_ORDER_STATUSES.has(status)
          )
          const sources: OrderSource[] = []
          if (terminal) {
            sources.push('all')
          } else if (active) {
            sources.push('active')
          }
          if (active) {
            sources.push('twaps')
          }
          if (terminal) {
            sources.push('history')
          }
          if (params.limit !== undefined && !isOrderPageLimit(params.limit)) {
            throw new PerpsError(
              PerpsErrorCode.ValidationError,
              'Ondo order limit must be a positive safe integer'
            )
          }
          const previous = decodeOrderCursor(params.cursor)
          const next: OndoOrderCursor = {}
          const client = apiClient(opts)
          const queryParams: ApiParams = {}
          if (params.marketId !== undefined) {
            queryParams.market = params.marketId
          }
          if (params.limit !== undefined) {
            queryParams.limit = params.limit
          }
          const [pages] = await Promise.all([
            Promise.all(
              sources.map(async (source) => {
                const position =
                  source === 'twaps' ? undefined : previous?.[source]
                if (previous !== undefined && previous[source] === undefined) {
                  return undefined
                }
                if (source === 'twaps') {
                  const snapshot =
                    previous?.twaps ??
                    (await client.get<OndoTwapOrder[] | null>(
                      '/v1/perps/twap/orders/running',
                      {
                        authToken: token.token,
                        params:
                          params.marketId === undefined
                            ? {}
                            : { market: params.marketId },
                      }
                    )) ??
                    []
                  return {
                    source: 'twaps' as const,
                    position,
                    page: { result: snapshot, pageInfo: undefined },
                  }
                }
                const request = {
                  authToken: token.token,
                  params: {
                    ...queryParams,
                    ...(position?.cursor === undefined
                      ? {}
                      : { cursor: position.cursor }),
                    ...(position?.limit === undefined
                      ? {}
                      : { limit: position.limit }),
                  },
                }
                let page: OndoPage<OndoOrder | OndoTwapOrder>
                if (source === 'history') {
                  page = await client.getPage<OndoTwapOrder>(
                    '/v1/perps/twap/orders/history',
                    request
                  )
                } else {
                  page = await client.getPage<OndoOrder>('/v1/perps/orders', {
                    ...request,
                    params: {
                      ...request.params,
                      ...(source === 'active' ? { activeOnly: true } : {}),
                    },
                  })
                }
                return { source, position, page }
              })
            ),
            sources.length === 0 ? Promise.resolve() : marketRegistry().sync(),
          ])
          const buildOrderEntry = (
            raw: OndoOrder | OndoTwapOrder
          ): OrderEntry | undefined => {
            const market = marketDisplay(raw.market)
            if (
              market === undefined ||
              (params.marketId !== undefined && raw.market !== params.marketId)
            ) {
              return undefined
            }
            const order = mapOrderOrDrop(raw, market)
            return order === undefined || !statuses.has(order.status)
              ? undefined
              : { raw, order, time: Date.parse(order.createdAt) }
          }
          const feeds = pages.flatMap((result): OrderFeed[] => {
            if (result === undefined) {
              return []
            }
            const { source, position, page } = result
            const offset = position?.offset ?? 0
            const entries = page.result.slice(offset).map(buildOrderEntry)
            return [
              {
                source,
                position,
                nextCursor: page.pageInfo?.nextCursor,
                offset,
                // The running feed is one unpaged snapshot in no documented sequence.
                entries:
                  source === 'twaps'
                    ? entries
                        .filter((entry) => entry !== undefined)
                        .sort((a, b) => b.time - a.time)
                    : entries,
                index: 0,
              },
            ]
          })
          // Each paged venue source is newest first, so a row is the newest left
          // only while no exhausted source still has a next venue page.
          const orders: Order[] = []
          while (params.limit === undefined || orders.length < params.limit) {
            let newest: OrderFeed | undefined
            let newestEntry: OrderEntry | undefined
            let pending = false
            for (const feed of feeds) {
              const entry = resolveFeedHead(feed)
              if (entry === undefined) {
                pending ||= feed.nextCursor !== undefined
              } else if (
                newestEntry === undefined ||
                entry.time > newestEntry.time
              ) {
                newest = feed
                newestEntry = entry
              }
            }
            if (pending || newest === undefined || newestEntry === undefined) {
              break
            }
            orders.push(newestEntry.order)
            newest.index++
          }
          for (const feed of feeds) {
            const remaining = resolveFeedHead(feed) !== undefined
            if (feed.source === 'twaps') {
              if (remaining) {
                next.twaps = feed.entries
                  .slice(feed.index)
                  .flatMap((entry) =>
                    entry !== undefined && 'twapId' in entry.raw
                      ? [entry.raw]
                      : []
                  )
              }
            } else if (remaining) {
              const limit = feed.position?.limit ?? params.limit
              next[feed.source] = {
                offset: feed.offset + feed.index,
                ...(feed.position?.cursor === undefined
                  ? {}
                  : { cursor: feed.position.cursor }),
                ...(limit === undefined ? {} : { limit }),
              }
            } else if (feed.nextCursor !== undefined) {
              next[feed.source] = {
                offset: 0,
                cursor: feed.nextCursor,
              }
            }
          }
          const cursor = encodeOrderCursor(next)
          return {
            provider: ONDO_PROVIDER_KEY,
            orders,
            pagination: {
              limit: params.limit ?? orders.length,
              hasMore: cursor !== undefined,
              ...(cursor === undefined ? {} : { cursor }),
            },
          }
        }
      )
    },

    async getOrder(
      params: ProviderGetOrderParams,
      opts?: SDKRequestOptions
    ): Promise<Order> {
      return withSession(
        params.address,
        dataRead('order lookup'),
        async (token) => {
          const client = apiClient(opts)
          const [order] = await Promise.all([
            client
              .get<OndoOrder>(
                `/v1/perps/orders/${encodeURIComponent(params.id)}`,
                { authToken: token.token }
              )
              .catch((error: unknown) => {
                if (
                  !(error instanceof OndoApiError) ||
                  error.errorCode !== 'order_not_found'
                ) {
                  throw error
                }
                return client.get<OndoTwapOrder>(
                  `/v1/perps/twap/order/${encodeURIComponent(params.id)}`,
                  { authToken: token.token }
                )
              }),
            marketRegistry().sync(),
          ])
          const mapped = mapOrder(order, requireMarketDisplay(order.market))
          if (mapped === undefined) {
            const error = new PerpsError(
              PerpsErrorCode.OrderNotFound,
              `Ondo order ${params.id} not found: the venue row is invalid`
            )
            error.tool = ONDO_PROVIDER_KEY
            throw error
          }
          return mapped
        }
      )
    },

    async getFills(
      params: ProviderGetFillsParams,
      opts?: SDKRequestOptions
    ): Promise<FillsResponse> {
      return withSession<FillsResponse>(
        params.address,
        dataRead('fills read'),
        async (token) => {
          const client = apiClient(opts)
          const queryParams: ApiParams = {}
          if (params.limit !== undefined) {
            queryParams.limit = params.limit
          }
          if (params.cursor !== undefined) {
            queryParams.cursor = params.cursor
          }
          const [page] = await Promise.all([
            client.getPage<OndoFill>('/v1/perps/fills', {
              params: queryParams,
              authToken: token.token,
            }),
            marketRegistry().sync(),
          ])

          const mapped = page.result.flatMap((fill): Fill[] => {
            const market = marketDisplay(fill.market)
            const mappedFill = market && mapFill(fill, market)
            return mappedFill ? [mappedFill] : []
          })
          const leverages = await fetchFillLeverages(
            client,
            token.token,
            mapped,
            opts?.signal
          )
          const items = mapped.map((fill) =>
            buildFill(fill, leverages.get(fill.market.id))
          )

          const nextCursor = page.pageInfo?.nextCursor
          return {
            provider: ONDO_PROVIDER_KEY,
            items,
            pagination: {
              limit: params.limit ?? items.length,
              hasMore: nextCursor !== undefined,
              ...(nextCursor === undefined ? {} : { cursor: nextCursor }),
            },
          }
        }
      )
    },

    async getActivity(
      params: ProviderGetActivityParams,
      opts?: SDKRequestOptions
    ): Promise<ActivitiesResponse> {
      return withSession<ActivitiesResponse>(
        params.address,
        dataRead('activity read'),
        async (token) => {
          const inputCursor = decodeActivityCursor(params.cursor)
          const client = apiClient(opts)
          const assetRegistry = getAssetRegistry(
            requireClient(),
            ONDO_PROVIDER_KEY
          )

          // Ondo publishes no account-to-account transfer history. Its
          // transfer surface moves value between the main and margin wallets
          // of one account, which `TransferActivity` excludes.
          const wantsType = (t: ActivityType): boolean =>
            params.type === undefined || params.type.includes(t)
          const shouldFetch = (
            t: ActivityType,
            key: 'fundings' | 'liquidations'
          ): boolean => {
            if (!wantsType(t)) {
              return false
            }
            if (inputCursor === undefined) {
              return true
            }
            const v = inputCursor[key]
            return typeof v === 'string' && v.length > 0
          }
          // `/v1/wallet/deposits` and `/v1/wallet/withdrawals` accept no
          // cursor and return the whole history in one response, so each is
          // fetched on the first page only. Its tail rides the cursor's
          // `overflow` list, which is what keeps a later page from either
          // re-fetching the list or losing the rows past the limit.
          const shouldFetchOnce = (t: ActivityType): boolean =>
            wantsType(t) && inputCursor === undefined
          const cursorParams = (
            key: 'fundings' | 'liquidations'
          ): ApiParams => {
            const v = inputCursor?.[key]
            return typeof v === 'string' && v.length > 0 ? { cursor: v } : {}
          }
          const emptyPage = <T>(): OndoPage<T> => ({
            result: [],
            pageInfo: undefined,
          })

          const [fundings, liquidations, deposits, withdrawals] =
            await Promise.all([
              shouldFetch(ActivityType.FUNDING, 'fundings')
                ? client.getPage<OndoFundingFeeTransfer>(
                    '/v1/perps/funding_fees',
                    {
                      params: cursorParams('fundings'),
                      authToken: token.token,
                    }
                  )
                : Promise.resolve(emptyPage<OndoFundingFeeTransfer>()),
              shouldFetch(ActivityType.LIQUIDATION, 'liquidations')
                ? client.getPage<OndoLiquidationEvent>(
                    '/v1/perps/liquidation_history',
                    {
                      params: cursorParams('liquidations'),
                      authToken: token.token,
                    }
                  )
                : Promise.resolve(emptyPage<OndoLiquidationEvent>()),
              shouldFetchOnce(ActivityType.DEPOSIT)
                ? client.get<OndoWalletDeposit[] | null>(
                    '/v1/wallet/deposits',
                    {
                      authToken: token.token,
                    }
                  )
                : Promise.resolve(null),
              shouldFetchOnce(ActivityType.WITHDRAWAL)
                ? client.get<OndoWalletWithdrawal[] | null>(
                    '/v1/wallet/withdrawals',
                    { authToken: token.token }
                  )
                : Promise.resolve(null),
              // Only the funding and liquidation rows name a market. A ledger
              // request alone must not pull the market list.
              wantsType(ActivityType.FUNDING) ||
              wantsType(ActivityType.LIQUIDATION)
                ? marketRegistry().sync()
                : Promise.resolve(),
              wantsType(ActivityType.DEPOSIT) ||
              wantsType(ActivityType.WITHDRAWAL)
                ? assetRegistry.sync()
                : Promise.resolve(),
            ])

          const items: ActivityItem[] = [
            ...fundings.result.flatMap((f): FundingActivity[] => {
              const market = marketDisplay(f.market)
              const activity =
                market === undefined ? null : mapFundingActivity(f, market)
              return activity === null ? [] : [activity]
            }),
            // A liquidation event that names no position is dropped: the
            // public contract guarantees a non-empty `liquidatedPositions`.
            ...liquidations.result
              .map((l) => mapLiquidationActivity(l, marketDisplay))
              .filter((a): a is LiquidationActivity => a !== null),
            ...(deposits ?? [])
              .map((deposit) => mapDepositActivity(deposit, assetRegistry))
              .filter((a): a is DepositActivity => a !== null),
            // A withdrawal Ondo reports as failed or cancelled moved no value,
            // and `WithdrawalActivity` carries no status to say so.
            ...(withdrawals ?? [])
              .map((withdrawal) =>
                mapWithdrawalActivity(withdrawal, assetRegistry)
              )
              .filter((a): a is WithdrawalActivity => a !== null),
          ]

          const page = paginateActivity(
            items,
            inputCursor?.overflow ?? [],
            params,
            (overflowTail) =>
              encodeActivityCursor({
                fundings: fundings.pageInfo?.nextCursor,
                liquidations: liquidations.pageInfo?.nextCursor,
                overflow: overflowTail,
              })
          )

          return {
            provider: ONDO_PROVIDER_KEY,
            items: page.items,
            pagination: page.pagination,
          }
        }
      )
    },

    async getPortfolioHistory(
      params: ProviderGetPortfolioHistoryParams,
      opts?: SDKRequestOptions
    ): Promise<PortfolioHistoryResponse> {
      return withSession<PortfolioHistoryResponse>(
        params.address,
        dataRead('portfolio history read'),
        async (token) => {
          const client = apiClient(opts)
          const readGraph = (range: PortfolioHistoryRange) =>
            client.get<OndoPortfolioGraphPoint[] | null>(
              '/v1/portfolio/summary/graph',
              { params: { range }, authToken: token.token }
            )
          const [graph, summary] = await Promise.all([
            readGraph(params.range),
            client.get<OndoPortfolioSummary>('/v1/portfolio/summary', {
              authToken: token.token,
            }),
          ])
          const { bounds } = params
          const native = mapPortfolioHistory(
            params.range,
            graph ?? [],
            summary,
            bounds
          )
          if (bounds === undefined || native.opening !== undefined) {
            return native
          }
          const nativeIndex = PORTFOLIO_GRAPH_RANGES.indexOf(params.range)
          for (const range of PORTFOLIO_GRAPH_RANGES.slice(nativeIndex + 1)) {
            let widerGraph: OndoPortfolioGraphPoint[] | null
            try {
              widerGraph = await readGraph(range)
            } catch (error) {
              // The native points are already usable, so a failed wider read
              // only costs the opening. A session rejection and a caller
              // abort still reject.
              if (
                error instanceof OndoSessionExpiredError ||
                isAbortRejection(error, opts?.signal) ||
                !(error instanceof PerpsError)
              ) {
                throw error
              }
              warnWiderGraphReadOnce(
                range,
                `[${ONDO_PROVIDER_KEY}] portfolio graph '${range}' read failed, so it gives no opening sample: ${error.message}`
              )
              continue
            }
            const wider = mapPortfolioHistory(
              params.range,
              widerGraph ?? [],
              summary,
              bounds
            )
            if (wider.opening !== undefined) {
              return wider
            }
          }
          return native
        }
      )
    },

    getQuote(
      params: ProviderGetQuoteParams,
      opts?: SDKRequestOptions
    ): Promise<Quote> {
      return resolveQuote(
        requireClient(),
        ONDO_PROVIDER_KEY,
        params,
        undefined,
        opts
      )
    },

    getAccountSummary(account: AccountResponse): AccountSummary {
      return getAccountSummary(account)
    },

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

    estimateLiquidationPrice: estimateLiquidationPriceAtMarketRate,

    positionRemovableMargin,

    projectConfig(
      config: AccountConfig,
      setup: SetupAction[]
    ): AccountConfigSetting[] {
      return projectOndoConfigSettings(config, setup)
    },

    async resolveActionRequest(
      action: ActionType,
      address: Address
    ): Promise<ActionSignerContribution> {
      if (action !== ActionType.WITHDRAWAL) {
        return {}
      }
      const token = await requireOndoSessionToken(tokenStore, address)
      return { params: { accountId: token.accountId } }
    },

    async signActions(
      method: SigningMethod,
      steps: ActionStep[],
      address: Address,
      ctx?: SignActionsContext
    ): Promise<SignActionsResult> {
      try {
        return await ondoSignActions(
          { client: apiClient(), tokenStore, apiKeyStore, clockDrift },
          method,
          steps,
          address,
          ctx
        )
      } catch (err) {
        const cause = err instanceof PerpsExecutionError ? err.cause : err
        if (cause instanceof OndoSessionExpiredError) {
          await tokenStore.remove(address)
        }
        throw err
      }
    },

    // The venue refusing an HMAC-signed request with Unauthorized means the
    // locally stored API key is dead (deleted or descoped venue-side); evict
    // it so REGISTER_API_KEY re-stages instead of every action failing. An
    // indeterminate or unverified result proves nothing about the key.
    // NonceExpired is Ondo refusing the HMAC timestamp: the device clock
    // drifted, so measure the drift and have core run the action again. A
    // failed measurement leaves the original refusal as the answer.
    async onExecuteResults(
      address: Address,
      results: ActionResult[]
    ): Promise<'retry' | undefined> {
      const unauthorized = results.some(
        (result) =>
          result.status === UserActionStatus.Failed &&
          result.errorCode === PerpsErrorCode.Unauthorized
      )
      if (unauthorized) {
        await apiKeyStore.remove(address)
      }
      const timestampRefused = results.some(
        (result) =>
          result.status === UserActionStatus.Failed &&
          result.errorCode === PerpsErrorCode.NonceExpired
      )
      if (timestampRefused && (await clockDrift.measure())) {
        return 'retry'
      }
      return undefined
    },
  }
}

/**
 * Alias matching `@lifi/sdk`'s capitalised factory naming (`EVM()`, `Lighter`).
 *
 * @public
 */
export const Ondo = ondoProvider
