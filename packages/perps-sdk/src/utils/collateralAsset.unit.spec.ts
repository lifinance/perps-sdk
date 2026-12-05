import {
  type Asset,
  PerpsErrorCode,
  type Provider,
  SigningMethod,
} from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import { requireProviderCollateralAsset } from './collateralAsset.js'

const USDC: Asset = {
  providerId: 'venue',
  id: 'USDC',
  displaySymbol: 'USDC',
  logoURI: '',
}

const provider = (quoteAsset: Asset | null): Provider => ({
  key: 'venue',
  name: 'Venue',
  logoURI: '',
  signingMethod: SigningMethod.EIP712,
  active: true,
  setup: [],
  actions: [],
  supportedIntervals: [],
  fundingHistoryRanges: [],
  categories: [{ id: 'venue', quoteAsset }],
  rules: null,
})

describe('requireProviderCollateralAsset', () => {
  it('gives the quote asset of the provider category', () => {
    expect(
      requireProviderCollateralAsset([provider(USDC)], 'venue', 'Venue')
    ).toBe(USDC)
  })

  it('throws SDKError tagged with the provider key when the category has none', () => {
    expect(() =>
      requireProviderCollateralAsset([provider(null)], 'venue', 'Venue')
    ).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.SDKError,
        message: 'Venue provider metadata is missing its collateral asset',
        tool: 'venue',
      })
    )
  })
})
