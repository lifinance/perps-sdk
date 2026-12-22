import {
  createMemoryStorage,
  type PerpsSDKClient,
  type ProviderGetActivityParams,
} from '@lifi/perps-sdk'
import {
  ActionRelay,
  ActionType,
  ActivityType,
  LiquidationMethod,
  MarginMode,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  PerpsSigner,
  PositionSide,
  type Provider,
  SigningMethod,
  type StarkActionStep,
  TimeInForce,
  TriggerCondition,
  UserActionStatus,
} from '@lifi/perps-types'
import { createWalletClient, http } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  registrationCases,
  signingKey,
  starkFixtures,
} from '../test/fixtures/starkFixtures.js'
import {
  bigId,
  MARKETS_RESPONSE,
  OPEN_ORDERS,
  OPEN_POSITION,
  PROVIDER_METADATA,
  recordedBody,
  tradeRow,
  venueBody,
} from '../test/venueFixtures.js'
import {
  ExtendedCredentialStore,
  type ExtendedCredentials,
} from './auth/ExtendedCredentialStore.js'
import { DEFAULT_EXTENDED_API_URL } from './constants.js'
import { extendedProvider } from './ExtendedProvider.js'

const ADDRESS = '0x1Ed5dAf4D58d3Dd03De489101167A1258a840340'
const BACKEND = 'https://backend.test/v1/perps'
const STUB_CLIENT = { config: { apiUrl: BACKEND } } as PerpsSDKClient
const CREDENTIALS: ExtendedCredentials = {
  starkPrivateKey: signingKey.starkPrivateKey,
  starkPublicKey: signingKey.starkPublicKey,
  accountId: '330870',
  positionId: '430876',
  apiKey: 'test-api-key',
}

const RENEWED: ExtendedCredentials = { ...CREDENTIALS, apiKey: 'new-api-key' }
const LIFI_401_BODY =
  '{"code":2013,"message":"Invalid or unauthorized API key"}'
const UPDATE_LEVERAGE_STEP: StarkActionStep = {
  action: ActionType.UPDATE_LEVERAGE,
  stark: {
    request: {
      method: 'PATCH',
      path: '/api/v1/user/leverage',
      body: { market: 'BTC-USD', leverage: '10' },
    },
    messages: [],
  },
}

type Route = { status?: number; body: string }

function stubFetch(
  venue: Record<string, Route>,
  metadata: Provider = PROVIDER_METADATA
) {
  const venueCalls: { path: string; apiKey: string | null }[] = []
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith(`${BACKEND}/marketsContext`)) {
        return new Response(
          JSON.stringify({
            prices: [
              { provider: 'extended', marketId: 'BTC-USD', markPrice: '64000' },
            ],
          })
        )
      }
      if (url.startsWith(`${BACKEND}/orderbook`)) {
        return new Response(
          JSON.stringify({
            provider: 'extended',
            marketId: 'BTC-USD',
            bids: [],
            asks: [{ price: '64000', size: '1' }],
            timestamp: 1704067200000,
          })
        )
      }
      if (url.startsWith(`${BACKEND}/markets`)) {
        return new Response(JSON.stringify(MARKETS_RESPONSE))
      }
      if (url.startsWith(`${BACKEND}/providers`)) {
        return new Response(JSON.stringify({ providers: [metadata] }))
      }
      const path = url.slice(`${BACKEND}/extended`.length)
      venueCalls.push({
        path,
        apiKey: new Headers(init?.headers).get('x-api-key'),
      })
      // Routes may name `type` and `cursor`; an unknown cursor reads an empty last page.
      const [base, query] = path.split('?')
      const search = new URLSearchParams(query)
      const cursor = search.get('cursor')
      const routeQuery = (['type', 'cursor'] as const)
        .filter((name) => search.has(name))
        .map((name) => `${name}=${search.get(name)}`)
        .join('&')
      const route =
        venue[routeQuery === '' ? base : `${base}?${routeQuery}`] ??
        (cursor === null ? venue[base] : { body: '{"status":"OK","data":[]}' })
      if (route === undefined) {
        return new Response('{"status":"ERROR","error":{"code":404}}', {
          status: 404,
        })
      }
      return new Response(route.body, { status: route.status ?? 200 })
    }
  )
  vi.stubGlobal('fetch', fetchMock)
  return venueCalls
}

async function setup(credentials: ExtendedCredentials | null = CREDENTIALS) {
  const storage = createMemoryStorage()
  const store = new ExtendedCredentialStore(storage, DEFAULT_EXTENDED_API_URL)
  if (credentials !== null) {
    await store.set(ADDRESS, credentials)
  }
  const provider = extendedProvider({ storage })
  provider.bind(STUB_CLIENT)
  return { provider, store }
}

const POSITIONS_ROUTE = { body: venueBody([OPEN_POSITION]) }

