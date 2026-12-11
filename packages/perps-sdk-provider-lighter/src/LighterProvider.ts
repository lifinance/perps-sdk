import {
  ACTIVE_ORDER_STATUSES,
  type ActionSignerContribution,
  calculateTransferable,
  type DepositFlow,
  divideDecimalString,
  estimateLiquidationPriceAtMarketRate,
  explorerTxUrl,
  explorerTxUrlFromBase,
  getAssetRegistry,
  getMarketRegistry,
  getMarketsContext,
  getProviders,
  isActiveOrderStatus,
  isDecimalStringEqual,
  isDecimalStringGreaterThan,
  isSpotCategory,
  localStorageAdapter,
  multiplyDecimalString,
  numberToDecimalString,
  PerpsError,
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
  type ProviderGetWithdrawalTypesParams,
  type ProviderWithdrawableBalance,
  paginateActivity,
  resolveQuote,
  resolveRetryPolicy,
  roundDecimalString,
  type SDKRequestOptions,
  type SignActionsContext,
  type SignActionsResult,
  type StorageAdapter,
  safeAbsDecimalString,
  safeAddDecimalStrings,
  safeMultiplyDecimalString,
  subtractDecimalString,
  toPerpsMarketDisplay,
  unknownToDecimalString,
  validateInitialMarginFractionBps,
  type WithdrawalSourceTypes,
} from '@lifi/perps-sdk'
import type {
  AccountConfig,
  AccountConfigSetting,
  AccountResponse,
  AccountSummary,
  ActionParamsMap,
  ActionStep,
  ActivitiesResponse,
  ActivityItem,
  Asset,
  AvailableToTrade,
  Balance,
  DepositStatus,
  FeeTier,
  Fill,
  FillsResponse,
  LighterAccountConfig,
  LiquidationActivity,
  MarginHealth,
  MarketSettings,
  Order,
  OrdersResponse,
  PerpsSigner,
  PortfolioHistoryRange,
  PortfolioHistoryResponse,
  Position,
  PositionsResponse,
  Quote,
  SetupAction,
  SigningMethod,
} from '@lifi/perps-types'
import {
  ActionType,
  ActivityType,
  MarginMode,
  PerpsErrorCode,
  SPOT_CATEGORY_ID,
} from '@lifi/perps-types'
import type { Address } from 'viem'
import {
  boundAccountTiers,
  projectLighterConfigSettings,
  resolveAccountTier,
} from './accountConfig.js'
import { getAccountSummary, lighterConfig } from './accountSummary.js'
import { lighterAvailableToTrade } from './availableToTrade.js'
import {
  DEFAULT_TRADES_LIMIT,
  LIGHTER_ALL_MARKETS_WILDCARD,
  LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX,
  LIGHTER_FEE_TICK_SCALE,
  LIGHTER_HISTORY_PAGE_SIZE,
  LIGHTER_IMF_PERCENT_SCALE,
  LIGHTER_LEVERAGE_DISPLAY_PRECISION,
  LIGHTER_LEVERAGE_PRECISION,
  LIGHTER_MAINNET_DEPLOYMENT,
  LIGHTER_RH_DEPLOYMENT,
  type LighterDeployment,
} from './constants.js'
import {
  lighterDepositFlow,
  validateLighterDepositSteps,
} from './depositFlow.js'
import { createAuthToken } from './signers/createAuthToken.js'
import {
  type LighterApiKey,
  LighterKeyStore,
} from './signers/LighterKeyStore.js'
import { LighterReadOnlyTokenManager } from './signers/LighterReadOnlyTokenManager.js'
import { LighterSigner } from './signers/LighterSigner.js'
import {
  createLighterApiKeyFreshness,
  lighterSignActions,
} from './signers/signActions.js'
import type {
  LtAccount,
  LtAccountAsset,
  LtAccountLimits,
  LtAccountOrdersResponse,
  LtAccountPnL,
  LtAssetDetailsResponse,
  LtDepositHistoryItem,
  LtDepositHistoryResponse,
  LtFastwithdrawInfoResponse,
  LtLiquidation,
  LtLiquidationsResponse,
  LtOrder,
  LtOrdersResponse,
  LtPositionFunding,
  LtPositionFundingsResponse,
  LtTradesResponse,
  LtTransfer,
  LtTransferFeeInfoResponse,
  LtTransferHistoryResponse,
  LtWithdrawHistoryItem,
  LtWithdrawHistoryResponse,
} from './types/index.js'
import {
  LT_ACCOUNT_TRADING_MODE_SIMPLE,
  LT_ACCOUNT_TRADING_MODE_UNIFIED,
  LT_MARGIN_MODE_CROSS,
  LT_MARGIN_MODE_ISOLATED,
} from './types/index.js'
import {
  decodeActivityCursor,
  encodeActivityCursor,
  type LighterActivityCursor,
} from './utils/activityCursor.js'
import {
  LIGHTER_RETRY_DEFAULTS,
  LighterApiClient,
  LighterAuthRejectedError,
  LighterTokenRevokedError,
} from './utils/apiClient.js'
import { isAssetMarginEnabled } from './utils/assetCollateral.js'
import { parseDepositStatus } from './utils/depositStatus.js'
import { fundingPercentToFraction } from './utils/fundingRate.js'
import {
  fetchDetailedAccount,
  type LighterFastWithdrawal,
  lighterAsset,
  lighterFastWithdrawal,
  lighterWithdrawableBalances,
  lighterWithdrawalTypes,
  mapFill,
  mapOpenPositions,
  mapOrder,
  mapPortfolioHistory,
  positionRemovableMargin,
  snapOrderPrice,
  snapOrderSize,
  toIsoFromMs,
  toIsoFromSeconds,
} from './utils/index.js'
import { calculateRoe, remarkPosition } from './utils/mapPosition.js'
import { calculateMarginHealth } from './utils/marginHealth.js'
import {
  fetchRegisteredApiKey,
  normalizeLighterPublicKey,
} from './utils/registeredApiKey.js'
import {
  collateralSpotBalance,
  pooledSettlementSpendable,
  pooledSettlementUnits,
} from './utils/settlementPool.js'
import { spotPriceByAssetId, spotValuation } from './utils/spotPrice.js'
import { isPlaceholderTxHash } from './utils/txHash.js'
import { wireList } from './utils/wireList.js'

const ZERO_FEE_TIER = { maker: '0', taker: '0' }

const tickToFeeString = (tick: number): string =>
  divideDecimalString(
    numberToDecimalString(tick),
    numberToDecimalString(LIGHTER_FEE_TICK_SCALE)
  )

// UpdateLeverage stores a half-up integer initial margin fraction in basis points.
const calculateLeverageImf = (leverage: string): string =>
  roundDecimalString(divideDecimalString('10000', leverage), 0, 'round')

/**
 * The IMF that a leverage request stores on the venue: the caller's native
 * source unchanged when it is present, else the half-up encoding of the
 * leverage multiple.
 */
const resolveRequestedImf = (
  leverage: string | undefined,
  initialMarginFractionBps: string | undefined
): string => {
  if (initialMarginFractionBps !== undefined) {
    return validateInitialMarginFractionBps(
      initialMarginFractionBps,
      'requested initialMarginFractionBps'
    )
  }
  if (leverage === undefined || !isDecimalStringGreaterThan(leverage, '0')) {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      'Leverage must be above zero'
    )
  }
  const requestedImf = calculateLeverageImf(leverage)
  if (requestedImf === '0') {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      `Lighter requested leverage '${leverage}' is too high to encode a positive IMF`
    )
  }
  return requestedImf
}

const projectFeeTier = (
  limits: LtAccountLimits
): { maker: string; taker: string } => ({
  maker: tickToFeeString(limits.current_maker_fee_tick),
  taker: tickToFeeString(limits.current_taker_fee_tick),
})

/**
 * Lighter `sendTx` returns a bare lowercase-hex tx hash (40 bytes → 80 hex
 * chars). `Order.order_id` is a different identifier the matching engine
 * assigns later. The strict 80-char shape lets `getOrder` route freshly
 * submitted IDs to the tx-hash branch without false positives.
 */
const TX_HASH_PATTERN = /^[0-9a-f]{80}$/

/**
 * Lighter's `client_order_index` is an int64 and `accountOrders` takes it as a
 * decimal string, so a prefixed id's suffix goes to the venue verbatim rather
 * than through a lossy JS number.
 */
const CLIENT_ORDER_INDEX_PATTERN = /^\d+$/

const INACTIVE_ORDERS_LOOKUP_LIMIT = 100

interface PnlWindow {
  resolution: '1h' | '1d'
  bucketSeconds: number
  countBack: number
}

const HOUR_SECONDS = 60 * 60
const DAY_SECONDS = 24 * HOUR_SECONDS

// `all` has no natural bucket count; 1000 daily buckets reach back past the
// venue's launch for every account.
const PNL_WINDOWS: Record<PortfolioHistoryRange, PnlWindow> = {
  '24h': { resolution: '1h', bucketSeconds: HOUR_SECONDS, countBack: 24 },
  '7d': { resolution: '1h', bucketSeconds: HOUR_SECONDS, countBack: 168 },
  '30d': { resolution: '1d', bucketSeconds: DAY_SECONDS, countBack: 30 },
  all: { resolution: '1d', bucketSeconds: DAY_SECONDS, countBack: 1000 },
}

/** Batches that get the pre-sign account tier check. */
const ORDER_PLACEMENT_ACTIONS: ReadonlySet<ActionType> = new Set([
  ActionType.PLACE_ORDER,
  ActionType.PLACE_TRIGGER_ORDER,
  ActionType.PLACE_TWAP_ORDER,
])

