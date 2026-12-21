import {
  type ActionResult,
  type ExecuteActionResponse,
  type ModifyOrderInput,
  type Order,
  OrderSide,
  OrderType,
  PerpsErrorCode,
  type Position,
  PositionSide,
  type ProviderRuleSet,
  type TriggerOrder,
  type TriggerOrderInput,
  UserActionStatus,
} from '@lifi/perps-types'
import {
  isDecimalStringGreaterThan,
  safeIsDecimalStringEqual,
  safeIsDecimalStringGreaterThan,
  safeIsDecimalStringZero,
} from '../decimal/compare.js'
import { PerpsError } from '../errors/PerpsError.js'
import { rethrowWithKnownResults } from '../errors/PerpsExecutionError.js'
import type {
  CancelOrdersParams,
  ModifyOrdersParams,
  PlaceTriggerOrderParams,
  UpdatePositionTpSlParams,
  UpdatePositionTpSlResponse,
} from '../types/api.js'
import { isSubmittedOrAccepted } from '../utils/actionResult.js'
import {
  isActiveOrderStatus,
  isStopLossOrder,
  isTakeProfitOrder,
  isTriggerOrder,
} from '../utils/orderClassification.js'

type TpSlSide = 'takeProfit' | 'stopLoss'

const TPSL_SIDES: readonly TpSlSide[] = ['takeProfit', 'stopLoss']

const TPSL_SIDE_LABEL: Record<TpSlSide, string> = {
  takeProfit: 'take-profit',
  stopLoss: 'stop-loss',
}

/** The venue actions that move a position's TP/SL to the desired state. */
export interface PositionTpSlPlan {
  modifications: ModifyOrderInput[]
  placements: Partial<Record<TpSlSide, TriggerOrderInput>>
  /** Orders to cancel after the venue accepts every modification and placement. */
  cancels: string[]
}

/** The provider capabilities that decide a TP/SL plan. */
export interface PositionTpSlRules {
  supportsModify: boolean
  trigger: Pick<
    ProviderRuleSet['orders']['trigger'],
    'modifyChangesType' | 'positionTpSlIsOneOrder'
  >
}

/** The client actions that run a TP/SL plan. */
export interface PositionTpSlActions {
  modifyOrders(params: ModifyOrdersParams): Promise<ExecuteActionResponse>
  placeTriggerOrder(
    params: PlaceTriggerOrderParams
  ): Promise<ExecuteActionResponse>
  cancelOrders(params: CancelOrdersParams): Promise<ExecuteActionResponse>
}

type PositionTriggerLegs = Record<TpSlSide, TriggerOrder[]>

function isSameDecimal(
  left: string | undefined,
  right: string | undefined
): boolean {
  return (
    left !== undefined &&
    right !== undefined &&
    safeIsDecimalStringEqual(left, right) === true
  )
}

/** @throws {PerpsError} `ValidationError` when a price or size is not a positive decimal. */
function assertValidLeg(side: TpSlSide, leg: TriggerOrderInput | null): void {
  if (leg === null) {
    return
  }
  const values = {
    triggerPrice: leg.triggerPrice,
    limitPrice: leg.limitPrice,
    size: leg.size,
  }
  for (const [field, value] of Object.entries(values)) {
    if (value !== undefined && !isDecimalStringGreaterThan(value, '0')) {
      throw new PerpsError(
        PerpsErrorCode.ValidationError,
        `The ${TPSL_SIDE_LABEL[side]} ${field} must be greater than zero.`
      )
    }
  }
  if (leg.type === OrderType.LIMIT && leg.limitPrice === undefined) {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      `The ${TPSL_SIDE_LABEL[side]} limit leg needs a limitPrice.`
    )
  }
}

/** A size-zero reduce-only trigger: the venue closes the whole position when it fires. */
function isPositionLevelTrigger(trigger: TriggerOrder): boolean {
  return (
    trigger.reduceOnly &&
    safeIsDecimalStringZero(trigger.remainingSize) === true
  )
}

function coversEntirePosition(
  trigger: TriggerOrder,
  position: Position
): boolean {
  return (
    safeIsDecimalStringZero(trigger.remainingSize) === true ||
    isSameDecimal(trigger.remainingSize, position.size)
  )
}

