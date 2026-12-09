import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { calculateSpotAvailableMargin } from './calculateSpotAvailableMargin.js'

const usdc = {
  coin: 'USDC',
  token: 0,
  total: '36.30',
  hold: '2.39',
  entryNtl: '0',
}
const usdt = {
  coin: 'USDT0',
  token: 268,
  total: '0',
  hold: '1.50',
  entryNtl: '0',
}

describe('calculateSpotAvailableMargin', () => {
  it('nets a negative contribution and excludes non-margin and outcome tokens', () => {
    const purr = { ...usdc, coin: 'PURR', token: 1 }
    const outcome = { ...usdc, coin: '#10', token: 100_000_010 }

    expect(
      calculateSpotAvailableMargin(
        [usdc, usdt, purr, outcome],
        new Set(['0', '268', '100000010'])
      )
    ).toBe('32.41')
  })

  it('reports zero when no spot balance belongs to a margin token', () => {
    expect(calculateSpotAvailableMargin([usdt], new Set(['0']))).toBe('0')
  })

  it.each([
    'total',
    'hold',
  ] as const)('reports an invalid margin-token %s', (field) => {
    expect(() =>
      calculateSpotAvailableMargin(
        [{ ...usdc, [field]: 'abc' }],
        new Set(['0'])
      )
    ).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining(`spotClearinghouseState.${field}`),
      })
    )
  })
})
