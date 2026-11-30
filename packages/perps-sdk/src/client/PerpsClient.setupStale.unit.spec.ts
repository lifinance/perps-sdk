import type {
  ActionResult,
  ActionStep,
  CreateActionResponse,
  ExecuteActionResponse,
  SignedActionStep,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { beforeEach, describe, expect, it, type Mock, vi } from 'vitest'
import { mockCreateOrderResponse, server } from '../../test/handlers.js'
import {
  ActionType,
  DEFAULT_API_URL,
  OrderSide,
  OrderType,
  PerpsClient,
  PerpsError,
  PerpsErrorCode,
  PerpsExecutionError,
  type PerpsProviderPlugin,
  SETUP_STALE_ERROR_CODES,
  type SetupStaleEvent,
  type SignActionsResult,
  UserActionStatus,
} from '../index.js'

const ADDRESS = '0x1234567890123456789012345678901234567890' as const
const PROVIDER = 'hyperliquid'

const orderStep = mockCreateOrderResponse.actions[0] as ActionStep
const signedOrderStep = {
  ...orderStep,
  signature: '0xsigned',
} as SignedActionStep

const ORDER = {
  address: ADDRESS,
  provider: PROVIDER,
  market: { marketId: 'BTC', categoryId: PROVIDER },
  side: OrderSide.BUY,
  type: OrderType.LIMIT,
  size: '0.01',
  price: '95000.0',
} as const

const STALE_CODES = [
  PerpsErrorCode.SetupRequired,
  PerpsErrorCode.AgentUnauthorized,
  PerpsErrorCode.Unauthorized,
  PerpsErrorCode.SignatureInvalid,
] as const

const SUBMITTED: ActionResult = {
  action: ActionType.PLACE_ORDER,
  status: UserActionStatus.Submitted,
  orderId: '91490942',
}

function failed(errorCode?: PerpsErrorCode): ActionResult {
  return {
    action: ActionType.PLACE_ORDER,
    status: UserActionStatus.Failed,
    error: 'User or API Wallet 0xabc does not exist.',
    ...(errorCode === undefined ? {} : { errorCode }),
  }
}

function builderFeeStep(): ActionStep {
  if (!('typedData' in orderStep)) {
    throw new Error('Expected an EIP-712 order fixture')
  }
  return { ...orderStep, action: ActionType.APPROVE_BUILDER_FEE }
}

function staleEvent(
  errorCode: PerpsErrorCode,
  action: ActionType = ActionType.PLACE_ORDER
): SetupStaleEvent {
  return { provider: PROVIDER, address: ADDRESS, action, errorCode }
}

describe('PerpsClient.onSetupStale', () => {
  let signActions: Mock<
    (method: unknown, steps: ActionStep[]) => Promise<SignActionsResult>
  >
  let onExecuteResults: Mock<
    (address: string, results: ActionResult[]) => Promise<'retry' | void>
  >
  let executeCount: number
  let client: PerpsClient
  let listener: Mock<(event: SetupStaleEvent) => void>

  function respond(
    staged: CreateActionResponse,
    ...reports: (ActionResult[] | (() => Response))[]
  ) {
    server.use(
      http.post(`${DEFAULT_API_URL}/createAction`, () =>
        HttpResponse.json(staged)
      ),
      http.post(`${DEFAULT_API_URL}/executeAction`, () => {
        const report = reports[Math.min(executeCount, reports.length - 1)]
        executeCount += 1
        if (typeof report === 'function') {
          return report()
        }
        return HttpResponse.json({
          results: report,
        } satisfies ExecuteActionResponse)
      })
    )
  }

  beforeEach(() => {
    executeCount = 0
    signActions = vi.fn(async (_method: unknown, steps: ActionStep[]) => ({
      signed: steps.map(() => signedOrderStep),
      executed: [],
    }))
    onExecuteResults = vi.fn(async () => {})
    const plugin = {
      type: PROVIDER,
      bind: vi.fn(),
      accountExists: vi.fn(async () => true),
      resolveActionRequest: vi.fn(async () => ({})),
      signActions,
      onExecuteResults,
    } satisfies Partial<PerpsProviderPlugin> as unknown as PerpsProviderPlugin
    client = new PerpsClient({
      integrator: 'setup-stale-test',
      apiKey: 'test-key',
      providers: [plugin],
    })
    listener = vi.fn()
    client.onSetupStale(listener)
  })

  it('holds exactly the four setup-stale codes', () => {
    expect([...SETUP_STALE_ERROR_CODES].sort()).toEqual([...STALE_CODES].sort())
  })

  it.each(STALE_CODES)('signals a Failed result with code %s', async (code) => {
    respond({ actions: [orderStep] }, [failed(code)])

    const response = await client.placeOrder(ORDER)

    expect(response.results).toEqual([failed(code)])
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(staleEvent(code))
  })

  it.each(
    STALE_CODES
  )('signals a thrown PerpsError with code %s', async (code) => {
    const error = new PerpsError(code, 'credential refused')
    signActions.mockRejectedValue(error)
    respond({ actions: [orderStep] }, [])

    await expect(client.placeOrder(ORDER)).rejects.toBe(error)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(staleEvent(code))
  })

  it('signals one time for a report with more than one stale result', async () => {
    respond({ actions: [orderStep, orderStep] }, [
      failed(PerpsErrorCode.AgentUnauthorized),
      failed(PerpsErrorCode.Unauthorized),
    ])

    await client.placeOrder(ORDER)

    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(
      staleEvent(PerpsErrorCode.AgentUnauthorized)
    )
  })

  it('signals the first report of an action that runs again', async () => {
    onExecuteResults.mockResolvedValueOnce('retry')
    respond(
      { actions: [orderStep] },
      [failed(PerpsErrorCode.Unauthorized)],
      [SUBMITTED]
    )

    const response = await client.placeOrder(ORDER)

    expect(response.results).toEqual([SUBMITTED])
    expect(executeCount).toBe(2)
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(
      staleEvent(PerpsErrorCode.Unauthorized)
    )
  })

  it('signals each report when the second attempt is also refused', async () => {
    onExecuteResults.mockResolvedValueOnce('retry')
    respond({ actions: [orderStep] }, [failed(PerpsErrorCode.Unauthorized)])

    await client.placeOrder(ORDER)

    expect(executeCount).toBe(2)
    expect(listener).toHaveBeenCalledTimes(2)
  })

  it('signals a PerpsExecutionError whose known results hold a stale result', async () => {
    const hookError = new Error('credential store unavailable')
    onExecuteResults.mockRejectedValue(hookError)
    respond({ actions: [orderStep] }, [
      failed(PerpsErrorCode.AgentUnauthorized),
    ])

    const error = await client.placeOrder(ORDER).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(PerpsExecutionError)
    expect(error).toMatchObject({
      code: PerpsErrorCode.SDKError,
      cause: hookError,
      response: { results: [failed(PerpsErrorCode.AgentUnauthorized)] },
    })
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(
      staleEvent(PerpsErrorCode.AgentUnauthorized)
    )
  })

  it('signals a setup step with the action of the step', async () => {
    const step = builderFeeStep()
    const refused: ActionResult = {
      action: step.action,
      status: UserActionStatus.Failed,
      error: 'signature refused',
      errorCode: PerpsErrorCode.SignatureInvalid,
    }
    signActions.mockResolvedValue({ signed: [], executed: [refused] })
    respond({ actions: [step] }, [])

    const response = await client.executeProviderSetupAction({
      provider: PROVIDER,
      address: ADDRESS,
      step,
      checklist: [],
    })

    expect(response.results).toEqual([refused])
    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith(
      staleEvent(
        PerpsErrorCode.SignatureInvalid,
        ActionType.APPROVE_BUILDER_FEE
      )
    )
  })

  it('signals a setup step that throws a stale code', async () => {
    const step = builderFeeStep()
    const error = new PerpsError(PerpsErrorCode.SetupRequired, 'no agent')
    signActions.mockRejectedValue(error)
    respond({ actions: [step] }, [])

    await expect(
      client.executeProviderSetupAction({
        provider: PROVIDER,
        address: ADDRESS,
        step,
        checklist: [],
      })
    ).rejects.toBe(error)
    expect(listener).toHaveBeenCalledWith(
      staleEvent(PerpsErrorCode.SetupRequired, ActionType.APPROVE_BUILDER_FEE)
    )
  })

  it('does not signal a Failed result with another code', async () => {
    respond({ actions: [orderStep] }, [failed(PerpsErrorCode.ExchangeRejected)])

    await client.placeOrder(ORDER)

    expect(listener).not.toHaveBeenCalled()
  })

  it('does not signal a thrown PerpsError with another code', async () => {
    const error = new PerpsError(PerpsErrorCode.ServerError, 'upstream 503')
    signActions.mockRejectedValue(error)
    respond({ actions: [orderStep] }, [])

    await expect(client.placeOrder(ORDER)).rejects.toBe(error)
    expect(listener).not.toHaveBeenCalled()
  })

  it('does not signal an Indeterminate result with a stale code', async () => {
    respond({ actions: [orderStep] }, [
      {
        action: ActionType.PLACE_ORDER,
        status: UserActionStatus.Indeterminate,
        error: 'request sent, no answer',
        errorCode: PerpsErrorCode.Unauthorized,
      },
    ])

    await client.placeOrder(ORDER)

    expect(listener).not.toHaveBeenCalled()
  })

  it('does not signal a Failed result without an errorCode', async () => {
    respond({ actions: [orderStep] }, [failed()])

    await client.placeOrder(ORDER)

    expect(listener).not.toHaveBeenCalled()
  })

  it('stops calling a listener after its removal', async () => {
    const removed = vi.fn()
    const remove = client.onSetupStale(removed)
    client.onSetupStale(removed)
    remove()
    remove()
    respond({ actions: [orderStep] }, [failed(PerpsErrorCode.Unauthorized)])

    await client.placeOrder(ORDER)

    expect(removed).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('keeps the result when a listener throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const listenerError = new Error('listener failed')
    client.onSetupStale(() => {
      throw listenerError
    })
    const after = vi.fn()
    client.onSetupStale(after)
    respond({ actions: [orderStep] }, [failed(PerpsErrorCode.Unauthorized)])

    const response = await client.placeOrder(ORDER)

    expect(response.results).toEqual([failed(PerpsErrorCode.Unauthorized)])
    expect(after).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.any(String), listenerError)
    warn.mockRestore()
  })

  it('keeps the thrown error when a listener throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    client.onSetupStale(() => {
      throw new Error('listener failed')
    })
    const error = new PerpsError(PerpsErrorCode.Unauthorized, 'refused')
    signActions.mockRejectedValue(error)
    respond({ actions: [orderStep] }, [])

    await expect(client.placeOrder(ORDER)).rejects.toBe(error)
    expect(listener).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})
