import { PerpsError, type PerpsSDKClient } from '@lifi/perps-sdk'
import {
  type AccountResponse,
  type Asset,
  type Balance,
  type LighterAccountConfig,
  type LighterProviderKey,
  MarginMode,
  type Position,
  PositionMarginAdjustment,
  PositionSide,
} from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAccountSummary, lighterPortfolioValue } from './accountSummary.js'
import { lighterProvider } from './LighterProvider.js'
import { storageWithReadOnlyToken } from './readOnlyTokenStorage.mock.js'

const USDC: Asset = {
  providerId: 'lighter',
  id: 'USDC',
  displaySymbol: 'USDC',
  logoURI: 'https://x/usdc.png',
}

const balance = (valueUsd: string): Balance => ({
  categoryId: 'lighter',
  asset: USDC,
  units: valueUsd,
  valueUsd,
})

const position = (
  marginUsed: string,
  unrealizedPnl: string,
  marginMode = MarginMode.CROSS
): Position => ({
  market: {
    providerId: 'lighter',
    id: '1',
    categoryId: 'lighter',
    baseAsset: { ...USDC, id: 'ETH', displaySymbol: 'ETH' },
    quoteAsset: USDC,
    positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
  },
  side: PositionSide.LONG,
  size: '1',
  entryPrice: '100',
  markPrice: '110',
  liquidationPrice: '50',
  unrealizedPnl,
  accruedFunding: '0',
  leverage: '10',
  marginUsed,
  initialMarginRequirement: marginUsed,
  marginMode,
})

const account = (
  crossAssetValue: string,
  totalAssetValue: string,
  balances: Balance[] = [],
  provider: LighterProviderKey = 'lighter',
  configOverrides: Partial<LighterAccountConfig> = {}
): AccountResponse => ({
  provider,
  address: '0x0000000000000000000000000000000000000001',
  balances,
  collateralBalances: [balance(totalAssetValue)],
  positions: [],
  marginUsed: '0',
  unrealizedPnl: '0',
  feeTier: { maker: '0', taker: '0' },
  config: {
    provider,
    accountIndex: 0,
    apiKeyIndex: 0,
    apiKeyRegistered: true,
    accountType: 0,
    availableBalance: crossAssetValue,
    crossAssetValue,
    crossInitialMarginRequirement: '0',
    totalAssetValue,
    collateralSpotBalance: '0',
    accountTradingMode: 0,
    pooledCollateral: false,
    assetCollateral: [],
    readOnlyTokenApproved: true,
    referralPresent: false,
    ...configOverrides,
  },
})

