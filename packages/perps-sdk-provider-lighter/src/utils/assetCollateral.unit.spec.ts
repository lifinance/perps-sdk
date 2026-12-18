import { describe, expect, it } from 'vitest'
import { assetMarginModeInt } from './assetCollateral.js'

describe('assetMarginModeInt', () => {
  it('maps enabled → MarginEnabled (1)', () => {
    expect(assetMarginModeInt(true)).toBe(1)
  })

  it('maps disabled → MarginDisabled (0)', () => {
    expect(assetMarginModeInt(false)).toBe(0)
  })
})
