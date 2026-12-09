import type { Address } from 'viem'
import { readValidatedRecord } from '../storage/parseStoredRecord.js'
import type { StorageAdapter } from '../storage/types.js'
import type { DepositPlanReady, DepositStep } from '../types/deposit.js'
import type {
  DepositRunPhase,
  DepositRunState,
  DepositStepState,
  DepositStepStatus,
} from '../types/depositRun.js'

/**
 * A saved deposit run older than this that broadcast no transaction is
 * dropped instead of resumed. A run with a broadcast is kept at any age.
 */
export const DEPOSIT_RUN_MAX_AGE_MS = 60 * 60 * 1_000

const STORAGE_PREFIX = 'perps-sdk:deposit'

const PHASES: ReadonlySet<string> = new Set<DepositRunPhase>([
  'sending',
  'sent',
  'credited',
  'failed',
])
const STEP_STATUSES: ReadonlySet<string> = new Set<DepositStepStatus>([
  'pending',
  'sending',
  'sent',
  'failed',
])
const STEP_KINDS: ReadonlySet<string> = new Set<DepositStep['kind']>([
  'refuel',
  'fundingSwap',
  'lifiSwap',
  'rawTransfer',
  'venueDeposit',
])

export function buildDepositRunStorageKey(
  provider: string,
  address: Address
): string {
  return `${STORAGE_PREFIX}:${provider}:${address.toLowerCase()}`
}

/** Shape guard for a stored {@link DepositRunState}. */
export function isDepositRunState(value: unknown): value is DepositRunState {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const { plan, steps, phase, startedAt, userRejected } =
    value as Partial<DepositRunState>
  return (
    typeof plan === 'object' &&
    plan !== null &&
    plan.kind === 'ready' &&
    typeof plan.provider === 'string' &&
    typeof plan.address === 'string' &&
    typeof plan.createsAccount === 'boolean' &&
    typeof plan.flow === 'object' &&
    plan.flow !== null &&
    Array.isArray(plan.steps) &&
    Array.isArray(steps) &&
    plan.steps.length === steps.length &&
    plan.steps.every(
      (step) =>
        typeof step === 'object' && step !== null && STEP_KINDS.has(step.kind)
    ) &&
    steps.every(
      (step) =>
        typeof step === 'object' &&
        step !== null &&
        STEP_STATUSES.has(step.status) &&
        (step.userRejected === undefined || step.userRejected === true)
    ) &&
    typeof phase === 'string' &&
    PHASES.has(phase) &&
    (userRejected === undefined || userRejected === true) &&
    typeof startedAt === 'number'
  )
}

/**
 * True when a transaction of the step landed or can still land, so a resume
 * must wait for it instead of a second broadcast.
 */
function isStepInFlight(step: DepositStepState): boolean {
  if (step.legs !== undefined && step.legs.length > 0) {
    return true
  }
  if (step.route !== undefined) {
    return step.route.steps.some((routeStep) =>
      routeStep.execution?.actions.some(
        (action) =>
          action.txHash !== undefined &&
          !(action.status === 'FAILED' && action.txFinal)
      )
    )
  }
  return step.txHash !== undefined
}

/** True when a step of the run completed or holds an in-flight transaction. */
export function isRunInFlight(state: DepositRunState): boolean {
  return state.steps.some(
    (step) => step.status === 'sent' || isStepInFlight(step)
  )
}

/**
 * The saved run of `provider` and `address` that is not `credited` or
 * `failed`, or `undefined`. A corrupt or terminal record, a record whose
 * plan names another provider or address, and an expired record without a
 * broadcast, is removed.
 */
export async function readPendingDeposit(
  storage: StorageAdapter,
  provider: string,
  address: Address
): Promise<DepositRunState | undefined> {
  const key = buildDepositRunStorageKey(provider, address)
  const state = await readValidatedRecord(storage, key, isDepositRunState)
  if (state === null) {
    return undefined
  }
  if (
    state.phase === 'credited' ||
    state.phase === 'failed' ||
    (Date.now() - state.startedAt > DEPOSIT_RUN_MAX_AGE_MS &&
      !isRunInFlight(state)) ||
    buildDepositRunStorageKey(state.plan.provider, state.plan.address) !== key
  ) {
    await storage.remove(key)
    return undefined
  }
  return state
}

export function buildDepositRunState(plan: DepositPlanReady): DepositRunState {
  return {
    plan,
    steps: plan.steps.map(() => ({ status: 'pending' })),
    phase: 'sending',
    startedAt: Date.now(),
  }
}
