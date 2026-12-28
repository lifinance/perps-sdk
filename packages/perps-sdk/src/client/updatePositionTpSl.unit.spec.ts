import {
  type ActionResult,
  ActionType,
  type ExecuteActionResponse,
  OrderSide,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  type Position,
  PositionSide,
  type ProvidersResponse,
  TimeInForce,
  TriggerCondition,
  type TriggerOrder,
  UserActionStatus,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { describe, expect, it, vi } from 'vitest'
import { mockPositions, mockProviders, server } from '../../test/handlers.js'
import { PerpsError } from '../errors/PerpsError.js'
import { PerpsExecutionError } from '../errors/PerpsExecutionError.js'
import { DEFAULT_API_URL } from './createPerpsClient.js'
import { PerpsClient } from './PerpsClient.js'
import {
  buildPositionTpSlPlan,
  type PositionTpSlActions,
  type PositionTpSlPlan,
  type PositionTpSlRules,
  runPositionTpSlPlan,
} from './updatePositionTpSl.js'

const ADDRESS = '0x1234567890123456789012345678901234567890'

const POSITION: Position = {
  ...(mockPositions.positions[0] as Position),
  side: PositionSide.LONG,
  size: '0.1',
}

const MODIFY_VENUE: PositionTpSlRules = {
  supportsModify: true,
  trigger: { modifyChangesType: false, positionTpSlIsOneOrder: false },
}

const NO_MODIFY_VENUE: PositionTpSlRules = {
  supportsModify: false,
  trigger: { modifyChangesType: false, positionTpSlIsOneOrder: false },
}

const ONE_ORDER_VENUE: PositionTpSlRules = {
  supportsModify: true,
  trigger: { modifyChangesType: false, positionTpSlIsOneOrder: true },
}

function trigger(overrides: Partial<TriggerOrder>): TriggerOrder {
  return {
    orderId: 'tp-1',
    market: POSITION.market,
    side: OrderSide.SELL,
    status: OrderStatus.OPEN,
    type: OrderType.TAKE_PROFIT_MARKET,
    triggerPrice: '100000',
    triggerCondition: TriggerCondition.ABOVE,
    originalSize: '0',
    remainingSize: '0',
    filledSize: null,
    reduceOnly: true,
    createdAt: '2026-12-15T00:00:00Z',
    updatedAt: '2026-12-15T00:00:00Z',
    ...overrides,
  }
}

const TAKE_PROFIT = trigger({})
const STOP_LOSS = trigger({
  orderId: 'sl-1',
  type: OrderType.STOP_MARKET,
  triggerPrice: '90000',
  triggerCondition: TriggerCondition.BELOW,
})

const UNCHANGED = {
  takeProfit: { type: OrderType.MARKET, triggerPrice: '100000' },
  stopLoss: { type: OrderType.MARKET, triggerPrice: '90000' },
} as const

function result(
  action: ActionType,
  status: ActionResult['status'],
  errorCode?: PerpsErrorCode
): ActionResult {
  return { action, status, ...(errorCode === undefined ? {} : { errorCode }) }
}

function fakeActions(responses: {
  modify?: ActionResult[] | Error
  place?: ActionResult[] | Error
  cancel?: ActionResult[] | Error
}) {
  const answer = (response: ActionResult[] | Error | undefined) =>
    vi.fn(async (): Promise<ExecuteActionResponse> => {
      if (response instanceof Error) {
        throw response
      }
      return { results: response ?? [] }
    })
  const actions = {
    modifyOrders: answer(responses.modify),
    placeTriggerOrder: answer(responses.place),
    cancelOrders: answer(responses.cancel),
  } satisfies PositionTpSlActions
  return actions
}

const RUN_PARAMS = {
  provider: 'hyperliquid',
  address: ADDRESS,
  position: POSITION,
} as const

describe('buildPositionTpSlPlan', () => {
  it('plans nothing when the desired legs match the open orders', () => {
    const plan = buildPositionTpSlPlan(
      { position: POSITION, orders: [TAKE_PROFIT, STOP_LOSS], ...UNCHANGED },
      MODIFY_VENUE
    )

    expect(plan).toEqual({ modifications: [], placements: {}, cancels: [] })
  })

  it('modifies only the changed leg on a venue that modifies orders', () => {
    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        ...UNCHANGED,
        takeProfit: { type: OrderType.MARKET, triggerPrice: '105000' },
      },
      MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [{ id: 'tp-1', triggerPrice: '105000' }],
      placements: {},
      cancels: [],
    })
  })

  it('places a leg that has no order yet', () => {
    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [TAKE_PROFIT],
        ...UNCHANGED,
      },
      MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [],
      placements: { stopLoss: UNCHANGED.stopLoss },
      cancels: [],
    })
  })

  it('cancels only the removed leg', () => {
    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        ...UNCHANGED,
        stopLoss: null,
      },
      MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [],
      placements: {},
      cancels: ['sl-1'],
    })
  })

  it('replaces a leg whose execution type the venue cannot modify', () => {
    const takeProfit = {
      type: OrderType.LIMIT,
      triggerPrice: '100000',
      limitPrice: '99900',
    } as const

    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        ...UNCHANGED,
        takeProfit,
      },
      MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [],
      placements: { takeProfit },
      cancels: ['tp-1'],
    })
  })

  it('modifies the execution type when the venue allows it', () => {
    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        ...UNCHANGED,
        takeProfit: {
          type: OrderType.LIMIT,
          triggerPrice: '100000',
          limitPrice: '99900',
        },
      },
      {
        ...MODIFY_VENUE,
        trigger: { ...MODIFY_VENUE.trigger, modifyChangesType: true },
      }
    )

    expect(plan.modifications).toEqual([
      {
        id: 'tp-1',
        type: OrderType.LIMIT,
        triggerPrice: '100000',
        limitPrice: '99900',
      },
    ])
    expect(plan.cancels).toEqual([])
  })

  it('switches a limit leg back to market', () => {
    const limitTakeProfit = trigger({
      type: OrderType.TAKE_PROFIT_LIMIT,
      limitPrice: '99900',
    })

    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [limitTakeProfit, STOP_LOSS],
        ...UNCHANGED,
      },
      MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [],
      placements: { takeProfit: UNCHANGED.takeProfit },
      cancels: ['tp-1'],
    })
  })

  it('keeps the close size of a fixed-size leg it modifies', () => {
    const sized = trigger({ originalSize: '0.04', remainingSize: '0.04' })

    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [sized, STOP_LOSS],
        ...UNCHANGED,
        takeProfit: {
          type: OrderType.MARKET,
          triggerPrice: '105000',
          size: '0.04',
        },
      },
      MODIFY_VENUE
    )

    expect(plan.modifications).toEqual([
      { id: 'tp-1', triggerPrice: '105000', size: '0.04' },
    ])
  })

  it('sizes a fixed-size leg to the position when it moves to the entire position', () => {
    const sized = trigger({ originalSize: '0.04', remainingSize: '0.04' })

    const plan = buildPositionTpSlPlan(
      { position: POSITION, orders: [sized, STOP_LOSS], ...UNCHANGED },
      MODIFY_VENUE
    )

    expect(plan.modifications).toEqual([
      { id: 'tp-1', triggerPrice: '100000', size: '0.1' },
    ])
  })

  it('treats a leg sized to the whole position as unchanged', () => {
    const sized = trigger({ originalSize: '0.1', remainingSize: '0.10' })

    const plan = buildPositionTpSlPlan(
      { position: POSITION, orders: [sized, STOP_LOSS], ...UNCHANGED },
      MODIFY_VENUE
    )

    expect(plan).toEqual({ modifications: [], placements: {}, cancels: [] })
  })

  it('places a changed whole-position leg without a cancel on a venue that cannot modify', () => {
    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        ...UNCHANGED,
        stopLoss: { type: OrderType.MARKET, triggerPrice: '88000' },
      },
      NO_MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [],
      placements: {
        stopLoss: { type: OrderType.MARKET, triggerPrice: '88000' },
      },
      cancels: [],
    })
  })

  it('cancels a whole-position leg that a fixed-size leg replaces on a venue that cannot modify', () => {
    const sizedTakeProfit = {
      type: OrderType.MARKET,
      triggerPrice: '105000',
      size: '0.05',
    } as const

    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        ...UNCHANGED,
        takeProfit: sizedTakeProfit,
      },
      NO_MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [],
      placements: { takeProfit: sizedTakeProfit },
      cancels: ['tp-1'],
    })
  })

  it('treats a market leg as unchanged whatever limit price the venue reports', () => {
    const lighterTakeProfit = trigger({ limitPrice: '99500' })

    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [lighterTakeProfit, STOP_LOSS],
        ...UNCHANGED,
        takeProfit: { ...UNCHANGED.takeProfit, limitPrice: '99000' },
      },
      MODIFY_VENUE
    )

    expect(plan).toEqual({ modifications: [], placements: {}, cancels: [] })
  })

  it.each([
    {
      field: 'triggerPrice',
      leg: { type: OrderType.MARKET, triggerPrice: '0' },
    },
    {
      field: 'triggerPrice',
      leg: { type: OrderType.MARKET, triggerPrice: 'abc' },
    },
    {
      field: 'size',
      leg: { type: OrderType.MARKET, triggerPrice: '100000', size: '-1' },
    },
    {
      field: 'limitPrice',
      leg: { type: OrderType.LIMIT, triggerPrice: '100000' },
    },
  ] as const)('rejects a take profit with an invalid $field', ({ leg }) => {
    expect(() =>
      buildPositionTpSlPlan(
        {
          position: POSITION,
          orders: [TAKE_PROFIT, STOP_LOSS],
          ...UNCHANGED,
          takeProfit: leg,
        },
        MODIFY_VENUE
      )
    ).toThrow(expect.objectContaining({ code: PerpsErrorCode.ValidationError }))
  })

  it('replaces a changed fixed-size leg and cancels the old one on a venue that cannot modify', () => {
    const sized = trigger({ originalSize: '0.04', remainingSize: '0.04' })

    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [sized, STOP_LOSS],
        ...UNCHANGED,
        takeProfit: {
          type: OrderType.MARKET,
          triggerPrice: '105000',
          size: '0.04',
        },
      },
      NO_MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [],
      placements: {
        takeProfit: {
          type: OrderType.MARKET,
          triggerPrice: '105000',
          size: '0.04',
        },
      },
      cancels: ['tp-1'],
    })
  })

  it('ignores the legs of a working entry order', () => {
    const entry = {
      orderId: 'entry-1',
      market: POSITION.market,
      side: OrderSide.BUY,
      type: OrderType.LIMIT,
      price: '93000',
      originalSize: '0.05',
      remainingSize: '0.05',
      filledSize: '0',
      reduceOnly: false,
      status: OrderStatus.OPEN,
      timeInForce: TimeInForce.GTC,
      createdAt: '2026-12-15T00:00:00Z',
      updatedAt: '2026-12-15T00:00:00Z',
    } as const
    const entryChild = trigger({
      orderId: 'child-1',
      parentOrderId: 'entry-1',
      reduceOnly: false,
    })

    const plan = buildPositionTpSlPlan(
      {
        position: POSITION,
        orders: [entry, entryChild, STOP_LOSS],
        ...UNCHANGED,
      },
      MODIFY_VENUE
    )

    expect(plan).toEqual({
      modifications: [],
      placements: { takeProfit: UNCHANGED.takeProfit },
      cancels: [],
    })
  })

  it('rejects a side that holds more than one order', () => {
    const second = trigger({ orderId: 'tp-2', triggerPrice: '110000' })

    expect(() =>
      buildPositionTpSlPlan(
        {
          position: POSITION,
          orders: [TAKE_PROFIT, second, STOP_LOSS],
          ...UNCHANGED,
        },
        MODIFY_VENUE
      )
    ).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
      }) as PerpsError
    )
  })

  describe('on a venue that keeps both whole-position legs in one order', () => {
    const sharedTakeProfit = trigger({ orderId: 'pos-1' })
    const sharedStopLoss = { ...STOP_LOSS, orderId: 'pos-1' }

    it('submits both legs in one order when one leg changes', () => {
      const takeProfit = {
        type: OrderType.MARKET,
        triggerPrice: '105000',
      } as const

      const plan = buildPositionTpSlPlan(
        {
          position: POSITION,
          orders: [sharedTakeProfit, sharedStopLoss],
          ...UNCHANGED,
          takeProfit,
        },
        ONE_ORDER_VENUE
      )

      expect(plan).toEqual({
        modifications: [],
        placements: { takeProfit, stopLoss: UNCHANGED.stopLoss },
        cancels: [],
      })
    })

    it('submits both legs in one order when a leg is added', () => {
      const plan = buildPositionTpSlPlan(
        { position: POSITION, orders: [sharedStopLoss], ...UNCHANGED },
        ONE_ORDER_VENUE
      )

      expect(plan).toEqual({
        modifications: [],
        placements: UNCHANGED,
        cancels: [],
      })
    })

    it('submits only the kept leg when the other is removed', () => {
      const limitStopLoss = {
        type: OrderType.LIMIT,
        triggerPrice: '90000',
        limitPrice: '89900',
      } as const

      const plan = buildPositionTpSlPlan(
        {
          position: POSITION,
          orders: [
            sharedTakeProfit,
            {
              ...sharedStopLoss,
              type: OrderType.STOP_LIMIT,
              limitPrice: '89900',
            },
          ],
          takeProfit: null,
          stopLoss: limitStopLoss,
        },
        ONE_ORDER_VENUE
      )

      expect(plan).toEqual({
        modifications: [],
        placements: { stopLoss: limitStopLoss },
        cancels: [],
      })
    })

    it('cancels the shared order once when both legs are removed', () => {
      const plan = buildPositionTpSlPlan(
        {
          position: POSITION,
          orders: [sharedTakeProfit, sharedStopLoss],
          takeProfit: null,
          stopLoss: null,
        },
        ONE_ORDER_VENUE
      )

      expect(plan).toEqual({
        modifications: [],
        placements: {},
        cancels: ['pos-1'],
      })
    })

    it('cancels a fixed-size leg that a new order does not replace', () => {
      const sized = trigger({
        orderId: 'tp-sized',
        originalSize: '0.04',
        remainingSize: '0.04',
      })

      const plan = buildPositionTpSlPlan(
        {
          position: POSITION,
          orders: [sized, sharedStopLoss],
          ...UNCHANGED,
          stopLoss: { type: OrderType.MARKET, triggerPrice: '88000' },
          takeProfit: {
            type: OrderType.MARKET,
            triggerPrice: '100000',
            size: '0.04',
          },
        },
        ONE_ORDER_VENUE
      )

      expect(plan.cancels).toEqual(['tp-sized', 'pos-1'])
    })

    it('plans nothing when the legs are unchanged', () => {
      const plan = buildPositionTpSlPlan(
        {
          position: POSITION,
          orders: [sharedTakeProfit, sharedStopLoss],
          ...UNCHANGED,
        },
        ONE_ORDER_VENUE
      )

      expect(plan).toEqual({ modifications: [], placements: {}, cancels: [] })
    })
  })
})

