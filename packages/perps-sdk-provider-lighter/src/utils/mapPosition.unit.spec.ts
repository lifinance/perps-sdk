import { decimalStringToNumber } from '@lifi/perps-sdk'
import {
  MarginMode,
  type PerpsMarketDisplay,
  PositionMarginAdjustment,
  PositionSide,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import { LIGHTER_LEVERAGE_PRECISION } from '../constants.js'
import { lighterProvider, lighterRhProvider } from '../LighterProvider.js'
import {
  LT_MARGIN_MODE_CROSS,
  LT_MARGIN_MODE_ISOLATED,
  type LtAccountPosition,
} from '../types/index.js'
import { isOpenPosition, mapOpenPositions } from './mapOpenPositions.js'
import {
  leverageFromImf,
  leverageFromScaledImf,
  mapPosition,
} from './mapPosition.js'

const SYMBOL = 'BTC'

const MARKET: PerpsMarketDisplay = {
  providerId: 'lighter',
  id: '1',
  categoryId: 'lighter',
  baseAsset: {
    providerId: 'lighter',
    id: '1',
    displaySymbol: SYMBOL,
    logoURI: '',
  },
  quoteAsset: {
    providerId: 'lighter',
    id: 'USDC',
    displaySymbol: 'USDC',
    logoURI: '',
  },
  positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
}

const map = (
  ...args: Parameters<typeof mapPosition>
): NonNullable<ReturnType<typeof mapPosition>> => {
  const position = mapPosition(...args)
  if (position === undefined) {
    throw new Error('expected a mapped position')
  }
  return position
}

const basePosition = (
  overrides: Partial<LtAccountPosition> = {}
): LtAccountPosition => ({
  market_id: 1,
  symbol: SYMBOL,
  initial_margin_fraction: '2.00',
  open_order_count: 0,
  pending_order_count: 0,
  position_tied_order_count: 0,
  sign: 1,
  position: '0.00106',
  avg_entry_price: '79000',
  position_value: '83.961964',
  unrealized_pnl: '0',
  realized_pnl: '0',
  liquidation_price: '0',
  total_funding_paid_out: '0',
  margin_mode: LT_MARGIN_MODE_CROSS,
  allocated_margin: '0.000000',
  total_discount: '0',
  ...overrides,
})

describe('mapPosition (Lighter)', () => {
  describe('marginUsed', () => {
    // Cross-margin: Lighter never pre-allocates margin per position so
    // `allocated_margin` is always "0" on a cross account; derive margin as
    // `position_value × imf / 100` (imf is in percent units). Snapshots below
    // were captured from accounts 5, 24, 80 on mainnet.zklighter.elliot.ai.
    it('derives non-zero marginUsed for a cross-margin position with allocated_margin="0"', () => {
      // Account 5: BTC cross position, size 0.00106, notional 83.961964 USDC,
      // imf 2.00 (50× leverage).
      const result = map(
        basePosition({
          margin_mode: LT_MARGIN_MODE_CROSS,
          allocated_margin: '0.000000',
          position_value: '83.961964',
          initial_margin_fraction: '2.00',
        }),
        MARKET
      )

      // 83.961964 × 2.00 / 100 = 1.67923928
      expect(parseFloat(result.marginUsed)).toBeCloseTo(1.67923928, 8)
      expect(result.initialMarginRequirement).toBe('1.67923928')
      expect(result.marginMode).toBe(MarginMode.CROSS)
    })

    it('derives marginUsed for a short cross-margin position', () => {
      // Account 24: ETH short cross, size 30, notional 67548.300000 USDC,
      // imf 2.00.
      const result = map(
        basePosition({
          symbol: 'ETH',
          sign: -1,
          margin_mode: LT_MARGIN_MODE_CROSS,
          allocated_margin: '0.000000',
          position: '30.0000',
          position_value: '67548.300000',
          initial_margin_fraction: '2.00',
        }),
        MARKET
      )

      // 67548.300000 × 2.00 / 100 = 1350.966
      expect(parseFloat(result.marginUsed)).toBeCloseTo(1350.966, 6)
      expect(result.side).toBe(PositionSide.SHORT)
      expect(result.marginMode).toBe(MarginMode.CROSS)
    })

    it('uses allocated_margin verbatim for isolated-margin positions', () => {
      // Account 24: USDJPY isolated long. allocated_margin (1046.077285) ≠
      // position_value × imf / 100 (47.354) because isolated positions can
      // be over-collateralized — the on-chain field is the source of truth.
      const result = map(
        basePosition({
          symbol: 'USDJPY',
          margin_mode: LT_MARGIN_MODE_ISOLATED,
          allocated_margin: '1046.077285',
          position: '15.000',
          position_value: '2367.705000',
          initial_margin_fraction: '2.00',
        }),
        MARKET
      )

      expect(result.marginUsed).toBe('1046.077285')
      expect(result.initialMarginRequirement).toBe('47.3541')
      expect(result.marginMode).toBe(MarginMode.ISOLATED)
    })

    it('falls back to "0" for a cross position with zero notional (closed/empty)', () => {
      // Closed market slots return position=0 and position_value="-0.000000";
      // the derivation must collapse to "0" without producing NaN or a
      // negative number.
      const result = map(
        basePosition({
          margin_mode: LT_MARGIN_MODE_CROSS,
          position: '0',
          position_value: '-0.000000',
          allocated_margin: '0.000000',
          initial_margin_fraction: '2.00',
        }),
        MARKET
      )

      expect(parseFloat(result.marginUsed)).toBe(0)
    })
  })

  describe('other invariants', () => {
    it('maps sign>=0 to LONG and sign<0 to SHORT', () => {
      expect(map(basePosition({ sign: 1 }), MARKET).side).toBe(
        PositionSide.LONG
      )
      expect(map(basePosition({ sign: -1 }), MARKET).side).toBe(
        PositionSide.SHORT
      )
    })

    it('computes markPrice from position_value / |size|', () => {
      const result = map(
        basePosition({ position: '0.00106', position_value: '83.961964' }),
        MARKET
      )
      // 83.961964 / 0.00106 ≈ 79209.4
      expect(Number(result.markPrice)).toBeCloseTo(79209.4, 1)
    })

    it('derives fractional leverage from the initial_margin_fraction', () => {
      expect(
        map(basePosition({ initial_margin_fraction: '2.00' }), MARKET).leverage
      ).toBe('50')
      expect(
        map(basePosition({ initial_margin_fraction: '12.50' }), MARKET).leverage
      ).toBe('8')
      // Display leverage rounds to the venue leverage precision. Risk
      // calculations consume the exact IMF separately.
      expect(
        map(basePosition({ initial_margin_fraction: '45.00' }), MARKET).leverage
      ).toBe('2.2')
      expect(
        map(basePosition({ initial_margin_fraction: '33.33' }), MARKET).leverage
      ).toBe('3')
      expect(
        map(
          basePosition({
            position_value: '1.000001',
            initial_margin_fraction: '45.00',
          }),
          MARKET
        ).initialMarginRequirement
      ).toBe('0.45000045')
    })

    // `total_funding_paid_out` is already signed from the account's point of
    // view, so it passes through unchanged. Snapshots come from
    // mainnet.zklighter.elliot.ai `/api/v1/account`: index 27927 (BTC long,
    // paid) and a HYPE short row (received).
    it.each([
      ['-50428.248207', 1],
      ['2403.643822', -1],
      ['0', 1],
    ])('passes total_funding_paid_out %s through to accruedFunding', (totalFundingPaidOut, sign) => {
      const result = map(
        basePosition({ sign, total_funding_paid_out: totalFundingPaidOut }),
        MARKET
      )

      expect(result.accruedFunding).toBe(totalFundingPaidOut)
    })

    // Lighter marks `total_funding_paid_out` `omitempty`, so a position that
    // has accrued no funding yet arrives with the key absent.
    it('defaults accruedFunding to "0" when total_funding_paid_out is absent', () => {
      const { total_funding_paid_out, ...withoutFunding } = basePosition()

      expect(map(withoutFunding, MARKET).accruedFunding).toBe('0')
    })

    it.each([
      ['initial_margin_fraction', { initial_margin_fraction: '0' }],
      ['initial_margin_fraction', { initial_margin_fraction: '-1' }],
      ['initial_margin_fraction', { initial_margin_fraction: 'n/a' }],
    ])('keeps the row without leverage and warns once when %s is invalid (%o)', async (field, overrides) => {
      vi.resetModules()
      const { mapPosition: freshMapPosition } = await import('./mapPosition.js')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      const position = freshMapPosition(basePosition(overrides), MARKET)
      expect(position).toMatchObject({ size: '0.00106', marginUsed: '0' })
      expect(position).not.toHaveProperty('leverage')
      expect(position).not.toHaveProperty('initialMarginRequirement')
      freshMapPosition(basePosition(overrides), MARKET)
      expect(warn).toHaveBeenCalledOnce()
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          `[lighter] position \`${field}\` is not readable`
        )
      )
      warn.mockRestore()
    })

    it('keeps the isolated margin when the initial margin fraction is invalid', () => {
      vi.spyOn(console, 'warn').mockImplementation(() => {})
      expect(
        map(
          basePosition({
            margin_mode: LT_MARGIN_MODE_ISOLATED,
            allocated_margin: '12.5',
            initial_margin_fraction: 'n/a',
          }),
          MARKET
        )
      ).toMatchObject({ marginUsed: '12.5' })
      vi.restoreAllMocks()
    })

    it('keeps the row without markPrice or initialMarginRequirement when position_value is invalid', async () => {
      vi.resetModules()
      const { mapPosition: freshMapPosition } = await import('./mapPosition.js')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      const position = freshMapPosition(
        basePosition({ position_value: '' }),
        MARKET
      )
      expect(position).toMatchObject({ leverage: '50', marginUsed: '0' })
      expect(position).not.toHaveProperty('markPrice')
      expect(position).not.toHaveProperty('initialMarginRequirement')
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          '[lighter] position `position_value` is not readable'
        )
      )
      warn.mockRestore()
    })

    it.each([
      ['position', { position: 'abc' }],
    ])('skips the row and warns when %s is invalid (%o)', async (field, overrides) => {
      vi.resetModules()
      const { mapPosition: freshMapPosition } = await import('./mapPosition.js')
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

      expect(freshMapPosition(basePosition(overrides), MARKET)).toBeUndefined()
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          `[lighter] skipping position row on market '1': \`${field}\``
        )
      )
      warn.mockRestore()
    })

    it.each([
      ['entryPrice', { avg_entry_price: 'x' }, 'x'],
      ['liquidationPrice', { liquidation_price: 'NaN' }, 'NaN'],
      ['unrealizedPnl', { unrealized_pnl: '1,000' }, '1,000'],
      ['accruedFunding', { total_funding_paid_out: '?' }, '?'],
      [
        'marginUsed',
        { margin_mode: LT_MARGIN_MODE_ISOLATED, allocated_margin: 'none' },
        'none',
      ],
    ] satisfies [
      keyof ReturnType<typeof map>,
      Partial<LtAccountPosition>,
      string,
    ][])('keeps the row and shows the venue string in %s (%o)', (key, overrides, venueValue) => {
      expect(map(basePosition(overrides), MARKET)[key]).toBe(venueValue)
    })
  })

  // Lighter sends `liquidation_price: '0'` on a cross row that no price
  // liquidates, as in the `accountSummary.venue.unit.spec.ts` captures.
  describe('liquidationPrice', () => {
    it.each([
      '0',
      '0.000000',
      '',
    ])('leaves liquidationPrice absent for liquidation_price %o', (liquidationPrice) => {
      const result = map(
        basePosition({ liquidation_price: liquidationPrice }),
        MARKET
      )

      expect(result).not.toHaveProperty('liquidationPrice')
      expect(result.marginMode).toBe(MarginMode.CROSS)
    })

    it.each([
      [LT_MARGIN_MODE_CROSS, '0.26218876697561394'],
      [LT_MARGIN_MODE_ISOLATED, '147.10989686467767'],
    ])('passes a non-zero liquidation_price through (margin_mode %i)', (marginMode, liquidationPrice) => {
      expect(
        map(
          basePosition({
            margin_mode: marginMode,
            liquidation_price: liquidationPrice,
          }),
          MARKET
        ).liquidationPrice
      ).toBe(liquidationPrice)
    })
  })

  // Lighter marks `total_funding_paid_out` and `total_discount` `omitempty` on
  // the Position object, so a row carrying the zero value drops the key.
  // `mapPosition` reads only `total_funding_paid_out`; `total_discount`
  // projects to no `Position` member, so it needs no default.
  describe('omitted omitempty wire fields', () => {
    // Every `Position` member the contract types `string`.
    const REQUIRED_STRINGS = [
      'size',
      'entryPrice',
      'markPrice',
      'liquidationPrice',
      'unrealizedPnl',
      'accruedFunding',
      'marginUsed',
      'initialMarginRequirement',
    ] as const

    it('emits no undefined when total_funding_paid_out is absent', () => {
      const { total_funding_paid_out, ...withoutFunding } = basePosition({
        liquidation_price: '40000',
      })

      const result = map(withoutFunding, MARKET)

      for (const field of REQUIRED_STRINGS) {
        expect(typeof result[field]).toBe('string')
      }
    })
  })

  describe('positionValue and the calculated fields', () => {
    it('sets positionValue from position_value and calculates the rest for an isolated row', () => {
      const result = map(
        basePosition({
          margin_mode: LT_MARGIN_MODE_ISOLATED,
          position: '1.0',
          position_value: '50000',
          allocated_margin: '2500',
          unrealized_pnl: '10',
          liquidation_price: '40000',
        }),
        MARKET
      )

      expect(result).toMatchObject({
        markPrice: '50000',
        unrealizedPnl: '10',
        marginUsed: '2500',
        positionValue: '50000',
        // 10 ÷ (1 × 79000 ÷ 50) × 100: entry notional ÷ leverage, not allocated_margin
        returnOnEquity: '0.63291139240506329113924050632911392405',
        effectiveLeverage: '20',
        liquidationDistance: '20',
      })
    })

    it('takes the position_value magnitude for a short row', () => {
      const result = map(
        basePosition({ sign: -1, position_value: '-83.961964' }),
        MARKET
      )

      expect(result.positionValue).toBe('83.961964')
    })

    it('gives a cross row the effective leverage of its initial margin and no liquidationDistance', () => {
      const result = map(basePosition({ liquidation_price: '0' }), MARKET)

      // 83.961964 ÷ (83.961964 × 2.00 ÷ 100)
      expect(result.effectiveLeverage).toBe('50')
      expect(result.returnOnEquity).toBe('0')
      expect(result).not.toHaveProperty('liquidationDistance')
    })

    it('calculates returnOnEquity from the source IMF at each mark', () => {
      const provider = lighterProvider()
      const mapped = map(
        basePosition({
          position: '1',
          avg_entry_price: '100',
          position_value: '107',
          unrealized_pnl: '7',
          initial_margin_fraction: '7',
        }),
        MARKET
      )

      expect(mapped).toMatchObject({
        leverage: '14.3',
        initialMarginFractionBps: '700',
        markPrice: '107',
        returnOnEquity: '100',
      })
      expect(provider.calculateRoe(mapped)).toBe('100')
      expect(provider.remarkPosition(mapped, '107').returnOnEquity).toBe('100')
      expect(provider.remarkPosition(mapped, '114')).toMatchObject({
        leverage: '14.3',
        initialMarginFractionBps: '700',
        unrealizedPnl: '14',
        returnOnEquity: '200',
      })
      expect(mapped.unrealizedPnl).toBe('7')
    })
  })
})

