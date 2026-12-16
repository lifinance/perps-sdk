import {
  type ActionResult,
  type ActionStep,
  ActionType,
  acceptTermsTypeFields,
  type CreateActionRequest,
  type CreateActionResponse,
  createReferralCodeTypeFields,
  type Eip712ActionStep,
  type Eip712SignedActionStep,
  type ExecuteActionRequest,
  type ExecuteActionResponse,
  META_PROVIDER,
  type MetaActionType,
  onboardTypeFields,
  PerpsErrorCode,
  UserActionStatus,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import {
  createWalletClient,
  custom,
  type EIP1193RequestFn,
  type Hex,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { describe, expect, it, vi } from 'vitest'
import { createTestAgentProvider } from '../../test/agentProvider.js'
import { server } from '../../test/handlers.js'
import { PerpsError } from '../errors/PerpsError.js'
import type { ExecuteMetaActionParams } from '../types/api.js'
import { PerpsClient } from './PerpsClient.js'

describe('PerpsClient', () => {
  describe('meta actions — provider-independent onboarding and referral codes', () => {
    const BASE_URL = 'https://meta-actions.invalid'
    const account = privateKeyToAccount(`0x${'44'.repeat(32)}` as Hex)
    const otherAddress = '0x1111111111111111111111111111111111111111'
    const ARBITRUM = 42161

    function newClient() {
      return new PerpsClient({
        apiUrl: BASE_URL,
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [createTestAgentProvider({ type: 'hyperliquid' })],
      })
    }

    function walletClient() {
      return walletOnChain(1)
    }

    // /createAction returns `actions` verbatim; /executeAction echoes success.
    // Both request bodies are captured so a test can assert the wire contract.
    function stageMetaAction(actions: ActionStep[]) {
      const createCalls: CreateActionRequest[] = []
      const executeCalls: ExecuteActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          createCalls.push((await request.json()) as CreateActionRequest)
          return HttpResponse.json({ actions } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          executeCalls.push(body)
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )
      return { createCalls, executeCalls }
    }

    function onboardStep(
      termsVersion: string,
      referralCode: string
    ): Eip712ActionStep {
      return {
        action: ActionType.META_ONBOARD,
        typedData: {
          domain: { name: 'LIFI Perps', version: '1', chainId: 1 },
          types: { Onboard: [...onboardTypeFields] },
          primaryType: 'Onboard',
          message: {
            action: 'Accept LI.FI Perps Terms of Service v3',
            account: account.address,
            termsVersion,
            referralCode,
            nonce: '1',
            deadline: 1_800_000_000_000,
          },
        },
      }
    }

    function createCodeStep(code: string): Eip712ActionStep {
      return {
        action: ActionType.META_CREATE_REFERRAL_CODE,
        typedData: {
          domain: { name: 'LIFI Perps', version: '1', chainId: 1 },
          types: { CreateReferralCode: [...createReferralCodeTypeFields] },
          primaryType: 'CreateReferralCode',
          message: {
            action: `Create LI.FI Perps referral code ${code}`,
            account: account.address,
            code,
            nonce: '1',
            deadline: 1_800_000_000_000,
          },
        },
      }
    }

    function acceptTermsStep(): Eip712ActionStep {
      return {
        action: ActionType.META_ACCEPT_TERMS,
        typedData: {
          domain: { name: 'LIFI Perps', version: '1', chainId: 1 },
          types: { AcceptTerms: [...acceptTermsTypeFields] },
          primaryType: 'AcceptTerms',
          message: {
            action: 'Accept LI.FI Perps Terms of Service v3',
            acceptor: account.address,
            termsVersion: 'v3',
            nonce: '4',
            deadline: 1_735_689_600_000,
          },
        },
      }
    }

    it('submits a Terms-only onboarding step', async () => {
      const { createCalls, executeCalls } = stageMetaAction([
        onboardStep('v3', ''),
      ])
      const client = newClient()
      client.setUserWallet(walletClient())

      const response = await client.submitOnboarding({
        address: account.address,
        termsVersion: 'v3',
      })

      expect(createCalls[0].provider).toBe(META_PROVIDER)
      expect(createCalls[0].action).toBe(ActionType.META_ONBOARD)
      expect(createCalls[0].params).toEqual({ termsVersion: 'v3' })
      expect(executeCalls).toHaveLength(1)
      expect(executeCalls[0].actions).toHaveLength(1)
      const signed = executeCalls[0].actions[0] as Eip712SignedActionStep
      expect(signed.typedData.message).toMatchObject({
        termsVersion: 'v3',
        referralCode: '',
      })
      expect(signed.signature).toMatch(/^0x[0-9a-f]{130}$/)
      expect(response.results).toEqual([
        { action: ActionType.META_ONBOARD, status: UserActionStatus.Submitted },
      ])
    })

    it('submits a referral-only onboarding step for an address that already accepted', async () => {
      const { createCalls, executeCalls } = stageMetaAction([
        onboardStep('', 'ABC123'),
      ])
      const client = newClient()
      client.setUserWallet(walletClient())

      await client.submitOnboarding({
        address: account.address,
        referralCode: 'abc123',
      })

      expect(createCalls[0].params).toEqual({ referralCode: 'abc123' })
      const signed = executeCalls[0].actions[0] as Eip712SignedActionStep
      expect(signed.typedData.message).toMatchObject({
        termsVersion: '',
        referralCode: 'ABC123',
      })
    })

    it('submits one combined onboarding step carrying terms and a code', async () => {
      const { createCalls, executeCalls } = stageMetaAction([
        onboardStep('v3', 'ABC123'),
      ])
      const client = newClient()
      client.setUserWallet(walletClient())

      await client.submitOnboarding({
        address: account.address,
        termsVersion: 'v3',
        referralCode: 'ABC123',
      })

      expect(createCalls[0].params).toEqual({
        termsVersion: 'v3',
        referralCode: 'ABC123',
      })
      expect(executeCalls).toHaveLength(1)
      const signed = executeCalls[0].actions[0] as Eip712SignedActionStep
      expect(signed.typedData.primaryType).toBe('Onboard')
      expect(signed.typedData.message).toMatchObject({
        termsVersion: 'v3',
        referralCode: 'ABC123',
      })
    })

    it('submits no step and resolves empty when the backend requires no consent', async () => {
      const { executeCalls } = stageMetaAction([])
      const client = newClient()
      client.setUserWallet(walletClient())

      const response = await client.submitOnboarding({
        address: account.address,
        termsVersion: 'v3',
      })

      expect(response).toEqual({ results: [] })
      expect(executeCalls).toEqual([])
    })

    it('needs no wallet when the backend returns no step', async () => {
      stageMetaAction([])
      const client = newClient()

      await expect(
        client.submitOnboarding({
          address: account.address,
          termsVersion: 'v3',
        })
      ).resolves.toEqual({ results: [] })
    })

    it('submits a referral-code creation step separately from onboarding', async () => {
      const { createCalls, executeCalls } = stageMetaAction([
        createCodeStep('ABC123'),
      ])
      const client = newClient()
      client.setUserWallet(walletClient())

      const response = await client.createReferralCode({
        address: account.address,
        code: 'abc123',
      })

      expect(createCalls[0].provider).toBe(META_PROVIDER)
      expect(createCalls[0].action).toBe(ActionType.META_CREATE_REFERRAL_CODE)
      expect(createCalls[0].params).toEqual({ code: 'abc123' })
      const signed = executeCalls[0].actions[0] as Eip712SignedActionStep
      expect(signed.typedData.primaryType).toBe('CreateReferralCode')
      expect(signed.typedData.message).toMatchObject({ code: 'ABC123' })
      expect(response.results).toEqual([
        {
          action: ActionType.META_CREATE_REFERRAL_CODE,
          status: UserActionStatus.Submitted,
        },
      ])
    })

    it('propagates a typed PerpsError when the backend rejects an invalid code', async () => {
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json(
            {
              code: PerpsErrorCode.ValidationError,
              message: 'referral code is not valid',
              tool: 'lifi',
            },
            { status: 400 }
          )
        )
      )
      const client = newClient()
      client.setUserWallet(walletClient())

      const error = await client
        .submitOnboarding({
          address: account.address,
          termsVersion: 'v3',
          referralCode: 'nope!',
        })
        .catch((e) => e)

      expect(error).toBeInstanceOf(PerpsError)
      expect(error.code).toBe(PerpsErrorCode.ValidationError)
      expect(error.message).toBe('referral code is not valid')
    })

    it('propagates a typed PerpsError raised by /executeAction', async () => {
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [onboardStep('v3', '')],
          } satisfies CreateActionResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, () =>
          HttpResponse.json(
            {
              code: PerpsErrorCode.NonceAlreadyUsed,
              message: 'nonce already used',
              tool: 'lifi',
            },
            { status: 400 }
          )
        )
      )
      const client = newClient()
      client.setUserWallet(walletClient())

      const error = await client
        .submitOnboarding({ address: account.address, termsVersion: 'v3' })
        .catch((e) => e)

      expect(error).toBeInstanceOf(PerpsError)
      expect(error.code).toBe(PerpsErrorCode.NonceAlreadyUsed)
    })

    it('resolves a refused onboarding step as a Failed result', async () => {
      const refused: ActionResult = {
        action: ActionType.META_ONBOARD,
        status: UserActionStatus.Failed,
        error: 'nonce already used',
        errorCode: PerpsErrorCode.NonceAlreadyUsed,
      }
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [onboardStep('v3', '')],
          } satisfies CreateActionResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, () =>
          HttpResponse.json({
            results: [refused],
          } satisfies ExecuteActionResponse)
        )
      )
      const client = newClient()
      client.setUserWallet(walletClient())

      await expect(
        client.submitOnboarding({
          address: account.address,
          termsVersion: 'v3',
        })
      ).resolves.toEqual({ results: [refused] })
    })

    it('resolves an Indeterminate onboarding step with no ExchangeRejected fallback', async () => {
      const uncertain: ActionResult = {
        action: ActionType.META_ONBOARD,
        status: UserActionStatus.Indeterminate,
        error: 'venue gave no answer',
      }
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [onboardStep('v3', '')],
          } satisfies CreateActionResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, () =>
          HttpResponse.json({
            results: [uncertain],
          } satisfies ExecuteActionResponse)
        )
      )
      const client = newClient()
      client.setUserWallet(walletClient())

      await expect(
        client.submitOnboarding({
          address: account.address,
          termsVersion: 'v3',
        })
      ).resolves.toEqual({ results: [uncertain] })
    })

    it('submits executeAction exactly once on a 503 — outcome-unknown writes must not retry', async () => {
      let executeCallCount = 0
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [onboardStep('v3', '')],
          } satisfies CreateActionResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCallCount++
          return HttpResponse.json(
            { code: PerpsErrorCode.ServerError, message: 'upstream 503' },
            { status: 503 }
          )
        })
      )
      const client = newClient()
      client.setUserWallet(walletClient())

      await expect(
        client.submitOnboarding({
          address: account.address,
          termsVersion: 'v3',
        })
      ).rejects.toBeInstanceOf(PerpsError)

      expect(executeCallCount).toBe(1)
    })

    it('submits executeAction exactly once on a dropped connection (no retry-network)', async () => {
      let executeCallCount = 0
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [onboardStep('v3', '')],
          } satisfies CreateActionResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCallCount++
          return HttpResponse.error()
        })
      )
      const client = newClient()
      client.setUserWallet(walletClient())

      await expect(
        client.submitOnboarding({
          address: account.address,
          termsVersion: 'v3',
        })
      ).rejects.toBeInstanceOf(PerpsError)

      expect(executeCallCount).toBe(1)
    })

    it('throws an SDKError when a step must be signed and no wallet is configured', async () => {
      stageMetaAction([onboardStep('v3', '')])
      const client = newClient()

      const error = await client
        .submitOnboarding({ address: account.address, termsVersion: 'v3' })
        .catch((e) => e)

      expect(error).toBeInstanceOf(PerpsError)
      expect(error.code).toBe(PerpsErrorCode.SDKError)
      expect(error.message).toMatch(/No user wallet configured/)
    })

    it('throws an SDKError when the backend returns more than one step', async () => {
      stageMetaAction([onboardStep('v3', ''), onboardStep('v3', 'ABC123')])
      const client = newClient()
      client.setUserWallet(walletClient())

      const error = await client
        .submitOnboarding({ address: account.address, termsVersion: 'v3' })
        .catch((e) => e)

      expect(error).toBeInstanceOf(PerpsError)
      expect(error.code).toBe(PerpsErrorCode.SDKError)
      expect(error.message).toMatch(/returned 2 steps/)
    })

    it('throws an SDKError when the step is not EIP-712 typed data', async () => {
      stageMetaAction([
        {
          action: ActionType.META_ONBOARD,
          wasmSignParams: {},
        },
      ])
      const client = newClient()
      client.setUserWallet(walletClient())

      const error = await client
        .submitOnboarding({ address: account.address, termsVersion: 'v3' })
        .catch((e) => e)

      expect(error).toBeInstanceOf(PerpsError)
      expect(error.code).toBe(PerpsErrorCode.SDKError)
      expect(error.message).toMatch(/without typedData/)
    })

    // Wallet whose only answered RPC is eth_chainId, so viem's real
    // `getChainId` runs against the mock inside `switchSigningChain`.
    function walletOnChain(chainId: number, walletAccount = account) {
      const request = (async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') {
          return `0x${chainId.toString(16)}`
        }
        throw new Error(`unexpected RPC: ${method}`)
      }) as EIP1193RequestFn
      return createWalletClient({
        account: walletAccount,
        transport: custom({ request }),
      })
    }

    const { typedData: onboardTypedData } = onboardStep('v3', '')
    const { typedData: termsTypedData } = acceptTermsStep()
    const { typedData: codeTypedData } = createCodeStep('ABC123')

    function withOnboardTypedData(
      patch: Partial<Eip712ActionStep['typedData']>
    ): Eip712ActionStep {
      return {
        action: ActionType.META_ONBOARD,
        typedData: { ...onboardTypedData, ...patch },
      }
    }

    const onboardRequest = {
      action: ActionType.META_ONBOARD,
      params: { termsVersion: 'v3' },
    } as const
    const { domain, message, types } = onboardTypedData

    const refusedResponses: [
      string,
      Eip712ActionStep,
      Omit<ExecuteMetaActionParams<MetaActionType>, 'address'>?,
    ][] = [
      ['different action', acceptTermsStep()],
      [
        'different primary type',
        withOnboardTypedData({ primaryType: 'Fixture' }),
      ],
      [
        'different domain name',
        withOnboardTypedData({ domain: { ...domain, name: 'Fixture' } }),
      ],
      [
        'different domain version',
        withOnboardTypedData({ domain: { ...domain, version: '2' } }),
      ],
      [
        'different domain chain',
        withOnboardTypedData({ domain: { ...domain, chainId: 31337 } }),
      ],
      [
        'extended domain',
        withOnboardTypedData({
          domain: { ...domain, verifyingContract: otherAddress },
        }),
      ],
      [
        'extra type',
        withOnboardTypedData({ types: { ...types, Fixture: [] } }),
      ],
      ['missing primary schema', withOnboardTypedData({ types: {} })],
      [
        'reordered fields',
        withOnboardTypedData({
          types: { Onboard: [...onboardTypeFields].reverse() },
        }),
      ],
      [
        'different field type',
        withOnboardTypedData({
          types: {
            Onboard: onboardTypeFields.map((field) =>
              field.name === 'action' ? { ...field, type: 'bytes' } : field
            ),
          },
        }),
      ],
      [
        'extra message field',
        withOnboardTypedData({ message: { ...message, fixture: 'dummy' } }),
      ],
      [
        'wrong field value type',
        withOnboardTypedData({ message: { ...message, termsVersion: 3 } }),
      ],
      [
        'invalid nonce',
        withOnboardTypedData({ message: { ...message, nonce: 'dummy' } }),
      ],
      [
        'invalid deadline',
        withOnboardTypedData({ message: { ...message, deadline: -1 } }),
      ],
      [
        'invalid onboarding account',
        withOnboardTypedData({ message: { ...message, account: 'fixture' } }),
      ],
      [
        'different onboarding account',
        withOnboardTypedData({
          message: { ...message, account: otherAddress },
        }),
      ],
      [
        'different terms acceptor',
        {
          action: ActionType.META_ACCEPT_TERMS,
          typedData: {
            ...termsTypedData,
            message: { ...termsTypedData.message, acceptor: otherAddress },
          },
        },
        {
          action: ActionType.META_ACCEPT_TERMS,
          params: { termsVersion: 'v3' },
        },
      ],
      [
        'different referral-code account',
        {
          action: ActionType.META_CREATE_REFERRAL_CODE,
          typedData: {
            ...codeTypedData,
            message: { ...codeTypedData.message, account: otherAddress },
          },
        },
        {
          action: ActionType.META_CREATE_REFERRAL_CODE,
          params: { code: 'ABC123' },
        },
      ],
    ]

    it.each(
      refusedResponses
    )('refuses a response with %s before switching, signing, or submitting', async (_case, step, request = onboardRequest) => {
      const { executeCalls } = stageMetaAction([step])
      const wallet = walletOnChain(ARBITRUM)
      const sign = vi.spyOn(wallet, 'signTypedData').mockResolvedValue('0x01')
      const hook = vi.fn(async () => wallet)
      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)

      await expect(
        client.executeMetaAction({ ...request, address: account.address })
      ).rejects.toMatchObject({ code: PerpsErrorCode.PayloadMismatch })

      expect(hook).not.toHaveBeenCalled()
      expect(sign).not.toHaveBeenCalled()
      expect(executeCalls).toEqual([])
    })

    it.each([
      'configured',
      'switched',
    ])('does not sign or submit with a different %s wallet account', async (walletSource) => {
      const { executeCalls } = stageMetaAction([onboardStep('v3', '')])
      const otherAccount = privateKeyToAccount(`0x${'55'.repeat(32)}`)
      const wallet = walletOnChain(
        ARBITRUM,
        walletSource === 'configured' ? otherAccount : account
      )
      const switched = walletOnChain(1, otherAccount)
      const sign = vi.spyOn(wallet, 'signTypedData').mockResolvedValue('0x01')
      const switchedSign = vi
        .spyOn(switched, 'signTypedData')
        .mockResolvedValue('0x01')
      const hook = vi.fn(async () => switched)
      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)

      await expect(
        client.submitOnboarding({
          address: account.address,
          termsVersion: 'v3',
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.PayloadMismatch })

      expect(hook).toHaveBeenCalledTimes(walletSource === 'switched' ? 1 : 0)
      expect(sign).not.toHaveBeenCalled()
      expect(switchedSign).not.toHaveBeenCalled()
      expect(executeCalls).toEqual([])
    })

    it('switches the wallet to the meta action chain before signing', async () => {
      const { executeCalls } = stageMetaAction([onboardStep('v3', '')])
      const switched = walletOnChain(1)
      const sign = vi.spyOn(switched, 'signTypedData').mockResolvedValue('0x01')
      const hook = vi.fn(async () => switched)
      const client = newClient()
      client.setUserWallet(walletOnChain(ARBITRUM))
      client.setSwitchChain(hook)

      await client.submitOnboarding({
        address: account.address,
        termsVersion: 'v3',
      })

      expect(hook).toHaveBeenCalledWith(1)
      expect(hook).toHaveBeenCalledBefore(sign)
      expect(executeCalls[0].actions[0]).toMatchObject({ signature: '0x01' })
    })

    it('still signs and submits a META_ACCEPT_TERMS action through the meta pipeline', async () => {
      const { createCalls, executeCalls } = stageMetaAction([acceptTermsStep()])
      const client = newClient()
      client.setUserWallet(walletClient())

      const response = await client.executeMetaAction({
        address: `0x${account.address.slice(2).toLowerCase()}`,
        action: ActionType.META_ACCEPT_TERMS,
        params: { termsVersion: 'v2' },
      })

      expect(createCalls[0].provider).toBe(META_PROVIDER)
      expect(createCalls[0].action).toBe(ActionType.META_ACCEPT_TERMS)
      const signed = executeCalls[0].actions[0] as Eip712SignedActionStep
      expect(signed.typedData.primaryType).toBe('AcceptTerms')
      expect(signed.typedData.types.AcceptTerms).toEqual(acceptTermsTypeFields)
      expect(signed.typedData.message).toMatchObject({
        action: 'Accept LI.FI Perps Terms of Service v3',
        acceptor: account.address,
        termsVersion: 'v3',
        nonce: '4',
        deadline: 1_735_689_600_000,
      })
      expect(response.results).toEqual([
        {
          action: ActionType.META_ACCEPT_TERMS,
          status: UserActionStatus.Submitted,
        },
      ])
    })
  })
})
