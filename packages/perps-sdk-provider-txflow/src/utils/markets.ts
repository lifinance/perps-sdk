import type {
  MarketRegistry,
  PerpsSDKClient,
  SDKRequestOptions,
} from '@lifi/perps-sdk'
import type { Asset, Market } from '@lifi/perps-types'
import { requireVenue } from './venue.js'

/**
 * The market of a TxFlow instrument id (`perpMeta.index`). The backend market
 * id is that index as a string; venue rows give it as a number or a numeric
 * string.
 */
export const marketByInstrument = (
  registry: MarketRegistry,
  instrumentId: string | number | undefined
): Market | undefined =>
  instrumentId === undefined ? undefined : registry.get(String(instrumentId))

/**
 * The market of a TxFlow base asset name. `userFundings` rows name the market
 * only by its base asset (`BTC`).
 */
export const marketByBaseName = (
  registry: MarketRegistry,
  name: string
): Market | undefined =>
  registry.markets.find(
    (market) =>
      market.baseAsset.displaySymbol === name || market.baseAsset.id === name
  )

/**
 * The collateral asset that the backend publishes for TxFlow's category.
 *
 * @throws {PerpsError} `SDKError` when the provider metadata carries none.
 * @internal
 */
export const requireCollateralAsset = async (
  client: PerpsSDKClient,
  opts?: SDKRequestOptions
): Promise<Asset> => (await requireVenue(client, opts)).collateralAsset
