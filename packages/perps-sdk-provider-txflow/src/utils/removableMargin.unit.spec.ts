import {
  MarginMode,
  type Position,
  PositionMarginAdjustment,
  PositionSide,
} from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { positionRemovableMargin } from './removableMargin.js'

const asset = (id: string) => ({
  providerId: 'txflow',
  id,
  displaySymbol: id,
  logoURI: '',
})

const position = (overrides: Partial<Position> = {}): Position => ({
  market: {
    providerId: 'txflow',
    id: '1',
    categoryId: 'txflow',
    baseAsset: asset('BTC'),
    quoteAsset: asset('USDC'),
    positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
  },
  side: PositionSide.LONG,
  size: '0.002',
  entryPrice: '53668.9',
  markPrice: '53739.1',
  unrealizedPnl: '0.156871',
  leverage: '10',
  marginUsed: '60.73378',
  marginMode: MarginMode.ISOLATED,
  ...overrides,
})

describe('positionRemovableMargin', () => {
  it('matches the maxDecrease of preCheckIsolatedMarginAdjust (testnet, 2026-12-03)', () => {
    // margin 60.73378 − 53668.9 × 0.002 / 10; preCheck reported maxDecrease "50.00".
    expect(positionRemovableMargin(position())).toBe('50')
  })

  it('takes an unrealized loss off the headroom', () => {
    expect(positionRemovableMargin(position({ unrealizedPnl: '-10.5' }))).toBe(
      '39.5'
    )
  })

  it('returns 0 when the loss uses up the headroom', () => {
    expect(positionRemovableMargin(position({ unrealizedPnl: '-60' }))).toBe(
      '0'
    )
  })

  it('returns undefined for a cross position', () => {
    expect(
      positionRemovableMargin(position({ marginMode: MarginMode.CROSS }))
    ).toBeUndefined()
  })

  it('returns undefined without a leverage', () => {
    expect(
      positionRemovableMargin(position({ leverage: undefined }))
    ).toBeUndefined()
  })
})
