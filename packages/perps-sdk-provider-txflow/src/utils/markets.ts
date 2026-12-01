import {
  cachePromise,
  getProviders,
  type MarketRegistry,
  type PerpsSDKClient,
  requireProviderCollateralAsset,
  type SDKRequestOptions,
} from '@lifi/perps-sdk'
import type { Asset, Market } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'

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

const readCollateralAsset = async (
  client: PerpsSDKClient,
  opts?: SDKRequestOptions
): Promise<Asset> => {
  const { providers } = await getProviders(client, opts)
  return requireProviderCollateralAsset(
    providers,
    TXFLOW_PROVIDER_KEY,
    'TxFlow'
  )
}

const collateralAssets = new WeakMap<PerpsSDKClient, Promise<Asset>>()

/**
 * The collateral asset that the backend publishes for TxFlow's category. The
 * first read for a client is kept: the collateral identity does not change.
 *
 * @throws {PerpsError} `SDKError` when the provider metadata carries none.
 * @internal
 */
export const requireCollateralAsset = (
  client: PerpsSDKClient,
  opts?: SDKRequestOptions
): Promise<Asset> =>
  cachePromise(
    () => collateralAssets.get(client),
    (promise) => {
      if (promise === undefined) {
        collateralAssets.delete(client)
      } else {
        collateralAssets.set(client, promise)
      }
    },
    () => readCollateralAsset(client, opts)
  )
