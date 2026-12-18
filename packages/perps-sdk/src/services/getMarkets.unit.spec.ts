import {
  type Market,
  PerpsErrorCode,
  type ProviderMarketRef,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { mockMarkets, mockPrices, server } from '../../test/handlers.js'
import {
  createPerpsClient,
  DEFAULT_API_URL,
} from '../client/createPerpsClient.js'
import { PerpsError } from '../errors/PerpsError.js'
import { getMarket } from './getMarket.js'
import { getMarkets } from './getMarkets.js'
import { getMarketsContext } from './getMarketsContext.js'

const client = createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })

describe('getMarket', () => {
  it('queries /markets filtered by the single marketId and returns the first market', async () => {
    let provider: string | undefined
    let marketIds: string | null = null

    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, ({ request }) => {
        const url = new URL(request.url)
        provider = url.searchParams.get('provider') ?? undefined
        marketIds = url.searchParams.get('marketIds')
        return HttpResponse.json({ markets: [mockMarkets.markets[0]] })
      })
    )

    const market = await getMarket(client, {
      provider: 'hyperliquid',
      marketId: 'BTC',
    })

    expect(provider).toBe('hyperliquid')
    // Single id is forwarded verbatim (not array-joined).
    expect(marketIds).toBe('BTC')
    expect(market).toEqual(mockMarkets.markets[0])
  })

  it('rejects a delisted market for live lookup', async () => {
    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, () =>
        HttpResponse.json({
          markets: [{ ...mockMarkets.markets[0], isDelisted: true }],
        })
      )
    )

    const error = await getMarket(client, {
      provider: 'hyperliquid',
      marketId: 'BTC',
    }).catch((e) => e)

    expect(error).toBeInstanceOf(PerpsError)
    expect(error.code).toBe(PerpsErrorCode.MarketNotFound)
    expect(error.tool).toBe('hyperliquid')
  })

  it('throws a MarketNotFound PerpsError when the backend yields an empty market list', async () => {
    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, () =>
        HttpResponse.json({ markets: [] })
      )
    )

    const error = await getMarket(client, {
      provider: 'hyperliquid',
      marketId: 'NOPE',
    }).catch((e) => e)

    expect(error).toBeInstanceOf(PerpsError)
    expect(error.code).toBe(PerpsErrorCode.MarketNotFound)
    expect(error.tool).toBe('hyperliquid')
  })

  it('propagates a 404 as a PerpsError', async () => {
    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, () =>
        HttpResponse.json(
          { code: 1001, message: 'not found', tool: 'lifi' },
          { status: 404 }
        )
      )
    )

    await expect(
      getMarket(client, { provider: 'hyperliquid', marketId: 'BTC' })
    ).rejects.toThrow('not found')
  })
})

