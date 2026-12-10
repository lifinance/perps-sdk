import {
  createMemoryStorage,
  createPerpsClient,
  ETHEREUM_USDC,
  PerpsClient,
  PerpsError,
  PerpsExecutionError,
  type PerpsProviderPlugin,
  type PerpsSDKClient,
  safeSnapOrderPrice,
} from '@lifi/perps-sdk'
import type {
  AccountResponse,
  ActionResult,
  HmacActionStep,
  HmacSignedActionStep,
  OndoAccountBalance,
  PerpsMarket,
  PortfolioHistoryRange,
  Provider,
  SessionActionStep,
  SetupAction,
  SiweActionStep,
} from '@lifi/perps-types'
import {
  ActionRelay,
  ActionType,
  ActivityType,
  DepositStatus,
  FillClassification,
  LiquidityRole,
  MarginMode,
  OrderSide,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  PerpsSigner,
  PositionMarginAdjustment,
  PositionSide,
  SigningMethod,
  SPOT_CATEGORY_ID,
  TriggerCondition,
  UserActionStatus,
} from '@lifi/perps-types'
import { createWalletClient, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet } from 'viem/chains'
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from 'vitest'
import { ONDO_RULES } from '../test/fixtures.js'
import { hmacSignRequest } from './auth/hmac.js'
import { OndoApiKeyStore } from './auth/OndoApiKeyStore.js'
import { OndoTokenStore } from './auth/OndoTokenStore.js'
import { ONDO_PROVIDER_KEY } from './constants.js'
import { ondoProvider } from './OndoProvider.js'
import type { OndoApiKey, OndoAuthToken } from './types/auth.js'
import type {
  OndoBalanceSummary,
  OndoCreatedApiKey,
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
  OndoWalletDeposit,
  OndoWalletWithdrawal,
} from './types/wire.js'
import { OndoApiError, OndoSessionExpiredError } from './utils/apiClient.js'
import { mapPosition } from './utils/mapPosition.js'

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const ADDRESS = '0x1111111111111111111111111111111111111111' as const

const API_URL = 'https://api.ondoperps-sandbox.xyz'

const STUB_CLIENT = {
  config: { apiUrl: 'https://backend.test/v1/perps' },
} as PerpsSDKClient

const ONDO_COLLATERAL_ASSET = {
  providerId: 'ondo',
  id: 'USDC',
  displaySymbol: 'USDC',
  displayName: 'USD Coin',
  logoURI: 'https://cdn.ondoperps.xyz/symbol-icons/USDC.svg',
}

const ACCOUNT_PROVIDER_METADATA: Provider = {
  key: 'ondo',
  name: 'Ondo',
  logoURI: '',
  signingMethod: SigningMethod.HMAC,
  active: true,
  setup: [],
  actions: [],
  supportedIntervals: [],
  fundingHistoryRanges: [],
  rules: ONDO_RULES,
  categories: [{ id: 'ondo', quoteAsset: ONDO_COLLATERAL_ASSET }],
}

const nowSecs = () => Math.floor(Date.now() / 1000)

const AUTH_TOKEN_EXPIRY = nowSecs() + 3600

const AUTH_TOKEN: OndoAuthToken = {
  identifier: ADDRESS.toLowerCase(),
  authType: 'erc4361',
  accountId: 'acct-1',
  issuedAtSecs: nowSecs() - 60,
  expirationSecs: AUTH_TOKEN_EXPIRY,
  token: 'ondo-jwt-token',
}

const API_KEY: OndoApiKey = {
  keyId: 'key-1',
  apiSecret: 'super-secret',
  name: 'lifi-perps',
  createdAt: '2026-07-14T00:00:00.000Z',
  scopes: ['trade', 'transfer'],
}

// Real `POST /v1/api_keys` result: the HMAC secret arrives as `secretKey`.
const CREATED_API_KEY: OndoCreatedApiKey = {
  keyId: 'ondoKeyId_abc',
  name: 'lifi-perps',
  createdAt: '2026-07-15T12:31:55.781433839Z',
  scopes: ['trade', 'transfer'],
  secretKey: 'ondoApiSecret_xyz',
}

const MARKETS_RESPONSE = {
  markets: [
    {
      providerId: 'ondo',
      id: 'AAPL-USD.P',
      categoryId: 'ondo',
      baseAsset: {
        providerId: 'ondo',
        id: 'AAPL',
        displaySymbol: 'AAPL',
        logoURI: '',
      },
      quoteAsset: {
        ...ONDO_COLLATERAL_ASSET,
        displayName: 'USD Coin from market metadata',
      },
      szDecimals: 2,
      priceDecimals: 2,
      markPrice: '202.05',
      maxLeverage: 20,
      onlyIsolated: false,
      positionMarginAdjustment: PositionMarginAdjustment.NONE,
      maintenanceMarginRate: '0.02',
      funding: { rate: '0.0001', nextFundingTime: 0 },
    },
  ],
}

const MARKET_DISPLAY = {
  providerId: 'ondo',
  id: 'AAPL-USD.P',
  categoryId: 'ondo',
  baseAsset: MARKETS_RESPONSE.markets[0].baseAsset,
  quoteAsset: MARKETS_RESPONSE.markets[0].quoteAsset,
}

const PERPS_MARKET_DISPLAY = {
  ...MARKET_DISPLAY,
  positionMarginAdjustment: PositionMarginAdjustment.NONE,
}

const BALANCE_RESULT: OndoBalanceSummary = {
  walletBalance: '1000',
  realizedPnl: '25',
  unrealizedPnl: '15.5',
  marginBalance: '1015.5',
  usedMargin: '401',
  availableMargin: '614.5',
  withdrawableMargin: '599',
  maintenanceMarginRequirement: '40.1',
  totalMaintenanceMargin: '40.1',
  marginRatio: '0.039',
  leverage: '2',
  underLiquidation: false,
  totalFundingPayments: '-0.12',
  totalTradingFees: '1.2',
  totalPnL: '40.5',
}

const POSITION_RESULT: OndoPosition = {
  market: 'AAPL-USD.P',
  direction: 'long',
  netQuantity: '10',
  averageEntryPrice: '200.5',
  usedMargin: '401',
  unrealizedPnl: '15.5',
  markPrice: '202.05',
  liquidationPrice: '182.3',
  bankruptcyPrice: '180.5',
  maintenanceMargin: '40.1',
  notionalValue: '2020.5',
  leverage: '5',
  netFundingSinceNeutral: '-0.12',
  returnOnEquity: '0.038',
}

const ORDER_OPEN: OndoOrder = {
  orderId: 'ord-1',
  side: 'buy',
  price: '200',
  size: '10',
  market: 'AAPL-USD.P',
  filledSize: '4',
  lastFillSize: '4',
  filledCost: '802',
  fee: '0.4',
  status: 'open',
  createdAt: '2026-07-01T12:00:00Z',
  type: 'limit',
  timeInForce: 'GTC',
  reduceOnly: false,
}

const ORDER_UNTRIGGERED: OndoOrder = {
  orderId: 'ord-2',
  side: 'sell',
  price: '0',
  size: '10',
  market: 'AAPL-USD.P',
  filledSize: '0',
  lastFillSize: '0',
  filledCost: '0',
  fee: '0',
  status: 'untriggered',
  createdAt: '2026-07-01T12:05:00Z',
  type: 'stopMarket',
  stopOrderType: 'stopLoss',
  triggerPrice: '190',
  reduceOnly: true,
}

const ORDER_CANCELED: OndoOrder = {
  orderId: 'ord-3',
  side: 'buy',
  price: '195',
  size: '1',
  market: 'AAPL-USD.P',
  filledSize: '0',
  lastFillSize: '0',
  filledCost: '0',
  fee: '0',
  status: 'canceled',
  createdAt: '2026-07-01T11:00:00Z',
  canceledAt: '2026-07-01T11:30:00Z',
  cancelReason: 'user',
  type: 'limit',
  timeInForce: 'GTC',
}

const FILL_RESULT: OndoFill = {
  id: 'fill-1',
  orderId: 'ord-1',
  market: 'AAPL-USD.P',
  price: '200.5',
  size: '4',
  side: 'buy',
  filledCost: '802',
  fee: '0.4',
  time: '2026-07-01T12:01:00Z',
  isMaker: false,
  direction: 'openLong',
  feeRebate: '0.1',
}

const FUNDING_RESULT: OndoFundingFeeTransfer = {
  market: 'AAPL-USD.P',
  time: '2026-07-01T12:00:00Z',
  markPrice: '202.05',
  positionSize: '10',
  positionDirection: 'long',
  rate: '0.0001',
  payer: 'long',
  amount: '-0.12',
}

const LIQUIDATION_RESULT: OndoLiquidationEvent = {
  id: 'liq-1',
  time: '2026-07-01T14:00:00Z',
  initiatedAt: '2026-07-01T13:59:58Z',
  accountId: 'acct-1',
  status: 'stop',
  insuranceFundUsed: '0',
  adl: false,
  retryCount: 0,
  triggeringPositions: [POSITION_RESULT],
  filledQuoteSize: '1820',
  filledQuantity: '10',
}

const DEPOSIT_RESULT: OndoWalletDeposit = {
  coin: 'USDC',
  size: '1000.00',
  status: 'confirmed',
  txid: '0xabc123',
  fromAddress: '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF',
  time: '2026-07-01T10:30:00Z',
  chainId: 'eth-mainnet',
  usdValue: '1000.00',
}

const WITHDRAWAL_RESULT: OndoWalletWithdrawal = {
  coin: 'USDC',
  size: '500.00',
  status: 'complete',
  address: '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF',
  withdrawal_id: 'w_1',
  txid: '0xdef456',
  customer_withdrawal_id: 'cw-1',
  time: '2026-07-02T15:45:00Z',
  chainId: 'eth-mainnet',
  usdValue: '500.00',
  usdFee: '1.50',
  from: { id: 'acct-1', wallet: 'margin' },
}

// `MaxOrderSizesRes` with asymmetric sides, as an open long reports them.
const MAX_ORDER_SIZES_RESULT: OndoMaxOrderSizesRes = {
  percent100: { maxBidBaseSize: '3', maxAskBaseSize: '12.5' },
  percent75: { maxBidBaseSize: '2.25', maxAskBaseSize: '9.375' },
  percent50: { maxBidBaseSize: '1.5', maxAskBaseSize: '6.25' },
  percent25: { maxBidBaseSize: '0.75', maxAskBaseSize: '3.125' },
}

const LEVERAGE_RESULT: OndoLeverage[] = [
  { market: 'AAPL-USD.P', leverage: '5' },
]

const MARK_PRICES_RESULT: Record<string, OndoRestMarkPrice> = {
  'AAPL-USD.P': {
    market: 'AAPL-USD.P',
    pair: { base: 'AAPL', quote: 'USD' },
    price: '202.1',
    markPrice: '202.05',
    oraclePrice: '202.04999999999999',
    lastExternalPrice: '202.04999999999999',
    lastUpdatedTime: '2026-07-01T12:00:00.000000000Z',
  },
  'TSLA-USD.P': {
    market: 'TSLA-USD.P',
    pair: { base: 'TSLA', quote: 'USD' },
    price: '180.25',
    markPrice: '180.25',
    oraclePrice: '180.24500000000000001',
    lastExternalPrice: '180.24500000000000001',
    lastUpdatedTime: '2026-07-01T12:00:00.000000000Z',
  },
}

const DEPOSIT_ADDRESS = '0x2222222222222222222222222222222222222222'

const ACCOUNT_INFO_RESULT = {
  accountID: 'acct-1',
  identifier: ADDRESS.toLowerCase(),
  authType: 'erc4361',
  accountState: 'open',
  withdrawalFeeUSD: '0',
  termsVersion: 1,
  termsUnixSecs: 1_750_000_000,
  privacyVersion: 1,
  privacyUnixSecs: 1_750_000_000,
  marketingConsent: 'none',
}

// ---------------------------------------------------------------------------
// fetch mock setup
// ---------------------------------------------------------------------------

interface Recorded {
  url: string
  init?: RequestInit
}

let recorded: Recorded[] = []
let fetchMock: Mock<
  (url: string | URL, init?: RequestInit) => Promise<Response>
>
/** `GET /v1/account/referral` result; `null` mirrors an unreferred account. */
let referralResult: {
  code: string
  commission?: unknown
  rebate?: unknown
} | null
/** `GET /v1/account` result; its versions drive `termsAccepted`. */
let accountInfoResult: typeof ACCOUNT_INFO_RESULT
/** POST /v1/wallet/deposit_address/list result. */
let depositAddressResult: unknown
/** `GET /v1/wallet/address_book` result. */
let addressBookResult: unknown
/** `GET /v1/wallet/deposits` result; `null` mirrors an empty venue collection. */
let depositsResult: OndoWalletDeposit[] | null
/** `GET /v1/perps/positions` result; `null` mirrors an empty venue collection. */
let positionsResult: OndoPosition[] | null
let orderDetailResult: OndoOrder
let providersResult: Provider[]
let accountFeeTierResult: unknown
/** `GET /v1/perps/balance` result. */
let balanceResult: OndoBalanceSummary
/** `GET /v1/perps/max_order_size` response body and HTTP status. */
let maxOrderSizeResponse: { body: unknown; status: number }
/** `GET /v1/perps/leverage` response body and HTTP status. */
let leverageResponse: { body: unknown; status: number }
/** `GET /v1/perps/fills` result rows. */
let fillsResult: OndoFill[]
/** `GET /v1/perps/fills` `pageInfo.nextCursor`; Ondo sends `''` on the last page. */
let fillsNextCursor: string
/** `GET /v1/perps/mark_prices` response body and HTTP status. */
let markPricesResponse: { body: unknown; status: number }
/** `GET /status` answer: `serverTime` is the client clock moved by `offsetMs`. */
let statusAnswer: { offsetMs: number; status: number }

const PORTFOLIO_GRAPH_RESULT: OndoPortfolioGraphPoint[] = [
  {
    time: '2025-03-04T00:00:00Z',
    marginBalance: '4800.00',
    totalPnL: '180.00',
    realizedPnl: '200.00',
    netInvested: '4620.00',
    fillVolume: '240000.00',
    allTimeDeposits: '5000.00',
    allTimeWithdrawals: '500.00',
  },
  {
    time: '2025-03-05T00:00:00Z',
    marginBalance: '4950.00',
    totalPnL: '232.00',
    realizedPnl: '250.00',
    netInvested: '4750.00',
    fillVolume: '250000.00',
    allTimeDeposits: '5000.00',
    allTimeWithdrawals: '500.00',
  },
]

const PORTFOLIO_SUMMARY_RESULT: OndoPortfolioSummary = {
  marginBalance: '4950.00',
  netInvested: '4750.00',
  totalPnL: '232.00',
  realizedPnl: '250.00',
  volume7d: '15000.00',
  volume30d: '85000.00',
  volumeAllTime: '250000.00',
}

const respond = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const envelope = <T>(result: T) => ({ success: true, result })

const ACCOUNT_FEE_TIER = {
  enabled: true,
  tierIndex: 1,
  perpsFeesByMarket: {
    'AAPL-USD.P': { makerFee: '0.00015', takerFee: '0.00045', override: false },
    'TSLA-USD.P': { makerFee: '-0.00003', takerFee: '0.0004', override: true },
  },
  spotFeesByMarket: {
    'SPY-USDC': { makerFee: '0.00015', takerFee: '0.000525', override: false },
  },
}

