import {
  createMemoryStorage,
  createPerpsClient,
  ETHEREUM_NATIVE_GAS,
  ETHEREUM_USDC,
  isDecimalString,
  LIGHTER_USDC,
  PerpsClient,
  PerpsError,
  type PerpsSDKClient,
  type ProviderSetup,
  ROBINHOOD_NATIVE_GAS,
  ROBINHOOD_USDG,
  type StorageAdapter,
  safeSnapOrderPrice,
} from '@lifi/perps-sdk'
import {
  type AccountConfig,
  ActionRelay,
  ActionType,
  ActivityType,
  DepositStatus,
  type EvmTxActionStep,
  type LighterAccountConfig,
  type LiquidationActivity,
  LiquidityRole,
  MarginMode,
  OrderSide,
  OrderStatus,
  PerpsErrorCode,
  PerpsSigner,
  type PortfolioHistoryRange,
  PositionMarginAdjustment,
  type PricesResponse,
  SigningMethod,
  SPOT_CATEGORY_ID,
  type WasmBlobActionStep,
  type WasmBlobSignedActionStep,
  WithdrawalType,
} from '@lifi/perps-types'
import { createWalletClient, custom } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arbitrum } from 'viem/chains'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LIGHTER_ASSET_DETAILS_RESPONSE,
  LIGHTER_RH_ASSET_DETAILS_RESPONSE,
} from '../test/assetDetails.js'
import {
  DEFAULT_LIGHTER_EXPLORER_TX_BASE_URL,
  DEFAULT_LIGHTER_REST_URL,
  LIGHTER_ALL_MARKETS_WILDCARD,
  LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX,
  LIGHTER_CODE_ACCOUNT_NOT_FOUND,
  LIGHTER_MAINNET_DEPLOYMENT,
  LIGHTER_PROVIDER_KEY,
  LIGHTER_RH_DEPLOYMENT,
  LIGHTER_RH_PROVIDER_KEY,
  LIGHTER_RH_REST_URL,
} from './constants.js'
import {
  type LighterPerpsProvider,
  type LighterProviderOptions,
  lighterProvider,
  lighterRhProvider,
} from './LighterProvider.js'
import { seedReadOnlyToken as seedStoredReadOnlyToken } from './readOnlyTokenStorage.mock.js'
import type {
  LtAccountPnL,
  LtAccountPosition,
  LtLiqTrade,
  LtLiquidationInfo,
  LtPnLEntry,
} from './types/index.js'
import {
  LT_ACCOUNT_TRADING_MODE_SIMPLE,
  LT_ACCOUNT_TRADING_MODE_UNIFIED,
  LT_MARGIN_MODE_CROSS,
  LT_MARGIN_MODE_ISOLATED,
} from './types/index.js'
import { mapPosition } from './utils/mapPosition.js'

// The provider builds its own `LighterSigner`, so the Go runtime is the only
// seam left for tests: this fake records the deployment facts each instance
// initializes its signer with and issues deterministic auth tokens.
const wasm = vi.hoisted(() => {
  const createClientCalls: {
    chainId: number
    apiKeyIndex: number
    accountIndex: number
  }[] = []
  let authTokenCalls = 0
  let generatedKeys = 0
  // The Go signer signs with whichever key the last client creation bound to
  // the slot, so the fake keeps that binding and records the key per issued
  // token.
  const keyBySlot = new Map<string, string>()
  const keyByToken = new Map<string, string>()
  const slotOf = (apiKeyIndex: number, accountIndex: number): string =>
    `${apiKeyIndex}:${accountIndex}`
  // A fresh exports object per test also gives each test a fresh signer client
  // registry, which the SDK keys by the exports object.
  const createExports = () => ({
    _createClient: (
      _seed: string,
      chainId: number,
      accountIndex: number,
      _nonce: number,
      apiKeyIndex: number
    ) => {
      generatedKeys += 1
      const suffix = generatedKeys.toString(16).padStart(2, '0')
      const prv = `${'bb'.repeat(31)}${suffix}`
      createClientCalls.push({ chainId, apiKeyIndex, accountIndex })
      keyBySlot.set(slotOf(apiKeyIndex, accountIndex), `0x${prv}`)
      return Promise.resolve({
        pk: `${'aa'.repeat(31)}${suffix}`,
        prv,
        body: 'lighter-change-pub-key',
        pubKeySuccess: true,
      })
    },
    _createClientByPrv: (
      privateKey: string,
      chainId: number,
      accountIndex: number,
      _nonce: number,
      apiKeyIndex: number
    ) => {
      createClientCalls.push({ chainId, apiKeyIndex, accountIndex })
      keyBySlot.set(slotOf(apiKeyIndex, accountIndex), privateKey)
      return Promise.resolve({
        pk: 'dd'.repeat(32),
        prv: privateKey.replace(/^0x/, ''),
        body: 'lighter-change-pub-key',
        pubKeySuccess: true,
      })
    },
    _signChangePubKey: () =>
      Promise.resolve({
        txInfo: '{"AccountIndex":42}',
        txHash: `0x${'ee'.repeat(32)}`,
      }),
    _createAuthToken: (accountIndex: number, apiKeyIndex: number) => {
      authTokenCalls += 1
      const token = `std-${authTokenCalls}`
      const boundKey = keyBySlot.get(slotOf(apiKeyIndex, accountIndex))
      if (boundKey !== undefined) {
        keyByToken.set(token, boundKey)
      }
      return Promise.resolve({ token, deadline: 0 })
    },
  })
  let exports = createExports()
  return {
    createClientCalls,
    get authTokenCalls() {
      return authTokenCalls
    },
    /** Private key that signed `token`, per the slot binding at issue time. */
    signingKeyOf(token: string | null | undefined): string | undefined {
      return token === null || token === undefined
        ? undefined
        : keyByToken.get(token)
    },
    reset() {
      createClientCalls.length = 0
      authTokenCalls = 0
      generatedKeys = 0
      keyBySlot.clear()
      keyByToken.clear()
      exports = createExports()
    },
    get exports() {
      return exports
    },
  }
})

vi.mock('./signers/wasmLoader.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./signers/wasmLoader.js')>()),
  loadLighterWasm: async () => wasm.exports,
  resetLighterWasmCache: () => {},
}))

/** Persisted Lighter API key the provider-owned key store reads on a cold start. */
const STORED_API_KEY = {
  accountIndex: 42,
  apiKeyIndex: 42,
  apiKeyPrivateKey: `0x${'cc'.repeat(32)}`,
  apiKeyPublicKey: `0x${'dd'.repeat(32)}`,
  providerKey: LIGHTER_PROVIDER_KEY,
}

/** The same material as the Robinhood instance persists it. */
const RH_STORED_API_KEY = {
  ...STORED_API_KEY,
  providerKey: LIGHTER_RH_PROVIDER_KEY,
}

/**
 * Storage key `LighterKeyStore` persists under — the default `lighter`
 * instance keeps the un-namespaced key, every other deployment gets a segment.
 */
const apiKeyStorageKey = (providerKey: string, address: string): string =>
  providerKey === LIGHTER_PROVIDER_KEY
    ? `lifi-perps-lighter-key:${address.toLowerCase()}`
    : `lifi-perps-lighter-key:${providerKey}:${address.toLowerCase()}`

const storageWithApiKey = async (
  record: typeof STORED_API_KEY & {
    appliedReferralCode?: string
  } = STORED_API_KEY
) => {
  const storage = createMemoryStorage()
  await storage.set(
    apiKeyStorageKey(record.providerKey, ADDRESS),
    JSON.stringify(record)
  )
  return storage
}

/** Stores a read-only token that auth-gated reads resolve without a create call. */
const seedReadOnlyToken = async (
  storage: StorageAdapter,
  token: string,
  record: typeof STORED_API_KEY = STORED_API_KEY
) =>
  seedStoredReadOnlyToken(storage, {
    address: ADDRESS,
    token,
    accountIndex: record.accountIndex,
    providerKey: record.providerKey,
  })

const storageWithReadOnlyToken = async (
  token: string,
  record: typeof STORED_API_KEY = STORED_API_KEY
) => seedReadOnlyToken(await storageWithApiKey(record), token, record)

// ---------------------------------------------------------------------------
// Test fixtures
// ---------------------------------------------------------------------------

const ADDRESS = '0x1111111111111111111111111111111111111111' as const

/** Year ~2096 in unix seconds — a read-only token expiry far past any test clock. */
const FAR_EXPIRY_SECONDS = 4_000_000_000

// Lighter account-level methods call backend `/perps/markets?provider=lighter`
// to source the `market_id → displaySymbol` lookup, and `/perps/assets` for the
// token registry. Stub a backend apiUrl against which the fetch mock can match.
const STUB_CLIENT = {
  config: { apiUrl: 'https://backend.test/v1/perps' },
} as PerpsSDKClient

const MARKETS_RESPONSE = {
  markets: [
    {
      providerId: 'lighter',
      id: '0',
      categoryId: 'lighter',
      baseAsset: {
        providerId: 'lighter',
        id: '0',
        displaySymbol: 'BTC',
        logoURI: '',
      },
      quoteAsset: {
        providerId: 'lighter',
        id: 'USDC',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      szDecimals: 4,
      markPrice: '50000',
      maxLeverage: 50,
      onlyIsolated: false,
      positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
      funding: { rate: '0.0001', nextFundingTime: 0 },
    },
  ],
}

const MARKETS_CONTEXT_RESPONSE: PricesResponse = { prices: [] }

const PROVIDERS_RESPONSE = {
  providers: [
    {
      key: 'lighter',
      categories: [
        {
          id: 'lighter',
          quoteAsset: {
            providerId: 'lighter',
            id: 'USDC',
            displaySymbol: 'USDC',
            logoURI: '',
          },
        },
        { id: 'spot', quoteAsset: null },
      ],
    },
  ],
}

const ASSETS_RESPONSE = {
  assets: [
    {
      providerId: 'lighter',
      id: '3',
      displaySymbol: 'USDC',
      logoURI: 'https://cdn.test/usdc.png',
    },
    { providerId: 'lighter', id: '0', displaySymbol: 'BTC', logoURI: '' },
  ],
}

const ACCOUNT_PAYLOAD = {
  code: 200,
  total: 1,
  accounts: [
    {
      code: 0,
      account_type: 1,
      index: 42,
      l1_address: ADDRESS,
      cancel_all_time: 0,
      total_order_count: 0,
      total_isolated_order_count: 0,
      pending_order_count: 0,
      available_balance: '100',
      status: 1,
      collateral: '500',
      cross_initial_margin_requirement: '120',
      transaction_time: 0,
      account_trading_mode: 1,
      account_index: 42,
      name: 'test',
      description: '',
      // Lighter puts `null` on the wire for an empty list, so the base account
      // fixture travels the `wireList` normalization path.
      positions: null,
      assets: null,
      total_asset_value: '500',
      cross_asset_value: '500',
    },
  ],
}

// Simple mode keeps the settlement asset's spot and perps routes apart.
const SIMPLE_ACCOUNT = {
  ...ACCOUNT_PAYLOAD.accounts[0],
  account_trading_mode: LT_ACCOUNT_TRADING_MODE_SIMPLE,
}

const APIKEYS_EMPTY = { code: 0, api_keys: [] }
const APIKEYS_MATCHING_STORED_KEY = {
  code: 0,
  api_keys: [
    {
      account_index: STORED_API_KEY.accountIndex,
      api_key_index: STORED_API_KEY.apiKeyIndex,
      nonce: 1,
      public_key: STORED_API_KEY.apiKeyPublicKey,
    },
  ],
}

// `ACCOUNT_PAYLOAD.accounts[0].index` is 42 — this trade has the viewer as the
// bidder, so the mapped fill is a BUY taker on the BTC market.
const TRADES_RESPONSE = {
  code: 0,
  next_cursor: '',
  trades: [
    {
      trade_id: 7,
      trade_id_str: '7',
      tx_hash: '0xfeed',
      type: 'trade',
      market_id: 0,
      size: '0.5',
      price: '50000',
      usd_amount: '25000',
      ask_id: 11,
      bid_id: 22,
      ask_id_str: '11',
      bid_id_str: '22',
      ask_client_id_str: '0',
      bid_client_id_str: '0',
      ask_account_id: 99,
      bid_account_id: 42,
      is_maker_ask: true,
      block_height: 1,
      timestamp: 1700000000000,
      taker_fee: 12,
      maker_fee: 3,
      // µs, not ms — `timestamp` above is the millisecond field.
      transaction_time: 1_700_000_000_034_471,
      taker_position_size_before: '0',
      maker_position_size_before: '0',
    },
  ],
}

// ---------------------------------------------------------------------------
// fetch mock setup
// ---------------------------------------------------------------------------

interface Recorded {
  url: string
  init?: RequestInit
}

let recorded: Recorded[] = []
let fetchMock: ReturnType<typeof vi.fn>

/** The Lighter auth token a recorded request carried, or `null` if it had none. */
const authHeader = (request: Recorded | undefined): string | null =>
  new Headers(request?.init?.headers).get('Authorization')

/** The Lighter auth token an outbound request carries. */
const sentToken = (init: RequestInit | undefined): string | null =>
  new Headers(init?.headers).get('Authorization')

/**
 * Per-test handler consulted before the shared defaults. Returning `undefined`
 * falls through, so a test overrides only the endpoints it cares about while
 * still exercising the real `defaultLighterTokenFetcher` / REST plumbing.
 */
type FetchOverride = (
  url: string,
  init: RequestInit | undefined
) => Response | Promise<Response> | undefined

let fetchOverride: FetchOverride | undefined

const overrideFetch = (handler: FetchOverride): void => {
  fetchOverride = handler
}

/** Read a form field off a recorded `tokens/create` multipart POST. */
const formField = (init: RequestInit | undefined, name: string): string =>
  init?.body instanceof FormData ? String(init.body.get(name)) : ''

const respond = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

/** Lighter's `tokens/create` success body for the seeded account. */
const readOnlyTokenResponse = (apiToken: string) => ({
  api_token: apiToken,
  account_index: STORED_API_KEY.accountIndex,
  expiry: FAR_EXPIRY_SECONDS,
  scopes: 'all',
  token_id: 1,
})

beforeEach(() => {
  recorded = []
  fetchOverride = undefined
  wasm.reset()
  fetchMock = vi.fn(async (url: string | URL, init?: RequestInit) => {
    const u = String(url)
    const overridden = await fetchOverride?.(u, init)
    if (overridden !== undefined) {
      if (!u.includes('backend.test/')) {
        recorded.push({ url: u, init })
      }
      return overridden
    }
    if (u.includes('backend.test/v1/perps/marketsContext')) {
      return respond(MARKETS_CONTEXT_RESPONSE)
    }
    if (u.includes('backend.test/v1/perps/markets')) {
      return respond(MARKETS_RESPONSE)
    }
    if (u.includes('backend.test/v1/perps/assets')) {
      return respond(ASSETS_RESPONSE)
    }
    if (u.includes('backend.test/v1/perps/providers')) {
      return respond(PROVIDERS_RESPONSE)
    }
    recorded.push({ url: u, init })
    if (u.includes('/api/v1/tokens/create')) {
      return respond(readOnlyTokenResponse('ro-readonly-lighter'))
    }
    if (u.includes('/api/v1/tokens?')) {
      return respond({ code: 200, api_tokens: [] })
    }
    if (u.includes('/api/v1/account?')) {
      return respond(ACCOUNT_PAYLOAD)
    }
    if (u.includes('/api/v1/apikeys')) {
      return respond(APIKEYS_MATCHING_STORED_KEY)
    }
    if (u.includes('/api/v1/accountLimits')) {
      return respond({
        code: 0,
        max_llp_percentage: 0,
        max_llp_amount: '0',
        user_tier: 'STANDARD',
        can_create_public_pool: false,
        current_maker_fee_tick: 100,
        current_taker_fee_tick: 280,
        leased_lit: '0',
        effective_lit_stakes: '0',
      })
    }
    if (u.includes('/api/v1/accountActiveOrders')) {
      return respond({ code: 0, next_cursor: '', orders: [] })
    }
    if (u.includes('/api/v1/deposit/history')) {
      return respond({
        code: 0,
        deposits: [
          {
            id: 'd1',
            asset_id: 3,
            amount: '100',
            timestamp: 1700000000000,
            status: 'completed',
            l1_tx_hash: '0xabc',
          },
        ],
      })
    }
    if (u.includes('/api/v1/withdraw/history')) {
      return respond({ code: 0, withdraws: [] })
    }
    if (u.includes('/api/v1/positionFunding')) {
      return respond({ code: 0, position_fundings: [] })
    }
    if (u.includes('/api/v1/trades')) {
      return respond(TRADES_RESPONSE)
    }
    if (u.includes('/api/v1/liquidations')) {
      return respond({ code: 0, liquidations: [] })
    }
    if (u.includes('/api/v1/transfer/history')) {
      return respond({ code: 0, transfers: [] })
    }
    if (u.includes('/api/v1/funding-rates')) {
      return respond({
        code: 0,
        funding_rates: [
          { market_id: 0, exchange: 'lighter', symbol: 'BTC', rate: 0.0001 },
        ],
      })
    }
    if (u.includes('/api/v1/tokenlist')) {
      return respond({
        code: 0,
        tokens: [
          {
            symbol: 'BTC',
            name: 'Bitcoin',
            logo: 'btc',
            logo_extension: 'svg',
            market: 'PERPS',
          },
        ],
      })
    }
    throw new Error(`Unhandled URL in test: ${u}`)
  })
  vi.stubGlobal('fetch', fetchMock)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

describe('LighterProvider — `type` field', () => {
  it('reports `lighter` as the provider key', () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    expect(provider.type).toBe('lighter')
  })
})

describe('LighterProvider — provider-owned credential stores', () => {
  it('persists the mainnet API key under the un-namespaced storage key', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.getAccount({ address: ADDRESS })

    // The instance read its own store: the seeded key authorised a token create.
    expect(recorded.some((r) => r.url.includes('/api/v1/tokens/create'))).toBe(
      true
    )
  })

  it('discards a Robinhood record left in the legacy mainnet slot', async () => {
    const storage = createMemoryStorage()
    // What a build from between the RH instance and the storage namespace
    // wrote: Robinhood key material under the slot mainnet reads.
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify({ ...RH_STORED_API_KEY, accountIndex: 4242 })
    )
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toBeDefined()

    // No token is created off foreign key material, and the foreign account
    // index never reaches the venue.
    expect(recorded.some((r) => r.url.includes('/api/v1/tokens/create'))).toBe(
      false
    )
    expect(recorded.some((r) => r.url.includes('4242'))).toBe(false)
    // The poisoned slot is evicted, so the next prepareAccount registers fresh.
    await expect(
      storage.get(apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS))
    ).resolves.toBeNull()
  })

  it('namespaces the RH instance key store away from mainnet on a shared adapter', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_RH_PROVIDER_KEY, ADDRESS),
      JSON.stringify(RH_STORED_API_KEY)
    )
    const mainnet = lighterProvider({ storage })
    mainnet.bind(STUB_CLIENT)

    await mainnet.getAccount({ address: ADDRESS })

    // Only the RH namespace holds a key, so mainnet finds none and degrades.
    expect(recorded.some((r) => r.url.includes('/api/v1/tokens/create'))).toBe(
      false
    )
    await expect(
      storage.get(apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS))
    ).resolves.toBeNull()
  })

  it('does not expose signer, key-store or WASM injection seams', () => {
    // A stray injected dependency would be silently ignored, so the contract is
    // the option surface itself: only consumer-level overrides are accepted.
    const optionKeys: (keyof LighterProviderOptions)[] = [
      'storage',
      'restUrl',
      'tokenRenewBufferSeconds',
    ]
    const options: LighterProviderOptions = Object.fromEntries(
      optionKeys.map((key) => [key, undefined])
    )
    expect(Object.keys(options).sort()).toEqual([...optionKeys].sort())
  })
})

describe('LighterProvider — order formatting and liquidation surface', () => {
  const btcMarket = {
    ...MARKETS_RESPONSE.markets[0],
    priceDecimals: 1,
    maintenanceMarginRate: '0.012',
  }

  it('snaps prices and sizes against the Lighter decimal budgets', () => {
    const provider = lighterProvider()
    expect(provider.snapOrderPrice(btcMarket, '50000.25')).toBe('50000.3')
    expect(provider.snapOrderSize(btcMarket, '0.123456')).toBe('0.1234')
  })

  describe('safeSnapOrderPrice', () => {
    const client = () =>
      createPerpsClient({
        integrator: 'test',
        apiKey: 'k',
        providers: [lighterProvider()],
      })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    it('snaps an off-grid price', () => {
      expect(safeSnapOrderPrice(client(), btcMarket, '50000.25')).toBe(
        '50000.3'
      )
    })

    it('gives undefined for a market without priceDecimals and warns once', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { priceDecimals: _, ...noTickMarket } = btcMarket
      const sdk = client()

      expect(safeSnapOrderPrice(sdk, noTickMarket, '50000.25')).toBeUndefined()
      expect(safeSnapOrderPrice(sdk, noTickMarket, '50000.35')).toBeUndefined()
      expect(warn).toHaveBeenCalledTimes(1)
    })
  })

  it('estimates liquidation from the market maintenanceMarginRate', () => {
    const provider = lighterProvider()
    // entry * (1 - 1/leverage) / (1 - mmr) = 50000 * 0.9 / 0.988
    const liq = provider.estimateLiquidationPrice(btcMarket, {
      entryPrice: '50000',
      leverage: '10',
      isLong: true,
      marginMode: MarginMode.ISOLATED,
    })
    expect(liq).toBe('45546.5587044534412955465587044534412955465587')
  })

  it('gives no liquidation estimate for a cross order', () => {
    expect(
      lighterProvider().estimateLiquidationPrice(btcMarket, {
        entryPrice: '50000',
        leverage: '10',
        isLong: true,
        marginMode: MarginMode.CROSS,
      })
    ).toBeUndefined()
  })

  describe('with an open position', () => {
    const row = (overrides: Partial<LtAccountPosition>): LtAccountPosition => ({
      market_id: 1,
      symbol: 'BTC',
      initial_margin_fraction: '10.00',
      open_order_count: 0,
      pending_order_count: 0,
      position_tied_order_count: 0,
      sign: 1,
      position: '1.00000',
      avg_entry_price: '90000.0',
      position_value: '100000.000000',
      unrealized_pnl: '10000.000000',
      realized_pnl: '0.000000',
      liquidation_price: '81970.0',
      total_funding_paid_out: '0',
      margin_mode: LT_MARGIN_MODE_ISOLATED,
      allocated_margin: '9000.000000',
      total_discount: '0',
      ...overrides,
    })
    const estimate = (position: LtAccountPosition, isLong = true) =>
      lighterProvider().estimateLiquidationPrice(btcMarket, {
        entryPrice: '100000',
        leverage: '10',
        isLong,
        marginMode: MarginMode.ISOLATED,
        size: '1',
        position: mapPosition(position, btcMarket),
      })

    it('blends an isolated add with allocated_margin as the collateral', () => {
      // allocated_margin excludes the unrealized PnL
      // equity at 100000 = 9000 + 1 × (100000 − 90000) + 100000 ÷ 10 = 29000
      // margin available = 29000 − 0.012 × 2 × 100000 = 26600, per unit 13300
      // liq = 100000 − 13300 / 0.988
      expect(estimate(row({}))).toBe(
        '86538.4615384615384615384615384615384615384615'
      )
    })

    it('gives no estimate for a cross position', () => {
      expect(
        estimate(
          row({ margin_mode: LT_MARGIN_MODE_CROSS, allocated_margin: '0' })
        )
      ).toBeUndefined()
    })

    it('gives no estimate for an order against the side of the position', () => {
      expect(estimate(row({}), false)).toBeUndefined()
    })
  })
})

