import {
  createMemoryStorage,
  PerpsError,
  PerpsExecutionError,
  type SignActionProgress,
} from '@lifi/perps-sdk'
import type {
  EvmTxActionStep,
  EvmTxSignedActionStep,
  WasmBlobActionStep,
  WasmBlobSignedActionStep,
} from '@lifi/perps-types'
import {
  ActionType,
  PerpsErrorCode,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import { type Address, type Chain, createWalletClient, custom } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arbitrum, base, mainnet } from 'viem/chains'
import { describe, expect, it, type Mock, vi } from 'vitest'
import { unconfirmedIndeterminateErrorText } from '../copy.js'
import { type ApiParams, LighterApiClient } from '../utils/apiClient.js'
import { LighterKeyStore } from './LighterKeyStore.js'
import type { LighterSigner } from './LighterSigner.js'
import {
  createLighterApiKeyFreshness,
  type LighterSignActionsDeps,
  lighterSignActions,
} from './signActions.js'

type PostFormResult = { status: number; data: unknown }
type PostFormImpl = (
  path: string,
  authToken: string,
  params: ApiParams
) => Promise<PostFormResult>
type GetImpl = (path: string, params?: ApiParams) => Promise<unknown>
type GetAuthedImpl = (
  path: string,
  authToken: string,
  params?: ApiParams
) => Promise<unknown>
const OK_MUTATION: PostFormResult = { status: 200, data: { code: 200 } }

/** Venue slot state that matches the API key every test stores. */
const REGISTERED_API_KEYS = {
  code: 200,
  api_keys: [{ api_key_index: 42, public_key: '0xdef' }],
}

const ADDRESS: Address = '0x1111111111111111111111111111111111111111'

const STD_SIGNED = {
  txType: 7,
  txInfo: '{"std":"info"}',
  txHash: 'std-hash',
}

// SEND_ASSET reuses Lighter's L2Transfer, so the bare signer answers txType 12.
const SEND_ASSET_SIGNED = {
  txType: 12,
  txInfo: '{"send":"asset"}',
  txHash: 'send-asset-hash',
}

const REGISTER_MESSAGE = 'lighter-register-msg'

const REGISTER_SIGNED = {
  txType: 8,
  txInfo: '{"L1Sig":""}',
  txHash: 'register-hash',
}

const APPROVE_INTEGRATOR_MESSAGE = 'lighter-approve-integrator-msg'

const APPROVE_INTEGRATOR_SIGNED = {
  txType: 45,
  txInfo: '{"IntegratorAccountIndex":5,"L1Sig":""}',
  txHash: 'approve-integrator-hash',
}

const TRANSFER_MESSAGE = 'lighter-transfer-msg'

const TRANSFER_SIGNED = {
  txType: 12,
  txInfo: '{"ToAccountIndex":7,"L1Sig":""}',
  txHash: 'transfer-hash',
}

const withL1Sig = (
  signed: { txType: number; txInfo: string; txHash: string },
  l1Signature: string
) => ({
  ...signed,
  txInfo: JSON.stringify({ ...JSON.parse(signed.txInfo), L1Sig: l1Signature }),
})

function makeDeps(
  overrides: Partial<LighterSigner> = {},
  postFormImpl?: PostFormImpl,
  getImpl?: GetImpl,
  getAuthedImpl?: GetAuthedImpl
): {
  deps: LighterSignActionsDeps
  signer: { [K in keyof LighterSigner]?: unknown }
  keyStore: LighterKeyStore
  postForm: Mock
  get: Mock
  getAuthed: Mock
} {
  const baseSigner = {
    sign: vi.fn(async () => STD_SIGNED),
    createApiKey: vi.fn(async () => ({
      publicKey: '0xpub',
      privateKey: '0xpriv',
      messageToSign: REGISTER_MESSAGE,
    })),
    signChangePubKey: vi.fn(
      async (
        _context: unknown,
        _nonce: number,
        _skipNonce: boolean,
        l1Signature: string
      ) => withL1Sig(REGISTER_SIGNED, l1Signature)
    ),
    getL1Message: vi.fn(async (action: ActionType) =>
      action === ActionType.TRANSFER
        ? TRANSFER_MESSAGE
        : APPROVE_INTEGRATOR_MESSAGE
    ),
    signL1Countersigned: vi.fn(
      async (
        action: ActionType,
        _params: unknown,
        _context: unknown,
        l1Signature: string
      ) =>
        withL1Sig(
          action === ActionType.TRANSFER
            ? TRANSFER_SIGNED
            : APPROVE_INTEGRATOR_SIGNED,
          l1Signature
        )
    ),
    createAuthToken: vi.fn(async () => 'auth-token-xyz'),
  }
  const signer = { ...baseSigner, ...overrides } as unknown as LighterSigner
  const keyStore = new LighterKeyStore(createMemoryStorage())
  const postForm = vi.fn(postFormImpl ?? (async () => OK_MUTATION))
  const get = vi.fn(getImpl ?? (async () => REGISTERED_API_KEYS))
  const getAuthed = vi.fn(getAuthedImpl ?? (async () => ({ used_code: '' })))
  const apiClient = { get, postForm, getAuthed } as unknown as LighterApiClient
  return {
    deps: {
      providerKey: 'lighter',
      signer,
      keyStore,
      apiClient,
      apiKeyFreshness: createLighterApiKeyFreshness(),
      resolveAccountIndex: vi.fn(async () => 99),
    },
    signer: signer as unknown as { [K in keyof LighterSigner]?: unknown },
    keyStore,
    postForm,
    get,
    getAuthed,
  }
}

const WIRE_BASE_URL = 'https://lighter.test'

/**
 * Deps whose `apiClient` is a real {@link LighterApiClient} over a recording
 * `fetch`, so a spec asserts the wire request instead of a stubbed method call.
 * GET responses answer `used_code: ''`, so referral steps still POST.
 */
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

/** The single form POST the recording `fetch` observed. */
function wirePost(requests: { url: string; init?: RequestInit }[]): {
  url: string
  init?: RequestInit
} {
  const posts = requests.filter((request) => request.init?.method === 'POST')
  expect(posts).toHaveLength(1)
  return posts[0]
}