/** Activity surfaces whose rows name a market, so they need the market registry. */
const MARKET_BEARING_TYPES: ReadonlySet<ActivityType> = new Set([
  ActivityType.FUNDING,
  ActivityType.LIQUIDATION,
])

/** Activity surfaces whose rows name an asset, so they need the asset registry. */
const ASSET_BEARING_TYPES: ReadonlySet<ActivityType> = new Set([
  ActivityType.DEPOSIT,
  ActivityType.WITHDRAWAL,
  ActivityType.TRANSFER,
])

const wantsAnyType = (
  requested: ActivityType[] | undefined,
  wanted: ReadonlySet<ActivityType>
): boolean => requested === undefined || requested.some((t) => wanted.has(t))

// The WASM signer sets a standard token's deadline one hour from its clock.
const STANDARD_TOKEN_LIFETIME_SECONDS = 60 * 60

/**
 * Expiry requested when the SDK lazily creates a Lighter read-only token for
 * authenticated reads. One day under Lighter's 10-year maximum: the cap is
 * enforced against the server clock, so the margin keeps a client clock
 * running ahead from tipping the request over it.
 */
const DEFAULT_READ_ONLY_TOKEN_LIFETIME_SECONDS =
  10 * 365 * 24 * 60 * 60 - 24 * 60 * 60

/**
 * Exponential backoff for re-attempting read-only token creation after a
 * failure. Reads fall back to the standard token only while the current
 * window is open; the next read after it elapses re-attempts creation.
 */
const READ_ONLY_CREATION_BACKOFF_BASE_MS = 30_000
const READ_ONLY_CREATION_BACKOFF_MAX_MS = 10 * 60_000

interface ReadOnlyCreationBackoff {
  /** Epoch ms; creation may be re-attempted once the clock passes this. */
  retryAtMs: number
  attempt: number
}

/**
 * Consumer-level overrides for a ready-made Lighter provider plugin. Every
 * deployment fact — provider key, endpoints, signing chain id, collateral
 * asset, explorer — belongs to the SDK's {@link LighterDeployment} descriptor
 * and is not settable here; the signer, API-key store and read-only token
 * manager are created per plugin instance.
 *
 * Auth-token resolution order for the auth-gated reads:
 *   1. Persisted long-lived read-only token, keyed on the resolved Lighter
 *      `accountIndex`
 *   2. Fresh 1h create via this instance's WASM signer + the user's registered
 *      API key
 *
 * Status reads report the account's state and do not throw for a missing
 * credential: `getAccount` returns a zero fee tier and
 * `apiKeyRegistered: false` when the wallet has no locally stored API key
 * matching the key registered on Lighter; otherwise it reads the fee tier
 * with the resolved token and throws `Unauthorized` if Lighter rejects it.
 * `accountExists` and `getDepositFlow` need no token.
 *
 * Data reads throw `PerpsError`, one code per fact:
 *   - `SetupRequired` when none of these sources yields a token. The SDK
 *     sends no venue request. `getOrders`, `getOrder`, `getFills`,
 *     `getPortfolioHistory` and `getActivity` need a token.
 *   - `Unauthorized` when Lighter rejects the token that was sent. A
 *     read-only token that Lighter reports as revoked is replaced and the
 *     read retried once first.
 *   - `AccountNotFound` when the wallet has no Lighter account. This also
 *     applies to `getPositions`, `getWithdrawableBalances` and
 *     `getAvailableToTrade`, which need no token. `getAvailableToTrade`
 *     reads the fee tier through `getAccount`, so it also throws
 *     `Unauthorized` when a matching local key's token is rejected.
 * An account with no rows resolves an empty list.
 *
 * @public
 */
export interface LighterProviderOptions {
  /**
   * Persistence backend for this instance's Lighter API keypair and read-only
   * token. Defaults to browser `localStorage` (encrypted at rest). Pass a
   * custom adapter for SSR / non-browser hosts or another storage backend.
   */
  storage?: StorageAdapter
  /**
   * Lighter REST base URL. Defaults to the deployment's own endpoint; override
   * to point at a reverse proxy, self-hosted mirror or rate-limit gateway. The
   * instance's REST client and read-only token manager follow this URL.
   */
  restUrl?: string
  /** Re-create when the cached standard token's remaining life is below this. Default 60s. */
  tokenRenewBufferSeconds?: number
}

interface CachedStandardToken {
  token: string
  /** Unix seconds — re-create when `Date.now()/1000 + renewBuffer >= expiresAt`. */
  expiresAt: number
  /**
   * Slot and key material that signed `token`, as
   * `apiKeyIndex:accountIndex:apiKeyPrivateKey`. `REGISTER_API_KEY` rotates the
   * stored key, and Lighter rejects a token the superseded key signed.
   */
  signingKey: string
}

/**
 * Lighter provider plugin extended with a public `resolveAuthToken` so the
 * WS layer can share the same token-resolution closure that the read methods
 * use internally. The base {@link PerpsProviderPlugin} contract stays
 * provider-agnostic — this extension is opt-in for callers that explicitly
 * type against it.
 *
 * @public
 */
export interface LighterPerpsProvider extends PerpsProviderPlugin {
  /**
   * Resolve a Lighter auth token for `address`, following the resolution order
   * documented on {@link LighterProviderOptions}. Returns `undefined` when no
   * source can produce a token.
   */
  resolveAuthToken(address: Address): Promise<string | undefined>
  /** Exclude a venue-rejected read token from subsequent credential resolution. */
  rejectAuthToken?(address: Address, token: string): void
  /**
   * Read the Lighter account index of `address` from this provider's REST
   * host, under its request hold. Throws `AccountNotFound` when Lighter has
   * no account for the address.
   */
  getAccountIndex?(address: Address): Promise<number>
}

/**
 * Build a Lighter provider plugin for one deployment. The deployment
 * descriptor is SDK-owned, so this stays package-internal: consumers reach it
 * through {@link lighterProvider} / {@link lighterRhProvider}.
 *
 * @internal
 */