describe('LighterProvider — auth token plumbing', () => {
  // A fee-tier fetch failure must NOT be coerced into a fabricated 0%/0% fee
  // tier — that shows a trader fake fees. The error has to surface.
  it('propagates an accountLimits fetch error instead of masking it as a 0% fee tier', async () => {
    overrideFetch((url) =>
      url.includes('/api/v1/accountLimits')
        ? new Response('boom', { status: 500 })
        : undefined
    )
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    await seedReadOnlyToken(storage, 'caller-token')
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)
    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow()
  })

  it('creates a read-only token on first use and forwards it (never the read-write token) on auth-gated reads', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.getAccount({ address: ADDRESS })

    // Standard (read-write) token is signed exactly once — only to authorise
    // the read-only token creation, never to authenticate the read itself.
    expect(wasm.authTokenCalls).toBe(1)
    const createCall = recorded.find((r) =>
      r.url.includes('/api/v1/tokens/create')
    )
    expect(new Headers(createCall?.init?.headers).get('authorization')).toMatch(
      /^std-\d+$/
    )
    expect(formField(createCall?.init, 'account_index')).toBe(
      String(STORED_API_KEY.accountIndex)
    )
    const limitsCall = recorded.find((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(authHeader(limitsCall)).toBe('ro-readonly-lighter')
  })

  it('reports the stored read-only token under the stored key account index', async () => {
    const storage = createMemoryStorage()
    const storedKey = { ...STORED_API_KEY, accountIndex: 4242 }
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(storedKey)
    )
    await storage.set(
      `lifi:perps:lighter:rotoken:${ADDRESS}:${storedKey.accountIndex}`,
      JSON.stringify({
        token: 'ro-seeded',
        expiry: Math.floor(Date.now() / 1000) + 30 * 86_400,
        scope: 'all',
        accountIndex: storedKey.accountIndex,
        tokenId: 7,
      })
    )
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(recorded.some((r) => r.url.includes('/api/v1/tokens/create'))).toBe(
      false
    )
    expect(account.config).toMatchObject({ readOnlyTokenApproved: true })
  })

  it('creates the read-only token at most once and reuses it across reads', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.getAccount({ address: ADDRESS })
    await provider.getAccount({ address: ADDRESS })

    // tokens/create hit exactly once across both reads; the second read reuses
    // the persisted token and so never re-signs a standard token either.
    expect(
      recorded.filter((r) => r.url.includes('/api/v1/tokens/create'))
    ).toHaveLength(1)
    expect(wasm.authTokenCalls).toBe(1)
    const limitsCalls = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(limitsCalls).toHaveLength(2)
    for (const call of limitsCalls) {
      expect(authHeader(call)).toBe('ro-readonly-lighter')
    }
  })

  it('skips on-demand creating when no API key is registered for the address', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    // No API key → falls back to the unauthenticated degrade path (zero fee tier).
    expect(account.feeTier).toEqual({ maker: '0', taker: '0' })
    // `account_trading_mode` from DetailedAccount is threaded into the config.
    expect(account.config).toMatchObject({ accountTradingMode: 1 })
    expect(wasm.authTokenCalls).toBe(0)
    expect(recorded.some((r) => r.url.includes('/api/v1/tokens/create'))).toBe(
      false
    )
  })

  // Lighter marks `account_trading_mode` `omitempty` on DetailedAccount, so a
  // Classic/Simple account drops the key; `LighterAccountConfig` types the
  // member a required `number`.
  it('defaults accountTradingMode to Classic/Simple when the account omits account_trading_mode', async () => {
    const { account_trading_mode, ...accountWithoutMode } =
      ACCOUNT_PAYLOAD.accounts[0]
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({ ...ACCOUNT_PAYLOAD, accounts: [accountWithoutMode] })
        : undefined
    )
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({
      accountTradingMode: LT_ACCOUNT_TRADING_MODE_SIMPLE,
      pooledCollateral: false,
    })
  })
})

describe('LighterProvider — pooled collateral', () => {
  it.each([
    ['lighter', LT_ACCOUNT_TRADING_MODE_UNIFIED, true, lighterProvider],
    ['lighter', LT_ACCOUNT_TRADING_MODE_SIMPLE, false, lighterProvider],
    ['lighter-rh', LT_ACCOUNT_TRADING_MODE_UNIFIED, true, lighterRhProvider],
    ['lighter-rh', LT_ACCOUNT_TRADING_MODE_SIMPLE, false, lighterRhProvider],
  ])('%s reports account_trading_mode %i as pooledCollateral %s', async (_key, mode, pooled, create) => {
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [
              { ...ACCOUNT_PAYLOAD.accounts[0], account_trading_mode: mode },
            ],
          })
        : undefined
    )
    const provider = create({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ pooledCollateral: pooled })
  })
})

describe('LighterProvider — account tier', () => {
  /** The Lighter arm of the account config, narrowed by its discriminant. */
  const lighterConfigOf = (config: AccountConfig): LighterAccountConfig => {
    if (config.provider !== 'lighter') {
      throw new Error(`expected the lighter config arm, got ${config.provider}`)
    }
    return config
  }

  const USER_TIER_CODE: Readonly<Record<string, string>> = {
    standard: 'STD',
    plus: 'PLS',
    premium: 'PRM',
  }

  const limitsWith = (userTierName: string): Response =>
    respond({
      code: 0,
      max_llp_percentage: 0,
      max_llp_amount: '0',
      user_tier: USER_TIER_CODE[userTierName] ?? userTierName,
      user_tier_name: userTierName,
      can_create_public_pool: false,
      current_maker_fee_tick: 50,
      current_taker_fee_tick: 50,
      leased_lit: '0',
      effective_lit_stakes: '0',
    })

  it.each([
    ['lighter', '0'],
    [SPOT_CATEGORY_ID, '2048'],
  ])('returns the account fee tier for a %s market', async (categoryId, marketId) => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId, categoryId },
      })
    ).resolves.toEqual({ maker: '0.0001', taker: '0.00028' })
  })

  it('returns the zero account tier when no read credential exists', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: '0', categoryId: 'lighter' },
      })
    ).resolves.toEqual({ maker: '0', taker: '0' })
  })

  it.each([
    'plus',
    'standard',
  ])('carries the accountLimits tier string "%s" into the account config', async (tier) => {
    overrideFetch((url) =>
      url.includes('/api/v1/accountLimits') ? limitsWith(tier) : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountLimits'))
    ).toBeDefined()
    expect(lighterConfigOf(account.config).userTierName).toBe(tier)
  })

  it('leaves the tier string absent when accountLimits omits it', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountLimits'))
    ).toBeDefined()
    expect(lighterConfigOf(account.config).userTierName).toBeUndefined()
  })

  it.each([
    ['a sub-micro', 0.35, '0.00000035'],
    ['a 1e21', 1e27, '1000000000000000000000'],
  ])('spells %s fee tier from the fee tick without an exponent', async (_label, tick, fee) => {
    overrideFetch((url) =>
      url.includes('/api/v1/accountLimits')
        ? respond({
            code: 0,
            user_tier: 'STD',
            current_maker_fee_tick: tick,
            current_taker_fee_tick: tick,
          })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    const { feeTier } = await provider.getAccount({ address: ADDRESS })
    expect(feeTier).toEqual({ maker: fee, taker: fee })
    expect(isDecimalString(feeTier.maker)).toBe(true)
    expect(isDecimalString(feeTier.taker)).toBe(true)
  })

  it.each([
    [
      'a non-numeric',
      { current_maker_fee_tick: 'abc', current_taker_fee_tick: 'abc' },
    ],
    ['an absent', {}],
  ])('rejects getAccount with ValidationError on %s fee tick', async (_label, ticks) => {
    overrideFetch((url) =>
      url.includes('/api/v1/accountLimits')
        ? respond({ code: 0, user_tier: 'STD', ...ticks })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('leaves the tier string absent on the unauthenticated read', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountLimits'))
    ).toBeUndefined()
    expect(lighterConfigOf(account.config).userTierName).toBeUndefined()
  })
})

describe('LighterProvider — referralPresent', () => {
  const APPLIED_CODE = 'TEST-REF-CODE'

  const stubProvidersMetadata = (providerKeys: string[]): void => {
    overrideFetch((url) =>
      url.includes('backend.test/v1/perps/providers')
        ? respond({
            providers: providerKeys.map((key) => ({
              ...PROVIDERS_RESPONSE.providers[0],
              key,
            })),
          })
        : undefined
    )
  }

  it('uses the referral marker persisted by SET_REFERRAL without an authenticated referral read', async () => {
    stubProvidersMetadata(['lighter'])
    const storage = await storageWithApiKey({
      ...STORED_API_KEY,
      appliedReferralCode: APPLIED_CODE,
    })
    await seedReadOnlyToken(storage, 'ref-token')
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ referralPresent: true })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/referral/userReferrals'))
    ).toBeUndefined()
  })

  it('is true when the persisted marker names a foreign referral code', async () => {
    stubProvidersMetadata(['lighter'])
    const storage = await storageWithApiKey({
      ...STORED_API_KEY,
      appliedReferralCode: 'SOMEONE-ELSE',
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ referralPresent: true })
  })

  it('is false when the key record has no persisted referral marker', async () => {
    stubProvidersMetadata(['lighter'])
    const provider = lighterProvider({ storage: await storageWithApiKey() })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ referralPresent: false })
  })

  it('selects the persisted referral marker by provider instance', async () => {
    stubProvidersMetadata(['lighter', LIGHTER_RH_PROVIDER_KEY])
    const storage = await storageWithApiKey({
      ...RH_STORED_API_KEY,
      appliedReferralCode: APPLIED_CODE,
    })
    const provider = lighterRhProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ referralPresent: true })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/referral/userReferrals'))
    ).toBeUndefined()
  })
})

const accountWithAssets = (assets: unknown[]) => ({
  ...ACCOUNT_PAYLOAD,
  accounts: [{ ...SIMPLE_ACCOUNT, assets }],
})

const stubAccount = (assets: unknown[]) => {
  const payload = accountWithAssets(assets)
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(payload)
      }
      if (u.includes('/api/v1/apikeys')) {
        return respond(APIKEYS_EMPTY)
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })
  )
}

describe('LighterProvider — assetCollateral projection', () => {
  it("decodes each held asset's margin_mode into an enabled flag", async () => {
    stubAccount([
      {
        symbol: 'BTC',
        asset_id: 0,
        balance: '1',
        locked_balance: '0',
        margin_balance: '0',
        multiplier: '1.000000000000000000',
        margin_mode: 'enabled',
      },
      {
        symbol: 'USDC',
        asset_id: 3,
        balance: '5',
        locked_balance: '0',
        margin_balance: '0',
        multiplier: '1.000000000000000000',
        margin_mode: 'disabled',
      },
    ])
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      provider: 'lighter',
      assetCollateral: [
        { assetId: '0', enabled: true },
        { assetId: '3', enabled: false },
      ],
    })
  })

  it('omits assets whose margin_mode Lighter does not surface', async () => {
    stubAccount([
      {
        symbol: 'BTC',
        asset_id: 0,
        balance: '1',
        locked_balance: '0',
        margin_balance: '0',
        multiplier: '1.000000000000000000',
        margin_mode: 'enabled',
      },
      {
        symbol: 'ETH',
        asset_id: 5,
        balance: '2',
        locked_balance: '0',
        margin_balance: '0',
        multiplier: '1.000000000000000000',
      },
    ])
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      assetCollateral: [{ assetId: '0', enabled: true }],
    })
  })
})

describe('LighterProvider — spot transferable', () => {
  const heldUsdc = (balance: string, lockedBalance: string) => ({
    symbol: 'USDC',
    asset_id: 3,
    balance,
    locked_balance: lockedBalance,
    margin_balance: '0',
    multiplier: '1.000000000000000000',
    margin_mode: 'enabled',
  })

  it.each([
    ['a partial lock', '27.69', '5', '22.69'],
    ['a full lock', '5303.615000', '5303.615000', '0'],
    ['no lock', '27.69', '0', '27.69'],
    ['a lock above the balance', '27.69', '30', '0'],
  ])('releases balance minus locked_balance for %s', async (_case, balance, lockedBalance, expected) => {
    stubAccount([heldUsdc(balance, lockedBalance)])
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      account.balances.map((b) => [b.categoryId, b.units, b.transferable])
    ).toEqual([['spot', balance, expected]])
  })
})

describe('LighterProvider — getWithdrawableBalances', () => {
  // `assets` captured verbatim from live
  // `GET https://mainnet.zklighter.elliot.ai/api/v1/account?by=index&value=12`.
  const LIVE_ASSETS = [
    {
      symbol: 'ETH',
      asset_id: 1,
      balance: '0.00609091',
      locked_balance: '0.00000000',
      margin_mode: 'disabled',
      margin_balance: '0.00000000',
      multiplier: '1.000000000000000000',
    },
    {
      symbol: 'USDC',
      asset_id: 3,
      balance: '10.988600',
      locked_balance: '0.000000',
      margin_mode: 'disabled',
      margin_balance: '11.009697536',
      multiplier: '1.000000000000000000',
    },
  ]

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_RESPONSE)
        }
        if (u.includes('/api/v1/account?')) {
          return respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [{ ...ACCOUNT_PAYLOAD.accounts[0], assets: LIVE_ASSETS }],
          })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  it('reports one row per funded (asset, category) pair', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([
      {
        assetId: '1',
        categoryId: SPOT_CATEGORY_ID,
        available: '0.00609091',
        max: '0.00609091',
      },
      {
        assetId: '3',
        categoryId: SPOT_CATEGORY_ID,
        available: '10.9886',
        max: '10.9886',
      },
      {
        assetId: '3',
        categoryId: 'lighter',
        available: '11.009697536',
        max: '11.009697536',
      },
    ])
  })

  // Account 7684, captured live: open positions hold part of the margin.
  const OPEN_POSITIONS_USDC = {
    symbol: 'USDC',
    asset_id: 3,
    balance: '103.00085138124',
    locked_balance: '0.000000',
    margin_mode: 'disabled',
    margin_balance: '388482.377119189308',
    multiplier: '1.000000000000000000',
  }

  const stubAccount = (fields: Record<string, unknown>) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_RESPONSE)
        }
        if (u.includes('/api/v1/account?')) {
          return respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [{ ...ACCOUNT_PAYLOAD.accounts[0], ...fields }],
          })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  }

  it('caps the settlement perps row at the account available_balance', async () => {
    stubAccount({
      available_balance: '364310.903135',
      assets: [OPEN_POSITIONS_USDC],
    })
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([
      {
        assetId: '3',
        categoryId: SPOT_CATEGORY_ID,
        available: '103.00085138124',
        max: '103.00085138124',
      },
      {
        assetId: '3',
        categoryId: 'lighter',
        available: '364310.903135',
        max: '364310.903135',
      },
    ])
  })

  it('drops the settlement perps row when available_balance is zero', async () => {
    stubAccount({
      available_balance: '0.000000',
      assets: [OPEN_POSITIONS_USDC],
    })
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([
      {
        assetId: '3',
        categoryId: SPOT_CATEGORY_ID,
        available: '103.00085138124',
        max: '103.00085138124',
      },
    ])
  })

  it('throws when the account body carries no available_balance', async () => {
    stubAccount({ available_balance: undefined, assets: [OPEN_POSITIONS_USDC] })
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: expect.stringContaining('available_balance'),
    })
  })
})

describe('LighterProvider — getWithdrawalTypes', () => {
  // Shapes from the Lighter OpenAPI `RespGetFastwithdrawalInfo` and
  // `TransferFeeInfo` schemas; limits and fee are L2 6-decimal integers.
  const FAST_INFO = {
    code: 200,
    to_account_index: 7,
    withdraw_limit: '25000000',
    max_withdrawal_amount: '40000000',
  }
  const FEE_INFO = { code: 200, transfer_fee_usdc: 3_000_000 }
  const FUNDED_ACCOUNT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        available_balance: '100',
        assets: [
          {
            symbol: 'USDC',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '60',
            margin_mode: 'disabled',
          },
          {
            symbol: 'BTC',
            asset_id: 0,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
            margin_mode: 'enabled',
          },
        ],
      },
    ],
  }
  const STANDARD = { mode: 'standard' }
  const standardOnly = (categoryId: string, assetId: string, max: string) => ({
    source: { categoryId, asset: { id: assetId } },
    options: [
      { type: WithdrawalType.STANDARD, max, withdrawalOptions: STANDARD },
    ],
  })

  const stubFast = (
    info: unknown = FAST_INFO,
    fee: unknown = FEE_INFO,
    account: unknown = FUNDED_ACCOUNT
  ) =>
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        return respond(account)
      }
      if (url.includes('/api/v1/fastwithdraw/info')) {
        return info instanceof Response ? info : respond(info)
      }
      if (url.includes('/api/v1/transferFeeInfo')) {
        return respond(fee)
      }
      return undefined
    })

  const withdrawalTypes = async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('ro-seeded'),
    })
    provider.bind(STUB_CLIENT)
    return provider.getWithdrawalTypes!({ address: ADDRESS })
  }

  const fastInfoCalls = () =>
    recorded.filter((r) => r.url.includes('/api/v1/fastwithdraw/info'))

  it('offers FAST on the collateral perps row, capped at the lower venue limit', async () => {
    stubFast()

    await expect(withdrawalTypes()).resolves.toEqual([
      standardOnly(SPOT_CATEGORY_ID, '3', '10'),
      {
        source: { categoryId: 'lighter', asset: { id: '3' } },
        options: [
          {
            type: WithdrawalType.STANDARD,
            max: '60',
            withdrawalOptions: STANDARD,
          },
          {
            type: WithdrawalType.FAST,
            max: '25',
            withdrawalOptions: {
              mode: 'fast',
              toAccountIndex: 7,
              fee: 3_000_000,
            },
          },
        ],
      },
      standardOnly(SPOT_CATEGORY_ID, '0', '2'),
    ])
  })

  it('reads the fee for the transfer from the account to the operator account', async () => {
    stubFast()

    await withdrawalTypes()

    const [info] = fastInfoCalls()
    expect(new URL(info.url).searchParams.get('account_index')).toBe('42')
    expect(authHeader(info)).toBe('ro-seeded')
    const fee = recorded.find((r) => r.url.includes('/api/v1/transferFeeInfo'))
    const query = new URL(fee!.url).searchParams
    expect(query.get('account_index')).toBe('42')
    expect(query.get('to_account_index')).toBe('7')
  })

  it('caps FAST at the row max when the venue limits are higher', async () => {
    stubFast({
      ...FAST_INFO,
      withdraw_limit: '900000000',
      max_withdrawal_amount: '800000000',
    })

    const rows = await withdrawalTypes()

    expect(rows![1].options[1]).toMatchObject({
      type: WithdrawalType.FAST,
      max: '60',
    })
  })

  it.each([
    [
      'a code other than 200 on /fastwithdraw/info',
      { ...FAST_INFO, code: 0 },
      FEE_INFO,
    ],
    [
      'an error code on /fastwithdraw/info',
      { code: 21500, message: 'unavailable' },
      FEE_INFO,
    ],
    ['to_account_index 0', { ...FAST_INFO, to_account_index: 0 }, FEE_INFO],
    [
      'a code other than 200 on /transferFeeInfo',
      FAST_INFO,
      { ...FEE_INFO, code: 0 },
    ],
    [
      'a failed /fastwithdraw/info read',
      new Response('boom', { status: 500 }),
      FEE_INFO,
    ],
  ])('offers STANDARD only for %s', async (_case, info, fee) => {
    stubFast(info, fee)

    await expect(withdrawalTypes()).resolves.toEqual([
      standardOnly(SPOT_CATEGORY_ID, '3', '10'),
      standardOnly('lighter', '3', '60'),
      standardOnly(SPOT_CATEGORY_ID, '0', '2'),
    ])
  })

  it('offers STANDARD only and reads no fast-withdraw terms without an API key', async () => {
    stubFast()
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getWithdrawalTypes!({ address: ADDRESS })
    ).resolves.toEqual([
      standardOnly(SPOT_CATEGORY_ID, '3', '10'),
      standardOnly('lighter', '3', '60'),
      standardOnly(SPOT_CATEGORY_ID, '0', '2'),
    ])
    expect(fastInfoCalls()).toHaveLength(0)
  })

  it('retries /fastwithdraw/info with the standard token when the read-only token is rejected', async () => {
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/account?')) {
        return respond(FUNDED_ACCOUNT)
      }
      if (url.includes('/api/v1/fastwithdraw/info')) {
        return sentToken(init)?.startsWith('ro-')
          ? respond({ code: 20013, message: 'invalid auth string' })
          : respond(FAST_INFO)
      }
      if (url.includes('/api/v1/transferFeeInfo')) {
        return respond(FEE_INFO)
      }
      return undefined
    })

    const rows = await withdrawalTypes()

    expect(rows![1].options.map((o) => o.type)).toEqual([
      WithdrawalType.STANDARD,
      WithdrawalType.FAST,
    ])
    const calls = fastInfoCalls()
    expect(calls).toHaveLength(2)
    expect(authHeader(calls[1])).toMatch(/^std-\d+$/)
  })

  it('offers FAST on the Robinhood instance under its own perps category', async () => {
    stubFast()
    const provider = lighterRhProvider({
      storage: await storageWithReadOnlyToken('ro-seeded', RH_STORED_API_KEY),
    })
    provider.bind(STUB_CLIENT)

    const rows = await provider.getWithdrawalTypes!({ address: ADDRESS })

    expect(rows![1]).toMatchObject({
      source: { categoryId: LIGHTER_RH_PROVIDER_KEY, asset: { id: '3' } },
      options: [
        { type: WithdrawalType.STANDARD, max: '60' },
        { type: WithdrawalType.FAST, max: '25' },
      ],
    })
  })
})

describe('LighterProvider — getAccount balance asset identity', () => {
  const USDC_LOGO = 'https://cdn.test/usdc.png'
  const BTC_LOGO = 'https://cdn.test/btc.png'

  const PROVIDERS_WITH_LOGO = {
    providers: [
      {
        key: 'lighter',
        categories: [
          {
            id: 'lighter',
            quoteAsset: {
              providerId: 'lighter',
              id: 'USDC',
              displaySymbol: 'USDC',
              logoURI: USDC_LOGO,
            },
          },
          { id: 'spot', quoteAsset: null },
        ],
      },
    ],
  }

  const ASSETS_WITH_LOGO = {
    assets: [
      {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: USDC_LOGO,
      },
      {
        providerId: 'lighter',
        id: '0',
        displaySymbol: 'BTC',
        logoURI: BTC_LOGO,
      },
    ],
  }

  const ACCOUNT_WITH_SPOT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        cross_asset_value: '450',
        assets: [
          {
            symbol: 'USDC',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '60',
            margin_mode: 'disabled',
          },
          {
            symbol: 'BTC',
            asset_id: 0,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
            margin_mode: 'enabled',
          },
        ],
      },
    ],
  }

  let accountPayload = ACCOUNT_WITH_SPOT

  beforeEach(() => {
    accountPayload = ACCOUNT_WITH_SPOT
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/marketsContext')) {
          return respond(MARKETS_CONTEXT_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond(MARKETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/assets')) {
          return respond(ASSETS_WITH_LOGO)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_WITH_LOGO)
        }
        if (u.includes('/api/v1/account?')) {
          return respond(accountPayload)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond(APIKEYS_EMPTY)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  it('resolves the collateral (USDC) asset from the provider category metadata, carrying its logoURI', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toHaveLength(1)
    expect(account.collateralBalances[0].asset).toMatchObject({
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: USDC_LOGO,
    })
    expect(account.collateralBalances[0].price).toBe('1')
  })

  it('reports the perps-route margin_balance, not the free margin, when available_balance is positive', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    // available_balance is 100 in the fixture; margin_balance is 60.
    expect(account.collateralBalances[0].units).toBe('60')
    expect(account.collateralBalances[0].valueUsd).toBe('60')
    expect(account.collateralBalances[0].transferable).toBe('60')
  })

  it('caps the settlement row transferable at a smaller available_balance, in fixed-point notation', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          available_balance: '0.0000001',
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances[0]).toMatchObject({
      units: '60',
      transferable: '0.0000001',
    })
  })

  it('rejects a malformed available_balance', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          available_balance: 'not-a-decimal',
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /available_balance/
    )
  })

  it.each([
    '',
    'n/a',
  ])('rejects a malformed margin_balance (%j)', async (marginBalance) => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              ...ACCOUNT_WITH_SPOT.accounts[0].assets[0],
              margin_balance: marginBalance,
            },
            ACCOUNT_WITH_SPOT.accounts[0].assets[1],
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /margin_balance/
    )
  })

  it('resolves spot balance assets from the backend asset registry by asset_id, carrying their logoURI', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    const usdc = account.balances.find((b) => b.asset.displaySymbol === 'USDC')
    const btc = account.balances.find((b) => b.asset.displaySymbol === 'BTC')
    expect(usdc?.asset.logoURI).toBe(USDC_LOGO)
    expect(btc?.asset.logoURI).toBe(BTC_LOGO)
    // USDC spot is valued 1:1; BTC has no spot market, so it stays unpriced.
    expect(usdc?.units).toBe('10')
    expect(usdc?.valueUsd).toBe('10')
    expect(usdc?.price).toBe('1')
    expect(btc?.units).toBe('2')
    expect(btc?.valueUsd).toBe('0')
    expect(btc?.price).toBeUndefined()
  })

  it.each([
    '0',
    '-20',
  ])('keeps the margin_balance row when available_balance is %s', async (available) => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          available_balance: available,
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(
      account.collateralBalances.map(({ units, transferable }) => ({
        units,
        transferable,
      }))
    ).toEqual([{ units: '60', transferable: '0' }])
  })

  it('spells transferable in plain notation for a sub-micro spot holding', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              ...ACCOUNT_WITH_SPOT.accounts[0].assets[0],
              balance: '5e-7',
              locked_balance: '2e-7',
              margin_balance: '0',
            },
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(
      account.balances.map(({ units, transferable }) => ({
        units,
        transferable,
      }))
    ).toEqual([{ units: '0.0000005', transferable: '0.0000003' }])
  })

  it('omits a collateral row for an asset whose margin_balance is zero', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              ...ACCOUNT_WITH_SPOT.accounts[0].assets[0],
              margin_balance: '0.000000',
            },
            ACCOUNT_WITH_SPOT.accounts[0].assets[1],
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toEqual([])
  })

  it('reports the margin of an account whose open position uses all the free margin', async () => {
    // `assets` and balance fields captured from live
    // `GET https://mainnet.zklighter.elliot.ai/api/v1/account?by=l1_address&value=0x86DBd094BC7436BD106C53a6a137Ab0Ab810A6A9`.
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          available_balance: '0.000000',
          collateral: '8.227924',
          total_asset_value: '7.146448',
          cross_initial_margin_requirement: '10.997579',
          assets: [
            {
              symbol: 'USDC',
              asset_id: 3,
              balance: '0.000000',
              locked_balance: '0.000000',
              margin_mode: 'enabled',
              margin_balance: '8.227924674749',
            },
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toEqual([
      {
        categoryId: 'lighter',
        asset: {
          providerId: 'lighter',
          id: 'USDC',
          displaySymbol: 'USDC',
          logoURI: USDC_LOGO,
        },
        units: '8.227924674749',
        valueUsd: '8.227924674749',
        price: '1',
        transferable: '0',
      },
    ])
    expect(account.balances).toEqual([])
    expect(account.config).toMatchObject({ availableBalance: '0.000000' })
  })

  it('omits zero-unit spot holdings', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            { ...ACCOUNT_WITH_SPOT.accounts[0].assets[0], balance: '0' },
            ACCOUNT_WITH_SPOT.accounts[0].assets[1],
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(
      account.balances.map((balance) => balance.asset.displaySymbol)
    ).toEqual(['BTC'])
  })
})