describe('runPositionTpSlPlan', () => {
  const plan: PositionTpSlPlan = {
    modifications: [{ id: 'tp-1', triggerPrice: '105000' }],
    placements: { stopLoss: { type: OrderType.MARKET, triggerPrice: '88000' } },
    cancels: ['sl-1'],
  }

  it('sends nothing for an empty plan', async () => {
    const actions = fakeActions({})

    const response = await runPositionTpSlPlan(actions, RUN_PARAMS, {
      modifications: [],
      placements: {},
      cancels: [],
    })

    expect(response).toEqual({ status: 'unchanged', results: [] })
    expect(actions.modifyOrders).not.toHaveBeenCalled()
    expect(actions.placeTriggerOrder).not.toHaveBeenCalled()
    expect(actions.cancelOrders).not.toHaveBeenCalled()
  })

  it('modifies, places, then cancels in the position market', async () => {
    const actions = fakeActions({
      modify: [result(ActionType.MODIFY_ORDER, UserActionStatus.Accepted)],
      place: [
        result(ActionType.PLACE_TRIGGER_ORDER, UserActionStatus.Accepted),
      ],
      cancel: [result(ActionType.CANCEL_ORDER, UserActionStatus.Accepted)],
    })

    const response = await runPositionTpSlPlan(actions, RUN_PARAMS, plan)

    expect(response.status).toBe('applied')
    expect(response.results.map((r) => r.action)).toEqual([
      ActionType.MODIFY_ORDER,
      ActionType.PLACE_TRIGGER_ORDER,
      ActionType.CANCEL_ORDER,
    ])
    expect(actions.modifyOrders).toHaveBeenCalledWith({
      provider: 'hyperliquid',
      address: ADDRESS,
      modifications: plan.modifications,
      assetId: POSITION.market.id,
    })
    expect(actions.placeTriggerOrder).toHaveBeenCalledWith({
      provider: 'hyperliquid',
      address: ADDRESS,
      market: {
        marketId: POSITION.market.id,
        categoryId: POSITION.market.categoryId,
      },
      side: OrderSide.SELL,
      stopLoss: plan.placements.stopLoss,
    })
    expect(actions.cancelOrders).toHaveBeenCalledWith({
      provider: 'hyperliquid',
      address: ADDRESS,
      ids: ['sl-1'],
      assetId: POSITION.market.id,
    })
    expect(actions.cancelOrders.mock.invocationCallOrder[0]).toBeGreaterThan(
      actions.placeTriggerOrder.mock.invocationCallOrder[0] ?? Infinity
    )
  })

  it('places a buy order for a short position', async () => {
    const actions = fakeActions({
      place: [
        result(ActionType.PLACE_TRIGGER_ORDER, UserActionStatus.Accepted),
      ],
    })

    await runPositionTpSlPlan(
      actions,
      { ...RUN_PARAMS, position: { ...POSITION, side: PositionSide.SHORT } },
      { modifications: [], placements: plan.placements, cancels: [] }
    )

    expect(actions.placeTriggerOrder).toHaveBeenCalledWith(
      expect.objectContaining({ side: OrderSide.BUY })
    )
  })

  it('keeps the old order when its replacement fails', async () => {
    const refused = result(
      ActionType.PLACE_TRIGGER_ORDER,
      UserActionStatus.Failed,
      PerpsErrorCode.ExchangeRejected
    )
    const actions = fakeActions({ place: [refused] })

    const response = await runPositionTpSlPlan(actions, RUN_PARAMS, {
      modifications: [],
      placements: plan.placements,
      cancels: ['sl-1'],
    })

    expect(response).toEqual({
      status: 'failed',
      results: [refused],
      failure: refused,
    })
    expect(actions.cancelOrders).not.toHaveBeenCalled()
  })

  it('reports a partial update when a later step fails', async () => {
    const refused = result(
      ActionType.PLACE_TRIGGER_ORDER,
      UserActionStatus.Failed,
      PerpsErrorCode.ExchangeRejected
    )
    const actions = fakeActions({
      modify: [result(ActionType.MODIFY_ORDER, UserActionStatus.Accepted)],
      place: [refused],
    })

    const response = await runPositionTpSlPlan(actions, RUN_PARAMS, plan)

    expect(response.status).toBe('partial')
    expect(response.failure).toBe(refused)
    expect(response.results).toHaveLength(2)
    expect(actions.cancelOrders).not.toHaveBeenCalled()
  })

  it('reports a partial update when the old order stays open', async () => {
    const refused = result(
      ActionType.CANCEL_ORDER,
      UserActionStatus.Failed,
      PerpsErrorCode.ExchangeRejected
    )
    const actions = fakeActions({
      modify: [result(ActionType.MODIFY_ORDER, UserActionStatus.Accepted)],
      place: [
        result(ActionType.PLACE_TRIGGER_ORDER, UserActionStatus.Accepted),
      ],
      cancel: [refused],
    })

    const response = await runPositionTpSlPlan(actions, RUN_PARAMS, plan)

    expect(response.status).toBe('partial')
    expect(response.failure).toBe(refused)
  })

  it('reports an indeterminate result before a failed one', async () => {
    const unknown = result(
      ActionType.MODIFY_ORDER,
      UserActionStatus.Indeterminate
    )
    const actions = fakeActions({
      modify: [
        result(ActionType.MODIFY_ORDER, UserActionStatus.Failed),
        unknown,
      ],
    })

    const response = await runPositionTpSlPlan(actions, RUN_PARAMS, plan)

    expect(response.status).toBe('indeterminate')
    expect(response.failure).toBe(unknown)
    expect(actions.placeTriggerOrder).not.toHaveBeenCalled()
  })

  it('counts a cancel of an order the venue no longer holds as done', async () => {
    const actions = fakeActions({
      cancel: [
        result(
          ActionType.CANCEL_ORDER,
          UserActionStatus.Failed,
          PerpsErrorCode.OrderNotFound
        ),
      ],
    })

    const response = await runPositionTpSlPlan(actions, RUN_PARAMS, {
      modifications: [],
      placements: {},
      cancels: ['sl-1'],
    })

    expect(response.status).toBe('applied')
  })

  it('reports a failure when the venue answers with no result', async () => {
    const actions = fakeActions({ modify: [] })

    const response = await runPositionTpSlPlan(actions, RUN_PARAMS, plan)

    expect(response).toEqual({ status: 'failed', results: [] })
  })

  it('keeps the earlier results when a later step throws', async () => {
    const accepted = result(ActionType.MODIFY_ORDER, UserActionStatus.Accepted)
    const actions = fakeActions({
      modify: [accepted],
      place: new PerpsError(PerpsErrorCode.ServerError, 'network down'),
    })

    const error = await runPositionTpSlPlan(actions, RUN_PARAMS, plan).catch(
      (cause: unknown) => cause
    )

    expect(error).toBeInstanceOf(PerpsExecutionError)
    expect((error as PerpsExecutionError).response.results).toEqual([accepted])
    expect(actions.cancelOrders).not.toHaveBeenCalled()
  })
})

