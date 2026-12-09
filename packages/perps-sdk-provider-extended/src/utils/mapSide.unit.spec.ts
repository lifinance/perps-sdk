import { OrderSide } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { mapSide } from './mapSide.js'

describe('mapSide', () => {
  it.each([
    ['BUY', OrderSide.BUY],
    ['SELL', OrderSide.SELL],
  ] as const)('maps %s to %s', (side, expected) => {
    expect(mapSide(side)).toBe(expected)
  })
})
