import { AgentKeyStore, type StorageAdapter } from '@lifi/perps-sdk'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'

/**
 * TxFlow agent keypair, approved via `APPROVE_AGENT`.
 * @public
 */
export type { AgentKey as TxflowAgentKey } from '@lifi/perps-sdk'

/**
 * The TxFlow {@link AgentKeyStore}.
 * @public
 */
export class TxflowAgentStore extends AgentKeyStore {
  constructor(storage?: StorageAdapter) {
    super(
      {
        prefix: 'lifi-perps-txflow-agent',
        providerKey: TXFLOW_PROVIDER_KEY,
        tool: '@lifi/perps-sdk-provider-txflow',
      },
      storage
    )
  }
}
