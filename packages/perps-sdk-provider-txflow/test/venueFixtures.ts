import { readFileSync } from 'node:fs'
import {
  MarginMode,
  PositionMarginAdjustment,
  type Provider,
  SigningMethod,
} from '@lifi/perps-types'

/** `/info` reads recorded from a TxFlow testnet throwaway account. */
export type RecordedRead =
  | 'accountAccessStatus'
  | 'activeAssetData'
  | 'approvedAgents'
  | 'approvedBuilders'
  | 'clearinghouseState'
  | 'frontendOpenOrders'
  | 'frontendOpenOrdersWithTpsl'
  | 'historicalOrders'
  | 'tpslOrders'
  | 'triggerOrders'
  | 'userFees'
  | 'userFills'
  | 'userFundings'
  | 'userNonFundingLedgerUpdates'

/** Raw body of a recorded `/info` answer, envelope included. */
export const recordedBody = (read: RecordedRead): string =>
  readFileSync(new URL(`./fixtures/${read}.json`, import.meta.url), 'utf8')

/** Owner of the recorded reads. */
export const RECORDED_ADDRESS = '0xF69d98DBa4B6A9312800e05A50e6b8ADb50054C3'

export const COLLATERAL_ASSET = {
  providerId: 'txflow',
  id: 'USDC',
  displaySymbol: 'USDC',
  displayName: 'USD Coin',
  logoURI: '',
}

/** TxFlow testnet host, where the reads were recorded. */
export const TESTNET_API_URL = 'https://rpc.txflow-testnet.xyz'
export const TESTNET_WS_URL = 'wss://rpc.txflow-testnet.xyz/ws'

/** The USDC on Arbitrum Sepolia that the testnet Bridge2 takes. */
export const TESTNET_DEPOSIT_TOKEN = {
  chainId: 421614,
  address: '0x1088D67F6664EcaEB64a4c45e2A9456540E39f8C',
  decimals: 6,
  symbol: 'USDC',
} as const

export const PROVIDER_METADATA: Provider = {
  key: 'txflow',
  name: 'TxFlow',
  logoURI: '',
  signingMethod: SigningMethod.EIP712,
  active: true,
  apiUrl: TESTNET_API_URL,
  depositToken: TESTNET_DEPOSIT_TOKEN,
  setup: [],
  actions: [],
  supportedIntervals: [],
  fundingHistoryRanges: [],
  rules: {
    orders: {
      minOrderValueScope: 'all',
      reduceOnlyLimitIsIoc: false,
      trigger: { modifyChangesType: false, marketSlippagePct: null },
      twap: { childOrders: null },
    },
    margin: { modes: [MarginMode.CROSS], leveragePrecision: 0 },
    fees: {
      builderFeeRate: { perps: '0.0001', spot: null },
      schedule: { baseMaker: '0', tiers: [], footnote: null },
    },
    transfers: {
      minDepositUsd: null,
      depositFeeUsd: null,
      minWithdrawalUsd: null,
      withdrawalFeeUsd: '1',
      withdrawableAssetIds: null,
    },
    funding: { ratePeriodSeconds: 3600, payoutCadenceSeconds: 3600 },
  },
  categories: [{ id: 'txflow', quoteAsset: COLLATERAL_ASSET }],
}

/** The backend markets: ids are the `perpMeta` indexes as strings. */
export const MARKETS_RESPONSE = {
  markets: [
    {
      providerId: 'txflow',
      id: '1',
      categoryId: 'txflow',
      baseAsset: {
        providerId: 'txflow',
        id: 'BTC',
        displaySymbol: 'BTC',
        logoURI: '',
      },
      quoteAsset: COLLATERAL_ASSET,
      szDecimals: 4,
      priceDecimals: 1,
      priceIncrement: '0.1',
      sizeIncrement: '0.0001',
      markPrice: '59718',
      maxLeverage: 75,
      onlyIsolated: false,
      positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
      funding: { rate: '0.002', nextFundingTime: 0 },
    },
  ],
}
