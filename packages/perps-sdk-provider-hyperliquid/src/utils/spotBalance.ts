import {
  calculateRoe,
  isDecimalString,
  isDecimalStringGreaterThan,
  isSpotCategory,
  multiplyDecimalString,
  safeIsDecimalStringGreaterThan,
  subtractDecimalString,
} from '@lifi/perps-sdk'
import type { Asset, Balance, DecimalString, Market } from '@lifi/perps-types'
import { SPOT_CATEGORY_ID } from '@lifi/perps-types'
import type { HlSpotBalance } from '../types/index.js'
import { spotLogoURI } from './assetLogo.js'
import { coinAsset } from './marketDisplay.js'

/**
 * Build USD prices keyed by spot token asset ID. Base tokens use the supplied
 * market mark price; quote tokens default to exactly `$1`; missing or invalid
 * base prices default to `0`.
 * @public
 */
export const spotPriceById = (
  markets: readonly Market[],
  priceByMarketId: ReadonlyMap<string, DecimalString>
): Map<string, DecimalString> => {
  const map = new Map<string, DecimalString>()
  for (const m of markets) {
    if (isSpotCategory(m.categoryId)) {
      const price = priceByMarketId.get(m.id)
      map.set(m.baseAsset.id, isDecimalString(price) ? price : '0')
    }
  }
  for (const m of markets) {
    if (!map.has(m.quoteAsset.id)) {
      map.set(m.quoteAsset.id, '1')
    }
  }
  return map
}

/**
 * Convert a Hyperliquid spot balance's numeric token index into an SDK asset.
 * The balance payload has no `fullName`, so logo resolution uses the base
 * `_spot` URI rule rather than Unit-underlying lookup.
 * @param registered - The registry `Asset` with the same `id`; only its `decimals` and a non-empty `displayName` are copied.
 * @public
 */
export const spotAssetFromToken = (
  b: HlSpotBalance,
  registered?: Asset
): Asset => ({
  ...coinAsset(b.coin),
  id: String(b.token),
  logoURI: spotLogoURI(b.coin),
  ...(registered?.decimals === undefined
    ? {}
    : { decimals: registered.decimals }),
  ...(registered?.displayName ? { displayName: registered.displayName } : {}),
})

/**
 * Assemble a typed spot {@link Balance}; `total` is native token units and its unit price and USD value use `priceById`.
 * @param entryNtl - The venue's USDC cost basis of `total`; zero for quote assets and transferred tokens. A value that is not a positive decimal gives no PnL.
 * @public
 */
export const spotBalance = (
  asset: Asset,
  total: DecimalString,
  priceById: ReadonlyMap<string, DecimalString>,
  entryNtl?: DecimalString
): Balance => {
  const price = priceById.get(asset.id) ?? '0'
  const valueUsd = multiplyDecimalString(total, price)
  // A zero entry means the map holds no mark for the asset, not a free asset.
  const priced = isDecimalStringGreaterThan(price, '0')
  const balance: Balance = {
    categoryId: SPOT_CATEGORY_ID,
    asset,
    units: total,
    valueUsd,
    ...(priced ? { price } : {}),
  }
  if (
    !priced ||
    entryNtl === undefined ||
    safeIsDecimalStringGreaterThan(entryNtl, '0') !== true
  ) {
    return balance
  }
  const unrealizedPnl = subtractDecimalString(valueUsd, entryNtl)
  return {
    ...balance,
    unrealizedPnl,
    returnOnEquity: calculateRoe(unrealizedPnl, entryNtl),
  }
}
