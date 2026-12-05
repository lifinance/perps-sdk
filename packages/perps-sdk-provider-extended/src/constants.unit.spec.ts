import { describe, expectTypeOf, it } from 'vitest'
import type {
  EXTENDED_DEPOSIT_CHAIN_ID,
  EXTENDED_DEPOSIT_COLLATERAL,
} from './constants.js'

describe('Extended deposit constants', () => {
  it('keeps the literal Arbitrum One types', () => {
    expectTypeOf<typeof EXTENDED_DEPOSIT_CHAIN_ID>().toEqualTypeOf<42161>()
    expectTypeOf<
      typeof EXTENDED_DEPOSIT_COLLATERAL.decimals
    >().toEqualTypeOf<6>()
  })
})
