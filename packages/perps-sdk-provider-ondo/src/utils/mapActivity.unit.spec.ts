import { AssetRegistry, createPerpsClient } from '@lifi/perps-sdk'
import type { Asset, MarketDisplay } from '@lifi/perps-types'
import { ActivityType, DepositStatus } from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type {
  OndoFundingFeeTransfer,
  OndoLiquidationEvent,
  OndoPosition,
  OndoWalletDeposit,
  OndoWalletWithdrawal,
} from '../types/wire.js'
import {
  mapDepositActivity,
  mapFundingActivity,
  mapLiquidationActivity,
  mapWithdrawalActivity,
  resolveDepositStatus,
} from './mapActivity.js'

const USDC: Asset = {
  providerId: 'ondo',
  id: 'USDC',
  displaySymbol: 'USD Coin',
  logoURI: 'usdc.svg',
}
const BTC: Asset = {
  providerId: 'ondo',
  id: 'BTC',
  displaySymbol: 'Bitcoin',
  logoURI: 'btc.svg',
}
let assetRegistry: AssetRegistry
beforeEach(async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(
    new Response(JSON.stringify({ assets: [USDC, BTC] }), { status: 200 })
  )
  assetRegistry = new AssetRegistry(
    createPerpsClient({ integrator: 'test', apiKey: 'test' }),
    'ondo'
  )
  await assetRegistry.sync()
})
afterEach(() => vi.restoreAllMocks())

const MARKET: MarketDisplay = {
  providerId: 'ondo',
  id: 'AAPL-USD.P',
  categoryId: 'ondo',
  baseAsset: {
    providerId: 'ondo',
    id: 'AAPL',
    displaySymbol: 'AAPL',
    logoURI: '',
  },
  quoteAsset: {
    providerId: 'ondo',
    id: 'USD',
    displaySymbol: 'USD',
    logoURI: '',
  },
}

const FUNDING: OndoFundingFeeTransfer = {
  market: 'AAPL-USD.P',
  time: '2026-07-01T12:00:00Z',
  markPrice: '202.05',
  positionSize: '10',
  positionDirection: 'long',
  rate: '0.0001',
  payer: 'long',
  amount: '-0.12',
}

const TRIGGERING_POSITION: OndoPosition = {
  market: 'AAPL-USD.P',
  direction: 'long',
  netQuantity: '10',
  averageEntryPrice: '200.5',
  usedMargin: '401',
  unrealizedPnl: '-180',
  markPrice: '182',
  liquidationPrice: '182.3',
  bankruptcyPrice: '180.5',
  maintenanceMargin: '40.1',
  notionalValue: '1820',
  leverage: '5',
  netFundingSinceNeutral: '-0.12',
  returnOnEquity: '-0.44',
}

const LIQUIDATION: OndoLiquidationEvent = {
  id: 'liq-1',
  time: '2026-07-01T14:00:00Z',
  initiatedAt: '2026-07-01T13:59:58Z',
  accountId: 'acct-1',
  status: 'stop',
  insuranceFundUsed: '0',
  adl: false,
  retryCount: 0,
  triggeringPositions: [TRIGGERING_POSITION],
  filledQuoteSize: '1820',
  filledQuantity: '10',
}

describe('mapFundingActivity', () => {
  it('maps a funding transfer, synthesizing a deterministic id', () => {
    expect(mapFundingActivity(FUNDING, MARKET)).toEqual({
      id: 'funding:AAPL-USD.P:2026-07-01T12:00:00.000Z',
      provider: 'ondo',
      timestamp: '2026-07-01T12:00:00.000Z',
      type: ActivityType.FUNDING,
      market: MARKET,
      amount: '-0.12',
      positionSize: '10',
      fundingRate: '0.0001',
    })
  })
})

const SECOND_POSITION: OndoPosition = {
  ...TRIGGERING_POSITION,
  market: 'TSLA-USD.P',
  netQuantity: '4',
}

const SECOND_MARKET: MarketDisplay = {
  ...MARKET,
  id: 'TSLA-USD.P',
  baseAsset: { ...MARKET.baseAsset, id: 'TSLA', displaySymbol: 'TSLA' },
}

const resolveMarket = (market: string): MarketDisplay =>
  market === 'TSLA-USD.P' ? SECOND_MARKET : MARKET

