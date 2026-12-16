import type {
  AccountResponse,
  ActionResult,
  ActionStep,
  Asset,
  CreateActionRequest,
  CreateActionResponse,
  Eip712ActionStep,
  Eip712SignedActionStep,
  ExecuteActionRequest,
  ExecuteActionResponse,
  HmacSignedActionStep,
  MetaActionType,
  Position,
  ProviderAction,
  SetupAction,
  SetupOption,
  SignedActionStep,
} from '@lifi/perps-types'
import {
  ActionRelay,
  ActionType,
  acceptTermsTypeFields,
  createReferralCodeTypeFields,
  DepositStatus,
  MarginMode,
  META_PROVIDER,
  OrderSide,
  OrderStatus,
  OrderType,
  onboardTypeFields,
  PerpsErrorCode,
  PerpsSigner,
  PositionMarginAdjustment,
  PositionSide,
  SigningMethod,
  UserActionStatus,
  WithdrawalType,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import type { Address, EIP1193RequestFn, Hex } from 'viem'
import {
  createWalletClient,
  custom,
  recoverTypedDataAddress,
  http as viemHttp,
} from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { mainnet } from 'viem/chains'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTestAgentProvider,
  type TestAgentProvider,
} from '../../test/agentProvider.js'
import {
  mockAccount,
  mockCreateOrderResponse,
  mockCreateWithdrawalResponse,
  mockOrder,
  mockProviders,
  mockSubmitWithdrawalResponse,
  server,
} from '../../test/handlers.js'
import { PerpsError } from '../errors/PerpsError.js'
import { PerpsExecutionError } from '../errors/PerpsExecutionError.js'
import type { ExecuteMetaActionParams, ProviderSetup } from '../types/api.js'
import type {
  PerpsProviderPlugin,
  SignActionsResult,
} from '../types/provider.js'
import type {
  ProviderWithdrawableBalance,
  WithdrawalSourceTypes,
} from '../types/withdrawal.js'
import { venueProviderPlugin } from '../wire/venueProvider.mock.js'
import { DEFAULT_API_URL } from './createPerpsClient.js'
import { PerpsClient } from './PerpsClient.js'

const checklistView = (result: ProviderSetup) =>
  result.checklist.map((item) => [item.descriptor.type, item.satisfied])

