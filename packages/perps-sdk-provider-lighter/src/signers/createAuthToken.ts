import type { LighterApiKey } from './LighterKeyStore.js'
import type { LighterSigner } from './LighterSigner.js'

/**
 * Inputs for creating a standard Lighter auth token. The signer and API-key
 * fields identify the registered Lighter account.
 *
 * @public
 */
export interface CreateAuthTokenInputs {
  signer: LighterSigner
  apiKey: Pick<
    LighterApiKey,
    'apiKeyPrivateKey' | 'apiKeyIndex' | 'accountIndex'
  >
}

/**
 * Create a fresh Lighter standard auth token via the WASM signer, valid for one
 * hour from the signer's clock. Returns the opaque bearer string Lighter will
 * accept on its authenticated read endpoints (`getOrders`, `getOrder`,
 * `getActivity`, etc.).
 *
 * This utility carries no SDK-wide coupling — pass an explicit `signer` +
 * `apiKey` and consume the returned bearer however the caller likes.
 * @public
 */
export async function createAuthToken(
  inputs: CreateAuthTokenInputs
): Promise<string> {
  const { signer, apiKey } = inputs
  return signer.createAuthToken({
    apiKeyPrivateKey: apiKey.apiKeyPrivateKey,
    apiKeyIndex: apiKey.apiKeyIndex,
    accountIndex: apiKey.accountIndex,
  })
}
