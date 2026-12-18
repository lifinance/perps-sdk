import { createPerpsClient } from '@lifi/perps-sdk'
import type { Market, MarketContext } from '@lifi/perps-types'
import type { Address } from 'viem'
import { afterEach, describe, expect, it } from 'vitest'
import { HL_MARKETS } from '../../test/fixtures.js'
import {
  installInfoFetchMock,
  type RecordedRequest,
} from '../../test/mockFetch.js'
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
} from '../../test/venueFixtures.js'
import { DEFAULT_HYPERLIQUID_API_URL } from '../constants.js'
import { getAvailableToTrade } from './getAvailableToTrade.js'

const ADDRESS = '0x1234567890123456789012345678901234567890' as const

const client = createPerpsClient({
  integrator: 'test',
  apiKey: 'k',
  retry: false,
})

const ctx = { client, apiUrl: DEFAULT_HYPERLIQUID_API_URL }

const activeAssetData = (availableToTrade: unknown) => ({
  user: ADDRESS.toLowerCase(),
  coin: 'BTC',
  leverage: { type: 'cross', value: 20 },
  maxTradeSzs: ['0.0003', '0.0003'],
  availableToTrade,
  markPx: '95000.0',
})

describe('getAvailableToTrade', () => {
  let restore: () => void

  afterEach(() => {
    restore?.()
  })

  it('reads both sides from the recorded pair', async () => {
    ;({ restore } = installInfoFetchMock(
      { activeAssetData: activeAssetData(['431.749348', '182.319517']) },
      HL_MARKETS
    ))

    await expect(
      getAvailableToTrade(ctx, { address: ADDRESS, marketId: 'BTC' })
    ).resolves.toMatchObject({ buy: '431.749348', sell: '182.319517' })
  })

  it.each([
    ['a single amount', ['431.749348']],
    ['an empty list', []],
    ['three amounts', ['1', '2', '3']],
  ])('rejects %s instead of reporting an undefined side', async (_name, amounts) => {
    ;({ restore } = installInfoFetchMock(
      { activeAssetData: activeAssetData(amounts) },
      HL_MARKETS
    ))

    await expect(
      getAvailableToTrade(ctx, { address: ADDRESS, marketId: 'BTC' })
    ).rejects.toThrow(/availableToTrade amounts for market 'BTC'/)
  })
})

describe('venue snapshots', () => {
  let restore: (() => void) | undefined

  afterEach(() => {
    restore?.()
    restore = undefined
  })

  /**
   * Serve one market's recorded `activeAssetData`. The mock keys responses by
   * `/info` type, so a multi-market case re-installs it per market.
   */
  const install = (
    responses: Record<string, unknown>,
    markets: Market[],
    prices: MarketContext[]
  ): RecordedRequest[] => {
    restore?.()
    const mock = installInfoFetchMock(responses, markets, prices)
    restore = mock.restore
    return mock.requests
  }

  const readMarket = (
    snapshot: RecordedSnapshot,
    markets: Market[],
    prices: MarketContext[],
    marketId: string
  ) => {
    install(
      { activeAssetData: snapshot.activeAssetData[marketId] },
      markets,
      prices
    )
    return getAvailableToTrade(ctx, {
      address: snapshot.address as Address,
      marketId,
    })
  }

  const cases: [string, RecordedSnapshot, Market[], MarketContext[]][] = [
    ['unified account', UNIFIED_SNAPSHOT, UNIFIED_MARKETS, UNIFIED_PRICES],
    ['standard account', STANDARD_SNAPSHOT, STANDARD_MARKETS, STANDARD_PRICES],
    ['portfolio-margin account', PM_SNAPSHOT, PM_MARKETS, PM_PRICES],
  ]

  describe.each(
    cases
  )('availableToTrade.venue: %s', (_name, snapshot, markets, prices) => {
    const marketIds = Object.keys(snapshot.activeAssetData)

    it.each(
      marketIds
    )('getAvailableToTrade equals the recorded availableToTrade for %s', async (marketId) => {
      const result = await readMarket(snapshot, markets, prices, marketId)
      expect([result?.buy, result?.sell]).toEqual(
        snapshot.activeAssetData[marketId].availableToTrade
      )
    })

    it.each(
      marketIds
    )('reports the market identity and its margin asset for %s', async (marketId) => {
      const market = markets.find((m) => m.id === marketId)
      const result = await readMarket(snapshot, markets, prices, marketId)
      expect(result?.providerId).toBe('hyperliquid')
      expect(result?.marketId).toBe(marketId)
      expect(result?.asset.id).toBe(market?.quoteAsset.id)
      expect(result?.asset.displaySymbol).toBe('USDC')
    })
  })

  describe('availableToTrade.venue: spot market', () => {
    it('resolves undefined and reads no activeAssetData', async () => {
      const requests = install({}, UNIFIED_MARKETS, UNIFIED_PRICES)
      const result = await getAvailableToTrade(ctx, {
        address: UNIFIED_SNAPSHOT.address as Address,
        marketId: '@107',
      })
      expect(result).toBeUndefined()
      expect(requests).toHaveLength(0)
    })
  })
})
