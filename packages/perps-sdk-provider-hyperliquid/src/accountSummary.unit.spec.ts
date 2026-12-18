import { createPerpsClient, PerpsError } from '@lifi/perps-sdk'
import {
  type AccountResponse,
  type Asset,
  type Balance,
  type HyperliquidDexAccountState,
  MarginMode,
  type Market,
  type MarketContext,
  type OndoAccountConfig,
  PerpsErrorCode,
  type Position,
  PositionMarginAdjustment,
  PositionSide,
} from '@lifi/perps-types'
import Big from 'big.js'
import type { Address } from 'viem'
import { afterEach, describe, expect, it } from 'vitest'
import { installInfoFetchMock } from '../test/mockFetch.js'
import {
  PM_MARKETS,
  PM_PRICES,
  PM_SNAPSHOT,
  type RecordedSnapshot,
  STANDARD_MARKETS,
  STANDARD_PRICES,
  STANDARD_SNAPSHOT,
  UNIFIED_MARKETS,
  UNIFIED_PRICES,
  UNIFIED_SNAPSHOT,
} from '../test/venueFixtures.js'
import { getAccountSummary } from './accountSummary.js'
import { DEFAULT_HYPERLIQUID_API_URL } from './constants.js'
import { getAccount } from './services/getAccount.js'
import { getPositions } from './services/getPositions.js'
import { HlAbstractionMode } from './types/index.js'
import { isUnifiedAbstraction } from './utils/abstractionMode.js'
import { spotPriceById } from './utils/index.js'

const USDC: Asset = {
  providerId: 'hyperliquid',
  id: 'USDC',
  displaySymbol: 'USDC',
  logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
}

const balance = (categoryId: string, valueUsd: string): Balance => ({
  categoryId,
  asset: USDC,
  units: valueUsd,
  valueUsd,
})

