import { createMemoryStorage } from '@lifi/perps-sdk'
import { ActionType } from '@lifi/perps-types'
import type { Address } from 'viem'
import { type Mock, vi } from 'vitest'
import { LighterKeyStore } from '../src/signers/LighterKeyStore.js'
import type { LighterSigner } from '../src/signers/LighterSigner.js'
import {
  createLighterApiKeyFreshness,
  type LighterSignActionsDeps,
} from '../src/signers/signActions.js'
import type { ApiParams, LighterApiClient } from '../src/utils/apiClient.js'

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

export {
  ADDRESS,
  APPROVE_INTEGRATOR_MESSAGE,
  APPROVE_INTEGRATOR_SIGNED,
  makeDeps,
  REGISTER_MESSAGE,
  REGISTER_SIGNED,
  REGISTERED_API_KEYS,
  STD_SIGNED,
  TRANSFER_MESSAGE,
  TRANSFER_SIGNED,
}
