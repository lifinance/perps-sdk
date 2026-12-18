import { createMemoryStorage, type PerpsSDKClient } from '@lifi/perps-sdk'
import {
  PerpsErrorCode,
  PositionMarginAdjustment,
  type Provider,
  SigningMethod,
} from '@lifi/perps-types'
import { afterEach, beforeEach, expect, type Mock, vi } from 'vitest'
import { OndoTokenStore } from '../src/auth/OndoTokenStore.js'
import { ONDO_PROVIDER_KEY } from '../src/constants.js'
import { ondoProvider } from '../src/OndoProvider.js'
import type { OndoApiKey, OndoAuthToken } from '../src/types/auth.js'
import type {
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
  OndoWalletDeposit,
  OndoWalletWithdrawal,
} from '../src/types/wire.js'
import { OndoSessionExpiredError } from '../src/utils/apiClient.js'
import { ONDO_RULES } from './fixtures.js'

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

interface Recorded {
  url: string
  init?: RequestInit
}

let recorded: Recorded[] = []

let fetchMock: Mock<
  (url: string | URL, init?: RequestInit) => Promise<Response>
>

let venueMock: {
  referralResult: {
    code: string
    commission?: unknown
    rebate?: unknown
  } | null
  accountInfoResult: typeof ACCOUNT_INFO_RESULT
  depositAddressResult: unknown
  addressBookResult: unknown
  depositsResult: OndoWalletDeposit[] | null
  positionsResult: OndoPosition[] | null
  orderDetailResult: OndoOrder
  providersResult: Provider[]
  accountFeeTierResult: unknown
  balanceResult: OndoBalanceSummary
  maxOrderSizeResponse: { body: unknown; status: number }
  leverageResponse: { body: unknown; status: number }
  fillsResult: OndoFill[]
  fillsNextCursor: string
  markPricesResponse: { body: unknown; status: number }
  statusAnswer: { offsetMs: number; status: number }
}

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
  venueMock = {
    referralResult: { code: 'K04HBJ', rebate: 0.1 },
    accountInfoResult: { ...ACCOUNT_INFO_RESULT },
    depositAddressResult: [],
    addressBookResult: { addressBook: [] },
    depositsResult: [DEPOSIT_RESULT],
    positionsResult: [POSITION_RESULT],
    orderDetailResult: ORDER_OPEN,
    providersResult: [ACCOUNT_PROVIDER_METADATA],
    accountFeeTierResult: ACCOUNT_FEE_TIER,
    balanceResult: BALANCE_RESULT,
    maxOrderSizeResponse: {
      body: envelope(MAX_ORDER_SIZES_RESULT),
      status: 200,
    },
    leverageResponse: { body: envelope(LEVERAGE_RESULT), status: 200 },
    fillsResult: [FILL_RESULT],
    fillsNextCursor: 'fills-cur-2',
    markPricesResponse: { body: envelope(MARK_PRICES_RESULT), status: 200 },
    statusAnswer: { offsetMs: 0, status: 200 },
  }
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
      return respond({ providers: venueMock.providersResult })
    }
    recorded.push({ url: u, init })
    if (u === `${API_URL}/status`) {
      return venueMock.statusAnswer.status === 200
        ? respond(
            envelope({
              marketStatus: 'open',
              serverTime: Date.now() + venueMock.statusAnswer.offsetMs,
            })
          )
        : respond(
            { success: false, error: 'bad request', error_code: 'unknown' },
            venueMock.statusAnswer.status
          )
    }
    if (u.includes('/v1/perps/balance')) {
      return respond(envelope(venueMock.balanceResult))
    }
    if (u.includes('/v1/perps/max_order_size')) {
      return respond(
        venueMock.maxOrderSizeResponse.body,
        venueMock.maxOrderSizeResponse.status
      )
    }
    if (u.includes('/v1/perps/leverage')) {
      return respond(
        venueMock.leverageResponse.body,
        venueMock.leverageResponse.status
      )
    }
    if (u.includes('/v1/perps/mark_prices')) {
      return respond(
        venueMock.markPricesResponse.body,
        venueMock.markPricesResponse.status
      )
    }
    if (u.includes('/v1/perps/positions')) {
      return respond(envelope(venueMock.positionsResult))
    }
    if (u.includes('/v1/perps/twap/orders/running')) {
      return respond(envelope([]))
    }
    if (u.includes('/v1/perps/orders/')) {
      return respond(envelope(venueMock.orderDetailResult))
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
        result: venueMock.fillsResult,
        pageInfo: { nextCursor: venueMock.fillsNextCursor },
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
      return respond({ success: true, result: venueMock.depositsResult })
    }
    if (u.includes('/v1/wallet/withdrawals')) {
      return respond({ success: true, result: [WITHDRAWAL_RESULT] })
    }
    if (u.includes('/v1/agreement')) {
      const body = JSON.parse(String(init?.body ?? '{}')) as {
        termsVersion: number
        privacyVersion: number
      }
      venueMock.accountInfoResult = {
        ...venueMock.accountInfoResult,
        termsVersion: body.termsVersion,
        privacyVersion: body.privacyVersion,
      }
      return respond(envelope({}))
    }
    if (u.includes('/v1/wallet/deposit_address/list')) {
      return respond(envelope(venueMock.depositAddressResult))
    }
    if (u.includes('/v1/wallet/address_book')) {
      return respond(envelope(venueMock.addressBookResult))
    }
    if (u.includes('/v1/account/referral')) {
      return respond(envelope(venueMock.referralResult))
    }
    if (u.endsWith('/v1/perps/fee_tier')) {
      return respond(envelope(venueMock.accountFeeTierResult))
    }
    if (u.includes('/v1/account')) {
      return respond(envelope(venueMock.accountInfoResult))
    }
    throw new Error(`Unhandled URL in test: ${u}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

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

const sessionRejectedError = (read: string) => ({
  code: PerpsErrorCode.Unauthorized,
  message: `Ondo ${read} failed: the venue rejected the session; sign in again.`,
  tool: ONDO_PROVIDER_KEY,
  cause: expect.any(OndoSessionExpiredError),
})

export {
  ACCOUNT_FEE_TIER,
  ACCOUNT_INFO_RESULT,
  ACCOUNT_PROVIDER_METADATA,
  ADDRESS,
  API_KEY,
  API_URL,
  AUTH_TOKEN,
  AUTH_TOKEN_EXPIRY,
  authHeaderOf,
  BALANCE_RESULT,
  DEPOSIT_ADDRESS,
  DEPOSIT_RESULT,
  envelope,
  FILL_RESULT,
  FUNDING_RESULT,
  fetchMock,
  LIQUIDATION_RESULT,
  loggedInProvider,
  loggedOutProvider,
  MARK_PRICES_RESULT,
  MARKET_DISPLAY,
  MARKETS_RESPONSE,
  ONDO_COLLATERAL_ASSET,
  ORDER_OPEN,
  PORTFOLIO_GRAPH_RESULT,
  PORTFOLIO_SUMMARY_RESULT,
  POSITION_RESULT,
  type Recorded,
  recorded,
  respond,
  STUB_CLIENT,
  sessionRejectedError,
  venueMock,
  WITHDRAWAL_RESULT,
}