describe('mapLiquidationActivity', () => {
  it('maps a single-position liquidation event', () => {
    expect(mapLiquidationActivity(LIQUIDATION, resolveMarket)).toEqual({
      id: 'liq-1',
      provider: 'ondo',
      timestamp: '2026-07-01T14:00:00.000Z',
      type: ActivityType.LIQUIDATION,
      liquidatedNotionalPosition: '1820',
      leverageType: 'cross',
      liquidatedPositions: [{ market: MARKET, size: '10' }],
    })
  })

  it('retains every market and size of a multi-position liquidation', () => {
    const mapped = mapLiquidationActivity(
      {
        ...LIQUIDATION,
        triggeringPositions: [TRIGGERING_POSITION, SECOND_POSITION],
      },
      resolveMarket
    )

    expect(mapped?.liquidatedPositions).toEqual([
      { market: MARKET, size: '10' },
      { market: SECOND_MARKET, size: '4' },
    ])
  })

  it('omits unavailable liquidation metrics instead of reporting zero', () => {
    const mapped = mapLiquidationActivity(
      { ...LIQUIDATION, filledQuoteSize: undefined },
      resolveMarket
    )

    expect(mapped).not.toBeNull()
    expect(mapped).not.toHaveProperty('liquidatedNotionalPosition')
    expect(mapped).not.toHaveProperty('accountValue')
  })

  it('drops an event that identifies no liquidated position', () => {
    expect(
      mapLiquidationActivity(
        { ...LIQUIDATION, triggeringPositions: undefined },
        resolveMarket
      )
    ).toBeNull()
    expect(
      mapLiquidationActivity(
        { ...LIQUIDATION, triggeringPositions: [] },
        resolveMarket
      )
    ).toBeNull()
  })
})

const DEPOSIT: OndoWalletDeposit = {
  coin: 'USDC',
  size: '1000.00',
  status: 'confirmed',
  txid: '0xabc123',
  fromAddress: '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF',
  time: '2026-07-01T10:30:00Z',
  chainId: 'eth-mainnet',
  usdValue: '1000.00',
  currentConfirmations: 64,
  requiredConfirmations: 64,
}

const WITHDRAWAL: OndoWalletWithdrawal = {
  coin: 'USDC',
  size: '500.00',
  status: 'complete',
  address: '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF',
  withdrawal_id: 'w_9f8e7d6c5b4a3210',
  txid: '0xdef456',
  customer_withdrawal_id: 'my-withdrawal-001',
  time: '2026-07-02T15:45:00Z',
  chainId: 'eth-mainnet',
  usdValue: '500.00',
  usdFee: '1.50',
  from: { id: '10458932786832481', wallet: 'margin' },
}

// A live `GET /v1/wallet/withdrawals` row. The live API sends
// `WITHDRAWAL_`-prefixed statuses that the REST spec does not list.
const LIVE_WITHDRAWAL: OndoWalletWithdrawal = {
  coin: 'USDC',
  size: '3',
  status: 'WITHDRAWAL_PENDING',
  address: '0x86DBd094BC7436BD106C53a6a137Ab0Ab810A6A9',
  withdrawal_id:
    '31409051b20126ff068dc554da91f6a03b9ca8c558cf342f7efefabf1ac56775omni213210',
  txid: '0x0c65e3fc3f5225b835d8ac685d3dfe8655e94835ada61d3d8368e3424fdf6ed1',
  customer_withdrawal_id: 'margin-1790613192268',
  time: '2026-09-28T16:33:23.895466126Z',
  chainId: 'eth-mainnet',
  usdValue: '3',
  usdFee: '1',
  from: { id: '17240086850015432720', wallet: 'margin' },
}

// Every wire `chainId` Ondo's REST spec enumerates that names no EVM mainnet.
const UNLINKED_ONDO_CHAIN_IDS = [
  'avax-fuji-c-chain',
  'eth-sepolia',
  'btc-mainnet',
  'btc-testnet',
  'sol-mainnet',
  'sol-testnet',
  'bsc-testnet',
]

