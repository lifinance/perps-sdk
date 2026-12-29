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
function stubCharts(byInterval: Record<string, Route>) {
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
    return new Response(route.body, { status: route.status ?? 200 })
  })
  return intervals
}

// Two reads of the same bounds on one provider.
async function readTwice(between?: () => void) {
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
    const intervals = stubCharts({ WEEK: chart(['2026-12-10']) })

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

  it('searches the wider presets again on the next day', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.UTC(2026, 11, 15, 12))
    const intervals = stubCharts({ WEEK: chart(['2026-12-10']) })

    await readTwice(() => vi.setSystemTime(Date.UTC(2026, 11, 16, 12)))

    expect(intervals).toEqual([...SEARCH, ...SEARCH])
  })
})
