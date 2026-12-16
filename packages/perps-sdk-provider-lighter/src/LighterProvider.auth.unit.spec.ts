import {
  createMemoryStorage,
  PerpsClient,
  type ProviderSetup,
  type StorageAdapter,
} from '@lifi/perps-sdk'
import {
  ActionRelay,
  ActionType,
  PerpsErrorCode,
  PerpsSigner,
  SigningMethod,
  type WasmBlobActionStep,
  type WasmBlobSignedActionStep,
} from '@lifi/perps-types'
import { createWalletClient, custom } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arbitrum } from 'viem/chains'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_PAYLOAD,
  ADDRESS,
  APIKEYS_MATCHING_STORED_KEY,
  apiKeyStorageKey,
  authHeader,
  fetchMock,
  overrideFetch,
  PROVIDERS_RESPONSE,
  RH_STORED_API_KEY,
  readOnlyTokenResponse,
  recorded,
  respond,
  STORED_API_KEY,
  STUB_CLIENT,
  seedReadOnlyToken,
  sentToken,
  storageWithApiKey,
  storageWithReadOnlyToken,
  wasm,
} from '../test/LighterProviderFixtures.js'
import { LIGHTER_PROVIDER_KEY, LIGHTER_RH_PROVIDER_KEY } from './constants.js'
import {
  type LighterPerpsProvider,
  type LighterProviderOptions,
  lighterProvider,
} from './LighterProvider.js'
import { LT_ACCOUNT_TRADING_MODE_SIMPLE } from './types/index.js'

const formField = (init: RequestInit | undefined, name: string): string =>
  init?.body instanceof FormData ? String(init.body.get(name)) : ''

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

  it('signs the standard token in the API-key slot and account the stored record names', async () => {
    const storage = createMemoryStorage()
    const storedKey = { ...STORED_API_KEY, apiKeyIndex: 9 }
    await storage.set(
      apiKeyStorageKey(LIGHTER_PROVIDER_KEY, ADDRESS),
      JSON.stringify(storedKey)
    )
    overrideFetch((url) => {
      if (url.includes('/api/v1/tokens/create')) {
        return new Response('tokens/create unavailable', { status: 503 })
      }
      if (url.includes('/api/v1/apikeys')) {
        return respond({
          code: 0,
          api_keys: [
            {
              account_index: storedKey.accountIndex,
              api_key_index: storedKey.apiKeyIndex,
              nonce: 1,
              public_key: storedKey.apiKeyPublicKey,
            },
          ],
        })
      }
      return undefined
    })

    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    await provider.getAccount({ address: ADDRESS })

    expect(wasm.authTokenCalls).toBe(1)
    expect(wasm.createClientCalls).toMatchObject([
      { apiKeyIndex: 9, accountIndex: storedKey.accountIndex },
    ])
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