describe('PerpsClient.updatePositionTpSl', () => {
  it('reads the modify capability and trigger rules from the provider', async () => {
    const client = new PerpsClient({})
    const modifyOrders = vi.spyOn(client, 'modifyOrders').mockResolvedValue({
      results: [result(ActionType.MODIFY_ORDER, UserActionStatus.Accepted)],
    })
    const placeTriggerOrder = vi.spyOn(client, 'placeTriggerOrder')

    const options = { analytics: { surface: 'chart' } }

    const response = await client.updatePositionTpSl(
      {
        provider: 'hyperliquid',
        address: ADDRESS,
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        takeProfit: {
          type: OrderType.LIMIT,
          triggerPrice: '100000',
          limitPrice: '99900',
        },
        stopLoss: UNCHANGED.stopLoss,
      },
      options
    )

    expect(response.status).toBe('applied')
    expect(modifyOrders).toHaveBeenCalledWith(
      expect.objectContaining({
        modifications: [
          {
            id: 'tp-1',
            type: OrderType.LIMIT,
            triggerPrice: '100000',
            limitPrice: '99900',
          },
        ],
      }),
      options
    )
    expect(placeTriggerOrder).not.toHaveBeenCalled()
  })

  it('sends the analytics with a placement and its cancel', async () => {
    const metadata = mockProviders.providers[0]
    server.use(
      http.get(`${DEFAULT_API_URL}/providers`, () =>
        HttpResponse.json({
          providers: [
            {
              ...metadata,
              actions: metadata.actions.filter(
                ({ type }) => type !== ActionType.MODIFY_ORDER
              ),
            },
          ],
        } satisfies ProvidersResponse)
      )
    )
    const client = new PerpsClient({ providers: [] })
    const placeTriggerOrder = vi
      .spyOn(client, 'placeTriggerOrder')
      .mockResolvedValue({
        results: [
          result(ActionType.PLACE_TRIGGER_ORDER, UserActionStatus.Submitted),
        ],
      })
    const cancelOrders = vi.spyOn(client, 'cancelOrders').mockResolvedValue({
      results: [result(ActionType.CANCEL_ORDER, UserActionStatus.Submitted)],
    })
    const options = { analytics: { surface: 'chart', action: 'modified' } }

    await client.updatePositionTpSl(
      {
        ...RUN_PARAMS,
        orders: [trigger({ remainingSize: '0.05' })],
        takeProfit: {
          type: OrderType.MARKET,
          triggerPrice: '105000',
          size: '0.05',
        },
        stopLoss: null,
      },
      options
    )

    expect(placeTriggerOrder).toHaveBeenCalledWith(expect.anything(), options)
    expect(cancelOrders).toHaveBeenCalledWith(expect.anything(), options)
  })

  it('rejects a position of another provider before it sends an action', async () => {
    const client = new PerpsClient({})
    const modifyOrders = vi.spyOn(client, 'modifyOrders')

    await expect(
      client.updatePositionTpSl({
        provider: 'lighter',
        address: ADDRESS,
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        ...UNCHANGED,
        takeProfit: null,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
    expect(modifyOrders).not.toHaveBeenCalled()
  })

  it('rejects a provider that publishes no order rules before it sends an action', async () => {
    const [hyperliquid] = mockProviders.providers
    server.use(
      http.get(`${DEFAULT_API_URL}/providers`, () =>
        HttpResponse.json({
          providers: [{ ...hyperliquid, rules: null }],
        } satisfies ProvidersResponse)
      )
    )
    const client = new PerpsClient({})
    const modifyOrders = vi.spyOn(client, 'modifyOrders')

    await expect(
      client.updatePositionTpSl({
        provider: 'hyperliquid',
        address: ADDRESS,
        position: POSITION,
        orders: [TAKE_PROFIT, STOP_LOSS],
        ...UNCHANGED,
        takeProfit: null,
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    expect(modifyOrders).not.toHaveBeenCalled()
  })
})
