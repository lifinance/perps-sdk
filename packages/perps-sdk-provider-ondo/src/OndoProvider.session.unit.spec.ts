import {
  createMemoryStorage,
  PerpsClient,
  PerpsExecutionError,
  type PerpsProviderPlugin,
} from '@lifi/perps-sdk'
import {
  ActionRelay,
  ActionType,
  MarginMode,
  PerpsErrorCode,
  PerpsSigner,
  type Provider,
  type SessionActionStep,
  SigningMethod,
  type SiweActionStep,
  UserActionStatus,
} from '@lifi/perps-types'
import { createWalletClient, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet } from 'viem/chains'
import { describe, expect, it, vi } from 'vitest'
import { ONDO_RULES } from '../test/fixtures.js'
import {
  ACCOUNT_PROVIDER_METADATA,
  ADDRESS,
  API_URL,
  AUTH_TOKEN,
  authHeaderOf,
  BALANCE_RESULT,
  envelope,
  fetchMock,
  loggedInProvider,
  loggedOutProvider,
  MARKETS_RESPONSE,
  ONDO_COLLATERAL_ASSET,
  type Recorded,
  recorded,
  respond,
  STUB_CLIENT,
  sessionRejectedError,
  venueMock,
} from '../test/OndoProviderFixtures.js'
import { OndoTokenStore } from './auth/OndoTokenStore.js'
import { ONDO_PROVIDER_KEY } from './constants.js'
import { ondoProvider } from './OndoProvider.js'
import type { OndoAuthToken } from './types/auth.js'
import { OndoSessionExpiredError } from './utils/apiClient.js'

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
    venueMock.positionsResult = null
    venueMock.balanceResult = { ...BALANCE_RESULT, withdrawableMargin: '0' }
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
          return respond({ providers: venueMock.providersResult })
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
    recorded.length = 0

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
        return respond({ providers: venueMock.providersResult })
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