describe('mapDepositActivity', () => {
  it('omits the status of a deposit whose status is outside the REST spec', () => {
    const drifted: OndoWalletDeposit = JSON.parse(
      JSON.stringify({ ...DEPOSIT, status: 'refunded' })
    )

    const activity = mapDepositActivity(drifted, assetRegistry)

    expect(activity).not.toHaveProperty('status')
    expect(activity?.txHash).toBe('0xabc123')
  })

  it('links a deposit with the numeric Ondo wire chain id to its explorer', () => {
    expect(
      mapDepositActivity({ ...DEPOSIT, chainId: '1' }, assetRegistry)
        ?.explorerLink
    ).toBe('https://etherscan.io/tx/0xabc123')
  })

  it('maps an Ondo deposit to the public deposit shape', () => {
    expect(mapDepositActivity(DEPOSIT, assetRegistry)).toEqual({
      id: 'deposit:0xabc123',
      provider: 'ondo',
      timestamp: '2026-07-01T10:30:00.000Z',
      type: ActivityType.DEPOSIT,
      asset: USDC,
      amount: '1000.00',
      counterpartyAddress: '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF',
      explorerLink: 'https://etherscan.io/tx/0xabc123',
      txHash: '0xabc123',
      status: DepositStatus.CREDITED,
    })
  })

  it('omits the counterparty address when Ondo names no sending address', () => {
    expect(
      mapDepositActivity({ ...DEPOSIT, fromAddress: '' }, assetRegistry)
    ).not.toHaveProperty('counterpartyAddress')
  })

  it('resolves the venue coin by primary identity, not display symbol', () => {
    expect(
      mapDepositActivity({ ...DEPOSIT, coin: 'BTC' }, assetRegistry)?.asset
    ).toEqual(BTC)
  })

  it('suffixes the id with the log index when one transaction carries several deposits', () => {
    expect(
      mapDepositActivity({ ...DEPOSIT, logIndex: '7' }, assetRegistry)?.id
    ).toBe('deposit:0xabc123:7')
  })

  it('maps a pending deposit to PENDING', () => {
    expect(
      mapDepositActivity({ ...DEPOSIT, status: 'pending' }, assetRegistry)
        ?.status
    ).toBe(DepositStatus.PENDING)
  })

  it('omits the explorer link and the transaction hash when Ondo reports no transaction id', () => {
    const activity = mapDepositActivity({ ...DEPOSIT, txid: '' }, assetRegistry)
    expect(activity).not.toHaveProperty('explorerLink')
    expect(activity).not.toHaveProperty('txHash')
  })

  it('resolves the explorer from the wire chain id', () => {
    expect(
      mapDepositActivity({ ...DEPOSIT, chainId: 'eth-mainnet' }, assetRegistry)
        ?.explorerLink
    ).toBe('https://etherscan.io/tx/0xabc123')
  })

  it('resolves the SnowTrace explorer for an Avalanche C-Chain deposit', () => {
    expect(
      mapDepositActivity({ ...DEPOSIT, chainId: 'avax-c-chain' }, assetRegistry)
        ?.explorerLink
    ).toBe('https://snowtrace.io/tx/0xabc123')
  })

  it('resolves the BscScan explorer for a BNB Smart Chain deposit', () => {
    expect(
      mapDepositActivity({ ...DEPOSIT, chainId: 'bsc-mainnet' }, assetRegistry)
        ?.explorerLink
    ).toBe('https://bscscan.com/tx/0xabc123')
  })

  it.each(
    UNLINKED_ONDO_CHAIN_IDS
  )('omits the explorer link for a deposit on %s', (chainId) => {
    expect(
      mapDepositActivity({ ...DEPOSIT, chainId }, assetRegistry)
    ).not.toHaveProperty('explorerLink')
  })

  it('keeps two deposits distinct when Ondo reports no transaction id', () => {
    const first = mapDepositActivity({ ...DEPOSIT, txid: '' }, assetRegistry)
    const second = mapDepositActivity(
      { ...DEPOSIT, txid: '', size: '250.00' },
      assetRegistry
    )

    expect(first?.id).toBe('deposit:2026-07-01T10:30:00Z:USDC:1000.00')
    expect(second?.id).not.toBe(first?.id)
  })
})

