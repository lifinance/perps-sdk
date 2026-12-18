import type { PerpsProviderPlugin } from '@lifi/perps-sdk'
import {
  type ActionResult,
  ActionType,
  type HmacActionStep,
  type HmacSignedActionStep,
  PerpsErrorCode,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  ADDRESS,
  API_KEY,
  API_URL,
  envelope,
  fetchMock,
  loggedInProvider,
  recorded,
  respond,
  STUB_CLIENT,
  venueMock,
} from '../test/OndoProviderFixtures.js'
import { hmacSignRequest } from './auth/hmac.js'
import { OndoApiKeyStore } from './auth/OndoApiKeyStore.js'
import { ondoProvider } from './OndoProvider.js'
import type { OndoCreatedApiKey } from './types/wire.js'

const CREATED_API_KEY: OndoCreatedApiKey = {
  keyId: 'ondoKeyId_abc',
  name: 'lifi-perps',
  createdAt: '2026-07-15T12:31:55.781433839Z',
  scopes: ['trade', 'transfer'],
  secretKey: 'ondoApiSecret_xyz',
}

const PLACE_ORDER_STEP: HmacActionStep = {
  action: ActionType.PLACE_ORDER,
  request: {
    method: 'POST',
    path: '/v1/perps/orders',
    body: '{"market":"AAPL-USD.P","side":"buy","size":"1","type":"market"}',
  },
}

describe('OndoProvider — write-action surface', () => {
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
    venueMock.statusAnswer = { offsetMs: -10_000, status: 200 }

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
    venueMock.statusAnswer = { offsetMs: 12_000, status: 200 }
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
    venueMock.statusAnswer = { offsetMs: -10_000, status: 400 }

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
