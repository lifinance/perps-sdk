import { createPerpsClient } from '@lifi/perps-sdk'
import type { Market, MarketContext } from '@lifi/perps-types'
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
import { spotPriceById } from './utils/index.js'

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
