// biome-ignore-all lint/performance/noBarrelFile: package public entry point.

/**
 * TxFlow provider plugin for `@lifi/perps-sdk`. TxFlow is a perps exchange on
 * its own chain, with an API close to Hyperliquid's: every action is EIP-712
 * typed data, and an agent key signs the trading actions.
 *
 * @packageDocumentation
 * @public
 */

export { projectTxflowConfigSettings } from './accountConfig.js'
export { getAccountSummary } from './accountSummary.js'
export {
  DEFAULT_TXFLOW_WS_URL,
  TXFLOW_FEE_TIER_FALLBACK,
  TXFLOW_PROVIDER_KEY,
} from './constants.js'
export { txflowSignActions } from './signers/signActions.js'
export {
  type TxflowAgentKey,
  TxflowAgentStore,
} from './signers/TxflowAgentStore.js'
export {
  TxFlow,
  type TxflowPerpsProvider,
  type TxflowProviderOptions,
  txflowProvider,
} from './TxflowProvider.js'
export type * from './types/wire.js'
export { type InfoRequestOptions, infoRequest } from './utils/infoClient.js'
export {
  TxflowWsProvider,
  type TxflowWsProviderOptions,
  txflowWsProvider,
} from './websocket/TxflowWsProvider.js'
