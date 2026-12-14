import { isDecimalString } from '@lifi/perps-sdk'
import { type Asset, PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import type { HlSpotBalance } from '../types/index.js'
import { spotAssetFromToken, spotBalance } from './spotBalance.js'

const balance = (coin: string, token: number): HlSpotBalance => ({
  coin,
  token,
  total: '0',
  hold: '0',
  entryNtl: '0',
})

describe('spotAssetFromToken', () => {
  it('uses the token index as id and the override-aware spot logo', () => {
    expect(spotAssetFromToken(balance('USDE', 42))).toEqual({
      providerId: 'hyperliquid',
      id: '42',
      displaySymbol: 'USDE',
      logoURI: 'https://app.hyperliquid.xyz/coins/USDE_spot.svg',
    })
  })

  it('applies the override table on the balance path', () => {
    expect(spotAssetFromToken(balance('USDC', 0)).logoURI).toBe(
      'https://app.hyperliquid.xyz/coins/USDC.svg'
    )
    expect(spotAssetFromToken(balance('USDT0', 268)).logoURI).toBe(
      'https://app.hyperliquid.xyz/coins/USDT.svg'
    )
  })

  it('degrades a Unit-bridged balance to the base _spot rule (no fullName)', () => {
    expect(spotAssetFromToken(balance('UBTC', 197)).logoURI).toBe(
      'https://app.hyperliquid.xyz/coins/UBTC_spot.svg'
    )
  })
  it('copies decimals and the display name from the registry asset', () => {
    const registered: Asset = {
      providerId: 'hyperliquid',
      id: '197',
      displaySymbol: 'UBTC (registry)',
      logoURI: 'https://assets.example/ubtc.svg',
      displayName: 'Unit Bitcoin',
      decimals: 8,
    }
    expect(spotAssetFromToken(balance('UBTC', 197), registered)).toStrictEqual({
      providerId: 'hyperliquid',
      id: '197',
      displaySymbol: 'UBTC',
      logoURI: 'https://app.hyperliquid.xyz/coins/UBTC_spot.svg',
      decimals: 8,
      displayName: 'Unit Bitcoin',
    })
  })

  it.each([
    ['no registry asset', undefined],
    [
      'a registry asset without decimals or a name',
      {
        providerId: 'hyperliquid',
        id: '0',
        displaySymbol: 'USDC',
        logoURI: '',
      },
    ],
    [
      'a registry asset with an empty name',
      {
        providerId: 'hyperliquid',
        id: '0',
        displaySymbol: 'USDC',
        logoURI: '',
        displayName: '',
      },
    ],
  ])('omits decimals and the display name for %s', (_, registered) => {
    expect(spotAssetFromToken(balance('USDC', 0), registered)).toStrictEqual({
      providerId: 'hyperliquid',
      id: '0',
      displaySymbol: 'USDC',
      logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
    })
  })
})

describe('spotBalance', () => {
  const asset: Asset = {
    providerId: 'hyperliquid',
    id: '150',
    displaySymbol: 'HYPE',
    logoURI: 'https://app.hyperliquid.xyz/coins/HYPE_spot.svg',
  }

  it('carries the unit price beside the USD value', () => {
    expect(spotBalance(asset, '2', new Map([['150', '37.5']]))).toEqual({
      categoryId: 'spot',
      asset,
      units: '2',
      valueUsd: '75',
      price: '37.5',
    })
  })

  it('omits the price when the map holds no mark for the asset', () => {
    const result = spotBalance(asset, '2', new Map())
    expect(result.price).toBeUndefined()
    expect(result.valueUsd).toBe('0')
  })

  it('spells a sub-micro price and value in plain decimal notation', () => {
    expect(
      spotBalance(asset, '2', new Map([['150', '0.0000005']]))
    ).toMatchObject({
      price: '0.0000005',
      valueUsd: '0.000001',
    })
  })

  it.each([
    ['a sub-micro', '0.0000005'],
    ['a 1e21', '1000000000000000000000'],
  ])('emits a DecimalString price and value at %s mark', (_label, mark) => {
    const result = spotBalance(asset, '2', new Map([['150', mark]]))
    expect(isDecimalString(result.price), result.price).toBe(true)
    expect(isDecimalString(result.valueUsd), result.valueUsd).toBe(true)
  })

  it('derives the unrealized PnL and ROE from the entry notional', () => {
    expect(
      spotBalance(asset, '1000', new Map([['150', '4']]), '3560.5')
    ).toMatchObject({
      valueUsd: '4000',
      unrealizedPnl: '439.5',
      returnOnEquity: expect.stringMatching(/^12\.3437/),
    })
  })

  it('signs a loss as a negative PnL and ROE', () => {
    expect(
      spotBalance(asset, '2', new Map([['150', '25']]), '100')
    ).toMatchObject({ unrealizedPnl: '-50', returnOnEquity: '-50' })
  })

  it.each([
    ['a zero entry notional', new Map([['150', '37.5']]), '0'],
    ['a negative entry notional', new Map([['150', '37.5']]), '-100'],
    ['no entry notional', new Map([['150', '37.5']]), undefined],
    ['a malformed entry notional', new Map([['150', '37.5']]), 'abc'],
    ['no mark for the asset', new Map<string, string>(), '100'],
  ])('omits the PnL and ROE for %s', (_label, prices, entryNtl) => {
    const result = spotBalance(asset, '2', prices, entryNtl)
    expect(result).not.toHaveProperty('unrealizedPnl')
    expect(result).not.toHaveProperty('returnOnEquity')
  })

  it('rejects a total that is not a decimal', () => {
    expect(() =>
      spotBalance(asset, '12abc', new Map([['150', '37.5']]))
    ).toThrow(expect.objectContaining({ code: PerpsErrorCode.ValidationError }))
  })
})
