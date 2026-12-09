import { ActionType } from '@lifi/perps-types'
import type { Address } from 'viem'
import { describe, expect, it } from 'vitest'
import { createMemoryStorage } from '../storage/storage.js'
import type { DepositPlanReady } from '../types/deposit.js'
import type { DepositRunState, DepositStepState } from '../types/depositRun.js'
import type { SignActionProgress } from '../types/provider.js'
import { ETHEREUM_USDC } from '../utils/depositAssets.js'
import {
  buildDepositRunState,
  buildDepositRunStorageKey,
  DEPOSIT_RUN_MAX_AGE_MS,
  isDepositRunState,
  isRunInFlight,
  readPendingDeposit,
} from './depositRunRecord.js'

const address: Address = '0x1234567890123456789012345678901234567890'
const STORAGE_KEY = buildDepositRunStorageKey('venue', address)

const plan: DepositPlanReady = {
  kind: 'ready',
  provider: 'venue',
  address,
  flow: { kind: 'lifiSwap', destination: ETHEREUM_USDC, toAddress: address },
  createsAccount: false,
  steps: [
    {
      kind: 'rawTransfer',
      chainId: ETHEREUM_USDC.chainId,
      tokenAddress: ETHEREUM_USDC.address,
      amount: '100000000',
      toAddress: address,
    },
  ],
}

const state = (overrides: Partial<DepositRunState> = {}): DepositRunState => ({
  plan,
  steps: [{ status: 'sent', txHash: '0x01' }],
  phase: 'sent',
  startedAt: Date.now(),
  ...overrides,
})

const expiredAt = Date.now() - DEPOSIT_RUN_MAX_AGE_MS - 1

const submittedLeg: SignActionProgress = {
  index: 0,
  total: 1,
  action: ActionType.DEPOSIT,
  functionName: 'deposit',
  chainId: ETHEREUM_USDC.chainId,
  status: 'submitted',
  txHash: '0x02',
}

const inFlightSteps: [string, DepositStepState][] = [
  ['a sent step', { status: 'sent', txHash: '0x01' }],
  [
    'a sending step with a transaction hash',
    { status: 'sending', txHash: '0x01' },
  ],
  [
    'a sending step with a submitted leg',
    { status: 'sending', legs: [submittedLeg] },
  ],
]

const idleSteps: [string, DepositStepState][] = [
  ['a pending step', { status: 'pending' }],
  ['a sending step without a broadcast', { status: 'sending' }],
]

describe('isRunInFlight', () => {
  it.each(inFlightSteps)('is true with %s', (_, step) => {
    expect(isRunInFlight(state({ steps: [step] }))).toBe(true)
  })

  it.each(idleSteps)('is false with %s', (_, step) => {
    expect(isRunInFlight(state({ steps: [step] }))).toBe(false)
  })
})

describe('buildDepositRunStorageKey', () => {
  it('lowercases the address, so one checksum form reads another', () => {
    expect(
      buildDepositRunStorageKey('venue', address.toUpperCase() as Address)
    ).toBe(STORAGE_KEY)
  })
})

describe('buildDepositRunState', () => {
  it('starts every step pending in the sending phase', () => {
    expect(buildDepositRunState(plan)).toEqual({
      plan,
      steps: [{ status: 'pending' }],
      phase: 'sending',
      startedAt: expect.any(Number),
    })
  })
})

describe('isDepositRunState', () => {
  it('accepts a stored run state without a rejection marker', () => {
    expect(isDepositRunState(JSON.parse(JSON.stringify(state())))).toBe(true)
  })

  it('accepts a stored run state with a rejection marker', () => {
    const failed = {
      ...state(),
      phase: 'failed',
      userRejected: true,
      steps: [{ status: 'failed', userRejected: true }],
    }

    expect(isDepositRunState(JSON.parse(JSON.stringify(failed)))).toBe(true)
  })

  it.each([
    ['a non-object', 'sent'],
    ['a plan that is not ready', { ...state(), plan: { ...plan, kind: 'x' } }],
    [
      'a step count that differs from the plan',
      { ...state(), steps: [{ status: 'sent' }, { status: 'sent' }] },
    ],
    [
      'an unknown step kind',
      { ...state(), plan: { ...plan, steps: [{ kind: 'swap' }] } },
    ],
    ['an unknown step status', { ...state(), steps: [{ status: 'done' }] }],
    ['an unknown phase', { ...state(), phase: 'settling' }],
    ['a missing startedAt', { ...state(), startedAt: undefined }],
    ['an invalid run rejection marker', { ...state(), userRejected: false }],
    [
      'an invalid step rejection marker',
      { ...state(), steps: [{ status: 'failed', userRejected: 'true' }] },
    ],
  ])('rejects %s', (_, value) => {
    expect(isDepositRunState(value)).toBe(false)
  })
})

describe('readPendingDeposit', () => {
  it('reads a saved run that is not terminal', async () => {
    const storage = createMemoryStorage()
    const saved = state({ phase: 'sending' })
    await storage.set(STORAGE_KEY, JSON.stringify(saved))

    await expect(
      readPendingDeposit(storage, 'venue', address)
    ).resolves.toEqual(saved)
    await expect(storage.get(STORAGE_KEY)).resolves.not.toBeNull()
  })

  it('gives undefined without a record', async () => {
    await expect(
      readPendingDeposit(createMemoryStorage(), 'venue', address)
    ).resolves.toBeUndefined()
  })

  it.each(
    inFlightSteps
  )('keeps a record older than the age limit with %s', async (_, step) => {
    const storage = createMemoryStorage()
    const saved = state({
      phase: 'sending',
      steps: [step],
      startedAt: expiredAt,
    })
    await storage.set(STORAGE_KEY, JSON.stringify(saved))

    await expect(
      readPendingDeposit(storage, 'venue', address)
    ).resolves.toEqual(saved)
    await expect(storage.get(STORAGE_KEY)).resolves.not.toBeNull()
  })

  it.each([
    ['a corrupt record', '{"plan":'],
    ['a record of another shape', JSON.stringify({ plan: {}, steps: [] })],
    ...idleSteps.map(([name, step]): [string, string] => [
      `a record older than the age limit with ${name}`,
      JSON.stringify(
        state({ phase: 'sending', steps: [step], startedAt: expiredAt })
      ),
    ]),
    ['a credited record', JSON.stringify(state({ phase: 'credited' }))],
    ['a failed record', JSON.stringify(state({ phase: 'failed' }))],
    [
      'a record whose plan names another provider',
      JSON.stringify(state({ plan: { ...plan, provider: 'other' } })),
    ],
    [
      'a record whose plan names another address',
      JSON.stringify(
        state({
          plan: { ...plan, address: `${address.slice(0, -1)}1` as Address },
        })
      ),
    ],
  ])('drops %s', async (_, raw) => {
    const storage = createMemoryStorage()
    await storage.set(STORAGE_KEY, raw)

    await expect(
      readPendingDeposit(storage, 'venue', address)
    ).resolves.toBeUndefined()
    await expect(storage.get(STORAGE_KEY)).resolves.toBeNull()
  })
})
