import {
  createMemoryStorage,
  PerpsError,
  PerpsExecutionError,
} from '@lifi/perps-sdk'
import {
  ActionType,
  PerpsErrorCode,
  SigningMethod,
  UserActionStatus,
  type WasmBlobActionStep,
  type WasmBlobSignedActionStep,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  ADDRESS,
  makeDeps,
  REGISTERED_API_KEYS,
} from '../../test/signActionsFixtures.js'
import { unconfirmedIndeterminateErrorText } from '../copy.js'
import { LighterApiClient } from '../utils/apiClient.js'
import { LighterKeyStore } from './LighterKeyStore.js'
import type { LighterSigner } from './LighterSigner.js'
import {
  createLighterApiKeyFreshness,
  type LighterSignActionsDeps,
  lighterSignActions,
} from './signActions.js'

const WIRE_BASE_URL = 'https://lighter.test'

function makeWireDeps(mutationResponse?: () => Response): {
  deps: LighterSignActionsDeps
  keyStore: LighterKeyStore
  requests: { url: string; init?: RequestInit }[]
} {
  const requests: { url: string; init?: RequestInit }[] = []
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    requests.push({ url, init })
    if (init?.method === 'POST' && mutationResponse) {
      return mutationResponse()
    }
    return new Response(
      JSON.stringify({ ...REGISTERED_API_KEYS, used_code: '' }),
      { status: 200, headers: { 'content-type': 'application/json' } }
    )
  }) as unknown as typeof fetch
  const keyStore = new LighterKeyStore(createMemoryStorage())
  return {
    deps: {
      providerKey: 'lighter',
      signer: {
        createAuthToken: vi.fn(async () => 'auth-token-xyz'),
      } as unknown as LighterSigner,
      keyStore,
      apiClient: new LighterApiClient(WIRE_BASE_URL, { fetchImpl }),
      apiKeyFreshness: createLighterApiKeyFreshness(),
      resolveAccountIndex: vi.fn(async () => 99),
    },
    keyStore,
    requests,
  }
}

function wirePost(requests: { url: string; init?: RequestInit }[]): {
  url: string
  init?: RequestInit
} {
  const posts = requests.filter((request) => request.init?.method === 'POST')
  expect(posts).toHaveLength(1)
  return posts[0]
}

