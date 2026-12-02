import type { Address } from 'viem'
import { readValidatedRecord } from '../storage/parseStoredRecord.js'
import type { StorageAdapter } from '../storage/types.js'
import type { DepositPlanReady, DepositStep } from '../types/deposit.js'
import type {
  DepositRunPhase,
  DepositRunState,
  DepositStepStatus,
} from '../types/depositRun.js'

/** A saved deposit run older than this is dropped instead of resumed. */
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
  const { plan, steps, phase, startedAt } = value as Partial<DepositRunState>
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
        STEP_STATUSES.has(step.status)
    ) &&
    typeof phase === 'string' &&
    PHASES.has(phase) &&
    typeof startedAt === 'number'
  )
}

/**
 * The saved run of `provider` and `address` that is not `credited` or
 * `failed`, or `undefined`. A corrupt, terminal, or expired record, and a
 * record whose plan names another provider or address, is removed.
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
    Date.now() - state.startedAt > DEPOSIT_RUN_MAX_AGE_MS ||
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