describe('getAccountSummary', () => {
  it('reads availableMargin from the cross figures and portfolioValue from total_asset_value', () => {
    const summary = getAccountSummary(account('800', '1000'), [
      position('200', '50'),
    ])
    expect(summary.availableMargin).toBe('800')
    expect(summary.portfolioValue).toBe('1000')
    expect(summary.marginUsed).toBe('200')
    expect(summary.unrealizedPnl).toBe('50')
  })

  it('reads availableMargin as cross_asset_value minus the cross IMR, not available_balance', () => {
    const summary = getAccountSummary(
      account('1000', '1300', [], 'lighter', {
        availableBalance: '900',
        crossInitialMarginRequirement: '200',
      }),
      []
    )
    expect(summary.availableMargin).toBe('800')
  })

  it('floors availableMargin at 0 when the cross IMR exceeds cross_asset_value', () => {
    const summary = getAccountSummary(
      account('100', '100', [], 'lighter', {
        crossInitialMarginRequirement: '150.5',
      }),
      []
    )
    expect(summary.availableMargin).toBe('0')
  })

  it('rejects a non-decimal cross IMR', () => {
    const broken = account('100', '100', [], 'lighter', {
      crossInitialMarginRequirement: 'n/a',
    })
    expect(() => getAccountSummary(broken, [])).toThrow(PerpsError)
  })

  it('carries an isolated allocation in total_asset_value without re-adding it', () => {
    // Captured from a real account: free cross collateral 1.506802, one
    // isolated BTC position with allocated_margin 10.179731 and uPnL
    // -0.006954; the venue's total_asset_value read 11.679579.
    const summary = getAccountSummary(account('1.506802', '11.679579'), [
      position('10.179731', '-0.006954', MarginMode.ISOLATED),
    ])
    expect(summary.availableMargin).toBe('1.506802')
    expect(summary.portfolioValue).toBe('11.679579')
  })

  it('adds every non-settlement spot row value and the settlement spot balance to total_asset_value', () => {
    const summary = getAccountSummary(
      account(
        '800',
        '1000',
        [
          balance('250'),
          { ...balance('814.23'), asset: { ...USDC, id: '1' } },
          { ...balance('0'), asset: { ...USDC, id: '0' } },
        ],
        'lighter',
        { collateralSpotBalance: '250' }
      ),
      [position('200', '0')]
    )
    expect(summary.portfolioValue).toBe('2064.23')
  })

  it('counts the settlement token once per route and never adds a settlement row', () => {
    // total_asset_value carries the perps-route USDC and collateralSpotBalance
    // the spot-route USDC, so the settlement rows add nothing.
    const summary = getAccountSummary(
      account('800', '1000', [balance('103.00085138124')], 'lighter', {
        collateralSpotBalance: '103.00085138124',
      }),
      []
    )
    expect(summary.portfolioValue).toBe('1103.00085138124')
    expect(summary.availableMargin).toBe('800')
  })

  it('counts a unified pooled settlement row once', () => {
    const pooled: Balance = {
      categoryId: 'spot',
      asset: { ...USDC, id: '3' },
      units: '1003',
      valueUsd: '1003',
      transferable: '803',
    }
    const summary = getAccountSummary(
      {
        ...account('800', '1000', [pooled], 'lighter', {
          accountTradingMode: 1,
          pooledCollateral: true,
          collateralSpotBalance: '3',
        }),
        collateralBalances: [],
      },
      []
    )
    expect(summary.portfolioValue).toBe('1003')
  })

  it('writes a dust total in plain decimal notation', () => {
    const summary = getAccountSummary(
      account('0.00000001', '0', [balance('0.00000001')], 'lighter', {
        collateralSpotBalance: '0.00000001',
      }),
      [position('0.00000001', '-0.00000001')]
    )
    expect(summary).toEqual({
      portfolioValue: '0.00000001',
      availableMargin: '0.00000001',
      marginUsed: '0.00000001',
      unrealizedPnl: '-0.00000001',
    })
  })

  it('rejects a non-decimal spot balance value', () => {
    const broken = account('800', '1000', [
      { ...balance('n/a'), asset: { ...USDC, id: '1' } },
    ])
    expect(() => getAccountSummary(broken, [])).toThrow(PerpsError)
  })

  it('rejects a non-decimal settlement spot balance', () => {
    const broken = account('800', '1000', [], 'lighter', {
      collateralSpotBalance: 'n/a',
    })
    expect(() => getAccountSummary(broken, [])).toThrow(PerpsError)
  })

  it('aggregates margin used and pnl across multiple positions', () => {
    const summary = getAccountSummary(account('1000', '1250'), [
      position('100', '10'),
      position('150', '-30'),
    ])
    expect(summary.marginUsed).toBe('250')
    expect(summary.unrealizedPnl).toBe('-20')
    expect(summary.availableMargin).toBe('1000')
  })

  it('skips a total term that does not match the decimal pattern and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const summary = getAccountSummary(account('1000', '1250'), [
      position('100', '10'),
      position('bad-margin', 'bad-pnl'),
      position('bad-margin', 'bad-pnl'),
    ])
    expect(summary.marginUsed).toBe('100')
    expect(summary.unrealizedPnl).toBe('10')
    expect(warn).toHaveBeenCalledTimes(2)
    expect(warn).toHaveBeenCalledWith(
      "[lighter] skipping a `position.marginUsed` term that does not match the decimal pattern: 'bad-margin'"
    )
    expect(warn).toHaveBeenCalledWith(
      "[lighter] skipping a `position.unrealizedPnl` term that does not match the decimal pattern: 'bad-pnl'"
    )
    warn.mockRestore()
  })

  it('returns string scalars for an empty account', () => {
    expect(getAccountSummary(account('0', '0'), [])).toEqual({
      portfolioValue: '0',
      availableMargin: '0',
      marginUsed: '0',
      unrealizedPnl: '0',
    })
  })

  it('accepts the Robinhood-chain deployment config', () => {
    const rh = account('800', '1000', [], 'lighter-rh')
    expect(getAccountSummary(rh, []).availableMargin).toBe('800')
  })

  it('rejects a non-Lighter account config', () => {
    const foreign = {
      ...account('800', '1000'),
      config: { provider: 'ondo' },
    } as unknown as AccountResponse
    expect(() => getAccountSummary(foreign, [])).toThrow(PerpsError)
  })

  it('rejects a non-decimal venue figure', () => {
    const broken = account('800', 'n/a')
    expect(() => getAccountSummary(broken, [])).toThrow(PerpsError)
  })
})