describe('getMarkets', () => {
  it('passes provider as a query param and returns the markets', async () => {
    let provider: string | undefined
    let marketIds: string | null = null

    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, ({ request }) => {
        const url = new URL(request.url)
        provider = url.searchParams.get('provider') ?? undefined
        marketIds = url.searchParams.get('marketIds')
        return HttpResponse.json(mockMarkets)
      })
    )

    const result = await getMarkets(client, { provider: 'hyperliquid' })

    expect(provider).toBe('hyperliquid')
    // No marketIds filter supplied → param omitted entirely.
    expect(marketIds).toBeNull()
    expect(result).toEqual(mockMarkets)
  })

  it('returns market exclusions unchanged with the listing identity', async () => {
    const template = mockMarkets.markets[0]
    const lighterQuant: ProviderMarketRef = {
      providerId: 'lighter',
      marketId: '120',
    }
    const hyperliquidQuantinuum: Market = {
      ...template,
      id: 'xyz:QNT',
      categoryId: 'xyz',
      baseAsset: {
        ...template.baseAsset,
        id: 'xyz:QNT',
        displaySymbol: 'QNT',
      },
      neverAliases: [lighterQuant],
    }
    const lighterQuantMarket: Market = {
      ...template,
      providerId: 'lighter',
      id: '120',
      categoryId: 'perps',
      baseAsset: { ...template.baseAsset, providerId: 'lighter', id: 'QNT' },
      quoteAsset: { ...template.quoteAsset, providerId: 'lighter' },
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, ({ request }) => {
        const provider = new URL(request.url).searchParams.get('provider')
        return HttpResponse.json({
          markets: [
            provider === 'lighter' ? lighterQuantMarket : hyperliquidQuantinuum,
          ],
        })
      })
    )

    const hyperliquid = await getMarkets(client, { provider: 'hyperliquid' })
    const lighter = await getMarkets(client, { provider: 'lighter' })

    const [market] = hyperliquid.markets
    expect(market?.id).toBe('xyz:QNT')
    expect(market?.baseAsset.displaySymbol).toBe('QNT')
    expect(market?.neverAliases).toEqual([lighterQuant])
    const referenced = lighter.markets.find(
      (candidate) => candidate.id === lighterQuant.marketId
    )
    expect(referenced?.providerId).toBe(lighterQuant.providerId)
  })

  it('excludes delisted markets from public selection', async () => {
    const delisted = {
      ...mockMarkets.markets[0],
      id: 'DELISTED',
      isDelisted: true,
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, () =>
        HttpResponse.json({ markets: [...mockMarkets.markets, delisted] })
      )
    )

    const result = await getMarkets(client, { provider: 'hyperliquid' })

    expect(result.markets.map((market) => market.id)).toEqual(['BTC', 'ETH'])
  })

  it('joins marketIds into a comma-separated query param', async () => {
    let marketIds: string | null = null

    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, ({ request }) => {
        marketIds = new URL(request.url).searchParams.get('marketIds')
        return HttpResponse.json(mockMarkets)
      })
    )

    await getMarkets(client, {
      provider: 'hyperliquid',
      marketIds: ['BTC', 'ETH'],
    })

    expect(marketIds).toBe('BTC,ETH')
  })

  it('returns no markets without a request for an empty marketIds filter', async () => {
    let requests = 0

    server.use(
      http.get(`${DEFAULT_API_URL}/markets`, () => {
        requests += 1
        return HttpResponse.json(mockMarkets)
      })
    )

    const result = await getMarkets(client, {
      provider: 'hyperliquid',
      marketIds: [],
    })

    expect(result).toEqual({ markets: [] })
    expect(requests).toBe(0)
  })
})

describe('getMarketsContext', () => {
  it('passes provider as a query param and returns the market context', async () => {
    let provider: string | undefined
    let marketIds: string | null = null

    server.use(
      http.get(`${DEFAULT_API_URL}/marketsContext`, ({ request }) => {
        const url = new URL(request.url)
        provider = url.searchParams.get('provider') ?? undefined
        marketIds = url.searchParams.get('marketIds')
        return HttpResponse.json(mockPrices)
      })
    )

    const result = await getMarketsContext(client, { provider: 'hyperliquid' })

    expect(provider).toBe('hyperliquid')
    expect(marketIds).toBeNull()
    expect(result).toEqual(mockPrices)
    expect(result.prices[0]).toMatchObject({
      provider: 'hyperliquid',
      marketId: 'BTC',
      midPrice: '95000.00',
      markPrice: '95010.00',
      oraclePrice: '95005.00',
    })
  })

  it('joins marketIds into a comma-separated query param', async () => {
    let marketIds: string | null = null

    server.use(
      http.get(`${DEFAULT_API_URL}/marketsContext`, ({ request }) => {
        marketIds = new URL(request.url).searchParams.get('marketIds')
        return HttpResponse.json(mockPrices)
      })
    )

    await getMarketsContext(client, {
      provider: 'hyperliquid',
      marketIds: ['BTC', 'ETH'],
    })

    expect(marketIds).toBe('BTC,ETH')
  })

  it('returns no market context without a request for an empty marketIds filter', async () => {
    let requests = 0

    server.use(
      http.get(`${DEFAULT_API_URL}/marketsContext`, () => {
        requests += 1
        return HttpResponse.json(mockPrices)
      })
    )

    const result = await getMarketsContext(client, {
      provider: 'hyperliquid',
      marketIds: [],
    })

    expect(result).toEqual({ prices: [] })
    expect(requests).toBe(0)
  })
})