function isLimitTrigger(trigger: TriggerOrder): boolean {
  return (
    trigger.type === OrderType.STOP_LIMIT ||
    trigger.type === OrderType.TAKE_PROFIT_LIMIT
  )
}

function isSameExecutionKind(
  current: TriggerOrder,
  leg: TriggerOrderInput
): boolean {
  return (leg.type === OrderType.LIMIT) === isLimitTrigger(current)
}

function isUnchangedLeg(
  current: TriggerOrder,
  leg: TriggerOrderInput,
  position: Position
): boolean {
  return (
    isSameDecimal(current.triggerPrice, leg.triggerPrice) &&
    isSameExecutionKind(current, leg) &&
    (leg.type !== OrderType.LIMIT ||
      isSameDecimal(current.limitPrice, leg.limitPrice)) &&
    (leg.size === undefined
      ? coversEntirePosition(current, position)
      : isSameDecimal(current.remainingSize, leg.size))
  )
}

/**
 * The working trigger orders that protect the position: standalone
 * reduce-only triggers, and attached legs whose entry order no longer works
 * (it filled). Legs of a working entry order are not the position's yet.
 */
function findPositionTriggerLegs(
  position: Position,
  orders: Order[]
): PositionTriggerLegs {
  const isWorkingEntry = (leg: Order) =>
    orders.some(
      (order) =>
        order.orderId === leg.parentOrderId &&
        order.market.providerId === leg.market.providerId &&
        isActiveOrderStatus(order.status)
    )
  const legs = orders.filter(
    (order): order is TriggerOrder =>
      isTriggerOrder(order) &&
      isActiveOrderStatus(order.status) &&
      order.market.id === position.market.id &&
      order.market.providerId === position.market.providerId &&
      (order.parentOrderId === undefined
        ? order.reduceOnly
        : !isWorkingEntry(order))
  )
  return {
    takeProfit: legs.filter(isTakeProfitOrder),
    stopLoss: legs.filter(isStopLossOrder),
  }
}

/**
 * The plan on a venue that keeps a position's TP and SL as one order: every
 * kept leg goes in one new order, because that order replaces both
 * whole-position legs. A replaced whole-position order needs no cancel; any
 * other current leg does.
 */
function buildOneOrderPlan(
  desired: PositionTpSlPlan['placements'],
  existing: PositionTriggerLegs
): PositionTpSlPlan {
  const legs = Object.values(desired)
  const replacesPositionOrder =
    legs.length > 0 && legs.every((leg) => leg.size === undefined)
  const cancels = [...existing.takeProfit, ...existing.stopLoss]
    .filter(
      (current) => !(replacesPositionOrder && isPositionLevelTrigger(current))
    )
    .map((current) => current.orderId)
  return {
    modifications: [],
    placements: desired,
    cancels: [...new Set(cancels)],
  }
}

function isEmptyPlan(plan: PositionTpSlPlan): boolean {
  return (
    plan.modifications.length === 0 &&
    plan.placements.takeProfit === undefined &&
    plan.placements.stopLoss === undefined &&
    plan.cancels.length === 0
  )
}

/**
 * The venue actions that move the position's TP and SL to the desired legs.
 * Unchanged legs give no action.
 *
 * @throws {PerpsError} `ValidationError` when a price or size is not a
 *   positive decimal, or a side holds more than one order, so the desired
 *   leg cannot tell which one to change.
 */
