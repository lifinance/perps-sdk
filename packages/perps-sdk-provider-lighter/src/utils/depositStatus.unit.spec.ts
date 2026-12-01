import { DepositStatus } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { parseDepositStatus } from './depositStatus.js'

describe('parseDepositStatus', () => {
  it.each([
    ['pending', DepositStatus.PENDING],
    ['completed', DepositStatus.CREDITED],
    ['failed', DepositStatus.FAILED],
    ['claimable', DepositStatus.FAILED],
  ])('maps the Lighter status %s to %s', (status, expected) => {
    expect(parseDepositStatus(status)).toBe(expected)
  })

  it.each([
    [''],
    ['refunded'],
    ['COMPLETED'],
  ])('gives undefined for the undocumented status %j', (status) => {
    expect(parseDepositStatus(status)).toBeUndefined()
  })
})
