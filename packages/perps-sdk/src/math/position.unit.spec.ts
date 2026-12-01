import {
  MarginMode,
  PerpsErrorCode,
  type PerpsMarket,
  type Position,
  PositionMarginAdjustment,
  PositionSide,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import { isDecimalStringGreaterThan } from '../decimal/compare.js'
import type { LiquidationEstimateParams } from '../types/provider.js'
import {
  buildPosition,
  calculateEffectiveLeverage,
  calculateInitialMarginRoe,
  calculateLiquidationDistance,
  calculateNotionalValue,
  calculatePositionRoe,
  calculateRealizedPnl,
  calculateRequiredMargin,
  calculateRoe,
  calculateUnrealizedPnl,
  estimateAverageEntryPrice,
  estimateLiquidationPrice,
  estimateLiquidationPriceAtMarketRate,
  estimateNewLeverage,
  estimateOrderLiquidationPrice,
  estimateUnrealizedPnl,
  isPositionMarginAdjustable,
  isPositionMarginRemovable,
  remarkPositionRoe,
  remarkPositionValues,
  safeCalculateEffectiveLeverage,
  safeCalculateInitialMarginRoe,
  safeCalculateLiquidationDistance,
  safeCalculateNotionalValue,
  safeCalculateRealizedPnl,
  safeCalculateRequiredMargin,
  safeCalculateRoe,
  safeCalculateUnrealizedPnl,
  safeEstimateAverageEntryPrice,
  safeEstimateLiquidationPrice,
  safeEstimateNewLeverage,
  safeEstimateOrderLiquidationPrice,
  safeEstimateUnrealizedPnl,
  safeWouldImmediatelyLiquidate,
  wouldImmediatelyLiquidate,
} from './position.js'

describe('calculateNotionalValue', () => {
  it('should calculate notional for positive size', () => {
    expect(calculateNotionalValue('0.5', '60000')).toBe('30000')
  })

  it('should use absolute value for negative size (short)', () => {
    expect(calculateNotionalValue('-0.5', '60000')).toBe('30000')
  })

  it('should return zero for zero size', () => {
    expect(calculateNotionalValue('0', '60000')).toBe('0')
  })

  it('should return zero for zero price', () => {
    expect(calculateNotionalValue('1', '0')).toBe('0')
  })

  it('should handle fractional sizes', () => {
    expect(calculateNotionalValue('0.001', '95000')).toBe('95')
  })
})

describe('calculateUnrealizedPnl', () => {
  it('should calculate positive PnL for profitable long', () => {
    // Long 1 BTC, entry $50k, now $55k = +$5000
    expect(calculateUnrealizedPnl('50000', '55000', '1')).toBe('5000')
  })

  it('should calculate negative PnL for losing long', () => {
    // Long 1 BTC, entry $50k, now $45k = -$5000
    expect(calculateUnrealizedPnl('50000', '45000', '1')).toBe('-5000')
  })

  it('should calculate positive PnL for profitable short', () => {
    // Short 1 BTC (size = -1), entry $50k, now $45k = +$5000
    expect(calculateUnrealizedPnl('50000', '45000', '-1')).toBe('5000')
  })

  it('should calculate negative PnL for losing short', () => {
    // Short 1 BTC (size = -1), entry $50k, now $55k = -$5000
    expect(calculateUnrealizedPnl('50000', '55000', '-1')).toBe('-5000')
  })

  it('should return zero when price unchanged', () => {
    expect(calculateUnrealizedPnl('50000', '50000', '1')).toBe('0')
  })

  it('should return zero for zero size', () => {
    expect(calculateUnrealizedPnl('50000', '55000', '0')).toBe('0')
  })

  it('should scale with position size', () => {
    expect(calculateUnrealizedPnl('50000', '55000', '1')).toBe('5000')
    expect(calculateUnrealizedPnl('50000', '55000', '2')).toBe('10000')
  })
})

describe('calculateRoe', () => {
  it('should calculate ROE percentage', () => {
    // $500 profit on $1000 margin = 50%
    expect(calculateRoe('500', '1000')).toBe('50')
  })

  it('should handle negative PnL', () => {
    expect(calculateRoe('-200', '1000')).toBe('-20')
  })

  it('throws a ValidationError that names a zero margin', () => {
    expect(() => calculateRoe('500', '0')).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
        message: '`margin` must not be zero.',
      })
    )
    expect(safeCalculateRoe('500', '0')).toBeUndefined()
  })

  it('should handle 100% gain', () => {
    expect(calculateRoe('1000', '1000')).toBe('100')
  })

  it('should handle gains exceeding margin (leveraged)', () => {
    // 10x leverage: $10,000 profit on $1,000 margin = 1000% ROE
    expect(calculateRoe('10000', '1000')).toBe('1000')
  })

  it('should handle very small margin', () => {
    expect(calculateRoe('1', '0.01')).toBe('10000')
  })

  it('should handle zero PnL', () => {
    expect(calculateRoe('0', '1000')).toBe('0')
  })
})

describe('calculateInitialMarginRoe', () => {
  it.each([
    ['50', '1', '250'],
    ['-50', '1', '-250'],
    ['50', '-1', '250'],
    ['-50', '-1', '-250'],
  ])('calculates signed-size profit and loss', (pnl, size, expected) => {
    expect(calculateInitialMarginRoe(pnl, size, '100', '5')).toBe(expected)
  })

  it('returns zero for zero PnL', () => {
    expect(calculateInitialMarginRoe('0', '1', '100', '5')).toBe('0')
  })

  it('calculates the precise ZRO fixture', () => {
    expect(calculateInitialMarginRoe('49.13981', '-214.3', '1.7265', '5')).toBe(
      '66.40713188866856699368994668624562976813'
    )
  })

  it.each([
    ['size', '0', '100', '5'],
    ['size', '-0.0', '100', '5'],
    ['entryPrice', '1', '0', '5'],
    ['entryPrice', '1', '-100', '5'],
    ['leverage', '1', '100', '0'],
    ['leverage', '1', '100', '-5'],
  ])('rejects invalid %s values', (parameter, size, entryPrice, leverage) => {
    expect(() =>
      calculateInitialMarginRoe('1', size, entryPrice, leverage)
    ).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
        message: expect.stringContaining(`\`${parameter}\``),
      })
    )
    expect(
      safeCalculateInitialMarginRoe('1', size, entryPrice, leverage)
    ).toBeUndefined()
  })

  it.each([
    ['pnl', 'bad', '1', '100', '5'],
    ['size', '1', 'bad', '100', '5'],
    ['entryPrice', '1', '1', 'bad', '5'],
    ['leverage', '1', '1', '100', 'bad'],
  ])('names malformed %s input', (parameter, pnl, size, entryPrice, leverage) => {
    expect(() =>
      calculateInitialMarginRoe(pnl, size, entryPrice, leverage)
    ).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
        message: expect.stringContaining(`\`${parameter}\``),
      })
    )
    expect(
      safeCalculateInitialMarginRoe(pnl, size, entryPrice, leverage)
    ).toBeUndefined()
  })

  it('returns a result from the safe function on valid input', () => {
    expect(safeCalculateInitialMarginRoe('50', '1', '100', '5')).toBe('250')
  })
})

