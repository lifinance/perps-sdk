import { isSpotCategory } from '@lifi/perps-sdk'
import type { Asset, Market, MarketDisplay } from '@lifi/perps-types'
import { MAIN_DEX_NAME, MAIN_MARKET_ID, PROVIDER_KEY } from '../constants.js'
import { applyLogoOverride } from './assetLogo.js'

/**
 * Synthesise the {@link Asset} for a Hyperliquid wire coin. `id` keeps the raw
 * coin — the logo CDN is keyed by it, HIP-3 `dex:` prefix included.
 * `displaySymbol` drops the prefix: the category is carried by `categoryId`,
 * never by the display string. `logoURI` is the CDN URL corrected by the
 * shared override table (see {@link applyLogoOverride}).
 * @public
 */
export const coinAsset = (coin: string): Asset =>
  applyLogoOverride({
    providerId: PROVIDER_KEY,
    id: coin,
    displaySymbol: coin.includes(':')
      ? coin.slice(coin.indexOf(':') + 1)
      : coin,
    logoURI: `https://app.hyperliquid.xyz/coins/${coin}.svg`,
  })

/** Wire `dex` name of a perps category. The main perps category is the empty name. */
export const resolvePerpsDexName = (categoryId: string): string =>
  categoryId === MAIN_MARKET_ID ? MAIN_DEX_NAME : categoryId

/**
 * Wire `dex` name of the `frontendOpenOrders` read that lists a market's
 * orders. The main perps dex read also lists spot orders.
 */
export const resolveOpenOrdersDexName = ({
  categoryId,
}: Pick<MarketDisplay, 'categoryId'>): string =>
  isSpotCategory(categoryId) || categoryId === MAIN_MARKET_ID
    ? MAIN_DEX_NAME
    : categoryId

/**
 * Distinct wire `dex` names to fan `clearinghouseState` / `frontendOpenOrders`
 * reads across, derived from the backend market list. Spot is excluded (it has
 * no clearinghouseState); the main perp dex maps to the empty string. A dex
 * whose every market is delisted is excluded too — delisting force-settles
 * positions and cancels orders, so the only state it can still hold is USDC a
 * user parked there manually, which no read then surfaces.
 * @public
 */
export const perpsDexNames = (markets: readonly Market[]): string[] => {
  const hasLiveMarket = new Map<string, boolean>()
  for (const m of markets) {
    if (isSpotCategory(m.categoryId)) {
      continue
    }
    const name = resolvePerpsDexName(m.categoryId)
    hasLiveMarket.set(
      name,
      (hasLiveMarket.get(name) ?? false) || m.isDelisted !== true
    )
  }
  return [...hasLiveMarket]
    .filter(([, hasLive]) => hasLive)
    .map(([name]) => name)
}