describe('extendedProvider', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('sends account requests straight to Extended when apiUrl is set', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
      String(input).startsWith(`${BACKEND}/markets`)
        ? new Response(JSON.stringify(MARKETS_RESPONSE))
        : new Response(venueBody([]))
    )
    vi.stubGlobal('fetch', fetchMock)
    const storage = createMemoryStorage()
    await new ExtendedCredentialStore(storage, DEFAULT_EXTENDED_API_URL).set(
      ADDRESS,
      CREDENTIALS
    )
    const provider = extendedProvider({
      storage,
      apiUrl: DEFAULT_EXTENDED_API_URL,
    })
    provider.bind(STUB_CLIENT)

    await provider.getPositions({ address: ADDRESS })

    expect(fetchMock.mock.calls.map(([input]) => String(input))).toContain(
      `${DEFAULT_EXTENDED_API_URL}/api/v1/user/positions`
    )
  })

  describe('getFeeTierForMarket', () => {
    it('returns the public base tier without venue credentials', async () => {
      const calls = stubFetch({})
      const { provider } = await setup(null)

      await expect(
        provider.getFeeTierForMarket?.({
          address: ADDRESS,
          market: { marketId: 'BTC-USD', categoryId: 'extended' },
        })
      ).resolves.toEqual({ maker: '0', taker: '0.00035' })
      expect(calls).toEqual([])
    })

    it('rejects a product without a published base taker rate', async () => {
      stubFetch({})
      const { provider } = await setup(null)

      await expect(
        provider.getFeeTierForMarket?.({
          address: ADDRESS,
          market: { marketId: 'BTC-USDC', categoryId: 'spot' },
        })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    })
  })

  it('uses the public base taker rate to quote a buy', async () => {
    stubFetch({})
    const { provider } = await setup(null)
    await expect(
      provider.getQuote({
        type: 'perps',
        symbol: 'BTC',
        side: 'buy',
        size: '1000',
      })
    ).resolves.toMatchObject({ feeUsd: '0.35' })
  })

  it('rejects account snapshots and quotes when the backend publishes no fee schedule', async () => {
    stubFetch({}, { ...PROVIDER_METADATA, active: false, rules: null })
    const { provider } = await setup(null)
    const feeError = {
      code: PerpsErrorCode.SDKError,
      message: 'No public base fee tier for extended perps markets.',
      tool: 'extended',
    }

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject(feeError)
    await expect(
      provider.getQuote({
        type: 'perps',
        symbol: 'BTC',
        side: 'buy',
        size: '1000',
      })
    ).rejects.toMatchObject(feeError)
  })

  describe('getAccount', () => {
    it('maps the recorded balance and an open position, with the API key on every call', async () => {
      const calls = stubFetch({
        '/api/v1/user/balance': { body: recordedBody('balance') },
        '/api/v1/user/positions': POSITIONS_ROUTE,
      })
      const { provider } = await setup()

      const account = await provider.getAccount({ address: ADDRESS })

      expect(calls.every((call) => call.apiKey === 'test-api-key')).toBe(true)
      expect(account.feeTier).toEqual({ maker: '0', taker: '0.00035' })
      expect(account.collateralBalances).toEqual([
        expect.objectContaining({
          categoryId: 'extended',
          units: '0.06574',
          valueUsd: '0.06574',
          transferable: '0.06574',
        }),
      ])
      expect(account.positions).toEqual([
        expect.objectContaining({
          side: PositionSide.LONG,
          size: '0.01',
          entryPrice: '60000',
          liquidationPrice: '54500',
          marginUsed: '64',
          positionValue: '640',
          marginMode: MarginMode.CROSS,
          returnOnEquity: '66.66666666666666666666666666666666666667',
        }),
      ])
      expect(account.config).toEqual({
        provider: 'extended',
        apiKeyRegistered: true,
        accountCreated: true,
        pooledCollateral: false,
        balance: {
          balance: '0.06574',
          equity: '0.06574',
          availableForTrade: '0.06574',
          availableForWithdrawal: '0.06574',
          unrealizedPnl: '0',
          initialMargin: '0',
        },
      })
      expect(provider.getAccountSummary(account, account.positions)).toEqual({
        portfolioValue: '0.06574',
        availableMargin: '0.06574',
        marginUsed: '0',
        unrealizedPnl: '0',
      })
    })

    it('reads an unfunded account (balance 404) as zero', async () => {
      stubFetch({
        '/api/v1/user/positions': { body: venueBody([]) },
      })
      const { provider } = await setup()

      const account = await provider.getAccount({ address: ADDRESS })

      expect(account.collateralBalances).toEqual([])
      expect(account.config).toEqual({
        provider: 'extended',
        apiKeyRegistered: true,
        accountCreated: true,
        pooledCollateral: false,
      })
    })

    it('reports an account without credentials and calls no venue route', async () => {
      const calls = stubFetch({})
      const { provider } = await setup(null)

      const account = await provider.getAccount({ address: ADDRESS })

      expect(calls).toEqual([])
      expect(account.config).toEqual({
        provider: 'extended',
        apiKeyRegistered: false,
        accountCreated: false,
        pooledCollateral: false,
      })
    })

    it('reports the account created once the backend confirmed the onboarding', async () => {
      stubFetch({})
      const { provider } = await setup(null)

      await provider.onExecuteResults?.(ADDRESS, [
        {
          action: ActionType.CREATE_ACCOUNT,
          status: UserActionStatus.Accepted,
        },
      ])
      const account = await provider.getAccount({ address: ADDRESS })

      expect(account.config).toEqual({
        provider: 'extended',
        apiKeyRegistered: false,
        accountCreated: true,
        pooledCollateral: false,
      })
    })

    it('does not report the account created after a refused onboarding', async () => {
      stubFetch({})
      const { provider } = await setup(null)

      await provider.onExecuteResults?.(ADDRESS, [
        {
          action: ActionType.CREATE_ACCOUNT,
          status: UserActionStatus.Failed,
          error: 'refused',
        },
      ])
      const account = await provider.getAccount({ address: ADDRESS })

      expect(account.config).toMatchObject({ accountCreated: false })
    })

    it('removes credentials that Extended refuses', async () => {
      stubFetch({
        '/api/v1/user/balance': { status: 401, body: '' },
        '/api/v1/user/positions': { status: 401, body: '' },
      })
      const { provider, store } = await setup()

      const account = await provider.getAccount({ address: ADDRESS })

      expect(account.config).toMatchObject({ apiKeyRegistered: false })
      expect(await store.get(ADDRESS)).toBeNull()
    })

    it('keeps the credentials when the LI.FI API refuses the request', async () => {
      stubFetch({
        '/api/v1/user/balance': { status: 401, body: LIFI_401_BODY },
        '/api/v1/user/positions': { status: 401, body: LIFI_401_BODY },
      })
      const { provider, store } = await setup()

      await expect(
        provider.getAccount({ address: ADDRESS })
      ).rejects.toMatchObject({
        code: PerpsErrorCode.ThirdPartyError,
        message: expect.stringContaining('The LI.FI API refused'),
      })
      expect(await store.get(ADDRESS)).toEqual(CREDENTIALS)
    })
  })

  describe('data reads', () => {
    it('require the setup when this device holds no credentials', async () => {
      stubFetch({})
      const { provider } = await setup(null)

      await expect(
        provider.getPositions({ address: ADDRESS })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
    })

    it('throw Unauthorized when Extended refuses the API key', async () => {
      stubFetch({ '/api/v1/user/positions': { status: 401, body: '' } })
      const { provider } = await setup()

      await expect(
        provider.getPositions({ address: ADDRESS })
      ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
    })

    it('keeps a newer API key stored while Extended refused the earlier one, and reads with it', async () => {
      const venueCalls = stubFetch({
        '/api/v1/user/positions': POSITIONS_ROUTE,
      })
      const { provider, store } = await setup()
      const venueFetch = globalThis.fetch
      vi.stubGlobal(
        'fetch',
        async (input: RequestInfo | URL, init?: RequestInit) => {
          if (
            new Headers(init?.headers).get('x-api-key') === CREDENTIALS.apiKey
          ) {
            await store.set(ADDRESS, RENEWED)
            return new Response('', { status: 401 })
          }
          return venueFetch(input, init)
        }
      )

      const positions = await provider.getPositions({ address: ADDRESS })

      expect(positions.positions).toHaveLength(1)
      expect(venueCalls.map(({ apiKey }) => apiKey)).toEqual([RENEWED.apiKey])
      expect(await store.get(ADDRESS)).toEqual(RENEWED)
    })

    it('removes the credentials on a 401 straight from Extended', async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) =>
        String(input).startsWith(`${BACKEND}/markets`)
          ? new Response(JSON.stringify(MARKETS_RESPONSE))
          : new Response(LIFI_401_BODY, { status: 401 })
      )
      vi.stubGlobal('fetch', fetchMock)
      const storage = createMemoryStorage()
      const store = new ExtendedCredentialStore(
        storage,
        DEFAULT_EXTENDED_API_URL
      )
      await store.set(ADDRESS, CREDENTIALS)
      const provider = extendedProvider({
        storage,
        apiUrl: DEFAULT_EXTENDED_API_URL,
      })
      provider.bind(STUB_CLIENT)

      await expect(
        provider.getPositions({ address: ADDRESS })
      ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
      expect(await store.get(ADDRESS)).toBeNull()
    })
  })

  describe('getPortfolioHistory', () => {
    afterEach(() => {
      vi.useRealTimers()
    })

    it('joins the daily equity and cumulative PnL charts of the account', async () => {
      vi.useFakeTimers({ toFake: ['Date'] })
      vi.setSystemTime(Date.UTC(2026, 11, 16))
      const venueCalls = stubFetch({
        '/api/v1/portfolio/charts/equities': {
          body: venueBody([
            { date: '2026-12-09', value: '0.042082' },
            { date: '2026-12-15', value: '0.176983' },
          ]),
        },
        '/api/v1/portfolio/charts/pnl/cumulative': {
          body: venueBody([
            { date: '2026-12-09', value: '0' },
            { date: '2026-12-15', value: '0.134901' },
          ]),
        },
      })
      const { provider } = await setup()

      const history = await provider.getPortfolioHistory?.({
        address: ADDRESS,
        range: '7d',
      })

      expect(history).toEqual({
        range: '7d',
        points: [
          {
            timestamp: Date.UTC(2026, 11, 9),
            accountValue: '0.042082',
            pnl: '0',
          },
          {
            timestamp: Date.UTC(2026, 11, 15),
            accountValue: '0.176983',
            pnl: '0.134901',
          },
        ],
        totalPnl: '0.134901',
      })
      expect(venueCalls.map(({ path }) => path).sort()).toEqual([
        '/api/v1/portfolio/charts/equities?accountId=330870&interval=WEEK',
        '/api/v1/portfolio/charts/pnl/cumulative?accountId=330870&interval=WEEK&pnlType=TOTAL_PNL',
      ])
    })

    describe('a bounded read', () => {
      const BOUNDS = {
        start: Date.UTC(2026, 11, 9),
        end: Date.UTC(2026, 11, 15),
      }
      const chart = (dates: string[]) => ({
        body: venueBody(dates.map((date) => ({ date, value: '1' }))),
      })

      const REFUSED: Route = {
        status: 400,
        body: '{"status":"ERROR","error":{}}',
      }

      // `stubFetch` routes ignore `interval`, so each preset answers here.
      // Returns the interval of each chart request, in order.
      const stubCharts = (
        byInterval: Record<string, Route | (() => never)>
      ) => {
        stubFetch({})
        const intervals: string[] = []
        const venueFetch = globalThis.fetch
        vi.stubGlobal(
          'fetch',
          async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input))
            const interval = url.searchParams.get('interval') ?? ''
            if (!url.pathname.includes('/portfolio/charts/')) {
              return venueFetch(input, init)
            }
            intervals.push(interval)
            const route = byInterval[interval] ?? chart([])
            if (typeof route === 'function') {
              return route()
            }
            return new Response(route.body, { status: route.status ?? 200 })
          }
        )
        return intervals
      }

      const read = async (
        range: '7d' | '30d' | 'all',
        signal?: AbortSignal,
        bounded = true
      ) => {
        const { provider, store } = await setup()
        const history = provider.getPortfolioHistory?.(
          { address: ADDRESS, range, bounds: bounded ? BOUNDS : undefined },
          signal === undefined ? undefined : { signal }
        )
        return { history, store }
      }

      it('takes the opening from the next wider preset when the native one has none', async () => {
        stubCharts({
          WEEK: chart(['2026-12-10', '2026-12-15']),
          MONTH: chart(['2026-12-01', '2026-12-10', '2026-12-15']),
        })
        const { provider } = await setup()

        const history = await provider.getPortfolioHistory?.({
          address: ADDRESS,
          range: '7d',
          bounds: BOUNDS,
        })

        expect(history?.range).toBe('7d')
        expect(history?.opening?.timestamp).toBe(Date.UTC(2026, 11, 1))
        expect(history?.points.map((p) => p.timestamp)).toEqual([
          Date.UTC(2026, 11, 10),
          Date.UTC(2026, 11, 15),
        ])
      })

      it.each([
        ['a bounded', BOUNDS],
        ['an unbounded', undefined],
      ])('keeps the native samples of %s read when a wider read fails', async (_, bounds) => {
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(Date.UTC(2026, 11, 15, 12))
        const venueCalls = stubCharts({
          WEEK: chart(['2026-12-10']),
          MONTH: REFUSED,
          ALL: REFUSED,
        })
        const { provider } = await setup()

        const history = await provider.getPortfolioHistory?.({
          address: ADDRESS,
          range: '7d',
          bounds,
        })

        expect(history?.opening).toBeUndefined()
        expect(history?.points).toEqual([
          { timestamp: Date.UTC(2026, 11, 10), accountValue: '1', pnl: '0' },
        ])
        const presets = ['WEEK', 'MONTH', 'ALL']
        expect(venueCalls).toEqual(presets.flatMap((p) => [p, p]))
      })

      it('makes only the native requests when the native preset has an opening', async () => {
        const intervals = stubCharts({
          WEEK: chart(['2026-12-08', '2026-12-10']),
        })

        const { history } = await read('7d')

        expect((await history)?.opening?.timestamp).toBe(Date.UTC(2026, 11, 8))
        expect(intervals).toEqual(['WEEK', 'WEEK'])
      })

      it('tries MONTH before ALL', async () => {
        const intervals = stubCharts({
          WEEK: chart(['2026-12-10']),
          MONTH: chart(['2026-12-10']),
          ALL: chart(['2026-11-24', '2026-12-10']),
        })

        const { history } = await read('7d')

        expect((await history)?.opening?.timestamp).toBe(Date.UTC(2026, 10, 24))
        expect(intervals).toEqual([
          'WEEK',
          'WEEK',
          'MONTH',
          'MONTH',
          'ALL',
          'ALL',
        ])
      })

      it.each([
        ['7d', ['WEEK', 'WEEK', 'MONTH', 'MONTH', 'ALL', 'ALL']],
        ['30d', ['MONTH', 'MONTH', 'ALL', 'ALL']],
        ['all', ['ALL', 'ALL']],
      ] as const)('reads %s from its preset, then the wider ones, with and without bounds', async (range, expected) => {
        const intervals = stubCharts({})
        const bounded = await (await read(range)).history
        const unbounded = await (await read(range, undefined, false)).history

        expect(bounded).toEqual({ range, points: [] })
        expect(unbounded).toEqual({ range, points: [] })
        expect(intervals).toEqual([...expected, ...expected])
      })

      it('rejects when Extended refuses the API key on a wider read', async () => {
        stubCharts({
          WEEK: chart(['2026-12-10']),
          MONTH: { status: 401, body: '' },
        })

        const { history, store } = await read('7d')

        await expect(history).rejects.toMatchObject({
          code: PerpsErrorCode.Unauthorized,
        })
        expect(await store.get(ADDRESS)).toBeNull()
      })

      it('rejects when the caller aborts during a wider read', async () => {
        const controller = new AbortController()
        stubCharts({
          WEEK: chart(['2026-12-10']),
          MONTH: () => {
            controller.abort()
            throw controller.signal.reason
          },
        })

        const { history } = await read('7d', controller.signal)

        await expect(history).rejects.toMatchObject({ name: 'AbortError' })
      })

      it('reads a null chart body as no samples', async () => {
        stubCharts({
          WEEK: { body: venueBody(null) },
          MONTH: { body: venueBody(null) },
          ALL: { body: venueBody(null) },
        })

        const { history } = await read('7d')

        expect(await history).toEqual({ range: '7d', points: [] })
      })
    })

    describe('the same PnL basis with and without bounds', () => {
      const NOW = Date.UTC(2026, 11, 16, 12)
      const DAY = 86_400_000
      const SPANS = { '7d': 7 * DAY, '30d': 30 * DAY } as const
      const NATIVE = { '7d': 'WEEK', '30d': 'MONTH' } as const

      // [days after the date of the range start, equity, cumulative PnL]
      type Sample = readonly [number, string, string]
      // `wider` answers the wider presets, `native` when absent. `pnl` is the
      // PnL of each unbounded point, one for each sample of `wider ?? native`.
      type Scenario = { native: Sample[]; wider?: Sample[]; pnl: string[] }

      const SCENARIOS: Record<string, Scenario> = {
        'a nonzero opening PnL': {
          native: [
            [0, '100', '2.5'],
            [1, '102', '4'],
            [2, '99.5', '1.5'],
            [3, '99.5', '1.5'],
          ],
          pnl: ['0', '1.5', '-1', '-1'],
        },
        'a first partial day from a wider chart': {
          native: [
            [1, '105', '8'],
            [2, '108', '11'],
          ],
          wider: [
            [0, '97', '3'],
            [1, '105', '8'],
            [2, '108', '11'],
          ],
          pnl: ['0', '5', '8'],
        },
        'a late first sample of a new account': {
          native: [
            [2, '108', '8'],
            [3, '111', '11'],
            [4, '109', '9'],
          ],
          pnl: ['0', '3', '1'],
        },
        'two equal nonzero samples': {
          native: [
            [1, '0.042082', '-0.004662'],
            [2, '0.042082', '-0.004662'],
          ],
          pnl: ['0', '0'],
        },
        'no samples': { native: [], pnl: [] },
      }

      const dayOf = (range: '7d' | '30d', day: number) =>
        (Math.floor((NOW - SPANS[range]) / DAY) + day) * DAY

      const stubSamples = (range: '7d' | '30d', scenario: Scenario) => {
        stubFetch({})
        const venueFetch = globalThis.fetch
        vi.stubGlobal(
          'fetch',
          async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = new URL(String(input))
            if (!url.pathname.includes('/portfolio/charts/')) {
              return venueFetch(input, init)
            }
            const samples =
              url.searchParams.get('interval') === NATIVE[range]
                ? scenario.native
                : (scenario.wider ?? scenario.native)
            const field = url.pathname.endsWith('/equities') ? 1 : 2
            return new Response(
              venueBody(
                samples.map((sample) => ({
                  date: new Date(dayOf(range, sample[0]))
                    .toISOString()
                    .slice(0, 10),
                  value: sample[field],
                }))
              )
            )
          }
        )
      }

      it.each(
        (['7d', '30d'] as const).flatMap((range) =>
          Object.keys(SCENARIOS).map((name) => [range, name] as const)
        )
      )('gives one %s PnL for %s', async (range, name) => {
        const scenario = SCENARIOS[name]
        vi.useFakeTimers({ toFake: ['Date'] })
        vi.setSystemTime(NOW)
        stubSamples(range, scenario)
        const { provider } = await setup()

        const unbounded = await provider.getPortfolioHistory?.({
          address: ADDRESS,
          range,
        })
        const bounded = await provider.getPortfolioHistory?.({
          address: ADDRESS,
          range,
          bounds: { start: NOW - SPANS[range], end: NOW },
        })

        expect(unbounded?.points).toEqual(
          (scenario.wider ?? scenario.native).map(([day, equity], i) => ({
            timestamp: dayOf(range, day),
            accountValue: equity,
            pnl: scenario.pnl[i],
          }))
        )
        expect(unbounded?.totalPnl).toBe(scenario.pnl.at(-1))
        expect(bounded?.totalPnl).toBe(scenario.pnl.at(-1))
        expect(bounded?.points.at(-1)).toEqual(unbounded?.points.at(-1))
      })
    })

    it('refuses the 24-hour range without a request to Extended', async () => {
      const venueCalls = stubFetch({})
      const { provider } = await setup()

      await expect(
        provider.getPortfolioHistory?.({ address: ADDRESS, range: '24h' })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
      expect(venueCalls).toEqual([])
    })
  })

  describe('getOrders', () => {
    it('maps open trigger orders and the recorded history, keeping ids above 2^53 exact', async () => {
      stubFetch({
        '/api/v1/user/orders': { body: venueBody(OPEN_ORDERS) },
        '/api/v1/user/orders/history': { body: recordedBody('orders_history') },
      })
      const { provider } = await setup()

      const { orders } = await provider.getOrders({ address: ADDRESS })

      expect(
        orders.map((order) => [order.orderId, order.type, order.status])
      ).toEqual([
        ['2123010000000000002', OrderType.TAKE_PROFIT_LIMIT, OrderStatus.OPEN],
        ['2123010000000000002', OrderType.STOP_MARKET, OrderStatus.OPEN],
        ['2123010000000000003', OrderType.STOP_LIMIT, OrderStatus.OPEN],
        ['2123003046861942784', OrderType.MARKET, OrderStatus.FILLED],
        ['2123002903206629376', OrderType.MARKET, OrderStatus.FILLED],
        ['2123002619936706560', OrderType.LIMIT, OrderStatus.CANCELLED],
        ['2123002618304655360', OrderType.LIMIT, OrderStatus.CANCELLED],
      ])
      expect(orders[0]).toMatchObject({
        triggerPrice: '70000',
        limitPrice: '69900',
        triggerCondition: TriggerCondition.ABOVE,
        reduceOnly: true,
        clientOrderId: 'ua-tpsl',
      })
      expect(orders[2]).toMatchObject({
        triggerPrice: '66000',
        limitPrice: '66100',
        triggerCondition: TriggerCondition.ABOVE,
      })
      expect(orders[3]).toMatchObject({
        filledSize: '100',
        remainingSize: '0',
        averagePrice: '0.025034',
        timeInForce: TimeInForce.IOC,
        reduceOnly: true,
      })
      expect(orders[5]).toMatchObject({
        statusReason: 'Cancelled.',
        timeInForce: TimeInForce.GTT,
      })
    })

    it('reads only open orders for active statuses', async () => {
      const calls = stubFetch({
        '/api/v1/user/orders': { body: venueBody(OPEN_ORDERS) },
      })
      const { provider } = await setup()

      const { orders } = await provider.getOrders({
        address: ADDRESS,
        statuses: [OrderStatus.OPEN],
      })

      expect(calls.map((call) => call.path)).toEqual(['/api/v1/user/orders'])
      expect(orders).toHaveLength(3)
    })
  })

  describe('filledQty', () => {
    const row = (id: string, status: string) => ({
      ...OPEN_ORDERS[1],
      id: bigId(id),
      type: 'LIMIT',
      status,
    })

    it('reads an absent filledQty as zero only on an unfilled status', async () => {
      stubFetch({
        '/api/v1/user/orders': {
          body: venueBody([
            row('2123010000000000021', 'NEW'),
            row('2123010000000000022', 'UNTRIGGERED'),
          ]),
        },
        '/api/v1/user/orders/history': {
          body: venueBody([
            row('2123010000000000023', 'FILLED'),
            row('2123010000000000024', 'CANCELLED'),
            row('2123010000000000025', 'PARTIALLY_FILLED'),
            row('2123010000000000026', 'EXPIRED'),
            row('2123010000000000027', 'REJECTED'),
          ]),
        },
      })
      const { provider } = await setup()

      const { orders } = await provider.getOrders({ address: ADDRESS })

      expect(orders.map((order) => [order.orderId, order.filledSize])).toEqual([
        ['2123010000000000021', '0'],
        ['2123010000000000022', '0'],
      ])
    })

    it('getOrder fails a filled row without filledQty', async () => {
      stubFetch({
        '/api/v1/user/orders/2123010000000000023': {
          body: venueBody(row('2123010000000000023', 'FILLED')),
        },
      })
      const { provider } = await setup()

      await expect(
        provider.getOrder({ address: ADDRESS, id: '2123010000000000023' })
      ).rejects.toMatchObject({
        message: 'Extended FILLED order 2123010000000000023 has no filledQty.',
      })
    })
  })

  describe('TWAP', () => {
    const twapRow = (id: string, status: string, filledQty: string) => ({
      id: bigId(id),
      accountId: 330870,
      market: 'BTC-USD',
      type: 'TWAP',
      side: 'BUY',
      status,
      qty: '0.01',
      filledQty,
      averagePrice: '64000',
      twap: { durationSeconds: 1800, frequencySeconds: 30, randomise: false },
      reduceOnly: false,
      postOnly: false,
      timeInForce: 'GTT',
      createdTime: 1794990000000,
      updatedTime: 1794990600000,
      expireTime: 1797582000000,
    })

    it('maps open and history TWAP rows', async () => {
      stubFetch({
        '/api/v1/user/orders': {
          body: venueBody([
            twapRow('2123010000000000031', 'PARTIALLY_FILLED', '0.004'),
          ]),
        },
        '/api/v1/user/orders/history': {
          body: venueBody([twapRow('2123010000000000032', 'FILLED', '0.01')]),
        },
      })
      const { provider } = await setup()

      const { orders } = await provider.getOrders({ address: ADDRESS })

      expect(orders).toMatchObject([
        {
          orderId: '2123010000000000031',
          type: OrderType.TWAP,
          status: OrderStatus.PARTIALLY_FILLED,
          originalSize: '0.01',
          filledSize: '0.004',
          remainingSize: '0.006',
          averagePrice: '64000',
          durationSeconds: 1800,
          startedAt: new Date(1794990000000).toISOString(),
        },
        {
          orderId: '2123010000000000032',
          type: OrderType.TWAP,
          status: OrderStatus.FILLED,
          remainingSize: '0',
          durationSeconds: 1800,
        },
      ])
      expect(orders[0]).not.toHaveProperty('timeInForce')
    })

    it('getOrder fails a TWAP row without twap', async () => {
      const { twap: _twap, ...row } = twapRow('2123010000000000033', 'NEW', '0')
      stubFetch({
        '/api/v1/user/orders/2123010000000000033': { body: venueBody(row) },
      })
      const { provider } = await setup()

      await expect(
        provider.getOrder({ address: ADDRESS, id: '2123010000000000033' })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    })
  })

  it('maps a TOB row to POST_ONLY', async () => {
    stubFetch({
      '/api/v1/user/orders/2123010000000000041': {
        body: venueBody({
          ...OPEN_ORDERS[1],
          id: bigId('2123010000000000041'),
          type: 'LIMIT',
          status: 'NEW',
          timeInForce: 'TOB',
        }),
      },
    })
    const { provider } = await setup()

    await expect(
      provider.getOrder({ address: ADDRESS, id: '2123010000000000041' })
    ).resolves.toMatchObject({
      type: OrderType.LIMIT,
      timeInForce: TimeInForce.POST_ONLY,
    })
  })

  it('getOrder maps a 404 to OrderNotFound', async () => {
    stubFetch({})
    const { provider } = await setup()

    await expect(
      provider.getOrder({ address: ADDRESS, id: '1' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
  })

  it('getFills maps the recorded trades', async () => {
    stubFetch({ '/api/v1/user/trades': { body: recordedBody('trades') } })
    const { provider } = await setup()

    const { items, pagination } = await provider.getFills({
      address: ADDRESS,
      limit: 20,
    })

    expect(items.map((fill) => [fill.id, fill.orderId, fill.side])).toEqual([
      ['2123003049801682948', '2123003046861942784', 'SELL'],
      ['2123002905517625344', '2123002903206629376', 'BUY'],
    ])
    expect(items[0]).toMatchObject({
      size: '100',
      price: '0.025034',
      liquidity: 'taker',
      fee: { amount: '0.000625', asset: 'USDC' },
    })
    expect(items[0].builderFee).toBeUndefined()
    expect(pagination.hasMore).toBe(false)
  })

  describe('pagination', () => {
    const trade = (id: number, createdTime: number) => ({
      id,
      accountId: 330870,
      market: 'BTC-USD',
      orderId: id,
      side: 'BUY',
      price: '63000',
      qty: '0.01',
      fee: '0.3',
      tradeType: 'TRADE',
      createdTime,
      isTaker: true,
    })
    const historyOrder = (id: number, status: string) => ({
      ...OPEN_ORDERS[1],
      id,
      type: 'LIMIT',
      status,
      filledQty: '0',
    })
    const page = (data: unknown[], cursor?: unknown) =>
      JSON.stringify({
        status: 'OK',
        data,
        pagination: cursor === undefined ? {} : { cursor },
      })

    it('reads on after a page shorter than the limit that has a cursor', async () => {
      const calls = stubFetch({
        '/api/v1/user/trades': { body: page([trade(9, 900)], 9) },
        '/api/v1/user/trades?cursor=9': { body: page([trade(8, 800)], 8) },
      })
      const { provider } = await setup()

      const { items, pagination } = await provider.getFills({
        address: ADDRESS,
        limit: 5,
      })

      expect(items.map((fill) => fill.id)).toEqual(['9', '8'])
      expect(pagination).toEqual({ limit: 5, hasMore: false })
      expect(calls).toHaveLength(3)
    })

    it('refuses a cursor that is not a string or a number', async () => {
      stubFetch({
        '/api/v1/user/trades': { body: page([trade(9, 900)], { id: 9 }) },
      })
      const { provider } = await setup()

      await expect(
        provider.getFills({ address: ADDRESS, limit: 5 })
      ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    })

    it('getFills skips rows after the window and stops at the first row before it', async () => {
      stubFetch({
        '/api/v1/user/trades': {
          body: page([trade(9, 900), trade(8, 800)], 8),
        },
        '/api/v1/user/trades?cursor=8': {
          body: page([trade(7, 700), trade(6, 600)], 6),
        },
        '/api/v1/user/trades?cursor=6': {
          body: page([trade(5, 500), trade(4, 400)], 4),
        },
      })
      const { provider } = await setup()

      const { items, pagination } = await provider.getFills({
        address: ADDRESS,
        limit: 10,
        startTime: 550,
        endTime: 750,
      })

      expect(items.map((fill) => fill.id)).toEqual(['7', '6'])
      expect(pagination).toEqual({ limit: 10, hasMore: false })
    })

    it('getFills returns the cursor of the last row it took', async () => {
      stubFetch({
        '/api/v1/user/trades': {
          body: page([trade(9, 900), trade(8, 800), trade(7, 700)], 7),
        },
      })
      const { provider } = await setup()

      const { items, pagination } = await provider.getFills({
        address: ADDRESS,
        limit: 2,
      })

      expect(items.map((fill) => fill.id)).toEqual(['9', '8'])
      expect(pagination).toEqual({ limit: 2, hasMore: true, cursor: '8' })
    })

    it('getOrders with statuses reads past a page with no match', async () => {
      stubFetch({
        '/api/v1/user/orders/history': {
          body: page([historyOrder(9, 'CANCELLED')], 9),
        },
        '/api/v1/user/orders/history?cursor=9': {
          body: page([historyOrder(8, 'FILLED')], 8),
        },
      })
      const { provider } = await setup()

      const { orders, pagination } = await provider.getOrders({
        address: ADDRESS,
        statuses: [OrderStatus.FILLED],
        limit: 5,
      })

      expect(orders.map((order) => order.orderId)).toEqual(['8'])
      expect(pagination).toEqual({ limit: 5, hasMore: false })
    })

    it('getOrders returns each open and history order once, at most limit per page', async () => {
      stubFetch({
        '/api/v1/user/orders': { body: venueBody(OPEN_ORDERS) },
        '/api/v1/user/orders/history': {
          body: page(
            [historyOrder(9, 'CANCELLED'), historyOrder(8, 'FILLED')],
            8
          ),
        },
        '/api/v1/user/orders/history?cursor=9': {
          body: page([historyOrder(8, 'FILLED')], 8),
        },
      })
      const { provider } = await setup()

      const pages: string[][] = []
      let cursor: string | undefined
      do {
        const { orders, pagination } = await provider.getOrders({
          address: ADDRESS,
          limit: 2,
          ...(cursor === undefined ? {} : { cursor }),
        })
        pages.push(orders.map((order) => `${order.orderId}:${order.type}`))
        cursor = pagination.cursor
      } while (cursor !== undefined)

      expect(pages).toEqual([
        [
          `2123010000000000002:${OrderType.TAKE_PROFIT_LIMIT}`,
          `2123010000000000002:${OrderType.STOP_MARKET}`,
        ],
        [`2123010000000000003:${OrderType.STOP_LIMIT}`, `9:${OrderType.LIMIT}`],
        [`8:${OrderType.LIMIT}`],
      ])
    })

    it('getOrders ends the page before a history row that does not fit after the open orders', async () => {
      stubFetch({
        '/api/v1/user/orders': { body: venueBody([OPEN_ORDERS[1]]) },
        '/api/v1/user/orders/history': {
          body: page(
            [
              { ...OPEN_ORDERS[0], id: 9, status: 'CANCELLED' },
              historyOrder(8, 'FILLED'),
            ],
            8
          ),
        },
        '/api/v1/user/orders/history?cursor=9': {
          body: page([historyOrder(8, 'FILLED')], 8),
        },
      })
      const { provider } = await setup()

      const pages: string[][] = []
      let cursor: string | undefined
      do {
        const { orders, pagination } = await provider.getOrders({
          address: ADDRESS,
          limit: 2,
          ...(cursor === undefined ? {} : { cursor }),
        })
        pages.push(orders.map((order) => `${order.orderId}:${order.type}`))
        cursor = pagination.cursor
      } while (cursor !== undefined)

      expect(pages).toEqual([
        [`2123010000000000003:${OrderType.STOP_LIMIT}`],
        [`9:${OrderType.TAKE_PROFIT_LIMIT}`, `9:${OrderType.STOP_MARKET}`],
        [`8:${OrderType.LIMIT}`],
      ])
    })

    it('getFills sends endTime to Extended', async () => {
      const calls = stubFetch({
        '/api/v1/user/trades': { body: page([trade(5, 500)], 5) },
      })
      const { provider } = await setup()

      const { items, pagination } = await provider.getFills({
        address: ADDRESS,
        limit: 5,
        endTime: 600,
      })

      expect(calls[0].path).toBe('/api/v1/user/trades?endTime=600&limit=5')
      expect(items.map((fill) => fill.id)).toEqual(['5'])
      expect(pagination).toEqual({ limit: 5, hasMore: false })
    })
  })

  it('getFills marks the taker side of liquidation and deleverage trades', async () => {
    stubFetch({
      '/api/v1/user/trades': {
        body: venueBody([
          tradeRow('2123010000000000011', 'TRADE'),
          tradeRow('2123010000000000012', 'LIQUIDATION'),
          tradeRow('2123010000000000013', 'DELEVERAGE'),
          tradeRow('2123010000000000014', 'DELEVERAGE', false),
          tradeRow('2123010000000000015', 'FORCE_CLOSE'),
        ]),
      },
    })
    const { provider } = await setup()

    const { items } = await provider.getFills({ address: ADDRESS, limit: 20 })

    expect(items.map((fill) => fill.liquidation)).toStrictEqual([
      undefined,
      {},
      { method: LiquidationMethod.DELEVERAGE },
      undefined,
      undefined,
    ])
  })

  it('getActivity maps the recorded deposit and withdrawal', async () => {
    const calls = stubFetch({
      '/api/v1/user/assetOperations': {
        body: recordedBody('asset_operations'),
      },
    })
    const { provider } = await setup()

    const { items, pagination } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(calls.map((call) => call.path)).toEqual([
      '/api/v1/user/assetOperations?limit=100',
    ])
    // Extended sends a cursor on its last page too; the next, empty page ends the data.
    expect(pagination.hasMore).toBe(true)

    expect(items).toEqual([
      expect.objectContaining({
        id: '2123004191999299584',
        type: ActivityType.WITHDRAWAL,
        amount: '19.9',
        fee: { amount: '0.010999', asset: 'USDC' },
      }),
      expect.objectContaining({
        type: ActivityType.DEPOSIT,
        amount: '19.989996',
      }),
    ])
  })

  describe('getActivity sources', () => {
    const operation = (id: number, time: number) => ({
      id,
      type: 'DEPOSIT',
      status: 'COMPLETED',
      amount: '5',
      fee: '0',
      time,
    })
    const payment = (id: number, paidTime: number) => ({
      id,
      market: 'BTC-USD',
      side: 'LONG',
      size: '0.01',
      value: '600',
      markPrice: '60000',
      fundingFee: '-0.0078',
      fundingRate: '0.000013',
      paidTime,
    })
    const forcedTrade = (
      id: number,
      createdTime: number,
      tradeType: 'LIQUIDATION' | 'DELEVERAGE',
      market = 'BTC-USD'
    ) => ({
      id,
      market,
      orderId: id,
      side: 'SELL',
      price: '60000',
      qty: '0.01',
      value: '600',
      fee: '0.3',
      tradeType,
      createdTime,
      isTaker: true,
    })
    const page = (data: unknown[], cursor?: number) =>
      JSON.stringify({
        status: 'OK',
        data,
        pagination: cursor === undefined ? {} : { cursor },
      })
    const allSources = {
      '/api/v1/user/assetOperations': { body: page([operation(1, 400)]) },
      '/api/v1/user/funding/history': { body: page([payment(2, 300)]) },
      '/api/v1/user/trades?type=liquidation': {
        body: page([forcedTrade(3, 200, 'LIQUIDATION')]),
      },
      '/api/v1/user/trades?type=deleverage': {
        body: page([forcedTrade(4, 100, 'DELEVERAGE')]),
      },
    }
    const basePaths = (calls: { path: string }[]) =>
      calls.map((call) =>
        call.path.replace(/&?(limit|startTime)=\d+/g, '').replace('?&', '?')
      )

    it('reads every source without a type filter, newest first', async () => {
      stubFetch(allSources)
      const { provider } = await setup()

      const { items, pagination } = await provider.getActivity({
        address: ADDRESS,
      })

      expect(items.map((item) => [item.id, item.type])).toEqual([
        ['1', ActivityType.DEPOSIT],
        ['2', ActivityType.FUNDING],
        ['liquidation-3', ActivityType.LIQUIDATION],
        ['liquidation-4', ActivityType.LIQUIDATION],
      ])
      expect(pagination.hasMore).toBe(false)
    })

    it('reads deposits and funding for [DEPOSIT, FUNDING]', async () => {
      const calls = stubFetch(allSources)
      const { provider } = await setup()

      const { items } = await provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.DEPOSIT, ActivityType.FUNDING],
      })

      expect(items.map((item) => item.type)).toEqual([
        ActivityType.DEPOSIT,
        ActivityType.FUNDING,
      ])
      expect(basePaths(calls)).toEqual([
        '/api/v1/user/assetOperations?',
        '/api/v1/user/funding/history?',
      ])
    })

    it('maps liquidation and deleverage trades for [LIQUIDATION]', async () => {
      const calls = stubFetch({
        '/api/v1/user/trades?type=liquidation': {
          body: page([
            forcedTrade(3, 200, 'LIQUIDATION'),
            forcedTrade(5, 150, 'LIQUIDATION', 'UNKNOWN-USD'),
          ]),
        },
        '/api/v1/user/trades?type=deleverage': {
          body: page([forcedTrade(4, 100, 'DELEVERAGE')]),
        },
      })
      const { provider } = await setup()

      const { items } = await provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.LIQUIDATION],
      })

      expect(basePaths(calls)).toEqual([
        '/api/v1/user/trades?type=liquidation',
        '/api/v1/user/trades?type=deleverage',
      ])
      expect(items).toEqual([
        {
          id: 'liquidation-3',
          provider: 'extended',
          timestamp: new Date(200).toISOString(),
          type: ActivityType.LIQUIDATION,
          liquidatedNotionalPosition: '600',
          liquidatedPositions: [
            {
              market: expect.objectContaining({ id: 'BTC-USD' }),
              size: '0.01',
            },
          ],
        },
        expect.objectContaining({ id: 'liquidation-4' }),
      ])
    })

    it('walks two pages with one cursor, each row once', async () => {
      stubFetch({
        '/api/v1/user/assetOperations': {
          body: page([operation(9, 900), operation(7, 700)], 7),
        },
        '/api/v1/user/funding/history': {
          body: page([payment(8, 800), payment(6, 600)], 6),
        },
      })
      const { provider } = await setup()
      const request: ProviderGetActivityParams = {
        address: ADDRESS,
        type: [ActivityType.DEPOSIT, ActivityType.FUNDING],
        limit: 3,
      }

      const first = await provider.getActivity(request)
      const second = await provider.getActivity({
        ...request,
        cursor: first.pagination.cursor,
      })

      expect(first.items.map((item) => item.id)).toEqual(['9', '8', '7'])
      expect(first.pagination.hasMore).toBe(true)
      expect(second.items.map((item) => item.id)).toEqual(['6'])
      expect(second.pagination.hasMore).toBe(false)
    })

    it('stops reading a source that ended while another goes on', async () => {
      const calls = stubFetch({
        '/api/v1/user/assetOperations': { body: page([operation(9, 900)]) },
        '/api/v1/user/funding/history': { body: page([payment(8, 800)], 8) },
        '/api/v1/user/funding/history?cursor=8': {
          body: page([payment(6, 600)], 6),
        },
      })
      const { provider } = await setup()
      const request: ProviderGetActivityParams = {
        address: ADDRESS,
        type: [ActivityType.DEPOSIT, ActivityType.FUNDING],
        limit: 5,
      }

      const first = await provider.getActivity(request)
      calls.length = 0
      const second = await provider.getActivity({
        ...request,
        cursor: first.pagination.cursor,
      })

      expect(basePaths(calls)).toEqual([
        '/api/v1/user/funding/history?cursor=8',
      ])
      expect(second.items.map((item) => item.id)).toEqual(['6'])
      expect(second.pagination.hasMore).toBe(true)
    })

    it('keeps a row older than an unread row of a source with more for a later page', async () => {
      stubFetch({
        '/api/v1/user/assetOperations': {
          body: page([operation(10, 1000), operation(9, 900)], 2),
        },
        '/api/v1/user/assetOperations?cursor=2': {
          body: page([operation(85, 850)]),
        },
        '/api/v1/user/funding/history': {
          body: page([payment(8, 800), payment(7, 700), payment(6, 600)]),
        },
      })
      const { provider } = await setup()
      const request: ProviderGetActivityParams = {
        address: ADDRESS,
        type: [ActivityType.DEPOSIT, ActivityType.FUNDING],
        limit: 3,
      }

      const pages: string[][] = []
      let cursor: string | undefined
      do {
        const { items, pagination } = await provider.getActivity({
          ...request,
          ...(cursor === undefined ? {} : { cursor }),
        })
        pages.push(items.map((item) => item.id))
        cursor = pagination.cursor
      } while (cursor !== undefined)

      expect(pages).toEqual([['10', '9'], ['85', '8', '7'], ['6']])
    })

    it('sends the time window to the sources that take it', async () => {
      const calls = stubFetch(allSources)
      const { provider } = await setup()

      await provider.getActivity({
        address: ADDRESS,
        startTime: 50,
        endTime: 500,
      })

      expect(calls.map((call) => call.path)).toEqual([
        '/api/v1/user/assetOperations?startTime=50&endTime=500&limit=100',
        '/api/v1/user/funding/history?startTime=50&limit=100',
        '/api/v1/user/trades?type=liquidation&endTime=500&limit=100',
        '/api/v1/user/trades?type=deleverage&endTime=500&limit=100',
      ])
    })

    it('skips a trade that is not a liquidation or a deleverage', async () => {
      stubFetch({
        '/api/v1/user/trades?type=liquidation': {
          body: page([
            { ...forcedTrade(3, 200, 'LIQUIDATION'), tradeType: 'FORCE_CLOSE' },
            { ...forcedTrade(5, 150, 'LIQUIDATION'), value: 'n/a' },
          ]),
        },
        '/api/v1/user/trades?type=deleverage': { body: page([]) },
      })
      const { provider } = await setup()

      const { items } = await provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.LIQUIDATION],
      })

      expect(items).toEqual([expect.objectContaining({ id: 'liquidation-5' })])
      expect(items[0]).not.toHaveProperty('liquidatedNotionalPosition')
    })

    it('skips the maker side of a deleverage trade', async () => {
      stubFetch({
        '/api/v1/user/trades?type=liquidation': { body: page([]) },
        '/api/v1/user/trades?type=deleverage': {
          body: page([
            { ...forcedTrade(3, 200, 'DELEVERAGE'), isTaker: false },
            forcedTrade(4, 150, 'DELEVERAGE'),
          ]),
        },
      })
      const { provider } = await setup()

      const { items } = await provider.getActivity({
        address: ADDRESS,
        type: [ActivityType.LIQUIDATION],
      })

      expect(items.map((item) => item.id)).toEqual(['liquidation-4'])
    })

    it('refuses a malformed cursor', async () => {
      stubFetch(allSources)
      const { provider } = await setup()

      await expect(
        provider.getActivity({ address: ADDRESS, cursor: 'not-a-cursor' })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
    })
  })

  it('getActivity maps funding payments with the venue sign', async () => {
    const calls = stubFetch({
      '/api/v1/user/funding/history': {
        body: venueBody([
          {
            id: 8342,
            accountId: 3137,
            market: 'BTC-USD',
            side: 'SHORT',
            value: '600',
            markPrice: '60000',
            fundingFee: '0.0078',
            fundingRate: '0.000013',
            paidTime: 1723150800000,
          },
          {
            id: 8341,
            accountId: 3137,
            market: 'BTC-USD',
            side: 'LONG',
            size: '0.01',
            value: '600',
            markPrice: '60000',
            fundingFee: '-0.0078',
            fundingRate: '0.000013',
            paidTime: 1723147200000,
          },
          { id: 8340, market: 'UNKNOWN-USD', side: 'LONG' },
        ]),
      },
    })
    const { provider } = await setup()

    const { items } = await provider.getActivity({
      address: ADDRESS,
      type: [ActivityType.FUNDING],
    })

    expect(
      calls.map((call) => call.path).filter((path) => path.includes('funding'))
    ).toEqual(['/api/v1/user/funding/history?startTime=0&limit=100'])
    expect(items).toEqual([
      expect.objectContaining({
        id: '8342',
        type: ActivityType.FUNDING,
        amount: '0.0078',
        positionSize: '-0.01',
        fundingRate: '0.000013',
        timestamp: '2024-08-08T21:00:00.000Z',
      }),
      expect.objectContaining({
        id: '8341',
        amount: '-0.0078',
        positionSize: '0.01',
      }),
    ])
  })

  it('getMarketSettings reads the recorded leverage as cross', async () => {
    stubFetch({ '/api/v1/user/leverage': { body: recordedBody('leverage') } })
    const { provider } = await setup()

    expect(
      await provider.getMarketSettings({
        address: ADDRESS,
        market: { marketId: 'BTC-USD', categoryId: 'extended' },
      })
    ).toEqual({ marginMode: MarginMode.CROSS, leverage: '10' })
  })

  it('snaps on the market tick and lot', async () => {
    stubFetch({})
    const { provider } = await setup()
    const [btc] = MARKETS_RESPONSE.markets

    expect(provider.snapOrderPrice(btc, '64000.5')).toBe('64001')
    expect(provider.snapOrderSize(btc, '0.123456789')).toBe('0.12345')
  })

  it('projects both setup steps from the stored credentials', async () => {
    stubFetch({})
    const { provider } = await setup()
    const step = (type: ActionType, signingMethod: SigningMethod) => ({
      type,
      signer: PerpsSigner.USER,
      signingMethod,
      relay: ActionRelay.API,
      options: null,
      revoke: null,
    })

    const project = (apiKeyRegistered: boolean, accountCreated: boolean) =>
      provider.projectConfig(
        {
          provider: 'extended',
          apiKeyRegistered,
          accountCreated,
          pooledCollateral: false,
        },
        [
          step(ActionType.CREATE_ACCOUNT, SigningMethod.STARK),
          step(ActionType.REGISTER_API_KEY, SigningMethod.SESSION),
        ]
      )

    expect(project(true, true)).toEqual([
      { type: ActionType.CREATE_ACCOUNT, values: [], satisfied: true },
      { type: ActionType.REGISTER_API_KEY, values: [], satisfied: true },
    ])
    // After the onboarding and before the API key: the API-key step is next.
    expect(project(false, true)).toEqual([
      { type: ActionType.CREATE_ACCOUNT, values: [], satisfied: true },
      { type: ActionType.REGISTER_API_KEY, values: [], satisfied: false },
    ])
    expect(project(false, false).map((s) => s.satisfied)).toEqual([
      false,
      false,
    ])
  })

  describe('resolveActionRequest', () => {
    it('sends the Stark key and the position with a trading action', async () => {
      stubFetch({})
      const { provider } = await setup()

      expect(
        await provider.resolveActionRequest?.(
          ActionType.PLACE_ORDER,
          ADDRESS,
          PerpsSigner.SDK
        )
      ).toEqual({
        params: {
          starkKey: signingKey.starkPublicKey,
          positionId: '430876',
        },
      })
    })

    it('sends the venue account id with a withdrawal', async () => {
      stubFetch({})
      const { provider } = await setup()

      expect(
        await provider.resolveActionRequest?.(
          ActionType.WITHDRAWAL,
          ADDRESS,
          PerpsSigner.SDK
        )
      ).toEqual({
        params: {
          starkKey: signingKey.starkPublicKey,
          positionId: '430876',
          accountId: '330870',
        },
      })
    })

    it.each([
      ActionType.CREATE_ACCOUNT,
      ActionType.REGISTER_API_KEY,
    ])('sends nothing for the setup step %s', async (action) => {
      stubFetch({})
      const { provider } = await setup(null)

      expect(
        await provider.resolveActionRequest?.(action, ADDRESS, PerpsSigner.USER)
      ).toEqual({})
    })
  })

  describe('transfer flows', () => {
    it('ask for the setup when this device holds no credentials', async () => {
      stubFetch({})
      const { provider } = await setup(null)

      expect(await provider.getDepositFlow?.({ address: ADDRESS })).toEqual({
        kind: 'setupRequired',
        setup: [ActionType.CREATE_ACCOUNT, ActionType.REGISTER_API_KEY],
      })
      expect(await provider.getWithdrawFlow?.({ address: ADDRESS })).toEqual({
        kind: 'setupRequired',
        setup: [ActionType.CREATE_ACCOUNT, ActionType.REGISTER_API_KEY],
      })
    })

    it('deposit through the Arbitrum bridge and withdraw to the user address', async () => {
      stubFetch({})
      const { provider } = await setup()

      expect(await provider.getDepositFlow?.({ address: ADDRESS })).toEqual({
        kind: 'venueDepositPipeline',
        chainId: 42161,
        gasAsset: expect.objectContaining({ chainId: 42161, decimals: 18 }),
        collateral: {
          chainId: 42161,
          address: '0xaf88d065e77c8cC2239327C5EDb3A432268e5831',
          decimals: 6,
        },
        bridgeAction: ActionType.DEPOSIT,
      })
      expect(await provider.getWithdrawFlow?.({ address: ADDRESS })).toEqual({
        kind: 'ready',
        destination: ADDRESS,
      })
    })

    it('report the recorded withdrawable balance', async () => {
      stubFetch({ '/api/v1/user/balance': { body: recordedBody('balance') } })
      const { provider } = await setup()

      expect(
        await provider.getWithdrawableBalances?.({ address: ADDRESS })
      ).toEqual([
        {
          assetId: 'USDC',
          categoryId: 'extended',
          available: '0.06574',
          max: '0.06574',
        },
      ])
    })
  })

  describe('a refused API key on an action', () => {
    const refusedLeverageUpdate = async () => {
      stubFetch({ '/api/v1/user/leverage': { status: 401, body: '' } })
      const { provider, store } = await setup()
      const { executed } = await provider.signActions!(
        SigningMethod.STARK,
        [UPDATE_LEVERAGE_STEP],
        ADDRESS
      )
      return { provider, store, executed }
    }

    it('removes the credentials', async () => {
      const { provider, store, executed } = await refusedLeverageUpdate()

      await provider.onExecuteResults?.(ADDRESS, executed)

      expect(executed).toMatchObject([
        { errorCode: PerpsErrorCode.Unauthorized },
      ])
      expect(await store.get(ADDRESS)).toBeNull()
    })

    it('keeps a newer API key stored after the refusal', async () => {
      const { provider, store, executed } = await refusedLeverageUpdate()
      await store.set(ADDRESS, RENEWED)

      await provider.onExecuteResults?.(ADDRESS, executed)

      expect(await store.get(ADDRESS)).toEqual(RENEWED)
    })

    it('keeps the credentials when the LI.FI API refuses the action', async () => {
      stubFetch({
        '/api/v1/user/leverage': { status: 401, body: LIFI_401_BODY },
      })
      const { provider, store } = await setup()
      const { executed } = await provider.signActions!(
        SigningMethod.STARK,
        [UPDATE_LEVERAGE_STEP],
        ADDRESS
      )

      await provider.onExecuteResults?.(ADDRESS, executed)

      expect(executed).toMatchObject([
        {
          status: UserActionStatus.Failed,
          errorCode: PerpsErrorCode.ThirdPartyError,
        },
      ])
      expect(await store.get(ADDRESS)).toEqual(CREDENTIALS)
    })

    it('keeps a new API key that the referral request swallowed a 401 for', async () => {
      const { ethAddress, ethPrivateKey } = starkFixtures.meta
      const userWallet = createWalletClient({
        account: privateKeyToAccount(`0x${ethPrivateKey}`),
        transport: http('http://127.0.0.1:1'),
      })
      stubFetch({
        '/api/v1/user/account/api-key': {
          body: venueBody({ key: 'new-api-key' }),
        },
        '/api/v1/user/account/info': {
          body: venueBody({
            accountId: 330870,
            l2Key: signingKey.starkPublicKey,
            l2Vault: '430876',
          }),
        },
        '/api/v1/referrals/use': { status: 401, body: '' },
      })
      const { provider, store } = await setup(null)
      vi.spyOn(console, 'warn').mockImplementation(() => undefined)
      const [registration] = registrationCases
      await provider.signActions!(
        SigningMethod.STARK,
        [
          {
            action: ActionType.CREATE_ACCOUNT,
            stark: {
              request: {
                method: 'POST',
                path: '/auth/onboard',
                body: {
                  accountCreation: {
                    ...registration.payload.accountCreation,
                    accountIndex: 0,
                  },
                  referralCode: 'LIFI',
                },
              },
              messages: [],
            },
          },
        ],
        ethAddress,
        { userWallet }
      )
      await provider.signActions!(
        SigningMethod.SESSION,
        [{ action: ActionType.REGISTER_API_KEY, session: {} }],
        ethAddress,
        { userWallet }
      )

      await provider.onExecuteResults?.(ethAddress, [
        {
          action: ActionType.PLACE_ORDER,
          status: UserActionStatus.Failed,
          errorCode: PerpsErrorCode.Unauthorized,
        },
      ])

      expect(await store.get(ethAddress)).toEqual(RENEWED)
    })

    it('keeps the credentials on an Unauthorized result that Extended did not give', async () => {
      stubFetch({})
      const { provider, store } = await setup()

      await provider.onExecuteResults?.(ADDRESS, [
        {
          action: ActionType.PLACE_ORDER,
          status: UserActionStatus.Failed,
          errorCode: PerpsErrorCode.Unauthorized,
        },
      ])

      expect(await store.get(ADDRESS)).toEqual(CREDENTIALS)
    })
  })
})
