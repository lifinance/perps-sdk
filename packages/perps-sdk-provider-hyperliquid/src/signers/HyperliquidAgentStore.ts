import { AgentKeyStore, type StorageAdapter } from '@lifi/perps-sdk'
import { PROVIDER_KEY } from '../constants.js'

/**
 * Hyperliquid agent keypair, approved via `APPROVE_AGENT`.
 * @public
 */
export type { AgentKey as HyperliquidAgent } from '@lifi/perps-sdk'

/**
 * The Hyperliquid {@link AgentKeyStore}.
 * @public
 */
export class HyperliquidAgentStore extends AgentKeyStore {
  constructor(storage?: StorageAdapter) {
    super(
      {
        prefix: 'lifi-perps-agent',
        providerKey: PROVIDER_KEY,
        tool: '@lifi/perps-sdk-provider-hyperliquid',
      },
      storage
    )
  }
}
