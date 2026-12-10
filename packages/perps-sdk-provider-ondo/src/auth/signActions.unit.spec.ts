import {
  createMemoryStorage,
  PerpsError,
  PerpsExecutionError,
} from '@lifi/perps-sdk'
import type {
  ActionStep,
  HmacActionStep,
  HmacSignedActionStep,
  SessionActionStep,
  SiweActionStep,
  WasmBlobActionStep,
} from '@lifi/perps-types'
import {
  ActionType,
  PerpsErrorCode,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import { createWalletClient, http, verifyMessage } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet } from 'viem/chains'
import { describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_ONDO_API_URL,
  ONDO_PROVIDER_KEY,
  ONDO_SANDBOX_API_URL,
} from '../constants.js'
import type { OndoApiKey, OndoAuthToken } from '../types/auth.js'
import type { OndoApiKeyInfo, OndoCreatedApiKey } from '../types/wire.js'
import {
  OndoApiClient,
  OndoApiError,
  OndoSessionExpiredError,
} from '../utils/apiClient.js'
import { hmacSignRequest } from './hmac.js'
import { OndoApiKeyStore } from './OndoApiKeyStore.js'
import { OndoClockDrift } from './OndoClockDrift.js'
import { OndoTokenStore } from './OndoTokenStore.js'
import { ondoSignActions } from './signActions.js'

const BASE_URL = ONDO_SANDBOX_API_URL

const account = privateKeyToAccount(
  '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
)
const userWallet = createWalletClient({
  account,
  chain: mainnet,
  transport: http('http://localhost'),
})

const SESSION_REQUIRED = {
  code: PerpsErrorCode.SetupRequired,
  tool: ONDO_PROVIDER_KEY,
  message: `No valid Ondo session token stored for ${account.address}. Run the SIWE login first.`,
}

const nowSecs = () => Math.floor(Date.now() / 1000)

const tokenFixture = (overrides?: Partial<OndoAuthToken>): OndoAuthToken => ({
  identifier: account.address.toLowerCase(),
  authType: 'erc4361',
  accountId: 'acct-1',
  issuedAtSecs: nowSecs() - 60,
  expirationSecs: nowSecs() + 3600,
  token: 'ondo-jwt-token',
  ...overrides,
})

const apiKeyFixture = (overrides?: Partial<OndoApiKey>): OndoApiKey => ({
  keyId: 'key-1',
  apiSecret: 'super-secret',
  name: 'lifi-perps',
  createdAt: '2026-07-14T00:00:00.000Z',
  scopes: ['trade', 'transfer'],
  ...overrides,
})

// The real `POST /v1/api_keys` result: the HMAC secret arrives as `secretKey`,
// not `apiSecret`. Captured live 2026-07-15.
const createdApiKeyFixture = (
  overrides?: Partial<OndoCreatedApiKey>
): OndoCreatedApiKey => ({
  keyId: 'ondoKeyId_abc',
  name: 'lifi-perps',
  createdAt: '2026-07-15T12:31:55.781433839Z',
  scopes: ['trade', 'transfer'],
  secretKey: 'ondoApiSecret_xyz',
  ...overrides,
})

const listedApiKeyFixture = (
  index: number,
  overrides?: Partial<OndoApiKeyInfo>
): OndoApiKeyInfo => ({
  keyId: `listed-key-${index}`,
  name: `third-party-${index}`,
  createdAt: `2026-07-${String(index + 1).padStart(2, '0')}T00:00:00.000Z`,
  scopes: ['trade'],
  ...overrides,
})

const SIWE_MESSAGE = [
  'ondoperps.xyz wants you to sign in with your Ethereum account:',
  account.address,
  '',
  'Sign in to Ondo Perps',
  '',
  'URI: https://ondoperps.xyz',
  'Version: 1',
  'Chain ID: 1',
  'Nonce: 8ee9befj3',
  'Issued At: 2026-07-03T00:00:00.000Z',
].join('\n')

const SIWE_STEP: SiweActionStep = {
  action: ActionType.SIWE_LOGIN,
  siwe: { challengeId: 'challenge-1', message: SIWE_MESSAGE },
}

const TERMS_STEP: SessionActionStep = {
  action: ActionType.ACCEPT_PROVIDER_TERMS,
  session: {},
}

const REGISTER_KEY_STEP: SessionActionStep = {
  action: ActionType.REGISTER_API_KEY,
  session: {},
}

const CREATE_DEPOSIT_STEP: SessionActionStep = {
  action: ActionType.CREATE_DEPOSIT_ADDRESS,
  session: {
    network: 'ethereum',
    symbol: 'USDC',
    depositDestination: { wallet: 'margin' },
  },
}

const ADD_WITHDRAWAL_ADDRESS_STEP: SessionActionStep = {
  action: ActionType.ADD_WITHDRAWAL_ADDRESS,
  session: {},
}