describe('PerpsClient', () => {
  let client: PerpsClient
  let agentProvider: TestAgentProvider
  const userAddress = '0x1234567890123456789012345678901234567890'
  const provider = 'hyperliquid'
  const MARKET = { marketId: 'BTC', categoryId: provider }

  beforeEach(() => {
    agentProvider = createTestAgentProvider({ type: provider })
    client = new PerpsClient({
      integrator: 'test-app',
      apiKey: 'test-key',
      providers: [agentProvider],
    })
  })

  describe('getFeeTierForMarket', () => {
    it('returns undefined for a plugin that reports only the account tier', async () => {
      const getAccount = vi.fn(async () => mockAccount)
      const reader = new PerpsClient({
        providers: [createTestAgentProvider({ type: provider, getAccount })],
      })

      await expect(
        reader.getFeeTierForMarket({
          provider,
          address: userAddress,
          market: MARKET,
        })
      ).resolves.toBeUndefined()
      expect(getAccount).not.toHaveBeenCalled()
    })

    it('returns the market tier from the registered plugin', async () => {
      const market = { marketId: '@107', categoryId: 'spot' }
      const reader = new PerpsClient({
        providers: [
          createTestAgentProvider({
            type: provider,
            getFeeTierForMarket: async (params) =>
              params.market.marketId === market.marketId
                ? { maker: '0.0004', taker: '0.0007' }
                : { maker: '0.0001', taker: '0.0002' },
          }),
        ],
      })

      await expect(
        reader.getFeeTierForMarket({ provider, address: userAddress, market })
      ).resolves.toEqual({ maker: '0.0004', taker: '0.0007' })
    })
  })

  describe('order reads', () => {
    it('reads active orders by default and terminal orders on request', async () => {
      const rows = [
        { ...mockOrder, orderId: 'live', status: OrderStatus.OPEN },
        { ...mockOrder, orderId: 'done', status: OrderStatus.FILLED },
      ]
      const reader = new PerpsClient({
        providers: [
          createTestAgentProvider({
            type: provider,
            getOrders: async ({ statuses }) => ({
              provider,
              orders: rows.filter((order) => statuses?.includes(order.status)),
              pagination: { limit: 2, hasMore: false },
            }),
            getOrder: async ({ id }) => {
              const order = rows.find((row) => row.orderId === id)
              if (order === undefined) {
                throw new PerpsError(
                  PerpsErrorCode.OrderNotFound,
                  'Order not found'
                )
              }
              return order
            },
          }),
        ],
      })
      expect(
        (await reader.getOrders({ provider, address: userAddress })).orders.map(
          (order) => order.orderId
        )
      ).toEqual(['live'])
      expect(
        (
          await reader.getOrders({
            provider,
            address: userAddress,
            statuses: [OrderStatus.FILLED],
          })
        ).orders.map((order) => order.orderId)
      ).toEqual(['done'])
      expect(
        await reader.getOrder({ provider, address: userAddress, id: 'done' })
      ).toMatchObject({ orderId: 'done', status: OrderStatus.FILLED })
    })
  })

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

  describe('withdraw — descriptor-driven user-wallet signing', () => {
    const BASE_URL = DEFAULT_API_URL
    const userPrivateKey = `0x${'11'.repeat(32)}` as Hex
    const account = privateKeyToAccount(userPrivateKey)

    it('signs with the configured WalletClient and posts with signerAddress=user', async () => {
      const signer = createWalletClient({
        account,
        chain: mainnet,
        transport: viemHttp(),
      })

      const withdrawClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [createTestAgentProvider({ type: provider })],
      })
      withdrawClient.setUserWallet(signer)

      let capturedRequest: ExecuteActionRequest | undefined

      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json(mockCreateWithdrawalResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          capturedRequest = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json(mockSubmitWithdrawalResponse)
        })
      )

      const result = await withdrawClient.withdraw({
        provider,
        address: account.address,
        withdrawal: { destination: account.address, amount: '10' },
      })

      expect(result.results[0].status).toBe(UserActionStatus.Submitted)
      expect(capturedRequest).toBeDefined()
      expect(capturedRequest!.action).toBe(ActionType.WITHDRAWAL)
      expect(capturedRequest!.signerAddress).toBe(account.address)
      expect(
        (capturedRequest!.actions[0] as Eip712SignedActionStep).signature
      ).toMatch(/^0x[0-9a-f]+$/i)
    })

    it('throws a clear error when no user wallet is configured', async () => {
      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json(mockCreateWithdrawalResponse)
        )
      )

      await expect(
        client.withdraw({
          provider,
          address: userAddress,
          withdrawal: { destination: userAddress, amount: '10' },
        })
      ).rejects.toThrow(/userWallet/i)
    })
  })

  describe('cancelOrders', () => {
    it('should cancel orders in USER_AGENT mode', async () => {
      await agentProvider.createAgent(userAddress)

      const result = await client.cancelOrders({
        address: userAddress,
        provider,
        ids: ['order1'],
      })

      expect(result.results).toBeDefined()
    })
  })

  describe('buildProviderSetup', () => {
    it('auto-injects the agent signerAddress for agent-signed setup', async () => {
      await agentProvider.createAgent(userAddress)

      const result = await client.buildProviderSetup({
        provider,
        address: userAddress,
      })

      expect(result.actions).toBeDefined()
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

  // ---------------------------------------------------------------------------
  // ACCOUNT_MODE / ACCOUNT_TYPE dispatch
  // ---------------------------------------------------------------------------

  describe('executeProviderSetupAction — no silent ACCOUNT_MODE write during setup', () => {
    const BASE_URL = DEFAULT_API_URL

    // Account state is read direct from the provider plugin, so register a
    // stub whose getAccount yields the abstraction mode each test needs. The
    // stub also owns an agent session (resolveActionRequest + EIP712
    // signActions) so core can delegate the agent-signed ACCOUNT_MODE arm.
    const stubGetAccount = vi.fn()
    beforeEach(() => {
      stubGetAccount.mockReset()
      agentProvider = createTestAgentProvider({
        type: 'hyperliquid',
        getAccount: stubGetAccount,
        projectConfig: vi.fn(() => []),
      } as unknown as Partial<PerpsProviderPlugin> & { type: string })
      client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [agentProvider],
      })
      client.setUserWallet(
        createWalletClient({
          account: privateKeyToAccount(`0x${'77'.repeat(32)}` as Hex),
          chain: mainnet,
          transport: viemHttp(),
        })
      )
    })

    const APPROVE_AGENT_TYPED_DATA = {
      domain: { name: 'HL', chainId: 1 },
      types: { ApproveAgent: [{ name: 'agent', type: 'address' }] },
      primaryType: 'ApproveAgent' as const,
      message: { agent: '0x000000000000000000000000000000000000abcd' },
    }
    const approveAgentSetupAction = {
      step: {
        action: ActionType.APPROVE_AGENT,
        typedData: APPROVE_AGENT_TYPED_DATA,
      },
      checklist: [],
    }

    /**
     * Configure the stubbed plugin `getAccount` with a custom `abstractionMode`.
     * Setup must leave the account mode untouched regardless of this value.
     */
    function mockAbstractionStatus(status: string | null) {
      const account: AccountResponse = {
        ...mockAccount,
        config: {
          provider: 'hyperliquid',
          abstractionMode: status,
          agents: [],
          dexStates: [],
          pooledCollateral: false,
        },
      }
      stubGetAccount.mockResolvedValue(account)
    }

    /**
     * MSW handler factory: respond to `/createAction` with an action step
     * matching the requested `action` type, and to `/executeAction` with a
     * configurable result. Tracks call counts per action type so tests can
     * assert the dispatch fires (or doesn't) as expected.
     */
    function setupActionHandlers(
      opts: {
        executeResult?: (req: ExecuteActionRequest) => ExecuteActionResponse
        createActions?: Partial<Record<ActionType, CreateActionResponse>>
      } = {}
    ) {
      const counts = {
        create: new Map<ActionType, number>(),
        execute: new Map<ActionType, number>(),
      }
      const inc = (m: Map<ActionType, number>, t: ActionType) =>
        m.set(t, (m.get(t) ?? 0) + 1)

      const eip712Step = (action: ActionType): CreateActionResponse => ({
        actions: [
          {
            action,
            typedData: {
              domain: { name: 'Test', chainId: 1 },
              types: { Approve: [{ name: 'who', type: 'address' }] },
              primaryType: 'Approve',
              message: { who: '0x0000000000000000000000000000000000000000' },
            },
          },
        ],
      })

      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          inc(counts.create, body.action)
          const override = opts.createActions?.[body.action]
          if (override) {
            return HttpResponse.json(override)
          }
          return HttpResponse.json(eip712Step(body.action))
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          inc(counts.execute, body.action)
          const result = opts.executeResult?.(body) ?? {
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          }
          return HttpResponse.json(result)
        })
      )
      return counts
    }

    it('dispatches no ACCOUNT_MODE action after a successful APPROVE_AGENT for a fresh (abstractionMode null) account', async () => {
      await agentProvider.createAgent(userAddress)
      mockAbstractionStatus(null)

      const counts = setupActionHandlers()

      const result = await client.executeProviderSetupAction({
        provider,
        address: userAddress,
        ...approveAgentSetupAction,
      })

      expect(result.results).toEqual([
        {
          action: ActionType.APPROVE_AGENT,
          status: UserActionStatus.Submitted,
        },
      ])
      // No silent account-mode write: neither built nor submitted.
      expect(counts.create.get(ActionType.ACCOUNT_MODE)).toBeUndefined()
      expect(counts.execute.get(ActionType.ACCOUNT_MODE)).toBeUndefined()
    })

    it('dispatches no ACCOUNT_MODE action regardless of the account abstractionMode', async () => {
      await agentProvider.createAgent(userAddress)
      mockAbstractionStatus('dexAbstraction')

      const counts = setupActionHandlers()

      const result = await client.executeProviderSetupAction({
        provider,
        address: userAddress,
        ...approveAgentSetupAction,
      })

      expect(result.results[0].status).toBe(UserActionStatus.Submitted)
      expect(counts.create.get(ActionType.ACCOUNT_MODE)).toBeUndefined()
      expect(counts.execute.get(ActionType.ACCOUNT_MODE)).toBeUndefined()
    })

    it('does not read the account during setup (no abstraction-mode probe)', async () => {
      await agentProvider.createAgent(userAddress)
      setupActionHandlers()

      await client.executeProviderSetupAction({
        provider,
        address: userAddress,
        ...approveAgentSetupAction,
      })

      // Setup performs no account read, so getAccount must not be called.
      expect(stubGetAccount).not.toHaveBeenCalled()
    })
  })

  describe('executeProviderSetupAction — the report carries every setup status', () => {
    const BASE_URL = DEFAULT_API_URL
    const setupWallet = () =>
      createWalletClient({
        account: privateKeyToAccount(`0x${'22'.repeat(32)}` as Hex),
        chain: mainnet,
        transport: viemHttp(),
      })

    function respondExecuteAction(
      result: (action: ActionType) => ActionResult
    ) {
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [
              {
                action: body.action,
                typedData: {
                  domain: { name: 'Test', chainId: 1 },
                  types: { Approve: [{ name: 'who', type: 'address' }] },
                  primaryType: 'Approve',
                  message: {
                    who: '0x0000000000000000000000000000000000000000',
                  },
                },
              },
            ],
          })
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json({
            results: [result(body.action)],
          } satisfies ExecuteActionResponse)
        })
      )
    }

    const TYPED_DATA = {
      domain: { name: 'venue', chainId: 1 },
      types: { Setup: [{ name: 'x', type: 'uint256' }] },
      primaryType: 'Setup' as const,
      message: { x: 0 },
    }

    beforeEach(() => {
      client.setUserWallet(setupWallet())
    })

    it('lets the provider reject a setup step before the wallet signs', async () => {
      const refusal = new PerpsError(
        PerpsErrorCode.ValidationError,
        'The provider rejected the setup step.'
      )
      const validateActionSteps = vi.fn(() => {
        throw refusal
      })
      const plugin = createTestAgentProvider({
        type: provider,
        validateActionSteps,
      })
      const setupClient = new PerpsClient({ providers: [plugin] })
      const wallet = setupWallet()
      const sign = vi.spyOn(wallet, 'signTypedData')
      setupClient.setUserWallet(wallet)
      const step = { action: ActionType.APPROVE_AGENT, typedData: TYPED_DATA }

      await expect(
        setupClient.executeProviderSetupAction({
          provider,
          address: userAddress,
          step,
          checklist: [],
        })
      ).rejects.toBe(refusal)
      expect(validateActionSteps).toHaveBeenCalledExactlyOnceWith(
        [step],
        userAddress,
        undefined
      )
      expect(sign).not.toHaveBeenCalled()
    })

    it('resolves a venue refusal of a Hyperliquid APPROVE_AGENT as a Failed result', async () => {
      await agentProvider.createAgent(userAddress)
      const venueError =
        'Too many extra agents for cumulative volume traded. Current limit is 3'
      respondExecuteAction((action) => ({
        action,
        status: UserActionStatus.Failed,
        error: venueError,
        errorCode: PerpsErrorCode.ExchangeRejected,
      }))

      await expect(
        client.executeProviderSetupAction({
          provider: 'hyperliquid',
          address: userAddress,
          step: { action: ActionType.APPROVE_AGENT, typedData: TYPED_DATA },
          checklist: [],
        })
      ).resolves.toEqual({
        results: [
          {
            action: ActionType.APPROVE_AGENT,
            status: UserActionStatus.Failed,
            error: venueError,
            errorCode: PerpsErrorCode.ExchangeRejected,
          },
        ],
      })
    })

    it('resolves a venue refusal of a Lighter REGISTER_API_KEY as a Failed result', async () => {
      const lighterProvider = createTestAgentProvider({ type: 'lighter' })
      const lighterClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighterProvider],
      })
      lighterClient.setUserWallet(setupWallet())
      await lighterProvider.createAgent(userAddress)
      const venueError = 'API key registration rejected'
      respondExecuteAction((action) => ({
        action,
        status: UserActionStatus.Failed,
        error: venueError,
      }))

      const { results } = await lighterClient.executeProviderSetupAction({
        provider: 'lighter',
        address: userAddress,
        step: { action: ActionType.REGISTER_API_KEY, typedData: TYPED_DATA },
        checklist: [],
      })

      expect(results).toEqual([
        {
          action: ActionType.REGISTER_API_KEY,
          status: UserActionStatus.Failed,
          error: venueError,
        },
      ])
    })

    it('keeps an Indeterminate result and does not turn it into a refusal', async () => {
      await agentProvider.createAgent(userAddress)
      respondExecuteAction((action) => ({
        action,
        status: UserActionStatus.Indeterminate,
        error: 'venue timed out',
        errorCode: PerpsErrorCode.TimeoutError,
      }))

      const { results } = await client.executeProviderSetupAction({
        provider: 'hyperliquid',
        address: userAddress,
        step: { action: ActionType.APPROVE_AGENT, typedData: TYPED_DATA },
        checklist: [],
      })

      expect(results).toEqual([
        {
          action: ActionType.APPROVE_AGENT,
          status: UserActionStatus.Indeterminate,
          error: 'venue timed out',
          errorCode: PerpsErrorCode.TimeoutError,
        },
      ])
    })

    it('invokes the plugin onExecuteResults hook with the failing results', async () => {
      const hookedProvider = createTestAgentProvider({ type: 'hyperliquid' })
      const onExecuteResults = vi.fn<
        (address: Address, results: ActionResult[]) => Promise<void>
      >(async () => {})
      ;(hookedProvider as any).onExecuteResults = onExecuteResults
      const hookedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [hookedProvider],
      })
      hookedClient.setUserWallet(setupWallet())
      await hookedProvider.createAgent(userAddress)
      const failed: ActionResult = {
        action: ActionType.APPROVE_AGENT,
        status: UserActionStatus.Failed,
        error: 'venue says no',
      }
      respondExecuteAction(() => failed)

      await hookedClient.executeProviderSetupAction({
        provider: 'hyperliquid',
        address: userAddress,
        step: { action: ActionType.APPROVE_AGENT, typedData: TYPED_DATA },
        checklist: [],
      })

      expect(onExecuteResults).toHaveBeenCalledTimes(1)
      expect(onExecuteResults.mock.calls[0][0]).toBe(userAddress)
      expect(onExecuteResults.mock.calls[0][1]).toEqual([failed])
    })

    it('throws a PerpsExecutionError that holds the report when onExecuteResults throws', async () => {
      const hookedProvider = createTestAgentProvider({ type: 'hyperliquid' })
      const hookError = new PerpsError(
        PerpsErrorCode.ThirdPartyError,
        'storage write failed'
      )
      ;(hookedProvider as any).onExecuteResults = vi.fn(async () => {
        throw hookError
      })
      const hookedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [hookedProvider],
      })
      hookedClient.setUserWallet(setupWallet())
      await hookedProvider.createAgent(userAddress)
      respondExecuteAction((action) => ({
        action,
        status: UserActionStatus.Accepted,
      }))

      const error = await hookedClient
        .executeProviderSetupAction({
          provider: 'hyperliquid',
          address: userAddress,
          step: { action: ActionType.APPROVE_AGENT, typedData: TYPED_DATA },
          checklist: [],
        })
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(PerpsExecutionError)
      const executionError = error as PerpsExecutionError
      expect(executionError.code).toBe(PerpsErrorCode.ThirdPartyError)
      expect(executionError.cause).toBe(hookError)
      expect(executionError.response.results).toEqual([
        { action: ActionType.APPROVE_AGENT, status: UserActionStatus.Accepted },
      ])
    })

    it('rethrows a transport failure before any result as the original error', async () => {
      await agentProvider.createAgent(userAddress)
      server.use(
        http.post(`${BASE_URL}/executeAction`, () =>
          HttpResponse.json(
            { code: PerpsErrorCode.ServerError, message: 'upstream down' },
            { status: 500 }
          )
        )
      )

      const error = await client
        .executeProviderSetupAction({
          provider: 'hyperliquid',
          address: userAddress,
          step: { action: ActionType.APPROVE_AGENT, typedData: TYPED_DATA },
          checklist: [],
        })
        .catch((e: unknown) => e)

      expect(error).toBeInstanceOf(PerpsError)
      expect(error).not.toBeInstanceOf(PerpsExecutionError)
    })

    it('resolves the acknowledged report when the setup action succeeds', async () => {
      await agentProvider.createAgent(userAddress)
      respondExecuteAction((action) => ({
        action,
        status: UserActionStatus.Submitted,
      }))

      const result = await client.executeProviderSetupAction({
        provider: 'hyperliquid',
        address: userAddress,
        step: {
          action: ActionType.APPROVE_BUILDER_FEE,
          typedData: TYPED_DATA,
        },
        checklist: [],
      })

      expect(result.results).toEqual([
        {
          action: ActionType.APPROVE_BUILDER_FEE,
          status: UserActionStatus.Submitted,
        },
      ])
    })
  })

  describe('execute(ACCOUNT_TYPE)', () => {
    it('throws a clear error when the provider does not declare ACCOUNT_TYPE (e.g. Hyperliquid)', async () => {
      await agentProvider.createAgent(userAddress)

      await expect(
        client.execute({
          provider,
          address: userAddress,
          action: ActionType.ACCOUNT_TYPE,
          params: { tier: 'premium' },
        })
      ).rejects.toThrow(/does not declare action 'accountType'/)
    })
  })

  describe('executeProviderOption — the report carries the option status', () => {
    const BASE_URL = DEFAULT_API_URL

    const unifiedAccountOption = {
      title: 'Unified account',
      type: ActionType.ACCOUNT_MODE,
      params: { mode: 'unifiedAccount' },
    }

    beforeEach(() => {
      client.setUserWallet(
        createWalletClient({
          account: privateKeyToAccount(`0x${'55'.repeat(32)}` as Hex),
          chain: mainnet,
          transport: viemHttp(),
        })
      )
    })

    function respondAccountMode(result: (action: ActionType) => ActionResult) {
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [
              {
                action: body.action,
                typedData: {
                  domain: { name: 'Test', chainId: 1 },
                  types: { Mode: [{ name: 'mode', type: 'string' }] },
                  primaryType: 'Mode',
                  message: { mode: 'unifiedAccount' },
                },
              },
            ],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json({
            results: [result(body.action)],
          } satisfies ExecuteActionResponse)
        })
      )
    }

    it('resolves a venue refusal as a Failed result with the backend errorCode', async () => {
      await agentProvider.createAgent(userAddress)
      const venueError = 'Complete the provider setup before trading.'
      const failed = (action: ActionType): ActionResult => ({
        action,
        status: UserActionStatus.Failed,
        error: venueError,
        errorCode: PerpsErrorCode.SetupRequired,
      })
      respondAccountMode(failed)

      await expect(
        client.executeProviderOption({
          provider,
          address: userAddress,
          option: unifiedAccountOption,
        })
      ).resolves.toEqual({ results: [failed(ActionType.ACCOUNT_MODE)] })
    })

    it('resolves an Indeterminate result without an ExchangeRejected fallback', async () => {
      await agentProvider.createAgent(userAddress)
      const uncertain = (action: ActionType): ActionResult => ({
        action,
        status: UserActionStatus.Indeterminate,
        error: 'venue gave no answer',
        errorCode: PerpsErrorCode.ThirdPartyError,
      })
      respondAccountMode(uncertain)

      await expect(
        client.executeProviderOption({
          provider,
          address: userAddress,
          option: unifiedAccountOption,
        })
      ).resolves.toEqual({ results: [uncertain(ActionType.ACCOUNT_MODE)] })
    })

    it('resolves the acknowledged report when the option change succeeds', async () => {
      await agentProvider.createAgent(userAddress)
      respondAccountMode((action) => ({
        action,
        status: UserActionStatus.Submitted,
      }))

      await expect(
        client.executeProviderOption({
          provider,
          address: userAddress,
          option: unifiedAccountOption,
        })
      ).resolves.toEqual({
        results: [
          {
            action: ActionType.ACCOUNT_MODE,
            status: UserActionStatus.Submitted,
          },
        ],
      })
    })
  })

  describe('executeProviderRevoke', () => {
    const BASE_URL = DEFAULT_API_URL
    const revokerAccount = privateKeyToAccount(`0x${'66'.repeat(32)}` as Hex)
    const REVOKE_TYPED_DATA = {
      domain: { name: 'Test', chainId: 1 },
      types: { Revoke: [{ name: 'builder', type: 'string' }] },
      primaryType: 'Revoke' as const,
      message: { builder: 'lifi' },
    }

    const setupStep = async (type: ActionType): Promise<SetupAction> => {
      const { checklist } = await client.checkSetup({
        provider,
        address: revokerAccount.address,
      })
      const item = checklist.find((entry) => entry.descriptor.type === type)
      if (item === undefined) {
        throw new Error(`no ${type} step on the checklist`)
      }
      return item.descriptor
    }

    const recordRevoke = () => {
      const createCalls: CreateActionRequest[] = []
      const executed: ExecuteActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body)
          return HttpResponse.json({
            actions:
              body.action === ActionType.REVOKE_BUILDER_FEE
                ? [{ action: body.action, typedData: REVOKE_TYPED_DATA }]
                : [],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          executed.push(body)
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )
      return { createCalls, executed }
    }

    beforeEach(() => {
      client.setUserWallet(
        createWalletClient({
          account: revokerAccount,
          chain: mainnet,
          transport: viemHttp(),
        })
      )
    })

    it('executes the step revoke action, signed by the user wallet its Provider.actions descriptor names', async () => {
      const { createCalls, executed } = recordRevoke()
      const step = await setupStep(ActionType.APPROVE_BUILDER_FEE)
      createCalls.length = 0

      await expect(
        client.executeProviderRevoke({
          provider,
          address: revokerAccount.address,
          step,
        })
      ).resolves.toEqual({
        results: [
          {
            action: ActionType.REVOKE_BUILDER_FEE,
            status: UserActionStatus.Submitted,
          },
        ],
      })

      expect(createCalls.map((call) => call.action)).toEqual([
        ActionType.REVOKE_BUILDER_FEE,
      ])
      expect(createCalls[0].params).toEqual({})
      expect(executed.map((call) => call.action)).toEqual([
        ActionType.REVOKE_BUILDER_FEE,
      ])
      const [signed] = executed[0].actions as Eip712SignedActionStep[]
      await expect(
        recoverTypedDataAddress({
          ...REVOKE_TYPED_DATA,
          signature: signed.signature,
        })
      ).resolves.toBe(revokerAccount.address)
    })

    it('resolves a refused revoke as a Failed result', async () => {
      recordRevoke()
      const refused: ActionResult = {
        action: ActionType.REVOKE_BUILDER_FEE,
        status: UserActionStatus.Failed,
        error: 'not approved',
      }
      server.use(
        http.post(`${BASE_URL}/executeAction`, () =>
          HttpResponse.json({
            results: [refused],
          } satisfies ExecuteActionResponse)
        )
      )
      const step = await setupStep(ActionType.APPROVE_BUILDER_FEE)

      await expect(
        client.executeProviderRevoke({
          provider,
          address: revokerAccount.address,
          step,
        })
      ).resolves.toEqual({ results: [refused] })
    })

    it('rejects a step that declares no revoke, before any createAction', async () => {
      const { createCalls } = recordRevoke()
      const step = await setupStep(ActionType.ACCOUNT_MODE)
      createCalls.length = 0

      await expect(
        client.executeProviderRevoke({
          provider,
          address: revokerAccount.address,
          step,
        })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringMatching(/declares no revoke/),
      })
      expect(createCalls).toEqual([])
    })

    it('rejects when createAction stages nothing to revoke, and submits nothing', async () => {
      const { createCalls, executed } = recordRevoke()
      const step = await setupStep(ActionType.APPROVE_BUILDER_FEE)
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body)
          return HttpResponse.json({
            actions: [],
          } satisfies CreateActionResponse)
        })
      )
      createCalls.length = 0

      await expect(
        client.executeProviderRevoke({
          provider,
          address: revokerAccount.address,
          step,
        })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: `Nothing to revoke for setup step '${ActionType.APPROVE_BUILDER_FEE}' on '${provider}'.`,
      })
      expect(createCalls.map((call) => call.action)).toEqual([
        ActionType.REVOKE_BUILDER_FEE,
      ])
      expect(executed).toEqual([])
    })

    it('stages the approval again on the next checkSetup after a revoke', async () => {
      let revoked = false
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          const stages =
            body.action === ActionType.REVOKE_BUILDER_FEE ||
            (body.action === ActionType.APPROVE_BUILDER_FEE && revoked)
          return HttpResponse.json({
            actions: stages
              ? [{ action: body.action, typedData: REVOKE_TYPED_DATA }]
              : [],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          if (body.action === ActionType.REVOKE_BUILDER_FEE) {
            revoked = true
          }
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )
      const builderFeeItem = async () => {
        const result = await client.checkSetup({
          provider,
          address: revokerAccount.address,
        })
        return {
          result,
          item: result.checklist.find(
            (entry) => entry.descriptor.type === ActionType.APPROVE_BUILDER_FEE
          ),
        }
      }

      const before = await builderFeeItem()
      if (before.item === undefined) {
        throw new Error('no APPROVE_BUILDER_FEE step on the checklist')
      }
      expect(before.item.satisfied).toBe(true)
      expect(
        before.result.setup.some(
          (step) => step.action === ActionType.APPROVE_BUILDER_FEE
        )
      ).toBe(false)

      await client.executeProviderRevoke({
        provider,
        address: revokerAccount.address,
        step: before.item.descriptor,
      })

      const after = await builderFeeItem()
      expect(after.item?.satisfied).toBe(false)
      expect(after.result.isReady).toBe(false)
      expect(
        after.result.setup.some(
          (step) => step.action === ActionType.APPROVE_BUILDER_FEE
        )
      ).toBe(true)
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

  describe('buildProviderSetupInputs filtering (via buildProviderSetup)', () => {
    it('omits ACCOUNT_MODE from bulk-staged provider setup action inputs (requires explicit `mode`)', async () => {
      await agentProvider.createAgent(userAddress)

      const observedActions: ActionType[] = []
      server.use(
        http.post(`${DEFAULT_API_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          observedActions.push(body.action)
          return HttpResponse.json({ actions: [] })
        })
      )

      await client.buildProviderSetup({
        provider,
        address: userAddress,
      })

      expect(observedActions).toContain(ActionType.APPROVE_AGENT)
      expect(observedActions).toContain(ActionType.APPROVE_BUILDER_FEE)
      expect(observedActions).not.toContain(ActionType.ACCOUNT_MODE)
      expect(observedActions).not.toContain(ActionType.ACCOUNT_TYPE)
    })
  })

  // ---------------------------------------------------------------------------
  // getAccount — projects AccountConfigSetting[] onto the response
  // ---------------------------------------------------------------------------

  describe('getAccount — settings projection', () => {
    const sentinelSettings = [
      { type: ActionType.APPROVE_AGENT, values: [] },
    ] as const
    const buildStubProvider = (): PerpsProviderPlugin & {
      projectConfig: ReturnType<typeof vi.fn>
    } =>
      ({
        type: 'hyperliquid',
        bind: vi.fn(),
        getAccount: vi.fn(async () => mockAccount),
        projectConfig: vi.fn(() => [...sentinelSettings]),
      }) as unknown as PerpsProviderPlugin & {
        projectConfig: ReturnType<typeof vi.fn>
      }

    it('delegates to the registered plugin and merges its result onto the response', async () => {
      const stub = buildStubProvider()
      const stubbedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [stub],
      })

      const result = await stubbedClient.getAccount({
        provider,
        address: userAddress,
      })

      const hlMeta = mockProviders.providers.find((d) => d.key === provider)!
      expect(stub.projectConfig).toHaveBeenCalledOnce()
      expect(stub.projectConfig).toHaveBeenCalledWith(
        mockAccount.config,
        hlMeta.setup
      )
      // The dispatcher merges projectConfig's output into the AccountResponse.
      expect(result.settings).toEqual(sentinelSettings)
      // Non-`settings` fields pass through unchanged.
      expect(result.provider).toBe('hyperliquid')
      expect(result.address).toBe(mockAccount.address)
      expect(result.config).toEqual(mockAccount.config)
      expect(result.marginUsed).toBe(mockAccount.marginUsed)
    })

    it('delegates the request options to the plugin account read', async () => {
      const stub = buildStubProvider()
      const stubbedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [stub],
      })
      const options = {
        signal: new AbortController().signal,
      }
      await stubbedClient.getAccount(
        { provider, address: userAddress },
        options
      )
      expect(stub.getAccount).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      await expect(
        noProviderClient.getAccount({ provider, address: userAddress })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  // ---------------------------------------------------------------------------
  // accountExists — thin delegate to the provider plugin's own signal
  // ---------------------------------------------------------------------------

  describe('accountExists', () => {
    const stubAccountExists = vi.fn()
    let stubbedClient: PerpsClient

    beforeEach(() => {
      stubAccountExists.mockReset()
      stubbedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: 'hyperliquid',
            bind: vi.fn(),
            accountExists: stubAccountExists,
            projectConfig: vi.fn(() => []),
          } as unknown as PerpsProviderPlugin,
        ],
      })
    })

    it('delegates to the plugin with the address and returns its result', async () => {
      stubAccountExists.mockResolvedValue(true)
      await expect(
        stubbedClient.accountExists(provider, userAddress)
      ).resolves.toBe(true)
      expect(stubAccountExists).toHaveBeenCalledWith(
        { address: userAddress },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      stubAccountExists.mockResolvedValue(true)
      const options = {
        signal: new AbortController().signal,
      }
      await stubbedClient.accountExists(provider, userAddress, options)
      expect(stubAccountExists).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('returns false when the plugin reports the account does not exist', async () => {
      stubAccountExists.mockResolvedValue(false)
      await expect(
        stubbedClient.accountExists(provider, userAddress)
      ).resolves.toBe(false)
    })

    it('propagates the plugin probe error', async () => {
      stubAccountExists.mockRejectedValue(
        new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      )
      await expect(
        stubbedClient.accountExists(provider, userAddress)
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      await expect(
        noProviderClient.accountExists(provider, userAddress)
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  // ---------------------------------------------------------------------------
  // getDepositFlow — optional plugin method, undefined when unimplemented
  // ---------------------------------------------------------------------------

  describe('getMarginHealth', () => {
    const health = { ratio: '0.47', liquidationThreshold: '1' }

    const clientWith = (plugin: Record<string, unknown>): PerpsClient =>
      new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: 'hyperliquid',
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })

    it('delegates the address and categoryId to the plugin and returns its health', async () => {
      const getMarginHealth = vi.fn(async () => health)
      await expect(
        clientWith({ getMarginHealth }).getMarginHealth({
          provider,
          address: userAddress,
          categoryId: 'xyz',
        })
      ).resolves.toEqual(health)
      expect(getMarginHealth).toHaveBeenCalledWith(
        { address: userAddress, categoryId: 'xyz' },
        undefined
      )
    })

    it('resolves undefined when the plugin does not implement the read', async () => {
      await expect(
        clientWith({}).getMarginHealth({ provider, address: userAddress })
      ).resolves.toBeUndefined()
    })
  })

  describe('getDepositFlow', () => {
    const flow = {
      kind: 'lifiSwap',
      destination: { chainId: 1337, address: userAddress, decimals: 6 },
    } as const

    const clientWith = (plugin: Record<string, unknown>): PerpsClient =>
      new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: 'hyperliquid',
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })

    it('delegates to the plugin with the address and returns its flow', async () => {
      const getDepositFlow = vi.fn(async () => flow)
      await expect(
        clientWith({ getDepositFlow }).getDepositFlow({
          provider,
          address: userAddress,
        })
      ).resolves.toEqual(flow)
      expect(getDepositFlow).toHaveBeenCalledWith(
        { address: userAddress },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      const getDepositFlow = vi.fn(async () => flow)
      const options = {
        signal: new AbortController().signal,
      }
      await clientWith({ getDepositFlow }).getDepositFlow(
        { provider, address: userAddress },
        options
      )
      expect(getDepositFlow).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('resolves undefined when the plugin does not implement discovery', async () => {
      await expect(
        clientWith({}).getDepositFlow({ provider, address: userAddress })
      ).resolves.toBeUndefined()
    })

    it('propagates the plugin error', async () => {
      const getDepositFlow = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      })
      await expect(
        clientWith({ getDepositFlow }).getDepositFlow({
          provider,
          address: userAddress,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      await expect(
        noProviderClient.getDepositFlow({ provider, address: userAddress })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  describe('getDepositStatus', () => {
    const chainId = 42161
    const txHash =
      '0x9b2f4c1e7a3d5b6c8e0f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f'

    const clientWith = (
      getDepositStatus: PerpsProviderPlugin['getDepositStatus']
    ): PerpsClient =>
      new PerpsClient({
        providers: [
          createTestAgentProvider({ type: provider, getDepositStatus }),
        ],
      })

    it('delegates the address, chain and transaction to the plugin and returns its status', async () => {
      const getDepositStatus = vi.fn(async () => DepositStatus.CREDITED)
      const options = { signal: new AbortController().signal }
      await expect(
        clientWith(getDepositStatus).getDepositStatus(
          { provider, address: userAddress, chainId, txHash },
          options
        )
      ).resolves.toBe(DepositStatus.CREDITED)
      expect(getDepositStatus).toHaveBeenCalledWith(
        { address: userAddress, chainId, txHash },
        options
      )
    })

    it('resolves undefined when the venue has no record of the transaction', async () => {
      await expect(
        clientWith(async () => undefined).getDepositStatus({
          provider,
          address: userAddress,
          chainId,
          txHash,
        })
      ).resolves.toBeUndefined()
    })

    it('resolves undefined when the plugin does not implement the read', async () => {
      await expect(
        client.getDepositStatus({
          provider,
          address: userAddress,
          chainId,
          txHash,
        })
      ).resolves.toBeUndefined()
    })

    it('propagates the plugin error', async () => {
      const getDepositStatus = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      })
      await expect(
        clientWith(getDepositStatus).getDepositStatus({
          provider,
          address: userAddress,
          chainId,
          txHash,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      await expect(
        noProviderClient.getDepositStatus({
          provider,
          address: userAddress,
          chainId,
          txHash,
        })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  // ---------------------------------------------------------------------------
  // getWithdrawFlow — optional plugin method, undefined when unimplemented
  // ---------------------------------------------------------------------------

  describe('getWithdrawFlow', () => {
    const flow = { kind: 'ready', destination: userAddress } as const

    const clientWith = (plugin: Record<string, unknown>): PerpsClient =>
      new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: 'hyperliquid',
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })

    it('delegates to the plugin with the address and returns its flow', async () => {
      const getWithdrawFlow = vi.fn(async () => flow)
      await expect(
        clientWith({ getWithdrawFlow }).getWithdrawFlow({
          provider,
          address: userAddress,
        })
      ).resolves.toEqual(flow)
      expect(getWithdrawFlow).toHaveBeenCalledWith(
        { address: userAddress },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      const getWithdrawFlow = vi.fn(async () => flow)
      const options = {
        signal: new AbortController().signal,
      }
      await clientWith({ getWithdrawFlow }).getWithdrawFlow(
        { provider, address: userAddress },
        options
      )
      expect(getWithdrawFlow).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('resolves undefined when the plugin does not implement discovery', async () => {
      await expect(
        clientWith({}).getWithdrawFlow({ provider, address: userAddress })
      ).resolves.toBeUndefined()
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      await expect(
        noProviderClient.getWithdrawFlow({ provider, address: userAddress })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  // ---------------------------------------------------------------------------
  // getAvailableToTrade — per-market read with an account-summary fallback
  // ---------------------------------------------------------------------------

  describe('getAvailableToTrade', () => {
    const USDC_DISPLAY = {
      providerId: 'hyperliquid',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: 'https://example.com/usdc.png',
    }

    const clientWith = (plugin: Partial<PerpsProviderPlugin>): PerpsClient =>
      new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          createTestAgentProvider({
            type: provider,
            getAccount: async () => mockAccount,
            getAccountSummary: () => ({
              portfolioValue: '10000.00',
              availableMargin: '9500.00',
              marginUsed: '500.00',
              unrealizedPnl: '125.50',
            }),
            ...plugin,
          }),
        ],
      })

    it('falls back to the account summary availableMargin on both sides', async () => {
      await expect(
        clientWith({}).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).resolves.toEqual({
        providerId: 'hyperliquid',
        marketId: 'BTC',
        asset: USDC_DISPLAY,
        buy: '9500.00',
        sell: '9500.00',
      })
    })

    it('reports the per-market figure when the plugin implements the read', async () => {
      const perMarket = {
        providerId: 'hyperliquid',
        marketId: 'BTC',
        asset: USDC_DISPLAY,
        buy: '431.749348',
        sell: '182.319517',
      }
      const getAvailableToTrade = vi.fn(async () => perMarket)
      const getAccount = vi.fn(async () => mockAccount)
      await expect(
        clientWith({ getAvailableToTrade, getAccount }).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).resolves.toEqual(perMarket)
      expect(getAvailableToTrade).toHaveBeenCalledWith(
        { address: userAddress, marketId: 'BTC' },
        undefined
      )
      expect(getAccount).not.toHaveBeenCalled()
    })

    it('falls back when the plugin read resolves undefined for the market', async () => {
      const getAvailableToTrade = vi.fn(async () => undefined)
      await expect(
        clientWith({ getAvailableToTrade }).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'ETH',
        })
      ).resolves.toMatchObject({
        marketId: 'ETH',
        buy: '9500.00',
        sell: '9500.00',
      })
    })

    it('propagates a plugin read that throws instead of falling back', async () => {
      const getAvailableToTrade = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.SetupRequired, 'no session')
      })
      const getAccount = vi.fn(async () => mockAccount)
      await expect(
        clientWith({ getAvailableToTrade, getAccount }).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
      expect(getAccount).not.toHaveBeenCalled()
    })

    it('propagates the account read that the summary fallback runs', async () => {
      const getAvailableToTrade = vi.fn(async () => undefined)
      const getAccount = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.AccountNotFound, 'no account')
      })
      await expect(
        clientWith({ getAvailableToTrade, getAccount }).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
      expect(getAccount).toHaveBeenCalled()
    })

    it('reports an unknown market against the provider registry', async () => {
      await expect(
        clientWith({}).getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'NOPE',
        })
      ).rejects.toThrow(/No hyperliquid market found for marketId 'NOPE'/)
    })

    it('reports an unregistered provider plugin', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      await expect(
        noProviderClient.getAvailableToTrade({
          provider,
          address: userAddress,
          marketId: 'BTC',
        })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  // ---------------------------------------------------------------------------
  // getWithdrawableBalances — provider category split joined with core asset metadata
  // ---------------------------------------------------------------------------

  describe('getWithdrawableBalances', () => {
    // Per-asset precision and minimums as live
    // `GET https://mainnet.zklighter.elliot.ai/api/v1/assetDetails` reports them.
    const ASSETS: Asset[] = [
      {
        providerId: provider,
        id: '1',
        displaySymbol: 'ETH',
        logoURI: '',
        decimals: 8,
        l1Decimals: 18,
        l1Address: '0x0000000000000000000000000000000000000000',
        minWithdrawalAmount: '0.00100000',
      },
      {
        providerId: provider,
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
        decimals: 6,
        l1Decimals: 6,
        l1Address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
        minWithdrawalAmount: '1.000000',
      },
      { providerId: provider, id: '9', displaySymbol: 'LDO', logoURI: '' },
    ]

    const clientWith = (
      plugin: Record<string, unknown>,
      assets: Asset[] = ASSETS
    ): PerpsClient => {
      server.use(
        http.get(`${DEFAULT_API_URL}/assets`, () =>
          HttpResponse.json({ assets })
        )
      )
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })
    }

    const withRows = (rows: ProviderWithdrawableBalance[]) => ({
      getWithdrawableBalances: vi.fn(async () => rows),
    })

    it('joins core asset metadata onto every actionable row', async () => {
      const plugin = withRows([
        {
          assetId: '1',
          categoryId: 'spot',
          available: '0.00609091',
          max: '0.00609091',
        },
        {
          assetId: '3',
          categoryId: 'spot',
          available: '10.9886',
          max: '10.9886',
        },
        {
          assetId: '3',
          categoryId: 'perps',
          available: '11.009697536',
          max: '11.009697536',
        },
      ])
      await expect(
        clientWith(plugin).getWithdrawableBalances({
          provider,
          address: userAddress,
        })
      ).resolves.toEqual([
        {
          asset: ASSETS[0],
          categoryId: 'spot',
          available: '0.00609091',
          max: '0.00609091',
        },
        {
          asset: ASSETS[1],
          categoryId: 'spot',
          available: '10.9886',
          max: '10.9886',
        },
        {
          asset: ASSETS[1],
          categoryId: 'perps',
          available: '11.009697536',
          max: '11.009697536',
        },
      ])
      expect(plugin.getWithdrawableBalances).toHaveBeenCalledWith(
        { address: userAddress },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      const plugin = withRows([
        {
          assetId: '3',
          categoryId: 'perps',
          available: '10.9886',
          max: '10.9886',
        },
      ])
      const options = {
        signal: new AbortController().signal,
      }
      await clientWith(plugin).getWithdrawableBalances(
        { provider, address: userAddress },
        options
      )
      expect(plugin.getWithdrawableBalances).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('propagates a plugin read that throws', async () => {
      const plugin = {
        getWithdrawableBalances: vi.fn(async () => {
          throw new PerpsError(PerpsErrorCode.AccountNotFound, 'no account')
        }),
      }
      await expect(
        clientWith(plugin).getWithdrawableBalances({
          provider,
          address: userAddress,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
    })

    it('carries the provider withdrawal fee onto the row, and no fee key where the provider sets none', async () => {
      const plugin = withRows([
        {
          assetId: '3',
          categoryId: 'perps',
          available: '11',
          max: '11',
          withdrawalFee: '1',
        },
        { assetId: '3', categoryId: 'spot', available: '5', max: '5' },
      ])
      const rows = await clientWith(plugin).getWithdrawableBalances({
        provider,
        address: userAddress,
      })
      expect(rows).toEqual([
        {
          asset: ASSETS[1],
          categoryId: 'perps',
          available: '11',
          max: '11',
          withdrawalFee: '1',
        },
        { asset: ASSETS[1], categoryId: 'spot', available: '5', max: '5' },
      ])
      expect(rows?.[1]).not.toHaveProperty('withdrawalFee')
    })

    it.each([
      [true, '11'],
      [false, '10'],
    ] as const)('carries the provider isFeeDeducted %s and its max %s onto the row unchanged', async (isFeeDeducted, max) => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '3',
              categoryId: 'perps',
              available: '11',
              max,
              withdrawalFee: '1',
              isFeeDeducted,
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: ASSETS[1],
          categoryId: 'perps',
          available: '11',
          max,
          withdrawalFee: '1',
          isFeeDeducted,
        },
      ])
    })

    it('sets no isFeeDeducted key where the provider sets none', async () => {
      const rows = await clientWith(
        withRows([
          {
            assetId: '3',
            categoryId: 'perps',
            available: '11',
            max: '11',
            withdrawalFee: '1',
          },
          { assetId: '3', categoryId: 'spot', available: '5', max: '5' },
        ])
      ).getWithdrawableBalances({ provider, address: userAddress })
      expect(rows).toHaveLength(2)
      for (const row of rows ?? []) {
        expect(row).not.toHaveProperty('isFeeDeducted')
      }
    })

    it('drops isFeeDeducted from a row without a fee', async () => {
      const rows = await clientWith(
        withRows([
          {
            assetId: '3',
            categoryId: 'perps',
            available: '11',
            max: '11',
            isFeeDeducted: false,
          },
        ])
      ).getWithdrawableBalances({ provider, address: userAddress })
      expect(rows).toEqual([
        { asset: ASSETS[1], categoryId: 'perps', available: '11', max: '11' },
      ])
    })

    it('carries a zero withdrawal fee onto the row', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '3',
              categoryId: 'perps',
              available: '11',
              max: '11',
              withdrawalFee: '0',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: ASSETS[1],
          categoryId: 'perps',
          available: '11',
          max: '11',
          withdrawalFee: '0',
        },
      ])
    })

    it.each([
      '-1',
      'not-a-decimal',
    ])('rejects a row whose withdrawal fee is %s', async (withdrawalFee) => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '3',
              categoryId: 'perps',
              available: '11',
              max: '11',
              withdrawalFee,
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: `Provider '${provider}' row for asset '3' has a \`withdrawalFee\` that is not a non-negative decimal: '${withdrawalFee}'.`,
      })
    })

    it('excludes rows below the asset minimum', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '1',
              categoryId: 'spot',
              available: '0.000040752',
              max: '0.000040752',
            },
            {
              assetId: '3',
              categoryId: 'spot',
              available: '0.008924170612',
              max: '0.008924170612',
            },
            {
              assetId: '3',
              categoryId: 'perps',
              available: '0.003226339915',
              max: '0.003226339915',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([])
    })

    it('identifies malformed minimum metadata by asset and field', async () => {
      const assets = [
        { ...ASSETS[0], minWithdrawalAmount: 'not-a-decimal' },
        ...ASSETS.slice(1),
      ]
      await expect(
        clientWith(
          withRows([
            {
              assetId: '1',
              categoryId: 'spot',
              available: '0.00609091',
              max: '0.00609091',
            },
          ]),
          assets
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message:
          "Asset '1' field `minWithdrawalAmount` is not a valid decimal.",
      })
    })

    it('keeps a row sitting exactly on the asset minimum', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '1',
              categoryId: 'spot',
              available: '0.001',
              max: '0.001',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: ASSETS[0],
          categoryId: 'spot',
          available: '0.001',
          max: '0.001',
        },
      ])
    })

    it('keeps rows for an asset that publishes no minimum', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '9',
              categoryId: 'spot',
              available: '0.05153',
              max: '0.05153',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: ASSETS[2],
          categoryId: 'spot',
          available: '0.05153',
          max: '0.05153',
        },
      ])
    })

    it('omits a row whose asset the provider registry does not carry', async () => {
      await expect(
        clientWith(
          withRows([
            {
              assetId: '2',
              categoryId: 'spot',
              available: '6.00005017',
              max: '6.00005017',
            },
          ])
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([])
    })

    it('applies the venue minimum to the recorded Hyperliquid unified rows', async () => {
      const hyperliquidAssets: Asset[] = [
        {
          providerId: provider,
          id: '0',
          displaySymbol: 'USDC',
          logoURI: '',
          decimals: 8,
          l1Decimals: 6,
          l1Address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
          minWithdrawalAmount: '2',
        },
        {
          providerId: provider,
          id: '73',
          displaySymbol: 'BRIDGE',
          logoURI: '',
        },
        { providerId: provider, id: '150', displaySymbol: 'HYPE', logoURI: '' },
      ]
      await expect(
        clientWith(
          withRows([
            {
              assetId: '0',
              categoryId: 'spot',
              available: '102.54975228',
              max: '102.54975228',
            },
            {
              assetId: '73',
              categoryId: 'spot',
              available: '6.15',
              max: '6.15',
            },
            {
              assetId: '150',
              categoryId: 'spot',
              available: '2.10613124',
              max: '2.10613124',
            },
            {
              assetId: '339',
              categoryId: 'spot',
              available: '40.230704',
              max: '40.230704',
            },
            {
              assetId: '0',
              categoryId: 'perps',
              available: '0.6975',
              max: '0.6975',
            },
          ]),
          hyperliquidAssets
        ).getWithdrawableBalances({ provider, address: userAddress })
      ).resolves.toEqual([
        {
          asset: hyperliquidAssets[0],
          categoryId: 'spot',
          available: '102.54975228',
          max: '102.54975228',
        },
        {
          asset: hyperliquidAssets[1],
          categoryId: 'spot',
          available: '6.15',
          max: '6.15',
        },
        {
          asset: hyperliquidAssets[2],
          categoryId: 'spot',
          available: '2.10613124',
          max: '2.10613124',
        },
      ])
    })

    it('resolves undefined when the plugin declares no withdrawable read', async () => {
      await expect(
        clientWith({}).getWithdrawableBalances({
          provider,
          address: userAddress,
        })
      ).resolves.toBeUndefined()
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      await expect(
        noProviderClient.getWithdrawableBalances({
          provider,
          address: userAddress,
        })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  describe('getWithdrawalTypes', () => {
    const USDC: Asset = {
      providerId: provider,
      id: '3',
      displaySymbol: 'USDC',
      logoURI: '',
      decimals: 6,
      l1Decimals: 6,
      l1Address: '0xa0b86991c6218b36c1d19d4a2e9eb0ce3606eb48',
      minWithdrawalAmount: '1.000000',
    }

    const pluginWith = (
      plugin: Record<string, unknown>,
      assets: Asset[] = [USDC]
    ): PerpsClient => {
      server.use(
        http.get(`${DEFAULT_API_URL}/assets`, () =>
          HttpResponse.json({ assets })
        )
      )
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })
    }

    const standardAndFast = (fastMax: string): WithdrawalSourceTypes[] => [
      {
        source: { categoryId: 'perps', asset: { id: '3' } },
        options: [
          {
            type: WithdrawalType.STANDARD,
            max: '11.009697',
            withdrawalOptions: { mode: 'standard' },
          },
          {
            type: WithdrawalType.FAST,
            max: fastMax,
            withdrawalOptions: { mode: 'fast', toAccountIndex: 7, fee: 3 },
          },
        ],
      },
    ]

    const typesFor = (
      rows: WithdrawalSourceTypes[],
      assets?: Asset[]
    ): Promise<WithdrawalSourceTypes[] | undefined> =>
      pluginWith(
        { getWithdrawalTypes: vi.fn(async () => rows) },
        assets
      ).getWithdrawalTypes({ provider, address: userAddress })

    it('removes an option whose max is below the asset minimum', async () => {
      const rows = standardAndFast('0.134502')
      await expect(typesFor(rows)).resolves.toEqual([
        { source: rows[0]?.source, options: [rows[0]?.options[0]] },
      ])
    })

    it('keeps every option whose max is at or above the asset minimum', async () => {
      await expect(typesFor(standardAndFast('25'))).resolves.toEqual(
        standardAndFast('25')
      )
      await expect(typesFor(standardAndFast('1'))).resolves.toEqual(
        standardAndFast('1')
      )
    })

    it('keeps the options when the asset has no minimum', async () => {
      const { minWithdrawalAmount: _, ...noMinimum } = USDC
      await expect(
        typesFor(standardAndFast('0.134502'), [noMinimum])
      ).resolves.toEqual(standardAndFast('0.134502'))
    })

    it('keeps the options when the registry does not carry the asset', async () => {
      await expect(typesFor(standardAndFast('0.134502'), [])).resolves.toEqual(
        standardAndFast('0.134502')
      )
    })

    it('throws when the asset minimum is not a decimal', async () => {
      await expect(
        typesFor(standardAndFast('25'), [
          { ...USDC, minWithdrawalAmount: 'not-a-decimal' },
        ])
      ).rejects.toThrow(
        "Asset '3' field `minWithdrawalAmount` is not a valid decimal."
      )
    })

    it('returns the plugin rows and passes the address and options', async () => {
      const rows: WithdrawalSourceTypes[] = [
        {
          source: { categoryId: 'perps', asset: { id: '3' } },
          options: [
            {
              type: WithdrawalType.FAST,
              max: '25',
              withdrawalOptions: { mode: 'fast', toAccountIndex: 7, fee: 3 },
            },
          ],
        },
      ]
      const getWithdrawalTypes = vi.fn(async () => rows)
      const options = { signal: new AbortController().signal }

      await expect(
        pluginWith({ getWithdrawalTypes }).getWithdrawalTypes(
          { provider, address: userAddress },
          options
        )
      ).resolves.toEqual(rows)
      expect(getWithdrawalTypes).toHaveBeenCalledWith(
        { address: userAddress },
        options
      )
    })

    it('resolves undefined when the plugin does not implement it', async () => {
      await expect(
        pluginWith({}).getWithdrawalTypes({ provider, address: userAddress })
      ).resolves.toBeUndefined()
    })

    it('throws when no plugin is registered for the provider', async () => {
      await expect(
        new PerpsClient({
          integrator: 'test-app',
          apiKey: 'test-key',
        }).getWithdrawalTypes({ provider, address: userAddress })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  describe('getMarketSettings', () => {
    const market = { marketId: 'BTC', categoryId: 'perps' }
    const clientWith = (plugin: Record<string, unknown>): PerpsClient =>
      new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            ...plugin,
          } as unknown as PerpsProviderPlugin,
        ],
      })

    it('delegates the address and complete market identity', async () => {
      const settings = { marginMode: MarginMode.CROSS, leverage: '20' }
      const getMarketSettings = vi.fn(async () => settings)

      await expect(
        clientWith({ getMarketSettings }).getMarketSettings({
          provider,
          address: userAddress,
          market,
        })
      ).resolves.toEqual(settings)
      expect(getMarketSettings).toHaveBeenCalledWith(
        { address: userAddress, market },
        undefined
      )
    })

    it('delegates the request options to the plugin read', async () => {
      const getMarketSettings = vi.fn(async () => ({
        marginMode: MarginMode.CROSS,
        leverage: '20',
      }))
      const options = {
        signal: new AbortController().signal,
      }
      await clientWith({ getMarketSettings }).getMarketSettings(
        { provider, address: userAddress, market },
        options
      )
      expect(getMarketSettings).toHaveBeenCalledWith(
        { address: userAddress, market },
        options
      )
    })

    it('propagates the provider validation error for a spot market', async () => {
      const getMarketSettings = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ValidationError, 'spot market')
      })

      await expect(
        clientWith({ getMarketSettings }).getMarketSettings({
          provider,
          address: userAddress,
          market: { marketId: 'HYPE', categoryId: 'spot' },
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
    })

    it('propagates provider errors', async () => {
      const getMarketSettings = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      })

      await expect(
        clientWith({ getMarketSettings }).getMarketSettings({
          provider,
          address: userAddress,
          market,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })

      await expect(
        noProviderClient.getMarketSettings({
          provider,
          address: userAddress,
          market,
        })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  describe('getPortfolioHistory', () => {
    const clientWith = (plugin: Partial<PerpsProviderPlugin>): PerpsClient => {
      const stub: PerpsProviderPlugin = {
        type: provider,
        bind: vi.fn(),
        getAccount: vi.fn(),
        accountExists: vi.fn(),
        getPositions: vi.fn(),
        getOrders: vi.fn(),
        getOrder: vi.fn(),
        getFills: vi.fn(),
        getActivity: vi.fn(),
        getQuote: vi.fn(),
        getAccountSummary: vi.fn(),
        snapOrderPrice: vi.fn(),
        snapOrderSize: vi.fn(),
        isLeverageEqual: vi.fn(),
        calculateRoe: vi.fn(),
        remarkPosition: vi.fn(),
        estimateLiquidationPrice: vi.fn(),
        positionRemovableMargin: vi.fn(),
        getMarketSettings: vi.fn(),
        projectConfig: vi.fn(() => []),
        ...plugin,
      }
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [stub],
      })
    }
    const history = {
      range: '7d' as const,
      points: [{ timestamp: 1_741_046_400_000, accountValue: '100', pnl: '5' }],
    }

    it('delegates the address, range, and request options', async () => {
      const getPortfolioHistory = vi.fn(async () => history)
      const options = { signal: new AbortController().signal }

      await expect(
        clientWith({ getPortfolioHistory }).getPortfolioHistory(
          { provider, address: userAddress, range: '7d' },
          options
        )
      ).resolves.toEqual(history)
      expect(getPortfolioHistory).toHaveBeenCalledWith(
        { address: userAddress, range: '7d' },
        options
      )
    })

    it('delegates the bounds unchanged', async () => {
      const getPortfolioHistory = vi.fn(async () => history)
      const bounds = { start: 1_741_046_400_000, end: 1_741_050_000_000 }

      await clientWith({ getPortfolioHistory }).getPortfolioHistory({
        provider,
        address: userAddress,
        range: '7d',
        bounds,
      })

      expect(getPortfolioHistory).toHaveBeenCalledWith(
        { address: userAddress, range: '7d', bounds },
        undefined
      )
    })

    it.each([
      ['a start after the end', { start: 2, end: 1 }],
      ['a non-finite start', { start: Number.NaN, end: 1 }],
      ['a non-finite end', { start: 1, end: Number.POSITIVE_INFINITY }],
    ])('throws a ValidationError for %s without a provider read', async (_name, bounds) => {
      const getPortfolioHistory = vi.fn(async () => history)

      await expect(
        clientWith({ getPortfolioHistory }).getPortfolioHistory({
          provider,
          address: userAddress,
          range: '7d',
          bounds,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
      expect(getPortfolioHistory).not.toHaveBeenCalled()
    })

    it('throws an SDKError when the plugin has no portfolio history read', async () => {
      await expect(
        clientWith({}).getPortfolioHistory({
          provider,
          address: userAddress,
          range: '24h',
        })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining(
          'does not implement getPortfolioHistory'
        ),
      })
    })

    it('propagates provider errors', async () => {
      const getPortfolioHistory = vi.fn(async () => {
        throw new PerpsError(PerpsErrorCode.ServerError, 'upstream down')
      })

      await expect(
        clientWith({ getPortfolioHistory }).getPortfolioHistory({
          provider,
          address: userAddress,
          range: 'all',
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ServerError })
    })

    it('throws when no plugin is registered for the provider', async () => {
      const noProviderClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })

      await expect(
        noProviderClient.getPortfolioHistory({
          provider,
          address: userAddress,
          range: '30d',
        })
      ).rejects.toThrow(/Provider plugin not registered: 'hyperliquid'/)
    })
  })

  describe('getPositionRemovableMargin', () => {
    const position: Position = {
      market: {
        providerId: provider,
        id: 'BTC',
        categoryId: 'perps',
        baseAsset: {
          providerId: provider,
          id: 'BTC',
          displaySymbol: 'BTC',
          logoURI: 'https://example.com/btc.png',
        },
        quoteAsset: {
          providerId: provider,
          id: 'USDC',
          displaySymbol: 'USDC',
          logoURI: 'https://example.com/usdc.png',
        },
        positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
      },
      side: PositionSide.LONG,
      size: '1',
      entryPrice: '10000',
      markPrice: '10000',
      liquidationPrice: '8000',
      unrealizedPnl: '0',
      accruedFunding: '0',
      leverage: '10',
      marginUsed: '1500',
      initialMarginRequirement: '1000',
      marginMode: MarginMode.ISOLATED,
    }

    it('delegates the complete position to its registered provider', () => {
      const positionRemovableMargin = vi.fn(() => '500')
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            projectConfig: vi.fn(() => []),
            positionRemovableMargin,
          } as unknown as PerpsProviderPlugin,
        ],
      })

      expect(client.getPositionRemovableMargin(position)).toBe('500')
      expect(positionRemovableMargin).toHaveBeenCalledWith(position)
    })
  })

  // ---------------------------------------------------------------------------
  // checkSetup — deposit-first gate on accountExists
  // ---------------------------------------------------------------------------

  describe('checkSetup — accountExists gate', () => {
    const BASE_URL = DEFAULT_API_URL

    it('short-circuits with no setup steps and no createAction calls when the account does not exist', async () => {
      const accountExists = vi.fn(async () => false)
      const gatedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: provider,
            bind: vi.fn(),
            accountExists,
            projectConfig: vi.fn(() => []),
          } as unknown as PerpsProviderPlugin,
        ],
      })

      let createCallCount = 0
      server.use(
        http.post(`${BASE_URL}/createAction`, () => {
          createCallCount++
          return HttpResponse.json({ actions: [] })
        })
      )

      const result = await gatedClient.checkSetup({
        provider,
        address: userAddress,
      })

      expect(result).toEqual({
        accountExists: false,
        setup: [],
        isReady: false,
        checklist: [],
      })
      expect(createCallCount).toBe(0)
    })

    it('builds setup steps when the account exists', async () => {
      await agentProvider.createAgent(userAddress)
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [{ action: body.action, session: {} } as ActionStep],
          } satisfies CreateActionResponse)
        })
      )

      const result = await client.checkSetup({
        provider,
        address: userAddress,
      })

      expect(result.accountExists).toBe(true)
      expect(result.setup.length).toBeGreaterThan(0)
      expect(result.isReady).toBe(false)
    })

    it('stages SIWE first for setup even when accountExists reports false', async () => {
      const ondoProviderKey = 'ondo'
      const accountExists = vi.fn(async () => false)
      const ondoClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: ondoProviderKey,
            bind: vi.fn(),
            accountExists,
            projectConfig: vi.fn(() => []),
          } as unknown as PerpsProviderPlugin,
        ],
      })

      const createCalls: ActionType[] = []
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [
              ...mockProviders.providers,
              {
                key: ondoProviderKey,
                name: 'Ondo',
                logoURI: 'https://example.com/ondo.png',
                signingMethod: SigningMethod.HMAC,
                active: true,
                setup: [
                  {
                    type: ActionType.SET_REFERRAL,
                    options: null,
                    revoke: null,
                    signer: PerpsSigner.USER,
                    relay: ActionRelay.API,
                    signingMethod: SigningMethod.HMAC,
                    sequence: 10,
                    params: [],
                  },
                  {
                    type: ActionType.SIWE_LOGIN,
                    options: null,
                    revoke: null,
                    signer: PerpsSigner.USER,
                    relay: ActionRelay.API,
                    signingMethod: SigningMethod.SIWE,
                    sequence: 20,
                    params: [],
                  },
                ],
                actions: [],
                categories: [],
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body.action)
          if (body.action === ActionType.SIWE_LOGIN) {
            return HttpResponse.json({
              actions: [
                {
                  action: ActionType.SIWE_LOGIN,
                  siwe: {
                    challengeId: 'challenge-1',
                    message: 'Sign in to Ondo',
                  },
                },
              ],
            } satisfies CreateActionResponse)
          }
          return HttpResponse.json({
            actions: [
              {
                action: ActionType.SET_REFERRAL,
                request: {
                  method: 'POST',
                  path: '/v1/account/referral',
                  body: '{"code":"LIFI"}',
                },
              },
            ],
          } satisfies CreateActionResponse)
        })
      )

      const result = await ondoClient.checkSetup({
        provider: ondoProviderKey,
        address: userAddress,
      })

      expect(accountExists).not.toHaveBeenCalled()
      expect(createCalls).toEqual([
        ActionType.SIWE_LOGIN,
        ActionType.SET_REFERRAL,
      ])
      expect(result).toMatchObject({
        accountExists: true,
        isReady: false,
      })
      expect(result.setup.map((step) => step.action)).toEqual([
        ActionType.SIWE_LOGIN,
        ActionType.SET_REFERRAL,
      ])
    })

    it('stages CREATE_ACCOUNT for setup even when accountExists reports false', async () => {
      const extendedProviderKey = 'extended'
      const accountExists = vi.fn(async () => false)
      const extendedClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: extendedProviderKey,
            bind: vi.fn(),
            accountExists,
            projectConfig: vi.fn(() => []),
          } as unknown as PerpsProviderPlugin,
        ],
      })

      const createCalls: ActionType[] = []
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [
              ...mockProviders.providers,
              {
                key: extendedProviderKey,
                name: 'Extended',
                logoURI: 'https://example.com/extended.png',
                signingMethod: SigningMethod.STARK,
                active: true,
                setup: [
                  {
                    type: ActionType.CREATE_ACCOUNT,
                    options: null,
                    revoke: null,
                    signer: PerpsSigner.USER,
                    relay: ActionRelay.API,
                    signingMethod: SigningMethod.STARK,
                    sequence: 10,
                    params: [],
                  },
                  {
                    type: ActionType.REGISTER_API_KEY,
                    options: null,
                    revoke: null,
                    signer: PerpsSigner.USER,
                    relay: ActionRelay.CLIENT,
                    signingMethod: SigningMethod.SESSION,
                    sequence: 20,
                    params: [],
                  },
                ],
                actions: [],
                categories: [],
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body.action)
          if (body.action === ActionType.CREATE_ACCOUNT) {
            return HttpResponse.json({
              actions: [
                {
                  action: ActionType.CREATE_ACCOUNT,
                  stark: {
                    request: { method: 'POST', path: '/auth/onboard' },
                    messages: [],
                  },
                },
              ],
            } satisfies CreateActionResponse)
          }
          return HttpResponse.json({
            actions: [{ action: body.action, session: {} } as ActionStep],
          } satisfies CreateActionResponse)
        })
      )

      const result = await extendedClient.checkSetup({
        provider: extendedProviderKey,
        address: userAddress,
      })

      expect(accountExists).not.toHaveBeenCalled()
      expect(result).toMatchObject({
        accountExists: true,
        isReady: false,
      })
      expect(result.setup.map((step) => step.action)).toEqual([
        ActionType.CREATE_ACCOUNT,
        ActionType.REGISTER_API_KEY,
      ])
    })

    it('skips SIWE setup when provider config reports it already satisfied', async () => {
      const ondoProviderKey = 'ondo'
      const getAccount = vi.fn(async () => mockAccount)
      const ondoClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: ondoProviderKey,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            getAccount,
            projectConfig: vi.fn(() => [
              { type: ActionType.SIWE_LOGIN, values: [], satisfied: true },
              { type: ActionType.SET_REFERRAL, values: [], satisfied: false },
            ]),
          } as unknown as PerpsProviderPlugin,
        ],
      })

      const createCalls: ActionType[] = []
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [
              ...mockProviders.providers,
              {
                key: ondoProviderKey,
                name: 'Ondo',
                logoURI: 'https://example.com/ondo.png',
                signingMethod: SigningMethod.HMAC,
                active: true,
                setup: [
                  {
                    type: ActionType.SIWE_LOGIN,
                    options: null,
                    revoke: null,
                    signer: PerpsSigner.USER,
                    relay: ActionRelay.API,
                    signingMethod: SigningMethod.SIWE,
                    sequence: 10,
                    params: [],
                  },
                  {
                    type: ActionType.SET_REFERRAL,
                    options: null,
                    revoke: null,
                    signer: PerpsSigner.USER,
                    relay: ActionRelay.API,
                    signingMethod: SigningMethod.HMAC,
                    sequence: 20,
                    params: [],
                  },
                ],
                actions: [],
                categories: [],
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body.action)
          return HttpResponse.json({
            actions: [{ action: body.action, session: {} } as ActionStep],
          } satisfies CreateActionResponse)
        })
      )

      const result = await ondoClient.checkSetup({
        provider: ondoProviderKey,
        address: userAddress,
      })

      expect(getAccount).toHaveBeenCalledOnce()
      expect(createCalls).toEqual([ActionType.SET_REFERRAL])
      expect(result.setup.map((step) => step.action)).toEqual([
        ActionType.SET_REFERRAL,
      ])
      expect(result.isReady).toBe(false)
    })

    it('returns ready when provider config reports all setup satisfied', async () => {
      const ondoProviderKey = 'ondo'
      const ondoClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: ondoProviderKey,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            getAccount: vi.fn(async () => mockAccount),
            projectConfig: vi.fn(() => [
              { type: ActionType.SIWE_LOGIN, values: [], satisfied: true },
              { type: ActionType.SET_REFERRAL, values: [], satisfied: true },
            ]),
          } as unknown as PerpsProviderPlugin,
        ],
      })

      let createCallCount = 0
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [
              ...mockProviders.providers,
              {
                key: ondoProviderKey,
                name: 'Ondo',
                logoURI: 'https://example.com/ondo.png',
                signingMethod: SigningMethod.HMAC,
                active: true,
                setup: [
                  {
                    type: ActionType.SIWE_LOGIN,
                    options: null,
                    revoke: null,
                    signer: PerpsSigner.USER,
                    relay: ActionRelay.API,
                    signingMethod: SigningMethod.SIWE,
                    sequence: 10,
                    params: [],
                  },
                  {
                    type: ActionType.SET_REFERRAL,
                    options: null,
                    revoke: null,
                    signer: PerpsSigner.USER,
                    relay: ActionRelay.API,
                    signingMethod: SigningMethod.HMAC,
                    sequence: 20,
                    params: [],
                  },
                ],
                actions: [],
                categories: [],
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/createAction`, () => {
          createCallCount++
          return HttpResponse.json({ actions: [] })
        })
      )

      const result = await ondoClient.checkSetup({
        provider: ondoProviderKey,
        address: userAddress,
      })

      expect(createCallCount).toBe(0)
      expect(result.accountExists).toBe(true)
      expect(result.setup).toEqual([])
      expect(result.isReady).toBe(true)
      expect(checklistView(result)).toEqual([
        [ActionType.SIWE_LOGIN, true],
        [ActionType.SET_REFERRAL, true],
      ])
    })
  })

  // ---------------------------------------------------------------------------
  // checkSetup — SDK-signed non-choice setup steps are drained in place and never
  // surface in the returned setup list.
  // ---------------------------------------------------------------------------

  describe('checkSetup — SDK non-choice setup steps', () => {
    const BASE_URL = DEFAULT_API_URL
    const key = 'venue'

    const providersHandler = (
      setup: unknown[],
      actions: ProviderAction[] = []
    ) =>
      http.get(`${BASE_URL}/providers`, () =>
        HttpResponse.json({
          providers: [
            {
              key,
              name: 'Venue',
              logoURI: 'https://example.com/venue.png',
              signingMethod: SigningMethod.EIP712,
              active: true,
              setup,
              actions,
              categories: [],
            },
          ],
        })
      )

    const internalStep = (signer: PerpsSigner) => ({
      type: ActionType.SET_REFERRAL,
      signer,
      relay: ActionRelay.API,
      options: null,
      revoke: null,
      signingMethod: SigningMethod.EIP712,
      sequence: 10,
      params: [],
    })

    it.each([
      {
        name: 'signs and submits matching steps in sequence',
        actions: [ActionType.SET_REFERRAL, ActionType.SET_REFERRAL],
        events: [
          'sign:fixture-0',
          'submit:fixture-0',
          'sign:fixture-1',
          'submit:fixture-1',
        ],
      },
      {
        name: 'does not sign or submit steps for an empty response',
        actions: [],
        events: [],
      },
      {
        name: 'rejects a response with a different declared setup action',
        actions: [ActionType.SET_REFERRAL, ActionType.APPROVE_BUILDER_FEE],
        events: [],
      },
      {
        name: 'rejects a response with a declared trading action',
        actions: [ActionType.SET_REFERRAL, ActionType.PLACE_ORDER],
        events: [],
      },
    ])('$name and omits automatic steps from setup', async ({
      actions,
      events,
    }) => {
      const steps = actions.map(
        (action, index): Eip712ActionStep => ({
          action,
          typedData: {
            domain: {},
            types: {},
            primaryType: `fixture-${index}`,
            message: {},
          },
        })
      )
      const observed: string[] = []
      const signActions = vi.fn(
        async (_method: SigningMethod, batch: ActionStep[]) => {
          const signed = batch.map((step) => {
            if (!('typedData' in step)) {
              throw new Error('Expected an EIP-712 fixture')
            }
            observed.push(`sign:${step.typedData.primaryType}`)
            return { ...step, signature: '0x00' as const }
          })
          return { signed, executed: [] }
        }
      )
      const venueClient = new PerpsClient({
        providers: [
          {
            ...venueProviderPlugin(),
            accountExists: async () => true,
            getAccount: async () => mockAccount,
            signActions,
          },
        ],
      })

      const visible = {
        ...internalStep(PerpsSigner.USER),
        type: ActionType.APPROVE_BUILDER_FEE,
      }
      const createCalls: ActionType[] = []
      server.use(
        providersHandler(
          [internalStep(PerpsSigner.SDK), visible],
          [{ ...internalStep(PerpsSigner.SDK), type: ActionType.PLACE_ORDER }]
        ),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body.action)
          return HttpResponse.json({
            actions: body.action === ActionType.SET_REFERRAL ? steps : [],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          const ids = body.actions.map((step) =>
            'typedData' in step ? step.typedData.primaryType : ''
          )
          observed.push(`submit:${ids.join(',')}`)
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result).toMatchObject({
        accountExists: true,
        setup: [],
        isReady: true,
      })
      expect(checklistView(result)).toEqual([[visible.type, true]])
      expect(createCalls).toEqual([visible.type, ActionType.SET_REFERRAL])
      expect(signActions).toHaveBeenCalledTimes(events.length / 2)
      expect(observed).toEqual(events)
    })

    it('drains a client-executed SDK non-choice step with no executeAction hop', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            projectConfig: vi.fn(() => []),
            signActions,
          } as unknown as PerpsProviderPlugin,
        ],
      })

      let executeCount = 0
      server.use(
        providersHandler([internalStep(PerpsSigner.SDK)]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCount++
          return HttpResponse.json({ results: [] })
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result).toEqual({
        accountExists: true,
        setup: [],
        isReady: true,
        checklist: [],
      })
      expect(signActions).toHaveBeenCalledOnce()
      expect(executeCount).toBe(0)
    })

    it('never drains an SDK non-choice step the provider config already reports satisfied', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            getAccount: vi.fn(async () => mockAccount),
            projectConfig: vi.fn(() => [
              { type: ActionType.SET_REFERRAL, values: [], satisfied: true },
            ]),
            signActions,
          } as unknown as PerpsProviderPlugin,
        ],
      })

      let createCount = 0
      server.use(
        providersHandler([internalStep(PerpsSigner.SDK)]),
        http.post(`${BASE_URL}/createAction`, () => {
          createCount++
          return HttpResponse.json({ actions: [] })
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result).toEqual({
        accountExists: true,
        setup: [],
        isReady: true,
        checklist: [],
      })
      expect(signActions).not.toHaveBeenCalled()
      expect(createCount).toBe(0)
    })

    it('never blocks setup when an SDK non-choice step fails; the step stays hidden', async () => {
      const signActions = vi.fn(async (): Promise<SignActionsResult> => {
        throw new Error('venue rejected the silent step')
      })
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            projectConfig: vi.fn(() => []),
            signActions,
          } as unknown as PerpsProviderPlugin,
        ],
      })

      server.use(
        providersHandler([internalStep(PerpsSigner.SDK)]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result).toEqual({
        accountExists: true,
        setup: [],
        isReady: true,
        checklist: [],
      })
      expect(signActions).toHaveBeenCalledOnce()
    })

    it('never hides a USER step, even when the provider drains others', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            projectConfig: vi.fn(() => []),
            signActions,
          } as unknown as PerpsProviderPlugin,
        ],
      })

      let executeCount = 0
      server.use(
        providersHandler([internalStep(PerpsSigner.USER)]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [{ action: body.action }],
          } as unknown as CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCount++
          return HttpResponse.json({ results: [] })
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup.map((step) => step.action)).toEqual([
        ActionType.SET_REFERRAL,
      ])
      expect(result.isReady).toBe(false)
      expect(checklistView(result)).toEqual([[ActionType.SET_REFERRAL, false]])
      expect(signActions).not.toHaveBeenCalled()
      expect(executeCount).toBe(0)
    })

    const sequencedStep = (
      type: ActionType,
      sequence: number,
      signer: PerpsSigner
    ) => ({
      type,
      signer,
      relay: ActionRelay.API,
      options: null,
      revoke: null,
      signingMethod: SigningMethod.EIP712,
      sequence,
      params: [],
    })

    const sdkReferralPlugin = (
      signActions: ReturnType<typeof vi.fn>,
      overrides: Record<string, unknown> = {}
    ) =>
      ({
        type: key,
        bind: vi.fn(),
        accountExists: vi.fn(async () => true),
        projectConfig: vi.fn(() => []),
        signActions,
        ...overrides,
      }) as unknown as PerpsProviderPlugin

    it('keeps automatic setup available for the next check after a createAction HTTP error', async () => {
      const action = ActionType.SET_REFERRAL
      const events: string[] = []
      const signActions = vi.fn(
        async (_method: SigningMethod, steps: ActionStep[]) => {
          events.push('sign')
          return {
            signed: steps.map((step) => ({
              ...step,
              signature: '0x00' as const,
            })),
            executed: [],
          }
        }
      )
      const venueClient = new PerpsClient({
        providers: [sdkReferralPlugin(signActions)],
      })
      let rejectCreate = true
      server.use(
        providersHandler([internalStep(PerpsSigner.SDK)]),
        http.post(`${BASE_URL}/createAction`, () => {
          events.push('create')
          if (rejectCreate) {
            return HttpResponse.json(
              {
                code: PerpsErrorCode.ValidationError,
                message: 'Referral action is not available for this account',
                tool: 'lifi',
              },
              { status: 400 }
            )
          }
          return HttpResponse.json({
            actions: [
              {
                action,
                typedData: {
                  domain: {},
                  types: { Referral: [{ name: 'code', type: 'string' }] },
                  primaryType: 'Referral',
                  message: { code: 'fixture' },
                },
              },
            ],
          } satisfies CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, () => {
          events.push('submit')
          return HttpResponse.json({
            results: [{ action, status: UserActionStatus.Submitted }],
          } satisfies ExecuteActionResponse)
        })
      )

      const params = { provider: key, address: userAddress } as const
      const first = await venueClient.checkSetup(params)
      expect(first).toEqual({
        accountExists: true,
        setup: [],
        isReady: true,
        checklist: [],
      })
      expect(events).toEqual(['create'])

      rejectCreate = false
      await expect(venueClient.checkSetup(params)).resolves.toEqual(first)
      expect(events).toEqual(['create', 'create', 'sign', 'submit'])
    })

    it.each([
      { status: UserActionStatus.Indeterminate },
      { status: UserActionStatus.Failed },
    ] as const)('stops draining staged setup steps after $status', async (outcome) => {
      const result: ActionResult = {
        action: ActionType.SET_REFERRAL,
        ...outcome,
        error: 'setup not acknowledged',
      }
      const signedSteps: ActionType[] = []
      const signActions = vi.fn(
        async (_method: SigningMethod, steps: ActionStep[]) => {
          signedSteps.push(...steps.map((step) => step.action))
          return { signed: [], executed: [result] }
        }
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        providers: [sdkReferralPlugin(signActions)],
      })
      let executeCount = 0
      server.use(
        providersHandler([internalStep(PerpsSigner.SDK)]),
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [
              {
                ...mockCreateOrderResponse.actions[0],
                action: ActionType.SET_REFERRAL,
              },
              {
                ...mockCreateOrderResponse.actions[0],
                action: ActionType.SET_REFERRAL,
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/executeAction`, () => {
          executeCount++
          return HttpResponse.json({ results: [] })
        })
      )

      await expect(
        venueClient.checkSetup({ provider: key, address: userAddress })
      ).resolves.toMatchObject({ setup: [], isReady: true })
      expect(signedSteps).toEqual([ActionType.SET_REFERRAL])
      expect(executeCount).toBe(0)
    })

    it('re-reads venue config after an uncertain setup write and does not resend a reconciled step', async () => {
      let satisfied = false
      const events: string[] = []
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({
          signed: [],
          executed: [
            {
              action: ActionType.SET_REFERRAL,
              status: UserActionStatus.Indeterminate,
              error: 'response lost after submission',
            },
          ],
        })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        providers: [
          sdkReferralPlugin(signActions, {
            getAccount: async (): Promise<AccountResponse> => {
              const response = await fetch('https://venue.test/account')
              return response.json()
            },
            projectConfig: (config: AccountResponse['config']) => [
              {
                type: ActionType.SET_REFERRAL,
                values: [],
                satisfied:
                  config.provider === 'hyperliquid' &&
                  config.abstractionMode === 'unifiedAccount',
              },
            ],
          }),
        ],
      })
      server.use(
        providersHandler([internalStep(PerpsSigner.SDK)]),
        http.get('https://venue.test/account', () => {
          events.push('read')
          return HttpResponse.json({
            ...mockAccount,
            config: {
              provider: 'hyperliquid',
              abstractionMode: satisfied ? 'unifiedAccount' : null,
              agents: [],
              dexStates: [],
              pooledCollateral: satisfied,
            },
          } satisfies AccountResponse)
        }),
        http.post(`${BASE_URL}/createAction`, () => {
          events.push('stage')
          return HttpResponse.json({
            actions: [
              {
                ...mockCreateOrderResponse.actions[0],
                action: ActionType.SET_REFERRAL,
              },
            ],
          })
        })
      )

      await venueClient.checkSetup({ provider: key, address: userAddress })
      satisfied = true
      await expect(
        venueClient.checkSetup({ provider: key, address: userAddress })
      ).resolves.toMatchObject({ setup: [], isReady: true })

      expect(events).toEqual(['read', 'stage', 'read'])
      expect(signActions).toHaveBeenCalledTimes(1)
    })

    it('defers an SDK non-choice step while a staged visible step has a lower sequence', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [sdkReferralPlugin(signActions)],
      })

      const createCalls: ActionType[] = []
      server.use(
        providersHandler([
          sequencedStep(ActionType.REGISTER_API_KEY, 10, PerpsSigner.USER),
          sequencedStep(ActionType.SET_REFERRAL, 20, PerpsSigner.SDK),
        ]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body.action)
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup.map((step) => step.action)).toEqual([
        ActionType.REGISTER_API_KEY,
      ])
      expect(result.isReady).toBe(false)
      expect(checklistView(result)).toEqual([
        [ActionType.REGISTER_API_KEY, false],
      ])
      expect(createCalls).toEqual([ActionType.REGISTER_API_KEY])
      expect(signActions).not.toHaveBeenCalled()
    })

    it('drains the SDK non-choice step once the lower-sequence step is satisfied', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          sdkReferralPlugin(signActions, {
            getAccount: vi.fn(async () => mockAccount),
            projectConfig: vi.fn(() => [
              {
                type: ActionType.REGISTER_API_KEY,
                values: [],
                satisfied: true,
              },
            ]),
          }),
        ],
      })

      const createCalls: ActionType[] = []
      server.use(
        providersHandler([
          sequencedStep(ActionType.REGISTER_API_KEY, 10, PerpsSigner.USER),
          sequencedStep(ActionType.SET_REFERRAL, 20, PerpsSigner.SDK),
        ]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body.action)
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup).toEqual([])
      expect(result.isReady).toBe(true)
      expect(checklistView(result)).toEqual([
        [ActionType.REGISTER_API_KEY, true],
      ])
      expect(createCalls).toEqual([ActionType.SET_REFERRAL])
      expect(signActions).toHaveBeenCalledOnce()
    })

    it('drains the SDK non-choice step when the lower-sequence visible step stages nothing', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [sdkReferralPlugin(signActions)],
      })

      server.use(
        providersHandler([
          sequencedStep(ActionType.REGISTER_API_KEY, 10, PerpsSigner.USER),
          sequencedStep(ActionType.SET_REFERRAL, 20, PerpsSigner.SDK),
        ]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions:
              body.action === ActionType.REGISTER_API_KEY
                ? []
                : [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup).toEqual([])
      expect(result.isReady).toBe(true)
      expect(checklistView(result)).toEqual([
        [ActionType.REGISTER_API_KEY, true],
      ])
      expect(signActions).toHaveBeenCalledOnce()
    })

    it('omits a conditional step that stages nothing from the checklist and drains past it', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          sdkReferralPlugin(signActions, {
            conditionalSetupActions: [ActionType.REVOKE_AGENT],
          }),
        ],
      })

      server.use(
        providersHandler([
          sequencedStep(ActionType.REVOKE_AGENT, 5, PerpsSigner.USER),
          sequencedStep(ActionType.SET_REFERRAL, 15, PerpsSigner.SDK),
        ]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions:
              body.action === ActionType.REVOKE_AGENT
                ? []
                : [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup).toEqual([])
      expect(result.isReady).toBe(true)
      expect(checklistView(result)).toEqual([])
      expect(signActions).toHaveBeenCalledOnce()
    })

    it('keeps a staged conditional step on the checklist', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          sdkReferralPlugin(signActions, {
            conditionalSetupActions: [ActionType.REVOKE_AGENT],
          }),
        ],
      })

      server.use(
        providersHandler([
          sequencedStep(ActionType.REVOKE_AGENT, 5, PerpsSigner.USER),
        ]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup.map((step) => step.action)).toEqual([
        ActionType.REVOKE_AGENT,
      ])
      expect(result.isReady).toBe(false)
      expect(checklistView(result)).toEqual([[ActionType.REVOKE_AGENT, false]])
    })

    it('defers the SDK non-choice step while a staged conditional step has a lower sequence', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          sdkReferralPlugin(signActions, {
            conditionalSetupActions: [ActionType.REVOKE_AGENT],
          }),
        ],
      })

      const createCalls: ActionType[] = []
      server.use(
        providersHandler([
          sequencedStep(ActionType.REVOKE_AGENT, 5, PerpsSigner.USER),
          sequencedStep(ActionType.SET_REFERRAL, 15, PerpsSigner.SDK),
        ]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body.action)
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup.map((step) => step.action)).toEqual([
        ActionType.REVOKE_AGENT,
      ])
      expect(result.isReady).toBe(false)
      expect(checklistView(result)).toEqual([[ActionType.REVOKE_AGENT, false]])
      expect(createCalls).toEqual([ActionType.REVOKE_AGENT])
      expect(signActions).not.toHaveBeenCalled()
    })

    it('defers a sequence-less SDK non-choice step while a sequence-less visible step is staged', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [sdkReferralPlugin(signActions)],
      })

      const unsequencedStep = (type: ActionType, signer: PerpsSigner) => ({
        type,
        signer,
        relay: ActionRelay.API,
        options: null,
        revoke: null,
        signingMethod: SigningMethod.EIP712,
        params: [],
      })
      server.use(
        providersHandler([
          unsequencedStep(ActionType.REGISTER_API_KEY, PerpsSigner.USER),
          unsequencedStep(ActionType.SET_REFERRAL, PerpsSigner.SDK),
        ]),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup.map((step) => step.action)).toEqual([
        ActionType.REGISTER_API_KEY,
      ])
      expect(checklistView(result)).toEqual([
        [ActionType.REGISTER_API_KEY, false],
      ])
      expect(signActions).not.toHaveBeenCalled()
    })
  })

  // ---------------------------------------------------------------------------
  // checkSetup — a choice step is shown and never staged or executed, whatever
  // its signer or default. The user executes the option they pick.
  // ---------------------------------------------------------------------------

  describe('checkSetup — choice setup steps', () => {
    const BASE_URL = DEFAULT_API_URL
    const key = 'venue'

    const simpleOption = {
      title: 'Simple',
      type: ActionType.ACCOUNT_MODE,
      params: { mode: 'simple' },
    }
    const unifiedOption = {
      title: 'Unified',
      type: ActionType.ACCOUNT_MODE,
      params: { mode: 'unified' },
    }

    const choiceStep = (
      withDefault: boolean,
      signer: PerpsSigner = PerpsSigner.SDK
    ) => ({
      type: ActionType.ACCOUNT_MODE,
      signer,
      relay: ActionRelay.API,
      signingMethod: SigningMethod.EIP712,
      sequence: 10,
      params: [],
      options: [
        simpleOption,
        withDefault ? { ...unifiedOption, default: true } : unifiedOption,
      ],
      revoke: null,
    })

    const providersHandler = (setup: unknown[]) =>
      http.get(`${BASE_URL}/providers`, () =>
        HttpResponse.json({
          providers: [
            {
              key,
              name: 'Venue',
              logoURI: 'https://example.com/venue.png',
              signingMethod: SigningMethod.EIP712,
              active: true,
              setup,
              actions: [],
              categories: [],
            },
          ],
        })
      )

    const venueClientFor = (
      setting: { satisfied: boolean; mode?: string },
      signActions: ReturnType<typeof vi.fn>,
      overrides: Record<string, unknown> = {}
    ) =>
      new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            getAccount: vi.fn(async () => mockAccount),
            projectConfig: vi.fn(() => [
              {
                type: ActionType.ACCOUNT_MODE,
                values:
                  setting.mode === undefined
                    ? []
                    : [{ name: 'mode', value: setting.mode }],
                satisfied: setting.satisfied,
              },
            ]),
            signActions,
            ...overrides,
          } as unknown as PerpsProviderPlugin,
        ],
      })

    const recordCreateCalls = (): CreateActionRequest[] => {
      const createCalls: CreateActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body)
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )
      return createCalls
    }

    it('shows an unsatisfied SDK choice with a default, and neither stages nor executes it', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = venueClientFor({ satisfied: false }, signActions)

      server.use(providersHandler([choiceStep(true)]))
      const createCalls = recordCreateCalls()

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup).toEqual([])
      expect(result.isReady).toBe(false)
      expect(checklistView(result)).toEqual([[ActionType.ACCOUNT_MODE, false]])
      expect(createCalls).toEqual([])
      expect(signActions).not.toHaveBeenCalled()
    })

    it('keeps isReady false while a choice is unsatisfied, and reports ready once it is satisfied', async () => {
      const setting: { satisfied: boolean; mode?: string } = {
        satisfied: false,
      }
      const venueClient = venueClientFor(
        setting,
        vi.fn(async () => [])
      )
      server.use(providersHandler([choiceStep(true)]))
      recordCreateCalls()

      const before = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })
      setting.satisfied = true
      setting.mode = 'simple'
      const after = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect([before.setup, before.isReady]).toEqual([[], false])
      expect([after.setup, after.isReady]).toEqual([[], true])
    })

    it('reports the choice satisfied on the next checkSetup once the user executes its default option', async () => {
      const venue: { satisfied: boolean; mode?: string } = { satisfied: false }
      const signActions = vi.fn(
        async (
          _method: SigningMethod,
          steps: ActionStep[]
        ): Promise<SignActionsResult> => ({
          signed: steps.map(
            (step) =>
              ({
                action: step.action,
                wasmSignParams: {},
              }) as unknown as SignedActionStep
          ),
          executed: [],
        })
      )
      const venueClient = venueClientFor(venue, signActions)
      const recommended: SetupOption = { ...unifiedOption, default: true }
      server.use(providersHandler([choiceStep(true)]))
      const createCalls = recordCreateCalls()
      // The venue applies the mode the backend staged once the step executes.
      server.use(
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          const staged = createCalls.at(-1)
          if (staged?.action === ActionType.ACCOUNT_MODE) {
            venue.mode = staged.params.mode
            venue.satisfied = true
          }
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )

      const before = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })
      expect(before.checklist[0].descriptor.options).toContainEqual(recommended)
      expect(before.isReady).toBe(false)
      expect(createCalls).toEqual([])

      await venueClient.executeProviderOption({
        provider: key,
        address: userAddress,
        option: recommended,
      })
      const after = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(createCalls.map((call) => call.params)).toEqual([
        { mode: 'unified' },
      ])
      expect(checklistView(after)).toEqual([[ActionType.ACCOUNT_MODE, true]])
      expect(after.checklist[0].selected).toEqual(recommended)
      expect(after.isReady).toBe(true)
    })

    it('shows but never executes a USER choice, even with a default', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = venueClientFor({ satisfied: false }, signActions)

      server.use(providersHandler([choiceStep(true, PerpsSigner.USER)]))
      const createCalls = recordCreateCalls()

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup).toEqual([])
      expect(result.isReady).toBe(false)
      expect(checklistView(result)).toEqual([[ActionType.ACCOUNT_MODE, false]])
      expect(createCalls).toEqual([])
      expect(signActions).not.toHaveBeenCalled()
    })

    it('shows an unsatisfied choice that marks no default, and neither stages nor executes it', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = venueClientFor({ satisfied: false }, signActions)

      server.use(providersHandler([choiceStep(false)]))
      const createCalls = recordCreateCalls()

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup).toEqual([])
      expect(result.isReady).toBe(false)
      expect(checklistView(result)).toEqual([[ActionType.ACCOUNT_MODE, false]])
      expect(createCalls).toEqual([])
      expect(signActions).not.toHaveBeenCalled()
    })

    it('keeps a conditional choice visible because choices cannot stage applicability', async () => {
      const venueClient = venueClientFor(
        { satisfied: false },
        vi.fn(async () => []),
        { conditionalSetupActions: [ActionType.ACCOUNT_MODE] }
      )
      server.use(providersHandler([choiceStep(false)]))
      recordCreateCalls()

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(checklistView(result)).toEqual([[ActionType.ACCOUNT_MODE, false]])
      expect(result.isReady).toBe(false)
    })

    it('never touches a satisfied choice', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = venueClientFor(
        { satisfied: true, mode: 'simple' },
        signActions
      )

      server.use(providersHandler([choiceStep(true)]))
      const createCalls = recordCreateCalls()

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.setup).toEqual([])
      expect(result.isReady).toBe(true)
      expect(checklistView(result)).toEqual([[ActionType.ACCOUNT_MODE, true]])
      expect(createCalls).toEqual([])
      expect(signActions).not.toHaveBeenCalled()
    })

    it('resolves `selected` to the option whose bound params match the projection', async () => {
      const venueClient = venueClientFor(
        { satisfied: true, mode: 'simple' },
        vi.fn(async () => [])
      )
      server.use(providersHandler([choiceStep(true)]))

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.checklist[0].selected).toEqual(simpleOption)
    })

    it('resolves `selected` to null when no option matches the projection', async () => {
      const venueClient = venueClientFor(
        { satisfied: false, mode: 'portfolio' },
        vi.fn(async () => [])
      )
      server.use(providersHandler([choiceStep(false)]))
      recordCreateCalls()

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.checklist[0].selected).toBeNull()
    })

    it('resolves `selected` to null on a non-choice step', async () => {
      const venueClient = venueClientFor(
        { satisfied: false },
        vi.fn(async () => [])
      )
      server.use(
        providersHandler([
          {
            ...choiceStep(false, PerpsSigner.USER),
            type: ActionType.APPROVE_BUILDER_FEE,
            options: null,
          },
        ])
      )
      recordCreateCalls()

      const result = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(result.checklist.map((item) => item.selected)).toEqual([null])
    })

    const plusOption = {
      title: 'Plus',
      type: ActionType.ACCOUNT_TYPE,
      params: { tier: 'plus' },
      default: true as const,
    }
    const tierStep = {
      type: ActionType.ACCOUNT_TYPE,
      signer: PerpsSigner.SDK,
      relay: ActionRelay.CLIENT,
      signingMethod: SigningMethod.WASM_BLOB,
      sequence: 25,
      params: [],
      options: [
        plusOption,
        {
          title: 'Premium',
          type: ActionType.ACCOUNT_TYPE,
          params: { tier: 'premium' },
        },
      ],
      revoke: null,
    }
    const hlModeStep = {
      ...choiceStep(false, PerpsSigner.USER),
      options: [
        {
          title: 'Manual',
          type: ActionType.ACCOUNT_MODE,
          params: { mode: 'disabled' },
        },
        {
          title: 'Unified account',
          type: ActionType.ACCOUNT_MODE,
          params: { mode: 'unifiedAccount' },
        },
      ],
    }
    const builderFeeStep = {
      ...choiceStep(false, PerpsSigner.USER),
      type: ActionType.APPROVE_BUILDER_FEE,
      options: null,
    }

    it.each([
      {
        name: 'a Lighter tier no option binds',
        step: tierStep,
        setting: { name: 'tier', value: 'standard', satisfied: false },
        expected: {
          currentValue: 'standard',
          selected: null,
          satisfied: false,
        },
      },
      {
        name: 'a Lighter tier an option binds',
        step: tierStep,
        setting: { name: 'tier', value: 'plus', satisfied: true },
        expected: {
          currentValue: 'plus',
          selected: plusOption,
          satisfied: true,
        },
      },
      {
        name: 'a Hyperliquid mode no option binds',
        step: hlModeStep,
        setting: { name: 'mode', value: 'dexAbstraction', satisfied: false },
        expected: {
          currentValue: 'dexAbstraction',
          selected: null,
          satisfied: false,
        },
      },
      {
        name: 'an unreadable tier',
        step: tierStep,
        setting: { name: 'tier', value: null, satisfied: false },
        expected: { currentValue: null, selected: null, satisfied: false },
      },
      {
        name: 'a non-choice step, even when its projection carries a value',
        step: builderFeeStep,
        setting: { name: 'mode', value: 'unifiedAccount', satisfied: false },
        expected: { currentValue: null, selected: null, satisfied: false },
      },
    ])('reports currentValue for $name', async ({
      step,
      setting,
      expected,
    }) => {
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            getAccount: vi.fn(async () => mockAccount),
            projectConfig: vi.fn(() => [
              {
                type: step.type,
                values: [{ name: setting.name, value: setting.value }],
                satisfied: setting.satisfied,
              },
            ]),
            signActions: vi.fn(async () => []),
          } as unknown as PerpsProviderPlugin,
        ],
      })
      server.use(providersHandler([step]))
      recordCreateCalls()

      const { checklist } = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })

      expect(checklist).toHaveLength(1)
      expect({
        currentValue: checklist[0].currentValue,
        selected: checklist[0].selected,
        satisfied: checklist[0].satisfied,
      }).toEqual(expected)
    })
  })

  describe('provider metadata — setup contract validation', () => {
    const BASE_URL = DEFAULT_API_URL
    const key = 'venue'

    const validStep = {
      type: ActionType.APPROVE_BUILDER_FEE,
      signer: PerpsSigner.USER,
      relay: ActionRelay.API,
      signingMethod: SigningMethod.EIP712,
      sequence: 10,
      params: [],
      options: null,
      revoke: null,
    }

    const venueWith = (setup: unknown[], actions: unknown[] = []) => {
      let createCount = 0
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [
              {
                key,
                name: 'Venue',
                logoURI: 'https://example.com/venue.png',
                signingMethod: SigningMethod.EIP712,
                active: true,
                setup,
                actions,
                categories: [],
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/createAction`, () => {
          createCount++
          return HttpResponse.json({ actions: [] })
        })
      )
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            getAccount: vi.fn(async () => mockAccount),
            projectConfig: vi.fn(() => []),
            signActions: vi.fn(async () => []),
          } as unknown as PerpsProviderPlugin,
        ],
      })
      return { client, createCount: () => createCount }
    }

    const withoutKey = (field: string) =>
      Object.fromEntries(
        Object.entries(validStep).filter(([name]) => name !== field)
      )

    it.each([
      ['a missing signer', withoutKey('signer'), /declares no known signer/],
      [
        'the retired signers array',
        { ...withoutKey('signer'), signers: [PerpsSigner.USER] },
        /declares no known signer/,
      ],
      [
        'an unknown signer',
        { ...validStep, signer: 'ROBOT' },
        /declares no known signer/,
      ],
      ['a missing relay', withoutKey('relay'), /declares no known relay/],
      [
        'an unknown relay',
        { ...validStep, relay: 'CARRIER_PIGEON' },
        /declares no known relay/,
      ],
      ['a missing options field', withoutKey('options'), /declares no options/],
      [
        'an empty options list',
        { ...validStep, type: ActionType.ACCOUNT_MODE, options: [] },
        /declares an empty options list/,
      ],
      ['a missing revoke field', withoutKey('revoke'), /declares no revoke/],
      [
        'a revoke that Provider.actions does not declare',
        { ...validStep, revoke: ActionType.REVOKE_BUILDER_FEE },
        new RegExp(
          `revokes with '${ActionType.REVOKE_BUILDER_FEE}', which Provider.actions does not declare`
        ),
      ],
      [
        'more than one default option',
        {
          ...validStep,
          type: ActionType.ACCOUNT_MODE,
          options: [
            {
              title: 'Simple',
              type: ActionType.ACCOUNT_MODE,
              params: { mode: 'simple' },
              default: true,
            },
            {
              title: 'Unified',
              type: ActionType.ACCOUNT_MODE,
              params: { mode: 'unified' },
              default: true,
            },
          ],
        },
        /marks more than one option default/,
      ],
    ])('rejects a setup step with %s instead of reporting the account ready', async (_case, step, message) => {
      const { client, createCount } = venueWith([step])

      await expect(
        client.checkSetup({ provider: key, address: userAddress })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringMatching(message),
      })
      expect(createCount()).toBe(0)
    })

    it('rejects an action descriptor with no relay', async () => {
      const { client } = venueWith(
        [],
        [
          {
            type: ActionType.PLACE_ORDER,
            signer: PerpsSigner.SDK,
            signingMethod: SigningMethod.EIP712,
            params: [],
          },
        ]
      )

      await expect(
        client.checkSetup({ provider: key, address: userAddress })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringMatching(
          new RegExp(`'${ActionType.PLACE_ORDER}' declares no known relay`)
        ),
      })
    })

    it('accepts a revoke that Provider.actions declares', async () => {
      const { client } = venueWith(
        [{ ...validStep, revoke: ActionType.REVOKE_BUILDER_FEE }],
        [
          {
            type: ActionType.REVOKE_BUILDER_FEE,
            signer: PerpsSigner.USER,
            relay: ActionRelay.API,
            signingMethod: SigningMethod.EIP712,
            params: [],
          },
        ]
      )

      await expect(
        client.checkSetup({ provider: key, address: userAddress })
      ).resolves.toMatchObject({ accountExists: true })
    })
  })

  // ---------------------------------------------------------------------------
  // executeProviderSetupAction — a step whose predecessor is unsatisfied is
  // rejected before any signature is requested.
  // ---------------------------------------------------------------------------

  describe('executeProviderSetupAction — sequence gating', () => {
    const BASE_URL = DEFAULT_API_URL
    const key = 'venue'

    const approvalStep = (type: ActionType, sequence: number): SetupAction => ({
      type,
      signer: PerpsSigner.USER,
      relay: ActionRelay.API,
      signingMethod: SigningMethod.EIP712,
      sequence,
      params: [],
      options: null,
      revoke: null,
    })

    it('rejects from the original checklist without staging the blocker again', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({ signed: [], executed: [] })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            getAccount: vi.fn(async () => mockAccount),
            projectConfig: vi.fn(() => []),
            signActions,
          } as unknown as PerpsProviderPlugin,
        ],
      })

      let createCount = 0
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [
              {
                key,
                name: 'Venue',
                logoURI: 'https://example.com/venue.png',
                signingMethod: SigningMethod.EIP712,
                active: true,
                setup: [
                  approvalStep(ActionType.REGISTER_API_KEY, 10),
                  approvalStep(ActionType.SET_REFERRAL, 20),
                ],
                actions: [],
                categories: [],
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          createCount++
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [{ action: body.action, wasmSignParams: {} }],
          } as unknown as CreateActionResponse)
        })
      )

      const setup = await venueClient.checkSetup({
        provider: key,
        address: userAddress,
      })
      const step = setup.setup.find(
        ({ action }) => action === ActionType.SET_REFERRAL
      )
      expect(step).toBeDefined()
      createCount = 0

      await expect(
        venueClient.executeProviderSetupAction({
          provider: key,
          address: userAddress,
          step: step!,
          checklist: setup.checklist,
        })
      ).rejects.toThrow(
        /is blocked: 'registerApiKey' runs first and is not satisfied/
      )
      expect(createCount).toBe(0)
      expect(signActions).not.toHaveBeenCalled()
    })

    it('runs the lowest-sequence step with nothing before it', async () => {
      const signActions = vi.fn(
        async (): Promise<SignActionsResult> => ({
          signed: [
            {
              action: ActionType.REGISTER_API_KEY,
              wasmSignParams: {},
            } as unknown as SignedActionStep,
          ],
          executed: [],
        })
      )
      const venueClient = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            projectConfig: vi.fn(() => []),
            signActions,
          } as unknown as PerpsProviderPlugin,
        ],
      })

      let createCount = 0
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [
              {
                key,
                name: 'Venue',
                logoURI: 'https://example.com/venue.png',
                signingMethod: SigningMethod.EIP712,
                active: true,
                setup: [
                  approvalStep(ActionType.REGISTER_API_KEY, 10),
                  approvalStep(ActionType.SET_REFERRAL, 20),
                ],
                actions: [],
                categories: [],
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/createAction`, () => {
          createCount++
          return HttpResponse.json({ actions: [] })
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )

      await expect(
        venueClient.executeProviderSetupAction({
          provider: key,
          address: userAddress,
          step: { action: ActionType.REGISTER_API_KEY } as ActionStep,
          checklist: [],
        })
      ).resolves.toEqual({
        results: [
          {
            action: ActionType.REGISTER_API_KEY,
            status: UserActionStatus.Submitted,
          },
        ],
      })
      expect(createCount).toBe(0)
      expect(signActions).toHaveBeenCalledOnce()
    })

    const tierChoice = (withDefault: boolean): SetupAction => ({
      type: ActionType.ACCOUNT_TYPE,
      signer: PerpsSigner.SDK,
      relay: ActionRelay.CLIENT,
      signingMethod: SigningMethod.WASM_BLOB,
      sequence: 20,
      params: [],
      options: [
        {
          title: 'Premium',
          type: ActionType.ACCOUNT_TYPE,
          params: { tier: 'premium' },
          ...(withDefault ? { default: true as const } : {}),
        },
      ],
      revoke: null,
    })

    // `satisfied` is the plugin projection; `staged` names the approvals the
    // backend still stages. ACCOUNT_TYPE executes client-side during signing.
    const gatedVenue = (options: {
      setup: SetupAction[]
      satisfied: Set<ActionType>
      staged: Set<ActionType>
    }) => {
      const { setup, satisfied, staged } = options
      const createCalls: CreateActionRequest[] = []
      const executed: ActionType[] = []
      server.use(
        http.get(`${BASE_URL}/providers`, () =>
          HttpResponse.json({
            providers: [
              {
                key,
                name: 'Venue',
                logoURI: 'https://example.com/venue.png',
                signingMethod: SigningMethod.EIP712,
                active: true,
                setup,
                actions: [],
                categories: [],
              },
            ],
          })
        ),
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          createCalls.push(body)
          const stages =
            staged.has(body.action) || body.action === ActionType.ACCOUNT_TYPE
          return HttpResponse.json({
            actions: stages
              ? [{ action: body.action, wasmSignParams: {} }]
              : [],
          } as unknown as CreateActionResponse)
        }),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          executed.push(body.action)
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )
      const signActions = vi.fn(
        async (
          _method: SigningMethod,
          steps: ActionStep[]
        ): Promise<SignActionsResult> => {
          if (steps[0]?.action === ActionType.ACCOUNT_TYPE) {
            satisfied.add(ActionType.ACCOUNT_TYPE)
            return {
              signed: [],
              executed: [
                {
                  action: ActionType.ACCOUNT_TYPE,
                  status: UserActionStatus.Accepted,
                },
              ],
            }
          }
          return {
            signed: steps.map(
              (step) =>
                ({
                  action: step.action,
                  wasmSignParams: {},
                }) as unknown as SignedActionStep
            ),
            executed: [],
          }
        }
      )
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [
          {
            type: key,
            bind: vi.fn(),
            accountExists: vi.fn(async () => true),
            getAccount: vi.fn(async () => mockAccount),
            projectConfig: vi.fn(() =>
              setup.map((descriptor) => ({
                type: descriptor.type,
                values: [],
                satisfied: satisfied.has(descriptor.type),
              }))
            ),
            signActions,
          } as unknown as PerpsProviderPlugin,
        ],
      })
      const checklist = setup
        .filter(
          (descriptor) =>
            descriptor.options !== null ||
            descriptor.signer === PerpsSigner.USER
        )
        .map((descriptor) => ({
          descriptor,
          satisfied:
            satisfied.has(descriptor.type) ||
            (descriptor.options === null && !staged.has(descriptor.type)),
          selected: null,
          currentValue: null,
        }))
      const run = (action: ActionType) =>
        client.executeProviderSetupAction({
          provider: key,
          address: userAddress,
          step: { action } as ActionStep,
          checklist,
        })
      return { run, createCalls, executed, signActions }
    }

    it('rejects behind an unsatisfied SDK choice with a default, naming it, and executes nothing', async () => {
      const { run, createCalls, executed, signActions } = gatedVenue({
        setup: [
          approvalStep(ActionType.REGISTER_API_KEY, 10),
          tierChoice(true),
          approvalStep(ActionType.APPROVE_INTEGRATOR, 30),
        ],
        satisfied: new Set([ActionType.REGISTER_API_KEY]),
        staged: new Set([ActionType.APPROVE_INTEGRATOR]),
      })

      await expect(run(ActionType.APPROVE_INTEGRATOR)).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining(
          `is blocked: '${ActionType.ACCOUNT_TYPE}' runs first and is not satisfied`
        ),
      })
      expect(createCalls).toEqual([])
      expect(signActions).not.toHaveBeenCalled()
      expect(executed).toEqual([])
    })

    it('rejects, naming the choice, when an earlier choice marks no default', async () => {
      const { run, createCalls, signActions } = gatedVenue({
        setup: [
          tierChoice(false),
          approvalStep(ActionType.APPROVE_INTEGRATOR, 30),
        ],
        satisfied: new Set(),
        staged: new Set([ActionType.APPROVE_INTEGRATOR]),
      })

      await expect(run(ActionType.APPROVE_INTEGRATOR)).rejects.toThrow(
        `is blocked: '${ActionType.ACCOUNT_TYPE}' runs first and is not satisfied`
      )
      expect(createCalls).toEqual([])
      expect(signActions).not.toHaveBeenCalled()
    })

    it('does not block on an earlier USER step the provider stages nothing for', async () => {
      const { run, executed } = gatedVenue({
        setup: [
          approvalStep(ActionType.REGISTER_API_KEY, 10),
          approvalStep(ActionType.SET_REFERRAL, 20),
        ],
        satisfied: new Set(),
        staged: new Set([ActionType.SET_REFERRAL]),
      })

      await expect(run(ActionType.SET_REFERRAL)).resolves.toEqual({
        results: [
          {
            action: ActionType.SET_REFERRAL,
            status: UserActionStatus.Submitted,
          },
        ],
      })
      expect(executed).toEqual([ActionType.SET_REFERRAL])
    })

    it('never blocks on an earlier SDK non-choice step', async () => {
      const { run, createCalls, executed } = gatedVenue({
        setup: [
          {
            ...approvalStep(ActionType.SET_REFERRAL, 10),
            signer: PerpsSigner.SDK,
          },
          approvalStep(ActionType.APPROVE_INTEGRATOR, 20),
        ],
        satisfied: new Set(),
        staged: new Set([
          ActionType.SET_REFERRAL,
          ActionType.APPROVE_INTEGRATOR,
        ]),
      })

      await expect(run(ActionType.APPROVE_INTEGRATOR)).resolves.toEqual({
        results: [
          {
            action: ActionType.APPROVE_INTEGRATOR,
            status: UserActionStatus.Submitted,
          },
        ],
      })
      expect(createCalls).toEqual([])
      expect(executed).toEqual([ActionType.APPROVE_INTEGRATOR])
    })

    it('does not block on, or stage, an earlier step the projection reports satisfied', async () => {
      const { run, createCalls, executed } = gatedVenue({
        setup: [
          approvalStep(ActionType.REGISTER_API_KEY, 10),
          approvalStep(ActionType.APPROVE_INTEGRATOR, 20),
        ],
        satisfied: new Set([ActionType.REGISTER_API_KEY]),
        staged: new Set([ActionType.REGISTER_API_KEY]),
      })

      await expect(run(ActionType.APPROVE_INTEGRATOR)).resolves.toEqual({
        results: [
          {
            action: ActionType.APPROVE_INTEGRATOR,
            status: UserActionStatus.Submitted,
          },
        ],
      })
      expect(createCalls).toEqual([])
      expect(executed).toEqual([ActionType.APPROVE_INTEGRATOR])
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

  describe('switchChain — SDK-owned wallet chain switching', () => {
    const BASE_URL = DEFAULT_API_URL
    const account = privateKeyToAccount(`0x${'33'.repeat(32)}` as Hex)
    const ARBITRUM = 42161

    // Wallet backed by a viem `custom` transport answering eth_chainId +
    // eth_signTypedData_v4, so viem's real `getChainId` runs against the mock.
    // The returned `request` spy lets a test assert which RPCs were issued.
    function walletOnChain(chainId: number) {
      const request = vi.fn(async ({ method }: { method: string }) => {
        if (method === 'eth_chainId') {
          return `0x${chainId.toString(16)}`
        }
        if (method === 'eth_signTypedData_v4') {
          return `0x${'ab'.repeat(65)}`
        }
        throw new Error(`unexpected RPC: ${method}`)
      })
      const wallet = createWalletClient({
        account,
        transport: custom({ request: request as any }),
      })
      return { wallet, request }
    }

    // /createAction returns a USER-signed EIP-712 step for `chainId` (omit to
    // stage a step with no domain.chainId); /executeAction echoes success and
    // is captured.
    function stageUserEip712Action(chainId?: number) {
      const executeCalls: ExecuteActionRequest[] = []
      server.use(
        http.post(`${BASE_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          return HttpResponse.json({
            actions: [
              {
                action: body.action,
                typedData: {
                  domain: chainId === undefined ? { name: 'HL' } : { chainId },
                  types: { X: [{ name: 'x', type: 'uint256' }] },
                  primaryType: 'X',
                  message: { x: 0 },
                },
              },
            ],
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
      return executeCalls
    }

    function newClient() {
      return new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [createTestAgentProvider({ type: 'hyperliquid' })],
      })
    }

    const withdrawal = { destination: account.address, amount: '10' }

    it('switches a json-rpc wallet once and leaves sdkClient.userWallet unmutated', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await client.withdraw({
        provider: 'hyperliquid',
        address: account.address,
        withdrawal,
      })

      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
      // The switch is transient — the configured wallet is untouched.
      expect(client.client.userWallet).toBe(wallet)
    })

    it('takes the fast path without calling the hook when already on target', async () => {
      const { wallet } = walletOnChain(ARBITRUM)
      const hook = vi.fn()

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await client.withdraw({
        provider: 'hyperliquid',
        address: account.address,
        withdrawal,
      })

      expect(hook).not.toHaveBeenCalled()
    })

    it('does not probe the chain or throw for a wrong-chain wallet with no hook', async () => {
      const { wallet, request } = walletOnChain(1)

      const client = newClient()
      client.setUserWallet(wallet)
      stageUserEip712Action(ARBITRUM)

      await expect(
        client.withdraw({
          provider: 'hyperliquid',
          address: account.address,
          withdrawal,
        })
      ).resolves.toBeDefined()

      const probed = request.mock.calls.some(
        ([{ method }]) => method === 'eth_chainId'
      )
      expect(probed).toBe(false)
    })

    it('throws SDKError when the hook resolves to undefined', async () => {
      const { wallet } = walletOnChain(1)
      const hook = vi.fn(async () => undefined)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await expect(
        client.withdraw({
          provider: 'hyperliquid',
          address: account.address,
          withdrawal,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    })

    it('throws SDKError when the hook returns a client on the wrong chain', async () => {
      const { wallet } = walletOnChain(1)
      const stillWrong = walletOnChain(10)
      const hook = vi.fn(async () => stillWrong.wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await expect(
        client.withdraw({
          provider: 'hyperliquid',
          address: account.address,
          withdrawal,
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    })

    it('does not call the hook for an AGENT-signed batch', async () => {
      const { wallet } = walletOnChain(1)
      const hook = vi.fn(async () => wallet)
      const agentProvider = createTestAgentProvider({ type: 'hyperliquid' })
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [agentProvider],
      })
      await agentProvider.createAgent(account.address)
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)

      await client.placeOrder({
        address: account.address,
        provider: 'hyperliquid',
        market: MARKET,
        side: 'BUY' as any,
        type: 'MARKET' as any,
        size: '0.1',
        price: '95000.00',
      })

      expect(hook).not.toHaveBeenCalled()
    })

    it('switches per descriptor group so a USER-signed group gets its own chain', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)
      const agentProvider = createTestAgentProvider({ type: 'hyperliquid' })
      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [agentProvider],
      })
      await agentProvider.createAgent(account.address)
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)

      server.use(
        http.post(`${BASE_URL}/createAction`, () =>
          HttpResponse.json({
            actions: [
              {
                action: ActionType.APPROVE_BUILDER_FEE,
                typedData: {
                  domain: { chainId: ARBITRUM },
                  types: { X: [{ name: 'x', type: 'uint256' }] },
                  primaryType: 'X',
                  message: { x: 0 },
                },
              },
              {
                action: ActionType.PLACE_ORDER,
                typedData: {
                  domain: { chainId: 1337 },
                  types: { X: [{ name: 'x', type: 'uint256' }] },
                  primaryType: 'X',
                  message: { x: 0 },
                },
              },
            ],
          } satisfies CreateActionResponse)
        ),
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json({
            results: body.actions.map((step) => ({
              action: step.action,
              status: UserActionStatus.Submitted,
            })),
          } satisfies ExecuteActionResponse)
        })
      )

      await client.placeOrder({
        address: account.address,
        provider: 'hyperliquid',
        market: MARKET,
        side: OrderSide.BUY,
        type: OrderType.MARKET,
        size: '0.1',
        price: '95000.00',
      })

      // Only the USER-signed group carries a chain target; the SDK-signed
      // PLACE_ORDER group signs with the agent keypair and asks for none.
      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
    })

    it('does not call the hook when the batch carries no domain.chainId', async () => {
      const { wallet } = walletOnChain(1)
      const hook = vi.fn(async () => wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action()

      await client.withdraw({
        provider: 'hyperliquid',
        address: account.address,
        withdrawal,
      })

      expect(hook).not.toHaveBeenCalled()
    })

    it('wires the hook via the constructor option too', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)

      const client = new PerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [createTestAgentProvider({ type: 'hyperliquid' })],
        switchChain: hook,
      })
      client.setUserWallet(wallet)
      stageUserEip712Action(ARBITRUM)

      await client.withdraw({
        provider: 'hyperliquid',
        address: account.address,
        withdrawal,
      })

      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
    })

    it('triggers the switch through sendAsset', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      stageUserEip712Action(ARBITRUM)

      await client.sendAsset({
        provider: 'hyperliquid',
        address: account.address,
        collateral: 'USDC',
        sourceDex: 'a',
        destinationDex: 'b',
        amount: '5',
      })

      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
    })

    it('triggers the switch through executeProviderSetupAction', async () => {
      const { wallet } = walletOnChain(1)
      const switched = walletOnChain(ARBITRUM)
      const hook = vi.fn(async () => switched.wallet)

      const client = newClient()
      client.setUserWallet(wallet)
      client.setSwitchChain(hook)
      server.use(
        http.post(`${BASE_URL}/executeAction`, async ({ request }) => {
          const body = (await request.json()) as ExecuteActionRequest
          return HttpResponse.json({
            results: [
              { action: body.action, status: UserActionStatus.Submitted },
            ],
          } satisfies ExecuteActionResponse)
        })
      )

      await client.executeProviderSetupAction({
        provider: 'hyperliquid',
        address: account.address,
        step: {
          action: ActionType.APPROVE_AGENT,
          typedData: {
            domain: { name: 'HL', chainId: ARBITRUM },
            types: { X: [{ name: 'x', type: 'uint256' }] },
            primaryType: 'X',
            message: { x: 0 },
          },
        },
        checklist: [],
      })

      expect(hook).toHaveBeenCalledOnce()
      expect(hook).toHaveBeenCalledWith(ARBITRUM)
    })
  })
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
