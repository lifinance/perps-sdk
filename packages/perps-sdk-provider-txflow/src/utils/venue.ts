import {
  cachePromise,
  type DeclaredDepositAsset,
  getProviders,
  PerpsError,
  type PerpsSDKClient,
  requireProviderCollateralAsset,
  type SDKRequestOptions,
} from '@lifi/perps-sdk'
import { type Asset, PerpsErrorCode } from '@lifi/perps-types'
import { getAddress, zeroAddress } from 'viem'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'

/** The TxFlow host, collateral and Bridge2 deposit assets that the backend publishes. */
export interface TxflowVenue {
  apiUrl: string
  collateralAsset: Asset
  deposit: { collateral: DeclaredDepositAsset; gas: DeclaredDepositAsset }
}

const readVenue = async (
  client: PerpsSDKClient,
  opts?: SDKRequestOptions
): Promise<TxflowVenue> => {
  const { providers } = await getProviders(client, opts)
  const provider = providers.find(({ key }) => key === TXFLOW_PROVIDER_KEY)
  const token = provider?.depositToken
  if (provider?.apiUrl === undefined || token === undefined) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      'TxFlow provider metadata has no apiUrl or depositToken.'
    )
  }
  return {
    apiUrl: provider.apiUrl.replace(/\/$/, ''),
    collateralAsset: requireProviderCollateralAsset(
      providers,
      TXFLOW_PROVIDER_KEY,
      'TxFlow'
    ),
    deposit: {
      collateral: {
        chainId: token.chainId,
        address: getAddress(token.address),
        decimals: token.decimals,
      },
      // Bridge2 is on Arbitrum, where gas is native ETH.
      gas: { chainId: token.chainId, address: zeroAddress, decimals: 18 },
    },
  }
}

const venues = new WeakMap<PerpsSDKClient, Promise<TxflowVenue>>()

/**
 * The TxFlow venue from the backend provider metadata, so the SDK uses the
 * network of the backend. The first read for a client is kept.
 *
 * @throws {PerpsError} `SDKError` when the provider metadata carries none.
 * @internal
 */
export const requireVenue = (
  client: PerpsSDKClient,
  opts?: SDKRequestOptions
): Promise<TxflowVenue> =>
  cachePromise(
    () => venues.get(client),
    (promise) => {
      if (promise === undefined) {
        venues.delete(client)
      } else {
        venues.set(client, promise)
      }
    },
    () => readVenue(client, opts)
  )
