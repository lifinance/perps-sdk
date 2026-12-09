import { describe, expectTypeOf, it } from 'vitest'
import type { PlaceOrderParams } from './api.js'

describe('PlaceOrderParams', () => {
  it('carries no leverage, margin mode, or initial margin fraction', () => {
    expectTypeOf<keyof PlaceOrderParams>().toEqualTypeOf<
      | 'provider'
      | 'address'
      | 'market'
      | 'side'
      | 'type'
      | 'size'
      | 'price'
      | 'reduceOnly'
      | 'timeInForce'
      | 'expiresAt'
      | 'takeProfit'
      | 'stopLoss'
    >()
  })
})