const PLACE_ORDER_STEP: HmacActionStep = {
  action: ActionType.PLACE_ORDER,
  request: {
    method: 'POST',
    path: '/v1/perps/orders',
    body: '{"market":"AAPL-USD.P","side":"buy","size":"1","type":"market"}',
  },
}

const REFERRAL_SESSION_STEP: HmacActionStep = {
  action: ActionType.SET_REFERRAL,
  request: {
    method: 'POST',
    path: '/v1/account/referral',
    body: '{"code":"fixture-code"}',
  },
}

const WASM_STEP: WasmBlobActionStep = {
  action: ActionType.REGISTER_API_KEY,
  wasmSignParams: {},
}

const accepted = (step: ActionStep) => ({
  action: step.action,
  status: UserActionStatus.Accepted,
})

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

// The default drift reads `/status` through the deps transport, so a status
// read during signing shows up in that transport's calls.
const makeDeps = (
  fetchImpl: typeof fetch,
  options?: { baseUrl?: string; clockDrift?: OndoClockDrift }
) => {
  const baseUrl = options?.baseUrl ?? BASE_URL
  const client = new OndoApiClient(baseUrl, { fetchImpl })
  return {
    client,
    tokenStore: new OndoTokenStore(createMemoryStorage(), baseUrl),
    apiKeyStore: new OndoApiKeyStore(createMemoryStorage(), baseUrl),
    clockDrift:
      options?.clockDrift ??
      new OndoClockDrift(createMemoryStorage(), baseUrl, () => client),
  }
}

