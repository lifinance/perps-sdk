import { createMemoryStorage, PerpsError } from '@lifi/perps-sdk'
import {
  ActionType,
  PerpsErrorCode,
  SigningMethod,
  type WasmBlobActionStep,
  type WasmBlobSignedActionStep,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  ADDRESS,
  makeDeps,
  STD_SIGNED,
} from '../../test/signActionsFixtures.js'
import { LighterKeyStore } from './LighterKeyStore.js'
import { lighterSignActions } from './signActions.js'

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

  describe('method routing', () => {
    it('refuses EIP712 — Lighter declares no EIP712 actions', async () => {
      const { deps } = makeDeps()
      await expect(
        lighterSignActions(deps, SigningMethod.EIP712, [], ADDRESS)
      ).rejects.toThrow(/no EIP712 actions/)
    })
  })
})
