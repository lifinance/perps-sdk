import { requireProviderCollateralAsset } from '@lifi/perps-sdk'
import type { Asset, Provider } from '@lifi/perps-types'
import { ONDO_PROVIDER_KEY } from '../constants.js'

/**
 * The collateral asset the backend publishes for Ondo's single category.
 *
 * @throws {PerpsError} `SDKError` when the provider metadata carries none.
 * @public
 */
export const requireOndoCollateralAsset = (
  providers: readonly Provider[]
): Asset => requireProviderCollateralAsset(providers, ONDO_PROVIDER_KEY, 'Ondo')
