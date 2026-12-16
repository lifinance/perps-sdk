import {
  type AccountResponse,
  ActionRelay,
  type ActionResult,
  type ActionStep,
  ActionType,
  type CreateActionRequest,
  type CreateActionResponse,
  type Eip712SignedActionStep,
  type ExecuteActionRequest,
  type ExecuteActionResponse,
  PerpsErrorCode,
  PerpsSigner,
  type SetupAction,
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
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTestAgentProvider,
  type TestAgentProvider,
} from '../../test/agentProvider.js'
import {
  mockAccount,
  mockCreateOrderResponse,
  server,
} from '../../test/handlers.js'
import {
  agentProvider,
  client,
  provider,
  userAddress,
} from '../../test/PerpsClientFixtures.js'
import { PerpsError } from '../errors/PerpsError.js'
import { PerpsExecutionError } from '../errors/PerpsExecutionError.js'
import type {
  PerpsProviderPlugin,
  SignActionsResult,
} from '../types/provider.js'
import { DEFAULT_API_URL } from './createPerpsClient.js'
import { PerpsClient } from './PerpsClient.js'

describe('PerpsClient', () => {
  describe('buildProviderSetup', () => {
    it('passes the agent address for approval and stages both user signatures', async () => {
      const agentAddress = await agentProvider.createAgent(userAddress)
      const requests: unknown[] = []
      server.use(
        http.post(`${DEFAULT_API_URL}/createAction`, async ({ request }) => {
          const body = (await request.json()) as CreateActionRequest
          requests.push(body)
          return HttpResponse.json({
            actions: [
              { ...mockCreateOrderResponse.actions[0], action: body.action },
            ],
          })
        })
      )
      const result = await client.buildProviderSetup({
        provider,
        address: userAddress,
      })
      expect(requests).toEqual([
        {
          provider,
          address: userAddress,
          action: ActionType.APPROVE_AGENT,
          params: { agentAddress },
        },
        {
          provider,
          address: userAddress,
          action: ActionType.APPROVE_BUILDER_FEE,
          params: {},
        },
      ])
      expect(result.actions.map((step) => step.action)).toEqual([
        ActionType.APPROVE_AGENT,
        ActionType.APPROVE_BUILDER_FEE,
      ])
    })
  })

  // ---------------------------------------------------------------------------
  // ACCOUNT_MODE / ACCOUNT_TYPE dispatch
  // ---------------------------------------------------------------------------

  describe('executeProviderSetupAction — no silent ACCOUNT_MODE write during setup', () => {
    let agentProvider: TestAgentProvider
    let client: PerpsClient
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
})
