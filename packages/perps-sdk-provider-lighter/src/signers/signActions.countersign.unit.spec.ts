import {
  ActionType,
  PerpsErrorCode,
  SigningMethod,
  UserActionStatus,
  type WasmBlobActionStep,
  type WasmBlobSignedActionStep,
} from '@lifi/perps-types'
import { createWalletClient, custom } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arbitrum } from 'viem/chains'
import { describe, expect, it, type Mock, vi } from 'vitest'
import {
  ADDRESS,
  APPROVE_INTEGRATOR_MESSAGE,
  APPROVE_INTEGRATOR_SIGNED,
  makeDeps,
  REGISTER_MESSAGE,
  REGISTER_SIGNED,
  TRANSFER_MESSAGE,
  TRANSFER_SIGNED,
} from '../../test/signActionsFixtures.js'
import type { LighterKeyStore } from './LighterKeyStore.js'
import type { LighterSigner } from './LighterSigner.js'
import { lighterSignActions } from './signActions.js'

const SEND_ASSET_SIGNED = {
  txType: 12,
  txInfo: '{"send":"asset"}',
  txHash: 'send-asset-hash',
}

describe('lighterSignActions', () => {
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
})