export const createLighterProvider = (
  deployment: LighterDeployment,
  options: LighterProviderOptions = {}
): LighterPerpsProvider => {
  // Late-bind slot: the factory runs before the client exists, so `bind`
  // assigns this once during createPerpsClient and the read methods read it.
  let boundClient: PerpsSDKClient | undefined

  const requireClient = (): PerpsSDKClient => {
    if (boundClient === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `${deployment.providerKey} provider used before binding. Register it ` +
          'via createPerpsClient({ providers: [lighterProvider()] }).'
      )
    }
    return boundClient
  }

  const providerKey = deployment.providerKey
  const restUrl = options.restUrl ?? deployment.restUrl
  const explorerTxBaseUrl = deployment.explorerTxBaseUrl
  const bridgeChainId = deployment.bridgeChainId
  const collateral = deployment.collateral
  const storage = options.storage ?? localStorageAdapter
  const signer = new LighterSigner({
    signerChainId: deployment.signerChainId,
    collateralAssetIndex: collateral.assetIndex,
  })
  const keyStore = new LighterKeyStore(storage, providerKey)
  const apiKeyFreshness = createLighterApiKeyFreshness()
  const tokenRenewBufferSeconds = options.tokenRenewBufferSeconds ?? 60
  const standardTokenByAddress: Map<string, CachedStandardToken> = new Map()
  const rejectedTokensByAddress = new Map<string, Set<string>>()
  // Single-flight + backoff for lazy read-only token creation. Without these,
  // concurrent reads on first load all race `tokens/create`, and any sustained
  // failure (CORS preflight, body validation, etc.) is retried on every
  // subsequent read — flooding the endpoint. Keyed by lowercase address.
  const readOnlyCreationInFlight: Map<string, Promise<string>> = new Map()
  const readOnlyCreationBackoff: Map<string, ReadOnlyCreationBackoff> =
    new Map()
  const rateLimitHold = { untilMs: 0 }

  const apiClient = (opts?: SDKRequestOptions): LighterApiClient => {
    const client = requireClient()
    return new LighterApiClient(restUrl, {
      signal: opts?.signal,
      policy: resolveRetryPolicy(
        LIGHTER_RETRY_DEFAULTS,
        client.config.retry,
        providerKey
      ),
      fetchImpl: client.config.fetch,
      rateLimitHold,
    })
  }

  const readOnlyTokenManager = new LighterReadOnlyTokenManager({
    storage,
    providerKey,
    lighterApiUrl: restUrl,
    fetchImpl: (input, init) => apiClient().request(input, init),
  })

  const getStandardAuthToken = async (
    address: Address,
    apiKeyPrivateKey: string,
    indices: { apiKeyIndex: number; accountIndex: number }
  ): Promise<string> => {
    const cacheKey = address.toLowerCase()
    const signingKey = `${indices.apiKeyIndex}:${indices.accountIndex}:${apiKeyPrivateKey}`
    const nowSec = Math.floor(Date.now() / 1000)
    const cached = standardTokenByAddress.get(cacheKey)
    if (
      cached !== undefined &&
      cached.signingKey === signingKey &&
      cached.expiresAt - nowSec > tokenRenewBufferSeconds &&
      !rejectedTokensByAddress.get(cacheKey)?.has(cached.token)
    ) {
      return cached.token
    }
    const token = await createAuthToken({
      signer,
      apiKey: {
        apiKeyPrivateKey,
        apiKeyIndex: indices.apiKeyIndex,
        accountIndex: indices.accountIndex,
      },
    })
    if (rejectedTokensByAddress.get(cacheKey)?.has(token)) {
      throw new PerpsError(
        PerpsErrorCode.Unauthorized,
        'Lighter rejected the read credential. Authenticate again before subscribing.'
      )
    }
    const expiresAt = nowSec + STANDARD_TOKEN_LIFETIME_SECONDS
    standardTokenByAddress.set(cacheKey, { token, expiresAt, signingKey })
    return token
  }

  /**
   * Resolve the bearer token for auth-gated reads. Priority:
   *   1. A stored read-only token — preferred for reads: it is read-only, so
   *      forwarding it (incl. to the backend) cannot authorise writes.
   *   2. A read-only token created on first use (via signer + registered API
   *      key) and persisted for reuse.
   *   3. A standard auth token (read+write, 8h max) as a last resort — used
   *      as the credential that authorises read-only token creation, and as
   *      the fallback while creation is failing, bounded by the
   *      creation-retry backoff.
   * Returns `undefined` when no source can produce a token.
   */
  const resolveAuthToken = async (
    address: Address,
    knownApiKey?: LighterApiKey
  ): Promise<string | undefined> => {
    const apiKey = knownApiKey ?? (await keyStore.get(address))
    if (apiKey === null) {
      return undefined
    }

    // Sign with the key registered at call time, not the one read on entry:
    // `REGISTER_API_KEY` can rotate the store while an await below is pending,
    // and Lighter rejects a token the superseded key signed. The entry value
    // stands in only when the record is gone, which no key can re-sign.
    const standardToken = async (): Promise<string> => {
      const current = (await keyStore.get(address)) ?? apiKey
      return getStandardAuthToken(address, current.apiKeyPrivateKey, {
        apiKeyIndex: current.apiKeyIndex,
        accountIndex: current.accountIndex,
      })
    }

    const stored = await readOnlyTokenManager.get(address, apiKey.accountIndex)
    if (
      stored !== undefined &&
      rejectedTokensByAddress.get(address.toLowerCase())?.has(stored.token)
    ) {
      return replaceRevokedReadOnlyToken(address, stored.token)
    }
    if (stored !== undefined) {
      return stored.token
    }

    const flightKey = address.toLowerCase()
    const backoff = readOnlyCreationBackoff.get(flightKey)
    if (backoff !== undefined && Date.now() < backoff.retryAtMs) {
      return standardToken()
    }
    const inFlight = readOnlyCreationInFlight.get(flightKey)
    if (inFlight !== undefined) {
      return inFlight
    }

    // No read-only token yet — create and persist one. The standard token
    // (API-key-signed) authorises Lighter's `tokens/create`; the returned
    // read-only bearer is what we forward on reads. On failure reads fall
    // back to the standard token until the backoff window elapses, then
    // creation is re-attempted — keeping the write-capable token's exposure
    // in read URLs time-bounded.
    const attempt = (async (): Promise<string> => {
      try {
        const { token } = await readOnlyTokenManager.approve(
          await standardToken(),
          {
            address,
            accountIndex: apiKey.accountIndex,
            expirySeconds:
              Math.floor(Date.now() / 1000) +
              DEFAULT_READ_ONLY_TOKEN_LIFETIME_SECONDS,
            scope: 'all',
          }
        )
        readOnlyCreationBackoff.delete(flightKey)
        return token.token
      } catch (err) {
        const attemptNumber =
          (readOnlyCreationBackoff.get(flightKey)?.attempt ?? 0) + 1
        const delayMs = Math.min(
          READ_ONLY_CREATION_BACKOFF_BASE_MS * 2 ** (attemptNumber - 1),
          READ_ONLY_CREATION_BACKOFF_MAX_MS
        )
        readOnlyCreationBackoff.set(flightKey, {
          retryAtMs: Date.now() + delayMs,
          attempt: attemptNumber,
        })
        console.warn(
          '[lighter] read-only token creation failed; using the standard ' +
            `auth token for reads and retrying creation in ${Math.round(delayMs / 1000)}s.`,
          err
        )
        return standardToken()
      } finally {
        readOnlyCreationInFlight.delete(flightKey)
      }
    })()
    readOnlyCreationInFlight.set(flightKey, attempt)
    return attempt
  }

  /** {@link resolveAuthToken}, throwing `SetupRequired` when no source yields a token. */
  const requireAuthToken = async (
    read: string,
    address: Address,
    knownApiKey?: LighterApiKey
  ): Promise<string> => {
    const token = await resolveAuthToken(address, knownApiKey)
    if (token === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SetupRequired,
        `Lighter ${read} requires an auth token. Register an API key + signer ` +
          'for on-demand creation.'
      )
    }
    return token
  }

  const replaceRevokedReadOnlyToken = async (
    address: Address,
    revokedToken: string
  ): Promise<string | undefined> => {
    const apiKey = await keyStore.get(address)
    if (apiKey === null) {
      return undefined
    }
    const flightKey = address.toLowerCase()
    const activeFlight = readOnlyCreationInFlight.get(flightKey)
    if (activeFlight !== undefined) {
      return activeFlight
    }
    const current = await readOnlyTokenManager.get(address, apiKey.accountIndex)
    if (current !== undefined && current.token !== revokedToken) {
      return current.token
    }
    const inFlightAfterRead = readOnlyCreationInFlight.get(flightKey)
    if (inFlightAfterRead !== undefined) {
      return inFlightAfterRead
    }
    const attempt = (async (): Promise<string> => {
      const standardToken = await getStandardAuthToken(
        address,
        apiKey.apiKeyPrivateKey,
        {
          apiKeyIndex: apiKey.apiKeyIndex,
          accountIndex: apiKey.accountIndex,
        }
      )
      const { token } = await readOnlyTokenManager.replaceRevoked(
        standardToken,
        {
          address,
          accountIndex: apiKey.accountIndex,
          expirySeconds:
            Math.floor(Date.now() / 1000) +
            DEFAULT_READ_ONLY_TOKEN_LIFETIME_SECONDS,
          scope: 'all',
        }
      )
      readOnlyCreationBackoff.delete(flightKey)
      return token.token
    })()
    readOnlyCreationInFlight.set(flightKey, attempt)
    try {
      return await attempt
    } finally {
      if (readOnlyCreationInFlight.get(flightKey) === attempt) {
        readOnlyCreationInFlight.delete(flightKey)
      }
    }
  }

  const retryOnRevoked = async <T>(
    address: Address,
    token: string,
    run: (token: string) => Promise<T>
  ): Promise<T> => {
    try {
      return await run(token)
    } catch (err) {
      if (!(err instanceof LighterTokenRevokedError)) {
        throw err
      }
      const fresh = await replaceRevokedReadOnlyToken(address, token)
      if (fresh === undefined || fresh === token) {
        throw err
      }
      return await run(fresh)
    }
  }

  /**
   * {@link retryOnRevoked}, then one retry with the standard token when the
   * venue rejects the read-only one. The fallback sits outside
   * `retryOnRevoked`, so a revocation the standard token reports never
   * replaces the read-only one. The key is re-read at retry time because
   * `REGISTER_API_KEY` can rotate it.
   */
  const retryWithStandardToken = <T>(
    address: Address,
    apiKey: LighterApiKey | null,
    token: string,
    run: (token: string) => Promise<T>
  ): Promise<T> =>
    retryOnRevoked(address, token, run).catch(async (err: unknown) => {
      if (!(err instanceof LighterAuthRejectedError) || apiKey === null) {
        throw err
      }
      const current = (await keyStore.get(address)) ?? apiKey
      return run(
        await getStandardAuthToken(address, current.apiKeyPrivateKey, {
          apiKeyIndex: current.apiKeyIndex,
          accountIndex: current.accountIndex,
        })
      )
    })

  const perpsCategoryId = async (): Promise<string> => {
    const { providers } = await getProviders(requireClient())
    return (
      providers
        .find((p) => p.key === providerKey)
        ?.categories.find((c) => c.quoteAsset !== null)?.id ?? providerKey
    )
  }

  /**
   * The fast-withdraw terms for `accountIndex`, or `undefined` when no token
   * resolves, a read fails, or Lighter offers no fast withdrawal.
   */
  const readFastWithdrawal = async (
    client: LighterApiClient,
    address: Address,
    accountIndex: number
  ): Promise<LighterFastWithdrawal | undefined> => {
    try {
      const apiKey = await keyStore.get(address)
      const token = await resolveAuthToken(address, apiKey ?? undefined)
      if (token === undefined) {
        return undefined
      }
      const info = await retryWithStandardToken(address, apiKey, token, (t) =>
        client.getAuthed<LtFastwithdrawInfoResponse>(
          '/api/v1/fastwithdraw/info',
          t,
          { account_index: accountIndex }
        )
      )
      if (info.code !== 200 || !(info.to_account_index > 0)) {
        return undefined
      }
      const feeInfo = await retryWithStandardToken(
        address,
        apiKey,
        token,
        (t) =>
          client.getAuthed<LtTransferFeeInfoResponse>(
            '/api/v1/transferFeeInfo',
            t,
            {
              account_index: accountIndex,
              to_account_index: info.to_account_index,
            }
          )
      )
      return lighterFastWithdrawal(info, feeInfo)
    } catch {
      return undefined
    }
  }

  const fetchAccountLimits = (
    client: LighterApiClient,
    accountIndex: number,
    authToken: string
  ): Promise<LtAccountLimits> =>
    client.getAuthed<LtAccountLimits>('/api/v1/accountLimits', authToken, {
      account_index: accountIndex,
    })

  const fetchActiveOrders = async (
    client: LighterApiClient,
    authToken: string,
    accountIndex: number,
    marketId: number
  ): Promise<LtOrdersResponse & { orders: LtOrder[] }> => {
    const response = await client.getAuthed<LtOrdersResponse>(
      '/api/v1/accountActiveOrders',
      authToken,
      { account_index: accountIndex, market_id: marketId }
    )
    return { ...response, orders: wireList(response.orders) }
  }

  const fetchOrdersByClientOrderIndex = async (
    client: LighterApiClient,
    authToken: string,
    accountIndex: number,
    clientOrderIndex: string
  ): Promise<LtOrder[]> => {
    const response = await client.getAuthed<LtAccountOrdersResponse>(
      '/api/v1/accountOrders',
      authToken,
      { account_index: accountIndex, client_order_indexes: clientOrderIndex }
    )
    return wireList(response.orders)
  }

  const fetchDepositHistory = async (
    client: LighterApiClient,
    token: string,
    accountIndex: number,
    l1Address: string,
    cursor: string | undefined
  ): Promise<
    LtDepositHistoryResponse & { deposits: LtDepositHistoryItem[] }
  > => {
    const response = await client.getAuthed<LtDepositHistoryResponse>(
      '/api/v1/deposit/history',
      token,
      {
        account_index: accountIndex,
        l1_address: l1Address,
        ...(cursor === undefined ? {} : { cursor }),
      }
    )
    return { ...response, deposits: wireList(response.deposits) }
  }

  const fetchAllHistory = async (
    client: LighterApiClient,
    token: string,
    accountIndex: number,
    l1Address: string,
    requested: ActivityType[] | undefined,
    inputCursor: LighterActivityCursor | undefined
  ): Promise<{
    deposits: LtDepositHistoryResponse & { deposits: LtDepositHistoryItem[] }
    withdraws: LtWithdrawHistoryResponse & {
      withdraws: LtWithdrawHistoryItem[]
    }
    fundings: LtPositionFundingsResponse & {
      position_fundings: LtPositionFunding[]
    }
    liquidations: LtLiquidationsResponse & { liquidations: LtLiquidation[] }
    transfers: LtTransferHistoryResponse & { transfers: LtTransfer[] }
  }> => {
    const wantsType = (t: ActivityType): boolean =>
      requested === undefined || requested.includes(t)

    const shouldFetch = (
      t: ActivityType,
      key: keyof LighterActivityCursor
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

    const cursorParam = (
      key: keyof LighterActivityCursor
    ): { cursor: string } | Record<string, never> => {
      const v = inputCursor?.[key]
      return typeof v === 'string' && v.length > 0 ? { cursor: v } : {}
    }

    const empty = <T>(payload: T): T => payload

    const [deposits, withdraws, fundings, liquidations, transfers] =
      await Promise.all([
        shouldFetch(ActivityType.DEPOSIT, 'deposits')
          ? fetchDepositHistory(
              client,
              token,
              accountIndex,
              l1Address,
              inputCursor?.deposits
            )
          : Promise.resolve(empty({ code: 0, deposits: [] })),
        shouldFetch(ActivityType.WITHDRAWAL, 'withdraws')
          ? client.getAuthed<LtWithdrawHistoryResponse>(
              '/api/v1/withdraw/history',
              token,
              { account_index: accountIndex, ...cursorParam('withdraws') }
            )
          : Promise.resolve(empty({ code: 0, withdraws: [] })),
        shouldFetch(ActivityType.FUNDING, 'fundings')
          ? client.getAuthed<LtPositionFundingsResponse>(
              '/api/v1/positionFunding',
              token,
              {
                account_index: accountIndex,
                limit: LIGHTER_HISTORY_PAGE_SIZE,
                ...cursorParam('fundings'),
              }
            )
          : Promise.resolve(empty({ code: 0, position_fundings: [] })),
        shouldFetch(ActivityType.LIQUIDATION, 'liquidations')
          ? client.getAuthed<LtLiquidationsResponse>(
              '/api/v1/liquidations',
              token,
              {
                account_index: accountIndex,
                market_id: LIGHTER_ALL_MARKETS_WILDCARD,
                limit: LIGHTER_HISTORY_PAGE_SIZE,
                ...cursorParam('liquidations'),
              }
            )
          : Promise.resolve(empty({ code: 0, liquidations: [] })),
        shouldFetch(ActivityType.TRANSFER, 'transfers')
          ? client.getAuthed<LtTransferHistoryResponse>(
              '/api/v1/transfer/history',
              token,
              { account_index: accountIndex, ...cursorParam('transfers') }
            )
          : Promise.resolve(empty({ code: 0, transfers: [] })),
      ])

    return {
      deposits,
      withdraws: {
        ...withdraws,
        withdraws: wireList<LtWithdrawHistoryItem>(withdraws.withdraws),
      },
      fundings: {
        ...fundings,
        position_fundings: wireList<LtPositionFunding>(
          fundings.position_fundings
        ),
      },
      liquidations: {
        ...liquidations,
        liquidations: wireList<LtLiquidation>(liquidations.liquidations),
      },
      transfers: {
        ...transfers,
        transfers: wireList<LtTransfer>(transfers.transfers),
      },
    }
  }

  /** The account, or `undefined` when Lighter has no account for the address. */
  const fetchAccountIfExists = async (
    client: LighterApiClient,
    address: Address
  ): Promise<LtAccount | undefined> => {
    try {
      return await fetchDetailedAccount(client, address)
    } catch (err) {
      if (
        err instanceof PerpsError &&
        err.code === PerpsErrorCode.AccountNotFound
      ) {
        return undefined
      }
      throw err
    }
  }

  /** The venue default for a market: its backend `defaultLeverage`, with
   * isolated margin on an isolated-only market and cross margin otherwise. */
  const resolveDefaultMarketSettings = async (
    marketId: string
  ): Promise<MarketSettings> => {
    const registry = getMarketRegistry(requireClient(), providerKey)
    await registry.sync()
    const market = registry.require(marketId)
    if (
      !('maxLeverage' in market) ||
      market.defaultLeverage === undefined ||
      !(market.defaultLeverage > 0)
    ) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `The backend market '${marketId}' carries no positive Lighter default leverage`
      )
    }
    const orderLeverage = numberToDecimalString(market.defaultLeverage)
    const initialMarginFractionBps = calculateLeverageImf(orderLeverage)
    return {
      marginMode: market.onlyIsolated ? MarginMode.ISOLATED : MarginMode.CROSS,
      leverage: orderLeverage,
      displayLeverage: roundDecimalString(
        divideDecimalString('10000', initialMarginFractionBps),
        LIGHTER_LEVERAGE_DISPLAY_PRECISION,
        'round'
      ),
      initialMarginFractionBps,
    }
  }

  const resolveAccountExists = async (
    address: Address,
    opts?: SDKRequestOptions
  ): Promise<boolean> =>
    (await fetchAccountIfExists(apiClient(opts), address)) !== undefined

  let setupPromise: Promise<SetupAction[]> | undefined

  /** The venue's own `Provider.setup` descriptor for an action, if declared. */
  const setupDescriptor = async (
    client: PerpsSDKClient,
    action: ActionType
  ): Promise<SetupAction | undefined> => {
    setupPromise ??= getProviders(client).then(
      ({ providers }) =>
        providers.find((provider) => provider.key === providerKey)?.setup ?? [],
      (err: unknown) => {
        setupPromise = undefined
        throw err
      }
    )
    const setup = await setupPromise
    return setup.find((descriptor) => descriptor.type === action)
  }

  /**
   * Refuse a SEND_ASSET for a unified account. Its settlement asset is one pool
   * across both routes, so a perps↔spot transfer has nothing to move.
   */
  const assertSendAssetMode = async (address: Address): Promise<void> => {
    const account = await fetchDetailedAccount(apiClient(), address)
    if (account.account_trading_mode === LT_ACCOUNT_TRADING_MODE_UNIFIED) {
      throw new PerpsError(
        PerpsErrorCode.PooledCategoryTransfer,
        'Lighter unified accounts pool the settlement asset across perps and spot; a transfer between them has nothing to move'
      )
    }
  }

  /**
   * Refuse an order signature for a tier no ACCOUNT_TYPE option binds. An
   * unreadable descriptor or tier fails open: the venue itself
   * rejects an ineligible account with body code 21520.
   */
  const assertOrderTier = async (address: Address): Promise<void> => {
    const localKey = await keyStore.get(address)
    if (localKey === null) {
      return
    }
    const client = requireClient()
    let descriptor: SetupAction | undefined
    try {
      descriptor = await setupDescriptor(client, ActionType.ACCOUNT_TYPE)
    } catch (err) {
      console.debug(
        '[lighter] setup descriptor read failed; skipping the pre-sign tier check.',
        err
      )
      return
    }
    if (
      descriptor === undefined ||
      boundAccountTiers(descriptor).length === 0
    ) {
      return
    }
    let userTierName: string | undefined
    try {
      const token = await resolveAuthToken(address, localKey)
      const limits =
        token === undefined
          ? undefined
          : await retryWithStandardToken(
              address,
              localKey,
              token,
              (resolvedToken) =>
                fetchAccountLimits(
                  apiClient(),
                  localKey.accountIndex,
                  resolvedToken
                )
            )
      userTierName = limits?.user_tier_name
    } catch (err) {
      console.debug(
        '[lighter] account tier read failed; skipping the pre-sign tier check.',
        err
      )
      return
    }
    if (userTierName === undefined) {
      console.debug(
        '[lighter] account tier unavailable; skipping the pre-sign tier check.'
      )
      return
    }
    if (resolveAccountTier(descriptor, userTierName) === null) {
      throw new PerpsError(
        PerpsErrorCode.SetupRequired,
        `Lighter account tier '${userTierName}' is not one the ` +
          `'${ActionType.ACCOUNT_TYPE}' setup step accepts. Complete the ` +
          `account tier setup step before placing an order.`
      )
    }
  }

  const plugin: LighterPerpsProvider = {
    type: providerKey,

    bind(client: PerpsSDKClient): void {
      boundClient = client
    },

    resolveAuthToken(address: Address): Promise<string | undefined> {
      return resolveAuthToken(address)
    },

    rejectAuthToken(address: Address, token: string): void {
      const key = address.toLowerCase()
      let rejected = rejectedTokensByAddress.get(key)
      if (rejected === undefined) {
        rejected = new Set()
        rejectedTokensByAddress.set(key, rejected)
      }
      rejected.add(token)
    },

    async getAccountIndex(address: Address): Promise<number> {
      const account = await fetchDetailedAccount(apiClient(), address)
      return account.index
    },

    async getAccount(
      params: ProviderGetAccountParams,
      opts?: SDKRequestOptions
    ): Promise<AccountResponse> {
      const client = apiClient(opts)
      const accountPromise = fetchDetailedAccount(client, params.address)
      const localKey = await keyStore.get(params.address)
      const registeredKeyPromise =
        localKey === null
          ? Promise.resolve(undefined)
          : fetchRegisteredApiKey(
              client,
              localKey.accountIndex,
              localKey.apiKeyIndex
            )
      const [account, registeredKey] = await Promise.all([
        accountPromise,
        registeredKeyPromise,
      ])

      const apiKeyRegistered =
        registeredKey !== undefined &&
        localKey !== null &&
        normalizeLighterPublicKey(localKey.apiKeyPublicKey) ===
          normalizeLighterPublicKey(registeredKey.public_key)
      // Status read: a missing or stale credential reports `apiKeyRegistered: false`, not a throw.
      const token = apiKeyRegistered
        ? await resolveAuthToken(params.address, localKey)
        : undefined

      const registry = getMarketRegistry(requireClient(), providerKey)
      const assetRegistry = getAssetRegistry(requireClient(), providerKey)
      const [{ providers }, , , { prices }, limitsResult, storedReadOnlyToken] =
        await Promise.all([
          getProviders(requireClient()),
          registry.sync(),
          assetRegistry.sync(),
          getMarketsContext(requireClient(), { provider: providerKey }, opts),
          token === undefined
            ? Promise.resolve(undefined)
            : retryWithStandardToken(
                params.address,
                localKey,
                token,
                (resolvedToken) =>
                  fetchAccountLimits(client, account.index, resolvedToken)
              ),
          apiKeyRegistered
            ? readOnlyTokenManager.get(params.address, localKey.accountIndex)
            : Promise.resolve(undefined),
        ])
      const positions: Position[] = mapOpenPositions(account.positions, (id) =>
        toPerpsMarketDisplay(registry.require(String(id)))
      )

      const totalMarginUsed = safeAddDecimalStrings(
        positions.map((p) => p.marginUsed)
      )
      const totalUnrealizedPnl = safeAddDecimalStrings(
        positions.map((p) => p.unrealizedPnl)
      )

      const instanceMeta = providers.find((p) => p.key === providerKey)
      const categories = instanceMeta?.categories ?? []
      const perpsCategory = categories.find((c) => c.quoteAsset !== null)

      const availableBalance = unknownToDecimalString(
        account.available_balance,
        'available_balance',
        providerKey
      )
      // Each asset has a spot route (`balance`) and a perps route
      // (`margin_balance`). The instance's settlement asset is valued 1:1; an
      // asset no spot market prices keeps a zero USD value. A unified account
      // pools both settlement routes into one spot row.
      const isPooled = (asset: LtAccountAsset): boolean =>
        account.account_trading_mode === LT_ACCOUNT_TRADING_MODE_UNIFIED &&
        asset.asset_id === collateral.assetIndex
      const heldAssets = account.assets.filter((asset) =>
        isDecimalStringGreaterThan(
          isPooled(asset)
            ? pooledSettlementUnits(asset)
            : unknownToDecimalString(asset.balance, 'balance', providerKey),
          '0'
        )
      )
      const marginAssets = account.assets.filter(
        (asset) =>
          !isPooled(asset) &&
          isDecimalStringGreaterThan(
            unknownToDecimalString(
              asset.margin_balance,
              'margin_balance',
              providerKey
            ),
            '0'
          )
      )
      const spotPrices = spotPriceByAssetId(
        registry.markets,
        prices,
        new Set(
          [...heldAssets, ...marginAssets]
            .filter((a) => a.asset_id !== collateral.assetIndex)
            .map((a) => String(a.asset_id))
        )
      )
      const toBalance = (
        a: LtAccountAsset,
        categoryId: string,
        asset: Asset,
        units: string
      ): Balance => {
        const { valueUsd, price } = spotValuation(
          a.asset_id,
          units,
          collateral.assetIndex,
          spotPrices
        )
        return {
          categoryId,
          asset,
          units,
          valueUsd,
          ...(price === undefined ? {} : { price }),
        }
      }
      const registryAsset = (a: LtAccountAsset): Asset =>
        assetRegistry.get(String(a.asset_id)) ??
        lighterAsset(String(a.asset_id), a.symbol, providerKey)
      // The perps category names the settlement asset by its quote asset, so
      // the settlement row carries that descriptor rather than the spot one.
      const settlementAsset =
        perpsCategory?.quoteAsset ??
        lighterAsset(
          collateral.displaySymbol,
          collateral.displaySymbol,
          providerKey
        )
      // A category transfer moves only the settlement asset, capped by the
      // account's free margin; every other perps-route asset releases none.
      const collateralBalances: Balance[] = marginAssets.map((a) => {
        const isSettlement = a.asset_id === collateral.assetIndex
        const marginBalance = unknownToDecimalString(
          a.margin_balance,
          'margin_balance',
          providerKey
        )
        return {
          ...toBalance(
            a,
            perpsCategory?.id ?? providerKey,
            isSettlement ? settlementAsset : registryAsset(a),
            marginBalance
          ),
          transferable: isSettlement
            ? calculateTransferable(availableBalance, marginBalance)
            : '0',
        }
      })
      const balances: Balance[] = heldAssets.map((a) => {
        if (isPooled(a)) {
          const units = pooledSettlementUnits(a)
          return {
            ...toBalance(a, SPOT_CATEGORY_ID, registryAsset(a), units),
            transferable: calculateTransferable(
              pooledSettlementSpendable(a, availableBalance),
              units
            ),
          }
        }
        const balance = unknownToDecimalString(
          a.balance,
          'balance',
          providerKey
        )
        return {
          ...toBalance(a, SPOT_CATEGORY_ID, registryAsset(a), balance),
          transferable: calculateTransferable(
            subtractDecimalString(
              balance,
              unknownToDecimalString(
                a.locked_balance,
                'locked_balance',
                providerKey
              )
            ),
            balance
          ),
        }
      })

      const assetCollateral = account.assets.flatMap((a) =>
        a.margin_mode === undefined
          ? []
          : [
              {
                assetId: String(a.asset_id),
                enabled: isAssetMarginEnabled(a.margin_mode),
              },
            ]
      )

      const config: LighterAccountConfig = {
        provider: providerKey,
        accountIndex: account.index,
        apiKeyIndex: localKey?.apiKeyIndex,
        apiKeyRegistered,
        accountType: account.account_type,
        availableBalance: account.available_balance,
        crossAssetValue: account.cross_asset_value,
        crossInitialMarginRequirement: account.cross_initial_margin_requirement,
        totalAssetValue: account.total_asset_value,
        collateralSpotBalance: collateralSpotBalance(
          account.assets,
          collateral.assetIndex
        ),
        userTierName: limitsResult?.user_tier_name,
        accountTradingMode:
          account.account_trading_mode ?? LT_ACCOUNT_TRADING_MODE_SIMPLE,
        pooledCollateral:
          account.account_trading_mode === LT_ACCOUNT_TRADING_MODE_UNIFIED,
        assetCollateral,
        // Satisfied when a non-expired read-only token is stored locally
        // (`readOnlyTokenManager.get` filters out expired ones).
        readOnlyTokenApproved: storedReadOnlyToken !== undefined,
        readOnlyTokenExpiry: storedReadOnlyToken?.expiry,
        readOnlyTokenScope: storedReadOnlyToken?.scope,
        // Lighter applies a referral code permanently at sign-up, so any
        // marker on the key record satisfies SET_REFERRAL.
        referralPresent:
          apiKeyRegistered && (localKey?.appliedReferralCode ?? '').length > 0,
      }

      return {
        provider: providerKey,
        address: params.address,
        balances,
        collateralBalances,
        positions,
        ...(totalMarginUsed === undefined
          ? {}
          : { marginUsed: totalMarginUsed }),
        ...(totalUnrealizedPnl === undefined
          ? {}
          : { unrealizedPnl: totalUnrealizedPnl }),
        feeTier:
          limitsResult === undefined
            ? ZERO_FEE_TIER
            : projectFeeTier(limitsResult),
        config,
      }
    },

    async getFeeTierForMarket(
      { address }: ProviderGetFeeTierForMarketParams,
      opts?: SDKRequestOptions
    ): Promise<FeeTier> {
      return (await plugin.getAccount({ address }, opts)).feeTier
    },

    async accountExists(
      params: ProviderAccountExistsParams,
      opts?: SDKRequestOptions
    ): Promise<boolean> {
      return resolveAccountExists(params.address, opts)
    },

    async getDepositFlow(
      params: ProviderGetDepositFlowParams,
      opts?: SDKRequestOptions
    ): Promise<DepositFlow> {
      return lighterDepositFlow(
        providerKey,
        await resolveAccountExists(params.address, opts)
      )
    },

    async getDepositStatus(
      params: ProviderGetDepositStatusParams,
      opts?: SDKRequestOptions
    ): Promise<DepositStatus | undefined> {
      const txHash = params.txHash.toLowerCase()
      // Lighter writes '' for a row without an L1 hash, so '' names no deposit.
      if (txHash === '') {
        return undefined
      }
      const client = apiClient(opts)
      const account = await fetchAccountIfExists(client, params.address)
      if (account === undefined) {
        return undefined
      }
      const token = await requireAuthToken(
        'deposit status read',
        params.address
      )
      const deposit = await retryOnRevoked(params.address, token, async (t) => {
        const sentCursors = new Set<string>()
        let cursor: string | undefined
        do {
          const page = await fetchDepositHistory(
            client,
            t,
            account.index,
            params.address,
            cursor
          )
          const match = page.deposits.find(
            (d) => d.l1_tx_hash.toLowerCase() === txHash
          )
          if (match !== undefined) {
            return match
          }
          const next = page.cursor || undefined
          // A cursor the scan already sent repeats its pages without end.
          cursor =
            next === undefined || sentCursors.has(next) ? undefined : next
          if (cursor !== undefined) {
            sentCursors.add(cursor)
          }
        } while (cursor !== undefined)
        return undefined
      })
      return deposit === undefined
        ? undefined
        : parseDepositStatus(deposit.status)
    },

    async getWithdrawableBalances(
      params: ProviderGetWithdrawableBalancesParams,
      opts?: SDKRequestOptions
    ): Promise<ProviderWithdrawableBalance[]> {
      const [account, categoryId] = await Promise.all([
        fetchDetailedAccount(apiClient(opts), params.address),
        perpsCategoryId(),
      ])
      return lighterWithdrawableBalances(
        account,
        collateral.assetIndex,
        categoryId
      )
    },

    async getWithdrawalTypes(
      params: ProviderGetWithdrawalTypesParams,
      opts?: SDKRequestOptions
    ): Promise<WithdrawalSourceTypes[]> {
      const client = apiClient(opts)
      const [account, categoryId] = await Promise.all([
        fetchDetailedAccount(client, params.address),
        perpsCategoryId(),
      ])
      const rows = lighterWithdrawableBalances(
        account,
        collateral.assetIndex,
        categoryId
      )
      const fast = await readFastWithdrawal(
        client,
        params.address,
        account.index
      )
      return lighterWithdrawalTypes(
        rows,
        { categoryId, asset: { id: String(collateral.assetIndex) } },
        fast
      )
    },

    async getPositions(
      params: ProviderGetPositionsParams,
      opts?: SDKRequestOptions
    ): Promise<PositionsResponse> {
      const client = apiClient(opts)
      const registry = getMarketRegistry(requireClient(), providerKey)
      const [account] = await Promise.all([
        fetchDetailedAccount(client, params.address),
        registry.sync(),
      ])

      let positions: Position[] = mapOpenPositions(account.positions, (id) =>
        toPerpsMarketDisplay(registry.require(String(id)))
      )

      if (params.marketId !== undefined) {
        positions = positions.filter((p) => p.market.id === params.marketId)
      }

      return {
        provider: providerKey,
        positions,
        pagination: { limit: params.limit ?? positions.length, hasMore: false },
      }
    },

    /**
     * Derive per-market capacity from signed cross free collateral and the
     * margin released by closing the market's open position.
     */
    async getAvailableToTrade(
      params: ProviderGetAvailableToTradeParams,
      opts?: SDKRequestOptions
    ): Promise<AvailableToTrade | undefined> {
      const registry = getMarketRegistry(requireClient(), providerKey)
      await registry.sync()
      const market = registry.require(params.marketId)
      if (isSpotCategory(market.categoryId)) {
        return undefined
      }
      const account = await plugin.getAccount({ address: params.address }, opts)
      const config = lighterConfig(account)
      return lighterAvailableToTrade(
        market,
        subtractDecimalString(
          unknownToDecimalString(
            config.crossAssetValue,
            'crossAssetValue',
            providerKey
          ),
          unknownToDecimalString(
            config.crossInitialMarginRequirement,
            'crossInitialMarginRequirement',
            providerKey
          )
        ),
        account.positions
      )
    },

    async getMarginHealth(
      params: ProviderGetMarginHealthParams,
      opts?: SDKRequestOptions
    ): Promise<MarginHealth | undefined> {
      const client = apiClient(opts)
      const [account, assetDetails] = await Promise.all([
        fetchDetailedAccount(client, params.address),
        client
          .get<LtAssetDetailsResponse>('/api/v1/assetDetails')
          .then((response) => wireList(response.asset_details)),
      ])
      return calculateMarginHealth(account, assetDetails, collateral.assetIndex)
    },

    /**
     * Lighter reports a market's margin mode and leverage on the account's
     * position row. Without a row carrying a positive IMF (or without an
     * account), the venue applies the market's default leverage, with isolated
     * margin on an isolated-only market and cross margin otherwise.
     */
    async getMarketSettings(
      params: ProviderGetMarketSettingsParams,
      opts?: SDKRequestOptions
    ): Promise<MarketSettings> {
      const { marketId, categoryId } = params.market
      if (isSpotCategory(categoryId)) {
        throw new PerpsError(
          PerpsErrorCode.ValidationError,
          `Lighter market '${marketId}' is a spot market and carries no leverage setting`
        )
      }
      const client = apiClient(opts)
      const account = await fetchAccountIfExists(client, params.address)
      const row = account?.positions.find(
        (p) => String(p.market_id) === marketId
      )
      if (row === undefined) {
        return resolveDefaultMarketSettings(marketId)
      }
      const imf = unknownToDecimalString(
        row.initial_margin_fraction,
        'initial_margin_fraction',
        providerKey
      )
      if (!isDecimalStringGreaterThan(imf, '0')) {
        return resolveDefaultMarketSettings(marketId)
      }
      const decodedLeverage = divideDecimalString('100', imf)
      return {
        marginMode:
          row.margin_mode === LT_MARGIN_MODE_ISOLATED
            ? MarginMode.ISOLATED
            : MarginMode.CROSS,
        leverage: roundDecimalString(
          decodedLeverage,
          LIGHTER_LEVERAGE_PRECISION,
          'round'
        ),
        displayLeverage: roundDecimalString(
          decodedLeverage,
          LIGHTER_LEVERAGE_DISPLAY_PRECISION,
          'round'
        ),
        initialMarginFractionBps: multiplyDecimalString(
          imf,
          String(LIGHTER_IMF_PERCENT_SCALE)
        ),
      }
    },

    async getOrders(
      params: ProviderGetOrdersParams,
      opts?: SDKRequestOptions
    ): Promise<OrdersResponse> {
      const statuses = new Set(params.statuses ?? ACTIVE_ORDER_STATUSES)
      const empty: OrdersResponse = {
        provider: providerKey,
        orders: [],
        pagination: { limit: params.limit ?? 0, hasMore: false },
      }
      if (statuses.size === 0) {
        return empty
      }
      const token = await requireAuthToken('orders read', params.address)

      const client = apiClient(opts)
      const registry = getMarketRegistry(requireClient(), providerKey)
      const [account] = await Promise.all([
        fetchDetailedAccount(client, params.address),
        registry.sync(),
      ])
      const marketId =
        params.marketId === undefined
          ? LIGHTER_ALL_MARKETS_WILDCARD
          : Number(registry.require(params.marketId).id)
      let active = false
      let terminal = false
      for (const status of statuses) {
        if (isActiveOrderStatus(status)) {
          active = true
        } else {
          terminal = true
        }
      }
      const [activeResponse, inactiveResponse] = await retryOnRevoked(
        params.address,
        token,
        (t) =>
          Promise.all([
            active && params.cursor === undefined
              ? fetchActiveOrders(client, t, account.index, marketId)
              : undefined,
            terminal
              ? client.getAuthed<LtOrdersResponse>(
                  '/api/v1/accountInactiveOrders',
                  t,
                  {
                    account_index: account.index,
                    market_id: marketId,
                    limit: params.limit ?? LIGHTER_HISTORY_PAGE_SIZE,
                    ...(params.cursor === undefined
                      ? {}
                      : { cursor: params.cursor }),
                  }
                )
              : undefined,
          ])
      )
      const orders: Order[] = []
      for (const response of [activeResponse, inactiveResponse]) {
        for (const raw of wireList(response?.orders)) {
          // `get`, not `require`: a market id the backend list no longer
          // carries drops only its own row instead of rejecting the whole
          // page. The registry warns once per unresolved id. A delisted
          // market still resolves, so its rows stay.
          const market = registry.get(String(raw.market_index))
          if (market === undefined) {
            continue
          }
          const order = mapOrder(raw, market)
          if (order !== undefined && statuses.has(order.status)) {
            orders.push(order)
          }
        }
      }
      const cursor = inactiveResponse?.next_cursor || undefined
      return {
        provider: providerKey,
        orders,
        pagination: {
          limit: terminal
            ? (params.limit ?? LIGHTER_HISTORY_PAGE_SIZE)
            : orders.length,
          hasMore: cursor !== undefined,
          ...(cursor === undefined ? {} : { cursor }),
        },
      }
    },

    /**
     * Resolves either reference Lighter hands out for an order: a bare
     * `order_index` — the value `Order.orderId` carries, as streamed by
     * `orderUpdates` / `fills` — or a `client_order_index` prefixed with
     * {@link LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}, which a signed placement
     * step returns and which resolves before the venue has assigned an
     * `order_index`.
     */
    async getOrder(
      params: ProviderGetOrderParams,
      opts?: SDKRequestOptions
    ): Promise<Order> {
      const token = await requireAuthToken('order lookup', params.address)

      const client = apiClient(opts)
      const registry = getMarketRegistry(requireClient(), providerKey)
      const [account] = await Promise.all([
        fetchDetailedAccount(client, params.address),
        registry.sync(),
      ])

      const notFound = (): PerpsError =>
        new PerpsError(
          PerpsErrorCode.OrderNotFound,
          `Lighter order ${params.id} not found for ${params.address}`
        )
      const mapDetail = (order: LtOrder): Order | undefined =>
        mapOrder(order, registry.require(String(order.market_index)))
      const detail = (order: LtOrder): Order => {
        const mapped = mapDetail(order)
        if (mapped === undefined) {
          throw notFound()
        }
        return mapped
      }

      // A tx-hash route would require mapping the caller's executeAction tx
      // hash → wasm nonce → matching order, which the LI.FI backend did via
      // its `UserAction` table; the SDK has no equivalent persistence, so we
      // refuse rather than mis-resolve.
      if (TX_HASH_PATTERN.test(params.id)) {
        throw new PerpsError(
          PerpsErrorCode.OrderNotFound,
          `Lighter order id "${params.id}" looks like a tx hash. The SDK ` +
            `resolves orders by Lighter \`order_index\` or by a ` +
            `\`${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}<index>\` id — surface the ` +
            `orderId from the orderUpdates / fills WS stream, or the ` +
            `clientOrderIndex from the signed placement step, and pass it here.`
        )
      }

      if (params.id.startsWith(LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX)) {
        const clientOrderIndex = params.id.slice(
          LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX.length
        )
        if (!CLIENT_ORDER_INDEX_PATTERN.test(clientOrderIndex)) {
          throw new PerpsError(
            PerpsErrorCode.SDKError,
            `Lighter order id "${params.id}" names a client order index, but ` +
              `"${clientOrderIndex}" is not a decimal integer.`
          )
        }
        const orders = await retryOnRevoked(params.address, token, (t) =>
          fetchOrdersByClientOrderIndex(
            client,
            t,
            account.index,
            clientOrderIndex
          )
        )
        // `accountOrders` reaches active and inactive rows alike, so a reused
        // client order index can match more than one row. Prefer the live one.
        const matches = orders
          .filter((o) => o.client_order_id === clientOrderIndex)
          .flatMap((o) => mapDetail(o) ?? [])
        const hit =
          matches.find((o) => isActiveOrderStatus(o.status)) ?? matches[0]
        if (hit === undefined) {
          throw notFound()
        }
        return hit
      }

      const byOrderIndex = (o: LtOrder): boolean => o.order_id === params.id

      const active = await retryOnRevoked(params.address, token, (t) =>
        fetchActiveOrders(
          client,
          t,
          account.index,
          LIGHTER_ALL_MARKETS_WILDCARD
        )
      )
      const activeHit = active.orders.find(byOrderIndex)
      if (activeHit !== undefined) {
        return detail(activeHit)
      }

      const inactive = await retryOnRevoked(params.address, token, (t) =>
        client.getAuthed<LtOrdersResponse>('/api/v1/accountInactiveOrders', t, {
          account_index: account.index,
          market_id: LIGHTER_ALL_MARKETS_WILDCARD,
          limit: INACTIVE_ORDERS_LOOKUP_LIMIT,
        })
      )
      const inactiveHit = wireList(inactive.orders).find(byOrderIndex)
      if (inactiveHit === undefined) {
        throw notFound()
      }
      return detail(inactiveHit)
    },

    async getFills(
      params: ProviderGetFillsParams,
      opts?: SDKRequestOptions
    ): Promise<FillsResponse> {
      const token = await requireAuthToken('fills read', params.address)

      const client = apiClient(opts)
      const registry = getMarketRegistry(requireClient(), providerKey)
      const [account] = await Promise.all([
        fetchDetailedAccount(client, params.address),
        registry.sync(),
      ])

      const queryParams: Record<string, string | number | boolean> = {
        account_index: account.index,
        sort_by: 'timestamp',
        sort_dir: 'desc',
        limit: params.limit ?? DEFAULT_TRADES_LIMIT,
      }
      if (params.cursor !== undefined) {
        queryParams.cursor = params.cursor
      }

      const response = await retryOnRevoked(params.address, token, (tok) =>
        client.getAuthed<LtTradesResponse>('/api/v1/trades', tok, queryParams)
      )

      // `get`, not `require`: a market id the backend list no longer carries
      // drops only its own row instead of rejecting the whole page. The
      // registry warns once per unresolved id. A delisted market still
      // resolves, so its rows stay.
      const items = wireList(response.trades).flatMap((t): Fill[] => {
        const market = registry.get(String(t.market_id))
        const mapped = market && mapFill(t, account.index, market)
        return mapped ? [mapped] : []
      })

      return {
        provider: providerKey,
        items,
        pagination: {
          limit: params.limit ?? items.length,
          hasMore: (response.next_cursor ?? '') !== '',
          cursor: response.next_cursor || undefined,
        },
      }
    },

    async getPortfolioHistory(
      params: ProviderGetPortfolioHistoryParams,
      opts?: SDKRequestOptions
    ): Promise<PortfolioHistoryResponse> {
      const apiKey = await keyStore.get(params.address)
      const token = await requireAuthToken(
        'portfolio history read',
        params.address,
        apiKey ?? undefined
      )

      const client = apiClient(opts)
      const account = await plugin.getAccount({ address: params.address }, opts)
      const window = PNL_WINDOWS[params.range]
      const { bounds } = params
      const endTimestampSeconds = Math.floor(
        (bounds?.end ?? Date.now()) / 1_000
      )
      // A bounded read starts one bucket early, so the opening snapshot at or
      // before `start` is in the response. The venue takes no start below 0.
      const startTimestampSeconds =
        bounds !== undefined
          ? Math.max(0, Math.floor(bounds.start / 1_000) - window.bucketSeconds)
          : params.range === 'all'
            ? 0
            : endTimestampSeconds - window.countBack * window.bucketSeconds
      const queryParams: Record<string, string | number | boolean> = {
        by: 'index',
        value: String(lighterConfig(account).accountIndex),
        resolution: window.resolution,
        start_timestamp: startTimestampSeconds,
        end_timestamp: endTimestampSeconds,
        count_back:
          bounds !== undefined && params.range !== 'all'
            ? window.countBack + 1
            : window.countBack,
        ignore_transfers: false,
      }
      const read = (tok: string) =>
        client.getAuthed<LtAccountPnL>('/api/v1/pnl', tok, queryParams)

      // The read-only token may not be accepted on `/pnl`; the standard token is.
      const response = await retryWithStandardToken(
        params.address,
        apiKey,
        token,
        read
      )

      return mapPortfolioHistory(
        params.range,
        wireList(response.pnl),
        getAccountSummary(account, account.positions).portfolioValue,
        bounds
      )
    },

    async getActivity(
      params: ProviderGetActivityParams,
      opts?: SDKRequestOptions
    ): Promise<ActivitiesResponse> {
      const token = await requireAuthToken('activity read', params.address)

      const inputCursor = decodeActivityCursor(params.cursor)
      const client = apiClient(opts)
      const account = await fetchDetailedAccount(client, params.address)
      const marketRegistry = getMarketRegistry(requireClient(), providerKey)
      const assetRegistry = getAssetRegistry(requireClient(), providerKey)
      // Markets identify funding and liquidation rows; assets identify ledger
      // rows. A request for one surface must not pull the other's registry.
      const [history] = await Promise.all([
        retryOnRevoked(params.address, token, (t) =>
          fetchAllHistory(
            client,
            t,
            account.index,
            params.address,
            params.type,
            inputCursor
          )
        ),
        wantsAnyType(params.type, MARKET_BEARING_TYPES)
          ? marketRegistry.sync()
          : Promise.resolve(),
        wantsAnyType(params.type, ASSET_BEARING_TYPES)
          ? assetRegistry.sync()
          : Promise.resolve(),
      ])

      const items: ActivityItem[] = [
        ...history.deposits.deposits.map((d): ActivityItem => {
          const status = parseDepositStatus(d.status)
          return {
            id: d.id,
            provider: providerKey,
            timestamp: toIsoFromMs(d.timestamp),
            type: ActivityType.DEPOSIT,
            asset: assetRegistry.require(String(d.asset_id)),
            amount: d.amount,
            explorerLink: explorerTxUrl(bridgeChainId, d.l1_tx_hash),
            ...(d.l1_tx_hash === '' ? {} : { txHash: d.l1_tx_hash }),
            ...(status === undefined ? {} : { status }),
          }
        }),
        // `/withdraw/history` carries no fee field, so `fee` stays absent
        // rather than claiming a zero fee the venue never reported.
        ...history.withdraws.withdraws.map(
          (w): ActivityItem => ({
            id: w.id,
            provider: providerKey,
            timestamp: toIsoFromMs(w.timestamp),
            type: ActivityType.WITHDRAWAL,
            asset: assetRegistry.require(String(w.asset_id)),
            amount: w.amount,
            explorerLink: explorerTxUrl(bridgeChainId, w.l1_tx_hash),
          })
        ),
        // `get`, not `require`: a market id the backend list no longer carries
        // drops only its own row instead of rejecting the whole feed. The
        // registry warns once per unresolved id. A delisted market still
        // resolves, so its rows stay. A `rate` that does not match the decimal
        // pattern also drops only its own row.
        ...history.fundings.position_fundings.flatMap((f): ActivityItem[] => {
          const market = marketRegistry.get(String(f.market_id))
          const fundingRate = fundingPercentToFraction(f.rate)
          if (market === undefined || fundingRate === undefined) {
            return []
          }
          return [
            {
              id: `funding-${f.funding_id}`,
              provider: providerKey,
              timestamp: toIsoFromSeconds(f.timestamp),
              type: ActivityType.FUNDING,
              market,
              amount: f.change,
              positionSize: f.position_size,
              fundingRate,
            },
          ]
        }),
        // A `/liquidations` row carries the forced trade in `trade` and the
        // account snapshot that triggered it in `info`. Its `type` field is a
        // venue liquidation type, not a margin mode, so `leverageType` reads
        // the row's own position in `info.positions` instead. The endpoint
        // exposes no cascade identity, so one cross-margin cascade arrives as
        // several independent rows and each stays its own activity; grouping
        // them by `executed_at` would invent a relationship Lighter does not
        // report.
        ...history.liquidations.liquidations.flatMap((l): ActivityItem[] => {
          const market = marketRegistry.get(String(l.market_id))
          if (market === undefined) {
            return []
          }
          const notional = safeMultiplyDecimalString(
            l.trade.price,
            l.trade.size
          )
          const liquidatedNotionalPosition =
            notional === undefined ? undefined : safeAbsDecimalString(notional)
          const marginMode = wireList(l.info.positions).find(
            (p) => p.market_id === l.market_id
          )?.margin_mode
          // Lighter reports the margin mode as an integer, so the venue
          // vocabulary the contract asks for is the SDK's own literal. An
          // integer outside the two documented modes maps to no claim at all.
          const leverageType =
            marginMode === LT_MARGIN_MODE_ISOLATED
              ? ('isolated' as const)
              : marginMode === LT_MARGIN_MODE_CROSS
                ? ('cross' as const)
                : undefined
          const accountValue =
            l.info.risk_info_before.cross_risk_parameters?.total_account_value
          return [
            {
              id: `liquidation-${l.id}`,
              provider: providerKey,
              timestamp: toIsoFromMs(l.executed_at),
              type: ActivityType.LIQUIDATION,
              ...(liquidatedNotionalPosition === undefined
                ? {}
                : { liquidatedNotionalPosition }),
              // The account value at liquidation time is the pre-trade
              // snapshot, not the settled one Lighter also reports.
              ...(accountValue === undefined ? {} : { accountValue }),
              ...(leverageType === undefined ? {} : { leverageType }),
              liquidatedPositions: [{ market, size: l.trade.size }],
            } satisfies LiquidationActivity,
          ]
        }),
        // `/transfer/history` also reports the account's own spot/perps route
        // moves, where both indices are this account. Those are not transfers
        // between accounts, so they are excluded from the ledger.
        ...history.transfers.transfers
          .filter((t) => t.from_account_index !== t.to_account_index)
          .map((t): ActivityItem => {
            const direction: 'IN' | 'OUT' =
              t.from_account_index === account.index ? 'OUT' : 'IN'
            const counterpartyAccountIndex =
              direction === 'OUT' ? t.to_account_index : t.from_account_index
            return {
              id: t.id,
              provider: providerKey,
              timestamp: toIsoFromMs(t.timestamp),
              type: ActivityType.TRANSFER,
              direction,
              counterpartyAccountIndex,
              asset: assetRegistry.require(String(t.asset_id)),
              amount: t.amount,
              // The venue charges the transfer fee in the deployment's
              // settlement asset, not in the asset the row moves, so a spot
              // token transfer still reports a collateral-denominated fee.
              fees: [{ amount: t.fee, asset: collateral.displaySymbol }],
              explorerLink: isPlaceholderTxHash(t.tx_hash)
                ? undefined
                : explorerTxUrlFromBase(explorerTxBaseUrl, t.tx_hash),
              meta: {
                transferType: t.type,
                txHash: t.tx_hash,
                fromRoute: t.from_route,
                toRoute: t.to_route,
              },
            }
          }),
      ]

      const page = paginateActivity(
        items,
        inputCursor?.overflow ?? [],
        params,
        (overflowTail) =>
          encodeActivityCursor({
            deposits: history.deposits.cursor,
            withdraws: history.withdraws.cursor,
            fundings: history.fundings.next_cursor,
            liquidations: history.liquidations.next_cursor,
            transfers: history.transfers.cursor,
            overflow: overflowTail,
          })
      )

      return {
        provider: providerKey,
        items: page.items,
        pagination: page.pagination,
      }
    },

    getQuote(
      params: ProviderGetQuoteParams,
      opts?: SDKRequestOptions
    ): Promise<Quote> {
      return resolveQuote(requireClient(), providerKey, params, undefined, opts)
    },

    getAccountSummary(
      account: AccountResponse,
      positions: Position[]
    ): AccountSummary {
      return getAccountSummary(account, positions)
    },

    snapOrderPrice,

    snapOrderSize,

    calculateRoe,

    remarkPosition,

    isLeverageEqual(requested, reported, requestedInitialMarginFractionBps) {
      const requestedImf = resolveRequestedImf(
        requested,
        requestedInitialMarginFractionBps
      )
      const reportedImf = reported.initialMarginFractionBps
      if (reportedImf === undefined) {
        throw new PerpsError(
          PerpsErrorCode.ValidationError,
          'Lighter reported IMF must be a positive integer'
        )
      }
      return isDecimalStringEqual(
        requestedImf,
        validateInitialMarginFractionBps(
          reportedImf,
          'reported initialMarginFractionBps'
        )
      )
    },

    estimateLiquidationPrice: estimateLiquidationPriceAtMarketRate,

    positionRemovableMargin,

    projectConfig(
      config: AccountConfig,
      setup: SetupAction[]
    ): AccountConfigSetting[] {
      if (config.provider !== providerKey) {
        throw new PerpsError(
          PerpsErrorCode.SDKError,
          `lighterProvider.projectConfig received config for provider ` +
            `'${config.provider}'.`
        )
      }
      return projectLighterConfigSettings(config, setup)
    },

    /**
     * Hand the backend the local pubkey for REGISTER_API_KEY so its
     * idempotency check can compare against the on-chain slot. No key stored
     * for this address → omit the field; backend stages a fresh registration.
     */
    async resolveSetupParams(
      action: ActionType,
      address: Address
    ): Promise<Record<string, unknown>> {
      if (action !== ActionType.REGISTER_API_KEY) {
        return {}
      }
      const local = await keyStore.get(address)
      if (local === null) {
        return {}
      }
      return { knownPublicKey: local.apiKeyPublicKey }
    },

    /**
     * Attach the integer IMF that a leverage action stores, so the backend
     * signs the caller's exact native source and never a lossy conversion of
     * the leverage multiple.
     */
    async resolveActionRequest(
      action: ActionType,
      _address: Address,
      _signer: PerpsSigner,
      params?: ActionParamsMap[ActionType]
    ): Promise<ActionSignerContribution> {
      if (
        action !== ActionType.UPDATE_LEVERAGE ||
        params === undefined ||
        !('leverage' in params || 'initialMarginFractionBps' in params)
      ) {
        return {}
      }
      const { leverage, initialMarginFractionBps } = params
      if (leverage === undefined && initialMarginFractionBps === undefined) {
        return {}
      }
      return {
        params: {
          initialMarginFractionBps: resolveRequestedImf(
            leverage === undefined
              ? undefined
              : numberToDecimalString(leverage),
            initialMarginFractionBps
          ),
        },
      }
    },

    /**
     * Lighter's WASM signer computes the L2 tx hash before submission, so an
     * execute result carries it and resolves against this instance's explorer.
     */
    resolveExplorerLink(txHash: string): string | undefined {
      return explorerTxUrlFromBase(explorerTxBaseUrl, txHash)
    },

    validateActionSteps(steps, address, request) {
      validateLighterDepositSteps(providerKey, steps, address, request)
    },

    async signActions(
      method: SigningMethod,
      steps: ActionStep[],
      address: Address,
      ctx?: SignActionsContext
    ): Promise<SignActionsResult> {
      if (steps.some((step) => ORDER_PLACEMENT_ACTIONS.has(step.action))) {
        await assertOrderTier(address)
      }
      if (steps.some((step) => step.action === ActionType.SEND_ASSET)) {
        await assertSendAssetMode(address)
      }
      return lighterSignActions(
        {
          providerKey,
          signer,
          keyStore,
          apiClient: apiClient(),
          apiKeyFreshness,
          resolveAccountIndex: async (addr) => {
            const apiKey = await keyStore.get(addr)
            if (apiKey !== null) {
              return apiKey.accountIndex
            }
            const account = await fetchDetailedAccount(apiClient(), addr)
            return account.index
          },
        },
        method,
        steps,
        address,
        ctx
      )
    },
  }
  return plugin
}

