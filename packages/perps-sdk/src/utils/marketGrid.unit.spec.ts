import { type Market, PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { snapPriceToMarketGrid, snapSizeToMarketGrid } from './marketGrid.js'

const market = (overrides: Partial<Market> = {}): Market =>
  ({ id: 'BTC', szDecimals: 3, ...overrides }) as Market

describe('snapPriceToMarketGrid', () => {
  it('rounds half-up onto a tick that is not a power of ten', () => {
    expect(
      snapPriceToMarketGrid(market({ priceIncrement: '0.5' }), '100.26', 'X')
    ).toBe('100.5')
  })

  it('rounds onto the priceDecimals grid without an increment', () => {
    expect(
      snapPriceToMarketGrid(market({ priceDecimals: 1 }), '100.25', 'X')
    ).toBe('100.3')
  })

  it('throws ValidationError, with the venue name, without a price grid', () => {
    expect(() => snapPriceToMarketGrid(market(), '100', 'Venue')).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
        message: expect.stringContaining('Venue order prices'),
      })
    )
  })
})

describe('snapSizeToMarketGrid', () => {
  it('truncates onto the size increment', () => {
    expect(
      snapSizeToMarketGrid(market({ sizeIncrement: '0.25' }), '1.74')
    ).toBe('1.5')
  })

  it('truncates onto the szDecimals grid without an increment', () => {
    expect(snapSizeToMarketGrid(market(), '1.2349')).toBe('1.234')
  })
})