describe.each([
  { name: 'Lighter', createProvider: lighterProvider },
  { name: 'Lighter RH', createProvider: lighterRhProvider },
])('$name provider position calculations', ({ createProvider }) => {
  const provider = createProvider()

  it.each([
    ['6.67', '667', '15'],
    ['3.13', '313', '31.9'],
    ['6.90', '690', '14.5'],
  ])('maps IMF percent %s to source %s and display leverage %s', (imf, initialMarginFractionBps, leverage) => {
    expect(
      map(basePosition({ initial_margin_fraction: imf }), MARKET)
    ).toMatchObject({
      leverage,
      initialMarginFractionBps,
    })
  })

  it('calculates ROE independently of the display leverage', () => {
    const mapped = map(
      basePosition({
        position: '1',
        avg_entry_price: '100',
        position_value: '106.67',
        unrealized_pnl: '6.67',
        initial_margin_fraction: '6.67',
      }),
      MARKET
    )

    expect(provider.calculateRoe({ ...mapped, leverage: '15' })).toBe('100')
    expect(provider.calculateRoe({ ...mapped, leverage: '1' })).toBe('100')
    const remarked = provider.remarkPosition(mapped, '113.34')
    expect(remarked).toMatchObject({
      leverage: '15',
      initialMarginFractionBps: '667',
      unrealizedPnl: '13.34',
      returnOnEquity: '200',
      marginUsed: mapped.marginUsed,
    })
    expect(remarked).not.toBe(mapped)
    expect(mapped.unrealizedPnl).toBe('6.67')
  })

  it.each([
    '0',
    '-1',
    '6.67',
    'invalid',
  ])('omits ROE for an unusable native source %s', (initialMarginFractionBps) => {
    const mapped = map(basePosition(), MARKET)
    expect(
      provider.calculateRoe({ ...mapped, initialMarginFractionBps })
    ).toBeUndefined()
  })

  it('does not substitute rounded leverage for a missing source', () => {
    const { initialMarginFractionBps: _imf, ...withoutSource } = map(
      basePosition(),
      MARKET
    )
    expect(provider.calculateRoe(withoutSource)).toBeUndefined()
  })

  it.each([
    '0',
    '-1',
    'invalid',
  ])('retains the input for an invalid mark %s', (markPrice) => {
    const mapped = map(basePosition(), MARKET)
    expect(provider.remarkPosition(mapped, markPrice)).toBe(mapped)
  })
})

