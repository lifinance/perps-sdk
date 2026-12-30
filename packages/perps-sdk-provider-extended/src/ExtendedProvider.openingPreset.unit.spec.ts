import { createMemoryStorage, type PerpsSDKClient } from '@lifi/perps-sdk'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signingKey } from '../test/fixtures/starkFixtures.js'
import {
  MARKETS_RESPONSE,
  PROVIDER_METADATA,
  venueBody,
} from '../test/venueFixtures.js'
import { ExtendedCredentialStore } from './auth/ExtendedCredentialStore.js'
import { DEFAULT_EXTENDED_API_URL } from './constants.js'
import { extendedProvider } from './ExtendedProvider.js'

const ADDRESS = '0x1Ed5dAf4D58d3Dd03De489101167A1258a840340'
const BACKEND = 'https://backend.test/v1/perps'
const BOUNDS = { start: Date.UTC(2026, 11, 9), end: Date.UTC(2026, 11, 15) }
const SEARCH = ['WEEK', 'WEEK', 'MONTH', 'MONTH', 'ALL', 'ALL']

type Route = { status?: number; body: string }

const chart = (dates: string[]): Route => ({
  body: venueBody(dates.map((date) => ({ date, value: '1' }))),
})

// Returns the interval of each chart request, in order.
function stubCharts(byInterval: Record<string, Route | (() => never)>) {
  const intervals: string[] = []
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
    const url = new URL(String(input))
    if (url.href.startsWith(`${BACKEND}/markets`)) {
      return Response.json(MARKETS_RESPONSE)
    }
    if (url.href.startsWith(`${BACKEND}/providers`)) {
      return Response.json({ providers: [PROVIDER_METADATA] })
    }
    const interval = url.searchParams.get('interval') ?? ''
    intervals.push(interval)
    const route = byInterval[interval] ?? chart([])
    if (typeof route === 'function') {
      return route()
    }
    return new Response(route.body, { status: route.status ?? 200 })
  })
  return intervals
}

async function setupProvider() {
  const storage = createMemoryStorage()
  await new ExtendedCredentialStore(storage, DEFAULT_EXTENDED_API_URL).set(
    ADDRESS,
    {
      starkPrivateKey: signingKey.starkPrivateKey,
      starkPublicKey: signingKey.starkPublicKey,
      accountId: '330870',
      positionId: '430876',
      apiKey: 'test-api-key',
    }
  )
  const provider = extendedProvider({ storage })
  provider.bind({ config: { apiUrl: BACKEND } } as PerpsSDKClient)
  return provider
}

// Two reads of the same bounds on one provider.
async function readTwice(between?: () => void) {
  const provider = await setupProvider()
  const read = () =>
    provider.getPortfolioHistory?.({
      address: ADDRESS,
      range: '7d',
      bounds: BOUNDS,
    })
  const first = await read()
  between?.()
  const second = await read()
  return { first, second }
}

describe('Extended portfolio history opening preset', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('reads the preset that held the opening first on a later read the same day', async () => {
    const intervals = stubCharts({
      WEEK: chart(['2026-12-10']),
      MONTH: chart(['2026-12-08', '2026-12-10']),
    })

    const { first, second } = await readTwice()

    expect(first?.opening?.timestamp).toBe(Date.UTC(2026, 11, 8))
    expect(second).toEqual(first)
    expect(intervals).toEqual([
      'WEEK',
      'WEEK',
      'MONTH',
      'MONTH',
      'MONTH',
      'MONTH',
    ])
  })

  it('reads only the native preset on a later read when no preset held an opening', async () => {
    const intervals = stubCharts({
      WEEK: chart(['2026-12-10']),
      MONTH: chart(['2026-12-10']),
      ALL: chart(['2026-12-10']),
    })

    const { first, second } = await readTwice()

    expect(second).toEqual(first)
    expect(intervals).toEqual([...SEARCH, 'WEEK', 'WEEK'])
  })

  it('searches the wider presets again after a wider read failed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const intervals = stubCharts({
      WEEK: chart(['2026-12-10']),
      MONTH: { status: 400, body: '{"status":"ERROR","error":{}}' },
    })

    await readTwice()

    expect(intervals).toEqual([...SEARCH, ...SEARCH])
  })

  it('searches the wider presets again after an empty wider chart', async () => {
    const intervals = stubCharts({
      WEEK: chart(['2026-12-10']),
      MONTH: { body: venueBody(null) },
      ALL: chart(['2026-12-10']),
    })

    await readTwice()

    expect(intervals).toEqual([...SEARCH, ...SEARCH])
  })

  it('keeps the native samples when a wider read fails on the network', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 11, 15, 12))
    stubCharts({
      WEEK: chart(['2026-12-10']),
      MONTH: () => {
        throw new TypeError('Failed to fetch')
      },
    })
    const provider = await setupProvider()

    const history = await provider.getPortfolioHistory?.({
      address: ADDRESS,
      range: '7d',
    })

    expect(history?.points.map(({ timestamp }) => timestamp)).toEqual([
      Date.UTC(2026, 11, 10),
    ])
  })

  it('keeps a sample dated after the local clock in an unbounded read', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 11, 15, 23, 55))
    stubCharts({
      WEEK: chart(['2026-12-09', '2026-12-15', '2026-12-16']),
    })
    const provider = await setupProvider()

    const history = await provider.getPortfolioHistory?.({
      address: ADDRESS,
      range: '7d',
    })

    expect(history?.points.at(-1)?.timestamp).toBe(Date.UTC(2026, 11, 16))
  })

  it('reads bounds that start before any calendar date without the cache', async () => {
    stubCharts({ WEEK: chart(['2026-12-10']) })
    const provider = await setupProvider()

    const history = await provider.getPortfolioHistory?.({
      address: ADDRESS,
      range: '7d',
      bounds: { start: Number.MIN_SAFE_INTEGER, end: BOUNDS.end },
    })

    expect(history?.points.map(({ timestamp }) => timestamp)).toEqual([
      Date.UTC(2026, 11, 10),
    ])
  })

  it('searches the wider presets again on the next day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 11, 15, 12))
    const intervals = stubCharts({ WEEK: chart(['2026-12-10']) })

    await readTwice(() => vi.setSystemTime(Date.UTC(2026, 11, 16, 12)))

    expect(intervals).toEqual([...SEARCH, ...SEARCH])
  })
})
