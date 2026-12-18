import {
  ActionRelay,
  type ActionResult,
  type ActionStep,
  ActionType,
  type CreateActionRequest,
  type CreateActionResponse,
  type Eip712ActionStep,
  type Eip712SignedActionStep,
  type ExecuteActionRequest,
  type ExecuteActionResponse,
  type HmacSignedActionStep,
  OrderSide,
  OrderType,
  PerpsErrorCode,
  PerpsSigner,
  type SignedActionStep,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import {
  type Address,
  createWalletClient,
  type Hex,
  recoverTypedDataAddress,
  http as viemHttp,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet } from 'viem/chains'
import { describe, expect, it, vi } from 'vitest'
import { createTestAgentProvider } from '../../test/agentProvider.js'
import {
  mockCreateOrderResponse,
  mockProviders,
  server,
} from '../../test/handlers.js'
import {
  agentProvider,
  client,
  MARKET,
  provider,
  userAddress,
} from '../../test/PerpsClientFixtures.js'
import { PerpsError } from '../errors/PerpsError.js'
import type {
  PerpsProviderPlugin,
  SignActionsResult,
} from '../types/provider.js'
import { DEFAULT_API_URL } from './createPerpsClient.js'
import { PerpsClient } from './PerpsClient.js'

describe('PerpsClient', () => {
  describe('agent-signed actions require a provisioned provider session', () => {
    it('throws when no agent session has been created on the provider', async () => {
      // PLACE_ORDER is AGENT-signed; with no agent provisioned, the plugin's
      // resolveActionRequest must throw when core asks for the signer.
      await expect(
        client.placeOrder({
          address: userAddress,
          provider,
          market: MARKET,
          side: 'BUY' as any,
          type: 'MARKET' as any,
          size: '0.1',
          price: '95000.00',
        })
      ).rejects.toThrow()
    })

    it('throws when the resolved provider cannot sign the action', async () => {
      // A plugin with neither resolveActionRequest nor signActions: core
      // contributes no signerAddress and then fails to delegate signing.
      const noSignClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
          } as unknown as PerpsProviderPlugin,
        ],
      })
      await expect(
        noSignClient.placeOrder({
          address: userAddress,
          provider,
          market: MARKET,
          side: 'BUY' as any,
          type: 'MARKET' as any,
          size: '0.1',
          price: '95000.00',
        })
      ).rejects.toThrow(/does not implement signActions/)
    })
  })

  describe('client property', () => {
    it('should expose underlying SDK client', () => {
      expect(client.client).toBeDefined()
      expect(client.client.config.integrator).toBe('test-app')
    })
  })

  describe('placeOrder', () => {
    it('should place order in USER_AGENT mode', async () => {
      await agentProvider.createAgent(userAddress)

      const result = await client.placeOrder({
        address: userAddress,
        provider,
        market: MARKET,
        side: 'BUY' as any,
        type: 'MARKET' as any,
        size: '0.1',
        price: '95000.00',
      })

      const [first] = result.results
      expect(result.results).toHaveLength(1)
      expect(first.status).toBe(UserActionStatus.Submitted)
      expect(first.orderId).toBe('neworder123')
    })
  })

  describe('mixed-descriptor createAction batch', () => {
    const BASE_URL = DEFAULT_API_URL
    const userAccount = privateKeyToAccount(`0x${'44'.repeat(32)}` as Hex)
    const orderParams = {
      market: MARKET,
      side: OrderSide.BUY,
      type: OrderType.MARKET,
      size: '0.1',
      price: '95000.00',
    } as const

    // A Hyperliquid `placeOrder` batch can arrive with a USER-signed
    // APPROVE_BUILDER_FEE step prepended to the SDK-signed PLACE_ORDER step.
    const builderFeeStep: Eip712ActionStep = {
      action: ActionType.APPROVE_BUILDER_FEE,
      typedData: {
        domain: {
          name: 'HyperliquidSignTransaction',
          version: '1',
          chainId: 42161,
          verifyingContract: '0x0000000000000000000000000000000000000000',
        },
        types: {
          'HyperliquidTransaction:ApproveBuilderFee': [
            { name: 'hyperliquidChain', type: 'string' },
            { name: 'maxFeeRate', type: 'string' },
            { name: 'builder', type: 'address' },
            { name: 'nonce', type: 'uint64' },
          ],
        },
        primaryType: 'HyperliquidTransaction:ApproveBuilderFee',
        message: {
          hyperliquidChain: 'Mainnet',
          maxFeeRate: '0.1%',
          builder: '0x1234567890123456789012345678901234567890',
          nonce: 1700000000000,
        },
      },
    }
    const placeOrderStep = mockCreateOrderResponse
      .actions[0] as Eip712ActionStep

    function stageBatch(actions: ActionStep[]) {
      const executeCalls: ExecuteActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({ actions } satisfies CreateActionResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          executeCalls.push(body)
          return HttpResponse.json({
            results: body.actions.map((step) => ({
              action: step.action,
              status: UserActionStatus.Submitted,
            })),
          } satisfies ExecuteActionResponse)
        })
      )
      return executeCalls
    }

    // `bindProvider` spreads the plugin into the runtime provider, so the spy
    // has to be installed before the client is constructed.
    async function mixedClient(
      validateActionSteps?: PerpsProviderPlugin['validateActionSteps']
    ) {
      const plugin = createTestAgentProvider({
        type: provider,
        ...(validateActionSteps === undefined ? {} : { validateActionSteps }),
      })
      const signActions = vi.spyOn(plugin, 'signActions')
      const perps = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [plugin],
      })
      const agentAddress = await plugin.createAgent(userAccount.address)
      perps.setUserWallet(
        createWalletClient({
          account: userAccount,
          chain: mainnet,
          transport: viemHttp(),
        })
      )
      return { agentAddress, perps, signActions }
    }
    it('does not switch chains, sign, or submit when validation rejects the batch', async () => {
      const batch = [builderFeeStep, placeOrderStep]
      const refusal = new PerpsError(
        PerpsErrorCode.ValidationError,
        'The provider rejected the staged batch.'
      )
      const validateActionSteps = vi.fn(async () => {
        throw refusal
      })
      const { perps, signActions } = await mixedClient(validateActionSteps)
      const executeCalls = stageBatch(batch)
      const switchChain = vi.fn()
      perps.setSwitchChain(switchChain)

      await expect(
        perps.placeOrder({
          address: userAccount.address,
          provider,
          ...orderParams,
        })
      ).rejects.toBe(refusal)

      expect(validateActionSteps).toHaveBeenCalledExactlyOnceWith(
        batch,
        userAccount.address,
        {
          action: ActionType.PLACE_ORDER,
          params: {
            provider,
            address: userAccount.address,
            ...orderParams,
          },
          signingMethod: SigningMethod.EIP712,
        }
      )
      expect(switchChain).not.toHaveBeenCalled()
      expect(signActions).not.toHaveBeenCalled()
      expect(executeCalls).toEqual([])
    })

    const recoverSigner = (
      step: Eip712ActionStep,
      signed: SignedActionStep
    ): Promise<Address> =>
      recoverTypedDataAddress({
        domain: step.typedData.domain,
        types: step.typedData.types,
        primaryType: step.typedData.primaryType,
        message: step.typedData.message,
        signature: (signed as Eip712SignedActionStep).signature,
      })

    it('signs each step with its own descriptor signer and keeps the order', async () => {
      const { agentAddress, perps } = await mixedClient()
      const executeCalls = stageBatch([builderFeeStep, placeOrderStep])

      await perps.placeOrder({
        address: userAccount.address,
        provider,
        ...orderParams,
      })

      const [submitted] = executeCalls
      expect(submitted.actions.map((step) => step.action)).toEqual([
        ActionType.APPROVE_BUILDER_FEE,
        ActionType.PLACE_ORDER,
      ])
      expect(await recoverSigner(builderFeeStep, submitted.actions[0])).toBe(
        userAccount.address
      )
      expect(await recoverSigner(placeOrderStep, submitted.actions[1])).toBe(
        agentAddress
      )
    })

    it.each([
      { status: UserActionStatus.Indeterminate },
      { status: UserActionStatus.Failed },
    ] as const)('does not sign a later descriptor after $status', async (outcome) => {
      const { perps, signActions } = await mixedClient()
      const result: ActionResult = {
        action: ActionType.APPROVE_BUILDER_FEE,
        ...outcome,
        error: 'first step not acknowledged',
      }
      signActions.mockResolvedValueOnce({ signed: [], executed: [result] })
      const executeCalls = stageBatch([builderFeeStep, placeOrderStep])

      const response = await perps.placeOrder({
        address: userAccount.address,
        provider,
        ...orderParams,
      })

      expect(response).toEqual({ results: [result] })
      expect(signActions).toHaveBeenCalledTimes(1)
      expect(executeCalls).toEqual([])
    })

    it('calls signActions once per descriptor group with that group signers', async () => {
      const { perps, signActions } = await mixedClient()
      stageBatch([builderFeeStep, placeOrderStep])

      await perps.placeOrder({
        address: userAccount.address,
        provider,
        ...orderParams,
      })

      expect(signActions).toHaveBeenCalledTimes(2)
      const [firstCall, secondCall] = signActions.mock.calls
      expect(firstCall[0]).toBe(SigningMethod.EIP712)
      expect(firstCall[1]).toEqual([builderFeeStep])
      expect(firstCall[3]?.signer).toBe(PerpsSigner.USER)
      expect(secondCall[0]).toBe(SigningMethod.EIP712)
      expect(secondCall[1]).toEqual([placeOrderStep])
      expect(secondCall[3]?.signer).toBe(PerpsSigner.SDK)
    })

    it('keeps non-adjacent runs of one descriptor as separate groups in order', async () => {
      const { perps, signActions } = await mixedClient()
      const executeCalls = stageBatch([
        builderFeeStep,
        placeOrderStep,
        builderFeeStep,
      ])

      await perps.placeOrder({
        address: userAccount.address,
        provider,
        ...orderParams,
      })

      expect(signActions).toHaveBeenCalledTimes(3)
      expect(signActions.mock.calls.map((call) => call[1])).toEqual([
        [builderFeeStep],
        [placeOrderStep],
        [builderFeeStep],
      ])
      expect(signActions.mock.calls.map((call) => call[3]?.signer)).toEqual([
        PerpsSigner.USER,
        PerpsSigner.SDK,
        PerpsSigner.USER,
      ])
      expect(executeCalls[0].actions.map((step) => step.action)).toEqual([
        ActionType.APPROVE_BUILDER_FEE,
        ActionType.PLACE_ORDER,
        ActionType.APPROVE_BUILDER_FEE,
      ])
    })

    it('calls signActions once for a single-descriptor batch', async () => {
      const { perps, signActions } = await mixedClient()
      stageBatch([placeOrderStep, placeOrderStep])

      await perps.placeOrder({
        address: userAccount.address,
        provider,
        ...orderParams,
      })

      expect(signActions).toHaveBeenCalledTimes(1)
      expect(signActions.mock.calls[0][1]).toHaveLength(2)
    })

    it('throws SDKError naming a step action the provider does not declare', async () => {
      const { perps, signActions } = await mixedClient()
      stageBatch([
        placeOrderStep,
        { ...placeOrderStep, action: ActionType.REGISTER_API_KEY },
      ])

      await expect(
        perps.placeOrder({
          address: userAccount.address,
          provider,
          ...orderParams,
        })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining(ActionType.REGISTER_API_KEY),
      })
      expect(signActions).not.toHaveBeenCalled()
    })
  })

  describe('cancelOrders', () => {
    it('submits the cancellation with the agent signer', async () => {
      const agentAddress = await agentProvider.createAgent(userAddress)
      let submission: unknown
      server.use(
        http.post(`${DEFAULT_API_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [
              {
                ...mockCreateOrderResponse.actions[0],
                action: ActionType.CANCEL_ORDER,
              },
            ],
          })
        ),
        http.post(`${DEFAULT_API_URL}/executeAction`, async ({ request }) => {
          submission = await request.json()
          return HttpResponse.json({
            results: [
              {
                action: ActionType.CANCEL_ORDER,
                status: UserActionStatus.Submitted,
                orderId: 'order1',
              },
            ],
          })
        })
      )
      const result = await client.cancelOrders({
        address: userAddress,
        provider,
        ids: ['order1'],
      })
      expect(submission).toMatchObject({
        action: ActionType.CANCEL_ORDER,
        signerAddress: agentAddress,
        actions: [
          {
            action: ActionType.CANCEL_ORDER,
            signature: expect.stringMatching(/^0x[0-9a-f]+$/i),
          },
        ],
      })
      expect(result.results).toEqual([
        {
          action: ActionType.CANCEL_ORDER,
          status: UserActionStatus.Submitted,
          orderId: 'order1',
        },
      ])
    })
  })

  describe('execute InvalidNonce handling', () => {
    const BASE_URL = DEFAULT_API_URL

    it('propagates InvalidNonce to the caller and submits exactly once', async () => {
      await agentProvider.createAgent(userAddress)

      let createCallCount = 0
      let executeCallCount = 0
      server.use(
        http.post(`${BASE_URL}/createAction`, () => {
          createCallCount++
          return HttpResponse.json(mockCreateOrderResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCallCount++
          return HttpResponse.json(
            { code: PerpsErrorCode.InvalidNonce, message: 'stale nonce' },
            { status: 400 }
          )
        })
      )

      await expect(
        client.execute({
          provider,
          address: userAddress,
          action: ActionType.PLACE_ORDER,
          params: {
            market: MARKET,
            side: 'BUY' as any,
            type: 'MARKET' as any,
            size: '0.1',
            price: '95000.00',
          },
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.InvalidNonce })

      expect(createCallCount).toBe(1)
      expect(executeCallCount).toBe(1)
    })

    it('propagates non-InvalidNonce errors and submits exactly once', async () => {
      await agentProvider.createAgent(userAddress)

      let executeCallCount = 0
      server.use(
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCallCount++
          return HttpResponse.json(
            { code: PerpsErrorCode.ValidationError, message: 'bad params' },
            { status: 400 }
          )
        })
      )

      await expect(
        client.execute({
          provider,
          address: userAddress,
          action: ActionType.PLACE_ORDER,
          params: {
            market: MARKET,
            side: 'BUY' as any,
            type: 'MARKET' as any,
            size: '0.1',
            price: '95000.00',
          },
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })

      expect(executeCallCount).toBe(1)
    })
  })

  describe('execute does not retry money-moving writes', () => {
    const BASE_URL = DEFAULT_API_URL
    const orderParams = {
      market: MARKET,
      side: 'BUY' as any,
      type: 'MARKET' as any,
      size: '0.1',
      price: '95000.00',
    }

    it('submits executeAction exactly once on a 503 — outcome-unknown writes must not retry', async () => {
      await agentProvider.createAgent(userAddress)

      let executeCallCount = 0
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json(mockCreateOrderResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCallCount++
          return HttpResponse.json(
            { code: PerpsErrorCode.ServerError, message: 'upstream 503' },
            { status: 503 }
          )
        })
      )

      await expect(
        client.execute({
          provider,
          address: userAddress,
          action: ActionType.PLACE_ORDER,
          params: orderParams,
        })
      ).rejects.toBeInstanceOf(PerpsError)

      // Without `retry: false` the 5xx would retry up to LIFI_RETRY_DEFAULTS.maxAttempts.
      expect(executeCallCount).toBe(1)
    })

    it('submits executeAction exactly once on a dropped connection (no retry-network)', async () => {
      await agentProvider.createAgent(userAddress)

      let executeCallCount = 0
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json(mockCreateOrderResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCallCount++
          return HttpResponse.error()
        })
      )

      await expect(
        client.execute({
          provider,
          address: userAddress,
          action: ActionType.PLACE_ORDER,
          params: orderParams,
        })
      ).rejects.toBeInstanceOf(PerpsError)

      expect(executeCallCount).toBe(1)
    })
  })

  describe('venue txHash → explorer link on execute results', () => {
    const BASE_URL = DEFAULT_API_URL
    // A Lighter WASM-signed action: the signer computes the L2 hash before the
    // network call, so the backend echoes it on the per-step result.
    const TX_HASH = `0x${'8f2b1c4d'.repeat(8)}`
    const EXPLORER_BASE = 'https://app.lighter.xyz/explorer/logs/'
    const TYPED_DATA = {
      domain: { name: 'venue', chainId: 1 },
      types: { Setup: [{ name: 'x', type: 'uint256' }] },
      primaryType: 'Setup' as const,
      message: { x: 0 },
    }
    const ORDER = {
      market: { marketId: 'BTC', categoryId: 'lighter' },
      side: OrderSide.BUY,
      type: OrderType.MARKET,
      size: '0.1',
      price: '95000.00',
    } as const

    function respondExecute(result: Record<string, unknown>) {
      server.use(
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json({
            results: [
              {
                action: body.action,
                status: UserActionStatus.Submitted,
                orderId: '9',
                ...result,
              },
            ],
          } as ExecuteActionResponse)
        })
      )
    }

    async function placeLighterOrder(
      plugin: Partial<PerpsProviderPlugin>
    ): Promise<ExecuteActionResponse> {
      const lighter = createTestAgentProvider({ type: 'lighter', ...plugin })
      const lighterClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighter],
      })
      await lighter.createAgent(userAddress)
      return lighterClient.placeOrder({
        address: userAddress,
        provider: 'lighter',
        ...ORDER,
      })
    }

    it('carries the backend hash and the provider-built explorer URL', async () => {
      respondExecute({ txHash: TX_HASH })

      const { results } = await placeLighterOrder({
        resolveExplorerLink: (txHash) => `${EXPLORER_BASE}${txHash}`,
      })

      expect(results).toEqual([
        {
          action: ActionType.PLACE_ORDER,
          status: UserActionStatus.Submitted,
          orderId: '9',
          txHash: TX_HASH,
          explorerLink: `${EXPLORER_BASE}${TX_HASH}`,
        },
      ])
    })

    it('omits both fields when the backend response carries no hash', async () => {
      respondExecute({})
      const resolveExplorerLink = vi.fn(() => `${EXPLORER_BASE}${TX_HASH}`)

      const { results } = await placeLighterOrder({ resolveExplorerLink })

      expect(results[0]).not.toHaveProperty('txHash')
      expect(results[0]).not.toHaveProperty('explorerLink')
      expect(resolveExplorerLink).not.toHaveBeenCalled()
    })

    it('keeps the hash but omits the link for an instance with no explorer', async () => {
      respondExecute({ txHash: TX_HASH })

      const { results } = await placeLighterOrder({
        resolveExplorerLink: () => undefined,
      })

      expect(results[0]).toMatchObject({ txHash: TX_HASH })
      expect(results[0]).not.toHaveProperty('explorerLink')
    })

    it('leaves a provider with no explorer concept unlinked (Hyperliquid, Ondo)', async () => {
      await agentProvider.createAgent(userAddress)
      expect(agentProvider.resolveExplorerLink).toBeUndefined()
      respondExecute({ txHash: TX_HASH })

      const { results } = await client.placeOrder({
        address: userAddress,
        provider,
        ...ORDER,
      })

      expect(results[0]).toMatchObject({ txHash: TX_HASH })
      expect(results[0]).not.toHaveProperty('explorerLink')
    })

    it('yields neither field on the default hashless Hyperliquid response', async () => {
      await agentProvider.createAgent(userAddress)

      const { results } = await client.placeOrder({
        address: userAddress,
        provider,
        ...ORDER,
      })

      expect(results[0]).not.toHaveProperty('txHash')
      expect(results[0]).not.toHaveProperty('explorerLink')
    })

    it('links setup-path results and hands the linked results to onExecuteResults', async () => {
      const onExecuteResults = vi.fn<
        (address: Address, results: ActionResult[]) => Promise<void>
      >(async () => {})
      const lighter = createTestAgentProvider({
        type: 'lighter',
        resolveExplorerLink: (txHash) => `${EXPLORER_BASE}${txHash}`,
        onExecuteResults,
      })
      const lighterClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighter],
      })
      lighterClient.setUserWallet(
        createWalletClient({
          account: privateKeyToAccount(`0x${'55'.repeat(32)}` as Hex),
          chain: mainnet,
          transport: viemHttp(),
        })
      )
      await lighter.createAgent(userAddress)
      respondExecute({ txHash: TX_HASH })

      await lighterClient.executeProviderSetupAction({
        provider: 'lighter',
        address: userAddress,
        step: { action: ActionType.REGISTER_API_KEY, typedData: TYPED_DATA },
        checklist: [],
      })

      expect(onExecuteResults.mock.calls[0][1]).toEqual([
        {
          action: ActionType.REGISTER_API_KEY,
          status: UserActionStatus.Submitted,
          orderId: '9',
          txHash: TX_HASH,
          explorerLink: `${EXPLORER_BASE}${TX_HASH}`,
        },
      ])
    })
  })

  // ---------------------------------------------------------------------------
  // Signer-agnostic core: Lighter (no agent) end-to-end + both-plugin
  // orchestration. A Lighter plugin with no agent machinery drives a full
  // setup + execute flow without core ever resolving an agent signer.
  // ---------------------------------------------------------------------------

  describe('signer-agnostic orchestration', () => {
    const BASE_URL = DEFAULT_API_URL
    const lighterAddress = '0x2222222222222222222222222222222222222222'

    // A Lighter-shaped plugin with NO agent machinery: it implements WASM
    // signing but neither resolveActionRequest nor any agent session. If core
    // tried to resolve an agent signer, construction of the request would have
    // to call a method this plugin does not provide.
    function createWasmOnlyProvider(): PerpsProviderPlugin & {
      signActions: ReturnType<typeof vi.fn>
    } {
      const signActions = vi.fn(
        async (
          _method,
          steps: { action: ActionType }[]
        ): Promise<SignActionsResult> => ({
          signed: steps.map((s) => ({
            action: s.action,
            wasmSignParams: {},
            signedTx: { txType: 0, txInfo: 'blob', txHash: '0xhash' },
          })),
          executed: [],
        })
      )
      return {
        type: 'lighter',
        bind: vi.fn(),
        accountExists: vi.fn(async () => true),
        projectConfig: vi.fn(() => []),
        signActions,
      } as unknown as PerpsProviderPlugin & {
        signActions: ReturnType<typeof vi.fn>
      }
    }

    it('runs a Lighter checkSetup → executeProviderSetupAction flow with no agent path', async () => {
      const lighter = createWasmOnlyProvider()
      const lighterClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighter],
      })

      const createCalls: CreateActionRequest[] = []
      const executeCalls: ExecuteActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body)
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: { nonce: 1 } }],
          } satisfies CreateActionResponse)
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

      const { setup, isReady } = await lighterClient.checkSetup({
        provider: 'lighter',
        address: lighterAddress,
      })
      expect(isReady).toBe(false)
      expect(setup.map(({ action }) => action)).toEqual([
        ActionType.REGISTER_API_KEY,
        ActionType.APPROVE_INTEGRATOR,
      ])

      // No signerAddress is constructed by core for an API_KEY signer.
      expect(createCalls[0].signerAddress).toBeUndefined()

      const result = await lighterClient.executeProviderSetupAction({
        provider: 'lighter',
        address: lighterAddress,
        step: setup[0],
        checklist: [],
      })

      expect(result.results).toEqual([
        {
          action: ActionType.REGISTER_API_KEY,
          status: UserActionStatus.Submitted,
        },
      ])
      // Execute submits under the user's own address — no agent address.
      expect(executeCalls[0].signerAddress).toBe(lighterAddress)
      // The plugin's WASM signer was driven (WASM_BLOB scheme), not an agent.
      expect(lighter.signActions).toHaveBeenCalledOnce()
      expect(lighter.signActions.mock.calls[0][0]).toBe(SigningMethod.WASM_BLOB)
    })

    it('skips the /executeAction hop for a client-executed venue mutation (no token reaches LI.FI)', async () => {
      const lighter = createWasmOnlyProvider()
      // Token-authenticated venue mutations (ACCOUNT_TYPE / SET_REFERRAL) run
      // entirely during signing and yield no backend-bound step.
      lighter.signActions.mockResolvedValue({
        signed: [],
        executed: [
          {
            action: ActionType.ACCOUNT_TYPE,
            status: UserActionStatus.Accepted,
          },
        ],
      })
      const lighterClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighter],
      })

      const executeBodies: ExecuteActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [
              {
                action: body.action,
                wasmSignParams: { kind: 'changeAccountTier' },
              },
            ],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          executeBodies.push((await request.json()) as ExecuteActionRequest)
          return HttpResponse.json({
            results: [],
          } satisfies ExecuteActionResponse)
        })
      )

      await expect(
        lighterClient.executeProviderOption({
          provider: 'lighter',
          address: lighterAddress,
          option: {
            title: 'Premium',
            type: ActionType.ACCOUNT_TYPE,
            params: { tier: 'premium' },
          },
        })
      ).resolves.toEqual({
        results: [
          {
            action: ActionType.ACCOUNT_TYPE,
            status: UserActionStatus.Accepted,
          },
        ],
      })

      // Nothing was forwarded to the backend, so no Lighter auth token could
      // transit LI.FI for this flow.
      expect(executeBodies).toEqual([])
    })

    it('orchestrates both plugins: Hyperliquid agent-signs while Lighter WASM-signs', async () => {
      const hl = createTestAgentProvider({ type: 'hyperliquid' })
      const lighter = createWasmOnlyProvider()
      const bothClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [hl, lighter],
      })
      await hl.createAgent(userAddress)
      const hlAgent = await hl.resolveActionRequest!(
        ActionType.PLACE_ORDER,
        userAddress,
        PerpsSigner.SDK
      )

      const executeCalls: ExecuteActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json(
            body.provider === 'hyperliquid'
              ? {
                  actions: [
                    {
                      action: body.action,
                      typedData: {
                        domain: { name: 'HL', chainId: 1 },
                        types: { Order: [{ name: 'x', type: 'uint256' }] },
                        primaryType: 'Order',
                        message: { x: 0 },
                      },
                    },
                  ],
                }
              : {
                  actions: [{ action: body.action, wasmSignParams: {} }],
                }
          )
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

      const hlResult = await bothClient.placeOrder({
        address: userAddress,
        provider: 'hyperliquid',
        market: MARKET,
        side: 'BUY' as any,
        type: 'MARKET' as any,
        size: '0.1',
        price: '95000.00',
      })
      const lighterResult = await bothClient.placeOrder({
        address: lighterAddress,
        provider: 'lighter',
        market: MARKET,
        side: 'BUY' as any,
        type: 'MARKET' as any,
        size: '0.1',
        price: '95000.00',
      })

      expect(hlResult.results[0].status).toBe(UserActionStatus.Submitted)
      expect(lighterResult.results[0].status).toBe(UserActionStatus.Submitted)

      const hlExec = executeCalls.find((c) => c.provider === 'hyperliquid')!
      const lighterExec = executeCalls.find((c) => c.provider === 'lighter')!
      // Hyperliquid submits under its agent; Lighter under the user address.
      expect(hlExec.signerAddress).toBe(hlAgent.signerAddress)
      expect(lighterExec.signerAddress).toBe(lighterAddress)
      expect(lighter.signActions.mock.calls[0][0]).toBe(SigningMethod.WASM_BLOB)
    })
  })

  describe('execute — hmac actions ride executeAction', () => {
    const BASE_URL = DEFAULT_API_URL
    const ondoAddress = '0x9999999999999999999999999999999999999999' as Address

    const ondoProviderMetadata = {
      key: 'ondo',
      name: 'Ondo',
      logoURI: 'https://example.com/ondo.png',
      signingMethod: SigningMethod.HMAC,
      active: true,
      setup: [],
      actions: [
        {
          type: ActionType.PLACE_ORDER,
          signer: PerpsSigner.SDK,
          relay: ActionRelay.API,
          signingMethod: SigningMethod.HMAC,
        },
      ],
      categories: [],
    }

    const hmacStep = {
      action: ActionType.PLACE_ORDER,
      request: {
        method: 'POST' as const,
        path: '/v1/perps/orders',
        body: '{"market_id":1,"side":"BUY"}',
      },
    }

    const HMAC_MATERIAL = {
      keyId: 'key-1',
      timestampMs: 1700000000000,
      signature: 'abc123def456',
    }

    const orderParams = {
      market: MARKET,
      side: 'BUY' as any,
      type: 'MARKET' as any,
      size: '0.1',
      price: '95000.00',
    }

    // Minimal hmac plugin: `signActions` attaches the per-request HMAC
    // material; the signed step then rides the normal executeAction path like
    // any other signing method.
    function createHmacProvider() {
      const signActions = vi.fn(
        async (
          _method,
          steps: (typeof hmacStep)[]
        ): Promise<SignActionsResult> => ({
          signed: steps.map((s) => ({
            action: s.action,
            request: s.request,
            hmac: { ...HMAC_MATERIAL },
          })),
          executed: [],
        })
      )
      return {
        type: 'ondo',
        bind: vi.fn(),
        projectConfig: vi.fn(() => []),
        signActions,
      } as unknown as PerpsProviderPlugin & {
        signActions: ReturnType<typeof vi.fn>
      }
    }

    function useOndoHandlers() {
      const backendBodies: string[] = []
      const executeRequests: ExecuteActionRequest[] = []
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [...mockProviders.providers, ondoProviderMetadata],
          })
        ),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          backendBodies.push(await request.text())
          return HttpResponse.json({
            actions: [hmacStep],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const raw = await request.text()
          backendBodies.push(raw)
          executeRequests.push(JSON.parse(raw) as ExecuteActionRequest)
          return HttpResponse.json({
            results: [
              {
                action: ActionType.PLACE_ORDER,
                status: UserActionStatus.Submitted,
                orderId: 'backend-echo',
              },
            ],
          } satisfies ExecuteActionResponse)
        })
      )
      return { backendBodies, executeRequests }
    }

    function createOndoClient(plugin: PerpsProviderPlugin) {
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [plugin],
      })
    }

    it('submits the signed steps to executeAction and returns the backend results', async () => {
      const ondo = createHmacProvider()
      const { executeRequests } = useOndoHandlers()

      const result = await createOndoClient(ondo).execute({
        provider: 'ondo',
        address: ondoAddress,
        action: ActionType.PLACE_ORDER,
        params: orderParams,
      })

      expect(ondo.signActions.mock.calls[0][0]).toBe(SigningMethod.HMAC)
      expect(executeRequests).toHaveLength(1)
      const [step] = executeRequests[0].actions as HmacSignedActionStep[]
      expect(step.request).toEqual(hmacStep.request)
      expect(step.hmac).toEqual(HMAC_MATERIAL)
      expect(result.results).toEqual([
        {
          action: ActionType.PLACE_ORDER,
          status: UserActionStatus.Submitted,
          orderId: 'backend-echo',
        },
      ])
    })

    it('carries the HMAC material to the backend for relay', async () => {
      const ondo = createHmacProvider()
      const { executeRequests } = useOndoHandlers()

      await createOndoClient(ondo).execute({
        provider: 'ondo',
        address: ondoAddress,
        action: ActionType.PLACE_ORDER,
        params: orderParams,
      })

      const [step] = executeRequests[0].actions as HmacSignedActionStep[]
      expect(step.hmac.signature).toBe('abc123def456')
      expect(step.hmac.keyId).toBe('key-1')
    })

    it('invokes the plugin onExecuteResults hook with the backend results', async () => {
      const ondo = createHmacProvider()
      const onExecuteResults = vi.fn<
        (address: Address, results: ActionResult[]) => Promise<void>
      >(async () => {})
      ;(ondo as any).onExecuteResults = onExecuteResults
      useOndoHandlers()

      await createOndoClient(ondo).execute({
        provider: 'ondo',
        address: ondoAddress,
        action: ActionType.PLACE_ORDER,
        params: orderParams,
      })

      expect(onExecuteResults).toHaveBeenCalledTimes(1)
      expect(onExecuteResults.mock.calls[0][0]).toBe(ondoAddress)
      expect(onExecuteResults.mock.calls[0][1]).toEqual([
        {
          action: ActionType.PLACE_ORDER,
          status: UserActionStatus.Submitted,
          orderId: 'backend-echo',
        },
      ])
    })

    const TIMESTAMP_REFUSED: ActionResult = {
      action: ActionType.PLACE_ORDER,
      status: UserActionStatus.Failed,
      error: 'Ondo rejected the request',
      errorCode: PerpsErrorCode.NonceExpired,
    }
    const PLACED: ActionResult = {
      action: ActionType.PLACE_ORDER,
      status: UserActionStatus.Submitted,
      orderId: 'placed',
    }

    // Answers each `/executeAction` with the next report; counts `/createAction`.
    function useExecuteReports(...reports: ActionResult[][]) {
      const calls = { create: 0, execute: 0 }
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [...mockProviders.providers, ondoProviderMetadata],
          })
        ),
        http.post(`${BASE_URL}/createAction`, () => {
          calls.create += 1
          return HttpResponse.json({
            actions: [hmacStep],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, () => {
          const results = reports[calls.execute] ?? []
          calls.execute += 1
          return HttpResponse.json({ results } satisfies ExecuteActionResponse)
        })
      )
      return calls
    }

    function withVerdict(verdict: 'retry' | undefined) {
      const ondo = createHmacProvider()
      ondo.onExecuteResults = vi.fn(async () => verdict)
      return ondo
    }

    const placeOndoOrder = (plugin: PerpsProviderPlugin) =>
      createOndoClient(plugin).execute({
        provider: 'ondo',
        address: ondoAddress,
        action: ActionType.PLACE_ORDER,
        params: orderParams,
      })

    it('creates, signs and executes once more when the plugin asks for a retry and nothing applied', async () => {
      const calls = useExecuteReports([TIMESTAMP_REFUSED], [PLACED])
      const ondo = withVerdict('retry')

      const result = await placeOndoOrder(ondo)

      expect(calls).toEqual({ create: 2, execute: 2 })
      expect(ondo.signActions).toHaveBeenCalledTimes(2)
      expect(result.results).toEqual([PLACED])
    })

    it('returns the first report when the plugin asks for no retry', async () => {
      const calls = useExecuteReports([TIMESTAMP_REFUSED], [PLACED])

      const result = await placeOndoOrder(withVerdict(undefined))

      expect(calls).toEqual({ create: 1, execute: 1 })
      expect(result.results).toEqual([TIMESTAMP_REFUSED])
    })

    it('does not retry when a step in the report took effect', async () => {
      const calls = useExecuteReports([PLACED, TIMESTAMP_REFUSED], [PLACED])

      const result = await placeOndoOrder(withVerdict('retry'))

      expect(calls).toEqual({ create: 1, execute: 1 })
      expect(result.results).toEqual([PLACED, TIMESTAMP_REFUSED])
    })

    it('retries at most once and returns the second refusal', async () => {
      const calls = useExecuteReports([TIMESTAMP_REFUSED], [TIMESTAMP_REFUSED])

      const result = await placeOndoOrder(withVerdict('retry'))

      expect(calls).toEqual({ create: 2, execute: 2 })
      expect(result.results).toEqual([TIMESTAMP_REFUSED])
    })
  })
})