const position = (marginUsed: string, unrealizedPnl: string): Position => ({
  market: {
    providerId: 'hyperliquid',
    id: 'BTC',
    categoryId: 'hyperliquid',
    baseAsset: { ...USDC, id: 'BTC', displaySymbol: 'BTC' },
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
  marginMode: MarginMode.CROSS,
})

const dexState = (
  dex: string,
  accountValue: string,
  totalMarginUsed: string
): HyperliquidDexAccountState => {
  const marginSummary = {
    accountValue,
    totalNtlPos: '0.0',
    totalRawUsd: accountValue,
    totalMarginUsed,
  }
  return {
    dex,
    marginSummary,
    crossMarginSummary: marginSummary,
    crossMaintenanceMarginUsed: '0.0',
    withdrawable: '0.0',
  }
}

const MAIN_DEX = dexState('', '10000', '940')

const account = (
  abstractionMode: HlAbstractionMode | null,
  collateralBalances: Balance[],
  balances: Balance[] = [],
  dexStates: HyperliquidDexAccountState[] = [MAIN_DEX],
  spotAvailableMargin?: string
): AccountResponse => ({
  provider: 'hyperliquid',
  address: '0x0000000000000000000000000000000000000001',
  balances,
  collateralBalances,
  positions: [],
  marginUsed: '0',
  unrealizedPnl: '0',
  feeTier: { maker: '0', taker: '0' },
  config: {
    provider: 'hyperliquid',
    abstractionMode,
    agents: [],
    dexStates,
    pooledCollateral: isUnifiedAbstraction(abstractionMode),
    spotAvailableMargin,
  },
})

// Every figure below reads back a venue field the response carries, so the
// spec cannot drift from what Hyperliquid reports.
const { accountValue, totalMarginUsed } = MAIN_DEX.marginSummary

describe('getAccountSummary', () => {
  describe.each([
    ['standard (null abstraction)', null],
    ['disabled', HlAbstractionMode.DISABLED],
    ['dexAbstraction', HlAbstractionMode.DEX_ABSTRACTION],
  ])('non-unified mode: %s', (_label, mode) => {
    it('reads margin used from the venue margin summary, not from the positions', () => {
      const summary = getAccountSummary(
        account(mode as HlAbstractionMode | null, [
          balance('hyperliquid', accountValue),
        ]),
        [position('100', '50')]
      )

      expect(summary.marginUsed).toBe(totalMarginUsed)
      expect(summary.unrealizedPnl).toBe('50')
    })

    it('reports account value minus margin used as available margin', () => {
      const summary = getAccountSummary(
        account(mode as HlAbstractionMode | null, [
          balance('hyperliquid', accountValue),
        ]),
        [position('100', '50')]
      )

      expect(summary.availableMargin).toBe(
        new Big(accountValue).minus(totalMarginUsed).toFixed()
      )
    })

    it('sums every balance row into portfolio value', () => {
      const summary = getAccountSummary(
        account(
          mode as HlAbstractionMode | null,
          [balance('spot', '500'), balance('hyperliquid', accountValue)],
          [balance('spot', '250')]
        ),
        [position('200', '0')]
      )

      expect(summary.portfolioValue).toBe(
        new Big(accountValue).plus('500').plus('250').toFixed()
      )
    })
  })

  describe.each([
    ['unifiedAccount', HlAbstractionMode.UNIFIED_ACCOUNT],
    ['portfolioMargin', HlAbstractionMode.PORTFOLIO_MARGIN],
  ])('unified mode: %s', (_label, mode) => {
    it('reports the free spot margin without subtracting perps margin again', () => {
      const summary = getAccountSummary(
        account(mode, [balance('spot', '10000')], [], [MAIN_DEX], '9060'),
        [position('940', '-100')]
      )

      expect(summary.availableMargin).toBe('9060')
      expect(summary.marginUsed).toBe(totalMarginUsed)
      expect(summary.unrealizedPnl).toBe('-100')
      expect(summary.portfolioValue).toBe('10000')
    })

    it('reports a missing spot margin as an incomplete account snapshot', () => {
      expect(() => getAccountSummary(account(mode, []), [])).toThrow(
        expect.objectContaining({
          code: PerpsErrorCode.SDKError,
          message: `Hyperliquid '${mode}' account snapshot is missing \`spotAvailableMargin\`.`,
        })
      )
    })
  })

  it('sums the margin summaries of every perps sub-dex', () => {
    const xyz = dexState('xyz', '0.2', '0.1')
    const summary = getAccountSummary(
      account(
        HlAbstractionMode.DEX_ABSTRACTION,
        [balance('hyperliquid', accountValue)],
        [],
        [MAIN_DEX, xyz]
      ),
      []
    )

    expect(summary.marginUsed).toBe(
      new Big(totalMarginUsed).plus(xyz.marginSummary.totalMarginUsed).toFixed()
    )
  })

  it('aggregates unrealized pnl across positions', () => {
    const summary = getAccountSummary(
      account(null, [balance('hyperliquid', accountValue)]),
      [position('100', '10'), position('150', '-30')]
    )

    expect(summary.unrealizedPnl).toBe('-20')
  })

  it('returns string scalars for an empty account', () => {
    const summary = getAccountSummary(account(null, [], [], []), [])

    expect(summary).toEqual({
      portfolioValue: '0',
      availableMargin: '0',
      marginUsed: '0',
      unrealizedPnl: '0',
    })
  })

  it('rejects an account config from another provider', () => {
    const ondo: OndoAccountConfig = {
      provider: 'ondo',
      loggedIn: false,
      termsAccepted: false,
      apiKeyRegistered: false,
      referralSet: false,
      depositAddress: null,
      pooledCollateral: false,
    }

    expect(() =>
      getAccountSummary({ ...account(null, []), config: ondo }, [])
    ).toThrowError(PerpsError)
  })
})

const client = createPerpsClient({
  integrator: 'test',
  apiKey: 'k',
  retry: false,
})

const ctx = { client, apiUrl: DEFAULT_HYPERLIQUID_API_URL }

const responsesFor = (snapshot: RecordedSnapshot) => ({
  userFees: {
    userAddRate: '0.0002',
    userCrossRate: '0.0005',
    activeReferralDiscount: '0',
  },
  userAbstraction: snapshot.userAbstraction,
  extraAgents: [],
  spotClearinghouseState: snapshot.spotClearinghouseState,
  clearinghouseState: snapshot.clearinghouseState,
})

/** Sum of every recorded spot balance's `total × mid`, USDC included at `$1`. */
const spotTotalTimesMid = (
  snapshot: RecordedSnapshot,
  markets: readonly Market[],
  prices: readonly MarketContext[]
) => {
  const priceById = spotPriceById(
    markets,
    new Map(prices.map((p) => [p.marketId, p.markPrice]))
  )
  return snapshot.spotClearinghouseState.balances.reduce(
    (sum, b) =>
      sum +
      Number.parseFloat(b.total) *
        Number.parseFloat(priceById.get(String(b.token)) ?? '0'),
    0
  )
}

describe('accountSummary.venue: unified account', () => {
  let restore: (() => void) | undefined
  afterEach(() => restore?.())

  const load = async () => {
    ;({ restore } = installInfoFetchMock(
      responsesFor(UNIFIED_SNAPSHOT),
      UNIFIED_MARKETS,
      UNIFIED_PRICES
    ))
    const address = UNIFIED_SNAPSHOT.address as Address
    const account = await getAccount(ctx, { address })
    const { positions } = await getPositions(ctx, { address })
    return {
      account,
      positions,
      summary: getAccountSummary(account, positions),
    }
  }

  it('Position.marginUsed equals venue marginUsed for MEGA', async () => {
    const { positions } = await load()
    const mega = positions.find((p) => p.market.id === 'MEGA')
    expect(mega?.marginUsed).toBe(
      UNIFIED_SNAPSHOT.clearinghouseState.assetPositions[0].position.marginUsed
    )
  })

  it('AccountSummary.marginUsed equals marginSummary.totalMarginUsed', async () => {
    const { summary } = await load()
    expect(summary.marginUsed).toBe(
      UNIFIED_SNAPSHOT.clearinghouseState.marginSummary.totalMarginUsed
    )
  })

  it('reports the recorded free USDC as available margin', async () => {
    const { summary } = await load()
    expect(summary.availableMargin).toBe('102.54975228')
  })

  it('AccountSummary.portfolioValue equals the sum of every spot total times mid', async () => {
    const { summary } = await load()
    const expected = spotTotalTimesMid(
      UNIFIED_SNAPSHOT,
      UNIFIED_MARKETS,
      UNIFIED_PRICES
    )
    expect(Number.parseFloat(summary.portfolioValue)).toBeCloseTo(expected, 6)
  })
})

describe('accountSummary.venue: standard account', () => {
  let restore: (() => void) | undefined
  afterEach(() => restore?.())

  const load = async () => {
    ;({ restore } = installInfoFetchMock(
      responsesFor(STANDARD_SNAPSHOT),
      STANDARD_MARKETS,
      STANDARD_PRICES
    ))
    const address = STANDARD_SNAPSHOT.address as Address
    const account = await getAccount(ctx, { address })
    const { positions } = await getPositions(ctx, { address })
    return {
      account,
      positions,
      summary: getAccountSummary(account, positions),
    }
  }

  it('Position.marginUsed equals venue marginUsed for HYPE', async () => {
    const { positions } = await load()
    const hype = positions.find((p) => p.market.id === 'HYPE')
    expect(hype?.marginUsed).toBe(
      STANDARD_SNAPSHOT.clearinghouseState.assetPositions[0].position.marginUsed
    )
  })

  it('AccountSummary.marginUsed equals marginSummary.totalMarginUsed', async () => {
    const { summary } = await load()
    expect(summary.marginUsed).toBe(
      STANDARD_SNAPSHOT.clearinghouseState.marginSummary.totalMarginUsed
    )
  })

  it('AccountSummary.availableMargin equals marginSummary.accountValue minus totalMarginUsed', async () => {
    const { summary } = await load()
    const { accountValue, totalMarginUsed } =
      STANDARD_SNAPSHOT.clearinghouseState.marginSummary
    expect(Number.parseFloat(summary.availableMargin)).toBeCloseTo(
      Number.parseFloat(accountValue) - Number.parseFloat(totalMarginUsed),
      6
    )
  })

  it('AccountSummary.portfolioValue equals marginSummary.accountValue plus the sum of spot total times mid', async () => {
    const { summary } = await load()
    const spotSum = spotTotalTimesMid(
      STANDARD_SNAPSHOT,
      STANDARD_MARKETS,
      STANDARD_PRICES
    )
    const expected =
      Number.parseFloat(
        STANDARD_SNAPSHOT.clearinghouseState.marginSummary.accountValue
      ) + spotSum
    expect(Number.parseFloat(summary.portfolioValue)).toBeCloseTo(expected, 4)
  })
})

describe('accountSummary.venue: portfolio-margin account', () => {
  let restore: (() => void) | undefined
  afterEach(() => restore?.())

  const load = async () => {
    ;({ restore } = installInfoFetchMock(
      responsesFor(PM_SNAPSHOT),
      PM_MARKETS,
      PM_PRICES
    ))
    const address = PM_SNAPSHOT.address as Address
    const account = await getAccount(ctx, { address })
    const { positions } = await getPositions(ctx, { address })
    return {
      account,
      positions,
      summary: getAccountSummary(account, positions),
    }
  }

  it('Position.marginUsed equals venue marginUsed for every cross position', async () => {
    const { positions } = await load()
    for (const ap of PM_SNAPSHOT.clearinghouseState.assetPositions) {
      const position = positions.find((p) => p.market.id === ap.position.coin)
      expect(position?.marginUsed).toBe(ap.position.marginUsed)
    }
  })

  it('AccountSummary.marginUsed equals marginSummary.totalMarginUsed', async () => {
    const { summary } = await load()
    expect(Number.parseFloat(summary.marginUsed)).toBeCloseTo(
      Number.parseFloat(
        PM_SNAPSHOT.clearinghouseState.marginSummary.totalMarginUsed
      ),
      4
    )
  })

  it('reports the recorded free USDC as available margin', async () => {
    const { summary } = await load()
    expect(summary.availableMargin).toBe('3573826.69076083')
  })

  it('AccountSummary.portfolioValue equals the sum of every spot total times mid', async () => {
    const { summary } = await load()
    const expected = spotTotalTimesMid(PM_SNAPSHOT, PM_MARKETS, PM_PRICES)
    expect(Number.parseFloat(summary.portfolioValue)).toBeCloseTo(expected, 2)
  })
})
