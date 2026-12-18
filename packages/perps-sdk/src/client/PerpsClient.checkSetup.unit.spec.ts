import {
  type AccountResponse,
  ActionRelay,
  type ActionResult,
  type ActionStep,
  ActionType,
  type CreateActionRequest,
  type CreateActionResponse,
  type Eip712ActionStep,
  type ExecuteActionRequest,
  type ExecuteActionResponse,
  PerpsErrorCode,
  PerpsSigner,
  type ProviderAction,
  type SetupOption,
  type SignedActionStep,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import {
  mockAccount,
  mockCreateOrderResponse,
  mockProviders,
  server,
} from '../../test/handlers.js'
import {
  agentProvider,
  client,
  provider,
  userAddress,
} from '../../test/PerpsClientFixtures.js'
import type { ProviderSetup } from '../types/api.js'
import type {
  PerpsProviderPlugin,
  SignActionsResult,
} from '../types/provider.js'
import { venueProviderPlugin } from '../wire/venueProvider.mock.js'
import { DEFAULT_API_URL } from './createPerpsClient.js'
import { PerpsClient } from './PerpsClient.js'

const checklistView = (result: ProviderSetup) =>
  result.checklist.map((item) => [item.descriptor.type, item.satisfied])

describe('PerpsClient', () => {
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
})
