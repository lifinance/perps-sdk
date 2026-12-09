/** Provider key of Extended in the LI.FI backend's `/providers` response. @public */
export const EXTENDED_PROVIDER_KEY = 'extended'

/** Extended mainnet host. Account routes live under `/api/v1`, onboarding under `/auth`. @public */
export const DEFAULT_EXTENDED_API_URL = 'https://api.starknet.extended.exchange'

/** EIP-712 domain name of the Extended onboarding signatures on mainnet. @internal */
export const EXTENDED_SIGNING_DOMAIN = 'extended.exchange'

/** Description that marks the API keys this SDK creates. @internal */
export const EXTENDED_API_KEY_DESCRIPTION = 'LI.FI perps SDK'

/** Extended refuses requests without a `User-Agent`. @internal */
export const EXTENDED_USER_AGENT = 'lifi-perps-sdk'

/** Page size sent when the caller gives none: Extended returns a cursor on the last page too. @internal */
export const EXTENDED_DEFAULT_PAGE_LIMIT = 100

/** Venue requests one paged read may send before it returns the cursor where it stopped. @internal */
export const EXTENDED_MAX_PAGE_REQUESTS = 5

/**
 * Extended's flat fee schedule (0 bps maker / 2.5 bps taker), the same for
 * every account and market.
 *
 * @public
 */
export const EXTENDED_BASE_FEE_TIER = {
  maker: '0',
  taker: '0.00025',
}

/**
 * Extended mainnet WebSocket: the v2 JSON-RPC stream, where one connection
 * carries every subscription and the account subscribe message carries the
 * API key.
 *
 * @public
 */
export const DEFAULT_EXTENDED_WS_URL =
  'wss://api.starknet.extended.exchange/stream.extended.exchange/v2/rpc'

/** Chain that Extended deposits run on: Arbitrum One. @public */
export const EXTENDED_DEPOSIT_CHAIN_ID = 42161

/** Native USDC on Arbitrum One, the collateral that the deposit bridges. @public */
export const EXTENDED_DEPOSIT_COLLATERAL = {
  chainId: EXTENDED_DEPOSIT_CHAIN_ID,
  address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
  decimals: 6,
} as const

/** Arbitrum One ETH, the gas for the deposit transactions. @public */
export const EXTENDED_DEPOSIT_GAS = {
  chainId: EXTENDED_DEPOSIT_CHAIN_ID,
  address: '0x0000000000000000000000000000000000000000',
  decimals: 18,
} as const

/** Extended's Rhino.fi chain code for each supported deposit and withdrawal chain. @internal */
export const EXTENDED_BRIDGE_CHAINS: Readonly<Record<number, string>> = {
  [EXTENDED_DEPOSIT_CHAIN_ID]: 'ARB',
}

/** Decimals of the collateral amounts in Extended's Stark settlements. @internal */
export const EXTENDED_SETTLEMENT_DECIMALS = 6

/** Rhino.fi chain code of Extended's own side of the bridge. @internal */
export const EXTENDED_VENUE_BRIDGE_CHAIN = 'ARC'