beforeEach(() => {
  recorded = []
  referralResult = { code: 'K04HBJ', rebate: 0.1 }
  accountInfoResult = { ...ACCOUNT_INFO_RESULT }
  depositAddressResult = []
  addressBookResult = { addressBook: [] }
  depositsResult = [DEPOSIT_RESULT]
  positionsResult = [POSITION_RESULT]
  orderDetailResult = ORDER_OPEN
  providersResult = [ACCOUNT_PROVIDER_METADATA]
  accountFeeTierResult = ACCOUNT_FEE_TIER
  balanceResult = BALANCE_RESULT
  maxOrderSizeResponse = { body: envelope(MAX_ORDER_SIZES_RESULT), status: 200 }
  leverageResponse = { body: envelope(LEVERAGE_RESULT), status: 200 }
  fillsResult = [FILL_RESULT]
  fillsNextCursor = 'fills-cur-2'
  markPricesResponse = { body: envelope(MARK_PRICES_RESULT), status: 200 }
  statusAnswer = { offsetMs: 0, status: 200 }
  fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url)
    if (u.includes('backend.test/v1/perps/marketsContext')) {
      return respond({
        prices: [
          { provider: 'ondo', marketId: 'AAPL-USD.P', markPrice: '200' },
        ],
      })
    }
    if (u.includes('backend.test/v1/perps/orderbook')) {
      return respond({
        provider: 'ondo',
        marketId: 'AAPL-USD.P',
        bids: [],
        asks: [{ price: '200', size: '10' }],
        timestamp: 1704067200000,
      })
    }
    if (u.includes('backend.test/v1/perps/markets')) {
      return respond(MARKETS_RESPONSE)
    }
    if (u.includes('backend.test/v1/perps/assets')) {
      return respond({ assets: [ONDO_COLLATERAL_ASSET] })
    }
    if (u.includes('backend.test/v1/perps/providers')) {
      return respond({ providers: providersResult })
    }
    recorded.push({ url: u, init })
    if (u === `${API_URL}/status`) {
      return statusAnswer.status === 200
        ? respond(
            envelope({
              marketStatus: 'open',
              serverTime: Date.now() + statusAnswer.offsetMs,
            })
          )
        : respond(
            { success: false, error: 'bad request', error_code: 'unknown' },
            statusAnswer.status
          )
    }
    if (u.includes('/v1/perps/balance')) {
      return respond(envelope(balanceResult))
    }
    if (u.includes('/v1/perps/max_order_size')) {
      return respond(maxOrderSizeResponse.body, maxOrderSizeResponse.status)
    }
    if (u.includes('/v1/perps/leverage')) {
      return respond(leverageResponse.body, leverageResponse.status)
    }
    if (u.includes('/v1/perps/mark_prices')) {
      return respond(markPricesResponse.body, markPricesResponse.status)
    }
    if (u.includes('/v1/perps/positions')) {
      return respond(envelope(positionsResult))
    }
    if (u.includes('/v1/perps/twap/orders/running')) {
      return respond(envelope([]))
    }
    if (u.includes('/v1/perps/orders/')) {
      return respond(envelope(orderDetailResult))
    }
    if (u.includes('/v1/perps/orders')) {
      return respond({
        success: true,
        result: [ORDER_OPEN, ORDER_UNTRIGGERED, ORDER_CANCELED],
        pageInfo: { nextCursor: 'orders-cur-2' },
      })
    }
    if (u.includes('/v1/perps/fills')) {
      return respond({
        success: true,
        result: fillsResult,
        pageInfo: { nextCursor: fillsNextCursor },
      })
    }
    if (u.includes('/v1/perps/funding_fees')) {
      return respond({
        success: true,
        result: [FUNDING_RESULT],
      })
    }
    if (u.includes('/v1/perps/liquidation_history')) {
      return respond({
        success: true,
        result: [LIQUIDATION_RESULT],
      })
    }
    if (u.includes('/v1/portfolio/summary/graph')) {
      return respond(envelope(PORTFOLIO_GRAPH_RESULT))
    }
    if (u.includes('/v1/portfolio/summary')) {
      return respond(envelope(PORTFOLIO_SUMMARY_RESULT))
    }
    if (u.includes('/v1/wallet/deposits')) {
      return respond({ success: true, result: depositsResult })
    }
    if (u.includes('/v1/wallet/withdrawals')) {
      return respond({ success: true, result: [WITHDRAWAL_RESULT] })
    }
    if (u.includes('/v1/agreement')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        termsVersion: number
        privacyVersion: number
      }
      accountInfoResult = {
        ...accountInfoResult,
        termsVersion: body.termsVersion,
        privacyVersion: body.privacyVersion,
      }
      return respond(envelope({}))
    }
    if (u.includes('/v1/wallet/deposit_address/list')) {
      return respond(envelope(depositAddressResult))
    }
    if (u.includes('/v1/wallet/address_book')) {
      return respond(envelope(addressBookResult))
    }
    if (u.includes('/v1/account/referral')) {
      return respond(envelope(referralResult))
    }
    if (u.endsWith('/v1/perps/fee_tier')) {
      return respond(envelope(accountFeeTierResult))
    }
    if (u.includes('/v1/account')) {
      return respond(envelope(accountInfoResult))
    }
    throw new Error(`Unhandled URL in test: ${u}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// Provider construction helpers
// ---------------------------------------------------------------------------

/** A provider with a valid session token seeded into its (shared) storage. */
const loggedInProvider = async () => {
  const storage = createMemoryStorage()
  const store = new OndoTokenStore(storage, API_URL)
  await store.set(ADDRESS, AUTH_TOKEN)
  const provider = ondoProvider({ apiUrl: API_URL, storage })
  provider.bind(STUB_CLIENT)
  return { provider, store, storage }
}

const loggedOutProvider = () => {
  const provider = ondoProvider({
    apiUrl: API_URL,
    storage: createMemoryStorage(),
  })
  provider.bind(STUB_CLIENT)
  return provider
}

const authHeaderOf = (r: Recorded) =>
  new Headers(r.init?.headers).get('authorization')

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('OndoProvider — `type` field', () => {
  it('reports `ondo` as the provider key', () => {
    const provider = ondoProvider()
    expect(provider.type).toBe('ondo')
  })
})

describe('OndoProvider — order snapping and liquidation surface', () => {
  const market: PerpsMarket = MARKETS_RESPONSE.markets[0]

  it('snaps prices half-up and sizes truncated against the market decimals', () => {
    const provider = ondoProvider()
    expect(provider.snapOrderPrice(market, '201.555')).toBe('201.56')
    expect(provider.snapOrderSize(market, '0.129')).toBe('0.12')
  })

  it('snaps an off-grid price through safeSnapOrderPrice', () => {
    const client = createPerpsClient({
      integrator: 'test',
      apiKey: 'k',
      providers: [ondoProvider()],
    })
    expect(safeSnapOrderPrice(client, market, '201.555')).toBe('201.56')
  })

  it('keeps per-user trading limits out of static market metadata', () => {
    expect(market.maxMarketOrderUsd).toBeUndefined()
    expect(market.maxLimitOrderUsd).toBeUndefined()
  })

  it('estimates liquidation from the market maintenanceMarginRate', () => {
    const provider = ondoProvider()
    // entry * (1 - 1/leverage) / (1 - mmr) = 200 * 0.8 / 0.98
    const liq = provider.estimateLiquidationPrice(market, {
      entryPrice: '200',
      leverage: '5',
      isLong: true,
      marginMode: MarginMode.ISOLATED,
    })
    expect(liq).toBe('163.2653061224489795918367346938775510204082')
  })

  it('gives no liquidation estimate for a cross order', () => {
    expect(
      ondoProvider().estimateLiquidationPrice(market, {
        entryPrice: '200',
        leverage: '5',
        isLong: true,
        marginMode: MarginMode.CROSS,
      })
    ).toBeUndefined()
  })

  it('gives no liquidation estimate for an add to a cross Ondo position', () => {
    expect(
      ondoProvider().estimateLiquidationPrice(market, {
        entryPrice: '200',
        leverage: '5',
        isLong: true,
        marginMode: MarginMode.ISOLATED,
        size: '1',
        position: mapPosition(POSITION_RESULT, market),
      })
    ).toBeUndefined()
  })
})

// The data-read account-access contract: every read below throws
// `SetupRequired` with no session and `Unauthorized` once the venue rejects the
// session, and resolves its empty value on an account with no rows. Ondo opens
// the venue account at the SIWE login, so a wallet with a session always has
// an account and the contract has no no-account case.
const SESSION_GATED_READS: ReadonlyArray<
  [
    string,
    string,
    (p: PerpsProviderPlugin) => Promise<unknown>,
    { resolves: object } | undefined,
  ]
> = [
  [
    'getWithdrawableBalances',
    'withdrawable balances read',
    (p) => p.getWithdrawableBalances!({ address: ADDRESS }),
    { resolves: [] },
  ],
  [
    'getMarginHealth',
    'margin health read',
    (p) => p.getMarginHealth!({ address: ADDRESS }),
    { resolves: { liquidationThreshold: '1' } },
  ],
  [
    'getAvailableToTrade',
    'available-to-trade read',
    (p) => p.getAvailableToTrade!({ address: ADDRESS, marketId: 'AAPL-USD.P' }),
    { resolves: { marketId: 'AAPL-USD.P' } },
  ],
  [
    'getPositions',
    'positions read',
    (p) => p.getPositions({ address: ADDRESS }).then((r) => r.positions),
    { resolves: [] },
  ],
  [
    'getOrders',
    'orders read',
    (p) => p.getOrders({ address: ADDRESS }).then((r) => r.orders),
    { resolves: [] },
  ],
  [
    'getOrder',
    'order lookup',
    (p) => p.getOrder({ address: ADDRESS, id: 'ord-1' }),
    undefined,
  ],
  [
    'getFills',
    'fills read',
    (p) => p.getFills({ address: ADDRESS, limit: 5 }).then((r) => r.items),
    { resolves: [] },
  ],
  [
    'getActivity',
    'activity read',
    (p) => p.getActivity({ address: ADDRESS }).then((r) => r.items),
    { resolves: [] },
  ],
  [
    'getPortfolioHistory',
    'portfolio history read',
    (p) =>
      p.getPortfolioHistory!({ address: ADDRESS, range: '7d' }).then(
        (r) => r.points
      ),
    { resolves: [] },
  ],
  [
    'getMarketSettings',
    'market settings read',
    (p) =>
      p.getMarketSettings({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      }),
    { resolves: { marginMode: MarginMode.CROSS, leverage: '5' } },
  ],
]

const sessionRequiredError = (read: string) => ({
  code: PerpsErrorCode.SetupRequired,
  message: `Ondo ${read} requires a session token. Run the SIWE login first.`,
  tool: ONDO_PROVIDER_KEY,
})

const sessionRejectedError = (read: string) => ({
  code: PerpsErrorCode.Unauthorized,
  message: `Ondo ${read} failed: the venue rejected the session; sign in again.`,
  tool: ONDO_PROVIDER_KEY,
  cause: expect.any(OndoSessionExpiredError),
})

describe('Ondo market fee tiers', () => {
  it.each([
    ['AAPL-USD.P', 'ondo', { maker: '0.000135', taker: '0.000405' }],
    ['TSLA-USD.P', 'ondo', { maker: '-0.00003', taker: '0.00036' }],
    ['SPY-USDC', SPOT_CATEGORY_ID, { maker: '0.00015', taker: '0.000525' }],
  ])('returns the effective rates for %s', async (marketId, categoryId, expected) => {
    referralResult = { code: 'K04HBJ', rebate: '0.1' }
    const { provider } = await loggedInProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId, categoryId },
      })
    ).resolves.toEqual(expected)
    expect(
      recorded
        .filter(({ url }) => url.endsWith('/v1/perps/fee_tier'))
        .map(authHeaderOf)
    ).toEqual([`Bearer ${AUTH_TOKEN.token}`])
  })

  it('preserves the rates for an authenticated account without a referral', async () => {
    referralResult = null
    const { provider } = await loggedInProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      })
    ).resolves.toEqual({ maker: '0.00015', taker: '0.00045' })
  })

  it('rejects a market that has no entry in the venue response', async () => {
    const { provider } = await loggedInProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'SPY-USDC', categoryId: 'ondo' },
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('rejects a market when the venue omits its fee map', async () => {
    accountFeeTierResult = {
      ...ACCOUNT_FEE_TIER,
      perpsFeesByMarket: undefined,
    }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.ValidationError,
      message: 'Ondo reports no fee rates for market AAPL-USD.P.',
      tool: ONDO_PROVIDER_KEY,
    })
  })

  it.each([
    '-0.01',
    '1.01',
  ])('rejects the out-of-range referral rebate %s', async (rebate) => {
    referralResult = { code: 'K04HBJ', rebate }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: 'Ondo referral.rebate must be between 0 and 1.',
      tool: ONDO_PROVIDER_KEY,
    })
  })

  it('returns the backend base tier without an Ondo session', async () => {
    providersResult = [
      {
        ...ACCOUNT_PROVIDER_METADATA,
        rules: {
          ...ONDO_RULES,
          fees: {
            ...ONDO_RULES.fees,
            schedule: {
              ...ONDO_RULES.fees.schedule,
              baseMaker: '0.0003',
              tiers: [
                {
                  ...ONDO_RULES.fees.schedule.tiers[0],
                  taker: { perps: '0.0007', spot: '0.0008' },
                },
                ...ONDO_RULES.fees.schedule.tiers,
              ],
            },
          },
        },
      },
    ]
    const provider = loggedOutProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'SPY-USDC', categoryId: SPOT_CATEGORY_ID },
      })
    ).resolves.toEqual({ maker: '0.0003', taker: '0.0008' })
    expect(recorded).toEqual([])
  })

  it('uses the base tier and removes the session when Ondo rejects it', async () => {
    const fetch = fetchMock.getMockImplementation()
    if (fetch === undefined) {
      throw new Error('Expected the venue fetch mock.')
    }
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) =>
        String(url).endsWith('/v1/perps/fee_tier')
          ? respond({ success: false, error: 'token expired' }, 401)
          : fetch(url, init)
    )
    const { provider, store } = await loggedInProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      })
    ).resolves.toEqual({ maker: '0.0002', taker: '0.0005' })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

it('uses the public base taker rate for a quote even with an active session', async () => {
  const { provider } = await loggedInProvider()
  await expect(
    provider.getQuote({
      type: 'perps',
      symbol: 'AAPL',
      side: 'buy',
      size: '1000',
    })
  ).resolves.toMatchObject({ feeUsd: '0.5' })
  expect(recorded).toEqual([])
})

describe('OndoProvider — reads without a session', () => {
  it('getAccount returns an empty snapshot with a loggedIn: false config', async () => {
    const provider = loggedOutProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).not.toHaveProperty('referralRebateRate')
    expect(account).toEqual({
      provider: 'ondo',
      address: ADDRESS,
      balances: [],
      collateralBalances: [],
      positions: [],
      marginUsed: '0',
      unrealizedPnl: '0',
      feeTier: { maker: '0.0002', taker: '0.0005' },
      config: {
        provider: 'ondo',
        loggedIn: false,
        termsAccepted: false,
        apiKeyRegistered: false,
        referralSet: false,
        depositAddress: null,
        pooledCollateral: false,
      },
    })
    expect(recorded).toHaveLength(0)
  })

  it.each(
    SESSION_GATED_READS
  )('%s throws SetupRequired without a venue call', async (_method, read, call) => {
    const provider = loggedOutProvider()
    await expect(call(provider)).rejects.toMatchObject(
      sessionRequiredError(read)
    )
    expect(recorded).toHaveLength(0)
  })

  it('accountExists resolves false without a venue call', async () => {
    const provider = loggedOutProvider()
    await expect(provider.accountExists({ address: ADDRESS })).resolves.toBe(
      false
    )
    expect(recorded).toHaveLength(0)
  })
})

describe('OndoProvider — data reads on an account with no rows', () => {
  const EMPTY_FEEDS = [
    '/v1/perps/orders',
    '/v1/perps/fills',
    '/v1/perps/funding_fees',
    '/v1/perps/liquidation_history',
    '/v1/wallet/deposits',
    '/v1/wallet/withdrawals',
    '/v1/portfolio/summary/graph',
  ]

  it.each(
    SESSION_GATED_READS.flatMap(([method, , call, empty]) =>
      empty === undefined ? [] : [[method, call, empty] as const]
    )
  )('%s resolves its empty value', async (_method, call, empty) => {
    positionsResult = null
    balanceResult = { ...BALANCE_RESULT, withdrawableMargin: '0' }
    const venue = fetchMock.getMockImplementation()
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) =>
        EMPTY_FEEDS.some((path) => String(url).includes(path))
          ? respond({ success: true, result: [] })
          : venue!(url, init)
    )
    const { provider } = await loggedInProvider()

    await expect(call(provider)).resolves.toMatchObject(empty.resolves)
  })
})

describe('OndoProvider — getWithdrawableBalances (logged in)', () => {
  it('returns one perps row of withdrawableMargin on the collateral asset', async () => {
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([
      {
        assetId: ONDO_COLLATERAL_ASSET.id,
        categoryId: 'ondo',
        available: BALANCE_RESULT.withdrawableMargin,
        max: BALANCE_RESULT.withdrawableMargin,
        withdrawalFee: ACCOUNT_INFO_RESULT.withdrawalFeeUSD,
        isFeeDeducted: false,
      },
    ])
  })

  it('sets the account withdrawalFeeUSD as the row fee in collateral units', async () => {
    accountInfoResult = { ...ACCOUNT_INFO_RESULT, withdrawalFeeUSD: '1.50' }
    const { provider } = await loggedInProvider()

    const rows = await provider.getWithdrawableBalances!({ address: ADDRESS })
    expect(rows.map((row) => row.withdrawalFee)).toEqual(['1.50'])
    expect(recorded.some((r) => r.url === `${API_URL}/v1/account`)).toBe(true)
  })

  it('rejects when the account withdrawalFeeUSD is not a decimal', async () => {
    accountInfoResult = { ...ACCOUNT_INFO_RESULT, withdrawalFeeUSD: 'n/a' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message:
        "ondo field `account.withdrawalFeeUSD` is not a valid decimal: 'n/a'",
      tool: 'ondo',
    })
  })

  it('rejects when the /v1/account read fails', async () => {
    const { provider } = await loggedInProvider()
    const venue = fetchMock.getMockImplementation()
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) =>
        String(url).endsWith('/v1/account')
          ? respond({ success: false, error: 'venue exploded' }, 500)
          : venue!(url, init)
    )

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toThrowError(/Ondo API request failed/)
  })

  it('omits the row when the withdrawable margin is zero', async () => {
    balanceResult = { ...BALANCE_RESULT, withdrawableMargin: '0' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([])
  })

  it('rejects when the provider metadata carries no collateral asset', async () => {
    providersResult = [
      {
        ...ACCOUNT_PROVIDER_METADATA,
        categories: [{ id: 'ondo', quoteAsset: null }],
      },
    ]
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: 'Ondo provider metadata is missing its collateral asset',
      tool: 'ondo',
    })
  })

  it('rejects when the withdrawable margin is not a decimal', async () => {
    balanceResult = { ...BALANCE_RESULT, withdrawableMargin: 'n/a' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message:
        "ondo field `balance.withdrawableMargin` is not a valid decimal: 'n/a'",
      tool: 'ondo',
    })
  })
})

describe('OndoProvider — getMarginHealth (logged in)', () => {
  it.each([
    ['the venue margin ratio', '0.039'],
    ['the venue value for a margin balance of zero or below', '9999'],
  ])('returns %s', async (_, marginRatio) => {
    balanceResult = { ...BALANCE_RESULT, marginRatio }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getMarginHealth!({ address: ADDRESS })
    ).resolves.toEqual({ ratio: marginRatio, liquidationThreshold: '1' })
  })
})

describe('OndoProvider — getAvailableToTrade (logged in)', () => {
  const read = async () => {
    const { provider } = await loggedInProvider()
    return provider.getAvailableToTrade!({
      address: ADDRESS,
      marketId: 'AAPL-USD.P',
    })
  }

  it('converts the percent100 tier into margin at the market leverage', async () => {
    // buy: 3 × 202.05 ÷ 5; sell: 12.5 × 202.05 ÷ 5.
    await expect(read()).resolves.toEqual({
      providerId: 'ondo',
      marketId: 'AAPL-USD.P',
      asset: {
        providerId: 'ondo',
        id: ONDO_COLLATERAL_ASSET.id,
        displaySymbol: ONDO_COLLATERAL_ASSET.displaySymbol,
        displayName: 'USD Coin from market metadata',
        logoURI: ONDO_COLLATERAL_ASSET.logoURI,
      },
      buy: '121.23',
      sell: '505.125',
    })
  })

  it('sends buffer=1 and the market on the max-order-size read', async () => {
    await read()
    const call = recorded.find((r) =>
      r.url.includes('/v1/perps/max_order_size')
    )
    const url = new URL(call!.url)
    expect(url.searchParams.get('market')).toBe('AAPL-USD.P')
    expect(url.searchParams.get('buffer')).toBe('1')
    expect(authHeaderOf(call!)).toBe(`Bearer ${AUTH_TOKEN.token}`)
  })

  it('reads the leverage for the requested market', async () => {
    await read()
    const call = recorded.find((r) => r.url.includes('/v1/perps/leverage'))
    expect(new URL(call!.url).searchParams.get('market')).toBe('AAPL-USD.P')
    expect(authHeaderOf(call!)).toBe(`Bearer ${AUTH_TOKEN.token}`)
  })

  it('returns zero on both sides on a venue insufficient_margin rejection', async () => {
    maxOrderSizeResponse = {
      body: {
        success: false,
        error: 'insufficient margin',
        error_code: 'insufficient_margin',
      },
      status: 400,
    }
    await expect(read()).resolves.toEqual({
      providerId: 'ondo',
      marketId: 'AAPL-USD.P',
      asset: {
        providerId: 'ondo',
        id: ONDO_COLLATERAL_ASSET.id,
        displaySymbol: ONDO_COLLATERAL_ASSET.displaySymbol,
        displayName: 'USD Coin from market metadata',
        logoURI: ONDO_COLLATERAL_ASSET.logoURI,
      },
      buy: '0',
      sell: '0',
    })
  })

  it('returns zero on insufficient_margin even when the companion reads fail', async () => {
    maxOrderSizeResponse = {
      body: {
        success: false,
        error: 'insufficient margin',
        error_code: 'insufficient_margin',
      },
      status: 400,
    }
    markPricesResponse = {
      body: { success: false, error: 'forbidden', error_code: 'forbidden' },
      status: 403,
    }
    await expect(read()).resolves.toMatchObject({ buy: '0', sell: '0' })
  })

  it('rejects when the mark-price read fails on a non-zero result', async () => {
    markPricesResponse = {
      body: { success: false, error: 'forbidden', error_code: 'forbidden' },
      status: 403,
    }
    const error = await read().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OndoApiError)
    expect(error).toMatchObject({ errorCode: 'forbidden' })
  })

  it('rejects any other venue error as an OndoApiError', async () => {
    maxOrderSizeResponse = {
      body: {
        success: false,
        error: 'unknown market',
        error_code: 'invalid_market',
      },
      status: 400,
    }
    const error = await read().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OndoApiError)
    expect(error).toMatchObject({ errorCode: 'invalid_market' })
  })

  it('rejects when the venue returns no leverage row for the market', async () => {
    leverageResponse = {
      body: envelope([{ market: 'TSLA-USD.P', leverage: '5' }]),
      status: 200,
    }
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: "Ondo returned no leverage for market 'AAPL-USD.P'",
      tool: 'ondo',
    })
  })

  it('rejects when the venue returns no mark price for the market', async () => {
    markPricesResponse = {
      body: envelope({ 'TSLA-USD.P': MARK_PRICES_RESULT['TSLA-USD.P'] }),
      status: 200,
    }
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: "Ondo returned no mark price for market 'AAPL-USD.P'",
      tool: 'ondo',
    })
  })

  it('rejects an unknown market before any venue read', async () => {
    const { provider } = await loggedInProvider()
    await expect(
      provider.getAvailableToTrade!({ address: ADDRESS, marketId: 'NOPE' })
    ).rejects.toBeInstanceOf(PerpsError)
    expect(recorded).toHaveLength(0)
  })

  it('answers PerpsClient.getAvailableToTrade instead of the account fallback', async () => {
    const storage = createMemoryStorage()
    await new OndoTokenStore(storage, API_URL).set(ADDRESS, AUTH_TOKEN)
    const client = new PerpsClient({
      integrator: 'test-app',
      apiKey: 'test-key',
      apiUrl: STUB_CLIENT.config.apiUrl,
      providers: [ondoProvider({ apiUrl: API_URL, storage })],
    })

    const result = await client.getAvailableToTrade({
      provider: 'ondo',
      address: ADDRESS,
      marketId: 'AAPL-USD.P',
    })

    expect(result).toMatchObject({ buy: '121.23', sell: '505.125' })
    expect(result.buy).not.toBe(BALANCE_RESULT.availableMargin)
    expect(recorded.some((r) => r.url.includes('/v1/perps/balance'))).toBe(
      false
    )
  })
})

describe('OndoProvider — getMarketSettings', () => {
  const perpsMarket = { marketId: 'AAPL-USD.P', categoryId: 'ondo' }
  const read = async () => {
    const { provider } = await loggedInProvider()
    return provider.getMarketSettings({ address: ADDRESS, market: perpsMarket })
  }
  const leverageRows = (rows: OndoLeverage[]) => {
    leverageResponse = { body: envelope(rows), status: 200 }
  }

  it('resolves the stored leverage with cross margin', async () => {
    await expect(read()).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '5',
    })
    const call = recorded.find((r) => r.url.includes('/v1/perps/leverage'))
    expect(new URL(call!.url).searchParams.get('market')).toBe('AAPL-USD.P')
    expect(authHeaderOf(call!)).toBe(`Bearer ${AUTH_TOKEN.token}`)
  })

  it('keeps a fractional leverage string exactly', async () => {
    leverageRows([{ market: 'AAPL-USD.P', leverage: '2.50' }])
    await expect(read()).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '2.50',
    })
  })

  it('rejects when the venue read fails', async () => {
    leverageResponse = {
      body: { success: false, error: 'venue exploded' },
      status: 500,
    }
    const error = await read().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OndoApiError)
    expect(error).toBeInstanceOf(PerpsError)
    expect(error).toMatchObject({ code: PerpsErrorCode.ThirdPartyError })
  })

  it('rejects when the venue returns no leverage row for the market', async () => {
    leverageRows([{ market: 'TSLA-USD.P', leverage: '5' }])
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: "Ondo returned no leverage for market 'AAPL-USD.P'",
      tool: 'ondo',
    })
  })

  it('rejects an unparsable leverage string', async () => {
    leverageRows([{ market: 'AAPL-USD.P', leverage: 'n/a' }])
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      tool: 'ondo',
    })
  })

  it('rejects a non-positive leverage', async () => {
    leverageRows([{ market: 'AAPL-USD.P', leverage: '0' }])
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: "Ondo field `leverage` must be positive: '0'",
      tool: 'ondo',
    })
  })

  it('rejects a market outside the perps category without a venue read', async () => {
    const { provider } = await loggedInProvider()
    await expect(
      provider.getMarketSettings({
        address: ADDRESS,
        market: { marketId: 'AAPL', categoryId: 'spot' },
      })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.ValidationError,
      tool: 'ondo',
    })
    expect(recorded).toEqual([])
  })
})

describe('OndoProvider — getAccount (logged in)', () => {
  it.each([
    ['above the wallet balance', '1200', '1000'],
    ['below zero', '-60', '0'],
  ])('bounds a withdrawableMargin %s to the collateral row units', async (_case, withdrawableMargin, transferable) => {
    balanceResult = { ...BALANCE_RESULT, withdrawableMargin }
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances[0]).toMatchObject({
      units: '1000',
      transferable,
    })
  })

  it('rejects a malformed withdrawableMargin with a named error', async () => {
    balanceResult = { ...BALANCE_RESULT, withdrawableMargin: 'n/a' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: expect.stringContaining('balance.withdrawableMargin'),
    })
  })

  it('omits the collateral row when the wallet balance is zero', async () => {
    balanceResult = { ...BALANCE_RESULT, walletBalance: '0' }
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toEqual([])
  })

  it('maps the balance summary and positions, exposing the session expiry in config', async () => {
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.provider).toBe('ondo')
    expect(account.address).toBe(ADDRESS)
    expect(account.balances).toEqual([])
    expect(account.collateralBalances).toEqual([
      {
        categoryId: 'ondo',
        asset: ONDO_COLLATERAL_ASSET,
        units: '1000',
        valueUsd: '1000',
        price: '1',
        transferable: '599',
      },
    ])
    expect(account.marginUsed).toBe('401')
    expect(account.unrealizedPnl).toBe('15.5')
    expect(account.feeTier).toEqual({ maker: '0.0002', taker: '0.0005' })
    expect(account.config).toEqual({
      provider: 'ondo',
      loggedIn: true,
      authTokenExpiry: AUTH_TOKEN_EXPIRY,
      termsAccepted: true,
      apiKeyRegistered: false,
      referralSet: true,
      referralRebateRate: 0.1,
      depositAddress: null,
      pooledCollateral: false,
      balance: {
        walletBalance: '1000',
        unrealizedPnl: '15.5',
        marginBalance: '1015.5',
        usedMargin: '401',
        availableMargin: '614.5',
        withdrawableMargin: '599',
      },
    })
    expect(account.positions).toEqual([
      {
        market: PERPS_MARKET_DISPLAY,
        side: PositionSide.LONG,
        size: '10',
        entryPrice: '200.5',
        markPrice: '202.05',
        liquidationPrice: '182.3',
        unrealizedPnl: '15.5',
        accruedFunding: '-0.12',
        leverage: '5',
        marginUsed: '401',
        initialMarginRequirement: '401',
        positionValue: '2020.5',
        returnOnEquity: '3.8',
        effectiveLeverage: '5.04',
        liquidationDistance: '9.77',
        marginMode: MarginMode.CROSS,
      },
    ])

    const venueCalls = recorded.filter((r) => r.url.startsWith(API_URL))
    expect(venueCalls.length).toBeGreaterThanOrEqual(3)
    for (const call of venueCalls) {
      expect(authHeaderOf(call)).toBe('Bearer ondo-jwt-token')
    }
    expect(
      venueCalls.some((r) => r.url === `${API_URL}/v1/account/referral`)
    ).toBe(true)
    expect(venueCalls.some((r) => r.url === `${API_URL}/v1/account`)).toBe(true)
  })

  it.each([
    {
      case: 'the provider is absent',
      providers: [] as Provider[],
    },
    {
      case: 'the category is absent',
      providers: [{ ...ACCOUNT_PROVIDER_METADATA, categories: [] }],
    },
    {
      case: 'the category quote asset is null',
      providers: [
        {
          ...ACCOUNT_PROVIDER_METADATA,
          categories: [{ id: 'ondo', quoteAsset: null }],
        },
      ],
    },
  ])('rejects account metadata when $case', async ({
    providers: incompleteProviders,
  }) => {
    providersResult = incompleteProviders
    const { provider } = await loggedInProvider()

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: 'Ondo provider metadata is missing its collateral asset',
      tool: 'ondo',
    })
  })

  it('exposes the canonical Ethereum USDC deposit address and leaves it absent when none exists', async () => {
    depositAddressResult = [
      { address: DEPOSIT_ADDRESS, coin: 'USDC', network: 'ethereum' },
    ]
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({ depositAddress: DEPOSIT_ADDRESS })

    depositAddressResult = []
    const empty = await provider.getAccount({ address: ADDRESS })
    expect(empty.config).toMatchObject({ depositAddress: null })
  })

  it('does not turn a malformed deposit-address result into an unsatisfied setup state', async () => {
    depositAddressResult = {
      addresses: [{ coin: 'USDC', network: 'ethereum' }],
    }
    const { provider } = await loggedInProvider()
    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /deposit-address response is malformed/
    )
  })

  it('reads a null deposit-address result as an empty list', async () => {
    depositAddressResult = null
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({ depositAddress: null })
  })

  it('rejects a deposit-address envelope that omits the result', async () => {
    // `JSON.stringify` drops undefined values, so the wire body arrives as
    // `{ "success": true }` with no `result` key at all.
    depositAddressResult = undefined
    const { provider } = await loggedInProvider()
    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /deposit-address response is malformed/
    )
  })

  it('evicts the session when the deposit-address query is unauthorized', async () => {
    const { provider, store } = await loggedInProvider()
    depositAddressResult = undefined
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: providersResult })
      }
      if (u.includes('/v1/wallet/deposit_address/list')) {
        return respond({ success: false, error: 'token expired' }, 401)
      }
      return respond(envelope([]))
    })
    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toMatchObject({
      config: { loggedIn: false, depositAddress: null },
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })

  it('reports referralSet: false when no referral is applied to the account', async () => {
    referralResult = null
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toEqual({
      provider: 'ondo',
      loggedIn: true,
      authTokenExpiry: AUTH_TOKEN_EXPIRY,
      termsAccepted: true,
      apiKeyRegistered: false,
      referralSet: false,
      depositAddress: null,
      pooledCollateral: false,
      balance: {
        walletBalance: '1000',
        unrealizedPnl: '15.5',
        marginBalance: '1015.5',
        usedMargin: '401',
        availableMargin: '614.5',
        withdrawableMargin: '599',
      },
    })
  })

  it('exposes the decimal-text rebate of the observed referral response', async () => {
    referralResult = { code: 'd4yzz3', commission: '0.1', rebate: '0.05' }
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      referralSet: true,
      referralRebateRate: 0.05,
    })
  })

  it.each([
    ['a positive rate', { code: 'K04HBJ', rebate: 0.25 }, 0.25],
    ['an explicit zero rate', { code: 'K04HBJ', rebate: 0 }, 0],
    ['a decimal-text rate', { code: 'K04HBJ', rebate: '0.25' }, 0.25],
    ['an explicit zero decimal-text rate', { code: 'K04HBJ', rebate: '0' }, 0],
  ])('exposes %s as referralRebateRate', async (_case, referral, rate) => {
    referralResult = referral
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      referralSet: true,
      referralRebateRate: rate,
    })
  })

  it.each([
    ['a referral without a rate', { code: 'K04HBJ' }, true],
    ['a null rate', { code: 'K04HBJ', rebate: null }, true],
    ['an empty text rate', { code: 'K04HBJ', rebate: '' }, true],
    ['a percent text rate', { code: 'K04HBJ', rebate: '5%' }, true],
    ['a non-decimal text rate', { code: 'K04HBJ', rebate: 'abc' }, true],
    ['a non-finite rate', { code: 'K04HBJ', rebate: Number.NaN }, true],
    ['no referral', null, false],
  ])('omits referralRebateRate for %s', async (_case, referral, referralSet) => {
    referralResult = referral
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({ referralSet })
    expect(account.config).not.toHaveProperty('referralRebateRate')
  })

  it('reports apiKeyRegistered from local key presence, logged in or out', async () => {
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, API_KEY)

    const loggedIn = await provider.getAccount({ address: ADDRESS })
    expect(loggedIn.config).toMatchObject({ apiKeyRegistered: true })

    const keyOnlyStorage = createMemoryStorage()
    await new OndoApiKeyStore(keyOnlyStorage, API_URL).set(ADDRESS, API_KEY)
    const loggedOut = ondoProvider({ apiUrl: API_URL, storage: keyOnlyStorage })
    loggedOut.bind(STUB_CLIENT)
    const account = await loggedOut.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      loggedIn: false,
      apiKeyRegistered: true,
    })
  })

  it('reports apiKeyRegistered: false for a stored key without the transfer scope', async () => {
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, {
      ...API_KEY,
      scopes: ['trade'],
    })

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ apiKeyRegistered: false })
  })

  it('reports termsAccepted: false when the account terms version is stale', async () => {
    accountInfoResult = { ...ACCOUNT_INFO_RESULT, termsVersion: 2 }
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      loggedIn: true,
      termsAccepted: false,
    })
  })

  it('reports termsAccepted: false when the account privacy version is stale', async () => {
    accountInfoResult = { ...ACCOUNT_INFO_RESULT, privacyVersion: 2 }
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      loggedIn: true,
      termsAccepted: false,
    })
  })

  it('reflects acceptance after the agreement POST, without re-login', async () => {
    accountInfoResult = {
      ...ACCOUNT_INFO_RESULT,
      termsVersion: 2,
      privacyVersion: 2,
    }
    const { provider } = await loggedInProvider()

    const before = await provider.getAccount({ address: ADDRESS })
    expect(before.config).toMatchObject({ termsAccepted: false })

    await provider.signActions?.(
      SigningMethod.SESSION,
      [{ action: ActionType.ACCEPT_PROVIDER_TERMS, session: {} }],
      ADDRESS
    )

    const after = await provider.getAccount({ address: ADDRESS })
    expect(after.config).toMatchObject({ termsAccepted: true })
  })

  it('evicts the stored token and returns the logged-out snapshot when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: providersResult })
      }
      return respond({ success: false, error: 'token expired' }, 401)
    })

    const account = await provider.getAccount({ address: ADDRESS })
    expect(account).toEqual({
      provider: 'ondo',
      address: ADDRESS,
      balances: [],
      collateralBalances: [],
      positions: [],
      marginUsed: '0',
      unrealizedPnl: '0',
      feeTier: { maker: '0.0002', taker: '0.0005' },
      config: {
        provider: 'ondo',
        loggedIn: false,
        termsAccepted: false,
        apiKeyRegistered: false,
        referralSet: false,
        depositAddress: null,
        pooledCollateral: false,
      },
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })

  it('propagates non-session venue errors and keeps the stored token', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: providersResult })
      }
      return respond({ success: false, error: 'venue exploded' }, 500)
    })

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toThrowError(/Ondo API request failed/)
    await expect(store.get(ADDRESS)).resolves.toEqual(AUTH_TOKEN)
  })
})

describe('OndoProvider — null list results', () => {
  it('reads a null positions result as no positions in getAccount', async () => {
    positionsResult = null
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toEqual([])
  })

  it('reads a null positions result as no positions in getPositions', async () => {
    positionsResult = null
    const { provider } = await loggedInProvider()

    await expect(provider.getPositions({ address: ADDRESS })).resolves.toEqual({
      provider: 'ondo',
      positions: [],
      pagination: { limit: 0, hasMore: false },
    })
  })
})

describe('OndoProvider — getPositions skips a bad row', () => {
  it('drops only the row with an invalid netQuantity and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    positionsResult = [
      POSITION_RESULT,
      { ...POSITION_RESULT, netQuantity: 'rest-bad-quantity' },
    ]
    const { provider } = await loggedInProvider()

    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(positions).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        "[ondo] skipping position row on market 'AAPL-USD.P': `netQuantity` is not a valid decimal: 'rest-bad-quantity'"
      )
    )
    warn.mockRestore()
  })
})

describe('OndoProvider — getPositions calculated fields', () => {
  it('returns the venue positionValue and returnOnEquity with the calculated fields', async () => {
    const { provider } = await loggedInProvider()

    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(positions[0]).toMatchObject({
      markPrice: '202.05',
      unrealizedPnl: '15.5',
      marginUsed: '401',
      leverage: '5',
      positionValue: '2020.5',
      returnOnEquity: '3.8',
      effectiveLeverage: '5.04',
      liquidationDistance: '9.77',
    })
  })
})

describe('OndoProvider — accountExists (logged in)', () => {
  it('returns true when /v1/account resolves', async () => {
    const { provider } = await loggedInProvider()
    await expect(provider.accountExists({ address: ADDRESS })).resolves.toBe(
      true
    )
    const call = recorded.find((r) => r.url.includes('/v1/account'))
    expect(call).toBeDefined()
    expect(authHeaderOf(call as Recorded)).toBe('Bearer ondo-jwt-token')
  })

  it('evicts the stored token and returns false when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      return respond({ success: false, error: 'token expired' }, 401)
    })

    await expect(provider.accountExists({ address: ADDRESS })).resolves.toBe(
      false
    )
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

describe('OndoProvider — getDepositFlow', () => {
  it('swaps into Ethereum USDC addressed to the provisioned deposit address', async () => {
    depositAddressResult = [
      { address: DEPOSIT_ADDRESS, coin: 'USDC', network: 'ethereum' },
    ]
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'lifiSwap',
      destination: ETHEREUM_USDC,
      toAddress: DEPOSIT_ADDRESS,
    })
  })

  it('reports the deposit-address setup gate when the venue has provisioned none', async () => {
    depositAddressResult = []
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.CREATE_DEPOSIT_ADDRESS],
    })
  })

  it('reports the deposit-address setup gate on a null deposit-address result', async () => {
    depositAddressResult = null
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.CREATE_DEPOSIT_ADDRESS],
    })
  })

  it('reports the login gate without a session', async () => {
    await expect(
      loggedOutProvider().getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.SIWE_LOGIN, ActionType.CREATE_DEPOSIT_ADDRESS],
    })
  })

  it('reports the login gate and evicts the token when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      return respond({ success: false, error: 'token expired' }, 401)
    })

    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.SIWE_LOGIN, ActionType.CREATE_DEPOSIT_ADDRESS],
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

describe('OndoProvider — getDepositStatus', () => {
  const PENDING_DEPOSIT: OndoWalletDeposit = {
    ...DEPOSIT_RESULT,
    status: 'pending',
    txid: '0xdef789',
    currentConfirmations: 3,
    requiredConfirmations: 64,
  }

  it('reports a pending deposit as PENDING', async () => {
    depositsResult = [DEPOSIT_RESULT, PENDING_DEPOSIT]
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xDEF789',
      })
    ).resolves.toBe(DepositStatus.PENDING)
    expect(recorded.map((r) => r.url)).toEqual([
      `${API_URL}/v1/wallet/deposits`,
    ])
    expect(authHeaderOf(recorded[0]!)).toBe(`Bearer ${AUTH_TOKEN.token}`)
  })

  it('reports a confirmed deposit as CREDITED', async () => {
    depositsResult = [DEPOSIT_RESULT, PENDING_DEPOSIT]
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xabc123',
      })
    ).resolves.toBe(DepositStatus.CREDITED)
  })

  it('resolves undefined when no deposit matches the transaction', async () => {
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0x999',
      })
    ).resolves.toBeUndefined()
  })

  it('resolves undefined on a null deposit list', async () => {
    depositsResult = null
    const { provider } = await loggedInProvider()

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xabc123',
      })
    ).resolves.toBeUndefined()
  })

  it('resolves undefined without a session and calls no venue endpoint', async () => {
    await expect(
      loggedOutProvider().getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xabc123',
      })
    ).resolves.toBeUndefined()
    expect(recorded).toHaveLength(0)
  })

  it('resolves undefined and evicts the token when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async () =>
      respond({ success: false, error: 'token expired' }, 401)
    )

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: '0xabc123',
      })
    ).resolves.toBeUndefined()
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

describe('OndoProvider — getWithdrawFlow', () => {
  const MIXED_CASE_ADDRESS = '0x70997970C51812dc3A010C7d01b50e0d17dc79C8'

  const addressBookEntry = (withdrawalAddress: string) => ({
    withdrawalAddress,
    label: 'LI.FI',
    lastUpdated: '2026-09-20T10:00:00Z',
  })

  it('is ready to the login address when the address book lists it', async () => {
    addressBookResult = {
      addressBook: [
        addressBookEntry('0x2222222222222222222222222222222222222222'),
        addressBookEntry(ADDRESS),
      ],
    }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({ kind: 'ready', destination: ADDRESS })
    const addressBookCall = recorded.find((r) =>
      r.url.includes('/v1/wallet/address_book')
    )
    expect(addressBookCall?.url).toBe(`${API_URL}/v1/wallet/address_book`)
    expect(authHeaderOf(addressBookCall!)).toBe('Bearer ondo-jwt-token')
  })

  it('matches the address book entry to the login address without regard to case', async () => {
    const storage = createMemoryStorage()
    await new OndoTokenStore(storage, API_URL).set(MIXED_CASE_ADDRESS, {
      ...AUTH_TOKEN,
      identifier: MIXED_CASE_ADDRESS.toLowerCase(),
    })
    const provider = ondoProvider({ apiUrl: API_URL, storage })
    provider.bind(STUB_CLIENT)
    addressBookResult = {
      addressBook: [addressBookEntry(MIXED_CASE_ADDRESS)],
    }

    await expect(
      provider.getWithdrawFlow!({
        address: `0x${MIXED_CASE_ADDRESS.slice(2).toLowerCase()}`,
      })
    ).resolves.toEqual({ kind: 'ready', destination: MIXED_CASE_ADDRESS })
  })

  it('reports the withdrawal-address setup gate when the address book lists only other addresses', async () => {
    addressBookResult = {
      addressBook: [
        addressBookEntry('0x2222222222222222222222222222222222222222'),
      ],
    }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.ADD_WITHDRAWAL_ADDRESS],
    })
  })

  it.each([
    ['an empty', { addressBook: [] }],
    ['a null', { addressBook: null }],
  ])('reports the withdrawal-address setup gate on %s address book', async (_label, result) => {
    addressBookResult = result
    const { provider } = await loggedInProvider()

    await expect(
      provider.getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.ADD_WITHDRAWAL_ADDRESS],
    })
  })

  it('reports the login gate without a session', async () => {
    await expect(
      loggedOutProvider().getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.SIWE_LOGIN, ActionType.ADD_WITHDRAWAL_ADDRESS],
    })
  })

  it('reports the login gate and evicts the token when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      return respond({ success: false, error: 'token expired' }, 401)
    })

    await expect(
      provider.getWithdrawFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'setupRequired',
      setup: [ActionType.SIWE_LOGIN, ActionType.ADD_WITHDRAWAL_ADDRESS],
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

describe('OndoProvider — resolveActionRequest', () => {
  it('contributes the stored session accountId to a withdrawal', async () => {
    const { provider } = await loggedInProvider()

    await expect(
      provider.resolveActionRequest!(
        ActionType.WITHDRAWAL,
        ADDRESS,
        PerpsSigner.USER
      )
    ).resolves.toEqual({ params: { accountId: 'acct-1' } })
  })

  it('throws SetupRequired without a venue call for a withdrawal without a session', async () => {
    await expect(
      loggedOutProvider().resolveActionRequest!(
        ActionType.WITHDRAWAL,
        ADDRESS,
        PerpsSigner.USER
      )
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SetupRequired,
      message: `No valid Ondo session token stored for ${ADDRESS}. Run the SIWE login first.`,
      tool: ONDO_PROVIDER_KEY,
    })
    expect(recorded).toHaveLength(0)
  })

  it.each([
    ActionType.PLACE_ORDER,
    ActionType.SIWE_LOGIN,
    ActionType.ADD_WITHDRAWAL_ADDRESS,
  ])('contributes nothing to %s', async (action) => {
    const { provider } = await loggedInProvider()

    await expect(
      provider.resolveActionRequest!(action, ADDRESS, PerpsSigner.USER)
    ).resolves.toEqual({})
    await expect(
      loggedOutProvider().resolveActionRequest!(
        action,
        ADDRESS,
        PerpsSigner.USER
      )
    ).resolves.toEqual({})
  })

  it('contributes no IMF to the leverage params of UPDATE_LEVERAGE', async () => {
    const { provider } = await loggedInProvider()

    await expect(
      provider.resolveActionRequest!(
        ActionType.UPDATE_LEVERAGE,
        ADDRESS,
        PerpsSigner.USER,
        { market: { marketId: 'BTC', categoryId: 'ondo' }, leverage: 15 }
      )
    ).resolves.toEqual({})
  })

  describe('through PerpsClient', () => {
    const BACKEND_URL = 'https://backend.test/v1/perps'
    const withdrawal = {
      destination: ADDRESS,
      amount: '25',
    }

    const withdrawalClient = async () => {
      const storage = createMemoryStorage()
      await new OndoTokenStore(storage, API_URL).set(ADDRESS, AUTH_TOKEN)
      const createActionBodies: unknown[] = []
      vi.stubGlobal(
        'fetch',
        vi.fn(async (url: string | URL, init?: RequestInit) => {
          const u = String(url)
          if (u === `${BACKEND_URL}/providers`) {
            return respond({
              providers: [
                {
                  ...ACCOUNT_PROVIDER_METADATA,
                  actions: [
                    {
                      type: ActionType.WITHDRAWAL,
                      signer: PerpsSigner.SDK,
                      signingMethod: SigningMethod.HMAC,
                      relay: ActionRelay.API,
                      params: [],
                    },
                  ],
                },
              ],
            })
          }
          if (u === `${BACKEND_URL}/createAction`) {
            createActionBodies.push(JSON.parse(String(init?.body)))
            return respond({ actions: [] })
          }
          return fetchMock(u, init)
        })
      )
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        apiUrl: BACKEND_URL,
        providers: [ondoProvider({ apiUrl: API_URL, storage })],
      })
      return { client, createActionBodies }
    }

    it('execute merges the accountId into the createAction params', async () => {
      const { client, createActionBodies } = await withdrawalClient()

      await client.execute({
        provider: 'ondo',
        address: ADDRESS,
        action: ActionType.WITHDRAWAL,
        params: withdrawal,
      })

      expect(createActionBodies).toEqual([
        expect.objectContaining({
          action: ActionType.WITHDRAWAL,
          params: { ...withdrawal, accountId: 'acct-1' },
        }),
      ])
    })

    it('buildAction merges the accountId into the createAction params', async () => {
      const { client, createActionBodies } = await withdrawalClient()

      await client.buildAction(ActionType.WITHDRAWAL, {
        provider: 'ondo',
        address: ADDRESS,
        params: withdrawal,
      })

      expect(createActionBodies).toEqual([
        expect.objectContaining({
          action: ActionType.WITHDRAWAL,
          params: { ...withdrawal, accountId: 'acct-1' },
        }),
      ])
    })
  })
})

describe('OndoProvider — getOrders', () => {
  it('maps active orders into the union and preserves the endpoint cursor', async () => {
    const { provider } = await loggedInProvider()
    const orders = await provider.getOrders({
      address: ADDRESS,
      marketId: 'AAPL-USD.P',
      limit: 10,
      cursor: JSON.stringify({ active: { cursor: 'orders-cur-1', offset: 0 } }),
    })

    expect(orders.provider).toBe('ondo')
    expect(orders.orders).toEqual([
      expect.objectContaining({
        orderId: 'ord-1',
        type: OrderType.LIMIT,
        status: OrderStatus.PARTIALLY_FILLED,
        originalSize: '10',
        remainingSize: '6',
        filledSize: '4',
      }),
      expect.objectContaining({
        orderId: 'ord-2',
        type: OrderType.STOP_MARKET,
        status: OrderStatus.OPEN,
        triggerPrice: '190',
        triggerCondition: TriggerCondition.BELOW,
      }),
    ])
    expect(orders.pagination).toEqual({
      limit: 10,
      hasMore: true,
      cursor: JSON.stringify({ active: { offset: 0, cursor: 'orders-cur-2' } }),
    })

    const call = recorded.find((r) => r.url.includes('/v1/perps/orders'))
    expect(call?.url).toContain('market=AAPL-USD.P')
    expect(call?.url).toContain('limit=10')
    expect(call?.url).toContain('cursor=orders-cur-1')
    expect(authHeaderOf(call as Recorded)).toBe('Bearer ondo-jwt-token')
  })
})

describe('OndoProvider — getOrder', () => {
  it('fetches the order by id and maps the full Order detail', async () => {
    const { provider } = await loggedInProvider()
    const order = await provider.getOrder({ address: ADDRESS, id: 'ord-1' })

    expect(order).toEqual({
      orderId: 'ord-1',
      market: MARKET_DISPLAY,
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: '200',
      originalSize: '10',
      remainingSize: '6',
      filledSize: '4',
      timeInForce: 'GTC',
      reduceOnly: false,
      status: OrderStatus.PARTIALLY_FILLED,
      averagePrice: '200.5',
      createdAt: '2026-07-01T12:00:00.000Z',
      updatedAt: '2026-07-01T12:00:00.000Z',
    })

    const call = recorded.find((r) => r.url.includes('/v1/perps/orders/ord-1'))
    expect(call).toBeDefined()
  })

  it('keeps a venue row with an invalid price as the raw venue string', async () => {
    orderDetailResult = { ...ORDER_OPEN, price: 'bad' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getOrder({ address: ADDRESS, id: 'ord-1' })
    ).resolves.toMatchObject({ orderId: 'ord-1', price: 'bad' })
  })

  it('rejects with OrderNotFound when the venue row size is invalid', async () => {
    orderDetailResult = { ...ORDER_OPEN, size: 'bad' }
    const { provider } = await loggedInProvider()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(
      provider.getOrder({ address: ADDRESS, id: 'ord-1' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
    warn.mockRestore()
  })
})

describe('OndoProvider — getFills', () => {
  it('maps venue fills, netting the fee rebate, and pages on nextCursor', async () => {
    const { provider } = await loggedInProvider()
    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toEqual([
      {
        id: 'fill-1',
        orderId: 'ord-1',
        market: MARKET_DISPLAY,
        side: OrderSide.BUY,
        size: '4',
        price: '200.5',
        liquidity: LiquidityRole.TAKER,
        fee: { amount: '0.3', rebate: '0.1', asset: 'USDC' },
        realizedPnl: undefined,
        classification: FillClassification.OPENED_LONG,
        createdAt: '2026-07-01T12:01:00.000Z',
      },
    ])
    expect(fills.pagination).toEqual({
      limit: 20,
      hasMore: true,
      cursor: 'fills-cur-2',
    })
    expect(recorded.some((r) => r.url.includes('/v1/perps/leverage'))).toBe(
      false
    )
  })

  const CLOSE_LONG_FILL: OndoFill = {
    ...FILL_RESULT,
    side: 'sell',
    price: '205',
    direction: 'closeLong',
    pnl: '20',
  }

  it('gives a closing fill the ROE at the current leverage of its market', async () => {
    fillsResult = [CLOSE_LONG_FILL, FILL_RESULT]
    const { provider } = await loggedInProvider()
    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items[0]).toMatchObject({
      closedSize: '4',
      entryPrice: '200',
      returnOnEquity: '12.5',
    })
    expect(fills.items[0]).not.toHaveProperty('leverage')
    expect(fills.items[1]).not.toHaveProperty('returnOnEquity')
    const leverageReads = recorded.filter((r) =>
      r.url.includes('/v1/perps/leverage')
    )
    expect(leverageReads).toHaveLength(1)
    expect(leverageReads[0].url).not.toContain('market=')
  })

  it('keeps a closing fill without ROE when the leverage read fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    fillsResult = [CLOSE_LONG_FILL]
    leverageResponse = {
      body: { success: false, error: 'bad request', error_code: 'unknown' },
      status: 400,
    }
    const { provider } = await loggedInProvider()
    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items[0]).toMatchObject({ closedSize: '4', entryPrice: '200' })
    expect(fills.items[0]).not.toHaveProperty('returnOnEquity')
    warn.mockRestore()
  })

  it('ends the fills pages when Ondo sends an empty nextCursor', async () => {
    fillsNextCursor = ''
    const { provider } = await loggedInProvider()
    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toHaveLength(1)
    expect(fills.pagination).toEqual({ limit: 20, hasMore: false })
  })
})

describe('OndoProvider — getPortfolioHistory', () => {
  const EXPECTED_POINTS = [
    {
      timestamp: Date.parse('2025-03-04T00:00:00Z'),
      accountValue: '4800.00',
      pnl: '0',
      netTransfers: '0',
    },
    {
      timestamp: Date.parse('2025-03-05T00:00:00Z'),
      accountValue: '4950.00',
      pnl: '52',
      netTransfers: '0',
    },
  ]

  it.each<[PortfolioHistoryRange, string | undefined]>([
    ['24h', undefined],
    ['7d', '15000.00'],
    ['30d', '85000.00'],
    ['all', '250000.00'],
  ])('reads the %s graph and summary inside the session and maps the window volume', async (range, volume) => {
    const { provider } = await loggedInProvider()
    const history = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range,
    })

    expect(history).toEqual({
      range,
      points: EXPECTED_POINTS,
      volume,
      totalPnl: '52',
    })

    const graphCall = recorded.find((r) =>
      r.url.includes('/v1/portfolio/summary/graph')
    ) as Recorded
    const summaryCall = recorded.find(
      (r) =>
        r.url.includes('/v1/portfolio/summary') && !r.url.includes('/graph')
    ) as Recorded
    expect(new URL(graphCall.url).searchParams.get('range')).toBe(range)
    expect(authHeaderOf(graphCall)).toBe('Bearer ondo-jwt-token')
    expect(authHeaderOf(summaryCall)).toBe('Bearer ondo-jwt-token')
  })

  describe('with bounds', () => {
    const graphPoint = (
      time: string,
      marginBalance: string,
      totalPnL: string,
      allTimeDeposits: string
    ): OndoPortfolioGraphPoint => ({
      ...PORTFOLIO_GRAPH_RESULT[0],
      time,
      marginBalance,
      totalPnL,
      allTimeDeposits,
    })
    /** Each preset starts at its own first day; the venue has no point before 03-03. */
    const GRAPH_BY_RANGE: Record<
      string,
      OndoPortfolioGraphPoint[] | undefined
    > = {
      '24h': [
        graphPoint('2025-03-05T00:00:00Z', '4950.00', '52.00', '5000.00'),
      ],
      '7d': [
        graphPoint('2025-03-03T00:00:00Z', '4700.00', '0.00', '4900.00'),
        graphPoint('2025-03-04T00:00:00Z', '4800.00', '100.00', '5000.00'),
        graphPoint('2025-03-05T00:00:00Z', '4950.00', '250.00', '5000.00'),
        graphPoint('2025-03-06T00:00:00Z', '4990.00', '290.00', '5000.00'),
      ],
    }
    const START = Date.parse('2025-03-04T12:00:00Z')
    const END = Date.parse('2025-03-05T12:00:00Z')
    const graphRanges = () =>
      recorded
        .filter((r) => r.url.includes('/v1/portfolio/summary/graph'))
        .map((r) => new URL(r.url).searchParams.get('range'))

    /** Answer each graph preset from `GRAPH_BY_RANGE`, unless `override` answers it. */
    const installGraphFetch = (
      override: (range: string) => Response | undefined = () => undefined
    ) =>
      fetchMock.mockImplementation(async (url: string | URL, init) => {
        const u = String(url)
        recorded.push({ url: u, init })
        if (u.includes('/v1/portfolio/summary/graph')) {
          const range = new URL(u).searchParams.get('range') ?? ''
          return (
            override(range) ?? respond(envelope(GRAPH_BY_RANGE[range] ?? null))
          )
        }
        if (u.includes('/v1/portfolio/summary')) {
          return respond(envelope(PORTFOLIO_SUMMARY_RESULT))
        }
        return respond(envelope([]))
      })

    beforeEach(() => {
      installGraphFetch()
    })

    it('reads one graph when the native preset holds the opening point, and drops points after the end', async () => {
      const { provider } = await loggedInProvider()
      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '7d',
        bounds: { start: START, end: END },
      })

      expect(history).toEqual({
        range: '7d',
        opening: {
          timestamp: Date.parse('2025-03-04T00:00:00Z'),
          accountValue: '4800.00',
          pnl: '0',
          netTransfers: '0',
        },
        points: [
          {
            timestamp: Date.parse('2025-03-05T00:00:00Z'),
            accountValue: '4950.00',
            pnl: '150',
            netTransfers: '0',
          },
        ],
        volume: '15000.00',
        totalPnl: '150',
      })
      expect(graphRanges()).toEqual(['7d'])
    })

    it('reads the next wider preset when the native preset starts after the bounds start', async () => {
      const { provider } = await loggedInProvider()
      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '24h',
        bounds: { start: START, end: END },
      })

      expect(history).toEqual({
        range: '24h',
        opening: {
          timestamp: Date.parse('2025-03-04T00:00:00Z'),
          accountValue: '4800.00',
          pnl: '0',
          netTransfers: '0',
        },
        points: [
          {
            timestamp: Date.parse('2025-03-05T00:00:00Z'),
            accountValue: '4950.00',
            pnl: '150',
            netTransfers: '0',
          },
        ],
        volume: undefined,
        totalPnl: '150',
      })
      expect(graphRanges()).toEqual(['24h', '7d'])
    })

    it('returns the native points without an opening when no preset reaches the bounds start', async () => {
      const { provider } = await loggedInProvider()
      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '24h',
        bounds: {
          start: Date.parse('2025-03-01T00:00:00Z'),
          end: Date.parse('2025-03-05T12:00:00Z'),
        },
      })

      expect(history).toEqual({
        range: '24h',
        points: [
          {
            timestamp: Date.parse('2025-03-05T00:00:00Z'),
            accountValue: '4950.00',
            pnl: '0',
            netTransfers: '0',
          },
        ],
        volume: undefined,
        totalPnl: '0',
      })
      expect(history.opening).toBeUndefined()
      expect(graphRanges()).toEqual(['24h', '7d', '30d', 'all'])
    })

    it('skips a wider graph read that fails, warns, and keeps the next wider preset', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      installGraphFetch((range) => {
        if (range === '7d') {
          return respond({ success: false, error: 'graph unavailable' }, 500)
        }
        return range === '30d'
          ? respond(envelope(GRAPH_BY_RANGE['7d']))
          : undefined
      })
      const { provider } = await loggedInProvider()

      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '24h',
        bounds: { start: START, end: END },
      })

      expect(history.opening).toEqual({
        timestamp: Date.parse('2025-03-04T00:00:00Z'),
        accountValue: '4800.00',
        pnl: '0',
        netTransfers: '0',
      })
      expect(history.points.map((p) => p.pnl)).toEqual(['150'])
      expect(graphRanges()).toEqual(['24h', '7d', '30d'])
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "[ondo] portfolio graph '7d' read failed, so it gives no opening sample"
        )
      )
      warn.mockRestore()
    })

    it('evicts the token and throws Unauthorized when the venue rejects the session on a wider graph read', async () => {
      installGraphFetch((range) =>
        range === '7d'
          ? respond({ success: false, error: 'token expired' }, 401)
          : undefined
      )
      const { provider, store } = await loggedInProvider()

      await expect(
        provider.getPortfolioHistory!({
          address: ADDRESS,
          range: '24h',
          bounds: { start: START, end: END },
        })
      ).rejects.toMatchObject(sessionRejectedError('portfolio history read'))
      await expect(store.get(ADDRESS)).resolves.toBeNull()
    })

    it('rejects with the abort reason when the caller aborts during a wider graph read', async () => {
      const controller = new AbortController()
      const reason = new Error('stopped')
      installGraphFetch((range) => {
        if (range === '7d') {
          controller.abort(reason)
          throw reason
        }
        return undefined
      })
      const { provider } = await loggedInProvider()

      await expect(
        provider.getPortfolioHistory!(
          {
            address: ADDRESS,
            range: '24h',
            bounds: { start: START, end: END },
          },
          { signal: controller.signal }
        )
      ).rejects.toBe(reason)
      expect(graphRanges()).toEqual(['24h', '7d'])
    })
  })
})

describe('OndoProvider — getActivity', () => {
  it('merges every movement history newest-first', async () => {
    const { provider } = await loggedInProvider()
    const activity = await provider.getActivity({ address: ADDRESS })

    expect(activity.items.map((i) => i.type)).toEqual([
      ActivityType.WITHDRAWAL,
      ActivityType.LIQUIDATION,
      ActivityType.FUNDING,
      ActivityType.DEPOSIT,
    ])
    expect(activity.items[0]).toMatchObject({
      id: 'w_1',
      asset: ONDO_COLLATERAL_ASSET,
      amount: '500.00',
    })
    expect(activity.items[1]).toMatchObject({
      id: 'liq-1',
      liquidatedNotionalPosition: '1820',
      liquidatedPositions: [{ market: MARKET_DISPLAY, size: '10' }],
    })
    expect(activity.items[2]).toMatchObject({
      id: 'funding:AAPL-USD.P:2026-07-01T12:00:00.000Z',
      amount: '-0.12',
      fundingRate: '0.0001',
    })
    expect(activity.items[3]).toMatchObject({
      id: 'deposit:0xabc123',
      asset: ONDO_COLLATERAL_ASSET,
      amount: '1000.00',
    })
    expect(activity.pagination.hasMore).toBe(false)
  })

  it.each([
    ActivityType.DEPOSIT,
    ActivityType.WITHDRAWAL,
  ])('rejects a legacy %s overflow row instead of returning its display string', async (type) => {
    const { provider } = await loggedInProvider()
    const cursor = Buffer.from(
      JSON.stringify({
        overflow: [
          {
            id: 'legacy',
            provider: 'ondo',
            timestamp: '2026-01-01T00:00:00Z',
            type,
            asset: 'USDC',
            amount: '1',
          },
        ],
      })
    ).toString('base64url')
    await expect(
      provider.getActivity({ address: ADDRESS, cursor, type: [type] })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('emits a base64url cursor carrying the overflow when limit < merged count', async () => {
    const { provider } = await loggedInProvider()
    const first = await provider.getActivity({ address: ADDRESS, limit: 1 })

    expect(first.items).toHaveLength(1)
    expect(first.items[0]?.type).toBe(ActivityType.WITHDRAWAL)
    expect(first.pagination.hasMore).toBe(true)
    expect(first.pagination.cursor).toBeTypeOf('string')

    const second = await provider.getActivity({
      address: ADDRESS,
      limit: 1,
      cursor: first.pagination.cursor,
    })
    expect(second.items[0]?.type).toBe(ActivityType.LIQUIDATION)
  })

  it('filters to the requested activity types', async () => {
    const { provider } = await loggedInProvider()
    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING],
    })
    expect(activity.items).toHaveLength(1)
    expect(activity.items[0]?.type).toBe(ActivityType.FUNDING)
  })
})

describe('OndoProvider — getActivity surface coverage', () => {
  /** Records the backend reference-data routes the default mock hides. */
  const recordAll = (
    fundings: unknown[],
    liquidations: unknown[],
    deposits: unknown = [],
    withdrawals: unknown = []
  ): string[] => {
    const urls: string[] = []
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      urls.push(u)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond({ assets: [ONDO_COLLATERAL_ASSET] })
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: providersResult })
      }
      if (u.includes('/v1/perps/funding_fees')) {
        return respond({ success: true, result: fundings })
      }
      if (u.includes('/v1/perps/liquidation_history')) {
        return respond({ success: true, result: liquidations })
      }
      if (u.includes('/v1/wallet/deposits')) {
        return respond({ success: true, result: deposits })
      }
      if (u.includes('/v1/wallet/withdrawals')) {
        return respond({ success: true, result: withdrawals })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })
    return urls
  }

  it('maps deposits and withdrawals without pulling the market list', async () => {
    const { provider } = await loggedInProvider()
    const urls = recordAll(
      [FUNDING_RESULT],
      [LIQUIDATION_RESULT],
      [DEPOSIT_RESULT],
      [WITHDRAWAL_RESULT]
    )

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(activity.items).toEqual([
      {
        id: 'w_1',
        provider: 'ondo',
        timestamp: '2026-07-02T15:45:00.000Z',
        type: ActivityType.WITHDRAWAL,
        asset: ONDO_COLLATERAL_ASSET,
        amount: '500.00',
        fee: { amount: '1.50', asset: 'USD' },
        explorerLink: 'https://etherscan.io/tx/0xdef456',
      },
      {
        id: 'deposit:0xabc123',
        provider: 'ondo',
        timestamp: '2026-07-01T10:30:00.000Z',
        type: ActivityType.DEPOSIT,
        asset: ONDO_COLLATERAL_ASSET,
        amount: '1000.00',
        counterpartyAddress: '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF',
        explorerLink: 'https://etherscan.io/tx/0xabc123',
        txHash: '0xabc123',
        status: DepositStatus.CREDITED,
      },
    ])
    expect(urls.some((u) => u.includes('backend.test/v1/perps/markets'))).toBe(
      false
    )
  })

  it('reports no transfer activity and calls nothing upstream', async () => {
    const { provider } = await loggedInProvider()
    const urls = recordAll(
      [FUNDING_RESULT],
      [LIQUIDATION_RESULT],
      [DEPOSIT_RESULT],
      [WITHDRAWAL_RESULT]
    )

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    expect(activity.items).toEqual([])
    expect(urls).toEqual([])
  })

  it('drops a withdrawal Ondo reports as cancelled', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [], [], [{ ...WITHDRAWAL_RESULT, status: 'cancelled' }])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.WITHDRAWAL],
    })

    expect(activity.items).toEqual([])
  })

  it('pages the unpaged deposit list once without dropping or duplicating a row', async () => {
    const { provider } = await loggedInProvider()
    const urls = recordAll(
      [],
      [],
      [
        DEPOSIT_RESULT,
        { ...DEPOSIT_RESULT, txid: '0xabc124', time: '2026-07-01T11:30:00Z' },
        { ...DEPOSIT_RESULT, txid: '0xabc125', time: '2026-07-01T12:30:00Z' },
      ]
    )

    const seen: string[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const page = await provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.DEPOSIT],
        limit: 1,
        ...(cursor === undefined ? {} : { cursor }),
      })
      for (const item of page.items) {
        seen.push(item.id)
      }
      cursor = page.pagination.hasMore ? page.pagination.cursor : undefined
      pages += 1
      expect(pages).toBeLessThan(10)
    } while (cursor !== undefined)

    expect(seen).toEqual([
      'deposit:0xabc125',
      'deposit:0xabc124',
      'deposit:0xabc123',
    ])
    expect(urls.filter((u) => u.includes('/v1/wallet/deposits'))).toHaveLength(
      1
    )
  })

  it('reads a null deposit result as no deposits', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [], null, [WITHDRAWAL_RESULT])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(activity.items.map((i) => i.type)).toEqual([ActivityType.WITHDRAWAL])
  })

  it('reads a null withdrawal result as no withdrawals', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [], [DEPOSIT_RESULT], null)

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(activity.items.map((i) => i.type)).toEqual([ActivityType.DEPOSIT])
  })

  it('skips the funding call and keeps the market list for a liquidation-only request', async () => {
    const { provider } = await loggedInProvider()
    const urls = recordAll([FUNDING_RESULT], [LIQUIDATION_RESULT])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items.map((i) => i.type)).toEqual([
      ActivityType.LIQUIDATION,
    ])
    expect(urls.some((u) => u.includes('/v1/perps/funding_fees'))).toBe(false)
    expect(urls.some((u) => u.includes('backend.test/v1/perps/markets'))).toBe(
      true
    )
  })

  it('omits unavailable liquidation metrics instead of reporting zero', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [{ ...LIQUIDATION_RESULT, filledQuoteSize: undefined }])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items).toHaveLength(1)
    expect(activity.items[0]).not.toHaveProperty('liquidatedNotionalPosition')
    expect(activity.items[0]).not.toHaveProperty('accountValue')
  })

  it('drops a liquidation event that identifies no position', async () => {
    const { provider } = await loggedInProvider()
    recordAll([], [{ ...LIQUIDATION_RESULT, triggeringPositions: [] }])

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items).toEqual([])
  })

  it('pages the funding and liquidation filters independently without leaking rows', async () => {
    const { provider } = await loggedInProvider()
    recordAll(
      [FUNDING_RESULT],
      [LIQUIDATION_RESULT, { ...LIQUIDATION_RESULT, id: 'liq-2' }]
    )

    const drain = async (type: ActivityType[]): Promise<string[]> => {
      const seen: string[] = []
      let cursor: string | undefined
      let pages = 0
      do {
        const page = await provider.getActivity({
          address: ADDRESS,
          type,
          limit: 1,
          ...(cursor === undefined ? {} : { cursor }),
        })
        for (const item of page.items) {
          seen.push(item.id)
        }
        cursor = page.pagination.hasMore ? page.pagination.cursor : undefined
        pages += 1
        expect(pages).toBeLessThan(10)
      } while (cursor !== undefined)
      return seen
    }

    expect(await drain([ActivityType.LIQUIDATION])).toEqual(['liq-1', 'liq-2'])
    expect(await drain([ActivityType.FUNDING])).toEqual([
      'funding:AAPL-USD.P:2026-07-01T12:00:00.000Z',
    ])
  })
})

describe('OndoProvider — getActivity unresolvable market rows', () => {
  // The market registry is cached per client and warns once per unresolved id,
  // so every test needs its own client to see its own warning.
  let client: PerpsSDKClient

  beforeEach(() => {
    client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
  })

  const UNKNOWN_MARKET = 'GHOST-USD.P'

  const DELISTED_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: 'OLD-USD.P',
    isDelisted: true,
  }

  const boundProvider = async () => {
    const storage = createMemoryStorage()
    await new OndoTokenStore(storage, API_URL).set(ADDRESS, AUTH_TOKEN)
    const provider = ondoProvider({ apiUrl: API_URL, storage })
    provider.bind(client)
    return provider
  }

  interface HistoryStub {
    fundings?: unknown[]
    liquidations?: unknown[]
    markets?: unknown
    fundingStatus?: number
    liquidationStatus?: number
  }

  const stubHistory = (history: HistoryStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(history.markets ?? MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: providersResult })
      }
      if (u.includes('/v1/perps/funding_fees')) {
        if (history.fundingStatus !== undefined) {
          return respond(
            { success: false, error: 'upstream down' },
            history.fundingStatus
          )
        }
        return respond({ success: true, result: history.fundings ?? [] })
      }
      if (u.includes('/v1/perps/liquidation_history')) {
        if (history.liquidationStatus !== undefined) {
          return respond(
            { success: false, error: 'upstream down' },
            history.liquidationStatus
          )
        }
        return respond({ success: true, result: history.liquidations ?? [] })
      }
      if (u.includes('/v1/wallet/deposits')) {
        return respond({ success: true, result: [DEPOSIT_RESULT] })
      }
      if (u.includes('/v1/wallet/withdrawals')) {
        return respond({ success: true, result: [WITHDRAWAL_RESULT] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('drops a funding row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({
      fundings: [{ ...FUNDING_RESULT, market: UNKNOWN_MARKET }, FUNDING_RESULT],
    })
    const provider = await boundProvider()

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING],
    })

    expect(activity.items).toHaveLength(1)
    expect(activity.items[0]).toMatchObject({
      id: 'funding:AAPL-USD.P:2026-07-01T12:00:00.000Z',
      market: { id: 'AAPL-USD.P' },
    })
    expect(warn).toHaveBeenCalledWith(
      `[ondo] unknown market id '${UNKNOWN_MARKET}'`
    )
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('drops a liquidation row whose only market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({
      liquidations: [
        {
          ...LIQUIDATION_RESULT,
          triggeringPositions: [{ ...POSITION_RESULT, market: UNKNOWN_MARKET }],
        },
        { ...LIQUIDATION_RESULT, id: 'liq-known' },
      ],
    })
    const provider = await boundProvider()

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items.map((i) => i.id)).toEqual(['liq-known'])
    expect(warn).toHaveBeenCalledWith(
      `[ondo] unknown market id '${UNKNOWN_MARKET}'`
    )
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('keeps the resolvable legs of a multi-market liquidation', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({
      liquidations: [
        {
          ...LIQUIDATION_RESULT,
          triggeringPositions: [
            { ...POSITION_RESULT, market: UNKNOWN_MARKET },
            POSITION_RESULT,
          ],
        },
      ],
    })
    const provider = await boundProvider()

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(activity.items).toHaveLength(1)
    expect(activity.items[0]).toMatchObject({
      id: 'liq-1',
      liquidatedPositions: [{ market: { id: 'AAPL-USD.P' } }],
    })
    warn.mockRestore()
  })

  it('keeps a funding row and a liquidation row on a delisted market', async () => {
    stubHistory({
      markets: { markets: [...MARKETS_RESPONSE.markets, DELISTED_MARKET] },
      fundings: [{ ...FUNDING_RESULT, market: DELISTED_MARKET.id }],
      liquidations: [
        {
          ...LIQUIDATION_RESULT,
          triggeringPositions: [
            { ...POSITION_RESULT, market: DELISTED_MARKET.id },
          ],
        },
      ],
    })
    const provider = await boundProvider()

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING, ActivityType.LIQUIDATION],
    })

    expect(activity.items).toHaveLength(2)
    expect(
      activity.items.find((i) => i.type === ActivityType.FUNDING)
    ).toMatchObject({ market: { id: DELISTED_MARKET.id, isDelisted: true } })
    expect(
      activity.items.find((i) => i.type === ActivityType.LIQUIDATION)
    ).toMatchObject({
      liquidatedPositions: [
        { market: { id: DELISTED_MARKET.id, isDelisted: true } },
      ],
    })
  })

  it('propagates a failed funding fetch instead of returning an empty page', async () => {
    stubHistory({ fundingStatus: 500 })
    const provider = await boundProvider()

    await expect(
      provider.getActivity({ address: ADDRESS, type: [ActivityType.FUNDING] })
    ).rejects.toThrow(PerpsError)
  })

  it('propagates a failed liquidation fetch instead of returning an empty page', async () => {
    stubHistory({ liquidationStatus: 500 })
    const provider = await boundProvider()

    await expect(
      provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.LIQUIDATION],
      })
    ).rejects.toThrow(PerpsError)
  })
})

describe('OndoProvider — getFills unresolvable market rows', () => {
  // The market registry is cached per client and warns once per unresolved id,
  // so every test needs its own client to see its own warning.
  let client: PerpsSDKClient

  beforeEach(() => {
    client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
  })

  const UNKNOWN_MARKET = 'GHOST-USD.P'

  const DELISTED_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: 'OLD-USD.P',
    isDelisted: true,
  }

  const boundProvider = async () => {
    const storage = createMemoryStorage()
    await new OndoTokenStore(storage, API_URL).set(ADDRESS, AUTH_TOKEN)
    const provider = ondoProvider({ apiUrl: API_URL, storage })
    provider.bind(client)
    return provider
  }

  interface FillsStub {
    fills?: unknown[]
    markets?: unknown
    fillsStatus?: number
  }

  const stubFills = (stub: FillsStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(stub.markets ?? MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: providersResult })
      }
      if (u.includes('/v1/perps/fills')) {
        if (stub.fillsStatus !== undefined) {
          return respond(
            { success: false, error: 'upstream down' },
            stub.fillsStatus
          )
        }
        return respond({
          success: true,
          result: stub.fills ?? [],
          pageInfo: { nextCursor: 'fills-cur-2' },
        })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('drops a fill row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFills({
      fills: [
        { ...FILL_RESULT, id: 'fill-unknown', market: UNKNOWN_MARKET },
        FILL_RESULT,
      ],
    })
    const provider = await boundProvider()

    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toHaveLength(1)
    expect(fills.items[0]).toMatchObject({
      id: 'fill-1',
      market: { id: 'AAPL-USD.P' },
    })
    expect(warn).toHaveBeenCalledWith(
      `[ondo] unknown market id '${UNKNOWN_MARKET}'`
    )
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('keeps a fill row on a delisted market while dropping an unresolvable one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFills({
      markets: { markets: [...MARKETS_RESPONSE.markets, DELISTED_MARKET] },
      fills: [
        { ...FILL_RESULT, id: 'fill-unknown', market: UNKNOWN_MARKET },
        { ...FILL_RESULT, id: 'fill-delisted', market: DELISTED_MARKET.id },
      ],
    })
    const provider = await boundProvider()

    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toHaveLength(1)
    expect(fills.items[0]).toMatchObject({
      id: 'fill-delisted',
      market: { id: DELISTED_MARKET.id, isDelisted: true },
    })
    warn.mockRestore()
  })

  it('keeps paging on the venue cursor when a row drops', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubFills({
      fills: [{ ...FILL_RESULT, id: 'fill-unknown', market: UNKNOWN_MARKET }],
    })
    const provider = await boundProvider()

    const fills = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(fills.items).toHaveLength(0)
    expect(fills.pagination).toEqual({
      limit: 20,
      hasMore: true,
      cursor: 'fills-cur-2',
    })
    warn.mockRestore()
  })

  it('propagates a failed fills fetch instead of returning an empty page', async () => {
    stubFills({ fillsStatus: 500 })
    const provider = await boundProvider()

    await expect(
      provider.getFills({ address: ADDRESS, limit: 20 })
    ).rejects.toThrow(PerpsError)
  })
})

describe('OndoProvider — server-revoked session', () => {
  // A JWT the server revoked before it locally expired: `tokenStore.get`
  // returns it, but the venue answers 401 → `OndoSessionExpiredError`. Every
  // authenticated read must evict the stale token and throw `Unauthorized` so
  // the UI cannot soft-lock behind a token that still looks valid locally.
  const revokeSession = () =>
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond(MARKETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond({ providers: providersResult })
        }
        recorded.push({ url: u, init })
        return respond({ success: false, error: 'token expired' }, 401)
      }
    )

  it.each(
    SESSION_GATED_READS
  )('%s evicts the token and throws Unauthorized', async (_method, read, call) => {
    const { provider, store } = await loggedInProvider()
    revokeSession()

    await expect(call(provider)).rejects.toMatchObject(
      sessionRejectedError(read)
    )
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })

  it.each(
    SESSION_GATED_READS
  )('%s throws SetupRequired on the call after the eviction', async (_method, read, call) => {
    const { provider } = await loggedInProvider()
    revokeSession()
    await call(provider).catch(() => undefined)
    recorded = []

    await expect(call(provider)).rejects.toMatchObject(
      sessionRequiredError(read)
    )
    expect(recorded).toHaveLength(0)
  })

  it('keeps a newer session stored during the rejected read', async () => {
    const { provider, store } = await loggedInProvider()
    const newer: OndoAuthToken = { ...AUTH_TOKEN, token: 'ondo-jwt-newer' }
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: providersResult })
      }
      await store.set(ADDRESS, newer)
      return respond({ success: false, error: 'token expired' }, 401)
    })

    await expect(
      provider.getPositions({ address: ADDRESS })
    ).rejects.toMatchObject(sessionRejectedError('positions read'))
    await expect(store.get(ADDRESS)).resolves.toEqual(newer)
  })

  it('propagates non-session venue errors and keeps the token', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      return respond({ success: false, error: 'venue exploded' }, 500)
    })

    await expect(
      provider.getPositions({ address: ADDRESS })
    ).rejects.toThrowError(/Ondo API request failed/)
    await expect(store.get(ADDRESS)).resolves.toEqual(AUTH_TOKEN)
  })
})

describe('OndoProvider — getAccountSummary', () => {
  const accountWith = (
    balance: OndoAccountBalance | undefined
  ): AccountResponse => ({
    provider: 'ondo',
    address: ADDRESS,
    balances: [],
    collateralBalances: [],
    positions: [],
    marginUsed: '401',
    unrealizedPnl: '15.5',
    feeTier: { maker: '0.0002', taker: '0.0005' },
    config: {
      provider: 'ondo',
      loggedIn: balance !== undefined,
      termsAccepted: true,
      apiKeyRegistered: true,
      referralSet: true,
      depositAddress: null,
      pooledCollateral: false,
      balance,
    },
  })

  const VENUE_BALANCE: OndoAccountBalance = {
    walletBalance: '1000',
    unrealizedPnl: '15.5',
    marginBalance: '1015.5',
    usedMargin: '401',
    availableMargin: '614.5',
    withdrawableMargin: '599',
  }

  it('reads the four figures from the venue balance', () => {
    const provider = ondoProvider()
    expect(provider.getAccountSummary(accountWith(VENUE_BALANCE), [])).toEqual({
      portfolioValue: '1015.5',
      availableMargin: '614.5',
      marginUsed: '401',
      unrealizedPnl: '15.5',
    })
  })

  it('does not recompute availableMargin from walletBalance and positions', () => {
    // `availableMargin` is below `marginBalance - usedMargin` whenever the
    // venue reserves more than the positions' margin.
    const provider = ondoProvider()
    const summary = provider.getAccountSummary(
      accountWith({ ...VENUE_BALANCE, availableMargin: '500' }),
      []
    )
    expect(summary.availableMargin).toBe('500')
  })

  it('summarizes a logged-out account as zero', () => {
    const provider = ondoProvider()
    expect(provider.getAccountSummary(accountWith(undefined), [])).toEqual({
      portfolioValue: '0',
      availableMargin: '0',
      marginUsed: '0',
      unrealizedPnl: '0',
    })
  })

  it('rejects a non-Ondo account config', () => {
    const provider = ondoProvider()
    const foreign = {
      ...accountWith(VENUE_BALANCE),
      config: { provider: 'lighter' },
    } as unknown as AccountResponse
    expect(() => provider.getAccountSummary(foreign, [])).toThrow(PerpsError)
  })
})

describe('OndoProvider — projectConfig', () => {
  const SIWE_DESCRIPTOR: SetupAction = {
    type: ActionType.SIWE_LOGIN,
    options: null,
    revoke: null,
    signer: PerpsSigner.USER,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SIWE,
  }
  const REFERRAL_DESCRIPTOR: SetupAction = {
    type: ActionType.SET_REFERRAL,
    options: null,
    revoke: null,
    signer: PerpsSigner.SDK,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SESSION,
  }
  const TERMS_DESCRIPTOR: SetupAction = {
    type: ActionType.ACCEPT_PROVIDER_TERMS,
    options: null,
    revoke: null,
    signer: PerpsSigner.USER,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SESSION,
  }
  const REGISTER_KEY_DESCRIPTOR: SetupAction = {
    type: ActionType.REGISTER_API_KEY,
    options: null,
    revoke: null,
    signer: PerpsSigner.USER,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SESSION,
  }

  const DEPOSIT_DESCRIPTOR: SetupAction = {
    type: ActionType.CREATE_DEPOSIT_ADDRESS,
    options: null,
    revoke: null,
    signer: PerpsSigner.USER,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SESSION,
  }

  const loggedOutConfig = {
    provider: 'ondo',
    loggedIn: false,
    termsAccepted: false,
    apiKeyRegistered: false,
    referralSet: false,
    depositAddress: null,
    pooledCollateral: false,
  } as const

  it('projects CREATE_DEPOSIT_ADDRESS only when a valid address is present', () => {
    const provider = ondoProvider()
    const unsatisfied = provider.projectConfig(
      {
        ...loggedOutConfig,
        depositAddress: null,
      },
      [DEPOSIT_DESCRIPTOR]
    )
    expect(unsatisfied[0]).toEqual({
      type: ActionType.CREATE_DEPOSIT_ADDRESS,
      values: [{ name: 'depositAddress', value: null }],
      satisfied: false,
    })

    expect(
      provider.projectConfig(
        {
          ...loggedOutConfig,
          depositAddress: '',
        },
        [DEPOSIT_DESCRIPTOR]
      )
    ).toEqual([
      {
        type: ActionType.CREATE_DEPOSIT_ADDRESS,
        values: [{ name: 'depositAddress', value: '' }],
        satisfied: false,
      },
    ])

    expect(
      provider.projectConfig(
        {
          ...loggedOutConfig,
          depositAddress: DEPOSIT_ADDRESS,
        },
        [DEPOSIT_DESCRIPTOR]
      )
    ).toEqual([
      {
        type: ActionType.CREATE_DEPOSIT_ADDRESS,
        values: [{ name: 'depositAddress', value: DEPOSIT_ADDRESS }],
        satisfied: true,
      },
    ])
  })

  it('projects SIWE_LOGIN with the session expiry when logged in', () => {
    const provider = ondoProvider()
    expect(
      provider.projectConfig(
        {
          provider: 'ondo',
          loggedIn: true,
          authTokenExpiry: AUTH_TOKEN_EXPIRY,
          termsAccepted: true,
          apiKeyRegistered: false,
          referralSet: false,
          depositAddress: null,
          pooledCollateral: false,
        },
        [SIWE_DESCRIPTOR]
      )
    ).toEqual([
      {
        type: ActionType.SIWE_LOGIN,
        values: [{ name: 'authTokenExpiry', value: AUTH_TOKEN_EXPIRY }],
        satisfied: true,
      },
    ])
  })

  it('projects SIWE_LOGIN as unsatisfied with a null expiry when logged out', () => {
    const provider = ondoProvider()
    expect(provider.projectConfig(loggedOutConfig, [SIWE_DESCRIPTOR])).toEqual([
      {
        type: ActionType.SIWE_LOGIN,
        values: [{ name: 'authTokenExpiry', value: null }],
        satisfied: false,
      },
    ])
  })

  it('projects ACCEPT_PROVIDER_TERMS satisfaction from termsAccepted', () => {
    const provider = ondoProvider()
    expect(
      provider.projectConfig(
        { ...loggedOutConfig, loggedIn: true, termsAccepted: true },
        [TERMS_DESCRIPTOR]
      )
    ).toEqual([
      { type: ActionType.ACCEPT_PROVIDER_TERMS, values: [], satisfied: true },
    ])
    expect(provider.projectConfig(loggedOutConfig, [TERMS_DESCRIPTOR])).toEqual(
      [{ type: ActionType.ACCEPT_PROVIDER_TERMS, values: [], satisfied: false }]
    )
  })

  it('projects REGISTER_API_KEY satisfaction from apiKeyRegistered', () => {
    const provider = ondoProvider()
    expect(
      provider.projectConfig({ ...loggedOutConfig, apiKeyRegistered: true }, [
        REGISTER_KEY_DESCRIPTOR,
      ])
    ).toEqual([
      { type: ActionType.REGISTER_API_KEY, values: [], satisfied: true },
    ])
    expect(
      provider.projectConfig(loggedOutConfig, [REGISTER_KEY_DESCRIPTOR])
    ).toEqual([
      { type: ActionType.REGISTER_API_KEY, values: [], satisfied: false },
    ])
  })

  it('projects SET_REFERRAL satisfaction from referralSet', () => {
    const provider = ondoProvider()
    expect(
      provider.projectConfig(
        {
          provider: 'ondo',
          loggedIn: true,
          authTokenExpiry: AUTH_TOKEN_EXPIRY,
          termsAccepted: true,
          apiKeyRegistered: true,
          referralSet: true,
          depositAddress: null,
          pooledCollateral: false,
        },
        [SIWE_DESCRIPTOR, REFERRAL_DESCRIPTOR]
      )
    ).toEqual([
      {
        type: ActionType.SIWE_LOGIN,
        values: [{ name: 'authTokenExpiry', value: AUTH_TOKEN_EXPIRY }],
        satisfied: true,
      },
      {
        type: ActionType.SET_REFERRAL,
        values: [],
        satisfied: true,
      },
    ])
    expect(
      provider.projectConfig(loggedOutConfig, [REFERRAL_DESCRIPTOR])
    ).toEqual([
      {
        type: ActionType.SET_REFERRAL,
        values: [],
        satisfied: false,
      },
    ])
  })

  it('throws SDKError on a non-ondo config or an unknown descriptor', () => {
    const provider = ondoProvider()
    expect(() =>
      provider.projectConfig(
        {
          provider: 'hyperliquid',
          abstractionMode: null,
          agents: [],
          dexStates: [],
          pooledCollateral: false,
        },
        [SIWE_DESCRIPTOR]
      )
    ).toThrowError(PerpsError)
    expect(() =>
      provider.projectConfig(loggedOutConfig, [
        { ...SIWE_DESCRIPTOR, type: ActionType.PLACE_ORDER },
      ])
    ).toThrowError(PerpsError)
  })
})

const PLACE_ORDER_STEP: HmacActionStep = {
  action: ActionType.PLACE_ORDER,
  request: {
    method: 'POST',
    path: '/v1/perps/orders',
    body: '{"market":"AAPL-USD.P","side":"buy","size":"1","type":"market"}',
  },
}

describe('OndoProvider — write-action surface', () => {
  it('exposes no explorer hook — Ondo settles offchain, so execute results carry no tx link', () => {
    expect(ondoProvider().resolveExplorerLink).toBeUndefined()
  })

  it('signActions(HMAC) HMAC-signs each step with the stored API key', async () => {
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, API_KEY)

    const result = await provider.signActions?.(
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      ADDRESS
    )
    expect(result?.executed).toEqual([])
    const [step] = (result?.signed ?? []) as HmacSignedActionStep[]
    expect(step.action).toBe(ActionType.PLACE_ORDER)
    expect(step.request).toEqual(PLACE_ORDER_STEP.request)
    expect(step.hmac.keyId).toBe(API_KEY.keyId)

    const { timestampMs } = step.hmac
    const expected = await hmacSignRequest(API_KEY.apiSecret, {
      timestampMs,
      method: PLACE_ORDER_STEP.request.method,
      pathWithQuery: PLACE_ORDER_STEP.request.path,
      body: PLACE_ORDER_STEP.request.body,
    })
    expect(step.hmac.signature).toBe(expected)
    // The API secret never appears in the signed step — only the signature.
    expect(JSON.stringify(step.hmac)).not.toContain(API_KEY.apiSecret)
  })

  it('signActions(HMAC) stamps the client clock and reads no status while Ondo accepts timestamps', async () => {
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, API_KEY)

    const before = Date.now()
    const result = await provider.signActions?.(
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      ADDRESS
    )
    const after = Date.now()

    const [step] = (result?.signed ?? []) as HmacSignedActionStep[]
    expect(step.hmac.timestampMs).toBeGreaterThanOrEqual(before)
    expect(step.hmac.timestampMs).toBeLessThanOrEqual(after)
    expect(recorded.map((r) => r.url)).not.toContain(`${API_URL}/status`)
  })

  it('signActions(HMAC) lists keys before it creates a JWT-authorized key', async () => {
    const { provider } = await loggedInProvider()
    fetchMock
      .mockImplementationOnce(async (url: string | URL, init?: RequestInit) => {
        expect(String(url)).toBe(`${API_URL}/v1/api_keys`)
        expect(init?.method).toBe('GET')
        expect(new Headers(init?.headers).get('authorization')).toBe(
          'Bearer ondo-jwt-token'
        )
        return respond(envelope([]))
      })
      .mockImplementationOnce(async (url: string | URL, init?: RequestInit) => {
        expect(String(url)).toBe(`${API_URL}/v1/api_keys`)
        expect(init?.method).toBe('POST')
        expect(new Headers(init?.headers).get('authorization')).toBe(
          'Bearer ondo-jwt-token'
        )
        return respond(envelope(CREATED_API_KEY))
      })

    const result = await provider.signActions?.(
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      ADDRESS
    )
    const signed = (result?.signed ?? []) as HmacSignedActionStep[]

    expect(signed[0].hmac.keyId).toBe(CREATED_API_KEY.keyId)
  })

  it('flips apiKeyRegistered to true after a successful REGISTER_API_KEY, with the real wire shape', async () => {
    const { provider } = await loggedInProvider()

    const before = await provider.getAccount({ address: ADDRESS })
    expect(before.config).toMatchObject({ apiKeyRegistered: false })

    fetchMock
      .mockImplementationOnce(async (url: string | URL, init?: RequestInit) => {
        expect(String(url)).toBe(`${API_URL}/v1/api_keys`)
        expect(init?.method).toBe('GET')
        return respond(envelope([]))
      })
      .mockImplementationOnce(async (url: string | URL, init?: RequestInit) => {
        expect(String(url)).toBe(`${API_URL}/v1/api_keys`)
        expect(init?.method).toBe('POST')
        return respond(envelope(CREATED_API_KEY))
      })
    await provider.signActions?.(
      SigningMethod.SESSION,
      [{ action: ActionType.REGISTER_API_KEY, session: {} }],
      ADDRESS
    )

    const after = await provider.getAccount({ address: ADDRESS })
    expect(after.config).toMatchObject({ apiKeyRegistered: true })
  })
})

describe('OndoProvider — signActions session errors', () => {
  const TERMS_STEP: SessionActionStep = {
    action: ActionType.ACCEPT_PROVIDER_TERMS,
    session: {},
  }

  it('throws SetupRequired without a venue call when no session is stored', async () => {
    await expect(
      loggedOutProvider().signActions?.(
        SigningMethod.SESSION,
        [TERMS_STEP],
        ADDRESS
      )
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SetupRequired,
      tool: ONDO_PROVIDER_KEY,
    })
    expect(recorded).toHaveLength(0)
  })

  it('evicts the stored token and rethrows OndoSessionExpiredError when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async () =>
      respond({ success: false, error: 'token expired' }, 401)
    )

    await expect(
      provider.signActions?.(SigningMethod.SESSION, [TERMS_STEP], ADDRESS)
    ).rejects.toBeInstanceOf(OndoSessionExpiredError)
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })

  it('keeps the earlier Accepted result and evicts the token when a later step meets an expired session', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock
      .mockImplementationOnce(async () => respond(envelope({})))
      .mockImplementationOnce(async () =>
        respond({ success: false, error: 'token expired' }, 401)
      )

    const error = await provider
      .signActions?.(SigningMethod.SESSION, [TERMS_STEP, TERMS_STEP], ADDRESS)
      .catch((e: unknown) => e)

    expect(error).toBeInstanceOf(PerpsExecutionError)
    const { response, cause } = error as PerpsExecutionError
    expect(response.results).toEqual([
      {
        action: ActionType.ACCEPT_PROVIDER_TERMS,
        status: UserActionStatus.Accepted,
      },
    ])
    expect(cause).toBeInstanceOf(OndoSessionExpiredError)
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

describe('OndoProvider — onExecuteResults key eviction', () => {
  it('evicts the stored API key when a result fails with Unauthorized', async () => {
    const { provider, storage } = await loggedInProvider()
    const keyStore = new OndoApiKeyStore(storage, API_URL)
    await keyStore.set(ADDRESS, API_KEY)

    await provider.onExecuteResults?.(ADDRESS, [
      {
        action: ActionType.PLACE_ORDER,
        status: UserActionStatus.Failed,
        error: 'API key not found',
        errorCode: PerpsErrorCode.Unauthorized,
      },
    ])

    await expect(keyStore.get(ADDRESS)).resolves.toBeNull()
  })

  it('keeps the stored API key when an Unauthorized result is indeterminate', async () => {
    const { provider, storage } = await loggedInProvider()
    const keyStore = new OndoApiKeyStore(storage, API_URL)
    await keyStore.set(ADDRESS, API_KEY)

    await provider.onExecuteResults?.(ADDRESS, [
      {
        action: ActionType.PLACE_ORDER,
        status: UserActionStatus.Indeterminate,
        error: 'no answer',
        errorCode: PerpsErrorCode.Unauthorized,
      },
    ])

    await expect(keyStore.get(ADDRESS)).resolves.toEqual(API_KEY)
  })

  it('keeps the stored API key on success and on non-Unauthorized failures', async () => {
    const { provider, storage } = await loggedInProvider()
    const keyStore = new OndoApiKeyStore(storage, API_URL)
    await keyStore.set(ADDRESS, API_KEY)

    await provider.onExecuteResults?.(ADDRESS, [
      { action: ActionType.PLACE_ORDER, status: UserActionStatus.Submitted },
      {
        action: ActionType.PLACE_ORDER,
        status: UserActionStatus.Failed,
        error: 'insufficient margin',
        errorCode: PerpsErrorCode.InsufficientMargin,
      },
      {
        action: ActionType.PLACE_ORDER,
        status: UserActionStatus.Failed,
        error: 'opaque',
      },
    ])

    await expect(keyStore.get(ADDRESS)).resolves.toEqual(API_KEY)
  })
})

describe('OndoProvider — onExecuteResults clock drift', () => {
  const TIMESTAMP_REFUSED: ActionResult = {
    action: ActionType.PLACE_ORDER,
    status: UserActionStatus.Failed,
    error:
      'Ondo rejected the request — its signature timestamp is outside the signing window: Timestamp too far in the future',
    errorCode: PerpsErrorCode.NonceExpired,
  }

  const signTimestampMs = async (
    provider: PerpsProviderPlugin
  ): Promise<number> => {
    const result = await provider.signActions?.(
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      ADDRESS
    )
    const [step] = (result?.signed ?? []) as HmacSignedActionStep[]
    return step.hmac.timestampMs
  }

  it('measures the drift after a NonceExpired refusal, asks for a retry, and signs the retry on the Ondo clock', async () => {
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, API_KEY)
    statusAnswer = { offsetMs: -10_000, status: 200 }

    const verdict = await provider.onExecuteResults?.(ADDRESS, [
      TIMESTAMP_REFUSED,
    ])
    const before = Date.now()
    const timestampMs = await signTimestampMs(provider)
    const after = Date.now()

    expect(verdict).toBe('retry')
    expect(timestampMs).toBeGreaterThanOrEqual(before - 10_000 - 1_000)
    expect(timestampMs).toBeLessThanOrEqual(after - 10_000)
    expect(recorded.filter((r) => r.url === `${API_URL}/status`)).toHaveLength(
      1
    )
  })

  it('keeps the drift for a new provider instance on the same storage', async () => {
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, API_KEY)
    statusAnswer = { offsetMs: 12_000, status: 200 }
    await provider.onExecuteResults?.(ADDRESS, [TIMESTAMP_REFUSED])

    const reloaded = ondoProvider({ apiUrl: API_URL, storage })
    reloaded.bind(STUB_CLIENT)
    const before = Date.now()
    const timestampMs = await signTimestampMs(reloaded)
    const after = Date.now()

    expect(timestampMs).toBeGreaterThanOrEqual(before + 12_000 - 1_000)
    expect(timestampMs).toBeLessThanOrEqual(after + 12_000)
  })

  it('returns the original refusal, with no retry and no drift, when the status read fails', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, API_KEY)
    statusAnswer = { offsetMs: -10_000, status: 400 }

    const verdict = await provider.onExecuteResults?.(ADDRESS, [
      TIMESTAMP_REFUSED,
    ])
    const before = Date.now()
    const timestampMs = await signTimestampMs(provider)
    const after = Date.now()

    expect(verdict).toBeUndefined()
    expect(timestampMs).toBeGreaterThanOrEqual(before)
    expect(timestampMs).toBeLessThanOrEqual(after)
  })

  it('reads no status for other failures', async () => {
    const { provider } = await loggedInProvider()

    const verdict = await provider.onExecuteResults?.(ADDRESS, [
      {
        action: ActionType.PLACE_ORDER,
        status: UserActionStatus.Failed,
        error: 'insufficient margin',
        errorCode: PerpsErrorCode.InsufficientMargin,
      },
    ])

    expect(verdict).toBeUndefined()
    expect(recorded.map((r) => r.url)).not.toContain(`${API_URL}/status`)
  })
})

describe('OndoProvider — direct-REST base URL', () => {
  it('hits Ondo production by default', async () => {
    const storage = createMemoryStorage()
    const store = new OndoTokenStore(storage, 'https://api.ondoperps.xyz')
    await store.set(ADDRESS, AUTH_TOKEN)
    const provider = ondoProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.accountExists({ address: ADDRESS })
    const call = recorded.find((r) => r.url.includes('/v1/account'))
    expect(call?.url).toBe('https://api.ondoperps.xyz/v1/account')
  })
})

describe('OndoProvider — SIWE login stays client-side', () => {
  const BACKEND_URL = 'https://backend.test/v1/perps'

  const siweAccount = privateKeyToAccount(
    '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
  )
  const userWallet = createWalletClient({
    account: siweAccount,
    chain: mainnet,
    transport: http('http://localhost'),
  })

  const SIWE_STEP: SiweActionStep = {
    action: ActionType.SIWE_LOGIN,
    siwe: {
      challengeId: 'challenge-1',
      message: [
        'ondoperps.xyz wants you to sign in with your Ethereum account:',
        siweAccount.address,
        '',
        'URI: https://ondoperps.xyz',
        'Version: 1',
        'Chain ID: 1',
        'Nonce: 8ee9befj3',
        'Issued At: 2026-07-03T00:00:00.000Z',
      ].join('\n'),
    },
  }

  const ONDO_METADATA: Provider = {
    key: 'ondo',
    name: 'Ondo',
    logoURI: '',
    signingMethod: SigningMethod.HMAC,
    active: true,
    setup: [
      {
        type: ActionType.SIWE_LOGIN,
        options: null,
        revoke: null,
        signer: PerpsSigner.USER,
        relay: ActionRelay.CLIENT,
        signingMethod: SigningMethod.SIWE,
      },
    ],
    actions: [],
    categories: [{ id: 'ondo', quoteAsset: ONDO_COLLATERAL_ASSET }],
    supportedIntervals: [],
    fundingHistoryRanges: [],
    rules: ONDO_RULES,
  }

  // Serves the LI.FI backend hops inline so `/executeAction` is observable,
  // and falls through to the shared venue mock for every Ondo REST call.
  const siweClient = () => {
    const storage = createMemoryStorage()
    const sessionToken: OndoAuthToken = {
      ...AUTH_TOKEN,
      identifier: siweAccount.address.toLowerCase(),
    }
    const backendCalls: string[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.startsWith(BACKEND_URL)) {
          backendCalls.push(u.slice(BACKEND_URL.length))
          if (u.endsWith('/providers')) {
            return respond({ providers: [ONDO_METADATA] })
          }
          if (u.endsWith('/createAction')) {
            return respond({ actions: [SIWE_STEP] })
          }
          if (u.endsWith('/executeAction')) {
            return respond({
              results: [{ action: ActionType.SIWE_LOGIN, success: true }],
            })
          }
        }
        if (u === `${API_URL}/v1/auth/erc-4361/login/complete_challenge`) {
          return respond(envelope(sessionToken))
        }
        return fetchMock(u, init)
      })
    )
    const client = new PerpsClient({
      integrator: 'test-app',
      apiKey: 'test-key',
      apiUrl: BACKEND_URL,
      providers: [ondoProvider({ apiUrl: API_URL, storage })],
    })
    client.setUserWallet(userWallet)
    return {
      client,
      backendCalls,
      sessionToken,
      store: new OndoTokenStore(storage, API_URL),
    }
  }

  it('executeProviderSetupAction persists the token without an /executeAction hop', async () => {
    const { client, backendCalls, sessionToken, store } = siweClient()

    await client.executeProviderSetupAction({
      provider: 'ondo',
      address: siweAccount.address,
      step: SIWE_STEP,
      checklist: [],
    })

    expect(backendCalls).toEqual(['/providers'])
    await expect(store.get(siweAccount.address)).resolves.toEqual(sessionToken)
  })

  it('execute stops after createAction and reports the client-side login as Accepted', async () => {
    const { client, backendCalls, sessionToken, store } = siweClient()

    const { results } = await client.execute({
      provider: 'ondo',
      address: siweAccount.address,
      action: ActionType.SIWE_LOGIN,
      params: {},
    })

    expect(results).toEqual([
      { action: ActionType.SIWE_LOGIN, status: UserActionStatus.Accepted },
    ])
    expect(backendCalls).toEqual(['/providers', '/createAction'])
    await expect(store.get(siweAccount.address)).resolves.toEqual(sessionToken)
  })

  it('leaves the account logged in with SIWE_LOGIN satisfied', async () => {
    const { client } = siweClient()

    const { results } = await client.executeProviderSetupAction({
      provider: 'ondo',
      address: siweAccount.address,
      step: SIWE_STEP,
      checklist: [],
    })
    expect(results).toEqual([
      { action: ActionType.SIWE_LOGIN, status: UserActionStatus.Accepted },
    ])
    const account = await client.getAccount({
      provider: 'ondo',
      address: siweAccount.address,
    })

    expect(account.config).toMatchObject({ loggedIn: true })
    expect(account.settings).toContainEqual(
      expect.objectContaining({
        type: ActionType.SIWE_LOGIN,
        satisfied: true,
      })
    )
  })
})

describe('Ondo leverage comparison', () => {
  it.each([
    ['15', '15.00', true],
    ['15', '14.99', false],
    ['1.0000000000000001', '1', false],
  ])('compares %sx with %sx exactly', (requested, reported, expected) => {
    expect(
      ondoProvider().isLeverageEqual(requested, {
        marginMode: MarginMode.CROSS,
        leverage: reported,
      })
    ).toBe(expected)
  })

  it.each([
    '0',
    '-1',
    '',
    'NaN',
    '1e1',
  ])('rejects invalid leverage %j on either side', (value) => {
    const provider = ondoProvider()
    const error = expect.objectContaining({
      code: PerpsErrorCode.ValidationError,
    })
    expect(() =>
      provider.isLeverageEqual(value, {
        marginMode: MarginMode.CROSS,
        leverage: '15',
      })
    ).toThrow(error)
    expect(() =>
      provider.isLeverageEqual('15', {
        marginMode: MarginMode.CROSS,
        leverage: value,
      })
    ).toThrow(error)
  })
})