describe('resolveDepositStatus', () => {
  const PENDING_DEPOSIT: OndoWalletDeposit = {
    ...DEPOSIT,
    status: 'pending',
    txid: '0xdef789',
    currentConfirmations: 3,
  }

  it('reports a pending deposit as PENDING', () => {
    expect(
      resolveDepositStatus([DEPOSIT, PENDING_DEPOSIT], {
        chainId: 1,
        txHash: '0xdef789',
      })
    ).toBe(DepositStatus.PENDING)
  })

  it('reports a confirmed deposit as CREDITED', () => {
    expect(
      resolveDepositStatus([DEPOSIT, PENDING_DEPOSIT], {
        chainId: 1,
        txHash: '0xabc123',
      })
    ).toBe(DepositStatus.CREDITED)
  })

  it('matches the transaction hash without case', () => {
    expect(
      resolveDepositStatus([{ ...DEPOSIT, txid: '0xABC123' }], {
        chainId: 1,
        txHash: '0xabc123',
      })
    ).toBe(DepositStatus.CREDITED)
  })

  it('matches the EVM chain id of the Ondo wire chain id', () => {
    expect(
      resolveDepositStatus([{ ...DEPOSIT, chainId: 'avax-c-chain' }], {
        chainId: 43114,
        txHash: '0xabc123',
      })
    ).toBe(DepositStatus.CREDITED)
  })

  it('resolves undefined when the deposit with that hash is on another chain', () => {
    expect(
      resolveDepositStatus([DEPOSIT], { chainId: 56, txHash: '0xabc123' })
    ).toBeUndefined()
  })

  it('resolves undefined when no deposit carries the hash', () => {
    expect(
      resolveDepositStatus([DEPOSIT], { chainId: 1, txHash: '0x999' })
    ).toBeUndefined()
  })

  it('resolves undefined for an empty hash, also beside a deposit without a txid', () => {
    expect(
      resolveDepositStatus([{ ...DEPOSIT, txid: '' }], {
        chainId: 1,
        txHash: '',
      })
    ).toBeUndefined()
  })

  it.each([
    ['1', 1],
    ['43114', 43114],
    ['56', 56],
  ])('matches the numeric Ondo wire chain id %s', (wireChainId, chainId) => {
    expect(
      resolveDepositStatus([{ ...DEPOSIT, chainId: wireChainId }], {
        chainId,
        txHash: '0xabc123',
      })
    ).toBe(DepositStatus.CREDITED)
  })

  it('reports a transaction as PENDING while any of its deposits is pending', () => {
    expect(
      resolveDepositStatus(
        [
          { ...DEPOSIT, logIndex: '0' },
          { ...DEPOSIT, logIndex: '1', status: 'pending' },
        ],
        { chainId: 1, txHash: '0xabc123' }
      )
    ).toBe(DepositStatus.PENDING)
  })

  it('reports a transaction as CREDITED when all of its deposits are confirmed', () => {
    expect(
      resolveDepositStatus(
        [
          { ...DEPOSIT, logIndex: '0' },
          { ...DEPOSIT, logIndex: '1' },
        ],
        { chainId: 1, txHash: '0xabc123' }
      )
    ).toBe(DepositStatus.CREDITED)
  })

  it('resolves undefined for a status outside the REST spec', () => {
    const drifted: OndoWalletDeposit = JSON.parse(
      JSON.stringify({ ...DEPOSIT, status: 'refunded' })
    )

    expect(
      resolveDepositStatus([drifted], { chainId: 1, txHash: '0xabc123' })
    ).toBeUndefined()
  })
})