describe('calculateRequiredMargin', () => {
  it('should calculate margin from notional and leverage', () => {
    // $10,000 notional at 10x = $1,000 margin
    expect(calculateRequiredMargin('10000', '10')).toBe('1000')
  })

  it('should return full notional at 1x', () => {
    expect(calculateRequiredMargin('5000', '1')).toBe('5000')
  })

  it('should handle high leverage', () => {
    expect(calculateRequiredMargin('100000', '100')).toBe('1000')
  })

  it('should return zero for zero notional', () => {
    expect(calculateRequiredMargin('0', '10')).toBe('0')
  })

  it('throws a ValidationError when leverage is zero', () => {
    expect(() => calculateRequiredMargin('10000', '0')).toThrow(
      expect.objectContaining({ code: PerpsErrorCode.ValidationError })
    )
  })
})

describe('calculateLiquidationDistance', () => {
  it('should calculate distance for a long below current price', () => {
    // liq $45k, current $50k = 10% away
    expect(
      calculateLiquidationDistance({
        liquidationPrice: '45000',
        currentPrice: '50000',
      })
    ).toBe('10')
  })

  it('should calculate distance for a short above current price', () => {
    // liq $55k, current $50k = 10% away
    expect(
      calculateLiquidationDistance({
        liquidationPrice: '55000',
        currentPrice: '50000',
      })
    ).toBe('10')
  })

  it('should return zero when prices are equal', () => {
    expect(
      calculateLiquidationDistance({
        liquidationPrice: '50000',
        currentPrice: '50000',
      })
    ).toBe('0')
  })

  it('throws a ValidationError that names a zero current price', () => {
    expect(() =>
      calculateLiquidationDistance({
        liquidationPrice: '45000',
        currentPrice: '0',
      })
    ).toThrow('`currentPrice` must not be zero.')
  })

  it('should return zero when liquidation price is zero', () => {
    // No liquidation price yet (e.g. unset) reads as 100% away, not a guard case
    expect(
      calculateLiquidationDistance({
        liquidationPrice: '0',
        currentPrice: '50000',
      })
    ).toBe('100')
  })
})

describe('calculateEffectiveLeverage', () => {
  it('should calculate leverage from notional and margin', () => {
    // $10,000 notional on $1,000 margin = 10x
    expect(
      calculateEffectiveLeverage({
        positionValueUsd: '10000',
        marginUsd: '1000',
      })
    ).toBe('10')
  })

  it('should return 1x when notional equals margin', () => {
    expect(
      calculateEffectiveLeverage({
        positionValueUsd: '5000',
        marginUsd: '5000',
      })
    ).toBe('1')
  })

  it('throws a ValidationError that names a zero margin', () => {
    expect(() =>
      calculateEffectiveLeverage({ positionValueUsd: '10000', marginUsd: '0' })
    ).toThrow('`marginUsd` must not be zero.')
  })

  it('should return zero for zero notional', () => {
    expect(
      calculateEffectiveLeverage({ positionValueUsd: '0', marginUsd: '1000' })
    ).toBe('0')
  })

  it('should handle negative margin', () => {
    // A liquidated/underwater position can report negative margin; the sign
    // carries through rather than being guarded.
    expect(
      calculateEffectiveLeverage({
        positionValueUsd: '10000',
        marginUsd: '-1000',
      })
    ).toBe('-10')
  })
})

