import { createMemoryStorage, type PerpsSDKClient } from '@lifi/perps-sdk'
import { type Market, PerpsErrorCode, type Provider } from '@lifi/perps-types'
import { afterEach, assert, describe, expect, it, vi } from 'vitest'
import { signingKey } from '../test/fixtures/starkFixtures.js'
import {
  MARKETS_RESPONSE,
  OPEN_POSITION,
  PROVIDER_METADATA,
  venueBody,
} from '../test/venueFixtures.js'
import {
  ExtendedCredentialStore,
  type ExtendedCredentials,
} from './auth/ExtendedCredentialStore.js'
import { DEFAULT_EXTENDED_API_URL } from './constants.js'
import { extendedProvider } from './ExtendedProvider.js'
import { EXTENDED_MAX_PERPS_TAKER_FEE_RATE } from './index.js'
import type { ExtendedFeeRate } from './types/wire.js'

const ADDRESS = '0x1Ed5dAf4D58d3Dd03De489101167A1258a840340'
const BACKEND = 'https://backend.test/v1/perps'
const CREDENTIALS: ExtendedCredentials = {
  starkPrivateKey: signingKey.starkPrivateKey,
  starkPublicKey: signingKey.starkPublicKey,
  accountId: '330870',
  positionId: '430876',
  apiKey: 'test-api-key',
}

const [BTC] = MARKETS_RESPONSE.markets
const SHOP: Market = {
  ...BTC,
  id: 'SHOP-USD',
  baseAsset: { ...BTC.baseAsset, id: 'SHOP', displaySymbol: 'SHOP' },
  feeGroup: 'RWA',
}
const ETH: Market = {
  ...BTC,
  id: 'ETH-USD',
  baseAsset: { ...BTC.baseAsset, id: 'ETH', displaySymbol: 'ETH' },
}

const feeRow = (
  market: string,
  makerFeeRate: string,
  takerFeeRate: string
): ExtendedFeeRate => ({
  market,
  makerFeeRate,
  takerFeeRate,
  builderFeeRate: '0.0001',
})

const ACCOUNT_FEES = [
  feeRow('SHOP-USD', '0.00000', '0.00012'),
  feeRow('BTC-USD', '0.00000', '0.00030'),
]

const metadataWithGroups = (): Provider => {
  const metadata = structuredClone(PROVIDER_METADATA)
  assert(metadata.rules)
  metadata.rules.fees.schedule.tiers[0].takerByFeeGroup = { RWA: '0.00015' }
  return metadata
}

type FeesRoute =
  | { status?: number; body: string; headers?: Record<string, string> }
  | ((init?: RequestInit) => Response | Promise<Response>)

function stubFetch(
  fees: FeesRoute,
  {
    metadata = metadataWithGroups(),
    markets = [SHOP, BTC],
    positions = [],
    positionsStatus = 200,
  }: {
    metadata?: Provider
    markets?: Market[]
    positions?: unknown[]
    positionsStatus?: number
  } = {}
) {
  const feeCalls: { market: string | null; apiKey: string | null }[] = []
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(String(input))
      const path = url.href.slice(BACKEND.length)
      if (path.startsWith('/markets')) {
        const marketId = url.searchParams.get('marketIds')
        return Response.json({
          markets: marketId
            ? markets.filter(({ id }) => id === marketId)
            : markets,
        })
      }
      if (path.startsWith('/providers')) {
        return Response.json({ providers: [metadata] })
      }
      if (path.startsWith('/extended/api/v1/user/fees')) {
        feeCalls.push({
          market: url.searchParams.get('market'),
          apiKey: new Headers(init?.headers).get('x-api-key'),
        })
        if (typeof fees === 'function') {
          return fees(init)
        }
        return new Response(fees.body, {
          status: fees.status ?? 200,
          headers: fees.headers,
        })
      }
      if (path.startsWith('/extended/api/v1/user/positions')) {
        return positionsStatus === 200
          ? new Response(venueBody(positions))
          : new Response('', { status: positionsStatus })
      }
      return new Response('{"status":"ERROR","error":{"code":404}}', {
        status: 404,
      })
    })
  )
  return feeCalls
}

