import type { OhlcvInterval } from '@lifi/perps-types'
import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { mapInterval } from './ohlcvInterval.js'

const UNSUPPORTED_INTERVALS: OhlcvInterval[] = [
  '3m',
  '2h',
  '8h',
  '3d',
  '1w',
  '1M',
]

describe('mapInterval', () => {
  it.each(
    UNSUPPORTED_INTERVALS
  )('rejects unsupported interval %s with ValidationError', (interval) => {
    expect(() => mapInterval(interval)).toThrow(/does not support/i)
    expect(() => mapInterval(interval)).toThrow(
      expect.objectContaining({ code: PerpsErrorCode.ValidationError })
    )
  })
})