describe('LighterProvider — getAccount spot balance pricing', () => {
  const ETH_USDC_SPOT_MARKET = {
    providerId: 'lighter',
    id: '2048',
    categoryId: 'spot',
    baseAsset: {
      providerId: 'lighter',
      id: '1',
      displaySymbol: 'ETH',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'lighter',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
    szDecimals: 4,
  }
  // An unparsable mark on the settlement asset's spot market: getAccount
  // rejects if the settlement asset is ever requested for pricing.
  const USDC_SPOT_MARKET = {
    ...ETH_USDC_SPOT_MARKET,
    id: '2049',
    baseAsset: {
      providerId: 'lighter',
      id: '3',
      displaySymbol: 'USDC',
      logoURI: '',
    },
  }
  // An unparsable mark on a spot market the account holds zero of.
  const LINK_SPOT_MARKET = {
    ...ETH_USDC_SPOT_MARKET,
    id: '2050',
    baseAsset: {
      providerId: 'lighter',
      id: '5',
      displaySymbol: 'LINK',
      logoURI: '',
    },
  }
  const MARKETS_WITH_SPOT = {
    markets: [
      ...MARKETS_RESPONSE.markets,
      ETH_USDC_SPOT_MARKET,
      USDC_SPOT_MARKET,
      LINK_SPOT_MARKET,
    ],
  }
  // The perps BTC market '0' has baseAsset id '0', the same string as the BTC
  // spot asset_id, so a price it carries must not reach the BTC spot row.
  const CONTEXT: PricesResponse = {
    prices: [
      {
        provider: 'lighter',
        marketId: '2048',
        midPrice: '2714.1',
        markPrice: '2714.1',
      },
      {
        provider: 'lighter',
        marketId: '2049',
        midPrice: 'n/a',
        markPrice: 'n/a',
      },
      {
        provider: 'lighter',
        marketId: '2050',
        midPrice: 'n/a',
        markPrice: 'n/a',
      },
      {
        provider: 'lighter',
        marketId: '0',
        midPrice: '50000',
        markPrice: '50000',
      },
    ],
  }
  const ACCOUNT_WITH_SPOT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        assets: [
          {
            symbol: 'USDC',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '0',
          },
          {
            symbol: 'ETH',
            asset_id: 1,
            balance: '0.3',
            locked_balance: '0',
            margin_balance: '0',
          },
          {
            symbol: 'BTC',
            asset_id: 0,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
          },
          {
            symbol: 'LINK',
            asset_id: 5,
            balance: '0',
            locked_balance: '0',
            margin_balance: '0',
          },
        ],
      },
    ],
  }

  let contextUrls: string[] = []

  beforeEach(() => {
    contextUrls = []
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        contextUrls.push(url)
        return respond(CONTEXT)
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_SPOT)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(ACCOUNT_WITH_SPOT)
      }
      return undefined
    })
  })

  const balanceOf = async (symbol: string) => {
    const provider = lighterProvider()
    provider.bind({
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient)
    const account = await provider.getAccount({ address: ADDRESS })
    return account.balances.find((b) => b.asset.displaySymbol === symbol)
  }

  it('prices a spot row from the mark of the spot market whose base asset is the row asset_id', async () => {
    const eth = await balanceOf('ETH')
    expect(eth?.price).toBe('2714.1')
    // 0.3 * 2714.1 is 814.2299999999999 in float math.
    expect(eth?.valueUsd).toBe('814.23')
  })

  it('leaves a spot asset unpriced when only a perps market shares its id', async () => {
    const btc = await balanceOf('BTC')
    expect(btc?.valueUsd).toBe('0')
    expect(btc?.price).toBeUndefined()
  })

  it('prices held spot rows when an unheld spot market carries an unparsable mark', async () => {
    const eth = await balanceOf('ETH')
    expect(eth?.price).toBe('2714.1')
    expect(await balanceOf('LINK')).toBeUndefined()
  })

  it('keeps the settlement row at a price of 1', async () => {
    const usdc = await balanceOf('USDC')
    expect(usdc?.price).toBe('1')
    expect(usdc?.valueUsd).toBe('10')
  })

  it('reads the market context for its own provider', async () => {
    await balanceOf('ETH')
    expect(contextUrls).toHaveLength(1)
    expect(new URL(contextUrls[0]).searchParams.get('provider')).toBe('lighter')
  })

  it('rejects the account read when the market context read fails', async () => {
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        return new Response('boom', { status: 500 })
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_SPOT)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(ACCOUNT_WITH_SPOT)
      }
      return undefined
    })
    await expect(balanceOf('ETH')).rejects.toBeInstanceOf(PerpsError)
  })

  it('rejects the account read when a margin-only asset has an unparsable spot mark', async () => {
    const LINK_MARGIN_ACCOUNT = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              symbol: 'LINK',
              asset_id: 5,
              balance: '0',
              locked_balance: '0',
              margin_balance: '4',
            },
          ],
        },
      ],
    }
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        return respond(CONTEXT)
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_SPOT)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(LINK_MARGIN_ACCOUNT)
      }
      return undefined
    })
    const provider = lighterProvider()
    provider.bind({
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient)

    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /markPrice/
    )
  })

  it('gives each asset with a margin_balance its own collateral row, priced like the spot rows', async () => {
    const MARGIN_ACCOUNT = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              symbol: 'USDC',
              asset_id: 3,
              balance: '0',
              locked_balance: '0',
              margin_balance: '25.5',
            },
            {
              symbol: 'ETH',
              asset_id: 1,
              balance: '0',
              locked_balance: '0',
              margin_balance: '0.3',
            },
            {
              symbol: 'BTC',
              asset_id: 0,
              balance: '0',
              locked_balance: '0',
              margin_balance: '2',
            },
          ],
        },
      ],
    }
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        return respond(CONTEXT)
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_SPOT)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(MARGIN_ACCOUNT)
      }
      return undefined
    })
    const provider = lighterProvider()
    provider.bind({
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(
      account.collateralBalances.map(
        ({ asset, units, valueUsd, price, transferable }) => ({
          id: asset.id,
          units,
          valueUsd,
          price,
          transferable,
        })
      )
    ).toEqual([
      {
        id: 'USDC',
        units: '25.5',
        valueUsd: '25.5',
        price: '1',
        transferable: '25.5',
      },
      {
        id: '1',
        units: '0.3',
        valueUsd: '814.23',
        price: '2714.1',
        transferable: '0',
      },
      {
        id: '0',
        units: '2',
        valueUsd: '0',
        price: undefined,
        transferable: '0',
      },
    ])
    expect(account.balances).toEqual([])
  })
})

describe('LighterProvider — deployment-aware collateral display', () => {
  // The RH deployment holds USDG in asset slot 3 — the slot mainnet holds USDC
  // in — alongside its equity tokens, so only the instance disambiguates them.
  const RH_ACCOUNT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        cross_asset_value: '450',
        assets: [
          {
            symbol: 'USDG',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '10',
            margin_mode: 'disabled',
          },
          {
            symbol: 'AAPL',
            asset_id: 4,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
            margin_mode: 'enabled',
          },
        ],
      },
    ],
  }

  // The backend serves no asset registry for this instance, so the spot
  // descriptors fall back to the account payload's own symbols.
  const stubFetch = (providersPayload: unknown) => {
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/assets')) {
        return respond({ assets: [] })
      }
      if (url.includes('backend.test/v1/perps/providers')) {
        return respond(providersPayload)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(RH_ACCOUNT)
      }
      return undefined
    })
  }

  /** Fresh client per call — the market/asset registries are cached per client. */
  const accountFrom = (provider: LighterPerpsProvider) => {
    provider.bind({
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient)
    return provider.getAccount({ address: ADDRESS })
  }

  it('falls back to the RH deployment collateral (USDG) when the backend has no RH category', async () => {
    stubFetch(PROVIDERS_RESPONSE)
    const account = await accountFrom(lighterRhProvider())
    expect(account.collateralBalances[0].asset).toEqual({
      providerId: LIGHTER_RH_PROVIDER_KEY,
      id: 'USDG',
      displaySymbol: 'USDG',
      logoURI: '',
    })
  })

  it('falls back to USDC for the mainnet instance', async () => {
    stubFetch({ providers: [] })
    const account = await accountFrom(lighterProvider())
    expect(account.collateralBalances[0].asset).toEqual({
      providerId: LIGHTER_PROVIDER_KEY,
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    })
  })

  it("values the RH deployment's own collateral 1:1 and leaves its equity tokens unpriced", async () => {
    stubFetch(PROVIDERS_RESPONSE)
    const account = await accountFrom(lighterRhProvider())
    expect(account.balances).toEqual([
      {
        categoryId: 'spot',
        asset: {
          providerId: LIGHTER_RH_PROVIDER_KEY,
          id: '3',
          displaySymbol: 'USDG',
          logoURI: '',
        },
        units: '10',
        valueUsd: '10',
        price: '1',
        transferable: '10',
      },
      {
        categoryId: 'spot',
        asset: {
          providerId: LIGHTER_RH_PROVIDER_KEY,
          id: '4',
          displaySymbol: 'AAPL',
          logoURI: '',
        },
        units: '2',
        valueUsd: '0',
        transferable: '2',
      },
    ])
  })
})

describe('LighterProvider — getAccount balance categoryId', () => {
  // The null-quote category id differs from SPOT_CATEGORY_ID, so the
  // spot assertion fails if getAccount reads the spot id from /providers.
  const PERPS_CATEGORY_ID = 'perps'
  const SPOT_CATEGORY_ID_FROM_METADATA = 'cash'
  const PROVIDERS_PERPS_CATEGORY = {
    providers: [
      {
        key: 'lighter',
        categories: [
          {
            id: PERPS_CATEGORY_ID,
            quoteAsset: {
              providerId: 'lighter',
              id: 'USDC',
              displaySymbol: 'USDC',
              logoURI: 'https://cdn.test/usdc-category.png',
            },
          },
          { id: SPOT_CATEGORY_ID_FROM_METADATA, quoteAsset: null },
        ],
      },
    ],
  }
  const ACCOUNT_WITH_SPOT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        assets: [
          {
            symbol: 'USDC',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '10',
          },
          {
            symbol: 'BTC',
            asset_id: 0,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
          },
        ],
      },
    ],
  }

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/marketsContext')) {
          return respond(MARKETS_CONTEXT_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond(MARKETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/assets')) {
          return respond(ASSETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_PERPS_CATEGORY)
        }
        if (u.includes('/api/v1/account?')) {
          return respond(ACCOUNT_WITH_SPOT)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond(APIKEYS_EMPTY)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  it('labels collateral with the fixed-quote category from /providers, not the provider key or markets', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toHaveLength(1)
    expect(account.collateralBalances[0].categoryId).toBe(PERPS_CATEGORY_ID)
    expect(account.collateralBalances[0].asset.logoURI).toBe(
      'https://cdn.test/usdc-category.png'
    )
  })

  it('labels spot token holdings with SPOT_CATEGORY_ID, not the null-quote category id from /providers', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.balances.length).toBeGreaterThan(0)
    for (const balance of account.balances) {
      expect(balance.categoryId).toBe(SPOT_CATEGORY_ID)
    }
  })
})

describe('LighterProvider — read-only token revocation self-heal', () => {
  const LIMITS_OK = {
    code: 0,
    max_llp_percentage: 0,
    max_llp_amount: '0',
    user_tier: 'STANDARD',
    can_create_public_pool: false,
    current_maker_fee_tick: 100,
    current_taker_fee_tick: 280,
    leased_lit: '0',
    effective_lit_stakes: '0',
  }
  const limitsTokens = () =>
    recorded
      .filter((r) => r.url.includes('/api/v1/accountLimits'))
      .map(authHeader)

  it('replaces a 61006-revoked read-only token without stale-token cleanup and retries once', async () => {
    const storage = await storageWithApiKey()
    let createCount = 0
    let listCount = 0
    let limitsCalls = 0
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(
          readOnlyTokenResponse(createCount === 1 ? 'ro-stale' : 'ro-fresh')
        )
      }
      if (url.includes('/api/v1/tokens?')) {
        listCount += 1
        return respond({ code: 200, api_tokens: [] })
      }
      if (url.includes('/api/v1/accountLimits')) {
        limitsCalls += 1
        return sentToken(init) === 'ro-stale'
          ? respond(
              { code: 61006, message: 'api token has already been revoked' },
              400
            )
          : respond(LIMITS_OK)
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(createCount).toBe(2)
    expect(listCount).toBe(1)
    expect(limitsCalls).toBe(2)
    expect(limitsTokens()).toEqual(['ro-stale', 'ro-fresh'])
    expect(account.feeTier.maker).not.toBe('0')
    const stored = await storage.get(
      `lifi:perps:lighter:rotoken:${ADDRESS}:${STORED_API_KEY.accountIndex}`
    )
    expect(JSON.parse(stored as string).token).toBe('ro-fresh')
  })

  it('coalesces replacement when concurrent reads receive the revoked-token code', async () => {
    const storage = await storageWithApiKey()
    let createCount = 0
    let listCount = 0
    let limitsCalls = 0
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(
          readOnlyTokenResponse(createCount === 1 ? 'ro-stale' : 'ro-fresh')
        )
      }
      if (url.includes('/api/v1/tokens?')) {
        listCount += 1
        return respond({ code: 200, api_tokens: [] })
      }
      if (url.includes('/api/v1/accountLimits')) {
        limitsCalls += 1
        return sentToken(init) === 'ro-stale'
          ? respond(
              { code: 61006, message: 'api token has already been revoked' },
              400
            )
          : respond(LIMITS_OK)
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const accounts = await Promise.all([
      provider.getAccount({ address: ADDRESS }),
      provider.getAccount({ address: ADDRESS }),
    ])

    expect(createCount).toBe(2)
    expect(listCount).toBe(1)
    expect(limitsCalls).toBe(4)
    expect(accounts.every((account) => account.feeTier.maker !== '0')).toBe(
      true
    )
  })

  it('reuses the first replacement after a delayed revoked-token response', async () => {
    const storage = await storageWithApiKey()
    let createCount = 0
    let limitsCalls = 0
    let resolveDelayedRevocation!: () => void
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(
          readOnlyTokenResponse(createCount === 1 ? 'ro-stale' : 'ro-fresh')
        )
      }
      if (url.includes('/api/v1/tokens?')) {
        return respond({ code: 200, api_tokens: [] })
      }
      if (url.includes('/api/v1/accountLimits')) {
        limitsCalls += 1
        if (sentToken(init) !== 'ro-stale') {
          return respond(LIMITS_OK)
        }
        if (limitsCalls === 1) {
          return respond(
            { code: 61006, message: 'api token has already been revoked' },
            400
          )
        }
        return new Promise<Response>((resolve) => {
          resolveDelayedRevocation = () =>
            resolve(
              respond(
                { code: 61006, message: 'api token has already been revoked' },
                400
              )
            )
        })
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const first = provider.getAccount({ address: ADDRESS })
    const delayed = provider.getAccount({ address: ADDRESS })
    await expect(first).resolves.toMatchObject({
      feeTier: { maker: expect.not.stringMatching(/^0(?:\.0+)?$/) },
    })
    resolveDelayedRevocation()
    await expect(delayed).resolves.toMatchObject({
      feeTier: { maker: expect.not.stringMatching(/^0(?:\.0+)?$/) },
    })

    expect(createCount).toBe(2)
    expect(limitsCalls).toBe(4)
  })

  it('holds the next provider poll after tokens/create returns 429', async () => {
    const storage = await storageWithApiKey()
    overrideFetch((url) =>
      url.includes('/api/v1/tokens/create')
        ? respond({ code: 23000, message: 'rate limit exceeded' }, 429)
        : undefined
    )
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })
    const callsAfterFirstPoll = fetchMock.mock.calls.length

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })
    expect(fetchMock).toHaveBeenCalledTimes(callsAfterFirstPoll)
  })

  it.each(
    [
      {
        label: 'HTTP 401',
        rejection: () => new Response('unauthorized', { status: 401 }),
      },
      {
        label: 'body code 20013',
        rejection: () =>
          respond({ code: 20013, message: 'invalid auth string' }),
      },
    ].flatMap((r) => [
      {
        ...r,
        read: 'getAccount',
        call: (p: LighterPerpsProvider) => p.getAccount({ address: ADDRESS }),
      },
      {
        ...r,
        read: 'getAvailableToTrade',
        call: (p: LighterPerpsProvider) =>
          p.getAvailableToTrade!({ address: ADDRESS, marketId: '0' }),
      },
    ])
  )('$read throws Unauthorized without evicting or recreating an SDK-owned token when $label rejects both tokens', async ({
    rejection,
    call,
  }) => {
    const storage = await storageWithApiKey()
    let createCount = 0
    overrideFetch((url) => {
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(readOnlyTokenResponse('ro-rejected'))
      }
      if (url.includes('/api/v1/accountLimits')) {
        return rejection()
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await expect(call(provider)).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.Unauthorized,
    })

    expect(createCount).toBe(1)
    expect(limitsTokens()).toEqual([
      'ro-rejected',
      expect.stringMatching(/^std-\d+$/),
    ])
    const stored = await storage.get(
      `lifi:perps:lighter:rotoken:${ADDRESS}:${STORED_API_KEY.accountIndex}`
    )
    expect(JSON.parse(stored as string).token).toBe('ro-rejected')
  })

  it.each([
    {
      label: 'HTTP 400 with body code 20013',
      rejection: () =>
        respond({ code: 20013, message: 'invalid auth string' }, 400),
    },
    {
      label: 'body code 20013',
      rejection: () => respond({ code: 20013, message: 'invalid auth string' }),
    },
    {
      label: 'HTTP 401',
      rejection: () => new Response('unauthorized', { status: 401 }),
    },
  ])('getAccount reads accountLimits with the standard token when $label rejects the read-only token', async ({
    rejection,
  }) => {
    const storage = await storageWithApiKey()
    let createCount = 0
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(readOnlyTokenResponse('ro-rejected'))
      }
      if (url.includes('/api/v1/accountLimits')) {
        return sentToken(init) === 'ro-rejected'
          ? rejection()
          : respond(LIMITS_OK)
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.feeTier).toEqual({ maker: '0.0001', taker: '0.00028' })
    expect(account.config).toMatchObject({
      apiKeyRegistered: true,
      readOnlyTokenApproved: true,
    })
    expect(limitsTokens()).toEqual([
      'ro-rejected',
      expect.stringMatching(/^std-\d+$/),
    ])
    expect(createCount).toBe(1)
    const stored = await storage.get(
      `lifi:perps:lighter:rotoken:${ADDRESS}:${STORED_API_KEY.accountIndex}`
    )
    expect(JSON.parse(stored as string).token).toBe('ro-rejected')
  })

  describe('PerpsClient.checkSetup', () => {
    const SETUP_PROVIDERS_RESPONSE = {
      providers: [
        {
          ...PROVIDERS_RESPONSE.providers[0],
          actions: [],
          setup: [
            {
              type: ActionType.REGISTER_API_KEY,
              signer: PerpsSigner.USER,
              signingMethod: SigningMethod.WASM_BLOB,
              relay: ActionRelay.API,
              sequence: 10,
              gatesAccountReads: true,
              params: [],
              options: null,
              revoke: null,
            },
            {
              type: ActionType.ACCOUNT_TYPE,
              signer: PerpsSigner.SDK,
              signingMethod: SigningMethod.WASM_BLOB,
              relay: ActionRelay.CLIENT,
              sequence: 25,
              params: [],
              options: [
                {
                  title: 'Plus',
                  type: ActionType.ACCOUNT_TYPE,
                  params: { tier: 'plus' },
                  default: true,
                },
                {
                  title: 'Premium',
                  type: ActionType.ACCOUNT_TYPE,
                  params: { tier: 'premium' },
                },
              ],
              revoke: null,
            },
          ],
        },
      ],
    }
    const REJECTED_AUTH = () =>
      respond({ code: 20013, message: 'invalid auth string' }, 400)

    const checkSetup = async (
      limits: (token: string | null) => Response
    ): Promise<ProviderSetup> => {
      overrideFetch((url, init) => {
        if (url.includes('backend.test/v1/perps/providers')) {
          return respond(SETUP_PROVIDERS_RESPONSE)
        }
        if (url.includes('/api/v1/tokens/create')) {
          return respond(readOnlyTokenResponse('ro-rejected'))
        }
        if (url.includes('/api/v1/accountLimits')) {
          return limits(sentToken(init))
        }
        return undefined
      })
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        apiUrl: STUB_CLIENT.config.apiUrl,
        providers: [lighterProvider({ storage: await storageWithApiKey() })],
      })
      return client.checkSetup({
        provider: LIGHTER_PROVIDER_KEY,
        address: ADDRESS,
      })
    }

    it('reports a ready account when the standard token reads the tier after a 20013 on the read-only token', async () => {
      const setup = await checkSetup((token) =>
        token === 'ro-rejected'
          ? REJECTED_AUTH()
          : respond({ ...LIMITS_OK, user_tier_name: 'plus' })
      )

      expect(setup).toMatchObject({
        accountExists: true,
        setup: [],
        isReady: true,
      })
      expect(setup.checklist.map(({ satisfied }) => satisfied)).toEqual([
        true,
        true,
      ])
      expect(limitsTokens()).toEqual([
        'ro-rejected',
        expect.stringMatching(/^std-\d+$/),
      ])
    })

    it('rejects with Unauthorized when Lighter returns 20013 for both tokens', async () => {
      await expect(checkSetup(REJECTED_AUTH)).rejects.toMatchObject({
        name: 'PerpsError',
        code: PerpsErrorCode.Unauthorized,
      })
      expect(limitsTokens()).toEqual([
        'ro-rejected',
        expect.stringMatching(/^std-\d+$/),
      ])
    })
  })
})