describe('leverageFromScaledImf', () => {
  it('reads a basis-point IMF as display leverage', () => {
    expect(leverageFromScaledImf(500)).toBe('20')
    expect(leverageFromScaledImf(200)).toBe('50')
    expect(leverageFromScaledImf(666)).toBe('15.02')
    expect(leverageFromScaledImf(3333)).toBe('3')
  })

  it('is undefined for a non-positive IMF', () => {
    expect(leverageFromScaledImf(0)).toBeUndefined()
    expect(leverageFromScaledImf(-500)).toBeUndefined()
  })

  it('is undefined for an unparsable IMF', () => {
    expect(leverageFromScaledImf(Number.NaN)).toBeUndefined()
  })
})

const venueImfFromLeverage = (leverage: number): number =>
  Math.round(10_000 / leverage)

describe('leverageFromImf', () => {
  it.each([
    ['33.33', '3'],
    ['16.67', '6'],
    ['14.29', '7'],
    ['11.11', '9'],
    ['40.00', '2.5'],
  ])('reads IMF %s back as %s', (imf, leverage) => {
    expect(leverageFromImf(imf)).toBe(leverage)
  })

  it('rounds half up at the third decimal place', () => {
    expect(leverageFromImf('8')).toBe('12.5')
    expect(leverageFromImf('16')).toBe('6.25')
    expect(leverageFromImf('32')).toBe('3.13')
  })

  it('reads every leverage at the precision back to a value that re-saves the same IMF', () => {
    const steps = 10 ** LIGHTER_LEVERAGE_PRECISION
    for (let step = steps; step <= 100 * steps; step++) {
      const fraction = venueImfFromLeverage(step / steps)
      const readBack = leverageFromScaledImf(fraction)
      if (readBack === undefined) {
        expect.unreachable(`IMF ${fraction} has no read-back`)
      }
      expect(venueImfFromLeverage(decimalStringToNumber(readBack))).toBe(
        fraction
      )
    }
  })
})

