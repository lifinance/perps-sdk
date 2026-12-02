import type { Address } from 'viem'
import { describe, expect, it } from 'vitest'
import { createMemoryStorage } from '../storage/storage.js'
import type { DepositPlanReady } from '../types/deposit.js'
import type { DepositRunState } from '../types/depositRun.js'
import { ETHEREUM_USDC } from '../utils/depositAssets.js'
import {
  buildDepositRunState,
  buildDepositRunStorageKey,
  DEPOSIT_RUN_MAX_AGE_MS,
  isDepositRunState,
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
  it('accepts a run state after a JSON round trip', () => {
    expect(isDepositRunState(JSON.parse(JSON.stringify(state())))).toBe(true)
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

  it.each([
    ['a corrupt record', '{"plan":'],
    ['a record of another shape', JSON.stringify({ plan: {}, steps: [] })],
    [
      'a record older than the age limit',
      JSON.stringify(
        state({ startedAt: Date.now() - DEPOSIT_RUN_MAX_AGE_MS - 1 })
      ),
    ],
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