describe('lighterPortfolioValue', () => {
  it('adds every spot value to the perps equity', () => {
    expect(lighterPortfolioValue('12.5', ['50.25', '0', '0.1'])).toBe('62.85')
  })

  it('returns the perps equity without spot values', () => {
    expect(lighterPortfolioValue('7', [])).toBe('7')
  })

  it('rejects a non-decimal spot value', () => {
    expect(() => lighterPortfolioValue('7', ['n/a'])).toThrow(PerpsError)
  })
})

// ---------------------------------------------------------------------------
// Recorded venue snapshot: Lighter `GET /api/v1/account?by=l1_address` for
// address `0xDbab51f11B3c5CE383776e6AE6B121E527aCD9Af` (account index 7684),
// recorded 2026-09-22T15:20:58Z. Every value below is copied verbatim from
// that response's non-zero position and asset rows — the zero-size position
// rows are omitted, since `mapOpenPositions` drops them before the SDK ever
// sees them and keeping them would only add noise.
// ---------------------------------------------------------------------------

const ADDRESS = '0xDbab51f11B3c5CE383776e6AE6B121E527aCD9Af' as const

const POSITIONS = [
  {
    market_id: 1,
    symbol: 'BTC',
    initial_margin_fraction: '2.00',
    open_order_count: 14,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '0.28253',
    avg_entry_price: '86150.9',
    position_value: '24330.522998',
    unrealized_pnl: '-9.701078',
    realized_pnl: '0.000000',
    liquidation_price: '0',
    total_funding_paid_out: '-0.450766',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 4,
    symbol: '1000PEPE',
    initial_margin_fraction: '10.00',
    open_order_count: 6,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '1384631',
    avg_entry_price: '0.004995',
    position_value: '6805.461365',
    unrealized_pnl: '111.292719',
    realized_pnl: '0.000000',
    liquidation_price: '0.26218876697561394',
    total_funding_paid_out: '15.540546',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 5,
    symbol: 'WIF',
    initial_margin_fraction: '10.00',
    open_order_count: 7,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '2117.5',
    avg_entry_price: '0.25667',
    position_value: '548.241925',
    unrealized_pnl: '4.742661',
    realized_pnl: '0.000000',
    liquidation_price: '0',
    total_funding_paid_out: '-0.029247',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 8,
    symbol: 'LINK',
    initial_margin_fraction: '10.00',
    open_order_count: 10,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '2485.4',
    avg_entry_price: '13.01378',
    position_value: '32318.948608',
    unrealized_pnl: '25.501914',
    realized_pnl: '0.000000',
    liquidation_price: '156.33225309777552',
    total_funding_paid_out: '0.000000',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 14,
    symbol: 'POL',
    initial_margin_fraction: '12.50',
    open_order_count: 8,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '40900',
    avg_entry_price: '0.108609',
    position_value: '4396.872700',
    unrealized_pnl: '45.243323',
    realized_pnl: '0.000000',
    liquidation_price: '8.695732652258691',
    total_funding_paid_out: '37.859040',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 15,
    symbol: 'TRUMP',
    initial_margin_fraction: '10.00',
    open_order_count: 10,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '231.93',
    avg_entry_price: '2.1446',
    position_value: '506.836629',
    unrealized_pnl: '9.448843',
    realized_pnl: '0.000000',
    liquidation_price: '0',
    total_funding_paid_out: '-0.006216',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 19,
    symbol: '1000FLOKI',
    initial_margin_fraction: '20.00',
    open_order_count: 8,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '304171',
    avg_entry_price: '0.029248',
    position_value: '9016.540953',
    unrealized_pnl: '-120.035668',
    realized_pnl: '0.000000',
    liquidation_price: '1.138050850576074',
    total_funding_paid_out: '7.217602',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 21,
    symbol: 'FARTCOIN',
    initial_margin_fraction: '10.00',
    open_order_count: 8,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '39141.8',
    avg_entry_price: '0.20012',
    position_value: '7848.713736',
    unrealized_pnl: '-15.708385',
    realized_pnl: '0.000000',
    liquidation_price: '9.30151262786104',
    total_funding_paid_out: '25.100221',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 25,
    symbol: 'BNB',
    initial_margin_fraction: '5.00',
    open_order_count: 10,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '54.06',
    avg_entry_price: '786.6380',
    position_value: '42612.584166',
    unrealized_pnl: '86.936496',
    realized_pnl: '0.000000',
    liquidation_price: '0',
    total_funding_paid_out: '-3.164961',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 34,
    symbol: 'DATA',
    initial_margin_fraction: '10.00',
    open_order_count: 0,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '0.01',
    avg_entry_price: '0.3053',
    position_value: '0.002155',
    unrealized_pnl: '0.000898',
    realized_pnl: '0.000000',
    liquidation_price: '35622923.53962113',
    total_funding_paid_out: '-1761.747996',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 39,
    symbol: 'ADA',
    initial_margin_fraction: '10.00',
    open_order_count: 10,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '177173.7',
    avg_entry_price: '0.24856',
    position_value: '44638.913715',
    unrealized_pnl: '-600.531769',
    realized_pnl: '0.000000',
    liquidation_price: '2.2625714028448423',
    total_funding_paid_out: '16.107369',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 46,
    symbol: 'LDO',
    initial_margin_fraction: '10.00',
    open_order_count: 7,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '50188.9',
    avg_entry_price: '0.42434',
    position_value: '20580.962223',
    unrealized_pnl: '716.140489',
    realized_pnl: '0.000000',
    liquidation_price: '7.507839292437398',
    total_funding_paid_out: '123.969696',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 66,
    symbol: 'USELESS',
    initial_margin_fraction: '33.33',
    open_order_count: 8,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '18786.0',
    avg_entry_price: '0.30005',
    position_value: '5762.041920',
    unrealized_pnl: '125.366720',
    realized_pnl: '0.000000',
    liquidation_price: '0',
    total_funding_paid_out: '-0.081436',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 89,
    symbol: 'EDEN',
    initial_margin_fraction: '33.33',
    open_order_count: 8,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '9316.2',
    avg_entry_price: '0.05908',
    position_value: '571.548870',
    unrealized_pnl: '-21.187786',
    realized_pnl: '0.000000',
    liquidation_price: '33.83790653911859',
    total_funding_paid_out: '0.189904',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 90,
    symbol: 'ZEC',
    initial_margin_fraction: '5.00',
    open_order_count: 10,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '4.814',
    avg_entry_price: '1518.516',
    position_value: '7472.353382',
    unrealized_pnl: '-162.219572',
    realized_pnl: '0.000000',
    liquidation_price: '77706.10622318077',
    total_funding_paid_out: '67.179982',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 91,
    symbol: 'MON',
    initial_margin_fraction: '10.00',
    open_order_count: 14,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '180066.7',
    avg_entry_price: '0.02578',
    position_value: '4796.976888',
    unrealized_pnl: '-154.002268',
    realized_pnl: '0.000000',
    liquidation_price: '2.004958218977808',
    total_funding_paid_out: '0.610005',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 171,
    symbol: 'BIO',
    initial_margin_fraction: '33.33',
    open_order_count: 10,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: -1,
    position: '133699',
    avg_entry_price: '0.029014',
    position_value: '3881.683067',
    unrealized_pnl: '-2.480754',
    realized_pnl: '0.000000',
    liquidation_price: '2.3825970208957186',
    total_funding_paid_out: '0.822972',
    margin_mode: 0,
    margin_set_flag: 1,
    allocated_margin: '0.000000',
  },
  {
    market_id: 194,
    symbol: 'SPCX',
    initial_margin_fraction: '5.00',
    open_order_count: 12,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '21.3268',
    avg_entry_price: '151.36',
    position_value: '3281.554716',
    unrealized_pnl: '53.590208',
    realized_pnl: '0.000000',
    liquidation_price: '147.10989686467767',
    total_funding_paid_out: '-3.841771',
    margin_mode: 1,
    margin_set_flag: 1,
    allocated_margin: '184.702660',
  },
]