describe('mapWithdrawalActivity', () => {
  it('maps an Ondo withdrawal to the public withdrawal shape', () => {
    expect(mapWithdrawalActivity(WITHDRAWAL, assetRegistry)).toEqual({
      id: 'w_9f8e7d6c5b4a3210',
      provider: 'ondo',
      timestamp: '2026-07-02T15:45:00.000Z',
      type: ActivityType.WITHDRAWAL,
      asset: USDC,
      amount: '500.00',
      fee: { amount: '1.50', asset: 'USD' },
      explorerLink: 'https://etherscan.io/tx/0xdef456',
    })
  })

  it('denominates the fee in USD when Ondo withdraws another asset', () => {
    expect(
      mapWithdrawalActivity(
        { ...WITHDRAWAL, coin: 'BTC', usdFee: '4.20' },
        assetRegistry
      )?.fee
    ).toEqual({ amount: '4.20', asset: 'USD' })
  })

  it('omits the fee when Ondo reports none', () => {
    expect(
      mapWithdrawalActivity({ ...WITHDRAWAL, usdFee: undefined }, assetRegistry)
    ).not.toHaveProperty('fee')
  })

  it('resolves the explorer from the wire chain id', () => {
    expect(
      mapWithdrawalActivity(
        { ...WITHDRAWAL, chainId: 'eth-mainnet' },
        assetRegistry
      )?.explorerLink
    ).toBe('https://etherscan.io/tx/0xdef456')
  })

  it('resolves the SnowTrace explorer for an Avalanche C-Chain withdrawal', () => {
    expect(
      mapWithdrawalActivity(
        { ...WITHDRAWAL, chainId: 'avax-c-chain' },
        assetRegistry
      )?.explorerLink
    ).toBe('https://snowtrace.io/tx/0xdef456')
  })

  it('resolves the BscScan explorer for a BNB Smart Chain withdrawal', () => {
    expect(
      mapWithdrawalActivity(
        { ...WITHDRAWAL, chainId: 'bsc-mainnet' },
        assetRegistry
      )?.explorerLink
    ).toBe('https://bscscan.com/tx/0xdef456')
  })

  it.each(
    UNLINKED_ONDO_CHAIN_IDS
  )('omits the explorer link for a withdrawal on %s', (chainId) => {
    expect(
      mapWithdrawalActivity({ ...WITHDRAWAL, chainId }, assetRegistry)
    ).not.toHaveProperty('explorerLink')
  })

  it('maps a live pending withdrawal with its explorer link', () => {
    expect(mapWithdrawalActivity(LIVE_WITHDRAWAL, assetRegistry)).toEqual({
      id: '31409051b20126ff068dc554da91f6a03b9ca8c558cf342f7efefabf1ac56775omni213210',
      provider: 'ondo',
      timestamp: '2026-09-28T16:33:23.895Z',
      type: ActivityType.WITHDRAWAL,
      asset: USDC,
      amount: '3',
      fee: { amount: '1', asset: 'USD' },
      explorerLink:
        'https://etherscan.io/tx/0x0c65e3fc3f5225b835d8ac685d3dfe8655e94835ada61d3d8368e3424fdf6ed1',
    })
  })

  it('keeps a live settled withdrawal', () => {
    expect(
      mapWithdrawalActivity(
        { ...LIVE_WITHDRAWAL, status: 'WITHDRAWAL_SUCCESS' },
        assetRegistry
      )
    ).not.toBe(null)
  })

  it('keeps a pending withdrawal', () => {
    expect(
      mapWithdrawalActivity({ ...WITHDRAWAL, status: 'pending' }, assetRegistry)
    ).not.toBe(null)
  })

  it('keeps a withdrawal whose status Ondo reports as unknown', () => {
    expect(
      mapWithdrawalActivity({ ...WITHDRAWAL, status: 'unknown' }, assetRegistry)
    ).not.toBe(null)
  })

  it('drops a withdrawal that moved no value', () => {
    expect(
      mapWithdrawalActivity({ ...WITHDRAWAL, status: 'failure' }, assetRegistry)
    ).toBe(null)
    expect(
      mapWithdrawalActivity(
        { ...WITHDRAWAL, status: 'cancelled' },
        assetRegistry
      )
    ).toBe(null)
  })

  it('omits the explorer link when Ondo reports no transaction id', () => {
    expect(
      mapWithdrawalActivity({ ...WITHDRAWAL, txid: '' }, assetRegistry)
    ).not.toHaveProperty('explorerLink')
  })
})

describe('unresolved ledger assets', () => {
  it('rejects an unresolved deposit coin', () => {
    expect(() =>
      mapDepositActivity({ ...DEPOSIT, coin: 'USD Coin' }, assetRegistry)
    ).toThrow(/stale or mis-keyed/)
  })
  it('rejects an unresolved withdrawal coin', () => {
    expect(() =>
      mapWithdrawalActivity({ ...WITHDRAWAL, coin: 'USD Coin' }, assetRegistry)
    ).toThrow(/stale or mis-keyed/)
  })
})
