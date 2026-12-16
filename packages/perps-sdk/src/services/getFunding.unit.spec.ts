import type { DecimalString, FundingAveragesResponse } from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { describe, expect, expectTypeOf, it } from 'vitest'
import {
  mockFundingAverages,
  mockFundingHistory,
  server,
} from '../../test/handlers.js'
import {
  createPerpsClient,
  DEFAULT_API_URL,
} from '../client/createPerpsClient.js'
import { getFundingAverages } from './getFundingAverages.js'
import {
  type GetFundingHistoryParams,
  getFundingHistory,
} from './getFundingHistory.js'

const client = createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })

describe('getFundingAverages', () => {
  it('passes provider as a query param and returns the backend averages unchanged', async () => {
    let provider: string | null = null
    let marketIds: string | null = null

    server.use(
      http.get(`${DEFAULT_API_URL}/fundingAverages`, ({ request }) => {
        const url = new URL(request.url)
        provider = url.searchParams.get('provider')
        marketIds = url.searchParams.get('marketIds')
        return HttpResponse.json(mockFundingAverages)
      })
    )

    const result = await getFundingAverages(client, { provider: 'hyperliquid' })

    expect(provider).toBe('hyperliquid')
    expect(marketIds).toBeNull()
    expect(result).toEqual(mockFundingAverages)
    expect(result.averages[1].rate['8h']).toBe('-0.0000040')
  })

  it('keeps the available rates, omits an empty window, and keeps a measured zero', async () => {
    const response: FundingAveragesResponse = {
      averages: [
        {
          provider: 'hyperliquid',
          marketId: 'HYPE',
          rate: { '24h': '0.0000110', '3d': '0.0000095', '7d': '0.0000100' },
          coveredFrom: 1_700_000_000_000,
        },
        {
          provider: 'hyperliquid',
          marketId: 'SOL',
          rate: {
            '8h': '0',
            '24h': '0.0000020',
            '3d': '0.0000050',
            '7d': '0.0000075',
          },
          coveredFrom: 1_700_000_000_000,
        },
      ],
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/fundingAverages`, () =>
        HttpResponse.json(response)
      )
    )

    const result = await getFundingAverages(client, { provider: 'hyperliquid' })
    const [withoutRecentRate, withZeroRate] = result.averages

    expect(result).toStrictEqual(response)
    expect(withoutRecentRate.rate).not.toHaveProperty('8h')
    expect(withZeroRate.rate['8h']).toBe('0')
    expectTypeOf(withoutRecentRate.rate['8h']).toEqualTypeOf<
      DecimalString | undefined
    >()
  })

  it('joins marketIds into a comma-separated query param', async () => {
    let marketIds: string | null = null

    server.use(
      http.get(`${DEFAULT_API_URL}/fundingAverages`, ({ request }) => {
        marketIds = new URL(request.url).searchParams.get('marketIds')
        return HttpResponse.json(mockFundingAverages)
      })
    )

    await getFundingAverages(client, {
      provider: 'hyperliquid',
      marketIds: ['BTC', 'ETH'],
    })

    expect(marketIds).toBe('BTC,ETH')
  })

  it('returns no averages without a request for an empty marketIds filter', async () => {
    let requests = 0

    server.use(
      http.get(`${DEFAULT_API_URL}/fundingAverages`, () => {
        requests += 1
        return HttpResponse.json(mockFundingAverages)
      })
    )

    const result = await getFundingAverages(client, {
      provider: 'hyperliquid',
      marketIds: [],
    })

    expect(result).toEqual({ averages: [] })
    expect(requests).toBe(0)
  })

  it('reads the backend on every call', async () => {
    let requests = 0

    server.use(
      http.get(`${DEFAULT_API_URL}/fundingAverages`, () => {
        requests += 1
        return HttpResponse.json(mockFundingAverages)
      })
    )

    await getFundingAverages(client, { provider: 'hyperliquid' })
    await getFundingAverages(client, { provider: 'hyperliquid' })

    expect(requests).toBe(2)
  })
})

describe('getFundingHistory', () => {
  it('sends provider, marketId and range as query params and returns the backend points unchanged', async () => {
    let query: URLSearchParams | undefined

    server.use(
      http.get(`${DEFAULT_API_URL}/fundingHistory`, ({ request }) => {
        query = new URL(request.url).searchParams
        return HttpResponse.json(mockFundingHistory)
      })
    )

    const result = await getFundingHistory(client, {
      provider: 'hyperliquid',
      marketId: 'BTC',
      range: '7d',
    })

    expect(query?.get('provider')).toBe('hyperliquid')
    expect(query?.get('marketId')).toBe('BTC')
    expect(query?.get('range')).toBe('7d')
    expect(result).toEqual(mockFundingHistory)
    expect(result.points.map(({ rate }) => rate)).toEqual([
      '0.0000125',
      '-0.0000031',
      '0.0000090',
    ])
  })

  it('sends a spot-style marketId as a query param, with no path encoding', async () => {
    let marketId: string | null = null
    let path: string | undefined

    server.use(
      http.get(`${DEFAULT_API_URL}/fundingHistory`, ({ request }) => {
        const url = new URL(request.url)
        marketId = url.searchParams.get('marketId')
        path = url.pathname
        return HttpResponse.json({
          ...mockFundingHistory,
          provider: 'lighter',
          marketId: 'LINK/USDC',
          range: '90d',
        })
      })
    )

    await getFundingHistory(client, {
      provider: 'lighter',
      marketId: 'LINK/USDC',
      range: '90d',
    })

    expect(marketId).toBe('LINK/USDC')
    expect(path).toBe('/v1/perps/fundingHistory')
  })

  it('reads the backend on every call', async () => {
    let requests = 0

    server.use(
      http.get(`${DEFAULT_API_URL}/fundingHistory`, () => {
        requests += 1
        return HttpResponse.json(mockFundingHistory)
      })
    )

    const params: GetFundingHistoryParams = {
      provider: 'hyperliquid',
      marketId: 'BTC',
      range: '30d',
    }
    await getFundingHistory(client, params)
    await getFundingHistory(client, params)

    expect(requests).toBe(2)
  })
})