async function setup(credentials: ExtendedCredentials | null = CREDENTIALS) {
  const storage = createMemoryStorage()
  const store = new ExtendedCredentialStore(storage, DEFAULT_EXTENDED_API_URL)
  if (credentials !== null) {
    await store.set(ADDRESS, credentials)
  }
  const provider = extendedProvider({ storage })
  provider.bind({ config: { apiUrl: BACKEND } } as PerpsSDKClient)
  const feeTierFor = (marketId: string) =>
    provider.getFeeTierForMarket?.({
      address: ADDRESS,
      market: { marketId, categoryId: 'extended' },
    })
  return { provider, store, feeTierFor }
}

describe('Extended account fees', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('exports the perps taker fee that an order signs', () => {
    expect(EXTENDED_MAX_PERPS_TAKER_FEE_RATE).toBe('0.00035')
  })

  it('reads the account rates of each market without the builder fee', async () => {
    const calls = stubFetch({ body: venueBody(ACCOUNT_FEES) })
    const { feeTierFor } = await setup()

    await expect(feeTierFor('BTC-USD')).resolves.toEqual({
      maker: '0',
      taker: '0.0003',
    })
    await expect(feeTierFor('SHOP-USD')).resolves.toEqual({
      maker: '0',
      taker: '0.00012',
    })
    expect(calls).toEqual([
      { market: 'BTC-USD', apiKey: CREDENTIALS.apiKey },
      { market: 'SHOP-USD', apiKey: CREDENTIALS.apiKey },
    ])
  })

  it('reports the BTC-USD rate on the account and reuses it for a minute', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const calls = stubFetch({ body: venueBody(ACCOUNT_FEES) })
    const { provider } = await setup()

    const first = await provider.getAccount({ address: ADDRESS })
    const second = await provider.getAccount({ address: ADDRESS })
    vi.advanceTimersByTime(60_000)
    const third = await provider.getAccount({ address: ADDRESS })

    expect(first.feeTier).toEqual({ maker: '0', taker: '0.0003' })
    expect(second.feeTier).toEqual(first.feeTier)
    expect(third.feeTier).toEqual(first.feeTier)
    expect(calls.map(({ market }) => market)).toEqual(['BTC-USD', 'BTC-USD'])
  })

  it('reads the BTC-USD rate as the default whatever the market order', async () => {
    const calls = stubFetch(
      {
        body: venueBody([
          feeRow('ETH-USD', '0', '0.00025'),
          feeRow('SHOP-USD', '0', '0.00012'),
          feeRow('BTC-USD', '0', '0.0003'),
        ]),
      },
      { markets: [{ ...SHOP, feeGroup: undefined }, ETH, BTC] }
    )
    const { provider } = await setup()

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toMatchObject({ feeTier: { maker: '0', taker: '0.0003' } })
    expect(calls.map(({ market }) => market)).toEqual(['BTC-USD'])
  })

  it('falls back to the public rate at once when Extended throttles the read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const calls = stubFetch({
      status: 429,
      body: '',
      headers: { 'Retry-After': '20' },
    })
    const { feeTierFor } = await setup()

    await expect(feeTierFor('BTC-USD')).resolves.toEqual({
      maker: '0',
      taker: '0.00035',
    })
    expect(calls).toHaveLength(1)
  })

  it('uses the public rate without credentials and sends no private request', async () => {
    const calls = stubFetch({ body: venueBody(ACCOUNT_FEES) })
    const { provider, feeTierFor } = await setup(null)

    await expect(feeTierFor('SHOP-USD')).resolves.toEqual({
      maker: '0',
      taker: '0.00015',
    })
    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toMatchObject({ feeTier: { maker: '0', taker: '0.00035' } })
    expect(calls).toEqual([])
  })

  it.each([
    { reason: 'a failed read', fees: { status: 500, body: '' } },
    {
      reason: 'a missing row',
      fees: { body: venueBody([feeRow('SHOP-USD', '0', '0.00012')]) },
    },
    {
      reason: 'a malformed rate',
      fees: { body: venueBody([feeRow('ETH-USD', '0', 'n/a')]) },
    },
  ])('uses the public rate of the market after $reason', async ({ fees }) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    stubFetch(fees, { markets: [ETH, SHOP] })
    const { provider, feeTierFor } = await setup()

    await expect(feeTierFor('ETH-USD')).resolves.toEqual({
      maker: '0',
      taker: '0.00035',
    })
    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toMatchObject({ feeTier: { maker: '0', taker: '0.00035' } })
    expect(warn).toHaveBeenCalled()
  })

  it('uses the public group rate when the read fails for an RWA market', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    stubFetch({ status: 500, body: '' })
    const { feeTierFor } = await setup()

    await expect(feeTierFor('SHOP-USD')).resolves.toEqual({
      maker: '0',
      taker: '0.00015',
    })
  })

  it('keeps the API key and uses the public rate when the fee read is refused', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    stubFetch({ status: 401, body: '' })
    const { store, feeTierFor } = await setup()

    await expect(feeTierFor('BTC-USD')).resolves.toEqual({
      maker: '0',
      taker: '0.00035',
    })
    await expect(store.get(ADDRESS)).resolves.toEqual(CREDENTIALS)
  })

  it.each([
    { reason: 'an unknown market', marketId: 'XYZ-USD', markets: [SHOP, BTC] },
    {
      reason: 'a delisted market',
      marketId: 'ETH-USD',
      markets: [SHOP, BTC, { ...ETH, isDelisted: true }],
    },
  ])('reads the account rate of $reason and falls back to the default perps rate', async ({
    marketId,
    markets,
  }) => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const calls = stubFetch({ body: venueBody(ACCOUNT_FEES) }, { markets })
    const { feeTierFor } = await setup()

    await expect(feeTierFor(marketId)).resolves.toEqual({
      maker: '0',
      taker: '0.00035',
    })
    expect(calls).toEqual([{ market: marketId, apiKey: CREDENTIALS.apiKey }])
  })

  it('syncs the markets before it maps the positions of a new client', async () => {
    stubFetch({ body: venueBody(ACCOUNT_FEES) }, { positions: [OPEN_POSITION] })
    const { provider } = await setup()

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toHaveLength(1)
  })

  it('keeps the public rate fallback for a minute after a failed read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const calls = stubFetch({ status: 503, body: '' })
    const { feeTierFor } = await setup()

    await feeTierFor('BTC-USD')
    await expect(feeTierFor('BTC-USD')).resolves.toEqual({
      maker: '0',
      taker: '0.00035',
    })
    expect(calls).toHaveLength(1)
  })

  it('falls back to the public rate when the read does not answer in time', async () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    stubFetch(
      (init) =>
        new Promise<Response>((_, reject) => {
          init?.signal?.addEventListener('abort', () =>
            reject(init.signal?.reason)
          )
        })
    )
    const { feeTierFor } = await setup()

    const feeTier = feeTierFor('BTC-USD')
    await vi.advanceTimersByTimeAsync(3_000)

    await expect(feeTier).resolves.toEqual({ maker: '0', taker: '0.00035' })
  })

  it('uses the public perps rate on the account without a BTC-USD rate', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const calls = stubFetch({
      body: venueBody([feeRow('SHOP-USD', '0', '0.00012')]),
    })
    const { provider } = await setup()

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toMatchObject({ feeTier: { maker: '0', taker: '0.00035' } })
    expect(calls.map(({ market }) => market)).toEqual(['BTC-USD'])
  })

  it('keeps the API key on the account when only the fee read is refused', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    stubFetch({ status: 401, body: '' })
    const { provider, store } = await setup()

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toMatchObject({
      config: { apiKeyRegistered: true },
      feeTier: { maker: '0', taker: '0.00035' },
    })
    await expect(store.get(ADDRESS)).resolves.toEqual(CREDENTIALS)
  })

  it('removes the API key when Extended refuses it on the positions read', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    stubFetch({ status: 401, body: '' }, { positionsStatus: 401 })
    const { provider, store } = await setup()

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toMatchObject({
      balances: [],
      positions: [],
      feeTier: { maker: '0', taker: '0.00035' },
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })

  it('rejects when the caller aborts during the fee read', async () => {
    const controller = new AbortController()
    stubFetch(() => {
      controller.abort()
      throw controller.signal.reason
    })
    const { provider, store } = await setup()

    await expect(
      provider.getFeeTierForMarket?.(
        {
          address: ADDRESS,
          market: { marketId: 'BTC-USD', categoryId: 'extended' },
        },
        { signal: controller.signal }
      )
    ).rejects.toMatchObject({ name: 'AbortError' })
    await expect(store.get(ADDRESS)).resolves.not.toBeNull()
  })

  it('keeps the public rate error when the read fails and no rate is published', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const metadata = structuredClone(PROVIDER_METADATA)
    assert(metadata.rules)
    metadata.rules.fees.schedule.tiers = []
    stubFetch({ status: 500, body: '' }, { metadata })
    const { feeTierFor } = await setup()

    await expect(feeTierFor('BTC-USD')).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: 'No public base fee tier for extended perps markets.',
    })
  })
})