describe('LighterProvider — registered-key auth gate', () => {
  it('skips token resolution and authenticated reads when the registered key differs', async () => {
    const storage = await storageWithApiKey()
    const rotatedPublicKey = `0x${'ee'.repeat(32)}`
    overrideFetch((url) => {
      if (url.includes('/api/v1/apikeys')) {
        return respond({
          code: 0,
          api_keys: [
            {
              account_index: STORED_API_KEY.accountIndex,
              api_key_index: STORED_API_KEY.apiKeyIndex,
              nonce: 16,
              public_key: rotatedPublicKey,
            },
          ],
        })
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({
      apiKeyRegistered: false,
      referralPresent: false,
    })
    expect(account.feeTier).toEqual({ maker: '0', taker: '0' })
    expect(wasm.authTokenCalls).toBe(0)
    expect(
      recorded.some((request) => request.url.includes('/api/v1/tokens/create'))
    ).toBe(false)
    expect(recorded.some((request) => authHeader(request) !== null)).toBe(false)
  })
})

describe('LighterProvider — API-key slot readout', () => {
  it('reports the slot the stored record names and compares that slot at the venue', async () => {
    const storage = createMemoryStorage()
    const storedKey = { ...STORED_API_KEY, apiKeyIndex: 9 }
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(storedKey)
    )
    overrideFetch((url) => {
      if (url.includes('/api/v1/apikeys')) {
        return respond({
          code: 0,
          api_keys: [
            {
              account_index: storedKey.accountIndex,
              api_key_index: 9,
              nonce: 3,
              public_key: storedKey.apiKeyPublicKey,
            },
            // A foreign key in the slot the SDK used to assume.
            {
              account_index: storedKey.accountIndex,
              api_key_index: 42,
              nonce: 1,
              public_key: `0x${'ee'.repeat(32)}`,
            },
          ],
        })
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({
      apiKeyIndex: 9,
      apiKeyRegistered: true,
    })
  })

  it('starts the registered-key read while the detailed-account read is pending', async () => {
    const storage = await storageWithApiKey()
    let releaseAccount: ((response: Response) => void) | undefined
    let registeredKeyStarted = false
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        return new Promise<Response>((resolve) => {
          releaseAccount = resolve
        })
      }
      if (url.includes('/api/v1/apikeys')) {
        registeredKeyStarted = true
        return respond(APIKEYS_MATCHING_STORED_KEY)
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const accountPromise = provider.getAccount({ address: ADDRESS })
    await vi.waitFor(() => {
      expect(registeredKeyStarted).toBe(true)
    })
    releaseAccount?.(respond(ACCOUNT_PAYLOAD))

    await expect(accountPromise).resolves.toBeDefined()
  })

  it('reports no slot and does not resolve a token when no record exists', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({
      apiKeyIndex: undefined,
      apiKeyRegistered: false,
    })
    expect(recorded.some((r) => r.url.includes('/api/v1/apikeys'))).toBe(false)
    expect(recorded.some((r) => r.url.includes('/api/v1/accountLimits'))).toBe(
      false
    )
  })
})

describe('LighterProvider — read-only token creation failure recovery', () => {
  /** Storage holding the user's registered API key for the mainnet instance. */
  const seededStorage = async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    return storage
  }

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('falls back to the standard token only while the backoff window is open, then re-attempts creation', async () => {
    let nowMs = 1_700_000_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => nowMs)

    const storage = await seededStorage()
    let createCount = 0
    overrideFetch((url) => {
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return createCount === 1
          ? new Response('tokens/create unavailable', { status: 503 })
          : respond(readOnlyTokenResponse('ro-recovered'))
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.getAccount({ address: ADDRESS })
    await provider.getAccount({ address: ADDRESS })
    // Creation failed once; the immediate second read stays on the standard
    // fallback without re-hitting tokens/create.
    expect(createCount).toBe(1)
    const limitsDuringBackoff = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(limitsDuringBackoff).toHaveLength(2)
    // Both reads ride the same cached standard token — no re-sign.
    for (const call of limitsDuringBackoff) {
      expect(authHeader(call)).toBe('std-1')
    }

    nowMs += 31_000 // past the 30s backoff window
    await provider.getAccount({ address: ADDRESS })
    expect(createCount).toBe(2)
    const limitsAfterBackoff = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(limitsAfterBackoff).toHaveLength(3)
    expect(authHeader(limitsAfterBackoff[2])).toBe('ro-recovered')
  })

  it('keeps the requested expiry under the 10-year cap when the client clock runs ahead of the server', async () => {
    const TEN_YEARS_SECONDS = 10 * 365 * 24 * 60 * 60
    const CLOCK_SKEW_SECONDS = 60
    const storage = await seededStorage()
    // Server clock runs 60s behind the client; Lighter enforces the 10-year
    // maximum against its own clock and 400s anything beyond it.
    overrideFetch((url, init) => {
      if (!url.includes('/api/v1/tokens/create')) {
        return undefined
      }
      const expiry = Number(formField(init, 'expiry'))
      const serverNowSeconds =
        Math.floor(Date.now() / 1000) - CLOCK_SKEW_SECONDS
      return expiry > serverNowSeconds + TEN_YEARS_SECONDS
        ? new Response('expiry exceeds the maximum', { status: 400 })
        : respond(readOnlyTokenResponse('ro-margin'))
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.getAccount({ address: ADDRESS })
    expect(
      recorded.filter((r) => r.url.includes('/api/v1/tokens/create'))
    ).toHaveLength(1)
    const limitsCall = recorded.find((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(authHeader(limitsCall)).toBe('ro-margin')
  })
})

describe('LighterProvider — standard auth token after a key rotation', () => {
  const registerApiKeyStep: WasmBlobActionStep = {
    action: ActionType.REGISTER_API_KEY,
    wasmSignParams: {
      kind: 'changePubKey',
      nonce: 0,
      api_key_index: STORED_API_KEY.apiKeyIndex,
    },
  }

  /** Countersigns the EIP-191 message REGISTER_API_KEY requires. */
  const userWallet = createWalletClient({
    account: privateKeyToAccount(`0x${'7f'.repeat(32)}`),
    chain: arbitrum,
    transport: custom({
      async request() {
        return null
      },
    }),
  })

  const storedKeyOf = async (storage: StorageAdapter) =>
    JSON.parse(
      (await storage.get(
        apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS)
      )) as string
    ) as typeof STORED_API_KEY

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('signs the next auth-gated read with the registered key, never the cached token', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    const storage = await storageWithApiKey()
    // The 503 keeps read-only creation unavailable, so the reads use the
    // standard token — the credential a key rotation invalidates.
    let registeredPublicKey: string = STORED_API_KEY.apiKeyPublicKey
    overrideFetch((url) => {
      if (url.includes('/api/v1/tokens/create')) {
        return new Response('tokens/create unavailable', { status: 503 })
      }
      if (url.includes('/api/v1/apikeys')) {
        return respond({
          code: 0,
          api_keys: [
            {
              account_index: STORED_API_KEY.accountIndex,
              api_key_index: STORED_API_KEY.apiKeyIndex,
              nonce: 1,
              public_key: registeredPublicKey,
            },
          ],
        })
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.getAccount({ address: ADDRESS })
    const beforeRotation = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(beforeRotation).toHaveLength(1)
    const staleToken = authHeader(beforeRotation[0])
    expect(wasm.signingKeyOf(staleToken)).toBe(STORED_API_KEY.apiKeyPrivateKey)

    const [registered] = (
      await provider.signActions?.(
        SigningMethod.WASM_BLOB,
        [registerApiKeyStep],
        ADDRESS,
        { userWallet }
      )
    )?.signed as WasmBlobSignedActionStep[]
    expect(registered.action).toBe(ActionType.REGISTER_API_KEY)
    const rotatedKey = await storedKeyOf(storage)
    expect(rotatedKey.apiKeyPrivateKey).not.toBe(
      STORED_API_KEY.apiKeyPrivateKey
    )
    registeredPublicKey = rotatedKey.apiKeyPublicKey

    await provider.getAccount({ address: ADDRESS })
    const afterRotation = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(afterRotation).toHaveLength(2)
    const rotatedToken = authHeader(afterRotation[1])
    expect(rotatedToken).not.toBe(staleToken)
    expect(wasm.signingKeyOf(rotatedToken)).toBe(rotatedKey.apiKeyPrivateKey)
  })

  it('signs the fallback standard token with a key registered mid-flight', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const storage = await storageWithApiKey()
    let markCreateDispatched: () => void = () => {}
    const createDispatched = new Promise<void>((resolve) => {
      markCreateDispatched = resolve
    })
    let releaseCreate: () => void = () => {}
    const createHeld = new Promise<void>((resolve) => {
      releaseCreate = resolve
    })
    overrideFetch((url) => {
      if (url.includes('/api/v1/tokens/create')) {
        markCreateDispatched()
        return createHeld.then(
          () => new Response('tokens/create unavailable', { status: 503 })
        )
      }
      if (url.includes('/api/v1/apikeys')) {
        return respond({
          code: 0,
          api_keys: [
            {
              account_index: STORED_API_KEY.accountIndex,
              api_key_index: STORED_API_KEY.apiKeyIndex,
              nonce: 1,
              public_key: STORED_API_KEY.apiKeyPublicKey,
            },
          ],
        })
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = provider.getAccount({ address: ADDRESS })
    await createDispatched

    // The user completes REGISTER_API_KEY while `tokens/create` is in flight,
    // so the key the read entered with is superseded before the fallback signs.
    await provider.signActions?.(
      SigningMethod.WASM_BLOB,
      [registerApiKeyStep],
      ADDRESS,
      { userWallet }
    )
    const rotatedKey = await storedKeyOf(storage)
    expect(rotatedKey.apiKeyPrivateKey).not.toBe(
      STORED_API_KEY.apiKeyPrivateKey
    )

    releaseCreate()
    await account

    const limitsCalls = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(limitsCalls).toHaveLength(1)
    expect(wasm.signingKeyOf(authHeader(limitsCalls[0]))).toBe(
      rotatedKey.apiKeyPrivateKey
    )
  })

  it('keeps serving the cached standard token while the stored key is unchanged', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000)
    const storage = await storageWithApiKey()
    overrideFetch((url) =>
      url.includes('/api/v1/tokens/create')
        ? new Response('tokens/create unavailable', { status: 503 })
        : undefined
    )

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.getAccount({ address: ADDRESS })
    await provider.getAccount({ address: ADDRESS })

    expect(wasm.authTokenCalls).toBe(1)
    const limitsCalls = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(limitsCalls).toHaveLength(2)
    expect(authHeader(limitsCalls[0])).toBe(authHeader(limitsCalls[1]))
  })
})

describe('LighterProvider — authed read body-error handling (getOrders)', () => {
  const accountWithOpenOrder = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '5.00',
            open_order_count: 1,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '1.0',
            avg_entry_price: '50000',
            position_value: '50000',
            unrealized_pnl: '10',
            realized_pnl: '0',
            liquidation_price: '40000',
            total_funding_paid_out: '0',
            margin_mode: 0,
            allocated_margin: '2500',
            total_discount: '0',
          },
        ],
      },
    ],
  }

  it('surfaces a 200-with-error-code authed response as a PerpsError, not a TypeError', async () => {
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(accountWithOpenOrder)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({ code: 21100, message: 'account not found' })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)

    const err = await provider
      .getOrders({ address: ADDRESS })
      .then(() => undefined)
      .catch((e) => e)
    expect(err).toBeInstanceOf(PerpsError)
    expect(err).not.toBeInstanceOf(TypeError)
    expect(err.code).toBe(PerpsErrorCode.ThirdPartyError)
  })

  it('routes a revoked-token response through the replace-and-retry flow', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )

    let createCount = 0
    let activeOrderCalls = 0
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/account?')) {
        return respond(accountWithOpenOrder)
      }
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(
          readOnlyTokenResponse(createCount === 1 ? 'ro-stale' : 'ro-fresh')
        )
      }
      if (url.includes('/api/v1/accountActiveOrders')) {
        activeOrderCalls += 1
        return sentToken(init) === 'ro-stale'
          ? respond({ code: 61006, message: 'revoked' }, 400)
          : respond({ code: 0, next_cursor: '', orders: [] })
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const orders = await provider.getOrders({ address: ADDRESS })

    expect(createCount).toBe(2) // stale, then fresh after eviction
    expect(activeOrderCalls).toBe(2) // rejected once, retried once
    expect(orders.orders).toEqual([])
  })

  it('replaces a rejected read token on the next resolve and retains the trading key', async () => {
    const storage = createMemoryStorage()
    const key = apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS)
    await storage.set(key, JSON.stringify(STORED_API_KEY))
    let created = 0
    overrideFetch((url) => {
      if (url.includes('/api/v1/tokens/create')) {
        created += 1
        return respond(
          readOnlyTokenResponse(created === 1 ? 'ro-old' : 'ro-new')
        )
      }
      return undefined
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)
    expect(await provider.resolveAuthToken(ADDRESS)).toBe('ro-old')
    provider.rejectAuthToken?.(ADDRESS, 'ro-old')
    expect(created).toBe(1)
    expect(await provider.resolveAuthToken(ADDRESS)).toBe('ro-new')
    provider.rejectAuthToken?.(ADDRESS, 'ro-old')
    expect(await provider.resolveAuthToken(ADDRESS)).toBe('ro-new')
    expect(created).toBe(2)
    expect(await storage.get(key)).toBe(JSON.stringify(STORED_API_KEY))
  })

  it.each([
    false,
    true,
  ])('does not reuse a rejected standard token (replacement rejected: %s)', async (replacementRejected) => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    overrideFetch((url) =>
      url.includes('/api/v1/tokens/create')
        ? respond({ code: 20013, message: 'invalid auth' }, 400)
        : undefined
    )
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)
    const rejected = await provider.resolveAuthToken(ADDRESS)
    expect(rejected).toBe('std-1')
    provider.rejectAuthToken?.(ADDRESS, 'std-1')
    if (replacementRejected) {
      provider.rejectAuthToken?.(ADDRESS, 'std-2')
      await expect(provider.resolveAuthToken(ADDRESS)).rejects.toMatchObject({
        code: PerpsErrorCode.Unauthorized,
      })
    } else {
      expect(await provider.resolveAuthToken(ADDRESS)).toBe('std-2')
    }
    warning.mockRestore()
  })

  it('throws Unauthorized without a retry when the venue rejects an SDK-owned token that is not revoked', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )

    let createCount = 0
    let activeOrderCalls = 0
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        return respond(accountWithOpenOrder)
      }
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(readOnlyTokenResponse('ro-rejected'))
      }
      if (url.includes('/api/v1/accountActiveOrders')) {
        activeOrderCalls += 1
        return respond({ message: 'unauthorized' }, 401)
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrders({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
    expect(createCount).toBe(1)
    expect(activeOrderCalls).toBe(1)
  })
})

describe('LighterProvider — getOrders pagination contract', () => {
  const accountWithManyOrders = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '5.00',
            open_order_count: 200,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '1.0',
            avg_entry_price: '50000',
            position_value: '50000',
            unrealized_pnl: '10',
            realized_pnl: '0',
            liquidation_price: '40000',
            total_funding_paid_out: '0',
            margin_mode: 0,
            allocated_margin: '2500',
            total_discount: '0',
          },
        ],
      },
    ],
  }

  const makeActiveOrder = (orderIndex: number) => ({
    order_index: orderIndex,
    client_order_index: 0,
    order_id: String(orderIndex),
    client_order_id: '0',
    market_index: 0,
    owner_account_index: 42,
    initial_base_amount: '0.1',
    price: '50000',
    nonce: orderIndex,
    remaining_base_amount: '0.1',
    is_ask: false,
    filled_base_amount: '0',
    filled_quote_amount: '0',
    side: 'buy',
    type: 'limit',
    time_in_force: 'good_till_time',
    reduce_only: false,
    trigger_price: '',
    order_expiry: 0,
    status: 'open',
    trigger_status: 'na',
    trigger_time: 0,
    parent_order_index: 0,
    parent_order_id: '',
    to_trigger_order_id_0: '',
    to_trigger_order_id_1: '',
    to_cancel_order_id_0: '',
    block_height: 1,
    timestamp: 1700000000000,
    created_at: 1700000000,
    updated_at: 1700000000,
    transaction_time: 1_700_000_000_000_000,
  })

  it('returns a payload whose size, hasMore and cursor agree when the active-orders response exceeds the requested limit', async () => {
    const activeOrders = Array.from({ length: 200 }, (_, i) =>
      makeActiveOrder(i + 1)
    )
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(accountWithManyOrders)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({ code: 0, next_cursor: '', orders: activeOrders })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)

    const orders = await provider.getOrders({ address: ADDRESS, limit: 50 })

    const returned = orders.orders.length
    expect(returned).toBe(200)
    expect(orders.pagination.hasMore).toBe(false)
    expect(orders.pagination.cursor).toBeUndefined()
    expect(orders.pagination.limit).toBe(returned)
  })

  it('rejects a marketId the Lighter market list does not know', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrders({ address: ADDRESS, marketId: 'LIT/USDC' })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.MarketNotFound,
      tool: 'lighter',
    })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountActiveOrders'))
    ).toBeUndefined()
  })
})

describe('LighterProvider — reads without an auth token', () => {
  it('getAccount returns zero fee tier when no token is configured', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.feeTier).toEqual({ maker: '0', taker: '0' })
    // accountLimits should NOT have been called
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountLimits'))
    ).toBeUndefined()
  })

  it('getOrders with an empty status filter resolves empty without a token', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getOrders({ address: ADDRESS, statuses: [] })
    ).resolves.toMatchObject({ orders: [] })
  })

  it('getOrders throws SetupRequired with no token and Unauthorized with a token the venue rejects', async () => {
    const noToken = lighterProvider()
    noToken.bind(STUB_CLIENT)
    await expect(noToken.getOrders({ address: ADDRESS })).rejects.toMatchObject(
      { code: PerpsErrorCode.SetupRequired }
    )
    expect(recorded).toEqual([])

    overrideFetch((url) =>
      url.includes('/api/v1/accountActiveOrders')
        ? respond({ message: 'unauthorized' }, 401)
        : undefined
    )
    const rejected = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    rejected.bind(STUB_CLIENT)
    await expect(
      rejected.getOrders({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
  })

  it('getOrders throws SetupRequired before the account lookup when the wallet has no token and no account', async () => {
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({ code: 21100, message: 'account not found' }, 400)
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrders({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
    expect(recorded).toEqual([])
  })
})

describe('LighterProvider — data-read account-access contract', () => {
  type Access = 'no credential' | 'rejected credential' | 'no account' | 'empty'
  const ACCESS: readonly Access[] = [
    'no credential',
    'rejected credential',
    'no account',
    'empty',
  ]
  /** The thrown code, or the value the read's projection resolves to. */
  type Outcome = PerpsErrorCode | { resolves: object }

  const DEFAULT_LEVERAGE = 20
  const EMPTY = { resolves: [] }
  const VENUE_DEFAULT = {
    resolves: {
      isDefault: true,
      marginMode: MarginMode.CROSS,
      leverage: String(DEFAULT_LEVERAGE),
    },
  }
  const AUTHED: Record<Access, Outcome> = {
    'no credential': PerpsErrorCode.SetupRequired,
    'rejected credential': PerpsErrorCode.Unauthorized,
    'no account': PerpsErrorCode.AccountNotFound,
    empty: EMPTY,
  }
  // Lighter serves the account read without a token, so these reads have no
  // credential to miss or to be rejected.
  const PUBLIC_ACCOUNT: Record<Access, Outcome> = {
    'no credential': EMPTY,
    'rejected credential': EMPTY,
    'no account': PerpsErrorCode.AccountNotFound,
    empty: EMPTY,
  }

  const access: Record<Access, FetchOverride> = {
    'no credential': () => undefined,
    'rejected credential': (_url, init) =>
      sentToken(init) === null
        ? undefined
        : respond({ message: 'unauthorized' }, 401),
    'no account': (url) =>
      url.includes('/api/v1/account?')
        ? respond({ code: 21100, message: 'account not found' }, 400)
        : undefined,
    empty: (url) => {
      if (url.includes('/api/v1/accountInactiveOrders')) {
        return respond({ code: 0, next_cursor: '', orders: [] })
      }
      if (url.includes('/api/v1/trades')) {
        return respond({ code: 0, next_cursor: '', trades: [] })
      }
      if (url.includes('/api/v1/deposit/history')) {
        return respond({ code: 0, deposits: [] })
      }
      if (url.includes('/api/v1/pnl')) {
        return respond({ code: 200, resolution: '1h', pnl: [] })
      }
      return undefined
    },
  }

  const READS: ReadonlyArray<
    [
      string,
      (p: LighterPerpsProvider) => Promise<unknown>,
      Record<Access, Outcome>,
    ]
  > = [
    [
      'getOrders',
      (p) => p.getOrders({ address: ADDRESS }).then((r) => r.orders),
      AUTHED,
    ],
    [
      'getOrder',
      (p) => p.getOrder({ address: ADDRESS, id: '7' }),
      { ...AUTHED, empty: PerpsErrorCode.OrderNotFound },
    ],
    [
      'getFills',
      (p) => p.getFills({ address: ADDRESS }).then((r) => r.items),
      AUTHED,
    ],
    [
      'getActivity',
      (p) => p.getActivity({ address: ADDRESS }).then((r) => r.items),
      AUTHED,
    ],
    [
      'getPortfolioHistory',
      (p) =>
        p.getPortfolioHistory!({ address: ADDRESS, range: '7d' }).then(
          (r) => r.points
        ),
      AUTHED,
    ],
    [
      'getPositions',
      (p) => p.getPositions({ address: ADDRESS }).then((r) => r.positions),
      PUBLIC_ACCOUNT,
    ],
    [
      'getWithdrawableBalances',
      (p) => p.getWithdrawableBalances!({ address: ADDRESS }),
      PUBLIC_ACCOUNT,
    ],
    [
      'getAvailableToTrade',
      (p) => p.getAvailableToTrade!({ address: ADDRESS, marketId: '0' }),
      {
        'no credential': { resolves: { marketId: '0' } },
        'rejected credential': PerpsErrorCode.Unauthorized,
        'no account': PerpsErrorCode.AccountNotFound,
        empty: { resolves: { marketId: '0' } },
      },
    ],
    // A wallet without an account has no saved setting, just like an account without a market row.
    [
      'getMarketSettings',
      (p) =>
        p.getMarketSettings({
          address: ADDRESS,
          market: { marketId: '0', categoryId: 'lighter' },
        }),
      {
        'no credential': VENUE_DEFAULT,
        'rejected credential': VENUE_DEFAULT,
        'no account': VENUE_DEFAULT,
        empty: VENUE_DEFAULT,
      },
    ],
  ]

  it.each(
    READS.flatMap(([read, call, outcomes]) =>
      ACCESS.map((state) => [read, state, call, outcomes[state]] as const)
    )
  )('%s with %s', async (_read, state, call, outcome) => {
    overrideFetch((url, init) => {
      if (
        url.includes('backend.test/v1/perps/markets') &&
        !url.includes('marketsContext')
      ) {
        return respond({
          markets: [
            {
              ...MARKETS_RESPONSE.markets[0],
              defaultLeverage: DEFAULT_LEVERAGE,
            },
          ],
        })
      }
      return access[state](url, init)
    })
    const provider = lighterProvider(
      state === 'no credential'
        ? {}
        : { storage: await storageWithReadOnlyToken('caller-token') }
    )
    provider.bind(STUB_CLIENT)

    if (typeof outcome === 'object') {
      await expect(call(provider)).resolves.toMatchObject(outcome.resolves)
      return
    }
    await expect(call(provider)).rejects.toMatchObject({
      name: 'PerpsError',
      code: outcome,
    })
    if (outcome === PerpsErrorCode.SetupRequired) {
      expect(recorded).toEqual([])
    }
  })
})

describe('LighterProvider — getAccount carries positions', () => {
  const accountWithPosition = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '5.00',
            open_order_count: 0,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '1.0',
            avg_entry_price: '50000',
            position_value: '50000',
            unrealized_pnl: '10',
            realized_pnl: '0',
            liquidation_price: '40000',
            total_funding_paid_out: '0',
            margin_mode: 0,
            allocated_margin: '2500',
            total_discount: '0',
          },
        ],
      },
    ],
  }

  beforeEach(() => {
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/marketsContext')) {
          return respond(MARKETS_CONTEXT_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond(MARKETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/assets')) {
          return respond(ASSETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_RESPONSE)
        }
        recorded.push({ url: u, init })
        if (u.includes('/api/v1/account?')) {
          return respond(accountWithPosition)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond(APIKEYS_EMPTY)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      }
    )
  })

  it('exposes positions deep-equal to getPositions for identical fixtures', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })
    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(account.positions).toEqual(positions)
    expect(account.positions).toHaveLength(1)
    expect(account.positions[0].market.id).toBe('0')
  })
})

describe('LighterProvider — getPositions keeps a row with a bad position_value', () => {
  it('keeps the row without the derived mark price and the mark-based fields, and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const goodRow = {
      market_id: 0,
      symbol: 'BTC',
      initial_margin_fraction: '5.00',
      open_order_count: 0,
      pending_order_count: 0,
      position_tied_order_count: 0,
      sign: 1,
      position: '1.0',
      avg_entry_price: '50000',
      position_value: '50000',
      unrealized_pnl: '10',
      realized_pnl: '0',
      liquidation_price: '40000',
      total_funding_paid_out: '0',
      margin_mode: LT_MARGIN_MODE_ISOLATED,
      allocated_margin: '3000',
      total_discount: '0',
    }
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [
              {
                ...ACCOUNT_PAYLOAD.accounts[0],
                positions: [
                  goodRow,
                  { ...goodRow, position_value: 'rest-bad-value' },
                ],
              },
            ],
          })
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(positions).toHaveLength(2)
    expect(positions[0]).toMatchObject({
      markPrice: '50000',
      positionValue: '50000',
      marginUsed: '3000',
      // 10 ÷ (1 × 50000 ÷ 20) × 100: entry notional ÷ leverage, not allocated_margin
      returnOnEquity: '0.4',
      effectiveLeverage: '16.67',
      liquidationDistance: '20',
    })
    expect(positions[1].size).toBe('1')
    expect(positions[1].markPrice).toBeUndefined()
    expect(positions[1].marginUsed).toBe('3000')
    expect(positions[1].returnOnEquity).toBe('0.4')
    expect(positions[1]).not.toHaveProperty('positionValue')
    expect(positions[1]).not.toHaveProperty('effectiveLeverage')
    expect(positions[1]).not.toHaveProperty('liquidationDistance')
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        "[lighter] position `position_value` is not readable, so the derived fields are absent: 'rest-bad-value'"
      )
    )
    warn.mockRestore()
  })
})

describe('LighterProvider — getPositions without a liquidation price', () => {
  it('leaves liquidationPrice absent for a cross row with liquidation_price "0"', async () => {
    // Cross BTC row from live `GET /api/v1/account?by=index&value=7684`.
    const crossRow = {
      market_id: 0,
      symbol: 'BTC',
      initial_margin_fraction: '2.00',
      open_order_count: 14,
      pending_order_count: 0,
      position_tied_order_count: 0,
      sign: 1,
      position: '0.56759',
      avg_entry_price: '84114.6',
      position_value: '47898.579546',
      unrealized_pnl: '155.946751',
      realized_pnl: '0.000000',
      liquidation_price: '0',
      total_funding_paid_out: '-2.506444',
      margin_mode: 0,
      margin_set_flag: 1,
      allocated_margin: '0.000000',
    }
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [
              { ...ACCOUNT_PAYLOAD.accounts[0], positions: [crossRow] },
            ],
          })
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(positions).toHaveLength(1)
    expect(positions[0].marginMode).toBe(MarginMode.CROSS)
    expect(positions[0]).not.toHaveProperty('liquidationPrice')
  })
})