describe('ondoSignActions — SIWE', () => {
  it('persists the session token and returns no signed step', async () => {
    const token = tokenFixture()
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: token }))
    const deps = makeDeps(fetchImpl)

    const signed = await ondoSignActions(
      deps,
      SigningMethod.SIWE,
      [SIWE_STEP],
      account.address,
      { userWallet }
    )

    expect(signed).toEqual({
      signed: [],
      executed: [accepted(SIWE_STEP)],
    })
    await expect(deps.tokenStore.get(account.address)).resolves.toEqual(token)
  })

  it('keeps the completed login result when a later step in the batch is rejected', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: tokenFixture() })
      )
    const deps = makeDeps(fetchImpl)

    const error = await ondoSignActions(
      deps,
      SigningMethod.SIWE,
      [SIWE_STEP, TERMS_STEP],
      account.address,
      { userWallet }
    ).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(PerpsExecutionError)
    const { response, cause } = error as PerpsExecutionError
    expect(response.results).toEqual([accepted(SIWE_STEP)])
    expect(cause).toMatchObject({ code: PerpsErrorCode.SDKError })
  })

  it('keeps the venue-accepted login when local token persistence fails', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: tokenFixture() })
      )
    const storageError = new Error('session storage unavailable')
    const deps = {
      ...makeDeps(fetchImpl),
      tokenStore: new OndoTokenStore(
        {
          ...createMemoryStorage(),
          set: async () => {
            throw storageError
          },
        },
        BASE_URL
      ),
    }

    await expect(
      ondoSignActions(deps, SigningMethod.SIWE, [SIWE_STEP], account.address, {
        userWallet,
      })
    ).rejects.toMatchObject({
      name: 'PerpsExecutionError',
      response: {
        results: [
          {
            action: SIWE_STEP.action,
            status: UserActionStatus.Accepted,
          },
        ],
      },
      cause: storageError,
    })
    await expect(deps.tokenStore.get(account.address)).resolves.toBeNull()
  })

  it('posts the wallet signature to the Ondo login endpoint', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: tokenFixture() })
      )
    const deps = makeDeps(fetchImpl)

    await ondoSignActions(
      deps,
      SigningMethod.SIWE,
      [SIWE_STEP],
      account.address,
      { userWallet }
    )

    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${BASE_URL}/v1/auth/erc-4361/login/complete_challenge`)
    const { signature } = JSON.parse(init.body as string) as {
      signature: `0x${string}`
    }
    await expect(
      verifyMessage({
        address: account.address,
        message: SIWE_MESSAGE,
        signature,
      })
    ).resolves.toBe(true)
  })

  it('performs only the login call — terms are a separate step', async () => {
    const token = tokenFixture()
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: token }))
    const deps = makeDeps(fetchImpl)

    await ondoSignActions(
      deps,
      SigningMethod.SIWE,
      [SIWE_STEP],
      account.address,
      { userWallet }
    )

    expect(fetchImpl).toHaveBeenCalledTimes(1)
    await expect(deps.tokenStore.get(account.address)).resolves.toEqual(token)
  })

  it('throws SDKError when no user wallet is available', async () => {
    const deps = makeDeps(vi.fn<typeof fetch>())

    const promise = ondoSignActions(
      deps,
      SigningMethod.SIWE,
      [SIWE_STEP],
      account.address
    )
    await expect(promise).rejects.toBeInstanceOf(PerpsError)
    await expect(promise).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
    })
  })

  it('rejects non-SIWE steps under the SIWE method', async () => {
    const deps = makeDeps(vi.fn<typeof fetch>())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.SIWE,
        [PLACE_ORDER_STEP],
        account.address,
        { userWallet }
      )
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
  })
})

describe('ondoSignActions — HMAC', () => {
  it('signs each request step with the stored API key and attaches the hmac material', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)
    const apiKey = apiKeyFixture()
    await deps.apiKeyStore.set(account.address, apiKey)

    const before = Date.now()
    const signed = (
      await ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).signed as HmacSignedActionStep[]
    const after = Date.now()

    const [step] = signed
    expect(step.action).toBe(ActionType.PLACE_ORDER)
    expect(step.request).toEqual(PLACE_ORDER_STEP.request)
    expect(step.hmac.keyId).toBe(apiKey.keyId)

    const { timestampMs } = step.hmac
    expect(timestampMs).toBeGreaterThanOrEqual(before)
    expect(timestampMs).toBeLessThanOrEqual(after)
    expect(fetchImpl).not.toHaveBeenCalled()

    const expected = await hmacSignRequest(apiKey.apiSecret, {
      timestampMs,
      method: PLACE_ORDER_STEP.request.method,
      pathWithQuery: PLACE_ORDER_STEP.request.path,
      body: PLACE_ORDER_STEP.request.body,
    })
    expect(step.hmac.signature).toBe(expected)
  })

  it('stamps the device clock moved by the measured drift when the device clock runs 10s ahead', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      const clockDrift = new OndoClockDrift(
        createMemoryStorage(),
        BASE_URL,
        () =>
          new OndoApiClient(BASE_URL, {
            fetchImpl: async () =>
              jsonResponse({
                success: true,
                result: {
                  marketStatus: 'open',
                  serverTime: Date.now() - 10_000,
                },
              }),
          })
      )
      await clockDrift.measure()
      const fetchImpl = vi.fn<typeof fetch>()
      const deps = makeDeps(fetchImpl, { clockDrift })
      await deps.apiKeyStore.set(account.address, apiKeyFixture())

      const signed = (
        await ondoSignActions(
          deps,
          SigningMethod.HMAC,
          [PLACE_ORDER_STEP],
          account.address
        )
      ).signed as HmacSignedActionStep[]

      expect(signed[0].hmac.timestampMs).toBe(Date.now() - 10_000)
      expect(fetchImpl).not.toHaveBeenCalled()
    } finally {
      vi.useRealTimers()
    }
  })

  it('lists an empty registry before it creates and stores a JWT-authorized API key', async () => {
    const created = createdApiKeyFixture({ keyId: 'created-key' })
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: [] }))
      .mockResolvedValueOnce(jsonResponse({ success: true, result: created }))
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    const signed = (
      await ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).signed as HmacSignedActionStep[]

    const [listUrl, listInit] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(listUrl).toBe(`${BASE_URL}/v1/api_keys`)
    expect(listInit.method).toBe('GET')
    expect(new Headers(listInit.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )

    const [createUrl, createInit] = fetchImpl.mock.calls[1] as [
      string,
      RequestInit,
    ]
    expect(createUrl).toBe(`${BASE_URL}/v1/api_keys`)
    expect(createInit.method).toBe('POST')
    expect(JSON.parse(createInit.body as string)).toEqual({
      name: 'lifi-perps',
      scopes: ['trade', 'transfer'],
    })
    expect(new Headers(createInit.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )

    expect(signed[0].hmac.keyId).toBe('created-key')
    await expect(deps.apiKeyStore.get(account.address)).resolves.toEqual({
      keyId: 'created-key',
      apiSecret: created.secretKey,
      name: created.name,
      createdAt: created.createdAt,
      scopes: created.scopes,
    })
  })

  it('reuses the stored API key without creating a new one', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)
    await deps.apiKeyStore.set(account.address, apiKeyFixture())

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('revokes a stored API key that lacks the transfer scope before it creates a replacement', async () => {
    const created = createdApiKeyFixture({ keyId: 'created-key' })
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: [
            listedApiKeyFixture(0, {
              keyId: 'trade-only-key',
              name: 'lifi-perps',
            }),
          ],
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(jsonResponse({ success: true, result: created }))
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())
    await deps.apiKeyStore.set(
      account.address,
      apiKeyFixture({ keyId: 'trade-only-key', scopes: ['trade'] })
    )

    const signed = (
      await ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).signed as HmacSignedActionStep[]

    const [revokeUrl, revokeInit] = fetchImpl.mock.calls[1] as [
      string,
      RequestInit,
    ]
    expect(revokeUrl).toBe(`${BASE_URL}/v1/api_keys/trade-only-key`)
    expect(revokeInit.method).toBe('DELETE')
    const [, createInit] = fetchImpl.mock.calls[2] as [string, RequestInit]
    expect(JSON.parse(createInit.body as string)).toEqual({
      name: 'lifi-perps',
      scopes: ['trade', 'transfer'],
    })
    expect(signed[0].hmac.keyId).toBe('created-key')
    await expect(deps.apiKeyStore.get(account.address)).resolves.toMatchObject({
      keyId: 'created-key',
    })
  })

  it('does not revoke a stored key without the transfer scope that the venue no longer lists', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: [] }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: createdApiKeyFixture() })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())
    await deps.apiKeyStore.set(
      account.address,
      apiKeyFixture({ keyId: 'trade-only-key', scopes: ['trade'] })
    )

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    expect(fetchImpl.mock.calls.map(([, init]) => init?.method)).toEqual([
      'GET',
      'POST',
    ])
  })

  it('throws and persists nothing when the venue grants fewer scopes than requested', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: [] }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: createdApiKeyFixture({ scopes: ['trade'] }),
        })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).rejects.toBeInstanceOf(OndoApiError)
    await expect(deps.apiKeyStore.get(account.address)).resolves.toBeNull()
  })

  it('creates one API key for concurrent signing calls on one address', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: [] }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: createdApiKeyFixture() })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    const [first, second] = (
      await Promise.all([
        ondoSignActions(
          deps,
          SigningMethod.HMAC,
          [PLACE_ORDER_STEP],
          account.address
        ),
        ondoSignActions(
          deps,
          SigningMethod.HMAC,
          [PLACE_ORDER_STEP],
          account.address
        ),
      ])
    ).map((result) => result.signed as HmacSignedActionStep[])

    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect(first[0].hmac.keyId).toBe(second[0].hmac.keyId)
  })

  it('throws SetupRequired when key creation is required but no session token is stored', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).rejects.toMatchObject(SESSION_REQUIRED)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects steps without a request under the hmac method', async () => {
    const deps = makeDeps(vi.fn<typeof fetch>())
    await deps.apiKeyStore.set(account.address, apiKeyFixture())

    await expect(
      ondoSignActions(deps, SigningMethod.HMAC, [SIWE_STEP], account.address)
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
  })
})

describe('ondoSignActions — API key capacity', () => {
  it('creates without a revoke when the registry contains nine keys', async () => {
    const created = createdApiKeyFixture()
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: Array.from({ length: 9 }, (_, index) =>
            listedApiKeyFixture(index)
          ),
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, result: created }))
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect((fetchImpl.mock.calls[0]?.[1] as RequestInit).method).toBe('GET')
    expect((fetchImpl.mock.calls[1]?.[1] as RequestInit).method).toBe('POST')
  })

  it('revokes the LI.FI-owned key at the ten-key cap before it creates a replacement', async () => {
    const stale = listedApiKeyFixture(9, {
      keyId: 'lifi-stale-key',
      name: 'lifi-perps',
    })
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: [
            ...Array.from({ length: 9 }, (_, index) =>
              listedApiKeyFixture(index)
            ),
            stale,
          ],
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: createdApiKeyFixture() })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    const [listUrl, listInit] = fetchImpl.mock.calls[0] as [string, RequestInit]
    const [revokeUrl, revokeInit] = fetchImpl.mock.calls[1] as [
      string,
      RequestInit,
    ]
    const [createUrl, createInit] = fetchImpl.mock.calls[2] as [
      string,
      RequestInit,
    ]
    expect(listUrl).toBe(`${BASE_URL}/v1/api_keys`)
    expect(listInit.method).toBe('GET')
    expect(revokeUrl).toBe(`${BASE_URL}/v1/api_keys/lifi-stale-key`)
    expect(revokeInit.method).toBe('DELETE')
    expect(createUrl).toBe(`${BASE_URL}/v1/api_keys`)
    expect(createInit.method).toBe('POST')
    expect(new Headers(listInit.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )
    expect(new Headers(revokeInit.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )
  })

  it('reclaims a LI.FI-owned key when the registry contains more than ten keys', async () => {
    const keys = Array.from({ length: 11 }, (_, index) =>
      listedApiKeyFixture(index)
    )
    keys[10] = listedApiKeyFixture(10, {
      keyId: 'over-cap-lifi-key',
      name: 'lifi-perps',
    })
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: keys }))
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: createdApiKeyFixture() })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      `${BASE_URL}/v1/api_keys/over-cap-lifi-key`
    )
    expect((fetchImpl.mock.calls[2]?.[1] as RequestInit).method).toBe('POST')
  })

  it('uses creation time and the stable key ID for deterministic oldest selection', async () => {
    const newest = listedApiKeyFixture(7, {
      keyId: 'newest-lifi-key',
      name: 'lifi-perps',
      createdAt: '2026-07-20T00:00:00.000Z',
    })
    const tiedOldestLast = listedApiKeyFixture(8, {
      keyId: 'z-oldest-lifi-key',
      name: 'lifi-perps',
      createdAt: '2026-06-01T00:00:00.000Z',
    })
    const tiedOldestFirst = listedApiKeyFixture(9, {
      keyId: 'a-oldest-lifi-key',
      name: 'lifi-perps',
      createdAt: '2026-06-01T00:00:00.000Z',
    })
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: [
            newest,
            tiedOldestLast,
            ...Array.from({ length: 7 }, (_, index) =>
              listedApiKeyFixture(index)
            ),
            tiedOldestFirst,
          ],
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: createdApiKeyFixture() })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      `${BASE_URL}/v1/api_keys/a-oldest-lifi-key`
    )
  })

  it('revokes the older LI.FI key on creation time alone when no tie-break applies', async () => {
    const younger = listedApiKeyFixture(8, {
      keyId: 'a-younger-lifi-key',
      name: 'lifi-perps',
      createdAt: '2026-07-10T00:00:00.000Z',
    })
    const older = listedApiKeyFixture(9, {
      keyId: 'z-older-lifi-key',
      name: 'lifi-perps',
      createdAt: '2026-06-15T00:00:00.000Z',
    })
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: [
            younger,
            ...Array.from({ length: 8 }, (_, index) =>
              listedApiKeyFixture(index)
            ),
            older,
          ],
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: createdApiKeyFixture() })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    expect(fetchImpl.mock.calls[1]?.[0]).toBe(
      `${BASE_URL}/v1/api_keys/z-older-lifi-key`
    )
  })

  it('does not select a LI.FI row without a usable keyId as the revoke target', async () => {
    const drifted = {
      ...listedApiKeyFixture(9, { name: 'lifi-perps' }),
      keyId: undefined,
    } as unknown as OndoApiKeyInfo
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        success: true,
        result: [
          ...Array.from({ length: 9 }, (_, index) =>
            listedApiKeyFixture(index)
          ),
          drifted,
        ],
      })
    )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: expect.stringContaining('10 API-key limit'),
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('treats a null key-list result as an empty registry and creates a key', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: null }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: createdApiKeyFixture() })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    expect(fetchImpl).toHaveBeenCalledTimes(2)
    expect((fetchImpl.mock.calls[0]?.[1] as RequestInit).method).toBe('GET')
    expect((fetchImpl.mock.calls[1]?.[1] as RequestInit).method).toBe('POST')
  })

  it('returns an SDK error without a revoke or create when all ten keys belong to other tools', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse({
        success: true,
        result: Array.from({ length: 10 }, (_, index) =>
          listedApiKeyFixture(index)
        ),
      })
    )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: expect.stringContaining('10 API-key limit'),
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('preserves a list failure and does not create a key', async () => {
    const fetchImpl = vi.fn<typeof fetch>().mockResolvedValueOnce(
      jsonResponse(
        {
          success: false,
          error: 'registry unavailable',
          error_code: 'REGISTRY_UNAVAILABLE',
        },
        500
      )
    )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).rejects.toMatchObject({
      errorCode: 'REGISTRY_UNAVAILABLE',
      message: expect.stringContaining('registry unavailable'),
    })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it('preserves a required revoke failure and does not create a key', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: [
            ...Array.from({ length: 9 }, (_, index) =>
              listedApiKeyFixture(index)
            ),
            listedApiKeyFixture(9, {
              keyId: 'failed-revoke-key',
              name: 'lifi-perps',
            }),
          ],
        })
      )
      .mockResolvedValueOnce(
        jsonResponse(
          {
            success: false,
            error: 'revoke rejected',
            error_code: 'REVOKE_REJECTED',
          },
          500
        )
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).rejects.toMatchObject({
      errorCode: 'REVOKE_REJECTED',
      message: expect.stringContaining('revoke rejected'),
    })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })
})

describe('ondoSignActions — API key wire mapping', () => {
  it('maps the venue secretKey wire field into a usable stored apiSecret that round-trips into HMAC signing', async () => {
    const created = createdApiKeyFixture()
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: [] }))
      .mockResolvedValueOnce(jsonResponse({ success: true, result: created }))
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await ondoSignActions(
      deps,
      SigningMethod.HMAC,
      [PLACE_ORDER_STEP],
      account.address
    )

    const stored = await deps.apiKeyStore.get(account.address)
    expect(stored).not.toBeNull()
    expect(stored?.apiSecret).toBe(created.secretKey)

    const signature = await hmacSignRequest(stored!.apiSecret, {
      timestampMs: 1,
      method: 'POST',
      pathWithQuery: '/v1/perps/orders',
      body: '{}',
    })
    expect(signature).toMatch(/^[0-9a-f]{64}$/)
  })

  it('signs with the mapped secret, not undefined', async () => {
    const created = createdApiKeyFixture()
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: [] }))
      .mockResolvedValueOnce(jsonResponse({ success: true, result: created }))
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    const signed = (
      await ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).signed as HmacSignedActionStep[]

    const { timestampMs } = signed[0].hmac
    const expected = await hmacSignRequest(created.secretKey, {
      timestampMs,
      method: PLACE_ORDER_STEP.request.method,
      pathWithQuery: PLACE_ORDER_STEP.request.path,
      body: PLACE_ORDER_STEP.request.body,
    })
    expect(signed[0].hmac.signature).toBe(expected)
  })

  it('throws loudly and persists nothing when the api_keys result carries no usable secret (future wire drift)', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: [] }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: {
            keyId: 'k',
            name: 'lifi-perps',
            createdAt: 'x',
            scopes: [],
          },
        })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.HMAC,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).rejects.toBeInstanceOf(OndoApiError)
    await expect(deps.apiKeyStore.get(account.address)).resolves.toBeNull()
  })
})

describe('ondoSignActions — SESSION', () => {
  it('accepts the venue terms with the session token and returns no signed steps', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: {} }))
    const deps = makeDeps(fetchImpl)
    const token = tokenFixture()
    await deps.tokenStore.set(account.address, token)

    const signed = await ondoSignActions(
      deps,
      SigningMethod.SESSION,
      [TERMS_STEP],
      account.address
    )

    expect(signed).toEqual({
      signed: [],
      executed: [accepted(TERMS_STEP)],
    })
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${BASE_URL}/v1/agreement`)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({
      termsVersion: 1,
      privacyVersion: 1,
    })
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )
    // Acceptance is recorded server-side; the stored token is left untouched.
    await expect(deps.tokenStore.get(account.address)).resolves.toEqual(token)
  })

  it('throws SetupRequired for the terms step without a stored session token', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.SESSION,
        [TERMS_STEP],
        account.address
      )
    ).rejects.toMatchObject(SESSION_REQUIRED)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('creates and stores an API key for the register step when none is stored', async () => {
    const created = createdApiKeyFixture({ keyId: 'created-key' })
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: [] }))
      .mockResolvedValueOnce(jsonResponse({ success: true, result: created }))
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    const signed = await ondoSignActions(
      deps,
      SigningMethod.SESSION,
      [REGISTER_KEY_STEP],
      account.address
    )

    expect(signed).toEqual({
      signed: [],
      executed: [accepted(REGISTER_KEY_STEP)],
    })
    const [url, init] = fetchImpl.mock.calls[1] as [string, RequestInit]
    expect(url).toBe(`${BASE_URL}/v1/api_keys`)
    expect(init.method).toBe('POST')
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )
    await expect(deps.apiKeyStore.get(account.address)).resolves.toEqual({
      keyId: 'created-key',
      apiSecret: created.secretKey,
      name: created.name,
      createdAt: created.createdAt,
      scopes: created.scopes,
    })
  })

  it('is a no-op for the register step when a key is already stored', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)
    await deps.apiKeyStore.set(account.address, apiKeyFixture())

    const signed = await ondoSignActions(
      deps,
      SigningMethod.SESSION,
      [REGISTER_KEY_STEP],
      account.address
    )

    expect(signed).toEqual({
      signed: [],
      executed: [accepted(REGISTER_KEY_STEP)],
    })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('hydrates and provisions the fixed deposit policy, then refreshes the canonical address', async () => {
    const depositAddress = '0x2222222222222222222222222222222222222222'
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: { accountID: 'acct-99' } })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, result: {} }))
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: [
            { address: depositAddress, coin: 'USDC', network: 'ethereum' },
          ],
        })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.SESSION,
        [CREATE_DEPOSIT_STEP],
        account.address
      )
    ).resolves.toEqual({
      signed: [],
      executed: [accepted(CREATE_DEPOSIT_STEP)],
    })

    const accountCall = fetchImpl.mock.calls[0] as [string, RequestInit]
    const provisionCall = fetchImpl.mock.calls[1] as [string, RequestInit]
    const refreshCall = fetchImpl.mock.calls[2] as [string, RequestInit]
    expect(accountCall[0]).toBe(`${BASE_URL}/v1/account`)
    expect(provisionCall[0]).toBe(`${BASE_URL}/v1/provision_address`)
    expect(JSON.parse(provisionCall[1].body as string)).toEqual({
      network: 'ethereum',
      symbol: 'USDC',
      deposit_destination: { id: 'acct-99', wallet: 'margin' },
    })
    expect(new Headers(provisionCall[1].headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )
    expect(refreshCall[0]).toBe(`${BASE_URL}/v1/wallet/deposit_address/list`)
    expect(JSON.parse(refreshCall[1].body as string)).toEqual({
      coins: ['USDC'],
      network: 'ethereum',
    })
  })

  it('rejects a missing or arbitrary deposit policy before provisioning', async () => {
    const missingFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: { accountID: 'acct-99' } })
      )
    const missingDeps = makeDeps(missingFetch)
    await missingDeps.tokenStore.set(account.address, tokenFixture())
    await expect(
      ondoSignActions(
        missingDeps,
        SigningMethod.SESSION,
        [
          {
            action: ActionType.CREATE_DEPOSIT_ADDRESS,
            session: {},
          } as ActionStep,
        ],
        account.address
      )
    ).rejects.toThrow(/unsupported deposit policy/)

    const arbitraryFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: { accountID: 'acct-99' } })
      )
    const arbitraryDeps = makeDeps(arbitraryFetch)
    await arbitraryDeps.tokenStore.set(account.address, tokenFixture())
    const arbitrary = {
      ...CREATE_DEPOSIT_STEP,
      session: {
        network: 'solana',
        symbol: 'USDT',
        depositDestination: { wallet: 'spot' },
      },
    } as unknown as ActionStep
    await expect(
      ondoSignActions(
        arbitraryDeps,
        SigningMethod.SESSION,
        [arbitrary],
        account.address
      )
    ).rejects.toThrow(/unsupported deposit policy/)
  })

  it('distinguishes a malformed refresh result from an empty address list', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: { accountID: 'acct-99' } })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, result: {} }))
      .mockResolvedValueOnce(
        jsonResponse({ success: true, result: { addresses: [{}] } })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())
    await expect(
      ondoSignActions(
        deps,
        SigningMethod.SESSION,
        [CREATE_DEPOSIT_STEP],
        account.address
      )
    ).rejects.toThrow(/deposit-address response is malformed/)
  })

  it('throws SetupRequired for a missing JWT and the session-expiry error for a rejected JWT', async () => {
    const missingFetch = vi.fn<typeof fetch>()
    const missing = makeDeps(missingFetch)
    await expect(
      ondoSignActions(
        missing,
        SigningMethod.SESSION,
        [CREATE_DEPOSIT_STEP],
        account.address
      )
    ).rejects.toMatchObject(SESSION_REQUIRED)
    expect(missingFetch).not.toHaveBeenCalled()

    const rejectedFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({ success: false, error: 'expired' }, 401)
      )
    const rejected = makeDeps(rejectedFetch)
    await rejected.tokenStore.set(account.address, tokenFixture())
    await expect(
      ondoSignActions(
        rejected,
        SigningMethod.SESSION,
        [CREATE_DEPOSIT_STEP],
        account.address
      )
    ).rejects.toBeInstanceOf(OndoSessionExpiredError)
  })

  it.each([
    DEFAULT_ONDO_API_URL,
    ONDO_SANDBOX_API_URL,
    'https://ondo.example.invalid/service',
  ])('posts a referral with the session token at %s', async (baseUrl) => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: {} }))
    const deps = makeDeps(fetchImpl, { baseUrl })
    await deps.tokenStore.set(account.address, tokenFixture())

    const signed = await ondoSignActions(
      deps,
      SigningMethod.SESSION,
      [REFERRAL_SESSION_STEP],
      account.address
    )

    expect(signed).toEqual({
      signed: [],
      executed: [accepted(REFERRAL_SESSION_STEP)],
    })
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${baseUrl}/v1/account/referral`)
    expect(init.method).toBe('POST')
    expect(JSON.parse(init.body as string)).toEqual({ code: 'fixture-code' })
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )
  })

  it.each([
    [
      'another origin',
      {
        ...REFERRAL_SESSION_STEP,
        request: {
          ...REFERRAL_SESSION_STEP.request,
          path: 'https://other.example.invalid/resource',
        },
      },
    ],
    [
      'another endpoint',
      {
        ...REFERRAL_SESSION_STEP,
        request: { ...REFERRAL_SESSION_STEP.request, path: '/v1/status' },
      },
    ],
    [
      'another method',
      {
        ...REFERRAL_SESSION_STEP,
        request: { ...REFERRAL_SESSION_STEP.request, method: 'PUT' },
      },
    ],
    [
      'another action',
      {
        ...REFERRAL_SESSION_STEP,
        action: ActionType.ACCEPT_PROVIDER_TERMS,
      },
    ],
  ] satisfies [
    string,
    HmacActionStep,
  ][])('refuses a session request for %s before it reaches the transport', async (_name, step) => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(deps, SigningMethod.SESSION, [step], account.address)
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('keeps accepted session results when a later request does not match its action', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: {} }))
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())
    const invalidReferral: HmacActionStep = {
      ...REFERRAL_SESSION_STEP,
      request: { ...REFERRAL_SESSION_STEP.request, method: 'PUT' },
    }

    const result = ondoSignActions(
      deps,
      SigningMethod.SESSION,
      [TERMS_STEP, invalidReferral],
      account.address
    )

    await expect(result).rejects.toBeInstanceOf(PerpsExecutionError)
    await expect(result).rejects.toMatchObject({
      response: { results: [accepted(TERMS_STEP)] },
      cause: { code: PerpsErrorCode.SDKError },
    })
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      `${BASE_URL}/v1/agreement`,
      expect.objectContaining({ method: 'POST' })
    )
  })

  it('throws SetupRequired for a request-bearing session step without a stored session token', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.SESSION,
        [REFERRAL_SESSION_STEP],
        account.address
      )
    ).rejects.toMatchObject(SESSION_REQUIRED)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects a step that is neither a session marker nor request-bearing under the session method', async () => {
    const deps = makeDeps(vi.fn<typeof fetch>())

    await expect(
      ondoSignActions(deps, SigningMethod.SESSION, [WASM_STEP], account.address)
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
  })

  it('keeps the earlier Accepted result when a later session step fails', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse({ success: true, result: {} }))
      .mockResolvedValueOnce(
        jsonResponse({ success: false, error: 'venue exploded' }, 500)
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    const error = await ondoSignActions(
      deps,
      SigningMethod.SESSION,
      [TERMS_STEP, REFERRAL_SESSION_STEP],
      account.address
    ).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(PerpsExecutionError)
    const { response, cause } = error as PerpsExecutionError
    expect(response.results).toEqual([accepted(TERMS_STEP)])
    expect(cause).toBeInstanceOf(OndoApiError)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('reports one Accepted result per completed session step, in step order', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockImplementation(async () =>
        jsonResponse({ success: true, result: {} })
      )
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.SESSION,
        [TERMS_STEP, REFERRAL_SESSION_STEP, TERMS_STEP],
        account.address
      )
    ).resolves.toEqual({
      signed: [],
      executed: [
        accepted(TERMS_STEP),
        accepted(REFERRAL_SESSION_STEP),
        accepted(TERMS_STEP),
      ],
    })
  })

  it('adds the login address to the address book with a signed challenge', async () => {
    const challengeMessage =
      'app.ondo.finance wants you to add a withdrawal address.\nNonce: abc123'
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        jsonResponse({
          success: true,
          result: { id: 'challenge-wd-1', message: challengeMessage },
        })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true, result: {} }))
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    const signed = await ondoSignActions(
      deps,
      SigningMethod.SESSION,
      [ADD_WITHDRAWAL_ADDRESS_STEP],
      `0x${account.address.slice(2).toLowerCase()}`,
      { userWallet }
    )

    expect(signed).toEqual({
      signed: [],
      executed: [accepted(ADD_WITHDRAWAL_ADDRESS_STEP)],
    })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
    const [challengeUrl, challengeInit] = fetchImpl.mock.calls[0] as [
      string,
      RequestInit,
    ]
    expect(challengeUrl).toBe(
      `${BASE_URL}/v1/auth/erc-4361/address_book/get_challenge`
    )
    expect(challengeInit.method).toBe('POST')
    expect(new Headers(challengeInit.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )
    expect(JSON.parse(challengeInit.body as string)).toEqual({
      walletAddress: account.address,
      chainId: '1',
      withdrawalAddress: account.address,
    })

    const [completeUrl, completeInit] = fetchImpl.mock.calls[1] as [
      string,
      RequestInit,
    ]
    expect(completeUrl).toBe(
      `${BASE_URL}/v1/auth/erc-4361/address_book/complete_challenge`
    )
    expect(completeInit.method).toBe('POST')
    expect(new Headers(completeInit.headers).get('authorization')).toBe(
      'Bearer ondo-jwt-token'
    )
    const completeBody = JSON.parse(completeInit.body as string)
    expect(completeBody).toEqual({
      id: 'challenge-wd-1',
      signature: expect.stringMatching(/^0x[0-9a-f]+$/),
      withdrawalAddress: account.address,
      addressLabel: 'LI.FI',
    })
    await expect(
      verifyMessage({
        address: account.address,
        message: challengeMessage,
        signature: completeBody.signature,
      })
    ).resolves.toBe(true)
  })

  it('throws SetupRequired for the withdrawal-address step without a stored session token', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.SESSION,
        [ADD_WITHDRAWAL_ADDRESS_STEP],
        account.address,
        { userWallet }
      )
    ).rejects.toMatchObject(SESSION_REQUIRED)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('throws the SIWE user-wallet SDKError for the withdrawal-address step without a user wallet', async () => {
    const fetchImpl = vi.fn<typeof fetch>()
    const deps = makeDeps(fetchImpl)
    await deps.tokenStore.set(account.address, tokenFixture())

    const withoutWallet = ondoSignActions(
      deps,
      SigningMethod.SESSION,
      [ADD_WITHDRAWAL_ADDRESS_STEP],
      account.address
    )
    const siweWithoutWallet = ondoSignActions(
      deps,
      SigningMethod.SIWE,
      [SIWE_STEP],
      account.address
    )

    const expected = {
      code: PerpsErrorCode.SDKError,
      message:
        'Ondo SIWE login requires the user wallet. Pass `userWallet` when creating the perps client.',
    }
    await expect(siweWithoutWallet).rejects.toMatchObject(expected)
    await expect(withoutWallet).rejects.toMatchObject(expected)
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('rejects a bare session marker with an action it has no executor for', async () => {
    const deps = makeDeps(vi.fn<typeof fetch>())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.SESSION,
        [{ action: ActionType.SET_REFERRAL, session: {} }],
        account.address
      )
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
  })
})

describe('ondoSignActions — unsupported methods', () => {
  it('throws SDKError for signing methods Ondo does not use', async () => {
    const deps = makeDeps(vi.fn<typeof fetch>())

    await expect(
      ondoSignActions(
        deps,
        SigningMethod.EIP712,
        [PLACE_ORDER_STEP],
        account.address
      )
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
  })
})
