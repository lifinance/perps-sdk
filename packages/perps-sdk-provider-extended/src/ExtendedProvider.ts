import {
  ACTIVE_ORDER_STATUSES,
  type ActionSignerContribution,
  calculateTransferable,
  compareDecimalStrings,
  createWarnOnce,
  type DepositFlow,
  DISABLED_RETRY,
  estimateLiquidationPriceAtMarketRate,
  getBaseFeeTier,
  getMarket,
  getMarketRegistry,
  getProviders,
  isAbortRejection,
  isDecimalStringGreaterThan,
  isSpotCategory,
  localStorageAdapter,
  PerpsError,
  type PerpsProviderPlugin,
  type PerpsSDKClient,
  type ProviderAccountExistsParams,
  type ProviderGetAccountParams,
  type ProviderGetActivityParams,
  type ProviderGetDepositFlowParams,
  type ProviderGetFeeTierForMarketParams,
  type ProviderGetFillsParams,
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
  type ResolvedRetryPolicy,
  resolveBaseFeeTier,
  resolveQuote,
  resolveRetryPolicy,
  type SDKRequestOptions,
  type SignActionsContext,
  type SignActionsResult,
  type StorageAdapter,
  toMarketDisplay,
  toPerpsMarketDisplay,
  unknownToDecimalString,
  type WithdrawFlow,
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
  type ActivityItem,
  ActivityType,
  type Address,
  type ExtendedAccountConfig,
  type FeeTier,
  type FillsResponse,
  MarginMode,
  type MarketDisplay,
  type MarketSettings,
  type Order,
  type OrdersResponse,
  PerpsErrorCode,
  type PortfolioHistoryRange,
  type PortfolioHistoryResponse,
  type Position,
  type PositionsResponse,
  type Quote,
  type SetupAction,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import { getAddress } from 'viem'
import { projectExtendedConfigSettings } from './accountConfig.js'
import { getAccountSummary } from './accountSummary.js'
import { validateExtendedDepositSteps } from './auth/deposit.js'
import {
  ExtendedCredentialStore,
  type ExtendedCredentials,
} from './auth/ExtendedCredentialStore.js'
import { extendedSignActions } from './auth/signActions.js'
import {
  DEFAULT_EXTENDED_API_URL,
  EXTENDED_ACCOUNT_FEE_TIMEOUT_MS,
  EXTENDED_ACCOUNT_FEE_TTL_MS,
  EXTENDED_DEFAULT_FEE_MARKET,
  EXTENDED_DEFAULT_PAGE_LIMIT,
  EXTENDED_DEPOSIT_COLLATERAL,
  EXTENDED_DEPOSIT_GAS,
  EXTENDED_PROVIDER_KEY,
  EXTENDED_SIGNING_DOMAIN,
} from './constants.js'
import { EXTENDED_MAINNET_STARK_DOMAIN } from './signing/starkMessageHash.js'
import type {
  ExtendedAssetOperation,
  ExtendedBalance,
  ExtendedChartInterval,
  ExtendedChartPoint,
  ExtendedFeeRate,
  ExtendedFundingPayment,
  ExtendedLeverage,
  ExtendedOrder,
  ExtendedPnlType,
  ExtendedPosition,
  ExtendedTrade,
  ExtendedTradeQueryType,
} from './types/wire.js'
import {
  decodeActivityCursor,
  type ExtendedActivitySource,
  encodeActivityCursor,
} from './utils/activityCursor.js'
import {
  EXTENDED_RETRY_DEFAULTS,
  ExtendedApiClient,
  ExtendedApiError,
  type ExtendedPage,
} from './utils/apiClient.js'
import { requireExtendedCollateralAsset } from './utils/collateralAsset.js'
import {
  mapAssetOperation,
  mapFundingPayment,
  mapLiquidationTrade,
} from './utils/mapActivity.js'
import { mapFeeRate } from './utils/mapFeeRate.js'
import { mapFill } from './utils/mapFill.js'
import { mapOrder } from './utils/mapOrder.js'
import { mapPortfolioHistory } from './utils/mapPortfolioHistory.js'
import {
  calculateRoe,
  mapPosition,
  remarkPosition,
} from './utils/mapPosition.js'
import { snapOrderPrice, snapOrderSize } from './utils/orderFormatting.js'

/**
 * Construction options for the Extended {@link PerpsProviderPlugin}.
 *
 * @public
 */
export interface ExtendedProviderOptions {
  /** Extended host that the signatures and stored credentials name. Defaults to mainnet. */
  apiUrl?: string
  /**
   * Where the account requests go. Defaults to the LI.FI API's Extended proxy,
   * because Extended answers no CORS preflight, or to `apiUrl` when it is set.
   */
  requestUrl?: string
  /** Credential persistence backend. Defaults to browser `localStorage`. */
  storage?: StorageAdapter
}

// Without credentials on this device both steps run; on a new device the
// onboarding returns the existing account.
const EXTENDED_SETUP = [
  ActionType.CREATE_ACCOUNT,
  ActionType.REGISTER_API_KEY,
] as const

const isUnauthorized = (error: unknown): error is ExtendedApiError =>
  error instanceof ExtendedApiError &&
  error.code === PerpsErrorCode.Unauthorized

const OPEN_ORDERS_CURSOR = 'open:'
type ChartRange = Exclude<PortfolioHistoryRange, '24h'>
const CHART_RANGES: readonly ChartRange[] = ['7d', '30d', 'all']
const CHART_INTERVALS: Record<ChartRange, ExtendedChartInterval> = {
  '7d': 'WEEK',
  '30d': 'MONTH',
  all: 'ALL',
}
const TOTAL_PNL: ExtendedPnlType = 'TOTAL_PNL'
const LIQUIDATION_TRADES: ExtendedTradeQueryType = 'liquidation'
const DELEVERAGE_TRADES: ExtendedTradeQueryType = 'deleverage'

const venueError = (code: PerpsErrorCode, message: string): PerpsError => {
  const error = new PerpsError(code, message)
  error.tool = EXTENDED_PROVIDER_KEY
  return error
}

/**
 * Extended provider plugin factory.
 *
 * Every account request carries the account's API key from the credential
 * store. By default it goes through the LI.FI API's Extended proxy, which
 * forwards the key and does not keep it. A data read throws `SetupRequired` when this device holds no
 * credentials and `Unauthorized` when Extended refuses the stored API key,
 * which is removed first. A status read (`getAccount`, `accountExists`)
 * reports the state without credentials instead.
 *
 * @example
 * ```ts
 * const client = createPerpsClient({
 *   apiKey: 'your-api-key',
 *   providers: [extendedProvider()],
 * })
 * ```
 * @public
 */
export const extendedProvider = (
  options: ExtendedProviderOptions = {}
): PerpsProviderPlugin => {
  let boundClient: PerpsSDKClient | undefined

  const requireClient = (): PerpsSDKClient => {
    if (boundClient === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        'extendedProvider used before binding. Register it via ' +
          'createPerpsClient({ providers: [extendedProvider()] }).'
      )
    }
    return boundClient
  }

  const apiUrl = (options.apiUrl ?? DEFAULT_EXTENDED_API_URL).replace(/\/$/, '')
  const credentialStore = new ExtendedCredentialStore(
    options.storage ?? localStorageAdapter,
    apiUrl
  )

  // The API key that Extended refused on a signed step, read by `onExecuteResults`.
  const refusedApiKeys = new Map<string, string>()

  const apiClient = (
    opts?: SDKRequestOptions,
    onRefusedApiKey?: (apiKey: string) => void,
    policy?: ResolvedRetryPolicy
  ): ExtendedApiClient => {
    const client = requireClient()
    const requestUrl = (
      options.requestUrl ??
      options.apiUrl ??
      `${client.config.apiUrl.replace(/\/$/, '')}/extended`
    ).replace(/\/$/, '')
    return new ExtendedApiClient(requestUrl, {
      signal: opts?.signal,
      proxied: requestUrl !== apiUrl,
      policy:
        policy ??
        resolveRetryPolicy(
          EXTENDED_RETRY_DEFAULTS,
          client.config.retry,
          EXTENDED_PROVIDER_KEY
        ),
      fetchImpl: client.config.fetch,
      onRefusedApiKey,
    })
  }

  const marketRegistry = () =>
    getMarketRegistry(requireClient(), EXTENDED_PROVIDER_KEY)

  const warnDroppedOrder = createWarnOnce()
  const warnFeeFallback = createWarnOnce()
  const accountFeeTiers = new Map<
    string,
    { feeTier: FeeTier | undefined; expiresAt: number }
  >()
  const warnWiderChartReadOnce = createWarnOnce()

  const ordersPage = (
    orders: Order[],
    limit: number,
    cursor: string | undefined
  ): OrdersResponse => ({
    provider: EXTENDED_PROVIDER_KEY,
    orders,
    pagination: {
      limit,
      hasMore: cursor !== undefined,
      ...(cursor === undefined ? {} : { cursor }),
    },
  })

  const mapOrderOrDrop = (
    raw: ExtendedOrder,
    market: MarketDisplay
  ): Order[] => {
    try {
      return mapOrder(raw, market)
    } catch (error) {
      if (!(error instanceof PerpsError)) {
        throw error
      }
      warnDroppedOrder(
        error.message,
        `[${EXTENDED_PROVIDER_KEY}] dropped order row: ${error.message}`
      )
      return []
    }
  }

  const marketDisplay = (marketId: string): MarketDisplay | undefined => {
    const market = marketRegistry().get(marketId)
    return market === undefined ? undefined : toMarketDisplay(market)
  }

  const mapPositions = (rows: ExtendedPosition[]): Position[] =>
    rows.flatMap((row) => {
      const position = mapPosition(
        row,
        toPerpsMarketDisplay(marketRegistry().require(row.market))
      )
      return position === undefined ? [] : [position]
    })

  // Runs a read with the stored credentials. `missing` answers when this
  // device holds none; `rejected` answers after Extended refuses the API key,
  // which is removed first so the setup step stages again. When a newer key
  // was stored meanwhile, the read runs once more with it.
  const withCredentials = async <T>(
    address: Address,
    fallback: {
      missing: () => T | Promise<T>
      rejected: () => T | Promise<T>
    },
    fn: (credentials: ExtendedCredentials) => Promise<T>,
    retried = false
  ): Promise<T> => {
    const credentials = await credentialStore.get(address)
    if (credentials === null) {
      return fallback.missing()
    }
    try {
      return await fn(credentials)
    } catch (error) {
      if (!isUnauthorized(error)) {
        throw error
      }
      const removed = await credentialStore.remove(address, credentials.apiKey)
      if (
        !removed &&
        !retried &&
        (await credentialStore.get(address)) !== null
      ) {
        return withCredentials(address, fallback, fn, true)
      }
      return fallback.rejected()
    }
  }

  const dataRead = (read: string) => ({
    missing: (): never => {
      throw venueError(
        PerpsErrorCode.SetupRequired,
        `Extended ${read} requires the account credentials on this device. Run the Extended setup.`
      )
    },
    rejected: (): never => {
      throw venueError(
        PerpsErrorCode.Unauthorized,
        `Extended refused the stored API key for the ${read}. Run the Extended setup again.`
      )
    },
  })

  const statusRead = <T>(withoutCredentials: () => T | Promise<T>) => ({
    missing: withoutCredentials,
    rejected: withoutCredentials,
  })

  const emptyAccount = (
    address: Address,
    config: ExtendedAccountConfig,
    feeTier: FeeTier
  ): AccountResponse => ({
    provider: EXTENDED_PROVIDER_KEY,
    address,
    balances: [],
    collateralBalances: [],
    positions: [],
    marginUsed: '0',
    unrealizedPnl: '0',
    feeTier,
    config,
  })

  const accountWithoutCredentials = async (
    address: Address,
    opts?: SDKRequestOptions
  ): Promise<AccountResponse> =>
    emptyAccount(
      address,
      {
        provider: EXTENDED_PROVIDER_KEY,
        apiKeyRegistered: false,
        accountCreated: await credentialStore.isAccountCreated(address),
        pooledCollateral: false,
      },
      await getBaseFeeTier(
        requireClient(),
        EXTENDED_PROVIDER_KEY,
        'perps',
        opts
      )
    )

  // Extended answers 404 for the balance of an account that holds nothing.
  const readBalance = (
    client: ExtendedApiClient,
    apiKey: string
  ): Promise<ExtendedBalance | null> =>
    client
      .send<ExtendedBalance>('GET', '/api/v1/user/balance', { apiKey })
      .catch((error: unknown) => {
        if (error instanceof ExtendedApiError && error.httpStatus === 404) {
          return null
        }
        throw error
      })

  // Undefined when the account rate is not available: the caller uses the
  // public rate. Only an abort rejects: a 401 here never removes the key,
  // because the balance and position reads already check it. No retries and a
  // short timeout, so a slow or throttled read falls back instead of holding
  // the caller.
  const fetchAccountFeeTier = async (
    apiKey: string,
    marketId: string,
    opts?: SDKRequestOptions
  ): Promise<FeeTier | undefined> => {
    const callerSignal = opts?.signal
    const controller = new AbortController()
    const forwardAbort = () => controller.abort(callerSignal?.reason)
    if (callerSignal?.aborted === true) {
      forwardAbort()
    }
    callerSignal?.addEventListener('abort', forwardAbort, { once: true })
    const timer = setTimeout(
      () =>
        controller.abort(
          new DOMException(
            'Extended account fee read timed out',
            'TimeoutError'
          )
        ),
      EXTENDED_ACCOUNT_FEE_TIMEOUT_MS
    )
    try {
      const rows = await apiClient(
        { ...opts, signal: controller.signal },
        undefined,
        DISABLED_RETRY
      ).send<ExtendedFeeRate[]>(
        'GET',
        `/api/v1/user/fees?market=${encodeURIComponent(marketId)}`,
        { apiKey }
      )
      const row = Array.isArray(rows)
        ? rows.find(({ market }) => market === marketId)
        : undefined
      if (row !== undefined) {
        return mapFeeRate(row)
      }
      warnFeeFallback(
        `missing:${marketId}`,
        `[${EXTENDED_PROVIDER_KEY}] no account fee rate for market '${marketId}', using the public rate`
      )
    } catch (error) {
      if (isAbortRejection(error, callerSignal)) {
        throw error
      }
      const message = error instanceof Error ? error.message : String(error)
      warnFeeFallback(
        `failed:${marketId}`,
        `[${EXTENDED_PROVIDER_KEY}] account fee read failed, using the public rate: ${message}`
      )
    } finally {
      clearTimeout(timer)
      callerSignal?.removeEventListener('abort', forwardAbort)
    }
    return undefined
  }

  // Keeps a rate, or the fallback to the public rate, for a minute.
  const readAccountFeeTier = async (
    apiKey: string,
    marketId: string,
    opts?: SDKRequestOptions
  ): Promise<FeeTier | undefined> => {
    const cacheKey = `${apiKey}\u001e${marketId}`
    const cached = accountFeeTiers.get(cacheKey)
    if (cached !== undefined && Date.now() < cached.expiresAt) {
      return cached.feeTier
    }
    const feeTier = await fetchAccountFeeTier(apiKey, marketId, opts)
    accountFeeTiers.set(cacheKey, {
      feeTier,
      expiresAt: Date.now() + EXTENDED_ACCOUNT_FEE_TTL_MS,
    })
    return feeTier
  }

  return {
    type: EXTENDED_PROVIDER_KEY,

    bind(client: PerpsSDKClient): void {
      boundClient = client
    },

    getAccount(
      params: ProviderGetAccountParams,
      opts?: SDKRequestOptions
    ): Promise<AccountResponse> {
      return withCredentials(
        params.address,
        statusRead(() => accountWithoutCredentials(params.address, opts)),
        async ({ apiKey }) => {
          const client = apiClient(opts)
          const [{ providers }, balance, rawPositions, accountFeeTier] =
            await Promise.all([
              getProviders(requireClient(), opts),
              readBalance(client, apiKey),
              client.send<ExtendedPosition[]>('GET', '/api/v1/user/positions', {
                apiKey,
              }),
              readAccountFeeTier(apiKey, EXTENDED_DEFAULT_FEE_MARKET, opts),
              marketRegistry().sync(),
            ])
          const collateral = requireExtendedCollateralAsset(providers)
          const feeTier =
            accountFeeTier ??
            resolveBaseFeeTier(providers, EXTENDED_PROVIDER_KEY, 'perps')
          const positions = mapPositions(rawPositions)
          const config: ExtendedAccountConfig = {
            provider: EXTENDED_PROVIDER_KEY,
            apiKeyRegistered: true,
            accountCreated: true,
            pooledCollateral: false,
          }
          if (balance === null) {
            return {
              ...emptyAccount(params.address, config, feeTier),
              positions,
            }
          }
          const units = unknownToDecimalString(
            balance.balance,
            'balance.balance',
            EXTENDED_PROVIDER_KEY
          )
          return {
            provider: EXTENDED_PROVIDER_KEY,
            address: params.address,
            balances: [],
            collateralBalances: isDecimalStringGreaterThan(units, '0')
              ? [
                  {
                    categoryId: EXTENDED_PROVIDER_KEY,
                    asset: collateral,
                    units,
                    valueUsd: units,
                    price: '1',
                    transferable: calculateTransferable(
                      unknownToDecimalString(
                        balance.availableForWithdrawal,
                        'balance.availableForWithdrawal',
                        EXTENDED_PROVIDER_KEY
                      ),
                      units
                    ),
                  },
                ]
              : [],
            positions,
            marginUsed: balance.initialMargin,
            unrealizedPnl: balance.unrealisedPnl,
            feeTier,
            config: {
              ...config,
              balance: {
                balance: balance.balance,
                equity: balance.equity,
                availableForTrade: balance.availableForTrade,
                availableForWithdrawal: balance.availableForWithdrawal,
                unrealizedPnl: balance.unrealisedPnl,
                initialMargin: balance.initialMargin,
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
      const client = requireClient()
      if (isSpotCategory(market.categoryId)) {
        return getBaseFeeTier(client, EXTENDED_PROVIDER_KEY, 'spot', opts)
      }
      const accountFeeTier = await withCredentials<FeeTier | undefined>(
        address,
        statusRead(() => undefined),
        ({ apiKey }) => readAccountFeeTier(apiKey, market.marketId, opts)
      )
      if (accountFeeTier !== undefined) {
        return accountFeeTier
      }
      const [{ providers }, selected] = await Promise.all([
        getProviders(client, opts),
        getMarket(
          client,
          { provider: EXTENDED_PROVIDER_KEY, marketId: market.marketId },
          opts
        ).catch((error: unknown) => {
          if (
            error instanceof PerpsError &&
            error.code === PerpsErrorCode.MarketNotFound
          ) {
            return undefined
          }
          throw error
        }),
      ])
      return resolveBaseFeeTier(
        providers,
        EXTENDED_PROVIDER_KEY,
        'perps',
        selected?.feeGroup
      )
    },

    /**
     * A deposit always runs Extended's Rhino.fi bridge from Arbitrum, because
     * the bridge needs a quote committed with the account's API key.
     */
    async getDepositFlow(
      params: ProviderGetDepositFlowParams
    ): Promise<DepositFlow> {
      if ((await credentialStore.get(params.address)) === null) {
        return { kind: 'setupRequired', setup: [...EXTENDED_SETUP] }
      }
      return {
        kind: 'venueDepositPipeline',
        chainId: EXTENDED_DEPOSIT_COLLATERAL.chainId,
        gasAsset: EXTENDED_DEPOSIT_GAS,
        collateral: EXTENDED_DEPOSIT_COLLATERAL,
        bridgeAction: ActionType.DEPOSIT,
      }
    },

    /** A withdrawal goes to the user's own address on the destination chain. */
    async getWithdrawFlow(
      params: ProviderGetWithdrawFlowParams
    ): Promise<WithdrawFlow> {
      if ((await credentialStore.get(params.address)) === null) {
        return { kind: 'setupRequired', setup: [...EXTENDED_SETUP] }
      }
      return { kind: 'ready', destination: getAddress(params.address) }
    },

    getWithdrawableBalances(
      params: ProviderGetWithdrawableBalancesParams,
      opts?: SDKRequestOptions
    ): Promise<ProviderWithdrawableBalance[]> {
      return withCredentials(
        params.address,
        dataRead('withdrawable balance read'),
        async ({ apiKey }) => {
          const [{ providers }, balance] = await Promise.all([
            getProviders(requireClient(), opts),
            readBalance(apiClient(opts), apiKey),
          ])
          const available =
            balance === null
              ? '0'
              : unknownToDecimalString(
                  balance.availableForWithdrawal,
                  'balance.availableForWithdrawal',
                  EXTENDED_PROVIDER_KEY
                )
          if (!isDecimalStringGreaterThan(available, '0')) {
            return []
          }
          return [
            {
              assetId: requireExtendedCollateralAsset(providers).id,
              categoryId: EXTENDED_PROVIDER_KEY,
              available,
              max: available,
            },
          ]
        }
      )
    },

    accountExists(
      params: ProviderAccountExistsParams,
      opts?: SDKRequestOptions
    ): Promise<boolean> {
      return withCredentials(
        params.address,
        statusRead(() => false),
        async ({ apiKey }) => {
          await apiClient(opts).send('GET', '/api/v1/user/account/info', {
            apiKey,
          })
          return true
        }
      )
    },

    getPositions(
      params: ProviderGetPositionsParams,
      opts?: SDKRequestOptions
    ): Promise<PositionsResponse> {
      return withCredentials(
        params.address,
        dataRead('positions read'),
        async ({ apiKey }) => {
          const [rows] = await Promise.all([
            apiClient(opts).send<ExtendedPosition[]>(
              'GET',
              params.marketId === undefined
                ? '/api/v1/user/positions'
                : `/api/v1/user/positions?market=${encodeURIComponent(params.marketId)}`,
              { apiKey }
            ),
            marketRegistry().sync(),
          ])
          const positions = mapPositions(rows)
          return {
            provider: EXTENDED_PROVIDER_KEY,
            positions,
            pagination: {
              limit: params.limit ?? positions.length,
              hasMore: false,
            },
          }
        }
      )
    },

    /** Extended margins the whole account together, so the mode is always cross. */
    getMarketSettings(
      params: ProviderGetMarketSettingsParams,
      opts?: SDKRequestOptions
    ): Promise<MarketSettings> {
      const { marketId, categoryId } = params.market
      if (categoryId !== EXTENDED_PROVIDER_KEY) {
        throw venueError(
          PerpsErrorCode.ValidationError,
          `Extended market '${marketId}' in category '${categoryId}' is not a perps market`
        )
      }
      return withCredentials(
        params.address,
        dataRead('market settings read'),
        async ({ apiKey }) => {
          const rows = await apiClient(opts).send<ExtendedLeverage[]>(
            'GET',
            `/api/v1/user/leverage?market=${encodeURIComponent(marketId)}`,
            { apiKey }
          )
          const row = rows.find((leverage) => leverage.market === marketId)
          const leverage =
            row === undefined
              ? undefined
              : unknownToDecimalString(
                  row.leverage,
                  'leverage',
                  EXTENDED_PROVIDER_KEY
                )
          if (
            leverage === undefined ||
            !isDecimalStringGreaterThan(leverage, '0')
          ) {
            throw venueError(
              PerpsErrorCode.SDKError,
              `Extended returned no positive leverage for market '${marketId}'`
            )
          }
          return { marginMode: MarginMode.CROSS, leverage }
        }
      )
    },

    getOrders(
      params: ProviderGetOrdersParams,
      opts?: SDKRequestOptions
    ): Promise<OrdersResponse> {
      return withCredentials(
        params.address,
        dataRead('orders read'),
        async ({ apiKey }) => {
          const statuses =
            params.statuses === undefined ? undefined : new Set(params.statuses)
          const wantsActive =
            statuses === undefined ||
            [...statuses].some((status) => ACTIVE_ORDER_STATUSES.has(status))
          const wantsClosed =
            statuses === undefined ||
            [...statuses].some((status) => !ACTIVE_ORDER_STATUSES.has(status))
          const limit = params.limit ?? EXTENDED_DEFAULT_PAGE_LIMIT
          const client = apiClient(opts)
          const keep = (row: ExtendedOrder): Order[] => {
            const display = marketDisplay(row.market)
            return display === undefined
              ? []
              : mapOrderOrDrop(row, display).filter(
                  (order) =>
                    statuses === undefined || statuses.has(order.status)
                )
          }
          await marketRegistry().sync()
          // Open orders have no pagination: `open:<n>` resumes them at order n,
          // and history cursors start once they are all returned.
          const openOffset =
            params.cursor === undefined
              ? 0
              : params.cursor.startsWith(OPEN_ORDERS_CURSOR)
                ? Number(params.cursor.slice(OPEN_ORDERS_CURSOR.length))
                : undefined
          if (
            openOffset !== undefined &&
            !(Number.isSafeInteger(openOffset) && openOffset >= 0)
          ) {
            throw venueError(
              PerpsErrorCode.ValidationError,
              `Invalid Extended orders cursor: ${params.cursor}`
            )
          }
          let orders: Order[] = []
          let openEnd = 0
          if (openOffset !== undefined && wantsActive) {
            const market =
              params.marketId === undefined
                ? ''
                : `?market=${encodeURIComponent(params.marketId)}`
            const open = (
              await client.send<ExtendedOrder[]>(
                'GET',
                `/api/v1/user/orders${market}`,
                { apiKey }
              )
            ).flatMap(keep)
            orders = open.slice(openOffset, openOffset + limit)
            openEnd = openOffset + orders.length
            if (
              openEnd < open.length ||
              (orders.length === limit && wantsClosed)
            ) {
              return ordersPage(
                orders,
                limit,
                `${OPEN_ORDERS_CURSOR}${openEnd}`
              )
            }
          }
          if (!wantsClosed) {
            return ordersPage(orders, limit, undefined)
          }
          const history = await client.walkPages(
            '/api/v1/user/orders/history',
            apiKey,
            {
              market: params.marketId,
              cursor: openOffset === undefined ? params.cursor : undefined,
            },
            limit,
            keep,
            orders.length
          )
          // The first history row did not fit after the open orders.
          if (history.hasMore && history.cursor === undefined) {
            return ordersPage(orders, limit, `${OPEN_ORDERS_CURSOR}${openEnd}`)
          }
          return ordersPage(
            [...orders, ...history.items],
            limit,
            history.cursor
          )
        }
      )
    },

    getOrder(
      params: ProviderGetOrderParams,
      opts?: SDKRequestOptions
    ): Promise<Order> {
      return withCredentials(
        params.address,
        dataRead('order lookup'),
        async ({ apiKey }) => {
          const [row] = await Promise.all([
            apiClient(opts)
              .send<ExtendedOrder>(
                'GET',
                `/api/v1/user/orders/${encodeURIComponent(params.id)}`,
                { apiKey }
              )
              .catch((error: unknown) => {
                if (
                  error instanceof ExtendedApiError &&
                  error.httpStatus === 404
                ) {
                  throw venueError(
                    PerpsErrorCode.OrderNotFound,
                    `Extended order ${params.id} not found`
                  )
                }
                throw error
              }),
            marketRegistry().sync(),
          ])
          const [order] = mapOrder(
            row,
            toMarketDisplay(marketRegistry().require(row.market))
          )
          return order
        }
      )
    },

    getFills(
      params: ProviderGetFillsParams,
      opts?: SDKRequestOptions
    ): Promise<FillsResponse> {
      return withCredentials(
        params.address,
        dataRead('fills read'),
        async ({ apiKey }) => {
          await marketRegistry().sync()
          const limit = params.limit ?? EXTENDED_DEFAULT_PAGE_LIMIT
          // Extended filters on `endTime` only: rows come newest first, so stop
          // at the first one before `startTime`; the `endTime` skip is a guard.
          const page = await apiClient(opts).walkPages(
            '/api/v1/user/trades',
            apiKey,
            { cursor: params.cursor, endTime: params.endTime },
            limit,
            (trade: ExtendedTrade) => {
              if (
                params.startTime !== undefined &&
                trade.createdTime < params.startTime
              ) {
                return 'stop'
              }
              const display = marketDisplay(trade.market)
              return display === undefined ||
                (params.endTime !== undefined &&
                  trade.createdTime > params.endTime)
                ? []
                : [mapFill(trade, display)]
            }
          )
          return {
            provider: EXTENDED_PROVIDER_KEY,
            items: page.items,
            pagination: {
              limit,
              hasMore: page.cursor !== undefined,
              ...(page.cursor === undefined ? {} : { cursor: page.cursor }),
            },
          }
        }
      )
    },

    /** Daily equity and total PnL from Extended's portfolio charts. Extended has no intraday samples, so there is no 24-hour range. */
    async getPortfolioHistory(
      params: ProviderGetPortfolioHistoryParams,
      opts?: SDKRequestOptions
    ): Promise<PortfolioHistoryResponse> {
      const { range } = params
      if (range === '24h') {
        throw venueError(
          PerpsErrorCode.ValidationError,
          'Extended has no 24-hour portfolio history: its charts are daily.'
        )
      }
      return withCredentials(
        params.address,
        dataRead('portfolio history read'),
        async ({ apiKey, accountId }) => {
          const client = apiClient(opts)
          const read = async (preset: ChartRange) => {
            const query = `accountId=${encodeURIComponent(accountId)}&interval=${CHART_INTERVALS[preset]}`
            const [equities, pnl] = await Promise.all([
              client.send<ExtendedChartPoint[] | null>(
                'GET',
                `/api/v1/portfolio/charts/equities?${query}`,
                { apiKey }
              ),
              client.send<ExtendedChartPoint[] | null>(
                'GET',
                `/api/v1/portfolio/charts/pnl/cumulative?${query}&pnlType=${TOTAL_PNL}`,
                { apiKey }
              ),
            ])
            return mapPortfolioHistory(
              range,
              equities ?? [],
              pnl ?? [],
              params.bounds
            )
          }
          const native = await read(range)
          if (params.bounds === undefined || native.opening !== undefined) {
            return native
          }
          for (const preset of CHART_RANGES.slice(
            CHART_RANGES.indexOf(range) + 1
          )) {
            let wider: PortfolioHistoryResponse
            try {
              wider = await read(preset)
            } catch (error) {
              // The native samples are already usable, so a failed wider read
              // only costs the opening. A refused key and an abort still reject.
              if (
                isUnauthorized(error) ||
                isAbortRejection(error, opts?.signal) ||
                !(error instanceof PerpsError)
              ) {
                throw error
              }
              warnWiderChartReadOnce(
                preset,
                `[${EXTENDED_PROVIDER_KEY}] portfolio chart '${preset}' read failed, so it gives no opening sample: ${error.message}`
              )
              continue
            }
            if (wider.opening !== undefined) {
              return wider
            }
          }
          return native
        }
      )
    },

    /** Deposits, withdrawals, funding payments and liquidation or deleverage trades, merged newest first under one cursor. */
    getActivity(
      params: ProviderGetActivityParams,
      opts?: SDKRequestOptions
    ): Promise<ActivitiesResponse> {
      return withCredentials(
        params.address,
        dataRead('activity read'),
        async ({ apiKey }) => {
          const previous = decodeActivityCursor(params.cursor)
          const wanted = (type: ActivityType) =>
            params.type === undefined || params.type.includes(type)
          const limit = params.limit ?? EXTENDED_DEFAULT_PAGE_LIMIT
          const client = apiClient(opts)
          // A source is read on the first page, then only while its cursor lasts.
          // `oldest` is the time of its oldest row read while it has more rows.
          const read = async <T extends { id: string | number }>(
            source: ExtendedActivitySource,
            isWanted: boolean,
            path: string,
            query: Record<string, string | number | undefined>,
            timeOf: (row: T) => number
          ): Promise<ExtendedPage<T> & { oldest: number | undefined }> => {
            const cursor = previous?.sources[source]
            if (!isWanted || (previous !== undefined && cursor === undefined)) {
              return { data: [], cursor: undefined, oldest: undefined }
            }
            const page = await client.getPage<T>(path, apiKey, {
              ...query,
              cursor,
              limit,
            })
            const last = page.data.at(-1)
            const oldest =
              page.cursor === undefined || last === undefined
                ? undefined
                : timeOf(last)
            // Rows come newest first: past `startTime`, the source is done.
            return params.startTime !== undefined &&
              oldest !== undefined &&
              oldest < params.startTime
              ? { data: page.data, cursor: undefined, oldest: undefined }
              : { ...page, oldest }
          }
          const wantsOperations =
            wanted(ActivityType.DEPOSIT) || wanted(ActivityType.WITHDRAWAL)
          const wantsLiquidations = wanted(ActivityType.LIQUIDATION)
          const tradeTime = (trade: ExtendedTrade) => trade.createdTime
          const [operations, funding, liquidations, deleverages, providers] =
            await Promise.all([
              read<ExtendedAssetOperation>(
                'operations',
                wantsOperations,
                '/api/v1/user/assetOperations',
                { startTime: params.startTime, endTime: params.endTime },
                (operation) => operation.time
              ),
              read<ExtendedFundingPayment>(
                'funding',
                wanted(ActivityType.FUNDING),
                '/api/v1/user/funding/history',
                { startTime: params.startTime ?? 0 },
                (payment) => payment.paidTime
              ),
              read<ExtendedTrade>(
                'liquidations',
                wantsLiquidations,
                '/api/v1/user/trades',
                { type: LIQUIDATION_TRADES, endTime: params.endTime },
                tradeTime
              ),
              read<ExtendedTrade>(
                'deleverages',
                wantsLiquidations,
                '/api/v1/user/trades',
                { type: DELEVERAGE_TRADES, endTime: params.endTime },
                tradeTime
              ),
              wantsOperations
                ? getProviders(requireClient(), opts).then(
                    ({ providers }) => providers
                  )
                : Promise.resolve(undefined),
              wanted(ActivityType.FUNDING) || wantsLiquidations
                ? marketRegistry().sync()
                : Promise.resolve(),
            ])
          const collateral =
            providers === undefined
              ? undefined
              : requireExtendedCollateralAsset(providers)
          const items: ActivityItem[] = [
            ...operations.data.flatMap((operation): ActivityItem[] => {
              const activity =
                collateral === undefined
                  ? null
                  : mapAssetOperation(operation, collateral)
              return activity === null ? [] : [activity]
            }),
            ...funding.data.flatMap((payment): ActivityItem[] => {
              const market = marketDisplay(payment.market)
              return market === undefined
                ? []
                : [mapFundingPayment(payment, market)]
            }),
            ...[...liquidations.data, ...deleverages.data].flatMap(
              (trade): ActivityItem[] => {
                const market = marketDisplay(trade.market)
                const activity =
                  market === undefined
                    ? null
                    : mapLiquidationTrade(trade, market)
                return activity === null ? [] : [activity]
              }
            ),
          ]
          // Sources page at different sizes (assetOperations caps at 50), so a
          // row older than an unread row of a source with more stays for later.
          const horizon = Math.max(
            ...[operations, funding, liquidations, deleverages].map(
              (source) => source.oldest ?? Number.NEGATIVE_INFINITY
            )
          )
          const candidates = [...(previous?.overflow ?? []), ...items]
          const isReady = (item: ActivityItem) =>
            Date.parse(item.timestamp) >= horizon
          const later = candidates.filter((item) => !isReady(item))
          const page = paginateActivity(
            candidates.filter(isReady),
            [],
            { ...params, limit },
            (overflow) =>
              encodeActivityCursor({
                sources: {
                  operations: operations.cursor,
                  funding: funding.cursor,
                  liquidations: liquidations.cursor,
                  deleverages: deleverages.cursor,
                },
                overflow: [...overflow, ...later],
              })
          )
          return {
            provider: EXTENDED_PROVIDER_KEY,
            items: page.items,
            pagination: page.pagination,
          }
        }
      )
    },

    getQuote(
      params: ProviderGetQuoteParams,
      opts?: SDKRequestOptions
    ): Promise<Quote> {
      return resolveQuote(
        requireClient(),
        EXTENDED_PROVIDER_KEY,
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
      return compareDecimalStrings(requested, reported.leverage) === 0
    },

    estimateLiquidationPrice: estimateLiquidationPriceAtMarketRate,

    // Cross margin only: no position holds margin of its own.
    positionRemovableMargin: () => undefined,

    projectConfig(
      config: AccountConfig,
      setup: SetupAction[]
    ): AccountConfigSetting[] {
      return projectExtendedConfigSettings(config, setup)
    },

    /**
     * The backend writes the Stark key and the position into each settlement
     * it builds, so every action except the two setup steps sends them. A
     * withdrawal also sends the venue account id.
     */
    async resolveActionRequest(
      action: ActionType,
      address: Address
    ): Promise<ActionSignerContribution> {
      if (
        action === ActionType.CREATE_ACCOUNT ||
        action === ActionType.REGISTER_API_KEY
      ) {
        return {}
      }
      const credentials = await credentialStore.get(address)
      if (credentials === null) {
        throw venueError(
          PerpsErrorCode.SetupRequired,
          'Extended credentials are missing on this device. Run the Extended setup.'
        )
      }
      return {
        params: {
          starkKey: credentials.starkPublicKey,
          positionId: credentials.positionId,
          ...(action === ActionType.WITHDRAWAL
            ? { accountId: credentials.accountId }
            : {}),
        },
      }
    },

    validateActionSteps: validateExtendedDepositSteps,

    signActions(
      method: SigningMethod,
      steps: ActionStep[],
      address: Address,
      ctx?: SignActionsContext
    ): Promise<SignActionsResult> {
      refusedApiKeys.delete(address.toLowerCase())
      // A session step reports no refusal, so it records none.
      const onRefusedApiKey =
        method === SigningMethod.SESSION
          ? undefined
          : (apiKey: string) =>
              refusedApiKeys.set(address.toLowerCase(), apiKey)
      return extendedSignActions(
        {
          client: apiClient(undefined, onRefusedApiKey),
          credentialStore,
          baseUrl: apiUrl,
          signingDomain: EXTENDED_SIGNING_DOMAIN,
          starkDomain: EXTENDED_MAINNET_STARK_DOMAIN,
        },
        method,
        steps,
        address,
        ctx
      )
    },

    // A confirmed onboarding lets the API-key step run next. Extended refusing
    // the API key means it is revoked: remove the credentials so the setup
    // step stages again.
    async onExecuteResults(
      address: Address,
      results: ActionResult[]
    ): Promise<undefined> {
      const onboarded = results.some(
        (result) =>
          result.action === ActionType.CREATE_ACCOUNT &&
          result.status === UserActionStatus.Accepted
      )
      if (onboarded) {
        await credentialStore.markAccountCreated(address)
      }
      const unauthorized = results.some(
        (result) =>
          result.status === UserActionStatus.Failed &&
          result.errorCode === PerpsErrorCode.Unauthorized
      )
      const refusedApiKey = refusedApiKeys.get(address.toLowerCase())
      refusedApiKeys.delete(address.toLowerCase())
      if (unauthorized && refusedApiKey !== undefined) {
        await credentialStore.remove(address, refusedApiKey)
      }
      return undefined
    },
  }
}

/**
 * Alias matching `@lifi/sdk`'s capitalised factory naming.
 *
 * @public
 */
export const Extended = extendedProvider