describe('LighterProvider — getAccount keeps a position with a bad position_value', () => {
  it('returns the position and totals instead of a throw', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const badRow = {
      market_id: 0,
      symbol: 'BTC',
      initial_margin_fraction: '5.00',
      open_order_count: 0,
      pending_order_count: 0,
      position_tied_order_count: 0,
      sign: 1,
      position: '1.0',
      avg_entry_price: '50000',
      position_value: 'rest-bad-value',
      unrealized_pnl: '10',
      realized_pnl: '0',
      liquidation_price: '40000',
      total_funding_paid_out: '0',
      margin_mode: 0,
      allocated_margin: '2500',
      total_discount: '0',
    }
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [{ ...ACCOUNT_PAYLOAD.accounts[0], positions: [badRow] }],
          })
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toHaveLength(1)
    expect(account.positions[0].market.id).toBe('0')
    expect(account.positions[0].markPrice).toBeUndefined()
    expect(account.unrealizedPnl).toBe('10')
    warn.mockRestore()
  })
})

describe('LighterProvider — per-user reads without a Lighter account', () => {
  const accountNotFound: FetchOverride = (url) =>
    url.includes('/api/v1/account?')
      ? respond({ code: 21100, message: 'account not found' }, 400)
      : undefined

  it.each([
    ['lighter', lighterProvider],
    ['lighter-rh', lighterRhProvider],
  ])('%s getPositions throws AccountNotFound for the account-not-found body', async (_key, create) => {
    overrideFetch(accountNotFound)
    const provider = create()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getPositions({ address: ADDRESS, limit: 50 })
    ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
  })

  it('throws a failed account read', async () => {
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({ code: 29500, message: 'internal server error' }, 500)
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getPositions({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ThirdPartyError })
  })

  it('throws a transport failure on the account read', async () => {
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        throw new TypeError('fetch failed')
      }
      return undefined
    })
    const provider = lighterProvider()
    provider.bind({
      config: { ...STUB_CLIENT.config, retry: false },
    } as PerpsSDKClient)
    await expect(provider.getPositions({ address: ADDRESS })).rejects.toThrow(
      new TypeError('fetch failed')
    )
  })

  it('throws a failed market registry sync', async () => {
    overrideFetch((url) =>
      url.includes('backend.test/v1/perps/markets')
        ? new Response('boom', { status: 500 })
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getPositions({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.DefaultError,
      message: 'Request failed with status code 500',
    })
  })

  it('keeps the getAccount account-not-found error', async () => {
    overrideFetch(accountNotFound)
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
  })
})

describe('LighterProvider — getAccount margin and PnL totals', () => {
  const isolatedPosition = (
    allocatedMargin: string,
    unrealizedPnl: string
  ) => ({
    market_id: 0,
    symbol: 'BTC',
    initial_margin_fraction: '5.00',
    open_order_count: 0,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '0.001',
    avg_entry_price: '50000',
    position_value: '50',
    unrealized_pnl: unrealizedPnl,
    realized_pnl: '0',
    liquidation_price: '40000',
    total_funding_paid_out: '0',
    margin_mode: 1,
    allocated_margin: allocatedMargin,
    total_discount: '0',
  })

  let positions: ReturnType<typeof isolatedPosition>[]

  beforeEach(() => {
    positions = [isolatedPosition('0.1', '0.1'), isolatedPosition('0.2', '0.2')]
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond({
          ...ACCOUNT_PAYLOAD,
          accounts: [
            {
              ...ACCOUNT_PAYLOAD.accounts[0],
              positions,
            },
          ],
        })
      }
      if (u.includes('/api/v1/apikeys')) {
        return respond(APIKEYS_EMPTY)
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })
  })

  it('sums marginUsed and unrealizedPnl as exact decimals', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toHaveLength(2)
    expect(account.marginUsed).toBe('0.3')
    expect(account.unrealizedPnl).toBe('0.3')
  })

  it('renders a total below 1e-7 as a plain decimal', async () => {
    positions = [
      isolatedPosition('0.00000001', '0.00000001'),
      isolatedPosition('0.00000002', '0.00000002'),
    ]
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.marginUsed).toBe('0.00000003')
    expect(account.unrealizedPnl).toBe('0.00000003')
  })

  it.each([
    [
      'marginUsed',
      'unrealizedPnl',
      isolatedPosition('not-a-decimal', '0.1'),
      '0.2',
    ],
    [
      'unrealizedPnl',
      'marginUsed',
      isolatedPosition('0.1', 'not-a-decimal'),
      '0.2',
    ],
  ] as const)('omits the %s total, keeps %s and the rows, and warns once for a malformed term', async (absent, kept, malformed, keptTotal) => {
    positions = [malformed, isolatedPosition('0.1', '0.1')]
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toHaveLength(2)
    expect(account).not.toHaveProperty(absent)
    expect(account[kept]).toBe(keptTotal)
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe('LighterProvider — getFills authed path', () => {
  it('forwards the read-only token to /api/v1/trades and maps fills', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('pre-created-token'),
    })
    provider.bind(STUB_CLIENT)
    const fills = await provider.getFills({ address: ADDRESS })

    const tradesCall = recorded.find((r) => r.url.includes('/api/v1/trades'))
    expect(tradesCall).toBeDefined()
    expect(authHeader(tradesCall)).toBe('pre-created-token')

    expect(fills.items).toHaveLength(1)
    expect(fills.items[0]).toMatchObject({
      id: '7',
      side: OrderSide.BUY,
      size: '0.5',
      price: '50000',
      liquidity: LiquidityRole.TAKER,
    })
    expect(fills.pagination.hasMore).toBe(false)
  })
})

describe('LighterProvider — getPortfolioHistory', () => {
  const HOUR_SECONDS = 60 * 60
  const DAY_SECONDS = 24 * HOUR_SECONDS
  const HOUR_MS = HOUR_SECONDS * 1_000
  const NOW_SECONDS = 1_741_100_000
  const NOW_MS = NOW_SECONDS * 1_000
  function pnlSnapshot(
    overrides: Partial<LtPnLEntry> & Pick<LtPnLEntry, 'timestamp'>
  ): LtPnLEntry {
    return {
      trade_pnl: 0,
      inflow: 0,
      outflow: 0,
      pool_pnl: 0,
      pool_inflow: 0,
      pool_outflow: 0,
      pool_total_shares: 0,
      spot_inflow: 0,
      spot_outflow: 0,
      staked_lit: 0,
      staking_inflow: 0,
      staking_outflow: 0,
      staking_pnl: 0,
      trade_spot_pnl: 0,
      volume: 0,
      ...overrides,
    }
  }
  /** Two cumulative snapshots ending at the account `portfolioValue` 500. */
  const PNL_PAYLOAD: LtAccountPnL = {
    code: 200,
    resolution: '1h',
    pnl: [
      pnlSnapshot({
        timestamp: NOW_SECONDS - 2 * HOUR_SECONDS,
        trade_pnl: 12.5,
        inflow: 100,
        volume: 2_000,
      }),
      pnlSnapshot({
        timestamp: NOW_SECONDS - HOUR_SECONDS,
        trade_pnl: 9.5,
        trade_spot_pnl: 1.25,
        inflow: 100,
        outflow: 40,
        volume: 2_500,
      }),
    ],
  }
  const EXPECTED_HISTORY = {
    points: [
      {
        timestamp: NOW_MS - 2 * HOUR_MS,
        accountValue: '541.75',
        pnl: '0',
        netTransfers: '0',
      },
      {
        timestamp: NOW_MS - HOUR_MS,
        accountValue: '500',
        pnl: '-1.75',
        netTransfers: '-40',
      },
    ],
    volume: '500',
    totalPnl: '-1.75',
  }
  const pnlCalls = () => recorded.filter((r) => r.url.includes('/api/v1/pnl'))

  beforeEach(() => {
    vi.spyOn(Date, 'now').mockReturnValue(NOW_MS)
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it.each<[PortfolioHistoryRange, string, number, number]>([
    ['24h', '1h', 25, NOW_SECONDS - 25 * HOUR_SECONDS],
    ['7d', '1h', 169, NOW_SECONDS - 169 * HOUR_SECONDS],
    ['30d', '1d', 31, NOW_SECONDS - 31 * DAY_SECONDS],
    ['all', '1d', 1000, 0],
  ])('reads /api/v1/pnl for %s at resolution %s and derives the account value', async (range, resolution, countBack, startTimestamp) => {
    overrideFetch((url) =>
      url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('pre-created-token'),
    })
    provider.bind(STUB_CLIENT)

    const history = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range,
    })

    expect(history).toEqual({ range, ...EXPECTED_HISTORY })
    const [call] = pnlCalls()
    expect(pnlCalls()).toHaveLength(1)
    expect(authHeader(call)).toBe('pre-created-token')
    const query = Object.fromEntries(new URL(call.url).searchParams)
    expect(query).toEqual({
      by: 'index',
      value: '42',
      resolution,
      start_timestamp: String(startTimestamp),
      end_timestamp: String(NOW_SECONDS),
      count_back: String(countBack),
      ignore_transfers: 'false',
    })
  })

  describe.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('range reads on %s', (_key, makeProvider, record) => {
    const START_SECONDS = NOW_SECONDS - 30 * DAY_SECONDS + 71_040
    const START_MS = START_SECONDS * 1_000

    it.each<[PortfolioHistoryRange, string, number, number]>([
      ['24h', '1h', 24, HOUR_SECONDS],
      ['7d', '1h', 168, HOUR_SECONDS],
      ['30d', '1d', 30, DAY_SECONDS],
    ])('includes the first partial bucket in %s PnL with and without bounds', async (range, resolution, buckets, bucketSeconds) => {
      const start = NOW_SECONDS - buckets * bucketSeconds
      const baseline = start - (start % bucketSeconds)
      const snapshots = [
        pnlSnapshot({ timestamp: baseline, volume: 100 }),
        ...Array.from({ length: buckets - 1 }, (_, index) =>
          pnlSnapshot({
            timestamp: baseline + (index + 1) * bucketSeconds,
            trade_pnl: -0.041541,
            volume: 150,
          })
        ),
        pnlSnapshot({
          timestamp: baseline + buckets * bucketSeconds,
          trade_pnl: -1.38018,
          volume: 500,
        }),
      ]
      overrideFetch((url) => {
        if (!url.includes('/api/v1/pnl')) {
          return undefined
        }
        const query = new URL(url).searchParams
        const from = Number(query.get('start_timestamp'))
        const countBack = Number(query.get('count_back'))
        expect(countBack).toBe(buckets + 1)
        // Stress the sizing hint: one fewer snapshot drops the baseline.
        const pnl = snapshots
          .filter(({ timestamp }) => timestamp > from)
          .slice(-countBack)
        return respond({ code: 200, resolution, pnl })
      })
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range,
      })
      const bounded = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range,
        bounds: { start: start * 1_000, end: NOW_MS },
      })

      expect(history.opening).toBeUndefined()
      expect(history.points[0]).toMatchObject({
        timestamp: baseline * 1_000,
        pnl: '0',
        netTransfers: '0',
      })
      expect(history.points[0]).toEqual(bounded.opening)
      expect(history.totalPnl).toBe('-1.38018')
      expect(history.totalPnl).toBe(bounded.totalPnl)
      expect(history.volume).toBe('400')
    })

    it.each<[PortfolioHistoryRange, string, number, number]>([
      ['24h', '1h', 25, START_SECONDS - HOUR_SECONDS],
      ['7d', '1h', 169, START_SECONDS - HOUR_SECONDS],
      ['30d', '1d', 31, START_SECONDS - DAY_SECONDS],
      ['all', '1d', 1000, START_SECONDS - DAY_SECONDS],
    ])('requests %s at resolution %s from one bucket before the start through the end, with count_back %s', async (range, resolution, countBack, startTimestamp) => {
      overrideFetch((url) =>
        url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
      )
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range,
        bounds: { start: START_MS, end: NOW_MS },
      })

      expect(history.opening).toBeUndefined()
      expect(history.points).toEqual(EXPECTED_HISTORY.points)
      const [call] = pnlCalls()
      expect(pnlCalls()).toHaveLength(1)
      expect(Object.fromEntries(new URL(call.url).searchParams)).toEqual({
        by: 'index',
        value: '42',
        resolution,
        start_timestamp: String(startTimestamp),
        end_timestamp: String(NOW_SECONDS),
        count_back: String(countBack),
        ignore_transfers: 'false',
      })
    })

    it('returns the latest snapshot at or before the start as the opening', async () => {
      overrideFetch((url) =>
        url.includes('/api/v1/pnl')
          ? respond({
              code: 200,
              resolution: '1d',
              pnl: [
                pnlSnapshot({ timestamp: START_SECONDS - 71_040, inflow: 100 }),
                pnlSnapshot({
                  timestamp: START_SECONDS - 71_040 + DAY_SECONDS,
                  trade_pnl: 20,
                  inflow: 100,
                }),
              ],
            })
          : undefined
      )
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      const history = await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '30d',
        bounds: { start: START_MS, end: NOW_MS },
      })

      expect(history).toEqual({
        range: '30d',
        opening: {
          timestamp: (START_SECONDS - 71_040) * 1_000,
          accountValue: '480',
          pnl: '0',
          netTransfers: '0',
        },
        points: [
          {
            timestamp: (START_SECONDS - 71_040 + DAY_SECONDS) * 1_000,
            accountValue: '500',
            pnl: '20',
            netTransfers: '0',
          },
        ],
        volume: '0',
        totalPnl: '20',
      })
    })

    it('floors sub-second bounds to whole seconds', async () => {
      overrideFetch((url) =>
        url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
      )
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '30d',
        bounds: { start: START_MS + 999, end: NOW_MS - 1 },
      })

      const [call] = pnlCalls()
      const query = new URL(call.url).searchParams
      expect(query.get('start_timestamp')).toBe(
        String(START_SECONDS - DAY_SECONDS)
      )
      expect(query.get('end_timestamp')).toBe(String(NOW_SECONDS - 1))
    })

    it('sends a start_timestamp of 0 when the bucket before the start is before the epoch', async () => {
      overrideFetch((url) =>
        url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
      )
      const provider = makeProvider({
        storage: await storageWithReadOnlyToken('pre-created-token', record),
      })
      provider.bind(STUB_CLIENT)

      await provider.getPortfolioHistory!({
        address: ADDRESS,
        range: '30d',
        bounds: { start: 0, end: NOW_MS },
      })

      const [call] = pnlCalls()
      const query = new URL(call.url).searchParams
      expect(query.get('start_timestamp')).toBe('0')
      expect(query.get('end_timestamp')).toBe(String(NOW_SECONDS))
      expect(query.get('count_back')).toBe('31')
    })
  })

  it('falls back to the standard token when /api/v1/pnl rejects the read-only token', async () => {
    overrideFetch((url, init) => {
      if (!url.includes('/api/v1/pnl')) {
        return undefined
      }
      return sentToken(init)?.startsWith('ro-')
        ? respond({ code: 21100, message: 'account not found' }, 401)
        : respond(PNL_PAYLOAD)
    })
    const provider = lighterProvider({ storage: await storageWithApiKey() })
    provider.bind(STUB_CLIENT)

    const history = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range: '24h',
    })

    expect(history).toEqual({ range: '24h', ...EXPECTED_HISTORY })
    const calls = pnlCalls()
    expect(calls).toHaveLength(2)
    expect(authHeader(calls[0])).toBe('ro-readonly-lighter')
    expect(authHeader(calls[1])).toMatch(/^std-\d+$/)
  })

  it('falls back to the standard token when /api/v1/pnl answers 200 with code 20013', async () => {
    overrideFetch((url, init) => {
      if (!url.includes('/api/v1/pnl')) {
        return undefined
      }
      return sentToken(init)?.startsWith('ro-')
        ? respond({ code: 20013, message: 'invalid auth string' })
        : respond(PNL_PAYLOAD)
    })
    const provider = lighterProvider({ storage: await storageWithApiKey() })
    provider.bind(STUB_CLIENT)

    const history = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range: '24h',
    })

    expect(history).toEqual({ range: '24h', ...EXPECTED_HISTORY })
    const calls = pnlCalls()
    expect(calls).toHaveLength(2)
    expect(authHeader(calls[0])).toBe('ro-readonly-lighter')
    expect(authHeader(calls[1])).toMatch(/^std-\d+$/)
  })

  it('rejects when the getAccount read fails, although /api/v1/pnl answers', async () => {
    overrideFetch((url) => {
      if (url.includes('/api/v1/accountLimits')) {
        return new Response('boom', { status: 500 })
      }
      return url.includes('/api/v1/pnl') ? respond(PNL_PAYLOAD) : undefined
    })
    const provider = lighterProvider({ storage: await storageWithApiKey() })
    provider.bind(STUB_CLIENT)

    const err = await provider.getPortfolioHistory!({
      address: ADDRESS,
      range: '24h',
    })
      .then(() => undefined)
      .catch((e) => e)
    expect(err).toBeInstanceOf(PerpsError)
    expect(err.code).toBe(PerpsErrorCode.ThirdPartyError)
  })

  it('returns no points when Lighter answers a null pnl list', async () => {
    overrideFetch((url) =>
      url.includes('/api/v1/pnl')
        ? respond({ code: 200, resolution: '1h', pnl: null })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('pre-created-token'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getPortfolioHistory!({ address: ADDRESS, range: '24h' })
    ).resolves.toEqual({
      range: '24h',
      points: [],
      volume: '0',
      totalPnl: undefined,
    })
    expect(pnlCalls()).toHaveLength(1)
  })
})

describe('LighterProvider — direct-REST (no LI.FI backend fallback)', () => {
  it('hits Lighter mainnet by default', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await provider.getAccount({ address: ADDRESS })
    for (const call of recorded) {
      expect(call.url).toMatch(/^https:\/\/mainnet\.zklighter\.elliot\.ai\//)
    }
  })

  it('respects a custom `restUrl` override', async () => {
    const provider = lighterProvider({
      restUrl: 'https://testnet.zklighter.elliot.ai',
    })
    provider.bind(STUB_CLIENT)
    await provider.getAccount({ address: ADDRESS })
    for (const call of recorded) {
      expect(call.url).toMatch(/^https:\/\/testnet\.zklighter\.elliot\.ai\//)
    }
  })
})

describe('LighterProvider — normalisation', () => {
  // getMarketsContext / getAssets normalisation now happens server-side (LI.FI backend
  // calls Lighter directly, maps to generic types, caches in Valkey, returns
  // post-mapped shape). Plugin delegates these methods to the core SDK
  // service, so there's nothing left to normalise in this package.

  it('emits a base64url cursor on getActivity when upstream provides one', async () => {
    // Re-stub fetch to return a deposits cursor
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/deposit/history')) {
        return respond({
          code: 0,
          deposits: [
            {
              id: 'd1',
              asset_id: 3,
              amount: '100',
              timestamp: 1700000000000,
              status: 'completed',
              l1_tx_hash: '0xabc',
            },
          ],
          cursor: 'next-deposits-cursor',
        })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({ code: 0, withdraws: [] })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: [] })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: [] })
      }
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const result = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT],
    })
    expect(result.pagination.hasMore).toBe(true)
    expect(result.pagination.cursor).toBeTypeOf('string')
    expect(result.items).toHaveLength(1)
    const [item] = result.items
    expect(item.type).toBe(ActivityType.DEPOSIT)
    if (item.type !== ActivityType.DEPOSIT) {
      throw new Error('expected a deposit activity')
    }
    expect(item.explorerLink).toBe('https://etherscan.io/tx/0xabc')
  })
})

describe('LighterProvider — getActivity liquidation mapping', () => {
  /** One `/api/v1/liquidations` row, shaped as Lighter's OpenAPI declares it. */
  const liquidationRow = (overrides: {
    type?: string
    trade?: Partial<LtLiqTrade>
    positions?: Record<string, unknown>[]
    totalAccountValue?: string
    riskInfoBefore?: LtLiquidationInfo['risk_info_before']
  }) => ({
    id: 5,
    market_id: 0,
    type: overrides.type ?? 'partial',
    trade: overrides.trade ?? {
      price: '30000.5',
      size: '0.25',
      taker_fee: '1.5',
      maker_fee: '0',
      transaction_time: 1700000000000000,
    },
    info: {
      positions: overrides.positions ?? [
        { market_id: 0, margin_mode: LT_MARGIN_MODE_CROSS },
      ],
      risk_info_before: overrides.riskInfoBefore ?? {
        cross_risk_parameters: {
          total_account_value: overrides.totalAccountValue ?? '4821.75',
        },
      },
    },
    executed_at: 1700000000000,
  })

  const fetchLiquidation = async (
    row: ReturnType<typeof liquidationRow>
  ): Promise<LiquidationActivity> => {
    overrideFetch((u) =>
      u.includes('/api/v1/liquidations')
        ? respond({ code: 0, liquidations: [row] })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const result = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })
    expect(result.items).toHaveLength(1)
    const [item] = result.items
    if (item.type !== ActivityType.LIQUIDATION) {
      throw new Error('expected a liquidation activity')
    }
    return item
  }

  it('never reports the venue liquidation type as a leverage type', async () => {
    const item = await fetchLiquidation(liquidationRow({ type: 'deleverage' }))

    expect(item.leverageType).toBe('cross')
    expect(JSON.stringify(item)).not.toContain('deleverage')
    expect(item.liquidatedPositions).toHaveLength(1)
    expect(item.liquidatedPositions[0].market.id).toBe('0')
  })

  it('reads notional, account value, leverage type and size off the row', async () => {
    const item = await fetchLiquidation(liquidationRow({}))

    expect(item.liquidatedNotionalPosition).toBe('7500.125')
    expect(item.accountValue).toBe('4821.75')
    expect(item.leverageType).toBe('cross')
    expect(item.liquidatedPositions[0].size).toBe('0.25')
  })

  it('reads an isolated leverage type off the row position margin mode', async () => {
    const item = await fetchLiquidation(
      liquidationRow({
        positions: [{ market_id: 0, margin_mode: LT_MARGIN_MODE_ISOLATED }],
      })
    )

    expect(item.leverageType).toBe('isolated')
  })

  it('omits the leverage type when the row carries no position for its market', async () => {
    const item = await fetchLiquidation(
      liquidationRow({
        positions: [{ market_id: 1, margin_mode: LT_MARGIN_MODE_ISOLATED }],
      })
    )

    expect(item).not.toHaveProperty('leverageType')
    expect(item.accountValue).toBe('4821.75')
  })

  it('omits the account value when the snapshot carries no cross risk parameters', async () => {
    const item = await fetchLiquidation(liquidationRow({ riskInfoBefore: {} }))

    expect(item).not.toHaveProperty('accountValue')
    expect(item.leverageType).toBe('cross')
  })

  it('omits the leverage type when the row position carries an unknown margin mode', async () => {
    const item = await fetchLiquidation(
      liquidationRow({ positions: [{ market_id: 0, margin_mode: 7 }] })
    )

    expect(item).not.toHaveProperty('leverageType')
    expect(item.accountValue).toBe('4821.75')
  })

  it('omits the notional when the forced trade carries an unparsable decimal', async () => {
    const item = await fetchLiquidation(
      liquidationRow({
        trade: {
          price: '',
          size: '0.25',
          taker_fee: '0',
          maker_fee: '0',
          transaction_time: 1700000000000000,
        },
      })
    )

    expect(item).not.toHaveProperty('liquidatedNotionalPosition')
    expect(item.liquidatedPositions[0].size).toBe('0.25')
  })

  it('reports the notional as a magnitude for a liquidated short', async () => {
    const item = await fetchLiquidation(
      liquidationRow({
        trade: {
          price: '30000.5',
          size: '-0.25',
          taker_fee: '0',
          maker_fee: '0',
          transaction_time: 1700000000000000,
        },
      })
    )

    expect(item.liquidatedNotionalPosition).toBe('7500.125')
    expect(item.liquidatedPositions[0].size).toBe('-0.25')
  })
})