export function buildPositionTpSlPlan(
  params: Pick<
    UpdatePositionTpSlParams,
    'position' | 'orders' | 'takeProfit' | 'stopLoss'
  >,
  rules: PositionTpSlRules
): PositionTpSlPlan {
  const { position } = params
  for (const side of TPSL_SIDES) {
    assertValidLeg(side, params[side])
  }
  const existing = findPositionTriggerLegs(position, params.orders)
  for (const side of TPSL_SIDES) {
    if (existing[side].length > 1) {
      throw new PerpsError(
        PerpsErrorCode.ValidationError,
        `The position has ${existing[side].length} ${TPSL_SIDE_LABEL[side]} orders, so the update cannot tell which one to change.`
      )
    }
  }

  const plan: PositionTpSlPlan = {
    modifications: [],
    placements: {},
    cancels: [],
  }
  const desired: PositionTpSlPlan['placements'] = {}
  for (const side of TPSL_SIDES) {
    const leg = params[side]
    const current = existing[side][0]
    if (leg === null) {
      if (current !== undefined) {
        plan.cancels.push(current.orderId)
      }
      continue
    }
    desired[side] = leg
    if (current !== undefined && isUnchangedLeg(current, leg, position)) {
      continue
    }
    if (
      current === undefined ||
      (!rules.supportsModify &&
        isPositionLevelTrigger(current) &&
        leg.size === undefined)
    ) {
      plan.placements[side] = leg
      continue
    }
    const closeSize =
      leg.size ??
      (safeIsDecimalStringGreaterThan(current.remainingSize, '0') === true
        ? position.size
        : undefined)
    const sameKind = isSameExecutionKind(current, leg)
    if (rules.supportsModify && (sameKind || rules.trigger.modifyChangesType)) {
      plan.modifications.push({
        id: current.orderId,
        ...(sameKind ? {} : { type: leg.type }),
        triggerPrice: leg.triggerPrice,
        ...(leg.limitPrice === undefined ? {} : { limitPrice: leg.limitPrice }),
        ...(closeSize === undefined ? {} : { size: closeSize }),
      })
      continue
    }
    plan.placements[side] = {
      ...leg,
      ...(closeSize === undefined ? {} : { size: closeSize }),
    }
    plan.cancels.push(current.orderId)
  }

  if (isEmptyPlan(plan) || !rules.trigger.positionTpSlIsOneOrder) {
    return plan
  }
  return buildOneOrderPlan(desired, existing)
}

/** Accepted, or the venue no longer holds the order. */
function isCancelDone(result: ActionResult): boolean {
  return (
    isSubmittedOrAccepted(result) ||
    result.errorCode === PerpsErrorCode.OrderNotFound
  )
}

interface PlanStep {
  send: () => Promise<ExecuteActionResponse>
  isDone: (result: ActionResult) => boolean
}

/**
 * Run `plan` in order: modifications, then placements, then cancels. A step
 * that fails or answers with no result stops the run, so an old order is
 * cancelled only after its replacement is accepted.
 *
 * @throws {PerpsExecutionError} When a step throws after an earlier step
 *   gave results; its `response` holds every known result.
 */
export async function runPositionTpSlPlan(
  actions: PositionTpSlActions,
  params: Pick<UpdatePositionTpSlParams, 'provider' | 'address' | 'position'>,
  plan: PositionTpSlPlan
): Promise<UpdatePositionTpSlResponse> {
  const { provider, address, position } = params
  const assetId = position.market.id
  const steps: PlanStep[] = []
  if (plan.modifications.length > 0) {
    steps.push({
      send: () =>
        actions.modifyOrders({
          provider,
          address,
          modifications: plan.modifications,
          assetId,
        }),
      isDone: isSubmittedOrAccepted,
    })
  }
  if (
    plan.placements.takeProfit !== undefined ||
    plan.placements.stopLoss !== undefined
  ) {
    steps.push({
      send: () =>
        actions.placeTriggerOrder({
          provider,
          address,
          market: {
            marketId: position.market.id,
            categoryId: position.market.categoryId,
          },
          side:
            position.side === PositionSide.LONG
              ? OrderSide.SELL
              : OrderSide.BUY,
          ...plan.placements,
        }),
      isDone: isSubmittedOrAccepted,
    })
  }
  if (plan.cancels.length > 0) {
    steps.push({
      send: () =>
        actions.cancelOrders({ provider, address, ids: plan.cancels, assetId }),
      isDone: isCancelDone,
    })
  }

  const results: ActionResult[] = []
  if (steps.length === 0) {
    return { status: 'unchanged', results }
  }
  for (const step of steps) {
    let response: ExecuteActionResponse
    try {
      response = await step.send()
    } catch (error) {
      rethrowWithKnownResults(results, error)
    }
    const partlyDone = results.length > 0 || response.results.some(step.isDone)
    results.push(...response.results)
    const failure =
      response.results.find(
        (result) => result.status === UserActionStatus.Indeterminate
      ) ?? response.results.find((result) => !step.isDone(result))
    if (failure !== undefined || response.results.length === 0) {
      return {
        status:
          failure?.status === UserActionStatus.Indeterminate
            ? 'indeterminate'
            : partlyDone
              ? 'partial'
              : 'failed',
        results,
        ...(failure === undefined ? {} : { failure }),
      }
    }
  }
  return { status: 'applied', results }
}
