import { describe, expect, expectTypeOf, it } from 'vitest'
import type { Asset } from './asset.js'
import type { DecimalString } from './decimal.js'
import { PositionMarginAdjustment } from './enums.js'
import {
  type BaseMarket,
  type Market,
  type MarketContext,
  type MarketDisplay,
  type OhlcvInterval,
  type OhlcvResponse,
  type PerpsMarket,
  type PerpsMarketDisplay,
  type ProviderMarketRef,
  SPOT_CATEGORY_ID,
  type SpotMarket,
} from './market.js'

const btc: Asset = {
  providerId: 'hyperliquid',
  id: 'BTC',
  displaySymbol: 'BTC',
  logoURI: 'https://example.com/btc.png',
}

const usdc: Asset = {
  providerId: 'hyperliquid',
  id: 'USDC',
  displaySymbol: 'USDC',
  logoURI: 'https://example.com/usdc.png',
}

const perpsMarket: PerpsMarket = {
  providerId: 'hyperliquid',
  id: 'BTC',
  categoryId: 'hyperliquid',
  baseAsset: btc,
  quoteAsset: usdc,
  szDecimals: 5,
  priceDecimals: 1,
  maxLeverage: 50,
  onlyIsolated: false,
  positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
  maintenanceMarginRate: '0.01',
  maxMarketOrderUsd: '1000000',
  maxLimitOrderUsd: '281474976.710655',
}

const spotMarket: SpotMarket = {
  providerId: 'hyperliquid',
  id: '@142',
  categoryId: 'spot',
  baseAsset: { ...btc, id: 'PURR', displaySymbol: 'PURR' },
  quoteAsset: usdc,
  szDecimals: 2,
}

describe('PerpsMarket', () => {
  it('composes base + quote Assets and carries perps-only fields', () => {
    expect(perpsMarket.baseAsset.displaySymbol).toBe('BTC')
    expect(perpsMarket.quoteAsset.displaySymbol).toBe('USDC')
    expect(perpsMarket.maxLeverage).toBe(50)
    expect(perpsMarket.onlyIsolated).toBe(false)
    expect(perpsMarket.positionMarginAdjustment).toBe(
      PositionMarginAdjustment.ADD_AND_REMOVE
    )
    expect(perpsMarket.maxMarketOrderUsd).toBe('1000000')
    expect(perpsMarket.maxLimitOrderUsd).toBe('281474976.710655')
  })

  it('optionally carries venue tick and margin metadata', () => {
    expect(perpsMarket.priceDecimals).toBe(1)
    expect(perpsMarket.maintenanceMarginRate).toBe('0.01')
  })
})

describe('PerpsMarket.defaultLeverage', () => {
  it('carries the venue default leverage when the venue publishes one', () => {
    const market: PerpsMarket = { ...perpsMarket, defaultLeverage: 10 }
    expect(market.defaultLeverage).toBe(10)
    expect(JSON.parse(JSON.stringify(market)).defaultLeverage).toBe(10)
  })

  it('omits the venue default leverage when the venue publishes none', () => {
    expect('defaultLeverage' in perpsMarket).toBe(false)
    expect(perpsMarket.defaultLeverage).toBeUndefined()
  })
})

describe('SpotMarket', () => {
  it('carries a non-null quote leg and no perps fields', () => {
    expect(spotMarket.quoteAsset.displaySymbol).toBe('USDC')
    expect('maxLeverage' in spotMarket).toBe(false)
    expect('funding' in spotMarket).toBe(false)
    expect('positionMarginAdjustment' in spotMarket).toBe(false)
  })
})

describe('MarketDisplay', () => {
  it('is the shared subset embedded on Position/Fill/Order', () => {
    const display: MarketDisplay = {
      providerId: perpsMarket.providerId,
      id: perpsMarket.id,
      categoryId: perpsMarket.categoryId,
      baseAsset: perpsMarket.baseAsset,
      quoteAsset: perpsMarket.quoteAsset,
    }
    expect(display.id).toBe('BTC')
    expect(display.baseAsset.id).toBe('BTC')
  })
})

describe('PerpsMarketDisplay', () => {
  it('carries the position-level margin adjustment capability', () => {
    const display: PerpsMarketDisplay = {
      providerId: perpsMarket.providerId,
      id: perpsMarket.id,
      categoryId: perpsMarket.categoryId,
      baseAsset: perpsMarket.baseAsset,
      quoteAsset: perpsMarket.quoteAsset,
      positionMarginAdjustment: perpsMarket.positionMarginAdjustment,
    }

    expect(display.positionMarginAdjustment).toBe(
      PositionMarginAdjustment.ADD_AND_REMOVE
    )
  })
})