describe('lighterSignActions', () => {
  describe('WASM_BLOB — standard wasm action', () => {
    it('uses the stored API key to sign and returns the signedTx envelope', async () => {
      const { deps, signer, keyStore } = makeDeps()
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const step: WasmBlobActionStep = {
        action: ActionType.PLACE_ORDER,
        wasmSignParams: { market_index: 0, nonce: 1 },
      }
      const result = (
        await lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS)
      ).signed as WasmBlobSignedActionStep[]

      expect(result).toHaveLength(1)
      expect(result[0].action).toBe(ActionType.PLACE_ORDER)
      expect(result[0].wasmSignParams).toEqual({ market_index: 0, nonce: 1 })
      expect(result[0].signedTx).toEqual(STD_SIGNED)
      expect((signer.sign as ReturnType<typeof vi.fn>).mock.calls[0]).toEqual([
        ActionType.PLACE_ORDER,
        { market_index: 0, nonce: 1 },
        { apiKeyPrivateKey: '0xabc', apiKeyIndex: 42, accountIndex: 99 },
      ])
    })

    it('projects the signed client_order_index onto the step', async () => {
      const { deps, keyStore } = makeDeps()
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const steps: WasmBlobActionStep[] = [
        {
          action: ActionType.PLACE_ORDER,
          wasmSignParams: { market_index: 0, client_order_index: 7, nonce: 1 },
        },
        {
          action: ActionType.PLACE_TWAP_ORDER,
          wasmSignParams: { market_index: 0, client_order_index: 8, nonce: 2 },
        },
        {
          action: ActionType.PLACE_TRIGGER_ORDER,
          wasmSignParams: { market_index: 0, client_order_index: 9, nonce: 3 },
        },
        {
          action: ActionType.CANCEL_ORDER,
          wasmSignParams: { market_index: 0, order_index: 900, nonce: 4 },
        },
      ]
      const result = (
        await lighterSignActions(deps, SigningMethod.WASM_BLOB, steps, ADDRESS)
      ).signed as WasmBlobSignedActionStep[]

      expect(result[0].clientOrderIndex).toBe('7')
      expect(result[1].clientOrderIndex).toBe('8')
      expect(result[2].clientOrderIndex).toBe('9')
      expect(result[3]).not.toHaveProperty('clientOrderIndex')
    })

    it.each([
      [
        'the parent of an OTO group',
        {
          grouping_type: 1,
          orders: [
            { market_index: 0, client_order_index: 7 },
            { market_index: 0, client_order_index: 8 },
          ],
        },
        '7',
      ],
      [
        'the first leg of an OCO pair',
        {
          grouping_type: 2,
          orders: [
            { market_index: 0, client_order_index: 21 },
            { market_index: 0, client_order_index: 22 },
          ],
        },
        '21',
      ],
      [
        'nothing for an empty orders list',
        { grouping_type: 1, orders: [] },
        undefined,
      ],
      [
        'nothing for a parent without a client_order_index',
        {
          grouping_type: 1,
          orders: [
            { market_index: 0 },
            { market_index: 0, client_order_index: 8 },
          ],
        },
        undefined,
      ],
    ])('projects %s of a grouped step onto the step', async (_, wasmSignParams, expected) => {
      const { deps } = makeDeps()
      await deps.keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })

      const step: WasmBlobActionStep = {
        action: ActionType.PLACE_ORDER,
        wasmSignParams: { ...wasmSignParams, nonce: 1 },
      }
      const result = (
        await lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS)
      ).signed as WasmBlobSignedActionStep[]

      if (expected === undefined) {
        expect(result[0]).not.toHaveProperty('clientOrderIndex')
      } else {
        expect(result[0].clientOrderIndex).toBe(expected)
      }
    })

    it('throws when no Lighter API key is registered for the address', async () => {
      const { deps } = makeDeps()
      const step: WasmBlobActionStep = {
        action: ActionType.CANCEL_ORDER,
        wasmSignParams: { market_index: 0, order_index: 1, nonce: 1 },
      }
      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS)
      ).rejects.toThrow(/No Lighter API key registered/)
    })
  })

  describe('WASM_BLOB — registered-key freshness', () => {
    const orderStep: WasmBlobActionStep = {
      action: ActionType.PLACE_ORDER,
      wasmSignParams: { market_index: 0, nonce: 1 },
    }
    const registerStep: WasmBlobActionStep = {
      action: ActionType.REGISTER_API_KEY,
      wasmSignParams: { api_key_index: 42, nonce: 7 },
    }
    const ROTATED_API_KEYS = {
      code: 200,
      api_keys: [{ api_key_index: 42, public_key: '0xrotated' }],
    }
    const EMPTY_SLOT_API_KEYS = { code: 200, api_keys: [] }

    async function setStoredKey(keyStore: LighterKeyStore): Promise<void> {
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xabc',
        apiKeyPublicKey: '0xdef',
      })
    }

    it('rejects a rotated slot with the setup-gate code before any signature', async () => {
      const { deps, signer, keyStore } = makeDeps(
        undefined,
        undefined,
        async () => ROTATED_API_KEYS
      )
      await setStoredKey(keyStore)

      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [orderStep], ADDRESS)
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining('no longer registered'),
      })
      expect(signer.sign).not.toHaveBeenCalled()
    })

    it('signs a matching slot after a single extra request', async () => {
      const { deps, signer, keyStore, get } = makeDeps()
      await setStoredKey(keyStore)

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [orderStep],
        ADDRESS
      )

      expect(result.signed).toHaveLength(1)
      expect(signer.sign).toHaveBeenCalledOnce()
      expect(get.mock.calls).toEqual([
        ['/api/v1/apikeys', { account_index: 99 }],
      ])
    })

    it.each([
      {
        label: 'a transport failure',
        getImpl: async (): Promise<unknown> => {
          throw new Error('network unreachable')
        },
        logged: 'Error: network unreachable',
      },
      {
        label: 'a non-success body',
        getImpl: async (): Promise<unknown> => {
          throw new PerpsError(
            PerpsErrorCode.ThirdPartyError,
            'Lighter API error for /api/v1/apikeys: code 21100 — ' +
              '{"api_keys":[{"public_key":"0xrotated"}]}'
          )
        },
        logged: PerpsErrorCode.ThirdPartyError,
      },
    ])('signs anyway when the freshness read ends in $label', async ({
      getImpl,
      logged,
    }) => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const { deps, signer, keyStore } = makeDeps(
          undefined,
          undefined,
          getImpl
        )
        await setStoredKey(keyStore)

        const result = await lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [orderStep],
          ADDRESS
        )

        expect(result.signed).toHaveLength(1)
        expect(signer.sign).toHaveBeenCalledOnce()
        // The response body names the account's other key slots, so only the
        // failure category reaches the log.
        expect(warn).toHaveBeenCalledOnce()
        expect(warn).toHaveBeenCalledWith(
          expect.stringContaining('could not read the registered API key'),
          logged
        )
      } finally {
        warn.mockRestore()
      }
    })

    it('skips the check for a batch that registers a new key', async () => {
      const { deps, signer, keyStore, get } = makeDeps(
        undefined,
        undefined,
        async () => ROTATED_API_KEYS
      )
      await setStoredKey(keyStore)
      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xl1sig'),
      }

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [registerStep, orderStep],
        ADDRESS,
        { userWallet: walletStub as never }
      )

      expect(result.signed).toHaveLength(2)
      expect(get).not.toHaveBeenCalled()
      expect(signer.sign).toHaveBeenCalledOnce()
    })

    it('reads the slot once for a burst of batches inside the window', async () => {
      vi.useFakeTimers()
      try {
        const { deps, keyStore, get } = makeDeps()
        await setStoredKey(keyStore)

        for (let i = 0; i < 3; i++) {
          await lighterSignActions(
            deps,
            SigningMethod.WASM_BLOB,
            [orderStep],
            ADDRESS
          )
        }
        expect(get).toHaveBeenCalledOnce()

        // Past the 30s window the next batch re-reads the slot.
        vi.advanceTimersByTime(31_000)
        await lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [orderStep],
          ADDRESS
        )
        expect(get).toHaveBeenCalledTimes(2)
      } finally {
        vi.useRealTimers()
      }
    })

    it('rejects a slot the venue reports no entry for, before any signature', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const { deps, signer, keyStore } = makeDeps(
          undefined,
          undefined,
          async () => EMPTY_SLOT_API_KEYS
        )
        await setStoredKey(keyStore)

        await expect(
          lighterSignActions(
            deps,
            SigningMethod.WASM_BLOB,
            [orderStep],
            ADDRESS
          )
        ).rejects.toMatchObject({
          code: PerpsErrorCode.SDKError,
          message: expect.stringContaining('holds no key'),
        })
        expect(signer.sign).not.toHaveBeenCalled()
        expect(warn).not.toHaveBeenCalled()
      } finally {
        warn.mockRestore()
      }
    })

    it('reads the slot once for a batch of several steps', async () => {
      const { deps, signer, keyStore, get } = makeDeps()
      await setStoredKey(keyStore)

      const result = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [orderStep, orderStep, orderStep],
        ADDRESS
      )

      expect(result.signed).toHaveLength(3)
      expect(signer.sign).toHaveBeenCalledTimes(3)
      expect(get).toHaveBeenCalledOnce()
    })

    it('holds the window after a read the venue never answered', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      try {
        const { deps, keyStore, get } = makeDeps(undefined, undefined, () => {
          throw new Error('network unreachable')
        })
        await setStoredKey(keyStore)

        for (let i = 0; i < 2; i++) {
          await lighterSignActions(
            deps,
            SigningMethod.WASM_BLOB,
            [orderStep],
            ADDRESS
          )
        }

        expect(get).toHaveBeenCalledOnce()
      } finally {
        warn.mockRestore()
      }
    })

    it.each([
      ['a rotated slot', async (): Promise<unknown> => ROTATED_API_KEYS],
      ['an empty slot', async (): Promise<unknown> => EMPTY_SLOT_API_KEYS],
    ] as const)('re-reads %s on the next batch', async (_label, getImpl) => {
      const { deps, keyStore, get } = makeDeps(undefined, undefined, getImpl)
      await setStoredKey(keyStore)

      for (let i = 0; i < 2; i++) {
        await expect(
          lighterSignActions(
            deps,
            SigningMethod.WASM_BLOB,
            [orderStep],
            ADDRESS
          )
        ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
      }

      expect(get).toHaveBeenCalledTimes(2)
    })
  })

  describe('WASM_BLOB — foreign instance record in the legacy slot', () => {
    const LEGACY_STORAGE_KEY = `lifi-perps-lighter-key:${ADDRESS.toLowerCase()}`
    const placeOrder: WasmBlobActionStep = {
      action: ActionType.PLACE_ORDER,
      wasmSignParams: { market_index: 0, nonce: 1 },
    }
    const register: WasmBlobActionStep = {
      action: ActionType.REGISTER_API_KEY,
      wasmSignParams: { api_key_index: 42, nonce: 7 },
    }

    /** Robinhood key material a pre-namespace build wrote to the legacy slot. */
    const RH_RECORD = {
      providerKey: 'lighter-rh',
      accountIndex: 1234,
      apiKeyIndex: 42,
      apiKeyPrivateKey: '0xrh-priv',
      apiKeyPublicKey: '0xrh-pub',
    }

    it('never signs with a record another instance wrote', async () => {
      const storage = createMemoryStorage()
      await storage.set(LEGACY_STORAGE_KEY, JSON.stringify(RH_RECORD))
      const { deps, signer, get } = makeDeps()
      deps.keyStore = new LighterKeyStore(storage, 'lighter')

      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [placeOrder], ADDRESS)
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining('No Lighter API key registered'),
      })
      expect(signer.sign).not.toHaveBeenCalled()
      // The foreign accountIndex never reaches the venue.
      expect(get).not.toHaveBeenCalled()
    })

    it('lets REGISTER_API_KEY overwrite the slot with this instance record', async () => {
      const storage = createMemoryStorage()
      await storage.set(LEGACY_STORAGE_KEY, JSON.stringify(RH_RECORD))
      const { deps } = makeDeps()
      const keyStore = new LighterKeyStore(storage, 'lighter')
      deps.keyStore = keyStore
      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xl1sig'),
      }

      await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [register],
        ADDRESS,
        { userWallet: walletStub as never }
      )

      await expect(keyStore.get(ADDRESS)).resolves.toEqual({
        providerKey: 'lighter',
        accountIndex: 99,
        apiKeyIndex: 42,
        apiKeyPrivateKey: '0xpriv',
        apiKeyPublicKey: '0xpub',
      })
    })
  })

  describe('WASM_BLOB — REGISTER_API_KEY hybrid flow', () => {
    it('creates a fresh keypair, calls signChangePubKey, embeds the L1 signature, and persists the keypair', async () => {
      const { deps, signer, keyStore } = makeDeps()

      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xl1sig'),
      }
      const step: WasmBlobActionStep = {
        action: ActionType.REGISTER_API_KEY,
        wasmSignParams: { api_key_index: 7, nonce: 42 },
      }
      const result = (
        await lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [step],
          ADDRESS,
          { userWallet: walletStub as never }
        )
      ).signed as WasmBlobSignedActionStep[]

      expect(result).toHaveLength(1)
      expect(result[0].action).toBe(ActionType.REGISTER_API_KEY)
      expect(result[0].wasmSignParams).toMatchObject({
        api_key_index: 7,
        nonce: 42,
        new_public_key: '0xpub',
      })
      expect(JSON.parse(result[0].signedTx.txInfo)).toEqual({
        L1Sig: '0xl1sig',
      })
      expect(result[0].signedTx.txType).toBe(REGISTER_SIGNED.txType)
      expect(result[0].signedTx.txHash).toBe(REGISTER_SIGNED.txHash)

      expect(signer.createApiKey).toHaveBeenCalledWith(
        { accountIndex: 99, apiKeyIndex: 7 },
        42,
        false
      )
      expect(
        (signer.signChangePubKey as ReturnType<typeof vi.fn>).mock.calls[0]
      ).toEqual([
        { apiKeyPrivateKey: '0xpriv', apiKeyIndex: 7, accountIndex: 99 },
        42,
        false,
        '0xl1sig',
      ])
      expect(walletStub.signMessage).toHaveBeenCalledWith({
        account: walletStub.account,
        message: REGISTER_MESSAGE,
      })

      // The newly created keypair was persisted via the keystore.
      const stored = await keyStore.get(ADDRESS)
      expect(stored).toMatchObject({
        accountIndex: 99,
        apiKeyIndex: 7,
        apiKeyPrivateKey: '0xpriv',
        apiKeyPublicKey: '0xpub',
      })
    })

    it('retains a pending registration key and blocks token-auth writes until the venue registers it', async () => {
      let registered = false
      const { deps, keyStore, postForm } = makeDeps(
        {},
        undefined,
        async () => ({
          code: 200,
          api_keys: registered
            ? [{ api_key_index: 7, public_key: '0xpub' }]
            : [],
        })
      )
      const wallet = createWalletClient({
        account: privateKeyToAccount(`0x${'11'.repeat(32)}`),
        chain: arbitrum,
        transport: custom({
          request: async () => {
            throw new Error('Registration signing must not broadcast')
          },
        }),
      })
      const registration = await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [
          {
            action: ActionType.REGISTER_API_KEY,
            wasmSignParams: { api_key_index: 7, nonce: 42 },
          },
        ],
        ADDRESS,
        { userWallet: wallet }
      )
      expect(registration.executed).toEqual([])
      expect(registration.signed).toHaveLength(1)
      const pendingKey = await keyStore.get(ADDRESS)
      expect(pendingKey).toMatchObject({
        apiKeyIndex: 7,
        apiKeyPrivateKey: '0xpriv',
        apiKeyPublicKey: '0xpub',
      })
      const tierStep: WasmBlobActionStep = {
        action: ActionType.ACCOUNT_TYPE,
        wasmSignParams: {
          kind: 'changeAccountTier',
          account_index: 99,
          new_tier: 'premium',
        },
      }

      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [tierStep], ADDRESS)
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining('not registered'),
      })
      expect(postForm).not.toHaveBeenCalled()
      expect(await keyStore.get(ADDRESS)).toEqual(pendingKey)

      registered = true
      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [tierStep], ADDRESS)
      ).resolves.toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.ACCOUNT_TYPE,
            status: UserActionStatus.Accepted,
          },
        ],
      })
      expect(await keyStore.get(ADDRESS)).toEqual(pendingKey)
    })

    it('keeps the applied referral marker when it replaces the key', async () => {
      const { deps, keyStore } = makeDeps()
      await keyStore.set(ADDRESS, {
        accountIndex: 99,
        apiKeyIndex: 3,
        apiKeyPrivateKey: '0xold',
        apiKeyPublicKey: '0xoldpub',
        appliedReferralCode: 'LIFI',
      })
      const step: WasmBlobActionStep = {
        action: ActionType.REGISTER_API_KEY,
        wasmSignParams: { api_key_index: 7, nonce: 42 },
      }

      await lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS, {
        userWallet: {
          account: { address: ADDRESS },
          signMessage: vi.fn(async () => '0xl1sig'),
        } as never,
      })

      expect(await keyStore.get(ADDRESS)).toMatchObject({
        apiKeyIndex: 7,
        apiKeyPublicKey: '0xpub',
        appliedReferralCode: 'LIFI',
      })
    })

    it('throws a clear error when no end-user wallet is supplied', async () => {
      const { deps } = makeDeps()
      const step: WasmBlobActionStep = {
        action: ActionType.REGISTER_API_KEY,
        wasmSignParams: { api_key_index: 7, nonce: 42 },
      }
      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS)
      ).rejects.toThrow(/end-user wallet/i)
    })

    it('throws when wasmSignParams is missing `nonce`', async () => {
      const { deps } = makeDeps()
      const step: WasmBlobActionStep = {
        action: ActionType.REGISTER_API_KEY,
        wasmSignParams: { api_key_index: 7 },
      }
      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS, {
          userWallet: {
            account: { address: ADDRESS },
            signMessage: vi.fn(),
          } as never,
        })
      ).rejects.toThrow(/missing `nonce`/)
    })

    it('signs a later batch with the slot the registration payload named', async () => {
      // Venue state once the registration lands: the fresh key in slot 9.
      const { deps, signer, keyStore } = makeDeps(
        undefined,
        undefined,
        async () => ({
          code: 200,
          api_keys: [{ api_key_index: 9, public_key: '0xpub' }],
        })
      )
      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xl1sig'),
      }
      const registerStep: WasmBlobActionStep = {
        action: ActionType.REGISTER_API_KEY,
        wasmSignParams: { api_key_index: 9, nonce: 42 },
      }
      await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [registerStep],
        ADDRESS,
        { userWallet: walletStub as never }
      )

      expect(await keyStore.get(ADDRESS)).toMatchObject({ apiKeyIndex: 9 })

      const orderStep: WasmBlobActionStep = {
        action: ActionType.PLACE_ORDER,
        wasmSignParams: { market_index: 0, nonce: 1 },
      }
      await lighterSignActions(
        deps,
        SigningMethod.WASM_BLOB,
        [orderStep],
        ADDRESS
      )

      expect((signer.sign as Mock).mock.calls[0]).toEqual([
        ActionType.PLACE_ORDER,
        { market_index: 0, nonce: 1 },
        { apiKeyPrivateKey: '0xpriv', apiKeyIndex: 9, accountIndex: 99 },
      ])
    })

    it('throws when wasmSignParams names no `api_key_index`', async () => {
      const { deps } = makeDeps()
      const step: WasmBlobActionStep = {
        action: ActionType.REGISTER_API_KEY,
        wasmSignParams: { nonce: 42 },
      }
      await expect(
        lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS, {
          userWallet: {
            account: { address: ADDRESS },
            signMessage: vi.fn(),
          } as never,
        })
      ).rejects.toThrow(/missing `api_key_index`/)
    })
  })

  describe('WASM_BLOB — APPROVE_INTEGRATOR hybrid flow', () => {
    const approveStep: WasmBlobActionStep = {
      action: ActionType.APPROVE_INTEGRATOR,
      wasmSignParams: {
        integrator_account_index: 5,
        max_perps_taker_fee: 250,
        max_perps_maker_fee: 100,
        max_spot_taker_fee: 300,
        max_spot_maker_fee: 150,
        approval_expiry: 1_893_456_000,
        nonce: 3,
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

    it('wasm-signs with the stored key, collects the L1 signature, and embeds it as L1Sig', async () => {
      const { deps, signer, keyStore } = makeDeps()
      await setStoredKey(keyStore)

      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xapprovesig'),
      }
      const result = (
        await lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [approveStep],
          ADDRESS,
          { userWallet: walletStub as never }
        )
      ).signed as WasmBlobSignedActionStep[]

      expect(result).toHaveLength(1)
      expect(result[0].action).toBe(ActionType.APPROVE_INTEGRATOR)
      // The wallet's L1 signature is injected into the signed txInfo JSON.
      expect(JSON.parse(result[0].signedTx.txInfo)).toEqual({
        IntegratorAccountIndex: 5,
        L1Sig: '0xapprovesig',
      })
      expect(result[0].signedTx.txType).toBe(APPROVE_INTEGRATOR_SIGNED.txType)
      expect(result[0].signedTx.txHash).toBe(APPROVE_INTEGRATOR_SIGNED.txHash)

      // Wasm-signed with the stored API key context and the step's params.
      const context = {
        apiKeyPrivateKey: '0xabc',
        apiKeyIndex: 42,
        accountIndex: 99,
      }
      expect(signer.getL1Message).toHaveBeenCalledWith(
        ActionType.APPROVE_INTEGRATOR,
        approveStep.wasmSignParams,
        context
      )
      expect(signer.signL1Countersigned).toHaveBeenCalledWith(
        ActionType.APPROVE_INTEGRATOR,
        approveStep.wasmSignParams,
        context,
        '0xapprovesig'
      )
      // The wallet countersigns the wasm-provided L1 message body.
      expect(walletStub.signMessage).toHaveBeenCalledWith({
        account: walletStub.account,
        message: APPROVE_INTEGRATOR_MESSAGE,
      })
    })

    it('throws a clear error naming APPROVE_INTEGRATOR when no end-user wallet is supplied', async () => {
      const { deps, keyStore } = makeDeps()
      await setStoredKey(keyStore)

      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [approveStep],
          ADDRESS
        )
      ).rejects.toThrow(/APPROVE_INTEGRATOR requires the end-user wallet/)
    })

    it('propagates a wasm signing failure and never prompts the wallet', async () => {
      const { deps, keyStore } = makeDeps({
        getL1Message: vi.fn(async () => {
          throw new Error(
            'Lighter getApproveIntegratorTransaction failed: bad nonce'
          )
        }),
      } as unknown as Partial<LighterSigner>)
      await setStoredKey(keyStore)

      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xapprovesig'),
      }

      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [approveStep],
          ADDRESS,
          { userWallet: walletStub as never }
        )
      ).rejects.toThrow(
        'Lighter getApproveIntegratorTransaction failed: bad nonce'
      )
      expect(walletStub.signMessage).not.toHaveBeenCalled()
    })

    it('throws when no API key is registered for the address', async () => {
      const { deps } = makeDeps()
      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [approveStep],
          ADDRESS,
          {
            userWallet: {
              account: { address: ADDRESS },
              signMessage: vi.fn(),
            } as never,
          }
        )
      ).rejects.toThrow(/No Lighter API key registered/)
    })

    it('does not route standard wasm actions through the APPROVE_INTEGRATOR arm', async () => {
      const { deps, signer, keyStore } = makeDeps()
      await setStoredKey(keyStore)
      const step: WasmBlobActionStep = {
        action: ActionType.PLACE_ORDER,
        wasmSignParams: { market_index: 0, nonce: 1 },
      }

      await lighterSignActions(deps, SigningMethod.WASM_BLOB, [step], ADDRESS)

      expect(signer.signL1Countersigned).not.toHaveBeenCalled()
      expect(signer.sign).toHaveBeenCalledTimes(1)
    })

    it('signs REVOKE_INTEGRATOR on the L2 path with the step params as given, and never prompts the wallet', async () => {
      const { deps, signer, keyStore } = makeDeps()
      await setStoredKey(keyStore)
      const revokeStep: WasmBlobActionStep = {
        action: ActionType.REVOKE_INTEGRATOR,
        wasmSignParams: {
          ...approveStep.wasmSignParams,
          max_perps_taker_fee: 0,
          max_perps_maker_fee: 0,
          max_spot_taker_fee: 0,
          max_spot_maker_fee: 0,
          approval_expiry: 0,
        },
      }
      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xapprovesig'),
      }

      const result = (
        await lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [revokeStep],
          ADDRESS,
          { userWallet: walletStub as never }
        )
      ).signed as WasmBlobSignedActionStep[]

      expect(result.map((step) => step.action)).toEqual([
        ActionType.REVOKE_INTEGRATOR,
      ])
      expect(signer.sign).toHaveBeenCalledWith(
        ActionType.REVOKE_INTEGRATOR,
        revokeStep.wasmSignParams,
        { apiKeyPrivateKey: '0xabc', apiKeyIndex: 42, accountIndex: 99 }
      )
      expect(signer.getL1Message).not.toHaveBeenCalled()
      expect(signer.signL1Countersigned).not.toHaveBeenCalled()
      expect(walletStub.signMessage).not.toHaveBeenCalled()
    })
  })

  describe('WASM_BLOB — TRANSFER hybrid flow', () => {
    const transferStep: WasmBlobActionStep = {
      action: ActionType.TRANSFER,
      wasmSignParams: {
        to_account: 7,
        usdc_amount: 250_000,
        fee: 100,
        memo: `0x${'ab'.repeat(32)}`,
        nonce: 12,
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

    it('wasm-signs with the stored key, collects the L1 signature, and embeds it as L1Sig', async () => {
      const { deps, signer, keyStore } = makeDeps()
      await setStoredKey(keyStore)

      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xtransfersig'),
      }
      const result = (
        await lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [transferStep],
          ADDRESS,
          { userWallet: walletStub as never }
        )
      ).signed as WasmBlobSignedActionStep[]

      expect(result).toHaveLength(1)
      expect(result[0].action).toBe(ActionType.TRANSFER)
      // The wallet's L1 signature is injected into the signed txInfo JSON.
      expect(JSON.parse(result[0].signedTx.txInfo)).toEqual({
        ToAccountIndex: 7,
        L1Sig: '0xtransfersig',
      })
      expect(result[0].signedTx.txType).toBe(TRANSFER_SIGNED.txType)
      // txHash excludes L1Sig, so the injection must not change it.
      expect(result[0].signedTx.txHash).toBe(TRANSFER_SIGNED.txHash)

      // Wasm-signed with the stored API key context and the step's params.
      const context = {
        apiKeyPrivateKey: '0xabc',
        apiKeyIndex: 42,
        accountIndex: 99,
      }
      expect((signer.getL1Message as Mock).mock.calls[0]).toEqual([
        ActionType.TRANSFER,
        transferStep.wasmSignParams,
        context,
      ])
      expect((signer.signL1Countersigned as Mock).mock.calls[0]).toEqual([
        ActionType.TRANSFER,
        transferStep.wasmSignParams,
        context,
        '0xtransfersig',
      ])
      // The wallet countersigns exactly the wasm-provided L1 message body.
      expect(walletStub.signMessage).toHaveBeenCalledWith({
        account: walletStub.account,
        message: TRANSFER_MESSAGE,
      })
    })

    it('throws a clear error naming TRANSFER when no end-user wallet is supplied', async () => {
      const { deps, signer, keyStore } = makeDeps()
      await setStoredKey(keyStore)

      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [transferStep],
          ADDRESS
        )
      ).rejects.toThrow(/TRANSFER requires the end-user wallet/)
      expect(signer.getL1Message).not.toHaveBeenCalled()
      expect(signer.signL1Countersigned).not.toHaveBeenCalled()
    })

    it('propagates a wasm signing failure and never prompts the wallet', async () => {
      const { deps, keyStore } = makeDeps({
        getL1Message: vi.fn(async () => {
          throw new Error(
            'Lighter getTransferTransaction failed: insufficient balance'
          )
        }),
      } as unknown as Partial<LighterSigner>)
      await setStoredKey(keyStore)

      const walletStub = {
        account: { address: ADDRESS },
        signMessage: vi.fn(async () => '0xtransfersig'),
      }

      await expect(
        lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [transferStep],
          ADDRESS,
          { userWallet: walletStub as never }
        )
      ).rejects.toThrow(
        'Lighter getTransferTransaction failed: insufficient balance'
      )
      expect(walletStub.signMessage).not.toHaveBeenCalled()
    })

    it('signs SEND_ASSET through the bare signer with no wallet', async () => {
      const { deps, signer, keyStore } = makeDeps()
      await setStoredKey(keyStore)
      const sendAssetStep: WasmBlobActionStep = {
        action: ActionType.SEND_ASSET,
        wasmSignParams: {
          sourceDex: 'spot',
          destinationDex: 'perps',
          amount: 250_000,
          nonce: 20,
        },
      }

      ;(signer.sign as ReturnType<typeof vi.fn>).mockResolvedValueOnce(
        SEND_ASSET_SIGNED
      )

      const result = (
        await lighterSignActions(
          deps,
          SigningMethod.WASM_BLOB,
          [sendAssetStep],
          ADDRESS
        )
      ).signed as WasmBlobSignedActionStep[]

      expect(result[0].signedTx).toEqual(SEND_ASSET_SIGNED)
      expect(signer.getL1Message).not.toHaveBeenCalled()
      expect(signer.signL1Countersigned).not.toHaveBeenCalled()
    })
  })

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

  describe('EVM_TX — sequential broadcast with receipt confirmation', () => {
    const ACCOUNT = privateKeyToAccount(`0x${'11'.repeat(32)}`)

    /**
     * A wallet client backed by a `custom` transport that records the order of
     * `eth_sendRawTransaction` (broadcast) vs `eth_getTransactionReceipt`
     * (confirmation) calls, assigns each broadcast leg a distinct hash, and
     * returns the per-leg receipt status the test prescribes.
     */
    function makeRecordingWallet(
      legStatuses: ('0x1' | '0x0')[],
      chain: Chain = arbitrum
    ) {
      const order: string[] = []
      const broadcastHashes: string[] = []
      let broadcastIndex = 0

      async function request({ method }: { method: string }): Promise<unknown> {
        switch (method) {
          case 'eth_chainId':
            return `0x${chain.id.toString(16)}`
          case 'eth_getTransactionCount':
            return `0x${broadcastIndex.toString(16)}`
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
          case 'eth_sendRawTransaction': {
            const hash = `0x${(broadcastIndex + 1)
              .toString(16)
              .padStart(64, '0')}`
            order.push(`broadcast:${broadcastIndex}`)
            broadcastHashes.push(hash)
            broadcastIndex += 1
            return hash
          }
          case 'eth_getTransactionReceipt': {
            const leg = broadcastHashes.length - 1
            order.push(`receipt:${leg}`)
            return {
              transactionHash: broadcastHashes[leg],
              blockNumber: '0x10',
              blockHash: `0x${'bb'.repeat(32)}`,
              status: legStatuses[leg],
              from: ACCOUNT.address,
              to: `0x${'22'.repeat(20)}`,
              cumulativeGasUsed: '0x1',
              gasUsed: '0x1',
              effectiveGasPrice: '0x1',
              logs: [],
              logsBloom: `0x${'00'.repeat(256)}`,
              contractAddress: null,
              transactionIndex: '0x0',
              type: '0x2',
            }
          }
          default:
            return null
        }
      }

      const wallet = createWalletClient({
        account: ACCOUNT,
        chain,
        transport: custom({ request }),
      })
      return { wallet, order, broadcastHashes, request }
    }

    function makeStep(functionName: string): EvmTxActionStep {
      return {
        action: ActionType.DEPOSIT,
        txParams: {
          chainId: arbitrum.id,
          to: `0x${'22'.repeat(20)}`,
          functionName,
          args:
            functionName === 'deposit'
              ? [`0x${'33'.repeat(20)}`, 3, 0, 100n]
              : [`0x${'33'.repeat(20)}`, 100n],
          abi: [
            'function approve(address spender, uint256 amount) returns (bool)',
            'function deposit(address to, uint16 assetIndex, uint8 routeType, uint256 amount) payable',
          ],
        },
      }
    }

    it('awaits each leg receipt before broadcasting the next (strict order)', async () => {
      const { wallet, order, broadcastHashes } = makeRecordingWallet([
        '0x1',
        '0x1',
      ])
      const steps = [makeStep('approve'), makeStep('deposit')]

      const result = (
        await lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          steps,
          ADDRESS,
          { userWallet: wallet }
        )
      ).signed as EvmTxSignedActionStep[]

      expect(order).toEqual([
        'broadcast:0',
        'receipt:0',
        'broadcast:1',
        'receipt:1',
      ])
      expect(result).toHaveLength(2)
      expect(result.map((r) => r.txHash)).toEqual(broadcastHashes)
    })

    it('emits submitted then confirmed progress for each leg', async () => {
      const { wallet, broadcastHashes } = makeRecordingWallet(['0x1', '0x1'])
      const steps = [makeStep('approve'), makeStep('deposit')]
      const progress: SignActionProgress[] = []

      await lighterSignActions(deps_(), SigningMethod.EVM_TX, steps, ADDRESS, {
        userWallet: wallet,
        onProgress: (event) => progress.push(event),
      })

      expect(progress.map((p) => [p.index, p.functionName, p.status])).toEqual([
        [0, 'approve', 'submitted'],
        [0, 'approve', 'confirmed'],
        [1, 'deposit', 'submitted'],
        [1, 'deposit', 'confirmed'],
      ])
      expect(progress.every((p) => p.total === 2)).toBe(true)
      expect(progress[0]?.txHash).toBe(broadcastHashes[0])
      expect(progress[3]?.txHash).toBe(broadcastHashes[1])
    })

    it.each([
      { phase: 'submitted', status: UserActionStatus.Submitted, index: 0 },
      { phase: 'confirmed', status: UserActionStatus.Accepted, index: 0 },
      { phase: 'submitted', status: UserActionStatus.Submitted, index: 1 },
      { phase: 'confirmed', status: UserActionStatus.Accepted, index: 1 },
    ])('retains leg $index as $status when its $phase callback throws', async ({
      phase,
      status,
      index,
    }) => {
      const { wallet, order, broadcastHashes } = makeRecordingWallet([
        '0x1',
        '0x1',
        '0x1',
      ])
      const callbackError = new Error('progress callback failed')
      const error = await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        [makeStep('approve'), makeStep('deposit'), makeStep('deposit')],
        ADDRESS,
        {
          userWallet: wallet,
          onProgress: (event) => {
            if (event.index === index && event.status === phase) {
              throw callbackError
            }
          },
        }
      ).catch((cause: unknown) => cause)

      expect(error).toBeInstanceOf(PerpsExecutionError)
      if (!(error instanceof PerpsExecutionError)) {
        throw new Error('Expected the callback failure to retain execution')
      }
      expect(error.cause).toBe(callbackError)
      expect(error.response.results).toEqual([
        ...(index === 1
          ? [
              {
                action: ActionType.DEPOSIT,
                status: UserActionStatus.Accepted,
                txHash: broadcastHashes[0],
              },
            ]
          : []),
        {
          action: ActionType.DEPOSIT,
          status,
          txHash: broadcastHashes[index],
        },
      ])
      expect(broadcastHashes).toHaveLength(index + 1)
      expect(order).toEqual([
        ...(index === 1 ? ['broadcast:0', 'receipt:0'] : []),
        `broadcast:${index}`,
        ...(phase === 'confirmed' ? [`receipt:${index}`] : []),
      ])
    })

    it('does not emit a confirmed progress for a reverted leg', async () => {
      const { wallet } = makeRecordingWallet(['0x0', '0x1'])
      const steps = [makeStep('approve'), makeStep('deposit')]
      const progress: SignActionProgress[] = []

      await lighterSignActions(deps_(), SigningMethod.EVM_TX, steps, ADDRESS, {
        userWallet: wallet,
        onProgress: (event) => progress.push(event),
      })

      // Leg 0 broadcast, then reverted: submitted only, no confirmed, no leg 1.
      expect(progress.map((p) => [p.index, p.status])).toEqual([
        [0, 'submitted'],
      ])
    })

    it('aborts the sequence when leg 1 reverts and never broadcasts leg 2', async () => {
      const { wallet, order, broadcastHashes } = makeRecordingWallet([
        '0x0',
        '0x1',
      ])
      const steps = [makeStep('approve'), makeStep('deposit')]

      const result = await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        steps,
        ADDRESS,
        { userWallet: wallet }
      )

      expect(order).toEqual(['broadcast:0', 'receipt:0'])
      expect(result).toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.DEPOSIT,
            status: UserActionStatus.Failed,
            txHash: broadcastHashes[0],
            errorCode: PerpsErrorCode.SDKError,
            error: expect.stringMatching(/revert/i),
          },
        ],
      })
    })

    it('reports the confirmed legs and the reverted leg, and sends nothing to the backend', async () => {
      const { wallet, order, broadcastHashes } = makeRecordingWallet([
        '0x1',
        '0x0',
        '0x1',
      ])
      const steps = [
        makeStep('approve'),
        makeStep('deposit'),
        makeStep('deposit'),
      ]

      const result = await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        steps,
        ADDRESS,
        { userWallet: wallet }
      )

      expect(order).toEqual([
        'broadcast:0',
        'receipt:0',
        'broadcast:1',
        'receipt:1',
      ])
      expect(result.signed).toEqual([])
      expect(result.executed).toEqual([
        {
          action: ActionType.DEPOSIT,
          status: UserActionStatus.Accepted,
          txHash: broadcastHashes[0],
        },
        expect.objectContaining({
          status: UserActionStatus.Failed,
          txHash: broadcastHashes[1],
          errorCode: PerpsErrorCode.SDKError,
        }),
      ])
    })

    it('reports an Indeterminate leg when every receipt read fails until the timeout', async () => {
      const { request, broadcastHashes } = makeRecordingWallet(['0x1'])
      const failingWallet = createWalletClient({
        account: ACCOUNT,
        chain: arbitrum,
        transport: custom({
          async request(args) {
            if (args.method === 'eth_getTransactionReceipt') {
              throw new Error('receipt node unreachable')
            }
            return request(args)
          },
        }),
      })

      vi.useFakeTimers()
      let result: Awaited<ReturnType<typeof lighterSignActions>>
      try {
        const pending = lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStep('approve')],
          ADDRESS,
          { userWallet: failingWallet }
        )
        await vi.advanceTimersByTimeAsync(200_000)
        result = await pending
      } finally {
        vi.useRealTimers()
      }

      expect(result).toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.DEPOSIT,
            status: UserActionStatus.Indeterminate,
            txHash: broadcastHashes[0],
            errorCode: PerpsErrorCode.TimeoutError,
            error: expect.stringContaining('could not confirm it was accepted'),
          },
        ],
      })
    })

    it('reports an Indeterminate leg with TimeoutError when the receipt never arrives', async () => {
      vi.useFakeTimers()
      try {
        const { request, broadcastHashes } = makeRecordingWallet(['0x1'])
        const pendingWallet = createWalletClient({
          account: ACCOUNT,
          chain: arbitrum,
          transport: custom({
            async request(args) {
              if (args.method === 'eth_getTransactionReceipt') {
                return null
              }
              if (args.method === 'eth_blockNumber') {
                return '0x10'
              }
              return request(args)
            },
          }),
        })

        const pending = lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStep('approve')],
          ADDRESS,
          { userWallet: pendingWallet }
        )
        await vi.advanceTimersByTimeAsync(181_000)
        const result = await pending

        expect(result.signed).toEqual([])
        expect(result.executed).toEqual([
          expect.objectContaining({
            status: UserActionStatus.Indeterminate,
            txHash: broadcastHashes[0],
            errorCode: PerpsErrorCode.TimeoutError,
          }),
        ])
      } finally {
        vi.useRealTimers()
      }
    })

    it('throws PerpsExecutionError with the confirmed legs when a later leg fails before broadcast', async () => {
      const { wallet, broadcastHashes } = makeRecordingWallet(['0x1'])
      const steps = [
        makeStepOn(arbitrum.id, 'approve'),
        makeStepOn(base.id, 'deposit'),
      ]

      const error = await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        steps,
        ADDRESS,
        { userWallet: wallet }
      ).catch((e: unknown) => e)

      expect(error).toBeInstanceOf(PerpsExecutionError)
      const executionError = error as PerpsExecutionError
      expect(executionError.response.results).toEqual([
        {
          action: ActionType.DEPOSIT,
          status: UserActionStatus.Accepted,
          txHash: broadcastHashes[0],
        },
      ])
      expect(executionError.cause).toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringMatching(/chain/i),
      })
    })

    it('throws a clear error when no end-user wallet is supplied', async () => {
      await expect(
        lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStep('approve')],
          ADDRESS
        )
      ).rejects.toThrow(/end-user wallet/i)
    })

    it('refuses to broadcast when the wallet chain differs from txParams.chainId', async () => {
      // Wallet on mainnet; the step targets arbitrum. Broadcasting here would
      // sign on the wrong chain (the reported bug), so it must throw first.
      const { wallet, order } = makeRecordingWallet(['0x1'], mainnet)

      await expect(
        lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStep('approve')],
          ADDRESS,
          {
            userWallet: wallet,
          }
        )
      ).rejects.toThrow(/chain/i)

      expect(order).toEqual([])
    })

    function makeStepOn(
      chainId: number,
      functionName: string
    ): EvmTxActionStep {
      const step = makeStep(functionName)
      return { ...step, txParams: { ...step.txParams, chainId } }
    }

    const chainById: Record<number, Chain> = {
      [arbitrum.id]: arbitrum,
      [base.id]: base,
    }

    it('switches to each leg target chain, once per leg, when legs target different chains', async () => {
      const switched: number[] = []
      const switchToChain = vi.fn(async (chainId: number) => {
        switched.push(chainId)
        return makeRecordingWallet(['0x1'], chainById[chainId]).wallet
      })
      // Wallet starts on mainnet; both legs target other chains.
      const { wallet } = makeRecordingWallet([], mainnet)
      const steps = [
        makeStepOn(arbitrum.id, 'approve'),
        makeStepOn(base.id, 'deposit'),
      ]

      const result = (
        await lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          steps,
          ADDRESS,
          { userWallet: wallet, switchToChain }
        )
      ).signed as EvmTxSignedActionStep[]

      expect(switchToChain).toHaveBeenCalledTimes(2)
      expect(switched).toEqual([arbitrum.id, base.id])
      expect(result).toHaveLength(2)
    })

    it('does not call the switcher for a leg already on the wallet chain', async () => {
      const switchToChain = vi.fn(
        async (chainId: number) =>
          makeRecordingWallet(['0x1'], chainById[chainId]).wallet
      )
      const { wallet } = makeRecordingWallet(['0x1'], arbitrum)

      await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        [makeStepOn(arbitrum.id, 'approve')],
        ADDRESS,
        { userWallet: wallet, switchToChain }
      )

      expect(switchToChain).not.toHaveBeenCalled()
    })

    it('throws on a wrong-chain leg when no switch capability is supplied (local signer)', async () => {
      const { wallet, order } = makeRecordingWallet([], mainnet)

      await expect(
        lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStepOn(arbitrum.id, 'approve')],
          ADDRESS,
          { userWallet: wallet }
        )
      ).rejects.toThrow(/chain/i)

      expect(order).toEqual([])
    })

    it('throws SDKError when the switcher returns a client still on the wrong chain', async () => {
      const switchToChain = vi.fn(
        async () => makeRecordingWallet([], mainnet).wallet
      )
      const { wallet, order } = makeRecordingWallet([], mainnet)

      await expect(
        lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStepOn(arbitrum.id, 'approve')],
          ADDRESS,
          { userWallet: wallet, switchToChain }
        )
      ).rejects.toThrow(/chain/i)

      expect(switchToChain).toHaveBeenCalledTimes(1)
      expect(order).toEqual([])
    })

    it('does not mutate ctx.userWallet across the switch (transient injection)', async () => {
      const { wallet } = makeRecordingWallet([], mainnet)
      const ctx = {
        userWallet: wallet,
        switchToChain: vi.fn(
          async (chainId: number) =>
            makeRecordingWallet(['0x1'], chainById[chainId]).wallet
        ),
      }

      await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        [makeStepOn(arbitrum.id, 'approve')],
        ADDRESS,
        ctx
      )

      expect(ctx.userWallet).toBe(wallet)
    })
  })

  describe('method routing', () => {
    it('refuses EIP712 — Lighter declares no EIP712 actions', async () => {
      const { deps } = makeDeps()
      await expect(
        lighterSignActions(deps, SigningMethod.EIP712, [], ADDRESS)
      ).rejects.toThrow(/no EIP712 actions/)
    })
  })
})

function deps_(): LighterSignActionsDeps {
  return makeDeps().deps
}
