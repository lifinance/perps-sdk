import type { Market } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import {
  coinAsset,
  perpsDexNames,
  resolveOpenOrdersDexName,
  resolvePerpsDexName,
} from './marketDisplay.js'

describe('coinAsset', () => {
  it('keeps the raw coin for id and logoURI', () => {
    expect(coinAsset('xyz:BRENTOIL')).toEqual({
      providerId: 'hyperliquid',
      id: 'xyz:BRENTOIL',
      displaySymbol: 'BRENTOIL',
      logoURI: 'https://app.hyperliquid.xyz/coins/xyz:BRENTOIL.svg',
    })
  })

  it('strips the HIP-3 dex prefix from displaySymbol only', () => {
    expect(coinAsset('xyz:PURR').displaySymbol).toBe('PURR')
    expect(coinAsset('flv:HYPE').displaySymbol).toBe('HYPE')
  })

  it('leaves main-dex coins untouched', () => {
    expect(coinAsset('BTC')).toEqual({
      providerId: 'hyperliquid',
      id: 'BTC',
      displaySymbol: 'BTC',
      logoURI: 'https://app.hyperliquid.xyz/coins/BTC.svg',
    })
  })

  it('applies the logo override while keeping id from the bare coin', () => {
    expect(coinAsset('HYPE')).toEqual({
      providerId: 'hyperliquid',
      id: 'HYPE',
      displaySymbol: 'HYPE',
      logoURI:
        'https://static.debank.com/image/hyper_token/logo_url/hyper/0b3e288cfe418e9ce69eef4c96374583.png',
    })
    expect(coinAsset('USDC').logoURI).toBe(
      'https://app.hyperliquid.xyz/coins/USDC.svg'
    )
  })
})

describe('resolveOpenOrdersDexName', () => {
  it.each([
    ['hyperliquid', ''],
    ['spot', ''],
    ['xyz', 'xyz'],
  ])('reads the orders of category %s from dex %j', (categoryId, dex) => {
    expect(resolveOpenOrdersDexName({ categoryId })).toBe(dex)
  })
})

describe('resolvePerpsDexName', () => {
  it('maps the main perps category to the empty dex name', () => {
    expect(resolvePerpsDexName('hyperliquid')).toBe('')
  })

  it('keeps a HIP-3 dex category as the dex name', () => {
    expect(resolvePerpsDexName('xyz')).toBe('xyz')
  })
})

describe('perpsDexNames', () => {
  const market = (
    id: string,
    categoryId: string,
    isDelisted?: boolean
  ): Market => ({ id, categoryId, isDelisted }) as Market

  it('maps the main dex to the empty wire name and excludes spot', () => {
    const markets = [
      market('BTC', 'hyperliquid'),
      market('ETH', 'hyperliquid'),
      market('xyz:BRENTOIL', 'xyz'),
      market('flv:HYPE', 'flv'),
      market('@142', 'spot'),
    ]
    expect(perpsDexNames(markets)).toEqual(['', 'xyz', 'flv'])
  })

  it('excludes a dex whose every market is delisted', () => {
    const markets = [
      market('BTC', 'hyperliquid'),
      market('flx:GOLD', 'flx', true),
      market('flx:SILVER', 'flx', true),
    ]
    expect(perpsDexNames(markets)).toEqual([''])
  })

  it('keeps a dex with at least one live market, in any order', () => {
    expect(
      perpsDexNames([
        market('xyz:BRENTOIL', 'xyz', true),
        market('xyz:WTI', 'xyz'),
      ])
    ).toEqual(['xyz'])
    expect(
      perpsDexNames([
        market('xyz:WTI', 'xyz'),
        market('xyz:BRENTOIL', 'xyz', true),
      ])
    ).toEqual(['xyz'])
  })

  it('excludes the main dex only when all of its markets are delisted', () => {
    expect(
      perpsDexNames([
        market('BTC', 'hyperliquid', true),
        market('ETH', 'hyperliquid'),
      ])
    ).toEqual([''])
    expect(perpsDexNames([market('BTC', 'hyperliquid', true)])).toEqual([])
  })

  it('excludes spot regardless of its delisting state', () => {
    expect(
      perpsDexNames([market('@142', 'spot'), market('@1', 'spot', true)])
    ).toEqual([])
  })
})