const ASSETS = [
  {
    symbol: 'USDC',
    asset_id: 3,
    balance: '103.00085138124',
    locked_balance: '0.000000',
    margin_mode: 'disabled' as const,
    margin_balance: '389896.203432754517',
    multiplier: '1.000000000000000000',
  },
]

const ACCOUNT_PAYLOAD = {
  code: 200,
  total: 9,
  accounts: [
    {
      code: 0,
      account_type: 0,
      index: 7684,
      l1_address: ADDRESS,
      cancel_all_time: 1790090747204,
      total_order_count: 160,
      total_isolated_order_count: 0,
      pending_order_count: 0,
      available_balance: '369456.194227',
      status: 1,
      collateral: '389896.203432',
      transaction_time: 1790090458369971,
      account_trading_mode: 0,
      account_index: 7684,
      name: '',
      description: '',
      positions: POSITIONS,
      assets: ASSETS,
      total_asset_value: '390173.303079',
      cross_asset_value: '389935.010211',
      cross_initial_margin_requirement: '20553.031116',
    },
  ],
}

const AVAILABLE_BALANCE = ACCOUNT_PAYLOAD.accounts[0].available_balance

const marketFixture = (marketId: number, symbol: string) => ({
  providerId: 'lighter',
  id: String(marketId),
  categoryId: 'lighter',
  baseAsset: {
    providerId: 'lighter',
    id: String(marketId),
    displaySymbol: symbol,
    logoURI: '',
  },
  quoteAsset: {
    providerId: 'lighter',
    id: 'USDC',
    displaySymbol: 'USDC',
    logoURI: '',
  },
  szDecimals: 4,
  markPrice: '1',
  maxLeverage: 50,
  onlyIsolated: false,
  positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
  funding: { rate: '0', nextFundingTime: 0 },
})