describe('estimateLiquidationPrice', () => {
  it('estimates a long liquidation below entry', () => {
    // entry * (1 - 1/leverage) / (1 - mmr) = 100 * 0.9 / 0.99
    const liq = estimateLiquidationPrice({
      entryPrice: '100',
      leverage: '10',
      isLong: true,
      maintenanceMarginRate: '0.01',
    })
    expect(liq).toBe('90.9090909090909090909090909090909090909091')
  })

  it('estimates a short liquidation above entry', () => {
    // entry * (1 + 1/leverage) / (1 + mmr) = 100 * 1.1 / 1.01
    const liq = estimateLiquidationPrice({
      entryPrice: '100',
      leverage: '10',
      isLong: false,
      maintenanceMarginRate: '0.01',
    })
    expect(liq).toBe('108.9108910891089108910891089108910891089109')
  })

  it('throws a ValidationError that names a zero leverage', () => {
    const params = {
      entryPrice: '100',
      leverage: '0',
      isLong: true,
      maintenanceMarginRate: '0.01',
    }
    expect(() => estimateLiquidationPrice(params)).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
        message: '`leverage` must not be zero.',
      })
    )
    expect(safeEstimateLiquidationPrice(params)).toBeUndefined()
  })

  it.each([
    { isLong: true, maintenanceMarginRate: '1' },
    { isLong: false, maintenanceMarginRate: '-1' },
  ])('throws a ValidationError for a zero denominator (%o)', (input) => {
    expect(() =>
      estimateLiquidationPrice({ entryPrice: '100', leverage: '10', ...input })
    ).toThrow(
      `\`maintenanceMarginRate\` must not be ${input.maintenanceMarginRate} for this side.`
    )
  })

  it.each([
    true,
    false,
  ])('returns undefined when 1 / leverage is below the maintenance margin rate (isLong %s)', (isLong) => {
    expect(
      estimateLiquidationPrice({
        entryPrice: '86130.49',
        leverage: '40',
        isLong,
        maintenanceMarginRate: '0.05',
      })
    ).toBeUndefined()
  })

  it.each([
    true,
    false,
  ])('returns undefined when 1 / leverage equals the maintenance margin rate (isLong %s)', (isLong) => {
    expect(
      estimateLiquidationPrice({
        entryPrice: '100',
        leverage: '20',
        isLong,
        maintenanceMarginRate: '0.05',
      })
    ).toBeUndefined()
  })

  it.each([
    { leverage: '1', maintenanceMarginRate: '0.5' },
    { leverage: '10', maintenanceMarginRate: '0.01' },
    { leverage: '19.99', maintenanceMarginRate: '0.05' },
    { leverage: '99', maintenanceMarginRate: '0.01' },
  ])('gives a long result below entry and a short result above entry (%o)', (input) => {
    const entryPrice = '86130.49'
    const long = estimateLiquidationPrice({
      entryPrice,
      isLong: true,
      ...input,
    })
    const short = estimateLiquidationPrice({
      entryPrice,
      isLong: false,
      ...input,
    })
    expect(long).toBeDefined()
    expect(short).toBeDefined()
    expect(isDecimalStringGreaterThan(entryPrice, long!)).toBe(true)
    expect(isDecimalStringGreaterThan(short!, entryPrice)).toBe(true)
  })

  it('throws a ValidationError for an input that does not match the decimal pattern before the margin check', () => {
    expect(() =>
      estimateLiquidationPrice({
        entryPrice: '100',
        leverage: 'abc',
        isLong: true,
        maintenanceMarginRate: '0.05',
      })
    ).toThrow(expect.objectContaining({ code: PerpsErrorCode.ValidationError }))
  })

  describe('with a current position', () => {
    const current = { size: '1', entryPrice: '90000', margin: '9000' }

    it('blends a long add into the current position', () => {
      // equity at 100000 = 9000 + 1 × (100000 − 90000) + 100000 ÷ 10 = 29000
      // margin available = 29000 − 0.01 × 2 × 100000 = 27000, per unit 13500
      // liq = 100000 − 13500 / 0.99
      expect(
        estimateLiquidationPrice({
          entryPrice: '100000',
          leverage: '10',
          isLong: true,
          maintenanceMarginRate: '0.01',
          size: '1',
          current,
        })
      ).toBe('86363.6363636363636363636363636363636363636364')
    })

    it('blends a short add into the current position', () => {
      // equity at 100000 = 11000 − 1 × (100000 − 110000) + 100000 ÷ 10 = 31000
      // margin available = 31000 − 2000 = 29000, per unit 14500
      // liq = 100000 + 14500 / 1.01
      expect(
        estimateLiquidationPrice({
          entryPrice: '100000',
          leverage: '10',
          isLong: false,
          maintenanceMarginRate: '0.01',
          size: '1',
          current: { size: '1', entryPrice: '110000', margin: '11000' },
        })
      ).toBe('114356.4356435643564356435643564356435643564356')
    })

    it('gives the single-position result for a zero current size and margin', () => {
      const params = {
        entryPrice: '100',
        leverage: '10',
        isLong: true,
        maintenanceMarginRate: '0.01',
      }
      expect(
        estimateLiquidationPrice({
          ...params,
          size: '3',
          current: { size: '0', entryPrice: '0', margin: '0' },
        })
      ).toBe(estimateLiquidationPrice(params))
    })

    it('returns undefined when the blended position has no margin above maintenance', () => {
      // equity at 50000 = 9000 + (50000 − 90000) + 5000 < 0
      expect(
        estimateLiquidationPrice({
          entryPrice: '50000',
          leverage: '10',
          isLong: true,
          maintenanceMarginRate: '0.01',
          size: '1',
          current,
        })
      ).toBeUndefined()
    })

    it('throws a ValidationError when size is absent', () => {
      expect(() =>
        estimateLiquidationPrice({
          entryPrice: '100000',
          leverage: '10',
          isLong: true,
          maintenanceMarginRate: '0.01',
          current,
        })
      ).toThrow(
        expect.objectContaining({
          code: PerpsErrorCode.ValidationError,
          message: '`size` is required with `current`.',
        })
      )
    })

    it('throws a ValidationError when the blended size is not positive', () => {
      expect(() =>
        estimateLiquidationPrice({
          entryPrice: '100000',
          leverage: '10',
          isLong: true,
          maintenanceMarginRate: '0.01',
          size: '0',
          current: { ...current, size: '0' },
        })
      ).toThrow('`size + current.size` must be positive.')
    })
  })
})