describe('lighterSignActions', () => {
  describe('WASM_BLOB — ACCOUNT_TYPE (changeAccountTier)', () => {
    const accountTypeStep: WasmBlobActionStep = {
      action: ActionType.ACCOUNT_TYPE,
      wasmSignParams: {
        kind: 'changeAccountTier',
        account_index: 99,
        new_tier: 'premium',
        nonce: -1,
      },
    }

    async function setStoredKey(keyStore: LighterKeyStore): Promise<void> {
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })
    }

    it('executes client-side via a direct venue POST and reports an Accepted result', async () => {
      const { deps, signer, keyStore, postForm } = makeDeps()
      await setStoredKey(keyStore)

      const { signed, executed } = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [accountTypeStep],
        ADDRESS
      )

      // No backend-bound step: the action already ran against the venue.
      expect(signed).toHaveLength(0)
      expect(executed).toEqual([
        { action: ActionType.ACCOUNT_TYPE, status: UserActionStatus.Accepted },
      ])

      expect(postForm).toHaveBeenCalledTimes(1)
      expect(postForm).toHaveBeenCalledWith(
        '/api/v1/changeAccountTier',
        'auth-token-xyz',
        { account_index: 99, new_tier: 'premium' }
      )

      const createAuthCalls = (
        signer.createAuthToken as ReturnType<typeof vi.fn>
      ).mock.calls
      expect(createAuthCalls).toHaveLength(1)
      expect(createAuthCalls[0]).toEqual([
        {
          apiKeyPrivateKey: '0xabc',
          apiKeyIndex: 42,
          accountIndex: 99,
        },
      ])
    })

    it('carries the auth token in the Authorization header, not the form body', async () => {
      const { deps, keyStore, requests } = makeWireDeps()
      await setStoredKey(keyStore)

      await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [accountTypeStep],
        ADDRESS
      )

      const post = wirePost(requests)
      expect(post.url).toBe(`${WIRE_BASE_URL}/api/v1/changeAccountTier`)
      expect(new Headers(post.init?.headers).get('Authorization')).toBe(
        'auth-token-xyz'
      )
      expect(post.init?.body).toBe('account_index=99&new_tier=premium')
      expect(String(post.init?.body)).not.toContain('auth-token-xyz')
    })

    it.each([
      {
        label: '503 HTML response',
        status: 503,
        body: '<html>Unavailable</html>',
      },
      { label: '503 rejection body', status: 503, body: '{"code":21520}' },
      { label: 'empty 200 response', status: 200, body: '' },
      { label: '200 without a code', status: 200, body: '{"message":"ok"}' },
      { label: '200 with a null body', status: 200, body: 'null' },
      { label: '200 with a string code', status: 200, body: '{"code":"200"}' },
      { label: '200 with an object code', status: 200, body: '{"code":{}}' },
      {
        label: '200 with a fractional code',
        status: 200,
        body: '{"code":200.5}',
      },
      { label: '400 without a venue verdict', status: 400, body: '' },
    ])('reports $label as Indeterminate without retrying', async ({
      status,
      body,
    }) => {
      const { deps, keyStore, requests } = makeWireDeps(
        () => new Response(body, { status })
      )
      await setStoredKey(keyStore)

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [accountTypeStep, accountTypeStep],
        ADDRESS
      )

      expect(result).toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.ACCOUNT_TYPE,
            status: UserActionStatus.Indeterminate,
            errorCode: PerpsErrorCode.ServerError,
            error: expect.any(String),
          },
        ],
      })
      wirePost(requests)
    })

    it.each([
      200, 400,
    ])('reports a parsed rejection on HTTP %i as a definitive refusal', async (status) => {
      const { deps, keyStore, requests } = makeWireDeps(
        () =>
          new Response(
            '{"code":21520,"message":"account is not eligible for this operation"}',
            { status }
          )
      )
      await setStoredKey(keyStore)

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [accountTypeStep],
        ADDRESS
      )

      expect(result).toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.ACCOUNT_TYPE,
            status: UserActionStatus.Failed,
            errorCode: PerpsErrorCode.SetupRequired,
            error: expect.stringContaining(
              'account is not eligible for this operation'
            ),
          },
        ],
      })
      wirePost(requests)
    })

    it('never POSTs when the auth token cannot be created', async () => {
      const { deps, keyStore, postForm } = makeDeps({
        createAuthToken: vi.fn(async () => {
          throw new Error('Lighter CreateAuthToken failed: wasm trap')
        }),
      } as unknown as Partial<LighterSigner>)
      await setStoredKey(keyStore)

      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [accountTypeStep],
          ADDRESS
        )
      ).rejects.toThrow('Lighter CreateAuthToken failed')
      expect(postForm).not.toHaveBeenCalled()
    })

    it('never routes the issued auth token through a backend-bound step', async () => {
      const { deps, keyStore } = makeDeps()
      await setStoredKey(keyStore)

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [accountTypeStep],
        ADDRESS
      )

      // The array `execute` would forward to /executeAction is empty, so the
      // token can never reach the LI.FI backend.
      expect(JSON.stringify(result)).not.toContain('auth-token-xyz')
    })

    it('reports a venue rule violation verbatim as a refused ExchangeRejected result', async () => {
      const { deps, keyStore } = makeDeps({}, async () => ({
        status: 400,
        data: { code: 21000, message: 'account has open positions' },
      }))
      await setStoredKey(keyStore)

      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [accountTypeStep],
          ADDRESS
        )
      ).resolves.toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.ACCOUNT_TYPE,
            status: UserActionStatus.Failed,
            errorCode: PerpsErrorCode.ExchangeRejected,
            error: expect.stringContaining('account has open positions'),
          },
        ],
      })
    })

    it('reports venue code 21520 as a refused SetupRequired result', async () => {
      const { deps, keyStore } = makeDeps({}, async () => ({
        status: 400,
        data: {
          code: 21520,
          message: 'account is not eligible for this operation',
        },
      }))
      await setStoredKey(keyStore)

      const { executed } = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [accountTypeStep],
        ADDRESS
      )
      expect(executed).toEqual([
        expect.objectContaining({
          status: UserActionStatus.Failed,
          errorCode: PerpsErrorCode.SetupRequired,
          error: expect.stringContaining(
            'account is not eligible for this operation'
          ),
        }),
      ])
    })

    it('refuses code 41003 — the referral settle rule is not shared', async () => {
      const { deps, keyStore } = makeDeps({}, async () => ({
        status: 400,
        data: { code: 41003, message: 'Referral code already used' },
      }))
      await setStoredKey(keyStore)

      const { executed } = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [accountTypeStep],
        ADDRESS
      )
      expect(executed).toEqual([
        expect.objectContaining({
          status: UserActionStatus.Failed,
          error: expect.stringContaining('code 41003'),
        }),
      ])
    })

    it('throws when no API key is registered for the address', async () => {
      const { deps } = makeDeps()
      const step: WasmBlobActionStep = {
        action: ActionType.ACCOUNT_TYPE,
        wasmSignParams: { kind: 'changeAccountTier', nonce: -1 },
      }
      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS)
      ).rejects.toThrow(/No Lighter API key registered/)
    })

    it('rejects a null field instead of sending the string "null" to the venue', async () => {
      const { deps, keyStore, postForm } = makeDeps()
      await setStoredKey(keyStore)
      const step: WasmBlobActionStep = {
        action: ActionType.ACCOUNT_TYPE,
        wasmSignParams: {
          kind: 'changeAccountTier',
          account_index: null,
          new_tier: 'premium',
          nonce: -1,
        },
      }
      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS)
      ).rejects.toThrow(/missing account_index or new_tier/)
      expect(postForm).not.toHaveBeenCalled()
    })
  })

  describe('WASM_BLOB — SET_REFERRAL (referral/use)', () => {
    const referralStep: WasmBlobActionStep = {
      action: ActionType.SET_REFERRAL,
      wasmSignParams: {
        kind: 'referralUse',
        l1_address: ADDRESS.toLowerCase(),
        referral_code: 'LIFI',
        x: 'lifi_x',
        nonce: -2,
      },
    }

    it('executes client-side via a direct venue POST and reports an Accepted result', async () => {
      const { deps, keyStore, postForm } = makeDeps()
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const { signed, executed } = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      )

      expect(signed).toHaveLength(0)
      expect(executed).toEqual([
        { action: ActionType.SET_REFERRAL, status: UserActionStatus.Accepted },
      ])
      expect(postForm).toHaveBeenCalledTimes(1)
      expect(postForm).toHaveBeenCalledWith(
        '/api/v1/referral/use',
        'auth-token-xyz',
        {
          l1_address: ADDRESS.toLowerCase(),
          referral_code: 'LIFI',
          x: 'lifi_x',
        }
      )
      expect(await keyStore.get(ADDRESS)).toMatchObject({
        appliedReferralCode: 'LIFI',
      })
    })

    it('carries the auth token in the Authorization header, not the form body', async () => {
      const { deps, keyStore, requests } = makeWireDeps()
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      )

      const post = wirePost(requests)
      expect(post.url).toBe(`${WIRE_BASE_URL}/api/v1/referral/use`)
      expect(new Headers(post.init?.headers).get('Authorization')).toBe(
        'auth-token-xyz'
      )
      expect(post.init?.body).toBe(
        `l1_address=${ADDRESS.toLowerCase()}&referral_code=LIFI&x=lifi_x`
      )
      expect(String(post.init?.body)).not.toContain('auth-token-xyz')
    })

    it('reports a venue rejection verbatim as a refused result', async () => {
      const { deps, keyStore } = makeDeps({}, async () => ({
        status: 400,
        data: { code: 21001, message: 'referral code already applied' },
      }))
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const { executed } = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      )
      expect(executed).toEqual([
        expect.objectContaining({
          action: ActionType.SET_REFERRAL,
          status: UserActionStatus.Failed,
          error: expect.stringContaining('referral code already applied'),
        }),
      ])
    })

    it('reads the applied code first and skips the POST when the account carries one', async () => {
      const { deps, keyStore, postForm, getAuthed } = makeDeps(
        {},
        undefined,
        undefined,
        async () => ({ used_code: 'LIFI' })
      )
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const result = (
        await lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [referralStep],
          ADDRESS
        )
      ).signed as WasmBlobSignedActionStep[]

      expect(result).toHaveLength(0)
      expect(getAuthed).toHaveBeenCalledWith(
        '/api/v1/referral/userReferrals',
        'auth-token-xyz',
        { l1_address: ADDRESS.toLowerCase() }
      )
      expect(postForm).not.toHaveBeenCalled()
      expect(await keyStore.get(ADDRESS)).toMatchObject({
        appliedReferralCode: 'LIFI',
      })
    })

    it('skips the POST and stores a foreign applied referral code', async () => {
      const { deps, keyStore, postForm } = makeDeps(
        {},
        undefined,
        undefined,
        async () => ({ used_code: 'SOMEONE_ELSE' })
      )
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      )

      expect(postForm).not.toHaveBeenCalled()
      expect(await keyStore.get(ADDRESS)).toMatchObject({
        appliedReferralCode: 'SOMEONE_ELSE',
      })
    })

    it('stores the marker when the POST reports code 41003', async () => {
      const { deps, keyStore } = makeDeps({}, async () => ({
        status: 400,
        data: { code: 41003, message: 'Referral code already used' },
      }))
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      )

      expect(result).toEqual({ signed: [], executed: [] })
      expect(await keyStore.get(ADDRESS)).toMatchObject({
        appliedReferralCode: 'LIFI',
      })
    })

    it.each([
      {
        label: 'a 503 already-applied body',
        status: 503,
        body: '{"code":41003}',
      },
      { label: 'a 503 success body', status: 503, body: '{"code":200}' },
      { label: 'an empty 200 body', status: 200, body: '' },
    ])('does not mark the referral applied after $label', async ({
      status,
      body,
    }) => {
      const { deps, keyStore, requests } = makeWireDeps(
        () => new Response(body, { status })
      )
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [referralStep],
          ADDRESS
        )
      ).resolves.toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.SET_REFERRAL,
            status: UserActionStatus.Indeterminate,
            errorCode: PerpsErrorCode.ServerError,
            error: expect.any(String),
          },
        ],
      })
      expect((await keyStore.get(ADDRESS))?.appliedReferralCode).toBeUndefined()
      wirePost(requests)
    })

    it('reports a refused result for a rejection code other than 41003', async () => {
      const { deps, keyStore } = makeDeps({}, async () => ({
        status: 400,
        data: { code: 41004, message: 'Referral code does not exist' },
      }))
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const { executed } = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      )
      expect(executed).toEqual([
        expect.objectContaining({
          status: UserActionStatus.Failed,
          errorCode: PerpsErrorCode.ExchangeRejected,
          error: expect.stringMatching(
            /rejected \(code 41004\): Referral code does not exist/
          ),
        }),
      ])
      expect(await keyStore.get(ADDRESS)).not.toHaveProperty(
        'appliedReferralCode'
      )
    })

    it('reports an Indeterminate result when the POST gets no answer', async () => {
      const { deps, keyStore } = makeDeps({}, async () => {
        throw new Error('socket hang up')
      })
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      )

      expect(result).toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.SET_REFERRAL,
            status: UserActionStatus.Indeterminate,
            error: unconfirmedIndeterminateErrorText(
              ActionType.SET_REFERRAL,
              'lighter'
            ),
            errorCode: PerpsErrorCode.ServerError,
          },
        ],
      })
      expect(await keyStore.get(ADDRESS)).not.toHaveProperty(
        'appliedReferralCode'
      )
    })

    it('rethrows a RateLimitExceeded POST failure instead of reporting a result', async () => {
      const { deps, keyStore } = makeDeps({}, async () => {
        throw new PerpsError(PerpsErrorCode.RateLimitExceeded, 'HTTP 429')
      })
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [referralStep],
          ADDRESS
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })
    })

    it('throws PerpsExecutionError with the Accepted result when the marker write fails', async () => {
      const { deps, keyStore } = makeDeps()
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })
      const writeError = new Error('storage quota exceeded')
      vi.spyOn(keyStore, 'markReferralApplied').mockRejectedValueOnce(
        writeError
      )

      const error = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      ).catch((e: unknown) => e)

      expect(error).toBeInstanceOf(PerpsExecutionError)
      const executionError = error as PerpsExecutionError
      expect(executionError.response.results).toEqual([
        { action: ActionType.SET_REFERRAL, status: UserActionStatus.Accepted },
      ])
      expect(executionError.cause).toBe(writeError)
    })

    it('stops the batch at a refused step and signs nothing after it', async () => {
      const { deps, keyStore, signer } = makeDeps({}, async () => ({
        status: 400,
        data: { code: 41004, message: 'Referral code does not exist' },
      }))
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })
      const orderStep: WasmBlobActionStep = {
        action: ActionType.PLACE_ORDER,
        wasmSignParams: { market_index: 0, nonce: 1 },
      }

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep, orderStep],
        ADDRESS
      )

      expect(result.signed).toEqual([])
      expect(result.executed).toHaveLength(1)
      expect(result.executed[0]?.status).toBe(UserActionStatus.Failed)
      expect(signer.sign).not.toHaveBeenCalled()
    })

    it('logs the read failure at debug level and still POSTs', async () => {
      const debug = vi.spyOn(console, 'debug').mockImplementation(() => {})
      const readError = new Error('userReferrals unavailable')
      const { deps, keyStore, postForm } = makeDeps(
        {},
        undefined,
        undefined,
        async () => {
          throw readError
        }
      )
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [referralStep],
        ADDRESS
      )

      expect(postForm).toHaveBeenCalledWith(
        '/api/v1/referral/use',
        'auth-token-xyz',
        expect.objectContaining({ referral_code: 'LIFI' })
      )
      expect(debug).toHaveBeenCalledTimes(1)
      const [message, loggedError] = debug.mock.calls[0]
      expect(message).toContain(ADDRESS)
      expect(message).toContain('/api/v1/referral/userReferrals')
      expect(loggedError).toBe(readError)
      debug.mockRestore()
    })
  })
})