const MARKETS_RESPONSE = {
  markets: POSITIONS.map((p) => marketFixture(p.market_id, p.symbol)),
}

// The account holds only the settlement token on the spot route, which is
// priced at 1 without a market context row.
const MARKETS_CONTEXT_RESPONSE = { prices: [] }

const PROVIDERS_RESPONSE = {
  providers: [
    {
      key: 'lighter',
      categories: [
        {
          id: 'lighter',
          quoteAsset: {
            providerId: 'lighter',
            id: 'USDC',
            displaySymbol: 'USDC',
            logoURI: '',
          },
        },
        { id: 'spot', quoteAsset: null },
      ],
    },
  ],
}

const ASSETS_RESPONSE = {
  assets: [
    {
      providerId: 'lighter',
      id: '3',
      displaySymbol: 'USDC',
      logoURI: '',
    },
  ],
}

// Lighter `GET /api/v1/pnl?by=index&value=7684&resolution=1d`, read
// 2026-09-30: the two daily snapshots up to the account snapshot time.
const PNL_PAYLOAD = {
  code: 200,
  resolution: '1d',
  pnl: [
    {
      timestamp: 1789948800,
      trade_pnl: 919173.508975,
      trade_spot_pnl: 1203091.082151,
      inflow: 13675714.757163,
      outflow: 14202382.987449,
      spot_outflow: 1204097.0813,
      spot_inflow: 1109,
      pool_pnl: 54107.537653,
      pool_inflow: 3700085.440449,
      pool_outflow: 3754192.978102,
      staking_pnl: 0,
      staking_inflow: 0,
      staking_outflow: 0,
      pool_total_shares: 0,
      volume: 4193315.325668,
    },
    {
      timestamp: 1790035200,
      trade_pnl: 913929.57881,
      trade_spot_pnl: 1203091.082151,
      inflow: 13675714.757163,
      outflow: 14202382.987449,
      spot_outflow: 1204097.0813,
      spot_inflow: 1109,
      pool_pnl: 54107.537653,
      pool_inflow: 3700085.440449,
      pool_outflow: 3754192.978102,
      staking_pnl: 0,
      staking_inflow: 0,
      staking_outflow: 0,
      pool_total_shares: 0,
      volume: 5964969.601876,
    },
  ],
}