describe('LighterProvider — getActivity paging never drops rows', () => {
  const depositRow = (id: string, timestampMs: number) => ({
    id,
    asset_id: 3,
    amount: '100',
    timestamp: timestampMs,
    status: 'completed',
    l1_tx_hash: `0x${id}`,
  })

  const withdrawRow = (id: string, timestampMs: number) => ({
    id,
    asset_id: 3,
    amount: '50',
    timestamp: timestampMs,
    status: 'completed',
    l1_tx_hash: `0x${id}`,
  })

  // Deposits paginate over two upstream pages; withdrawals are single-page.
  // A page-1 `limit` below the merged count forces a sliced-off overflow tail
  // whose upstream cursor has already advanced past it.
  const stubPagedHistory = () =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/deposit/history')) {
        if (u.includes('cursor=dep-next')) {
          return respond({
            code: 0,
            deposits: [depositRow('d3', 1700000001000)],
          })
        }
        return respond({
          code: 0,
          deposits: [
            depositRow('d1', 1700000005000),
            depositRow('d2', 1700000004000),
          ],
          cursor: 'dep-next',
        })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({
          code: 0,
          withdraws: [
            withdrawRow('w1', 1700000003000),
            withdrawRow('w2', 1700000002000),
          ],
        })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: [] })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: [] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('returns every row exactly once across paged calls (limit < merged count)', async () => {
    stubPagedHistory()
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const seen: string[] = []
    let cursor: string | undefined
    let pages = 0
    do {
      const page = await provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
        limit: 3,
        ...(cursor === undefined ? {} : { cursor }),
      })
      expect(page.items.length).toBeLessThanOrEqual(3)
      for (const it of page.items) {
        seen.push(it.id)
      }
      cursor = page.pagination.hasMore ? page.pagination.cursor : undefined
      pages += 1
      expect(pages).toBeLessThan(10)
    } while (cursor !== undefined)

    // d1..d3 (3 deposits across two upstream pages) + w1, w2 = 5 rows, each once.
    expect(seen.slice().sort()).toEqual(['d1', 'd2', 'd3', 'w1', 'w2'])
    expect(new Set(seen).size).toBe(seen.length)
  })

  it('keeps hasMore true while a sliced overflow tail remains', async () => {
    stubPagedHistory()
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const page1 = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
      limit: 3,
    })
    expect(page1.items).toHaveLength(3)
    expect(
      (
        page1.items.find((item) => item.id === 'd1') as
          | { explorerLink?: string }
          | undefined
      )?.explorerLink
    ).toBe('https://etherscan.io/tx/0xd1')
    expect(
      (
        page1.items.find((item) => item.id === 'w1') as
          | { explorerLink?: string }
          | undefined
      )?.explorerLink
    ).toBe('https://etherscan.io/tx/0xw1')
    expect(page1.pagination.hasMore).toBe(true)
    expect(page1.pagination.cursor).toBeTypeOf('string')
  })
})

// Live `/api/v1/recentTrades` rows, verbatim: a row that settled no
// transaction carries a 40-byte hash whose trailing 24 bytes are zero.
const PLACEHOLDER_TX_HASH =
  '0000001d6266414e000001a0c3361302000000000000000000000000000000000000000000000000'
const SETTLED_TX_HASH =
  '3981a9639035409777f73feb18bb96c6c07fa55127863e58f2319691924a59b0e448ab560c1b135d'

describe('LighterProvider — getActivity transfer token registry', () => {
  const transferRow = (assetId: number, txHash = '0xfeed') => ({
    id: `tr-${assetId}`,
    from_account_index: 42,
    to_account_index: 99,
    asset_id: assetId,
    amount: '25',
    timestamp: 1700000000000,
    type: 'standard',
    tx_hash: txHash,
    from_route: 'r1',
    to_route: 'r2',
    fee: '0',
  })

  const stubWithTransfer = (assetId: number, txHash?: string) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: [transferRow(assetId, txHash)] })
      }
      if (
        u.includes('/api/v1/deposit/history') ||
        u.includes('/api/v1/withdraw/history')
      ) {
        return respond({ code: 0, deposits: [], withdraws: [] })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: [] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('maps a transfer asset_id to its backend registry entry', async () => {
    stubWithTransfer(3)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    const transfer = items.find((i) => i.type === ActivityType.TRANSFER)
    expect(transfer?.asset).toEqual(
      ASSETS_RESPONSE.assets.find((asset) => asset.id === '3')
    )
    expect(transfer?.fees).toEqual([{ amount: '0', asset: 'USDC' }])
    expect(transfer?.meta).not.toHaveProperty('fee')
  })

  it('rejects an unresolved transfer asset_id', async () => {
    stubWithTransfer(777)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.TRANSFER],
      })
    ).rejects.toThrow(/stale or mis-keyed/)
  })

  it('links a settled transfer tx hash to the Lighter explorer', async () => {
    stubWithTransfer(3, SETTLED_TX_HASH)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    const transfer = items.find((i) => i.type === ActivityType.TRANSFER)
    expect(transfer?.explorerLink).toBe(
      `https://app.lighter.xyz/explorer/logs/${SETTLED_TX_HASH}`
    )
  })

  it('omits the explorer link when Lighter reports a placeholder transfer tx hash', async () => {
    stubWithTransfer(3, PLACEHOLDER_TX_HASH)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    const transfer = items.find((i) => i.type === ActivityType.TRANSFER)
    expect(transfer?.explorerLink).toBeUndefined()
  })

  it('fetches /perps/assets per getActivity call (no client-side memo; backend caches)', async () => {
    stubWithTransfer(3)
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    const tokenCalls = recorded.filter((r) =>
      r.url.includes('backend.test/v1/perps/assets')
    )
    expect(tokenCalls).toHaveLength(2)
  })
})