/**
 * Lighter mainnet provider plugin. Returns an object implementing
 * {@link PerpsProviderPlugin}, mirroring the `EthereumProvider()` /
 * `hyperliquidProvider()` shape used by the rest of the LI.FI SDK family.
 *
 * Read functions call Lighter's REST API directly with no LI.FI backend hop;
 * auth-gated reads resolve their token via the order documented on
 * {@link LighterProviderOptions}. Write actions (`WASM_BLOB` and `EVM_TX`
 * signing) are dispatched via `signActions` — `PerpsClient.execute` delegates
 * those arms here. The instance owns its WASM signer, API-key store and
 * read-only token manager.
 *
 * @example
 * ```ts
 * const client = createPerpsClient({
 *   apiKey: 'your-api-key',
 *   providers: [lighterProvider()],
 * })
 * ```
 * @public
 */
export const lighterProvider = (
  options: LighterProviderOptions = {}
): LighterPerpsProvider =>
  createLighterProvider(LIGHTER_MAINNET_DEPLOYMENT, options)

/**
 * Lighter-on-Robinhood-chain provider plugin. Same contract as
 * {@link lighterProvider}, bound to the RH deployment: its own endpoints,
 * zkLighter signing chain id, USDG collateral, and its own signer, API-key
 * store and read-only token manager. Registering both factories on one client
 * keeps their credentials and caches separate.
 *
 * @example
 * ```ts
 * const client = createPerpsClient({
 *   apiKey: 'your-api-key',
 *   providers: [lighterProvider(), lighterRhProvider()],
 * })
 * ```
 * @public
 */
export const lighterRhProvider = (
  options: LighterProviderOptions = {}
): LighterPerpsProvider => createLighterProvider(LIGHTER_RH_DEPLOYMENT, options)

/**
 * Alias matching `@lifi/sdk`'s capitalised factory naming (`EVM()`, `EthereumProvider()`).
 *
 * @public
 */
export const Lighter = lighterProvider