const rawPosition = (
  overrides: Partial<LtAccountPosition> = {}
): LtAccountPosition => ({
  market_id: 0,
  symbol: 'BTC',
  initial_margin_fraction: '5.00',
  open_order_count: 0,
  pending_order_count: 0,
  position_tied_order_count: 0,
  sign: 1,
  position: '1.0',
  avg_entry_price: '50000',
  position_value: '50000',
  unrealized_pnl: '10',
  realized_pnl: '0',
  liquidation_price: '40000',
  total_funding_paid_out: '0',
  margin_mode: 0,
  allocated_margin: '2500',
  total_discount: '0',
  ...overrides,
})

const market = (id: number, symbol: string): PerpsMarketDisplay => ({
  providerId: 'lighter',
  id: String(id),
  categoryId: 'lighter',
  baseAsset: {
    providerId: 'lighter',
    id: String(id),
    displaySymbol: symbol,
    logoURI: '',
  },
  quoteAsset: {
    providerId: 'lighter',
    id: 'USDC',
    displaySymbol: 'USDC',
    logoURI: '',
  },
  positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
})

const SYMBOLS: Record<number, string> = { 0: 'BTC', 1: 'ETH' }

const resolveMarket = (id: number): PerpsMarketDisplay =>
  market(id, SYMBOLS[id])