describe('LighterProvider — getActivity ledger and liquidation surfaces', () => {
  const RH_ASSETS_RESPONSE = {
    assets: [
      {
        providerId: 'lighter-rh',
        id: '4',
        displaySymbol: 'USDG',
        logoURI: 'https://cdn.test/usdg.png',
      },
    ],
  }

  const depositRow = (assetId: number) => ({
    id: 'dep-1',
    asset_id: assetId,
    amount: '100',
    timestamp: 1700000005000,
    status: 'completed',
    l1_tx_hash: '0xdep',
  })

  const withdrawRow = (assetId: number) => ({
    id: 'wdr-1',
    asset_id: assetId,
    amount: '50',
    timestamp: 1700000004000,
    status: 'completed',
    type: 'standard',
    l1_tx_hash: '0xwdr',
  })

  const transferRow = (
    id: string,
    fromAccountIndex: number,
    toAccountIndex: number,
    overrides: { asset_id?: number; fee?: string } = {}
  ) => ({
    id,
    from_account_index: fromAccountIndex,
    to_account_index: toAccountIndex,
    asset_id: overrides.asset_id ?? 3,
    amount: '25',
    timestamp: 1700000003000,
    type: 'standard',
    tx_hash: '0xtr',
    from_route: 'spot',
    to_route: 'perps',
    fee: overrides.fee ?? '0',
  })

  const liquidationRow = (id: number, executedAtMs: number) => ({
    id,
    market_id: 0,
    type: 'partial',
    trade: {
      price: '30000.5',
      size: '0.25',
      taker_fee: '1.5',
      maker_fee: '0',
      transaction_time: executedAtMs * 1000,
    },
    info: {
      positions: [{ market_id: 0, margin_mode: LT_MARGIN_MODE_CROSS }],
      risk_info_before: {
        cross_risk_parameters: { total_account_value: '4821.75' },
      },
    },
    executed_at: executedAtMs,
  })

  interface HistoryStub {
    deposits?: unknown[]
    withdraws?: unknown[]
    liquidations?: unknown[]
    transfers?: unknown[]
    assets?: unknown
  }

  const stubHistory = (history: HistoryStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(history.assets ?? ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/deposit/history')) {
        return respond({ code: 0, deposits: history.deposits ?? [] })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({ code: 0, withdraws: history.withdraws ?? [] })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: history.liquidations ?? [] })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: history.transfers ?? [] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('names the deposit and withdrawal asset from the token registry', async () => {
    stubHistory({ deposits: [depositRow(3)], withdraws: [withdrawRow(3)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    const deposit = items.find((i) => i.type === ActivityType.DEPOSIT)
    const withdrawal = items.find((i) => i.type === ActivityType.WITHDRAWAL)
    expect(deposit).toMatchObject({
      asset: ASSETS_RESPONSE.assets[0],
      amount: '100',
    })
    expect(withdrawal).toMatchObject({
      asset: ASSETS_RESPONSE.assets[0],
      amount: '50',
    })
    // `/withdraw/history` reports no fee, so the field stays absent.
    expect(withdrawal).not.toHaveProperty('fee')
  })

  it.each([
    ActivityType.DEPOSIT,
    ActivityType.WITHDRAWAL,
  ])('rejects an unresolved %s asset without dropping its row', async (type) => {
    stubHistory({ deposits: [depositRow(777)], withdraws: [withdrawRow(777)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getActivity({ address: ADDRESS, type: [type] })
    ).rejects.toThrow(/stale or mis-keyed/)
  })

  it.each([
    ActivityType.DEPOSIT,
    ActivityType.WITHDRAWAL,
    ActivityType.TRANSFER,
  ])('rejects a legacy %s overflow row instead of returning its display string', async (type) => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const cursor = Buffer.from(
      JSON.stringify({
        overflow: [
          {
            id: 'legacy',
            provider: 'lighter',
            timestamp: '2026-01-01T00:00:00Z',
            type,
            asset: 'USDC',
            amount: '1',
            direction: 'IN',
            counterpartyAccountIndex: 7,
          },
        ],
      })
    ).toString('base64url')
    await expect(
      provider.getActivity({ address: ADDRESS, cursor, type: [type] })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('names USDG as the deposit asset on the Robinhood deployment', async () => {
    stubHistory({ deposits: [depositRow(4)], assets: RH_ASSETS_RESPONSE })
    const provider = lighterRhProvider({
      storage: await storageWithReadOnlyToken('tok', RH_STORED_API_KEY),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT],
    })

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      asset: RH_ASSETS_RESPONSE.assets[0],
      amount: '100',
    })
  })

  it('links the mainnet bridge rows to the Ethereum explorer', async () => {
    stubHistory({ deposits: [depositRow(3)], withdraws: [withdrawRow(3)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(items.find((i) => i.type === ActivityType.DEPOSIT)).toMatchObject({
      explorerLink: 'https://etherscan.io/tx/0xdep',
    })
    expect(items.find((i) => i.type === ActivityType.WITHDRAWAL)).toMatchObject(
      { explorerLink: 'https://etherscan.io/tx/0xwdr' }
    )
  })

  it('links the Robinhood bridge rows to the Robinhood Chain explorer', async () => {
    stubHistory({
      deposits: [depositRow(4)],
      withdraws: [withdrawRow(4)],
      assets: RH_ASSETS_RESPONSE,
    })
    const provider = lighterRhProvider({
      storage: await storageWithReadOnlyToken('tok', RH_STORED_API_KEY),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(items.find((i) => i.type === ActivityType.DEPOSIT)).toMatchObject({
      explorerLink: 'https://robin.etherscan.io/tx/0xdep',
    })
    expect(items.find((i) => i.type === ActivityType.WITHDRAWAL)).toMatchObject(
      { explorerLink: 'https://robin.etherscan.io/tx/0xwdr' }
    )
  })

  it.each([
    ['lighter', lighterProvider, 3, STORED_API_KEY, ASSETS_RESPONSE],
    ['lighter-rh', lighterRhProvider, 4, RH_STORED_API_KEY, RH_ASSETS_RESPONSE],
  ] as const)('%s deposit rows carry the L1 hash and the venue status', async (_key, create, assetId, apiKey, assets) => {
    const row = (id: string, status: string, l1TxHash: string) => ({
      ...depositRow(assetId),
      id,
      status,
      l1_tx_hash: l1TxHash,
    })
    stubHistory({
      deposits: [
        row('pending', 'pending', '0xd1'),
        row('completed', 'completed', '0xd2'),
        row('failed', 'failed', '0xd3'),
        row('claimable', 'claimable', '0xd4'),
        row('undocumented', 'refunded', '0xd5'),
        row('no-hash', 'completed', ''),
      ],
      assets,
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT],
    })
    const byId = new Map(items.map((i) => [i.id, i]))

    expect(byId.get('pending')).toMatchObject({
      txHash: '0xd1',
      status: DepositStatus.PENDING,
    })
    expect(byId.get('completed')).toMatchObject({
      txHash: '0xd2',
      status: DepositStatus.CREDITED,
    })
    expect(byId.get('failed')).toMatchObject({
      txHash: '0xd3',
      status: DepositStatus.FAILED,
    })
    expect(byId.get('claimable')).toMatchObject({
      txHash: '0xd4',
      status: DepositStatus.FAILED,
    })
    expect(byId.get('undocumented')).toMatchObject({ txHash: '0xd5' })
    expect(byId.get('undocumented')).not.toHaveProperty('status')
    expect(byId.get('no-hash')).toMatchObject({
      status: DepositStatus.CREDITED,
    })
    expect(byId.get('no-hash')).not.toHaveProperty('txHash')
  })

  it('excludes a same-account route move from the transfer feed', async () => {
    stubHistory({
      transfers: [
        transferRow('own-route-move', 42, 42),
        transferRow('t1', 42, 99),
      ],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    expect(items.map((i) => i.id)).toEqual(['t1'])
  })

  it('reports the transfer fee on fees and no longer on meta', async () => {
    stubHistory({ transfers: [transferRow('t1', 42, 99, { fee: '0.25' })] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    const [transfer] = items
    if (transfer.type !== ActivityType.TRANSFER) {
      throw new Error('expected a transfer activity')
    }
    expect(transfer.fees).toEqual([{ amount: '0.25', asset: 'USDC' }])
    expect(transfer.meta).not.toHaveProperty('fee')
  })

  it('keeps a reported zero transfer fee', async () => {
    stubHistory({ transfers: [transferRow('t1', 42, 99, { fee: '0' })] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    const [transfer] = items
    if (transfer.type !== ActivityType.TRANSFER) {
      throw new Error('expected a transfer activity')
    }
    expect(transfer.fees).toEqual([{ amount: '0', asset: 'USDC' }])
    expect(transfer.meta).not.toHaveProperty('fee')
  })

  it('names the settlement asset as the fee asset when the row moves a spot token', async () => {
    stubHistory({
      transfers: [transferRow('t1', 42, 99, { asset_id: 0, fee: '0.4' })],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    const [transfer] = items
    if (transfer.type !== ActivityType.TRANSFER) {
      throw new Error('expected a transfer activity')
    }
    expect(transfer.asset).toEqual(ASSETS_RESPONSE.assets[1])
    expect(transfer.fees).toEqual([{ amount: '0.4', asset: 'USDC' }])
    expect(transfer.meta).not.toHaveProperty('fee')
  })

  it('names USDG as the transfer fee asset on the Robinhood deployment', async () => {
    stubHistory({
      transfers: [transferRow('t1', 42, 99, { asset_id: 4, fee: '0.5' })],
      assets: RH_ASSETS_RESPONSE,
    })
    const provider = lighterRhProvider({
      storage: await storageWithReadOnlyToken('tok', RH_STORED_API_KEY),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })

    const [transfer] = items
    if (transfer.type !== ActivityType.TRANSFER) {
      throw new Error('expected a transfer activity')
    }
    expect(transfer.fees).toEqual([{ amount: '0.5', asset: 'USDG' }])
    expect(transfer.meta).not.toHaveProperty('fee')
  })

  it('reports the liquidation metrics Lighter carries on the row', async () => {
    stubHistory({ liquidations: [liquidationRow(7, 1700000002000)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(items).toHaveLength(1)
    const [liquidation] = items
    if (liquidation.type !== ActivityType.LIQUIDATION) {
      throw new Error('expected a liquidation activity')
    }
    expect(liquidation.liquidatedNotionalPosition).toBe('7500.125')
    expect(liquidation.accountValue).toBe('4821.75')
    expect(liquidation.leverageType).toBe('cross')
    expect(liquidation.liquidatedPositions).toHaveLength(1)
    expect(liquidation.liquidatedPositions[0].market.id).toBe('0')
    expect(liquidation.liquidatedPositions[0].size).toBe('0.25')
  })

  it('keeps liquidation rows that share a timestamp separate', async () => {
    stubHistory({
      liquidations: [
        liquidationRow(7, 1700000002000),
        liquidationRow(8, 1700000002000),
      ],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(items.map((i) => i.id)).toEqual(['liquidation-7', 'liquidation-8'])
  })

  it('skips the market list for a ledger-only request', async () => {
    stubHistory({ deposits: [depositRow(3)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(
      recorded.some((r) => r.url.includes('backend.test/v1/perps/markets'))
    ).toBe(false)
    expect(
      recorded.some((r) => r.url.includes('backend.test/v1/perps/assets'))
    ).toBe(true)
    expect(recorded.some((r) => r.url.includes('/api/v1/liquidations'))).toBe(
      false
    )
  })

  it('skips the asset list for a liquidation-only request', async () => {
    stubHistory({ liquidations: [liquidationRow(7, 1700000002000)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })

    expect(
      recorded.some((r) => r.url.includes('backend.test/v1/perps/assets'))
    ).toBe(false)
    expect(
      recorded.some((r) => r.url.includes('backend.test/v1/perps/markets'))
    ).toBe(true)
    expect(
      recorded.some((r) => r.url.includes('/api/v1/deposit/history'))
    ).toBe(false)
  })

  it('pages the ledger and liquidation filters independently without leaking rows', async () => {
    stubHistory({
      deposits: [depositRow(3)],
      withdraws: [withdrawRow(3)],
      liquidations: [
        liquidationRow(7, 1700000002000),
        liquidationRow(8, 1700000001000),
      ],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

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

    const ledger = await drain([ActivityType.DEPOSIT, ActivityType.WITHDRAWAL])
    const liquidations = await drain([ActivityType.LIQUIDATION])

    expect(ledger).toEqual(['dep-1', 'wdr-1'])
    expect(liquidations).toEqual(['liquidation-7', 'liquidation-8'])
  })
})

describe('LighterProvider — getDepositStatus', () => {
  const DEPOSIT_TX = `0x${'ab'.repeat(32)}`
  const OTHER_TX = `0x${'cd'.repeat(32)}`

  const depositRow = (id: string, status: string, l1TxHash: string) => ({
    id,
    asset_id: 3,
    amount: '100',
    timestamp: 1700000005000,
    status,
    l1_tx_hash: l1TxHash,
  })

  /** Serves `pages` in sequence, keyed by the `cursor` each page answers. */
  const stubDepositPages = (
    pages: Record<string, { deposits: unknown[]; cursor: string }>
  ) =>
    overrideFetch((url) => {
      if (!url.includes('/api/v1/deposit/history')) {
        return undefined
      }
      const cursor = new URL(url).searchParams.get('cursor') ?? ''
      const page = pages[cursor]
      if (page === undefined) {
        throw new Error(`Unexpected deposit history cursor: ${cursor}`)
      }
      return respond({ code: 200, ...page })
    })

  const depositHistoryRequests = (): URLSearchParams[] =>
    recorded
      .filter((r) => r.url.includes('/api/v1/deposit/history'))
      .map((r) => new URL(r.url).searchParams)

  const accountNotFound: FetchOverride = (url) =>
    url.includes('/api/v1/account?')
      ? respond({ code: 21100, message: 'account not found' }, 400)
      : undefined

  it.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('%s resolves the status of the row whose l1_tx_hash matches, in any case', async (_key, create, apiKey) => {
    stubDepositPages({
      '': {
        deposits: [
          depositRow('other', 'pending', OTHER_TX),
          depositRow('match', 'completed', DEPOSIT_TX.toUpperCase()),
        ],
        cursor: '',
      },
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBe(DepositStatus.CREDITED)
    const [request] = depositHistoryRequests()
    expect(request?.get('account_index')).toBe('42')
    expect(request?.get('l1_address')).toBe(ADDRESS)
    expect(request?.has('cursor')).toBe(false)
  })

  it.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('%s reads further pages with the cursor until a row matches', async (_key, create, apiKey) => {
    stubDepositPages({
      '': { deposits: [depositRow('a', 'completed', OTHER_TX)], cursor: 'c2' },
      c2: { deposits: [], cursor: 'c3' },
      c3: { deposits: [depositRow('b', 'pending', DEPOSIT_TX)], cursor: 'c4' },
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBe(DepositStatus.PENDING)
    expect(depositHistoryRequests().map((p) => p.get('cursor'))).toEqual([
      null,
      'c2',
      'c3',
    ])
  })

  it.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('%s resolves undefined when no row matches before the history ends', async (_key, create, apiKey) => {
    stubDepositPages({
      '': { deposits: [depositRow('a', 'completed', OTHER_TX)], cursor: 'c2' },
      c2: { deposits: [depositRow('b', 'failed', OTHER_TX)], cursor: '' },
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBeUndefined()
    expect(depositHistoryRequests()).toHaveLength(2)
  })

  it.each([
    ['lighter', lighterProvider, STORED_API_KEY],
    ['lighter-rh', lighterRhProvider, RH_STORED_API_KEY],
  ] as const)('%s maps a claimable deposit to FAILED', async (_key, create, apiKey) => {
    stubDepositPages({
      '': {
        deposits: [depositRow('a', 'claimable', DEPOSIT_TX)],
        cursor: '',
      },
    })
    const provider = create({
      storage: await storageWithReadOnlyToken('tok', apiKey),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBe(DepositStatus.FAILED)
  })

  it.each([
    ['lighter', lighterProvider],
    ['lighter-rh', lighterRhProvider],
  ] as const)('%s resolves undefined without a credential when no Lighter account exists', async (_key, create) => {
    overrideFetch(accountNotFound)
    const provider = create()
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBeUndefined()
    expect(depositHistoryRequests()).toEqual([])
  })

  it.each([
    ['lighter', lighterProvider],
    ['lighter-rh', lighterRhProvider],
  ] as const)('%s throws SetupRequired for an existing account without a credential', async (_key, create) => {
    const provider = create()
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
    expect(depositHistoryRequests()).toEqual([])
  })
  it('resolves undefined for an empty txHash without a venue read', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({ address: ADDRESS, chainId: 1, txHash: '' })
    ).resolves.toBeUndefined()
    expect(recorded.filter((r) => r.url.includes('/api/v1/'))).toEqual([])
  })

  it('ends the scan when the venue repeats a cursor', async () => {
    stubDepositPages({
      '': { deposits: [depositRow('a', 'completed', OTHER_TX)], cursor: 'c2' },
      c2: { deposits: [depositRow('b', 'pending', OTHER_TX)], cursor: 'c2' },
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBeUndefined()
    expect(depositHistoryRequests().map((p) => p.get('cursor'))).toEqual([
      null,
      'c2',
    ])
  })

  it('ends the scan on a page with null deposits and no cursor', async () => {
    overrideFetch((url) =>
      url.includes('/api/v1/deposit/history')
        ? respond({ code: 200, deposits: null })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBeUndefined()
    expect(depositHistoryRequests()).toHaveLength(1)
  })

  it('restarts the scan from the first page with a fresh token after a 61006 revocation', async () => {
    const storage = await storageWithApiKey()
    let createCount = 0
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/tokens/create')) {
        createCount += 1
        return respond(
          readOnlyTokenResponse(createCount === 1 ? 'ro-stale' : 'ro-fresh')
        )
      }
      if (url.includes('/api/v1/tokens?')) {
        return respond({ code: 200, api_tokens: [] })
      }
      if (!url.includes('/api/v1/deposit/history')) {
        return undefined
      }
      if (new URL(url).searchParams.get('cursor') === null) {
        return respond({
          code: 200,
          deposits: [depositRow('a', 'completed', OTHER_TX)],
          cursor: 'c2',
        })
      }
      return sentToken(init) === 'ro-stale'
        ? respond(
            { code: 61006, message: 'api token has already been revoked' },
            400
          )
        : respond({
            code: 200,
            deposits: [depositRow('b', 'pending', DEPOSIT_TX)],
            cursor: '',
          })
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getDepositStatus!({
        address: ADDRESS,
        chainId: 1,
        txHash: DEPOSIT_TX,
      })
    ).resolves.toBe(DepositStatus.PENDING)
    expect(createCount).toBe(2)
    expect(depositHistoryRequests().map((p) => p.get('cursor'))).toEqual([
      null,
      'c2',
      null,
      'c2',
    ])
  })
})

describe('LighterProvider — getActivity unresolvable market rows', () => {
  // The market registry is cached per client and warns once per unresolved id,
  // so every test needs its own client to see its own warning.
  let client: PerpsSDKClient
  beforeEach(() => {
    client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
  })

  const DELISTED_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: '1',
    isDelisted: true,
    baseAsset: {
      ...MARKETS_RESPONSE.markets[0].baseAsset,
      id: '1',
      displaySymbol: 'OLD',
    },
  }

  const fundingRow = (fundingId: number, marketId: number) => ({
    timestamp: 1700000006,
    market_id: marketId,
    funding_id: fundingId,
    change: '-1.25',
    rate: '0.0001',
    position_size: '0.5',
    position_side: 'long',
  })

  const liquidationRow = (id: number, marketId: number) => ({
    id,
    market_id: marketId,
    type: 'partial',
    trade: {
      price: '30000.5',
      size: '0.25',
      taker_fee: '1.5',
      maker_fee: '0',
      transaction_time: 1700000002000000,
    },
    info: {
      positions: [{ market_id: marketId, margin_mode: LT_MARGIN_MODE_CROSS }],
      risk_info_before: {
        cross_risk_parameters: { total_account_value: '4821.75' },
      },
    },
    executed_at: 1700000002000,
  })

  const depositRow = {
    id: 'dep-1',
    asset_id: 3,
    amount: '100',
    timestamp: 1700000005000,
    status: 'completed',
    l1_tx_hash: '0xdep',
  }

  const withdrawRow = {
    id: 'wdr-1',
    asset_id: 3,
    amount: '50',
    timestamp: 1700000004000,
    status: 'completed',
    type: 'standard',
    l1_tx_hash: '0xwdr',
  }

  const transferRow = {
    id: 'tr-1',
    from_account_index: 42,
    to_account_index: 99,
    asset_id: 3,
    amount: '25',
    timestamp: 1700000003000,
    type: 'standard',
    tx_hash: '0xtr',
    from_route: 'spot',
    to_route: 'perps',
    fee: '0',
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
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(history.markets ?? MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/deposit/history')) {
        return respond({ code: 0, deposits: [depositRow] })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({ code: 0, withdraws: [withdrawRow] })
      }
      if (u.includes('/api/v1/positionFunding')) {
        if (history.fundingStatus !== undefined) {
          return respond(
            { code: 500, message: 'upstream down' },
            history.fundingStatus
          )
        }
        return respond({ code: 0, position_fundings: history.fundings ?? [] })
      }
      if (u.includes('/api/v1/liquidations')) {
        if (history.liquidationStatus !== undefined) {
          return respond(
            { code: 500, message: 'upstream down' },
            history.liquidationStatus
          )
        }
        return respond({ code: 0, liquidations: history.liquidations ?? [] })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: [transferRow] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('drops a funding row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({ fundings: [fundingRow(1, 999)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      limit: 50,
    })

    expect(items.map((i) => i.id)).toEqual(['dep-1', 'wdr-1', 'tr-1'])
    expect(warn).toHaveBeenCalledWith("[lighter] unknown market id '999'")
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('drops a funding row whose rate does not match the decimal pattern', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({ fundings: [{ ...fundingRow(3, 0), rate: '' }] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      limit: 50,
    })

    expect(items.map((i) => i.id)).toEqual(['dep-1', 'wdr-1', 'tr-1'])
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('drops a liquidation row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubHistory({ liquidations: [liquidationRow(7, 998)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      limit: 50,
    })

    expect(items.map((i) => i.id)).toEqual(['dep-1', 'wdr-1', 'tr-1'])
    expect(warn).toHaveBeenCalledWith("[lighter] unknown market id '998'")
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('keeps a funding row and a liquidation row on a delisted market', async () => {
    stubHistory({
      markets: { markets: [...MARKETS_RESPONSE.markets, DELISTED_MARKET] },
      fundings: [fundingRow(2, 1)],
      liquidations: [liquidationRow(8, 1)],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      limit: 50,
    })

    expect(items.map((i) => i.id)).toContain('funding-2')
    expect(items.map((i) => i.id)).toContain('liquidation-8')

    const funding = items.find((i) => i.id === 'funding-2')
    expect(funding).toMatchObject({
      type: ActivityType.FUNDING,
      market: { id: '1', isDelisted: true },
      fundingRate: '0.000001',
    })
    const liquidation = items.find((i) => i.id === 'liquidation-8')
    expect(liquidation).toMatchObject({
      type: ActivityType.LIQUIDATION,
      liquidatedPositions: [{ market: { id: '1', isDelisted: true } }],
    })
  })

  it('propagates a failed funding fetch instead of returning an empty feed', async () => {
    stubHistory({ fundingStatus: 400 })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    await expect(
      provider.getActivity({ address: ADDRESS, limit: 50 })
    ).rejects.toThrow(PerpsError)
  })

  it('propagates a failed liquidation fetch instead of returning an empty feed', async () => {
    stubHistory({ liquidationStatus: 400 })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    await expect(
      provider.getActivity({ address: ADDRESS, limit: 50 })
    ).rejects.toThrow(PerpsError)
  })
})

describe('LighterProvider — getOrder', () => {
  it('rejects tx-hash-shaped ids with OrderNotFound + guidance', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const txHashShape = '0'.repeat(80) // valid 80-hex shape
    await expect(
      provider.getOrder({ address: ADDRESS, id: txHashShape })
    ).rejects.toThrow(/looks like a tx hash/)
  })
})

describe('LighterProvider — one-call order reads', () => {
  // A market 33 order index above 2^53: `JSON.parse` rounds the numeric twin
  // to ...276, so only the string twin carries the exact id.
  const UNSAFE_ORDER_ID = '9570149379440277'
  const UNSAFE_ORDER_ID_PARSED = 9570149379440276

  const TWO_MARKETS_RESPONSE = {
    markets: [
      MARKETS_RESPONSE.markets[0],
      {
        ...MARKETS_RESPONSE.markets[0],
        id: '1',
        baseAsset: {
          providerId: 'lighter',
          id: '1',
          displaySymbol: 'ETH',
          logoURI: '',
        },
      },
    ],
  }

  const makePosition = (marketId: number) => ({
    market_id: marketId,
    symbol: marketId === 0 ? 'BTC' : 'ETH',
    initial_margin_fraction: '5.00',
    open_order_count: 1,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '1.0',
    avg_entry_price: '50000',
    position_value: '50000',
    unrealized_pnl: '10',
    realized_pnl: '0',
    liquidation_price: '40000',
    total_funding_paid_out: '0',
    margin_mode: 0,
    allocated_margin: '2500',
    total_discount: '0',
  })

  const ACCOUNT_IN_TWO_MARKETS = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [makePosition(0), makePosition(1)],
      },
    ],
  }

  const makeOrder = (overrides: Record<string, unknown>) => ({
    order_index: 900,
    client_order_index: 7,
    order_id: '900',
    client_order_id: '7',
    market_index: 0,
    owner_account_index: 42,
    initial_base_amount: '0.1',
    price: '50000',
    nonce: 1,
    remaining_base_amount: '0.1',
    is_ask: false,
    filled_base_amount: '0',
    filled_quote_amount: '0',
    side: 'buy',
    type: 'limit',
    time_in_force: 'good_till_time',
    reduce_only: false,
    trigger_price: '',
    order_expiry: 0,
    status: 'open',
    trigger_status: 'na',
    trigger_time: 0,
    parent_order_index: 0,
    parent_order_id: '',
    to_trigger_order_id_0: '',
    to_trigger_order_id_1: '',
    to_cancel_order_id_0: '',
    block_height: 1,
    timestamp: 1700000000000,
    created_at: 1700000000,
    updated_at: 1700000000,
    transaction_time: 1_700_000_000_000_000,
    ...overrides,
  })

  const requestsTo = (path: string): Recorded[] =>
    recorded.filter((r) => r.url.includes(path))

  const boundProvider = async (): Promise<LighterPerpsProvider> => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    return provider
  }

  it('reads every market through a single wildcard accountActiveOrders request', async () => {
    overrideFetch((u) => {
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(TWO_MARKETS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_IN_TWO_MARKETS)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({
          code: 0,
          next_cursor: '',
          orders: [
            makeOrder({ order_index: 900, order_id: '900', market_index: 0 }),
            makeOrder({ order_index: 901, order_id: '901', market_index: 1 }),
          ],
        })
      }
      return undefined
    })

    const orders = await (await boundProvider()).getOrders({ address: ADDRESS })

    const active = requestsTo('/api/v1/accountActiveOrders')
    expect(active).toHaveLength(1)
    expect(active[0].url).toContain(`market_id=${LIGHTER_ALL_MARKETS_WILDCARD}`)
    expect(orders.orders.map((o) => o.orderId)).toEqual(['900', '901'])
    expect(orders.orders.map((o) => o.market.baseAsset.displaySymbol)).toEqual([
      'BTC',
      'ETH',
    ])
  })

  it('keeps a single filtered request when a marketId is given', async () => {
    overrideFetch((u) => {
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(TWO_MARKETS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_IN_TWO_MARKETS)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({
          code: 0,
          next_cursor: '',
          orders: [
            makeOrder({ order_index: 901, order_id: '901', market_index: 1 }),
          ],
        })
      }
      return undefined
    })

    const orders = await (await boundProvider()).getOrders({
      address: ADDRESS,
      marketId: '1',
    })

    const active = requestsTo('/api/v1/accountActiveOrders')
    expect(active).toHaveLength(1)
    expect(active[0].url).toContain('market_id=1')
    expect(orders.orders.map((o) => o.orderId)).toEqual(['901'])
  })

  it('resolves an active order by client order index through one accountOrders request', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({ client_order_index: 7, client_order_id: '7' }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}7`,
    })

    expect(order.orderId).toBe('900')
    expect(order.status).toBe(OrderStatus.OPEN)
    const lookups = requestsTo('/api/v1/accountOrders')
    expect(lookups).toHaveLength(1)
    expect(lookups[0].url).toContain('client_order_indexes=7')
    expect(requestsTo('/api/v1/accountActiveOrders')).toEqual([])
    expect(requestsTo('/api/v1/accountInactiveOrders')).toEqual([])
  })

  it('resolves a filled order by client order index through one accountOrders request', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({
                client_order_index: 8,
                client_order_id: '8',
                status: 'filled',
                remaining_base_amount: '0',
                filled_base_amount: '0.1',
                filled_quote_amount: '5000',
              }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}8`,
    })

    expect(order.status).toBe(OrderStatus.FILLED)
    expect(order.filledSize).toBe('0.1')
    expect(requestsTo('/api/v1/accountOrders')).toHaveLength(1)
    expect(requestsTo('/api/v1/accountActiveOrders')).toEqual([])
    expect(requestsTo('/api/v1/accountInactiveOrders')).toEqual([])
  })

  it('prefers the live row when a client order index matches more than one', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({
                client_order_index: 7,
                client_order_id: '7',
                order_index: 800,
                order_id: '800',
                status: 'canceled',
              }),
              makeOrder({
                client_order_index: 7,
                client_order_id: '7',
                order_index: 901,
                order_id: '901',
              }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}7`,
    })

    expect(order.orderId).toBe('901')
    expect(order.status).toBe(OrderStatus.OPEN)
    expect(requestsTo('/api/v1/accountOrders')).toHaveLength(1)
  })

  it('ignores an accountOrders row whose client order index differs', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({ client_order_index: 9, client_order_id: '9' }),
            ],
          })
        : undefined
    )

    await expect(
      (await boundProvider()).getOrder({
        address: ADDRESS,
        id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}7`,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
  })

  it('reports OrderNotFound when the accountOrders list is null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({ code: 200, orders: null })
        : undefined
    )

    await expect(
      (await boundProvider()).getOrder({
        address: ADDRESS,
        id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}7`,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
    expect(requestsTo('/api/v1/accountOrders')).toHaveLength(1)
  })

  it('rejects a client-order-index id whose suffix is not a decimal integer', async () => {
    await expect(
      (await boundProvider()).getOrder({
        address: ADDRESS,
        id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}abc`,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    expect(requestsTo('/api/v1/accountOrders')).toEqual([])
  })

  it('resolves a bare order_index off the active orders without an accountOrders request', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountActiveOrders')
        ? respond({ code: 0, next_cursor: '', orders: [makeOrder({})] })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: '900',
    })

    expect(order.orderId).toBe('900')
    expect(requestsTo('/api/v1/accountActiveOrders')).toHaveLength(1)
    expect(requestsTo('/api/v1/accountOrders')).toEqual([])
  })

  it('matches a bare order id above 2^53 on order_id, not the rounded order_index', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountActiveOrders')
        ? respond({
            code: 0,
            next_cursor: '',
            orders: [
              makeOrder({
                order_index: UNSAFE_ORDER_ID_PARSED,
                order_id: UNSAFE_ORDER_ID,
              }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: UNSAFE_ORDER_ID,
    })

    expect(order.orderId).toBe(UNSAFE_ORDER_ID)
    expect(requestsTo('/api/v1/accountInactiveOrders')).toEqual([])
  })

  it('matches a client order index above 2^53 on client_order_id', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountOrders')
        ? respond({
            code: 200,
            orders: [
              makeOrder({
                client_order_index: UNSAFE_ORDER_ID_PARSED,
                client_order_id: UNSAFE_ORDER_ID,
              }),
            ],
          })
        : undefined
    )

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: `${LIGHTER_CLIENT_ORDER_INDEX_ID_PREFIX}${UNSAFE_ORDER_ID}`,
    })

    expect(order.clientOrderId).toBe(UNSAFE_ORDER_ID)
  })

  it('falls back to the inactive orders for an order_index that no longer rests', async () => {
    overrideFetch((u) => {
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({ code: 0, next_cursor: '', orders: [] })
      }
      if (u.includes('/api/v1/accountInactiveOrders')) {
        return respond({
          code: 0,
          next_cursor: '',
          orders: [makeOrder({ status: 'filled' })],
        })
      }
      return undefined
    })

    const order = await (await boundProvider()).getOrder({
      address: ADDRESS,
      id: '900',
    })

    expect(order.status).toBe(OrderStatus.FILLED)
    expect(requestsTo('/api/v1/accountInactiveOrders')).toHaveLength(1)
    expect(requestsTo('/api/v1/accountOrders')).toEqual([])
  })
})

describe('LighterProvider — getFills logos and realized PnL', () => {
  const BTC_LOGO = 'https://cdn.test/btc.svg'
  const MARKETS_WITH_LOGO = {
    markets: [
      {
        ...MARKETS_RESPONSE.markets[0],
        baseAsset: {
          ...MARKETS_RESPONSE.markets[0].baseAsset,
          logoURI: BTC_LOGO,
        },
      },
    ],
  }

  // Viewer (account 42) closes a long: was long 1 @ entry 40000, sells 1 @
  // 50000 → realized PnL (50000 - 40000) × 1 = 10000.
  const REDUCING_TRADE = {
    trade_id: 9,
    trade_id_str: '9',
    tx_hash: '0xfeed',
    type: 'trade',
    market_id: 0,
    size: '1',
    price: '50000',
    usd_amount: '50000',
    ask_id: 7,
    bid_id: 8,
    ask_id_str: '7',
    bid_id_str: '8',
    ask_client_id_str: '0',
    bid_client_id_str: '0',
    ask_account_id: 42,
    bid_account_id: 0,
    is_maker_ask: false,
    block_height: 1,
    timestamp: 1_700_000_000_000,
    taker_fee: 0.5,
    maker_fee: 0.2,
    // µs, not ms — `timestamp` above is the millisecond field.
    transaction_time: 1_700_000_000_034_471,
    taker_position_size_before: '1',
    maker_position_size_before: '0',
    taker_entry_quote_before: '40000',
    maker_entry_quote_before: '0',
  }

  it('threads the backend registry logoURI onto fills and derives realizedPnl', async () => {
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_LOGO)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/trades')) {
        return respond({ code: 0, next_cursor: '', trades: [REDUCING_TRADE] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)
    const result = await provider.getFills({ address: ADDRESS })

    expect(result.items).toHaveLength(1)
    expect(result.items[0].market.baseAsset.logoURI).toBe(BTC_LOGO)
    expect(result.items[0].realizedPnl).toBe('10000')
  })
})

describe('LighterProvider — getFills unresolvable market rows', () => {
  // The market registry is cached per client and warns once per unresolved id,
  // so every test needs its own client to see its own warning.
  let client: PerpsSDKClient
  beforeEach(() => {
    client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
  })

  const DELISTED_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: '1',
    isDelisted: true,
    baseAsset: {
      ...MARKETS_RESPONSE.markets[0].baseAsset,
      id: '1',
      displaySymbol: 'OLD',
    },
  }

  const tradeRow = (tradeId: number, marketId: number) => ({
    ...TRADES_RESPONSE.trades[0],
    trade_id: tradeId,
    trade_id_str: String(tradeId),
    market_id: marketId,
  })

  interface TradesStub {
    trades?: unknown[]
    markets?: unknown
    tradesStatus?: number
  }

  const stubTrades = (stub: TradesStub) =>
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      recorded.push({ url: u })
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(stub.markets ?? MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_PAYLOAD)
      }
      if (u.includes('/api/v1/trades')) {
        if (stub.tradesStatus !== undefined) {
          return respond(
            { code: 500, message: 'upstream down' },
            stub.tradesStatus
          )
        }
        return respond({ code: 0, next_cursor: '', trades: stub.trades ?? [] })
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })

  it('drops a trade row whose market the registry cannot resolve', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    stubTrades({ trades: [tradeRow(7, 999), tradeRow(8, 0)] })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getFills({ address: ADDRESS })

    expect(items.map((i) => i.id)).toEqual(['8'])
    expect(warn).toHaveBeenCalledWith("[lighter] unknown market id '999'")
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })

  it('keeps a fill on a delisted market', async () => {
    stubTrades({
      markets: { markets: [...MARKETS_RESPONSE.markets, DELISTED_MARKET] },
      trades: [tradeRow(9, 1)],
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    const { items } = await provider.getFills({ address: ADDRESS })

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      id: '9',
      market: { id: '1', isDelisted: true },
    })
  })

  it('propagates a failed trades fetch instead of returning an empty page', async () => {
    stubTrades({ tradesStatus: 400 })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(client)

    await expect(provider.getFills({ address: ADDRESS })).rejects.toThrow(
      PerpsError
    )
  })
})

describe('LighterProvider — accountExists', () => {
  it('returns true when the account resolves', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(provider.accountExists({ address: ADDRESS })).resolves.toBe(
      true
    )
  })

  it('returns false when Lighter reports the account-not-found body code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('/api/v1/account?')) {
          return respond({ code: LIGHTER_CODE_ACCOUNT_NOT_FOUND }, 400)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(provider.accountExists({ address: ADDRESS })).resolves.toBe(
      false
    )
  })

  it('rethrows on a non-account-not-found account error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('/api/v1/account?')) {
          return new Response('boom', { status: 500 })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(provider.accountExists({ address: ADDRESS })).rejects.toThrow()
  })
})

describe('LighterProvider — getDepositFlow', () => {
  it('swaps into venue collateral when the account resolves', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({ kind: 'lifiSwap', destination: LIGHTER_USDC })
  })

  it('runs the account-opening pipeline when the account does not exist', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('/api/v1/account?')) {
          return respond({ code: LIGHTER_CODE_ACCOUNT_NOT_FOUND }, 400)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'venueDepositPipeline',
      chainId: ETHEREUM_USDC.chainId,
      gasAsset: ETHEREUM_NATIVE_GAS,
      collateral: ETHEREUM_USDC,
      bridgeAction: ActionType.DEPOSIT,
      gasUnits: { approve: 55_546, deposit: 288_649 },
    })
  })

  it('deposits through the venue when the Robinhood account resolves', async () => {
    const provider = lighterRhProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).resolves.toEqual({
      kind: 'venueDepositPipeline',
      chainId: ROBINHOOD_USDG.chainId,
      gasAsset: ROBINHOOD_NATIVE_GAS,
      collateral: ROBINHOOD_USDG,
      bridgeAction: ActionType.DEPOSIT,
      gasUnits: { approve: 58_356, deposit: 294_026 },
    })
  })

  it('propagates a non-account-not-found probe error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('/api/v1/account?')) {
          return new Response('boom', { status: 500 })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getDepositFlow!({ address: ADDRESS })
    ).rejects.toThrow()
  })
})

describe('LighterProvider — two deployments on one client', () => {
  it('reports each deployment provider key as its own plugin `type`', () => {
    expect(lighterProvider().type).toBe(LIGHTER_PROVIDER_KEY)
    expect(lighterRhProvider().type).toBe(LIGHTER_RH_PROVIDER_KEY)
  })

  it('reads each from its own REST base with its own auth token', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    await storage.set(
      apiKeyStorageKey(LIGHTER_RH_PROVIDER_KEY, ADDRESS),
      JSON.stringify(RH_STORED_API_KEY)
    )
    await seedReadOnlyToken(storage, 'main-tok')
    const main = lighterProvider({ storage })
    await seedReadOnlyToken(storage, 'rh-tok', RH_STORED_API_KEY)
    const rh = lighterRhProvider({ storage })
    main.bind(STUB_CLIENT)
    rh.bind(STUB_CLIENT)

    await main.getAccount({ address: ADDRESS })
    await rh.getAccount({ address: ADDRESS })

    const limitsCalls = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    const mainCall = limitsCalls.find((r) =>
      r.url.startsWith(DEFAULT_LIGHTER_REST_URL)
    )
    const rhCall = limitsCalls.find((r) =>
      r.url.startsWith(LIGHTER_RH_REST_URL)
    )

    expect(authHeader(mainCall)).toBe('main-tok')
    expect(authHeader(rhCall)).toBe('rh-tok')
    // No token leak: the RH host never sees the mainnet token and vice versa.
    expect(authHeader(mainCall)).not.toBe('rh-tok')
    expect(authHeader(rhCall)).not.toBe('main-tok')
  })

  it('signs each deployment with its own zkLighter chain id', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    await storage.set(
      apiKeyStorageKey(LIGHTER_RH_PROVIDER_KEY, ADDRESS),
      JSON.stringify(RH_STORED_API_KEY)
    )
    const main = lighterProvider({ storage })
    const rh = lighterRhProvider({ storage })
    main.bind(STUB_CLIENT)
    rh.bind(STUB_CLIENT)

    await main.getAccount({ address: ADDRESS })
    await rh.getAccount({ address: ADDRESS })

    expect(wasm.createClientCalls).toEqual([
      {
        chainId: LIGHTER_MAINNET_DEPLOYMENT.signerChainId,
        apiKeyIndex: STORED_API_KEY.apiKeyIndex,
        accountIndex: STORED_API_KEY.accountIndex,
      },
      {
        chainId: LIGHTER_RH_DEPLOYMENT.signerChainId,
        apiKeyIndex: STORED_API_KEY.apiKeyIndex,
        accountIndex: STORED_API_KEY.accountIndex,
      },
    ])
  })

  it('keeps read-only tokens in separate storage namespaces', async () => {
    const storage = createMemoryStorage()
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(STORED_API_KEY)
    )
    await storage.set(
      apiKeyStorageKey(LIGHTER_RH_PROVIDER_KEY, ADDRESS),
      JSON.stringify(RH_STORED_API_KEY)
    )
    overrideFetch((url) =>
      url.includes('/api/v1/tokens/create')
        ? respond(
            readOnlyTokenResponse(
              url.startsWith(LIGHTER_RH_REST_URL) ? 'ro-rh' : 'ro-main'
            )
          )
        : undefined
    )
    const main = lighterProvider({ storage })
    const rh = lighterRhProvider({ storage })
    main.bind(STUB_CLIENT)
    rh.bind(STUB_CLIENT)

    await main.getAccount({ address: ADDRESS })
    await rh.getAccount({ address: ADDRESS })

    const tokenKey = (providerKey: string) =>
      `lifi:perps:${providerKey}:rotoken:${ADDRESS}:${STORED_API_KEY.accountIndex}`
    const mainStored = await storage.get(tokenKey(LIGHTER_PROVIDER_KEY))
    const rhStored = await storage.get(tokenKey(LIGHTER_RH_PROVIDER_KEY))
    expect(JSON.parse(mainStored as string).token).toBe('ro-main')
    expect(JSON.parse(rhStored as string).token).toBe('ro-rh')

    const limitsCalls = recorded.filter((r) =>
      r.url.includes('/api/v1/accountLimits')
    )
    expect(
      authHeader(
        limitsCalls.find((r) => r.url.startsWith(DEFAULT_LIGHTER_REST_URL))
      )
    ).toBe('ro-main')
    expect(
      authHeader(limitsCalls.find((r) => r.url.startsWith(LIGHTER_RH_REST_URL)))
    ).toBe('ro-rh')
  })

  it('namespaces the backend markets fetch by provider key per deployment', async () => {
    const backendUrls: string[] = []
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        backendUrls.push(url)
      }
      return undefined
    })

    // Fresh client so neither instance's market registry is cached from an
    // earlier test (the registry WeakMap is keyed by the client object).
    const client = {
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient
    const main = lighterProvider()
    const rh = lighterRhProvider()
    main.bind(client)
    rh.bind(client)

    await main.getAccount({ address: ADDRESS })
    await rh.getAccount({ address: ADDRESS })

    expect(backendUrls.some((u) => u.endsWith('provider=lighter'))).toBe(true)
    expect(backendUrls.some((u) => u.endsWith('provider=lighter-rh'))).toBe(
      true
    )
  })
})

describe('LighterProvider — resolveExplorerLink', () => {
  // A Lighter WASM-signed tx hash as the backend echoes it on an execute result.
  const TX_HASH = `0x${'8f2b1c4d'.repeat(8)}`

  it('resolves a submitted tx hash against the mainnet explorer', () => {
    expect(lighterProvider().resolveExplorerLink?.(TX_HASH)).toBe(
      `${DEFAULT_LIGHTER_EXPLORER_TX_BASE_URL}${TX_HASH}`
    )
  })

  it('emits no link for the RH deployment, whose explorer is unpublished', () => {
    expect(lighterRhProvider().resolveExplorerLink?.(TX_HASH)).toBeUndefined()
  })

  it('returns undefined for an empty hash', () => {
    expect(lighterProvider().resolveExplorerLink?.('')).toBeUndefined()
  })
})

