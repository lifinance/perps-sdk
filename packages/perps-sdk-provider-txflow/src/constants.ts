import type { FeeTier } from '@lifi/perps-types'

/** Provider key of TxFlow in the LI.FI backend's `/providers` response. @public */
export const TXFLOW_PROVIDER_KEY = 'txflow'

/** TxFlow mainnet node WebSocket. One connection carries every channel. @public */
export const DEFAULT_TXFLOW_WS_URL = 'wss://rpc.txflow.com/ws'

/**
 * TxFlow API version. Every request sends it in the `x-api-version` header,
 * and the documented response shapes assume it: https://docs.txflow.com/api
 * @internal
 */
export const TXFLOW_API_VERSION = '2026-08-16'

/**
 * Published TxFlow fee tier for an account without volume (VIP 0), used until
 * the account's own `userFees` rates resolve. Rates are fractions: `0.00045`
 * is 4.5 bps.
 *
 * @public
 */
export const TXFLOW_FEE_TIER_FALLBACK: FeeTier = {
  maker: '0.00015',
  taker: '0.00045',
}

/** Page size sent when the caller gives none. @internal */
export const TXFLOW_DEFAULT_PAGE_LIMIT = 100