describe('mapOpenPositions', () => {
  it('drops zero-size rows and maps the rest', () => {
    const positions = mapOpenPositions(
      [rawPosition(), rawPosition({ position: '0' })],
      resolveMarket
    )
    expect(positions).toHaveLength(1)
    expect(positions[0].size).toBe('1')
    expect(positions[0].market.baseAsset.displaySymbol).toBe('BTC')
  })

  it('resolves each position market by market_id', () => {
    const positions = mapOpenPositions(
      [rawPosition({ market_id: 1, symbol: 'WETH' })],
      resolveMarket
    )
    expect(positions[0].market.id).toBe('1')
    expect(positions[0].market.baseAsset.displaySymbol).toBe('ETH')
  })

  // REST `/api/v1/account` rows honour the same `omitempty` as the WS frames.
  it('defaults accruedFunding to "0" when a row omits total_funding_paid_out', () => {
    const { total_funding_paid_out, ...withoutFunding } = rawPosition()

    const positions = mapOpenPositions([withoutFunding], resolveMarket)

    expect(positions[0].accruedFunding).toBe('0')
  })
})

describe('isOpenPosition', () => {
  it.each([
    '0',
    '0.00',
    '-0',
  ])('gives false for a zero position %j', (position) => {
    expect(isOpenPosition(rawPosition({ position }))).toBe(false)
  })

  it.each([
    '1',
    '-0.5',
    '0.00000000000000000001',
    '10oops',
  ])('gives true for position %j', (position) => {
    expect(isOpenPosition(rawPosition({ position }))).toBe(true)
  })

  it('keeps a row with an invalid size and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(isOpenPosition(rawPosition({ position: 'n/a' }))).toBe(true)
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})
