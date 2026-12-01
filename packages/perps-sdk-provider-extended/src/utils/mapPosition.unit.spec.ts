import { createMemoryStorage } from '@lifi/perps-sdk'
import {
  MarginMode,
  PerpsErrorCode,
  type Position,
  PositionSide,
} from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { extendedProvider } from '../ExtendedProvider.js'
import { calculateRoe } from './mapPosition.js'

const position = (overrides: Partial<Position> = {}): Position =>
  ({
    providerId: 'extended',
    marketId: 'BTC-USD',
    side: PositionSide.LONG,
    size: '1',
    entryPrice: '100',
    markPrice: '110',
    unrealizedPnl: '10',
    leverage: '10',
    marginMode: MarginMode.CROSS,
    ...overrides,
  }) as Position

describe('Extended calculateRoe', () => {
  it('gives the initial-margin ROE', () => {
    expect(calculateRoe(position())).toBe('100')
  })

  it.each([
    'size',
    'entryPrice',
  ] as const)('throws ValidationError for a non-decimal %s', (field) => {
    const provider = extendedProvider({ storage: createMemoryStorage() })

    expect(() => provider.calculateRoe(position({ [field]: 'abc' }))).toThrow(
      expect.objectContaining({ code: PerpsErrorCode.ValidationError })
    )
  })
})