describe('LighterProvider — getAvailableToTrade', () => {
  const SPOT_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: '2048',
    categoryId: 'spot',
    positionMarginAdjustment: undefined,
  }
  const BTC_POSITION_ROW = {
    market_id: 0,
    symbol: 'BTC',
    initial_margin_fraction: '10.00',
    open_order_count: 0,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '0.02',
    avg_entry_price: '50000',
    position_value: '1000',
    unrealized_pnl: '0',
    realized_pnl: '0',
    liquidation_price: '0',
    total_funding_paid_out: '0',
    margin_mode: LT_MARGIN_MODE_ISOLATED,
    allocated_margin: '100',
    total_discount: '0',
  }
  const accountWith = (
    crossFreeCollateral: string,
    position: Partial<typeof BTC_POSITION_ROW>
  ) => ({
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        cross_asset_value: crossFreeCollateral,
        cross_initial_margin_requirement: '0',
        positions: [{ ...BTC_POSITION_ROW, ...position }],
      },
    ],
  })

  let accountPayload: unknown

  beforeEach(() => {
    accountPayload = accountWith('5', {})
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/marketsContext')) {
          return respond(MARKETS_CONTEXT_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond({
            markets: [
              ...MARKETS_RESPONSE.markets,
              {
                ...MARKETS_RESPONSE.markets[0],
                id: '1',
                baseAsset: {
                  ...MARKETS_RESPONSE.markets[0].baseAsset,
                  id: '1',
                  displaySymbol: 'ETH',
                },
              },
              SPOT_MARKET,
            ],
          })
        }
        if (u.includes('backend.test/v1/perps/assets')) {
          return respond(ASSETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_RESPONSE)
        }
        recorded.push({ url: u, init })
        if (u.includes('/api/v1/account?')) {
          return respond(accountPayload)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond(APIKEYS_EMPTY)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      }
    )
  })

  const availableToTradeOn = (
    marketId: string,
    provider: LighterPerpsProvider = lighterProvider()
  ) => {
    provider.bind(STUB_CLIENT)
    return provider.getAvailableToTrade?.({ address: ADDRESS, marketId })
  }

  it('adds the released margin and IMR to the side that closes the position', async () => {
    await expect(availableToTradeOn('0')).resolves.toEqual({
      providerId: 'lighter',
      marketId: '0',
      asset: MARKETS_RESPONSE.markets[0].quoteAsset,
      buy: '5',
      sell: '205',
    })
  })

  it('releases only the equity of an isolated position below its IMR', async () => {
    accountPayload = accountWith('5', { unrealized_pnl: '-20' })
    await expect(availableToTradeOn('0')).resolves.toMatchObject({
      buy: '5',
      sell: '185',
    })
  })

  it('adds the cross margin and IMR to the buy side of a cross short', async () => {
    accountPayload = accountWith('40', {
      sign: -1,
      margin_mode: LT_MARGIN_MODE_CROSS,
      allocated_margin: '0',
      position_value: '2000',
      initial_margin_fraction: '5.00',
      unrealized_pnl: '-30',
    })
    await expect(availableToTradeOn('0')).resolves.toMatchObject({
      buy: '240',
      sell: '40',
    })
  })

  it.each([
    { equity: '50', buy: '0', sell: '100', availableMargin: '0' },
    { equity: '200', buy: '0', sell: '200', availableMargin: '0' },
    { equity: '240', buy: '40', sell: '240', availableMargin: '40' },
  ])('preserves signed cross free collateral for equity $equity while keeping summary nonnegative', async ({
    equity,
    buy,
    sell,
    availableMargin,
  }) => {
    const crossPosition = {
      ...BTC_POSITION_ROW,
      margin_mode: LT_MARGIN_MODE_CROSS,
      allocated_margin: '0',
    }
    accountPayload = {
      ...ACCOUNT_PAYLOAD,
      accounts: [
        {
          ...ACCOUNT_PAYLOAD.accounts[0],
          collateral: equity,
          total_asset_value: equity,
          cross_asset_value: equity,
          cross_initial_margin_requirement: '200',
          positions: [
            crossPosition,
            {
              ...crossPosition,
              market_id: 1,
              symbol: 'ETH',
              position: '0.5',
              avg_entry_price: '2000',
            },
          ],
        },
      ],
    }
    const provider = lighterProvider()

    await expect(availableToTradeOn('0', provider)).resolves.toMatchObject({
      buy,
      sell,
    })
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      provider.getAccountSummary(account, account.positions)
    ).toMatchObject({ availableMargin })
  })

  it('answers on the Robinhood-chain deployment', async () => {
    await expect(
      availableToTradeOn('0', lighterRhProvider())
    ).resolves.toMatchObject({ buy: '5', sell: '205' })
  })

  it('answers PerpsClient.getAvailableToTrade instead of the account fallback', async () => {
    const client = new PerpsClient({
      integrator: 'test-app',
      apiKey: 'test-key',
      apiUrl: STUB_CLIENT.config.apiUrl,
      providers: [lighterProvider()],
    })

    await expect(
      client.getAvailableToTrade({
        provider: LIGHTER_PROVIDER_KEY,
        address: ADDRESS,
        marketId: '0',
      })
    ).resolves.toMatchObject({ buy: '5', sell: '205' })
  })

  it('resolves undefined for a spot market without reading the account', async () => {
    await expect(availableToTradeOn('2048')).resolves.toBeUndefined()
    expect(recorded).toHaveLength(0)
  })

  it('throws MarketNotFound for an unknown market without reading the account', async () => {
    await expect(availableToTradeOn('999')).rejects.toMatchObject({
      code: PerpsErrorCode.MarketNotFound,
    })
    expect(recorded).toHaveLength(0)
  })
})

describe('LighterProvider — getMarketSettings', () => {
  // Live capture of an isolated BTC position row: IMF 50% ⇒ 2x leverage.
  const ACCOUNT_WITH_ISOLATED_ROW = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '50.00',
            open_order_count: 0,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '0.00019',
            avg_entry_price: '61856.6',
            position_value: '12.352603',
            unrealized_pnl: '-0.006954',
            realized_pnl: '0.000000',
            liquidation_price: '39131.4',
            total_funding_paid_out: '0.000000',
            margin_mode: 1,
            margin_set_flag: 1,
            allocated_margin: '10.179731',
            total_discount: '0.000000',
          },
        ],
      },
    ],
  }

  // Cross BTC row captured 2026-09-30 from live
  // `GET https://mainnet.zklighter.elliot.ai/api/v1/account?by=index&value=7684`:
  // the percent IMF string `2.00` ⇒ 50x.
  const LIVE_CROSS_BTC_ROW = {
    market_id: 1,
    symbol: 'BTC',
    initial_margin_fraction: '2.00',
    open_order_count: 14,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '0.56759',
    avg_entry_price: '84114.6',
    position_value: '47898.579546',
    unrealized_pnl: '155.946751',
    realized_pnl: '0.000000',
    liquidation_price: '0',
    total_funding_paid_out: '-2.506444',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  }

  // Live Lighter BTC default IMF is 500 basis points, so the backend market
  // carries a default leverage of 20.
  const BTC_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: '1',
    defaultLeverage: 20,
  }

  const withPositions = (positions: unknown[]) => ({
    ...ACCOUNT_WITH_ISOLATED_ROW,
    accounts: [{ ...ACCOUNT_WITH_ISOLATED_ROW.accounts[0], positions }],
  })

  let accountResponse: () => Response
  let backendMarkets: unknown[]
  let requestedUrls: string[]

  beforeEach(() => {
    accountResponse = () => respond(ACCOUNT_WITH_ISOLATED_ROW)
    backendMarkets = [...MARKETS_RESPONSE.markets, BTC_MARKET]
    requestedUrls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        requestedUrls.push(u)
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond({ markets: backendMarkets })
        }
        if (u.includes('/api/v1/account?')) {
          return accountResponse()
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const settingsFor = (marketId: string, categoryId = 'lighter') => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    return provider.getMarketSettings({
      address: ADDRESS,
      market: { marketId, categoryId },
    })
  }

  const orderBookDetailsRequests = () =>
    requestedUrls.filter((u) => u.includes('/api/v1/orderBookDetails?'))

  it("reads the market's mode and leverage from the account position row", async () => {
    await expect(settingsFor('0')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '2',
      displayLeverage: '2',
      initialMarginFractionBps: '5000',
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('reads a cross row whose IMF is a percent string', async () => {
    accountResponse = () => respond(withPositions([LIVE_CROSS_BTC_ROW]))

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '50',
      displayLeverage: '50',
      initialMarginFractionBps: '200',
    })
  })

  it('rounds fractional venue leverage to one decimal place', async () => {
    accountResponse = () =>
      respond(
        withPositions([
          {
            ...ACCOUNT_WITH_ISOLATED_ROW.accounts[0].positions[0],
            initial_margin_fraction: '60',
          },
        ])
      )

    await expect(settingsFor('0')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '1.67',
      displayLeverage: '1.7',
      initialMarginFractionBps: '6000',
    })
  })

  it('distinguishes a stored setting from an identical market default', async () => {
    accountResponse = () =>
      respond(
        withPositions([
          { ...LIVE_CROSS_BTC_ROW, initial_margin_fraction: '5.00' },
        ])
      )

    await expect(settingsFor('1')).resolves.toStrictEqual({
      marginMode: MarginMode.CROSS,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
    })
  })

  it("resolves the backend market's default leverage with cross margin for a market without a row", async () => {
    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it.each([
    '0',
    '-1',
  ])('resolves the market default with cross margin for a row IMF of %s', async (imf) => {
    accountResponse = () =>
      respond(
        withPositions([
          {
            ...LIVE_CROSS_BTC_ROW,
            margin_mode: 1,
            initial_margin_fraction: imf,
          },
        ])
      )

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('resolves the market default with isolated margin on an isolated-only market without a row', async () => {
    backendMarkets = [{ ...BTC_MARKET, onlyIsolated: true }]

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it.each([
    '0',
    '-1',
  ])('resolves the isolated-only market default for a row IMF of %s', async (imf) => {
    backendMarkets = [{ ...BTC_MARKET, onlyIsolated: true }]
    accountResponse = () =>
      respond(
        withPositions([
          {
            ...LIVE_CROSS_BTC_ROW,
            margin_mode: 1,
            initial_margin_fraction: imf,
          },
        ])
      )

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it("reports the row's cross margin on an isolated-only market when the row IMF is positive", async () => {
    backendMarkets = [{ ...BTC_MARKET, onlyIsolated: true }]
    accountResponse = () => respond(withPositions([LIVE_CROSS_BTC_ROW]))

    await expect(settingsFor('1')).resolves.toMatchObject({
      marginMode: MarginMode.CROSS,
      leverage: '50',
    })
  })

  it('resolves the market default when the address has no Lighter account', async () => {
    accountResponse = () =>
      respond({ code: 21100, message: 'account not found' }, 400)

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('resolves the market default with isolated margin on an isolated-only market when the address has no Lighter account', async () => {
    backendMarkets = [{ ...BTC_MARKET, onlyIsolated: true }]
    accountResponse = () =>
      respond({ code: 21100, message: 'account not found' }, 400)

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('throws SDKError for an unparsable row IMF', async () => {
    accountResponse = () =>
      respond(
        withPositions([
          { ...LIVE_CROSS_BTC_ROW, initial_margin_fraction: 'n/a' },
        ])
      )

    await expect(settingsFor('1')).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
    })
  })

  it('throws when the account read fails', async () => {
    accountResponse = () => respond({ code: 29500, message: 'internal' }, 403)

    await expect(settingsFor('1')).rejects.toBeInstanceOf(PerpsError)
  })

  it('throws SDKError when the backend market carries no default leverage', async () => {
    const { defaultLeverage: _, ...marketWithoutDefault } = BTC_MARKET
    backendMarkets = [marketWithoutDefault]

    await expect(settingsFor('1')).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.SDKError,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('throws SDKError when the backend market default leverage is not positive', async () => {
    backendMarkets = [{ ...BTC_MARKET, defaultLeverage: 0 }]

    await expect(settingsFor('1')).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.SDKError,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('throws SDKError when the backend lists the market id as a spot market', async () => {
    const { maxLeverage: _, ...spotShaped } = BTC_MARKET
    backendMarkets = [{ ...spotShaped, positionMarginAdjustment: undefined }]

    await expect(settingsFor('1')).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.SDKError,
    })
  })

  it('throws MarketNotFound when the backend market list does not carry the market', async () => {
    backendMarkets = [...MARKETS_RESPONSE.markets]

    await expect(settingsFor('1')).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.MarketNotFound,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('throws ValidationError for a spot market without a request', async () => {
    await expect(settingsFor('2048', 'spot')).rejects.toMatchObject({
      code: PerpsErrorCode.ValidationError,
    })
    expect(requestedUrls).toHaveLength(0)
  })
})

describe('LighterProvider — signActions arms', () => {
  const WALLET_ACCOUNT = privateKeyToAccount(`0x${'11'.repeat(32)}`)
  const DEPOSIT_TO = `0x${'22'.repeat(20)}` as const
  const DEPOSIT_TX_HASH = `0x${'ab'.repeat(32)}` as const

  /**
   * Wallet client whose transport mines one successful leg and records every
   * broadcast, so a test can assert the leg actually reached the chain.
   */
  const recordingWallet = () => {
    const broadcasts: string[] = []
    const transport = custom({
      async request({ method }) {
        switch (method) {
          case 'eth_chainId':
            return `0x${arbitrum.id.toString(16)}`
          case 'eth_getTransactionCount':
            return '0x0'
          case 'eth_estimateGas':
            return '0x5208'
          case 'eth_maxPriorityFeePerGas':
            return '0x1'
          case 'eth_getBlockByNumber':
            return {
              baseFeePerGas: '0x1',
              number: '0x1',
              timestamp: '0x1',
              gasLimit: '0x1',
              hash: `0x${'00'.repeat(32)}`,
            }
          case 'eth_sendRawTransaction':
            broadcasts.push(DEPOSIT_TX_HASH)
            return DEPOSIT_TX_HASH
          case 'eth_getTransactionReceipt':
            return {
              transactionHash: DEPOSIT_TX_HASH,
              blockNumber: '0x10',
              blockHash: `0x${'bb'.repeat(32)}`,
              status: '0x1',
              from: WALLET_ACCOUNT.address,
              to: DEPOSIT_TO,
              cumulativeGasUsed: '0x1',
              gasUsed: '0x1',
              effectiveGasPrice: '0x1',
              logs: [],
              logsBloom: `0x${'00'.repeat(256)}`,
              contractAddress: null,
              transactionIndex: '0x0',
              type: '0x2',
            }
          default:
            return null
        }
      },
    })
    const wallet = createWalletClient({
      account: WALLET_ACCOUNT,
      chain: arbitrum,
      transport,
    })
    return { wallet, broadcasts }
  }

  const depositStep: EvmTxActionStep = {
    action: ActionType.DEPOSIT,
    txParams: {
      chainId: arbitrum.id,
      to: DEPOSIT_TO,
      functionName: 'deposit',
      args: [`0x${'33'.repeat(20)}`, 3, 0, 100n],
      abi: [
        'function deposit(address to, uint16 assetIndex, uint8 routeType, uint256 amount) payable',
      ],
    },
  }

  const orderStep: WasmBlobActionStep = {
    action: ActionType.PLACE_ORDER,
    wasmSignParams: { kind: 'createOrder' },
  }

  // The EVM_TX arm signs with `ctx.userWallet` alone — no WASM signer involved.
  it('broadcasts an EVM_TX leg through the user wallet', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)
    const { wallet, broadcasts } = recordingWallet()

    await expect(
      provider.signActions?.(SigningMethod.EVM_TX, [depositStep], ADDRESS, {
        userWallet: wallet,
      })
    ).resolves.toEqual({
      signed: [
        {
          action: ActionType.DEPOSIT,
          txParams: depositStep.txParams,
          txHash: DEPOSIT_TX_HASH,
        },
      ],
      executed: [],
    })
    expect(broadcasts).toEqual([DEPOSIT_TX_HASH])
  })

  it('rejects a WASM_BLOB batch when the user has no registered API key', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.signActions?.(SigningMethod.WASM_BLOB, [orderStep], ADDRESS)
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
    })
  })
})

describe('LighterProvider — null wire lists', () => {
  const ACCOUNT_WITH_NULL_LISTS = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      { ...ACCOUNT_PAYLOAD.accounts[0], positions: null, assets: null },
    ],
  }

  const ACCOUNT_WITH_OPEN_ORDER = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '5.00',
            open_order_count: 1,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '1.0',
            avg_entry_price: '50000',
            position_value: '50000',
            unrealized_pnl: '10',
            realized_pnl: '0',
            liquidation_price: '40000',
            total_funding_paid_out: '0',
            margin_mode: 0,
            allocated_margin: '2500',
            total_discount: '0',
          },
        ],
      },
    ],
  }

  it('getPositions returns no positions when the account lists are null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/account?')
        ? respond(ACCOUNT_WITH_NULL_LISTS)
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(provider.getPositions({ address: ADDRESS })).resolves.toEqual(
      expect.objectContaining({ positions: [] })
    )
  })

  it('getAccount reports a zero balance when the account assets are null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/account?')
        ? respond(ACCOUNT_WITH_NULL_LISTS)
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.positions).toEqual([])
  })

  it('getOrders returns no orders when the active-orders list is null', async () => {
    overrideFetch((u) => {
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_WITH_OPEN_ORDER)
      }
      if (u.includes('/api/v1/accountActiveOrders')) {
        return respond({ code: 0, next_cursor: '', orders: null })
      }
      return undefined
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const orders = await provider.getOrders({ address: ADDRESS })
    expect(orders.orders).toEqual([])
  })

  it('getOrder reports OrderNotFound when both order lists are null', async () => {
    overrideFetch((u) => {
      if (u.includes('/api/v1/account?')) {
        return respond(ACCOUNT_WITH_OPEN_ORDER)
      }
      if (
        u.includes('/api/v1/accountActiveOrders') ||
        u.includes('/api/v1/accountInactiveOrders')
      ) {
        return respond({ code: 0, next_cursor: '', orders: null })
      }
      return undefined
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrder({ address: ADDRESS, id: '404' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
  })

  it('getFills returns no fills when the trades list is null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/trades')
        ? respond({ code: 0, next_cursor: '', trades: null })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const fills = await provider.getFills({ address: ADDRESS })
    expect(fills.items).toEqual([])
    expect(fills.pagination.hasMore).toBe(false)
  })

  it('getActivity returns no items when every history list is null', async () => {
    overrideFetch((u) => {
      if (u.includes('/api/v1/deposit/history')) {
        return respond({ code: 0, deposits: null })
      }
      if (u.includes('/api/v1/withdraw/history')) {
        return respond({ code: 0, withdraws: null })
      }
      if (u.includes('/api/v1/positionFunding')) {
        return respond({ code: 0, position_fundings: null })
      }
      if (u.includes('/api/v1/liquidations')) {
        return respond({ code: 0, liquidations: null })
      }
      if (u.includes('/api/v1/transfer/history')) {
        return respond({ code: 0, transfers: null })
      }
      return undefined
    })
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const activity = await provider.getActivity({ address: ADDRESS })
    expect(activity.items).toEqual([])
    expect(activity.pagination.hasMore).toBe(false)
  })

  it.each([
    [ActivityType.DEPOSIT, '/api/v1/deposit/history', { deposits: null }],
    [ActivityType.WITHDRAWAL, '/api/v1/withdraw/history', { withdraws: null }],
    [
      ActivityType.FUNDING,
      '/api/v1/positionFunding',
      { position_fundings: null },
    ],
    [ActivityType.LIQUIDATION, '/api/v1/liquidations', { liquidations: null }],
    [ActivityType.TRANSFER, '/api/v1/transfer/history', { transfers: null }],
  ])('getActivity tolerates a null list on %s', async (type, path, body) => {
    overrideFetch((u) =>
      u.includes(path) ? respond({ code: 0, ...body }) : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const activity = await provider.getActivity({
      address: ADDRESS,
      type: [type],
    })
    expect(activity.items).toEqual([])
  })

  it('maps a liquidation row whose nested position list is null', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/liquidations')
        ? respond({
            code: 0,
            liquidations: [
              {
                id: 5,
                market_id: 0,
                type: 'partial',
                trade: {
                  price: '30000.5',
                  size: '0.25',
                  taker_fee: '1.5',
                  maker_fee: '0',
                  transaction_time: 1700000000000000,
                },
                info: {
                  positions: null,
                  risk_info_before: {
                    cross_risk_parameters: {
                      total_account_value: '4821.75',
                    },
                  },
                },
                executed_at: 1700000000000,
              },
            ],
          })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.LIQUIDATION],
    })
    expect(items).toHaveLength(1)
    const [item] = items
    if (item.type !== ActivityType.LIQUIDATION) {
      throw new Error('expected a liquidation activity')
    }
    expect(item.leverageType).toBeUndefined()
  })
})

describe('LighterProvider — history market filters', () => {
  it('sends no market filter on positionFunding and keeps the wildcard on liquidations', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING, ActivityType.LIQUIDATION],
    })

    const funding = recorded.find((r) =>
      r.url.includes('/api/v1/positionFunding')
    )
    expect(funding).toBeDefined()
    expect(funding?.url).not.toContain('market_id')

    const liquidations = recorded.find((r) =>
      r.url.includes('/api/v1/liquidations')
    )
    expect(liquidations?.url).toContain(
      `market_id=${LIGHTER_ALL_MARKETS_WILDCARD}`
    )
  })

  it('keeps the wildcard market filter on accountInactiveOrders', async () => {
    overrideFetch((u) =>
      u.includes('/api/v1/accountInactiveOrders')
        ? respond({ code: 0, next_cursor: '', orders: [] })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getOrder({ address: ADDRESS, id: '404' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })

    const inactive = recorded.find((r) =>
      r.url.includes('/api/v1/accountInactiveOrders')
    )
    expect(inactive?.url).toContain(`market_id=${LIGHTER_ALL_MARKETS_WILDCARD}`)
  })
})

describe('LighterProvider — transfer type variants', () => {
  it.each([
    'L2CreatePublicPool',
    'L2CreateStakingPool',
    'L1BurnShares',
    'L1UnstakeAssets',
    'ReferralProgramPayout',
  ])('maps a %s transfer row without dropping it', async (transferType) => {
    overrideFetch((u) =>
      u.includes('/api/v1/transfer/history')
        ? respond({
            code: 0,
            transfers: [
              {
                id: `tr-${transferType}`,
                from_account_index: 42,
                to_account_index: 99,
                asset_id: 3,
                amount: '25',
                timestamp: 1700000000000,
                type: transferType,
                tx_hash: '0xfeed',
                from_route: 'r1',
                to_route: 'r2',
                fee: '0',
              },
            ],
          })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('tok'),
    })
    provider.bind(STUB_CLIENT)

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.TRANSFER],
    })
    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({
      type: ActivityType.TRANSFER,
      meta: expect.objectContaining({ transferType }),
    })
  })
})

describe('LighterProvider — getMarginHealth', () => {
  const stubFetch = (
    account: Record<string, unknown>,
    assetDetails: (url: string) => Response = (url) =>
      respond(
        url.includes(LIGHTER_RH_REST_URL)
          ? LIGHTER_RH_ASSET_DETAILS_RESPONSE
          : LIGHTER_ASSET_DETAILS_RESPONSE
      )
  ) => {
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        return respond({
          ...ACCOUNT_PAYLOAD,
          accounts: [{ ...SIMPLE_ACCOUNT, ...account }],
        })
      }
      if (url.includes('/api/v1/assetDetails')) {
        return assetDetails(url)
      }
      return undefined
    })
  }

  const usdc = (marginBalance: string) => ({
    symbol: 'USDC',
    asset_id: 3,
    balance: '25',
    locked_balance: '0',
    margin_balance: marginBalance,
    margin_mode: 'disabled',
    multiplier: '1',
  })

  it('divides the venue maintenance margin by the liquidation value from the mainnet asset details', async () => {
    stubFetch({
      assets: [usdc('500')],
      cross_maintenance_margin_requirement: '100',
    })
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    expect(await provider.getMarginHealth!({ address: ADDRESS })).toEqual({
      ratio: '0.2',
      liquidationThreshold: '1',
    })
    expect(
      recorded.filter((r) => r.url.includes('/api/v1/assetDetails'))
    ).toEqual([
      expect.objectContaining({
        url: expect.stringContaining(DEFAULT_LIGHTER_REST_URL),
      }),
    ])
  })

  it('values unified margin assets with the asset details of the RH deployment', async () => {
    stubFetch({
      account_trading_mode: LT_ACCOUNT_TRADING_MODE_UNIFIED,
      assets: [
        { ...usdc('10'), symbol: 'USDG', margin_mode: 'enabled' },
        {
          symbol: 'AAPL',
          asset_id: 4,
          balance: '0',
          locked_balance: '0',
          margin_balance: '2',
          margin_mode: 'enabled',
          multiplier: '1.001090616965388660',
        },
      ],
      cross_maintenance_margin_requirement: '5',
    })
    const provider = lighterRhProvider()
    provider.bind(STUB_CLIENT)

    // 5 ÷ (10 × 1 × 1 + 2 × 348.49466 × 0.75)
    expect((await provider.getMarginHealth!({ address: ADDRESS }))?.ratio).toBe(
      '0.0093854062451506779107087091070106938633'
    )
  })

  it('rejects when the asset details read fails', async () => {
    stubFetch(
      {
        assets: [usdc('500')],
        cross_maintenance_margin_requirement: '100',
      },
      () => respond({ code: 29500, message: 'internal server error' }, 400)
    )
    const provider = lighterProvider()
    provider.bind({
      config: { ...STUB_CLIENT.config, retry: false },
    } as PerpsSDKClient)

    await expect(
      provider.getMarginHealth!({ address: ADDRESS })
    ).rejects.toThrow()
  })
})
