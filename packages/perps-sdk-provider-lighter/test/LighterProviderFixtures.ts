import {
  createMemoryStorage,
  type PerpsSDKClient,
  type StorageAdapter,
} from '@lifi/perps-sdk'
import {
  PositionMarginAdjustment,
  type PricesResponse,
} from '@lifi/perps-types'
import { afterEach, beforeEach, vi } from 'vitest'
import {
  LIGHTER_PROVIDER_KEY,
  LIGHTER_RH_PROVIDER_KEY,
} from '../src/constants.js'
import { seedReadOnlyToken as seedStoredReadOnlyToken } from '../src/readOnlyTokenStorage.mock.js'
import { LT_ACCOUNT_TRADING_MODE_SIMPLE } from '../src/types/index.js'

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

vi.mock('../src/signers/wasmLoader.js', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/signers/wasmLoader.js')>()),
  loadLighterWasm: async () => wasm.exports,
  resetLighterWasmCache: () => {},
}))

const STORED_API_KEY = {
  accountIndex: 42,
  apiKeyIndex: 42,
  apiKeyPrivateKey: `0x${'cc'.repeat(32)}`,
  apiKeyPublicKey: `0x${'dd'.repeat(32)}`,
  providerKey: LIGHTER_PROVIDER_KEY,
}

const RH_STORED_API_KEY = {
  ...STORED_API_KEY,
  providerKey: LIGHTER_RH_PROVIDER_KEY,
}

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

const ADDRESS = '0x1111111111111111111111111111111111111111' as const

const FAR_EXPIRY_SECONDS = 4_000_000_000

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

interface Recorded {
  url: string
  init?: RequestInit
}

let recorded: Recorded[] = []

let fetchMock: ReturnType<typeof vi.fn>

const authHeader = (request: Recorded | undefined): string | null =>
  new Headers(request?.init?.headers).get('Authorization')

const sentToken = (init: RequestInit | undefined): string | null =>
  new Headers(init?.headers).get('Authorization')

type FetchOverride = (
  url: string,
  init: RequestInit | undefined
) => Response | Promise<Response> | undefined

let fetchOverride: FetchOverride | undefined

const overrideFetch = (handler: FetchOverride): void => {
  fetchOverride = handler
}

const respond = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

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

export {
  ACCOUNT_PAYLOAD,
  ADDRESS,
  APIKEYS_EMPTY,
  APIKEYS_MATCHING_STORED_KEY,
  ASSETS_RESPONSE,
  apiKeyStorageKey,
  authHeader,
  type FetchOverride,
  fetchMock,
  MARKETS_CONTEXT_RESPONSE,
  MARKETS_RESPONSE,
  overrideFetch,
  PROVIDERS_RESPONSE,
  type Recorded,
  RH_STORED_API_KEY,
  readOnlyTokenResponse,
  recorded,
  respond,
  SIMPLE_ACCOUNT,
  STORED_API_KEY,
  STUB_CLIENT,
  seedReadOnlyToken,
  sentToken,
  storageWithApiKey,
  storageWithReadOnlyToken,
  stubAccount,
  TRADES_RESPONSE,
  wasm,
}