const STUB_CLIENT = {
  config: { apiUrl: 'https://backend.test/v1/perps' },
} as PerpsSDKClient

const respond = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

describe('accountSummary.venue', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/marketsContext')) {
          return respond(MARKETS_CONTEXT_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond(MARKETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/assets')) {
          return respond(ASSETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_RESPONSE)
        }
        if (u.includes('/api/v1/account?')) {
          return respond(ACCOUNT_PAYLOAD)
        }
        if (u.includes('/api/v1/pnl?')) {
          return respond(PNL_PAYLOAD)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond({ code: 200, api_keys: [] })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const load = async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    const { positions } = await provider.getPositions({ address: ADDRESS })
    return {
      account,
      positions,
      summary: getAccountSummary(account, positions),
    }
  }

  it('AccountSummary.availableMargin equals cross_asset_value minus cross_initial_margin_requirement, not available_balance', async () => {
    const { summary } = await load()
    // 389935.010211 − 20553.031116; available_balance also counts the
    // SPCX isolated excess 184.702660 + 53.590208 − 164.077736.
    expect(summary.availableMargin).toBe('369381.979095')
    expect(summary.availableMargin).not.toBe(AVAILABLE_BALANCE)
  })

  it('getAvailableToTrade on the isolated SPCX long releases its whole equity on the sell side', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const result = await provider.getAvailableToTrade?.({
      address: ADDRESS,
      marketId: '194',
    })
    // sell = IMR 164.0777358 + 369381.979095 + equity 238.292868
    expect(result).toMatchObject({
      buy: '369381.979095',
      sell: '369784.3496988',
    })
  })

  it('AccountSummary.portfolioValue equals total_asset_value plus the spot-route USDC balance', async () => {
    const { summary } = await load()

    // 390173.303079 + 103.00085138124
    expect(summary.portfolioValue).toBe('390276.30393038124')
  })

  it('getPortfolioHistory ends on AccountSummary.portfolioValue, spot route included', async () => {
    const { summary } = await load()
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken({
        address: ADDRESS,
        token: 'pre-created-token',
        accountIndex: 7684,
      }),
    })
    provider.bind(STUB_CLIENT)
    const history = await provider.getPortfolioHistory?.({
      address: ADDRESS,
      range: '7d',
    })
    expect(history?.points.at(-1)?.accountValue).toBe(summary.portfolioValue)
    expect(summary.portfolioValue).toBe('390276.30393038124')
  })
})
