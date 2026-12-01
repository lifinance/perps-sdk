import type { Asset, Provider } from '@lifi/perps-types'
import { PerpsErrorCode } from '@lifi/perps-types'
import { PerpsError } from '../errors/PerpsError.js'

/**
 * The collateral asset that the backend publishes for the category of a
 * provider that has one category with the provider key as its id. The backend
 * owns the collateral identity, so the venue rows never name it. `name` is the
 * provider name in the error message.
 *
 * @throws {PerpsError} `SDKError` when the provider metadata carries none.
 * @public
 */
export const requireProviderCollateralAsset = (
  providers: readonly Provider[],
  providerKey: string,
  name: string
): Asset => {
  const asset = providers
    .find((provider) => provider.key === providerKey)
    ?.categories.find((category) => category.id === providerKey)?.quoteAsset
  if (asset === null || asset === undefined) {
    const error = new PerpsError(
      PerpsErrorCode.SDKError,
      `${name} provider metadata is missing its collateral asset`
    )
    error.tool = providerKey
    throw error
  }
  return asset
}
