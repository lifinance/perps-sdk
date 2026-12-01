import type { DeclaredDepositAsset } from '@lifi/perps-sdk'
import type { FeeTier } from '@lifi/perps-types'

/** Provider key of TxFlow in the LI.FI backend's `/providers` response. @public */
export const TXFLOW_PROVIDER_KEY = 'txflow'

/** TxFlow network. @public */
export type TxflowNetwork = 'mainnet' | 'testnet'

/** TxFlow mainnet host. It serves `/info`, `/exchange` and the WebSockets. @public */
export const DEFAULT_TXFLOW_API_URL = 'https://rpc.txflow.com'

/** TxFlow testnet host. @public */
export const TXFLOW_TESTNET_API_URL = 'https://rpc.txflow-testnet.xyz'

/** TxFlow mainnet node WebSocket. One connection carries every channel. @public */
export const DEFAULT_TXFLOW_WS_URL = 'wss://rpc.txflow.com/ws'

/** TxFlow testnet node WebSocket. @public */
export const TXFLOW_TESTNET_WS_URL = 'wss://rpc.txflow-testnet.xyz/ws'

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

/** USDC that a Bridge2 deposit credits, and the gas to send it with. @public */
export interface TxflowDepositAssets {
  collateral: DeclaredDepositAsset
  gas: DeclaredDepositAsset
}

/**
 * Deposit assets of each network. Bridge2 holds the USDC on Arbitrum One on
 * mainnet and on Arbitrum Sepolia (`421614`) on testnet.
 *
 * @public
 */
export const TXFLOW_DEPOSIT_ASSETS: Readonly<
  Record<TxflowNetwork, TxflowDepositAssets>
> = {
  mainnet: {
    collateral: {
      chainId: 42161,
      address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
      decimals: 6,
    },
    gas: {
      chainId: 42161,
      address: '0x0000000000000000000000000000000000000000',
      decimals: 18,
    },
  },
  testnet: {
    collateral: {
      chainId: 421614,
      address: '0x75faf114eafb1BDbe2F0316DF893fd58CE46AA4d',
      decimals: 6,
    },
    gas: {
      chainId: 421614,
      address: '0x0000000000000000000000000000000000000000',
      decimals: 18,
    },
  },
}