describe('estimateLiquidationPriceAtMarketRate', () => {
  const market = (overrides: Partial<PerpsMarket>): PerpsMarket => ({
    providerId: 'lighter',
    id: '1',
    categoryId: 'lighter',
    baseAsset: {
      providerId: 'lighter',
      id: '1',
      displaySymbol: 'BTC',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'lighter',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
    szDecimals: 5,
    priceDecimals: 1,
    maxLeverage: 50,
    onlyIsolated: false,
    positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
    maintenanceMarginRate: '0.012',
    ...overrides,
  })

  const order = (
    overrides: Partial<LiquidationEstimateParams>
  ): LiquidationEstimateParams => ({
    entryPrice: '61729.6',
    leverage: '10',
    isLong: true,
    marginMode: MarginMode.ISOLATED,
    ...overrides,
  })

  it('estimates a long liquidation from the market maintenance margin rate', () => {
    // entry * (1 - 1/leverage) / (1 - mmr) = 61729.6 * 0.9 / 0.988
    const liq = estimateLiquidationPriceAtMarketRate(market({}), order({}))
    expect(Number(liq)).toBeCloseTo(56231.417, 2)
  })

  it('estimates a short liquidation from the market maintenance margin rate', () => {
    // entry * (1 + 1/leverage) / (1 + mmr) = 61729.6 * 1.1 / 1.012
    const liq = estimateLiquidationPriceAtMarketRate(
      market({}),
      order({ isLong: false })
    )
    expect(Number(liq)).toBeCloseTo(67097.391, 2)
  })

  it('gives an exact result for a market with a round rate', () => {
    // entry * (1 - 1/leverage) / (1 - mmr) = 95 * 0.9 / 0.95
    expect(
      estimateLiquidationPriceAtMarketRate(
        market({ maintenanceMarginRate: '0.05' }),
        order({ entryPrice: '95' })
      )
    ).toBe('90')
  })

  it('returns undefined when the market carries no maintenanceMarginRate', () => {
    expect(
      estimateLiquidationPriceAtMarketRate(
        market({ maintenanceMarginRate: undefined }),
        order({})
      )
    ).toBeUndefined()
  })

  it.each([
    true,
    false,
  ])('returns undefined when 1 / leverage is at or below the market rate (isLong %s)', (isLong) => {
    const ondoLike = market({ maintenanceMarginRate: '0.05' })
    expect(
      estimateLiquidationPriceAtMarketRate(
        ondoLike,
        order({ entryPrice: '86130.49', leverage: '40', isLong })
      )
    ).toBeUndefined()
    expect(
      estimateLiquidationPriceAtMarketRate(
        ondoLike,
        order({ entryPrice: '86130.49', leverage: '20', isLong })
      )
    ).toBeUndefined()
  })

  it('throws a ValidationError for zero leverage', () => {
    expect(() =>
      estimateLiquidationPriceAtMarketRate(market({}), order({ leverage: '0' }))
    ).toThrow('`leverage` must not be zero.')
  })

  describe('with the margin mode and the open position', () => {
    const position = (overrides: Partial<Position>): Position => ({
      market: market({}),
      side: PositionSide.LONG,
      size: '1',
      entryPrice: '90000',
      markPrice: '100000',
      liquidationPrice: '81000',
      unrealizedPnl: '10000',
      marginUsed: '9000',
      marginMode: MarginMode.ISOLATED,
      ...overrides,
    })
    const rate = market({ maintenanceMarginRate: '0.01' })
    const add = (overrides: Partial<LiquidationEstimateParams>) =>
      order({ entryPrice: '100000', size: '1', ...overrides })

    it('returns undefined for a cross order', () => {
      expect(
        estimateLiquidationPriceAtMarketRate(
          rate,
          order({ marginMode: MarginMode.CROSS })
        )
      ).toBeUndefined()
    })

    it('returns undefined for an isolated order on a cross position', () => {
      expect(
        estimateLiquidationPriceAtMarketRate(
          rate,
          add({ position: position({ marginMode: MarginMode.CROSS }) })
        )
      ).toBeUndefined()
    })

    it('returns undefined for an order against the side of the position', () => {
      expect(
        estimateLiquidationPriceAtMarketRate(
          rate,
          add({ isLong: false, position: position({}) })
        )
      ).toBeUndefined()
    })

    it('blends a long add into the position with marginUsed as the collateral', () => {
      // equity at 100000 = 9000 + 1 × (100000 − 90000) + 100000 ÷ 10 = 29000
      // margin available = 29000 − 0.01 × 2 × 100000 = 27000, per unit 13500
      // liq = 100000 − 13500 / 0.99
      expect(
        estimateLiquidationPriceAtMarketRate(
          rate,
          add({ position: position({}) })
        )
      ).toBe('86363.6363636363636363636363636363636363636364')
    })

    it('blends a short add into the position with marginUsed as the collateral', () => {
      // equity at 100000 = 11000 − 1 × (100000 − 110000) + 100000 ÷ 10 = 31000
      // margin available = 31000 − 2000 = 29000, per unit 14500
      // liq = 100000 + 14500 / 1.01
      expect(
        estimateLiquidationPriceAtMarketRate(
          rate,
          add({
            isLong: false,
            position: position({
              side: PositionSide.SHORT,
              entryPrice: '110000',
              marginUsed: '11000',
            }),
          })
        )
      ).toBe('114356.4356435643564356435643564356435643564356')
    })

    it('throws a ValidationError for a position without a size', () => {
      expect(() =>
        estimateLiquidationPriceAtMarketRate(
          rate,
          order({ entryPrice: '100000', position: position({}) })
        )
      ).toThrow('`size` is required with `position`.')
    })
  })
})

describe('estimateOrderLiquidationPrice', () => {
  const position: Position = {
    market: {
      providerId: 'lighter',
      id: '1',
      categoryId: 'lighter',
      baseAsset: {
        providerId: 'lighter',
        id: '1',
        displaySymbol: 'BTC',
        logoURI: '',
      },
      quoteAsset: {
        providerId: 'lighter',
        id: 'USDC',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
    },
    side: PositionSide.LONG,
    size: '1',
    entryPrice: '90000',
    markPrice: '100000',
    liquidationPrice: '81000',
    unrealizedPnl: '10000',
    marginUsed: '9000',
    marginMode: MarginMode.ISOLATED,
  }
  const add: LiquidationEstimateParams = {
    entryPrice: '100000',
    leverage: '10',
    isLong: true,
    marginMode: MarginMode.ISOLATED,
    size: '1',
    position,
  }
  const venue = () => ({
    maintenanceMarginRate: vi.fn(() => '0.01'),
    positionCollateral: vi.fn(({ marginUsed }: Position) => marginUsed),
  })

  it('reads the collateral of the position from the venue', () => {
    const { maintenanceMarginRate } = venue()
    const positionCollateral = vi.fn(() => '8000')
    // equity at 100000 = 8000 + 1 × (100000 − 90000) + 100000 ÷ 10 = 28000
    // margin available = 28000 − 0.01 × 2 × 100000 = 26000, per unit 13000
    expect(
      estimateOrderLiquidationPrice(add, {
        maintenanceMarginRate,
        positionCollateral,
      })
    ).toBe('86868.6868686868686868686868686868686868686869')
    expect(positionCollateral).toHaveBeenCalledWith(position)
  })

  it('estimates a new position without reading the collateral', () => {
    const { maintenanceMarginRate, positionCollateral } = venue()
    expect(
      estimateOrderLiquidationPrice(
        { ...add, position: undefined },
        { maintenanceMarginRate, positionCollateral }
      )
    ).toBe(
      estimateLiquidationPrice({
        entryPrice: '100000',
        leverage: '10',
        isLong: true,
        maintenanceMarginRate: '0.01',
      })
    )
    expect(positionCollateral).not.toHaveBeenCalled()
  })

  it.each([
    { name: 'a cross order', params: { ...add, marginMode: MarginMode.CROSS } },
    {
      name: 'a cross position',
      params: {
        ...add,
        position: { ...position, marginMode: MarginMode.CROSS },
      },
    },
    {
      name: 'an order against the side of the position',
      params: { ...add, isLong: false },
    },
  ])('returns undefined for $name without reading the venue', ({ params }) => {
    const { maintenanceMarginRate, positionCollateral } = venue()
    expect(
      estimateOrderLiquidationPrice(params, {
        maintenanceMarginRate,
        positionCollateral,
      })
    ).toBeUndefined()
    expect(maintenanceMarginRate).not.toHaveBeenCalled()
    expect(positionCollateral).not.toHaveBeenCalled()
  })

  it('throws a ValidationError that names size and position', () => {
    expect(() =>
      estimateOrderLiquidationPrice({ ...add, size: undefined }, venue())
    ).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
        message: '`size` is required with `position`.',
      })
    )
  })

  it('safeEstimateOrderLiquidationPrice gives undefined and warns', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(
      safeEstimateOrderLiquidationPrice({ ...add, size: undefined }, venue())
    ).toBeUndefined()
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe('estimateAverageEntryPrice', () => {
  it('weighted-averages current and new fill price', () => {
    // 1 BTC @ 100, add 1 BTC @ 200 => 150
    const avg = estimateAverageEntryPrice({
      currentSize: '1',
      currentEntry: '100',
      addSize: '1',
      fillPrice: '200',
    })
    expect(avg).toBe('150')
  })

  it('weights by size, not by USD', () => {
    // 3 BTC @ 100, add 1 BTC @ 200 => (3*100 + 1*200)/4 = 125
    const avg = estimateAverageEntryPrice({
      currentSize: '3',
      currentEntry: '100',
      addSize: '1',
      fillPrice: '200',
    })
    expect(avg).toBe('125')
  })

  it('returns the fill price when there is no existing size', () => {
    const avg = estimateAverageEntryPrice({
      currentSize: '0',
      currentEntry: '0',
      addSize: '2',
      fillPrice: '50',
    })
    expect(avg).toBe('50')
  })

  it('returns the current entry when add size is zero', () => {
    const avg = estimateAverageEntryPrice({
      currentSize: '5',
      currentEntry: '123.45',
      addSize: '0',
      fillPrice: '999',
    })
    expect(avg).toBe('123.45')
  })

  it('throws a ValidationError when the combined size is not positive', () => {
    expect(() =>
      estimateAverageEntryPrice({
        currentSize: '0',
        currentEntry: '0',
        addSize: '0',
        fillPrice: '0',
      })
    ).toThrow('`currentSize + addSize` must be positive.')
  })

  it.each([
    { currentEntry: 'NaN', fillPrice: '100' },
    { currentEntry: '100', fillPrice: 'Infinity' },
  ])('throws a ValidationError for a non-decimal price ($currentEntry, $fillPrice)', (prices) => {
    expect(() =>
      estimateAverageEntryPrice({ currentSize: '1', addSize: '1', ...prices })
    ).toThrow(expect.objectContaining({ code: PerpsErrorCode.ValidationError }))
  })
})

describe('estimateNewLeverage', () => {
  it('recomputes leverage from combined notional and margin', () => {
    // current 10x: $1000 notional / $100 margin
    // add: $500 notional / $50 margin (also 10x)
    // total: $1500 / $150 = 10x
    const lev = estimateNewLeverage({
      currentNotional: '1000',
      currentMargin: '100',
      addNotional: '500',
      addMargin: '50',
    })
    expect(lev).toBe('10')
  })

  it('blends differing leverages correctly', () => {
    // current 5x: $500 / $100, add 20x: $400 / $20
    // total: $900 / $120 = 7.5x
    const lev = estimateNewLeverage({
      currentNotional: '500',
      currentMargin: '100',
      addNotional: '400',
      addMargin: '20',
    })
    expect(lev).toBe('7.5')
  })

  it('throws a ValidationError when the total margin is not positive', () => {
    expect(() =>
      estimateNewLeverage({
        currentNotional: '0',
        currentMargin: '0',
        addNotional: '0',
        addMargin: '0',
      })
    ).toThrow('`currentMargin + addMargin` must be positive.')
  })
})

describe('estimateUnrealizedPnl', () => {
  it('positive for long when mark > entry', () => {
    const pnl = estimateUnrealizedPnl({
      entryPrice: '100',
      markPrice: '110',
      size: '2',
      isLong: true,
    })
    expect(pnl).toBe('20')
  })

  it('negative for long when mark < entry', () => {
    const pnl = estimateUnrealizedPnl({
      entryPrice: '100',
      markPrice: '90',
      size: '2',
      isLong: true,
    })
    expect(pnl).toBe('-20')
  })

  it('positive for short when mark < entry', () => {
    const pnl = estimateUnrealizedPnl({
      entryPrice: '100',
      markPrice: '90',
      size: '2',
      isLong: false,
    })
    expect(pnl).toBe('20')
  })

  it('negative for short when mark > entry', () => {
    const pnl = estimateUnrealizedPnl({
      entryPrice: '100',
      markPrice: '110',
      size: '2',
      isLong: false,
    })
    expect(pnl).toBe('-20')
  })

  it('zero when mark equals entry', () => {
    expect(
      estimateUnrealizedPnl({
        entryPrice: '100',
        markPrice: '100',
        size: '5',
        isLong: true,
      })
    ).toBe('0')
  })
})

describe('calculateRealizedPnl', () => {
  it('locks in profit on a winning long close', () => {
    // 1 BTC long @ 100, close at 150 => +50
    const r = calculateRealizedPnl({
      entryPrice: '100',
      closePrice: '150',
      closeSize: '1',
      isLong: true,
    })
    expect(r).toBe('50')
  })

  it('locks in loss on a losing long close', () => {
    const r = calculateRealizedPnl({
      entryPrice: '100',
      closePrice: '80',
      closeSize: '2',
      isLong: true,
    })
    expect(r).toBe('-40')
  })

  it('locks in profit on a winning short close', () => {
    // 2 BTC short @ 100, close at 80 => +40
    const r = calculateRealizedPnl({
      entryPrice: '100',
      closePrice: '80',
      closeSize: '2',
      isLong: false,
    })
    expect(r).toBe('40')
  })

  it('locks in loss on a losing short close', () => {
    const r = calculateRealizedPnl({
      entryPrice: '100',
      closePrice: '120',
      closeSize: '1',
      isLong: false,
    })
    expect(r).toBe('-20')
  })
})

describe('exact decimal results', () => {
  it('calculateNotionalValue', () => {
    expect(calculateNotionalValue('0.1', '3')).toBe('0.3')
    expect(calculateNotionalValue('-0.1', '3')).toBe('0.3')
  })

  it('calculateUnrealizedPnl', () => {
    expect(calculateUnrealizedPnl('0.1', '0.3', '1')).toBe('0.2')
  })

  it('calculateRoe', () => {
    expect(calculateRoe('0.3', '0.1')).toBe('300')
  })

  it('calculateRequiredMargin', () => {
    expect(calculateRequiredMargin('0.3', '3')).toBe('0.1')
  })

  it('calculateEffectiveLeverage', () => {
    expect(
      calculateEffectiveLeverage({ positionValueUsd: '0.3', marginUsd: '0.1' })
    ).toBe('3')
    expect(
      calculateEffectiveLeverage({ positionValueUsd: '0.7', marginUsd: '0.1' })
    ).toBe('7')
  })

  it('estimateUnrealizedPnl', () => {
    expect(
      estimateUnrealizedPnl({
        entryPrice: '0.1',
        markPrice: '0.3',
        size: '1',
        isLong: true,
      })
    ).toBe('0.2')
  })

  it('calculateRealizedPnl', () => {
    expect(
      calculateRealizedPnl({
        entryPrice: '0.1',
        closePrice: '0.3',
        closeSize: '2',
        isLong: false,
      })
    ).toBe('-0.4')
  })

  it('estimateAverageEntryPrice', () => {
    expect(
      estimateAverageEntryPrice({
        currentSize: '0.1',
        currentEntry: '0.7',
        addSize: '0.2',
        fillPrice: '0.7',
      })
    ).toBe('0.7')
  })

  it('estimateNewLeverage', () => {
    expect(
      estimateNewLeverage({
        currentNotional: '0.1',
        currentMargin: '0.1',
        addNotional: '0.2',
        addMargin: '0.1',
      })
    ).toBe('1.5')
    expect(
      estimateNewLeverage({
        currentNotional: '0.7',
        currentMargin: '0.1',
        addNotional: '0.2',
        addMargin: '0.2',
      })
    ).toBe('3')
  })

  it('estimateLiquidationPrice', () => {
    expect(
      estimateLiquidationPrice({
        entryPrice: '0.3',
        leverage: '10',
        isLong: false,
        maintenanceMarginRate: '0.02',
      })
    ).toBe('0.3235294117647058823529411764705882352941')
    expect(
      estimateLiquidationPrice({
        entryPrice: '1.1',
        leverage: '20',
        isLong: false,
        maintenanceMarginRate: '0.01',
      })
    ).toBe('1.1435643564356435643564356435643564356436')
  })
})

describe('non-decimal inputs', () => {
  it.each([
    'NaN',
    'Infinity',
    'abc',
  ])('throws a ValidationError for %s', (bad) => {
    const validationError = expect.objectContaining({
      code: PerpsErrorCode.ValidationError,
    })
    expect(() => calculateNotionalValue(bad, '1')).toThrow(validationError)
    expect(() => calculateUnrealizedPnl('1', bad, '1')).toThrow(validationError)
    expect(() => calculateRoe(bad, '1')).toThrow(validationError)
    expect(() => calculateRequiredMargin(bad, '2')).toThrow(validationError)
    expect(() =>
      calculateLiquidationDistance({ liquidationPrice: bad, currentPrice: '1' })
    ).toThrow(validationError)
    expect(() =>
      calculateEffectiveLeverage({ positionValueUsd: bad, marginUsd: '1' })
    ).toThrow(validationError)
    expect(() =>
      estimateLiquidationPrice({
        entryPrice: bad,
        leverage: '10',
        isLong: true,
        maintenanceMarginRate: '0.01',
      })
    ).toThrow(validationError)
    expect(() =>
      estimateAverageEntryPrice({
        currentSize: bad,
        currentEntry: '100',
        addSize: '1',
        fillPrice: '100',
      })
    ).toThrow(validationError)
    expect(() =>
      estimateNewLeverage({
        currentNotional: bad,
        currentMargin: '1',
        addNotional: '1',
        addMargin: '1',
      })
    ).toThrow(validationError)
    expect(() =>
      estimateUnrealizedPnl({
        entryPrice: bad,
        markPrice: '1',
        size: '1',
        isLong: true,
      })
    ).toThrow(validationError)
    expect(() =>
      calculateRealizedPnl({
        entryPrice: bad,
        closePrice: '1',
        closeSize: '1',
        isLong: true,
      })
    ).toThrow(validationError)
    expect(() =>
      wouldImmediatelyLiquidate({
        liquidationPrice: bad,
        currentPrice: '1',
        isLong: true,
      })
    ).toThrow(validationError)
  })
})

describe('safe position formulas', () => {
  it('give the result of the throwing form for a valid input', () => {
    expect(safeCalculateNotionalValue('0.5', '60000')).toBe('30000')
    expect(safeCalculateUnrealizedPnl('50000', '55000', '1')).toBe('5000')
    expect(safeCalculateRoe('500', '1000')).toBe('50')
    expect(safeCalculateRequiredMargin('10000', '10')).toBe('1000')
    expect(
      safeCalculateLiquidationDistance({
        liquidationPrice: '45000',
        currentPrice: '50000',
      })
    ).toBe('10')
    expect(
      safeCalculateEffectiveLeverage({
        positionValueUsd: '10000',
        marginUsd: '1000',
      })
    ).toBe('10')
    expect(
      safeEstimateAverageEntryPrice({
        currentSize: '1',
        currentEntry: '100',
        addSize: '1',
        fillPrice: '200',
      })
    ).toBe('150')
    expect(
      safeEstimateNewLeverage({
        currentNotional: '500',
        currentMargin: '100',
        addNotional: '400',
        addMargin: '20',
      })
    ).toBe('7.5')
    expect(
      safeCalculateRealizedPnl({
        entryPrice: '100',
        closePrice: '150',
        closeSize: '1',
        isLong: true,
      })
    ).toBe('50')
  })

  it('give undefined and log a warning in place of a throw', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    try {
      expect(safeCalculateRequiredMargin('10000', '0')).toBeUndefined()
      expect(safeCalculateNotionalValue('abc', '1')).toBeUndefined()
      expect(
        safeEstimateLiquidationPrice({
          entryPrice: 'abc',
          leverage: '10',
          isLong: true,
          maintenanceMarginRate: '0.01',
        })
      ).toBeUndefined()
      expect(
        safeEstimateUnrealizedPnl({
          entryPrice: 'abc',
          markPrice: '1',
          size: '1',
          isLong: true,
        })
      ).toBeUndefined()
      expect(
        safeWouldImmediatelyLiquidate({
          liquidationPrice: 'abc',
          currentPrice: '1',
          isLong: true,
        })
      ).toBeUndefined()
      expect(warn).toHaveBeenCalledTimes(5)
    } finally {
      warn.mockRestore()
    }
  })
})

describe('wouldImmediatelyLiquidate', () => {
  it.each([
    {
      liquidationPrice: '100',
      currentPrice: '100',
      isLong: true,
      expected: true,
    },
    {
      liquidationPrice: '101',
      currentPrice: '100',
      isLong: true,
      expected: true,
    },
    {
      liquidationPrice: '99',
      currentPrice: '100',
      isLong: true,
      expected: false,
    },
    {
      liquidationPrice: '100',
      currentPrice: '100',
      isLong: false,
      expected: true,
    },
    {
      liquidationPrice: '99',
      currentPrice: '100',
      isLong: false,
      expected: true,
    },
    {
      liquidationPrice: '101',
      currentPrice: '100',
      isLong: false,
      expected: false,
    },
    {
      liquidationPrice: '100',
      currentPrice: '0',
      isLong: true,
      expected: false,
    },
    {
      liquidationPrice: '100',
      currentPrice: '0',
      isLong: false,
      expected: false,
    },
    {
      liquidationPrice: '0',
      currentPrice: '100',
      isLong: true,
      expected: false,
    },
    {
      liquidationPrice: '0',
      currentPrice: '100',
      isLong: false,
      expected: false,
    },
  ])('liq $liquidationPrice at $currentPrice (long: $isLong) is $expected', ({
    expected,
    ...params
  }) => {
    expect(wouldImmediatelyLiquidate(params)).toBe(expected)
  })

  it('composes with estimateLiquidationPrice', () => {
    const liquidates = (leverage: string) => {
      const liquidationPrice = estimateLiquidationPrice({
        entryPrice: '100',
        leverage,
        isLong: true,
        maintenanceMarginRate: '0.03',
      })
      if (liquidationPrice === undefined) {
        throw new Error('expected a liquidation price')
      }
      return wouldImmediatelyLiquidate({
        liquidationPrice,
        currentPrice: '98',
        isLong: true,
      })
    }
    // 25x: 100 - 100 × (0.04 - 0.03) / 0.97 ≈ 98.97, at or above 98
    expect(liquidates('25')).toBe(true)
    expect(liquidates('10')).toBe(false)
  })
})

const position = (
  marginMode: MarginMode,
  positionMarginAdjustment: PositionMarginAdjustment
): Position => ({
  market: {
    providerId: 'hyperliquid',
    id: 'BTC',
    categoryId: 'perps',
    baseAsset: {
      providerId: 'hyperliquid',
      id: 'BTC',
      displaySymbol: 'BTC',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'hyperliquid',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
    positionMarginAdjustment,
  },
  side: PositionSide.LONG,
  size: '1',
  entryPrice: '100000',
  markPrice: '100000',
  liquidationPrice: '90000',
  unrealizedPnl: '0',
  accruedFunding: '0',
  leverage: '10',
  marginUsed: '10000',
  initialMarginRequirement: '10000',
  marginMode,
})

describe('isPositionMarginAdjustable', () => {
  it.each([
    PositionMarginAdjustment.ADD_ONLY,
    PositionMarginAdjustment.ADD_AND_REMOVE,
  ])('permits an adjustment on an isolated %s market', (capability) => {
    expect(
      isPositionMarginAdjustable(position(MarginMode.ISOLATED, capability))
    ).toBe(true)
  })

  it('refuses an adjustment when the market exposes no position margin', () => {
    expect(
      isPositionMarginAdjustable(
        position(MarginMode.ISOLATED, PositionMarginAdjustment.NONE)
      )
    ).toBe(false)
  })

  it.each([
    PositionMarginAdjustment.NONE,
    PositionMarginAdjustment.ADD_ONLY,
    PositionMarginAdjustment.ADD_AND_REMOVE,
  ])('refuses an adjustment on a cross position of a %s market', (capability) => {
    expect(
      isPositionMarginAdjustable(position(MarginMode.CROSS, capability))
    ).toBe(false)
  })
})

describe('isPositionMarginRemovable', () => {
  it('permits a removal on an isolated ADD_AND_REMOVE market', () => {
    expect(
      isPositionMarginRemovable(
        position(MarginMode.ISOLATED, PositionMarginAdjustment.ADD_AND_REMOVE)
      )
    ).toBe(true)
  })

  it.each([
    PositionMarginAdjustment.ADD_ONLY,
    PositionMarginAdjustment.NONE,
  ])('refuses a removal on an isolated %s market', (capability) => {
    expect(
      isPositionMarginRemovable(position(MarginMode.ISOLATED, capability))
    ).toBe(false)
  })

  it('refuses a removal on a cross position of an ADD_AND_REMOVE market', () => {
    expect(
      isPositionMarginRemovable(
        position(MarginMode.CROSS, PositionMarginAdjustment.ADD_AND_REMOVE)
      )
    ).toBe(false)
  })

  it.each([
    [MarginMode.ISOLATED, PositionMarginAdjustment.NONE],
    [MarginMode.ISOLATED, PositionMarginAdjustment.ADD_ONLY],
    [MarginMode.ISOLATED, PositionMarginAdjustment.ADD_AND_REMOVE],
    [MarginMode.CROSS, PositionMarginAdjustment.NONE],
    [MarginMode.CROSS, PositionMarginAdjustment.ADD_ONLY],
    [MarginMode.CROSS, PositionMarginAdjustment.ADD_AND_REMOVE],
  ] as const)('never permits a removal an adjustment forbids (%s, %s)', (marginMode, capability) => {
    const subject = position(marginMode, capability)

    expect(
      isPositionMarginRemovable(subject) && !isPositionMarginAdjustable(subject)
    ).toBe(false)
  })
})

const isolatedPosition = (overrides: Partial<Position> = {}): Position => ({
  ...position(MarginMode.ISOLATED, PositionMarginAdjustment.ADD_AND_REMOVE),
  ...overrides,
})

describe('buildPosition', () => {
  it('calculates provider-independent fields from the mapped position', () => {
    expect(buildPosition(isolatedPosition({ unrealizedPnl: '500' }))).toEqual({
      ...isolatedPosition({ unrealizedPnl: '500' }),
      positionValue: '100000',
      effectiveLeverage: '10',
      liquidationDistance: '10',
    })
  })

  it('keeps a venue positionValue and returnOnEquity', () => {
    const built = buildPosition(
      isolatedPosition({ positionValue: '99999', returnOnEquity: '3.86' })
    )

    expect(built.positionValue).toBe('99999')
    expect(built.returnOnEquity).toBe('3.86')
    expect(built.effectiveLeverage).toBe('10')
  })

  it('takes the size magnitude for the calculated positionValue', () => {
    expect(buildPosition(isolatedPosition({ size: '-2' })).positionValue).toBe(
      '200000'
    )
  })

  it.each([
    ['absent', undefined],
    ['zero', '0'],
    ['not a decimal', 'n/a'],
  ])('leaves positionValue, effectiveLeverage and liquidationDistance absent when markPrice is %s', (_, markPrice) => {
    const { markPrice: _markPrice, ...withoutMark } = isolatedPosition()
    const built = buildPosition(
      markPrice === undefined ? withoutMark : { ...withoutMark, markPrice }
    )

    expect(built).not.toHaveProperty('positionValue')
    expect(built).not.toHaveProperty('effectiveLeverage')
    expect(built).not.toHaveProperty('liquidationDistance')
  })

  it.each([
    '0',
    '-1',
    'none',
  ])('leaves effectiveLeverage absent and retains provider ROE when marginUsed is %j', (marginUsed) => {
    const built = buildPosition(
      isolatedPosition({
        marginUsed,
        unrealizedPnl: '500',
        returnOnEquity: '5',
      })
    )

    expect(built).not.toHaveProperty('effectiveLeverage')
    expect(built.returnOnEquity).toBe('5')
    expect(built.positionValue).toBe('100000')
  })

  it('leaves ROE calculation to the provider even with a native source', () => {
    const built = buildPosition(
      isolatedPosition({
        size: '1',
        entryPrice: '100',
        leverage: '14.3',
        initialMarginFractionBps: '700',
        unrealizedPnl: '7',
      })
    )

    expect(built).not.toHaveProperty('returnOnEquity')
  })

  it('leaves liquidationDistance absent without a liquidationPrice', () => {
    const { liquidationPrice: _, ...withoutLiquidation } = isolatedPosition()

    expect(buildPosition(withoutLiquidation)).not.toHaveProperty(
      'liquidationDistance'
    )
  })

  it.each([
    '0',
    '-1',
  ])('leaves liquidationDistance absent and keeps liquidationPrice %j', (liquidationPrice) => {
    const built = buildPosition(isolatedPosition({ liquidationPrice }))

    expect(built).not.toHaveProperty('liquidationDistance')
    expect(built.liquidationPrice).toBe(liquidationPrice)
  })

  it('drops a stale effectiveLeverage of a built position when marginUsed is not above zero', () => {
    const rebuilt = buildPosition({
      ...buildPosition(isolatedPosition()),
      marginUsed: '0',
    })

    expect(rebuilt).not.toHaveProperty('effectiveLeverage')
    expect(rebuilt.positionValue).toBe('100000')
  })

  it('drops a stale liquidationDistance of a built position without a markPrice', () => {
    const { markPrice: _, ...withoutMark } = buildPosition(isolatedPosition())

    const rebuilt = buildPosition(withoutMark)

    expect(rebuilt).not.toHaveProperty('liquidationDistance')
    expect(rebuilt.effectiveLeverage).toBe('10')
  })

  it.each([
    ['100', '30', '3.33'],
    ['2', '3', '0.67'],
    ['12.45', '10', '1.25'],
    ['12.449', '10', '1.24'],
  ])('rounds effectiveLeverage %s ÷ %s half-up to %s', (positionValue, marginUsed, effectiveLeverage) => {
    expect(
      buildPosition(isolatedPosition({ positionValue, marginUsed }))
        .effectiveLeverage
    ).toBe(effectiveLeverage)
  })

  it.each([
    ['3', '2', '33.33'],
    ['3', '1', '66.67'],
    ['1000', '1123.45', '12.35'],
    ['1000', '1123.449', '12.34'],
  ])('rounds liquidationDistance at mark %s and liquidation %s half-up to %s', (markPrice, liquidationPrice, liquidationDistance) => {
    expect(
      buildPosition(isolatedPosition({ markPrice, liquidationPrice }))
        .liquidationDistance
    ).toBe(liquidationDistance)
  })

  it('neither throws nor warns on venue figures that are not decimals', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    const built = buildPosition(
      isolatedPosition({ unrealizedPnl: '1,0', liquidationPrice: 'NaN' })
    )

    expect(built).not.toHaveProperty('returnOnEquity')
    expect(built).not.toHaveProperty('liquidationDistance')
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })
})

describe('remarkPositionValues', () => {
  it('calculates the position value for the mark price', () => {
    expect(
      remarkPositionValues(isolatedPosition({ size: '2317.64901' }), '72880.0')
        .positionValue
    ).toBe('168910259.8488')
  })

  it('calculates every mark-dependent field again for a long', () => {
    expect(remarkPositionValues(isolatedPosition(), '110000')).toEqual({
      ...isolatedPosition(),
      markPrice: '110000',
      unrealizedPnl: '10000',
      positionValue: '110000',
      effectiveLeverage: '11',
      liquidationDistance: '18.18',
    })
  })

  it('calculates every mark-dependent field again for a short with the liquidation price above the mark', () => {
    const short = isolatedPosition({
      side: PositionSide.SHORT,
      size: '2',
      entryPrice: '90',
      markPrice: '95',
      liquidationPrice: '125',
      unrealizedPnl: '-10',
      leverage: '9',
      marginUsed: '50',
    })

    expect(remarkPositionValues(short, '100')).toEqual({
      ...short,
      markPrice: '100',
      unrealizedPnl: '-20',
      positionValue: '200',
      effectiveLeverage: '4',
      liquidationDistance: '25',
    })
  })

  it('replaces the venue positionValue and clears stale ROE', () => {
    const remarked = remarkPositionValues(
      buildPosition(
        isolatedPosition({ positionValue: '99999', returnOnEquity: '3.86' })
      ),
      '110000'
    )

    expect(remarked.positionValue).toBe('110000')
    expect(remarked).not.toHaveProperty('returnOnEquity')
  })

  it('keeps the snapshot marginUsed of a Lighter cross position', () => {
    const snapshot = buildPosition({
      ...position(MarginMode.CROSS, PositionMarginAdjustment.NONE),
      entryPrice: '100',
      markPrice: '100',
      liquidationPrice: '50',
      leverage: '20',
      marginUsed: '5',
      initialMarginRequirement: '5',
    })

    expect(remarkPositionValues(snapshot, '200')).toEqual({
      ...snapshot,
      markPrice: '200',
      unrealizedPnl: '100',
      marginUsed: '5',
      initialMarginRequirement: '5',
      positionValue: '200',
      effectiveLeverage: '40',
      liquidationDistance: '75',
    })
  })

  it('keeps the snapshot marginUsed with its unrealized PnL of a Hyperliquid isolated position for effectiveLeverage only', () => {
    const snapshot = buildPosition(
      isolatedPosition({
        entryPrice: '100',
        markPrice: '110',
        liquidationPrice: '96',
        unrealizedPnl: '10',
        marginUsed: '20',
        initialMarginRequirement: '11',
      })
    )

    expect(remarkPositionValues(snapshot, '120')).toEqual({
      ...snapshot,
      markPrice: '120',
      unrealizedPnl: '20',
      marginUsed: '20',
      initialMarginRequirement: '11',
      positionValue: '120',
      effectiveLeverage: '6',
      liquidationDistance: '20',
    })
  })

  it('drops a liquidationDistance that the new mark cannot give', () => {
    const { liquidationPrice: _, ...withoutLiquidation } = isolatedPosition({
      liquidationDistance: '10',
    })

    expect(
      remarkPositionValues(withoutLiquidation, '110000')
    ).not.toHaveProperty('liquidationDistance')
  })

  it.each([
    '0',
    '-1',
    'n/a',
  ])('keeps the input unrealizedPnl when entryPrice is %j', (entryPrice) => {
    const remarked = remarkPositionValues(
      isolatedPosition({ entryPrice, unrealizedPnl: '7' }),
      '110000'
    )

    expect(remarked.unrealizedPnl).toBe('7')
    expect(remarked.markPrice).toBe('110000')
  })

  it('keeps the input unrealizedPnl when size is not a decimal', () => {
    const remarked = remarkPositionValues(
      isolatedPosition({ size: 'n/a', unrealizedPnl: '7' }),
      '110000'
    )

    expect(remarked.unrealizedPnl).toBe('7')
    expect(remarked).not.toHaveProperty('returnOnEquity')
    expect(remarked).not.toHaveProperty('positionValue')
    expect(remarked).not.toHaveProperty('effectiveLeverage')
  })

  it('does not change its input', () => {
    const input = Object.freeze(buildPosition(isolatedPosition()))
    const snapshot = { ...input }

    const remarked = remarkPositionValues(input, '110000')

    expect(remarked).not.toBe(input)
    expect(input).toEqual(snapshot)
  })

  it.each([
    '0',
    '-1',
    '',
    'abc',
    '1e5',
  ])('gives the position unchanged when markPrice is %j', (markPrice) => {
    const input = buildPosition(isolatedPosition())

    expect(remarkPositionValues(input, markPrice)).toBe(input)
  })
})

describe('calculatePositionRoe', () => {
  it('gives the initial-margin ROE from the venue leverage', () => {
    expect(
      calculatePositionRoe(isolatedPosition({ unrealizedPnl: '500' }))
    ).toBe('5')
  })

  it.each([
    { leverage: undefined },
    { leverage: '0' },
    { size: '0' },
    { entryPrice: 'n/a' },
  ])('gives undefined for %o', (overrides) => {
    expect(calculatePositionRoe(isolatedPosition(overrides))).toBeUndefined()
  })
})

describe('remarkPositionRoe', () => {
  it('recalculates the ROE at the new mark', () => {
    expect(remarkPositionRoe(isolatedPosition(), '101000').returnOnEquity).toBe(
      '10'
    )
  })

  it('gives the input for an invalid mark', () => {
    const input = isolatedPosition()

    expect(remarkPositionRoe(input, '0')).toBe(input)
  })
})