describe('MarketContext', () => {
  it('carries the provider, mid/mark/oracle and the live stats fields for a perp market', () => {
    const ctx: MarketContext = {
      provider: 'hyperliquid',
      marketId: 'BTC',
      midPrice: '60000',
      markPrice: '60010',
      oraclePrice: '59995',
      prevDayPrice: '59000',
      priceChange24h: '1.71',
      volume24h: '123456',
      marketCap: '1200000000000',
      openInterest: '1000',
      funding: { rate: '0.0001', nextFundingTime: 1_700_000_000_000 },
    }
    expect(ctx.provider).toBe('hyperliquid')
    expect(ctx.marketId).toBe('BTC')
    expect(ctx.midPrice).toBe('60000')
    expect(ctx.markPrice).toBe('60010')
    expect(ctx.oraclePrice).toBe('59995')
    expect(ctx.priceChange24h).toBe('1.71')
    expect(ctx.marketCap).toBe('1200000000000')
    expect(ctx.funding?.rate).toBe('0.0001')
  })

  it('omits oracle and the perp-only fields for a spot market', () => {
    const ctx: MarketContext = {
      provider: 'hyperliquid',
      marketId: '@142',
      midPrice: '0.5',
      markPrice: '0.5',
    }
    expect(ctx.oraclePrice).toBeUndefined()
    expect(ctx.openInterest).toBeUndefined()
    expect(ctx.funding).toBeUndefined()
  })

  it('types midPrice as an optional decimal string', () => {
    expectTypeOf<Pick<MarketContext, 'midPrice'>>().toEqualTypeOf<{
      midPrice?: DecimalString
    }>()
  })
})

describe('BaseMarket', () => {
  it('accepts a fee group without a change to the account category', () => {
    expectTypeOf<Pick<Market, 'categoryId' | 'feeGroup'>>().toEqualTypeOf<{
      categoryId: string
      feeGroup?: string
    }>()
  })

  it('survives a JSON roundtrip', () => {
    const base: BaseMarket = perpsMarket
    const parsed = JSON.parse(JSON.stringify(base)) as BaseMarket
    expect(parsed).toEqual(perpsMarket)
  })

  it('carries neverAliases references through a JSON roundtrip', () => {
    const base: BaseMarket = {
      ...perpsMarket,
      neverAliases: [{ providerId: 'lighter', marketId: '120' }],
    }
    const parsed = JSON.parse(JSON.stringify(base)) as BaseMarket
    expect(parsed.neverAliases).toEqual([
      { providerId: 'lighter', marketId: '120' },
    ])
  })

  it('types neverAliases as an optional list of provider market references', () => {
    expectTypeOf<Pick<BaseMarket, 'neverAliases'>>().toEqualTypeOf<{
      neverAliases?: ProviderMarketRef[]
    }>()
    expectTypeOf<ProviderMarketRef>().toEqualTypeOf<{
      providerId: string
      marketId: string
    }>()
  })

  it('carries the order-value minimums on perps and spot markets', () => {
    const perps: Market = {
      ...perpsMarket,
      minOrderValueUsd: '10',
      minReduceOrderValueUsd: '1',
    }
    const spot: Market = { ...spotMarket, minOrderValueUsd: '10' }

    expect(perps.minOrderValueUsd).toBe('10')
    expect(perps.minReduceOrderValueUsd).toBe('1')
    expect(spot.minOrderValueUsd).toBe('10')
    expect(spot.minReduceOrderValueUsd).toBeUndefined()
    expectTypeOf<
      Pick<Market, 'minOrderValueUsd' | 'minReduceOrderValueUsd'>
    >().toEqualTypeOf<{
      minOrderValueUsd?: DecimalString
      minReduceOrderValueUsd?: DecimalString
    }>()
  })
})

describe('OhlcvResponse', () => {
  it('echoes the requested interval alongside the candles', () => {
    const response: OhlcvResponse = {
      provider: 'hyperliquid',
      marketId: 'BTC',
      interval: '1h',
      candles: [
        {
          t: 1_700_000_000_000,
          o: '60000',
          h: '60500',
          l: '59800',
          c: '60250',
          v: '12.5',
        },
      ],
    }
    expect(response.interval).toBe('1h')
    expect(response.candles).toHaveLength(1)
  })
})

describe('SPOT_CATEGORY_ID', () => {
  it('is the stable string "spot"', () => {
    expect(SPOT_CATEGORY_ID).toBe('spot')
  })
})

// ---------------------------------------------------------------------------
// Compile-time assertions
// ---------------------------------------------------------------------------

type Expect<T extends true> = T
type Equals<X, Y> =
  (<T>() => T extends X ? 1 : 2) extends <T>() => T extends Y ? 1 : 2
    ? true
    : false

// `interval` is the union, not a bare `string`: the route can only ever echo a
// member back, so consumers switch on it exhaustively.
type _OhlcvResponseIntervalShape = Expect<
  Equals<OhlcvResponse['interval'], OhlcvInterval>
>

export type _TypeAssertions = [_OhlcvResponseIntervalShape]
