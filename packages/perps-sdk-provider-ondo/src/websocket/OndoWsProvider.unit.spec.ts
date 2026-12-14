import {
  createMemoryStorage,
  createPerpsClient,
  isDecimalString,
  type StorageAdapter,
  WS_CHANNEL_TEARDOWN_LINGER_MS,
  WS_FRAME_ENRICHMENT_TIMEOUT_MS,
  WS_MARKETS_CONTEXT_INTERVAL_MS,
} from '@lifi/perps-sdk'
import {
  OrderStatus,
  PerpsErrorCode,
  PositionMarginAdjustment,
  SigningMethod,
} from '@lifi/perps-types'
import type { Address } from 'viem'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ONDO_RULES } from '../../test/fixtures.js'
import {
  DEFAULT_ONDO_API_URL,
  DEFAULT_ONDO_WS_URL,
  ONDO_PROVIDER_KEY,
} from '../constants.js'
import { OndoApiError, OndoSessionExpiredError } from '../utils/index.js'
import { OndoWsProvider, ondoWsProvider } from './OndoWsProvider.js'

// The market registry fetches `${apiUrl}/markets` over HTTP — served by the
// global fetch stub installed in beforeEach below.
const marketsFetchMock = vi.fn()

const TEST_ADDR = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef' as Address
const OTHER_ADDR = '0xcafecafecafecafecafecafecafecafecafecafe' as Address

const SESSION_KEY = `lifi-perps-ondo-session:api.ondoperps.xyz:${TEST_ADDR}`

const validToken = (jwt = 'jwt-abc') => ({
  identifier: TEST_ADDR,
  authType: 'siwe',
  accountId: 'acct-1',
  issuedAtSecs: Math.floor(Date.now() / 1000) - 60,
  expirationSecs: Math.floor(Date.now() / 1000) + 3600,
  token: jwt,
})

/** Storage pre-seeded with a valid production session for TEST_ADDR. */
const seededStorage = (): StorageAdapter => {
  const storage = createMemoryStorage()
  void storage.set(SESSION_KEY, JSON.stringify(validToken()))
  return storage
}

const OTHER_SESSION_KEY = `lifi-perps-ondo-session:api.ondoperps.xyz:${OTHER_ADDR}`

/** Storage seeded with distinct sessions for TEST_ADDR and OTHER_ADDR. */
const seededBothStorage = (): StorageAdapter => {
  const storage = createMemoryStorage()
  void storage.set(SESSION_KEY, JSON.stringify(validToken('jwt-a')))
  void storage.set(OTHER_SESSION_KEY, JSON.stringify(validToken('jwt-b')))
  return storage
}

// Minimal valid Ondo WS payloads matching the wire types.
const RAW_ORDER = {
  orderId: 'ord-1',
  side: 'buy',
  price: '227.50',
  size: '10.00',
  market: 'AAPL-USD.P',
  filledSize: '0.00',
  lastFillSize: '0.00',
  filledCost: '0.00',
  fee: '0.00',
  status: 'open',
  createdAt: '2025-03-05T14:30:00Z',
  type: 'limit',
  timeInForce: 'GTC',
}

const RAW_TRIGGER_ORDER = {
  ...RAW_ORDER,
  orderId: 'ord-2',
  type: 'stopMarket',
  status: 'untriggered',
  stopOrderType: 'stopLoss',
  triggerPrice: '220.00',
}

const RAW_FILL = {
  id: 'fill-1',
  orderId: 'ord-1',
  market: 'AAPL-USD.P',
  price: '227.50',
  size: '5.00',
  side: 'buy',
  filledCost: '1137.50',
  fee: '0.50',
  feeRebate: '0.10',
  time: '2025-03-05T14:30:00Z',
  isMaker: true,
  direction: 'openLong',
  pnl: '0',
}

const RAW_POSITION = {
  market: 'AAPL-USD.P',
  direction: 'long',
  netQuantity: '10.00',
  averageEntryPrice: '225.00',
  usedMargin: '1125.00',
  unrealizedPnl: '25.00',
  markPrice: '227.50',
  liquidationPrice: '180.00',
  bankruptcyPrice: '170.00',
  maintenanceMargin: '112.50',
  notionalValue: '2275.00',
  leverage: '2.0',
  netFundingSinceNeutral: '-1.23',
  returnOnEquity: '0.022',
}

describe('OndoWsProvider', () => {
  const ONDO_MARKETS = [
    {
      providerId: 'ondo',
      id: 'AAPL-USD.P',
      categoryId: 'ondo',
      baseAsset: {
        providerId: 'ondo',
        id: 'AAPL',
        displaySymbol: 'AAPL',
        logoURI: 'https://cdn.test/aapl.svg',
      },
      quoteAsset: {
        providerId: 'ondo',
        id: 'USD',
        displaySymbol: 'USD',
        logoURI: '',
      },
      positionMarginAdjustment: PositionMarginAdjustment.NONE,
    },
    {
      providerId: 'ondo',
      id: 'NVDA-USD.P',
      categoryId: 'ondo',
      baseAsset: {
        providerId: 'ondo',
        id: 'NVDA',
        displaySymbol: 'NVDA',
        logoURI: '',
      },
      quoteAsset: {
        providerId: 'ondo',
        id: 'USD',
        displaySymbol: 'USD',
        logoURI: '',
      },
      positionMarginAdjustment: PositionMarginAdjustment.NONE,
    },
  ]

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      async (input: RequestInfo | URL): Promise<Response> => {
        const url = input.toString()
        if (!url.includes('/markets')) {
          throw new Error(`Unexpected fetch: ${url}`)
        }
        const result = await marketsFetchMock()
        return result instanceof Response
          ? result
          : new Response(JSON.stringify(result), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
      }
    )
    marketsFetchMock.mockReset()
    marketsFetchMock.mockResolvedValue({ markets: ONDO_MARKETS })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  // Fresh client per provider: the market registry is cached per
  // (client, provider) pair, so a shared client would leak registry state
  // across tests.
  const freshClient = () =>
    createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })

  const makeProvider = (storage: StorageAdapter = seededStorage()) =>
    new OndoWsProvider(
      // Non-resolvable URL — we never open the socket in these tests.
      'ws://127.0.0.1:1',
      'ondo',
      { storage },
      freshClient()
    )

  /** Stub the underlying socket so subscribes send inline and capture frames. */
  const stubSocket = (p: OndoWsProvider) => {
    Reflect.get(p, 'rws').close()
    const send = vi.fn((raw: string) => {
      if (JSON.parse(raw).op === 'login') {
        queueMicrotask(() =>
          feed(p, { type: 'loggedIn', msg: 'Login successful' })
        )
      }
    })
    ;(p as any).rws.ready = vi.fn().mockResolvedValue(undefined)
    ;(p as any).rws.getStatus = () => 'connected'
    ;(p as any).rws.send = send
    ;(p as any).rws.reconnect = vi.fn()
    return send
  }

  /**
   * As {@link stubSocket}, but reporting a socket that is still connecting:
   * `registerSub` records without sending and the open replay is the sole
   * sender.
   */
  const stubConnectingSocket = (p: OndoWsProvider) => {
    const send = stubSocket(p)
    ;(p as any).rws.getStatus = () => 'reconnecting'
    return send
  }

  /** Inject a listener directly, bypassing the subscribe WS path. */
  const inject = (p: OndoWsProvider, key: string, fn: (e: any) => void) => {
    ;(p as any).channels.set(key, { listeners: new Map([[fn, 1]]) })
  }

  const feed = (p: OndoWsProvider, frame: unknown) =>
    (p as any).handleMessage(JSON.stringify(frame))

  it('uses the backend base tier for a streamed quote', async () => {
    marketsFetchMock.mockResolvedValue({
      markets: [{ ...ONDO_MARKETS[0], maxLeverage: 10 }],
    })
    vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
      const path = new URL(input.toString()).pathname
      if (path.endsWith('/providers')) {
        return new Response(
          JSON.stringify({
            providers: [
              {
                key: 'ondo',
                name: 'Ondo',
                logoURI: '',
                signingMethod: SigningMethod.HMAC,
                active: true,
                setup: [],
                actions: [],
                categories: [],
                supportedIntervals: [],
                fundingHistoryRanges: [],
                rules: ONDO_RULES,
              },
            ],
          })
        )
      }
      if (path.endsWith('/marketsContext')) {
        return new Response(
          JSON.stringify({
            prices: [
              { provider: 'ondo', marketId: 'AAPL-USD.P', markPrice: '200' },
            ],
          })
        )
      }
      return new Response(JSON.stringify(await marketsFetchMock()))
    })
    const provider = makeProvider(createMemoryStorage())
    stubSocket(provider)
    const listener = vi.fn()
    try {
      await provider.subscribeQuote(
        { type: 'perps', symbol: 'AAPL', side: 'buy', size: '1000' },
        listener
      )
      feed(provider, {
        type: 'update',
        channel: 'depthBooksPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            bids: [],
            asks: [['200', '10']],
            time: '2026-01-01T00:00:00Z',
          },
        ],
      })
      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({ feeUsd: '0.5' })
      )
    } finally {
      provider.close()
    }
  })

  describe('venue authentication rejection', () => {
    const rejection = {
      type: 'error',
      msg: 'error parsing jwt: token signature is invalid: signing method HS256 is invalid',
    }

    it('rejects the initial login without an error callback and preserves a newer session', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      send.mockImplementation(() => {})
      const onError = vi.fn()
      const opening = p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const result = expect(opening).rejects.toMatchObject({
        code: PerpsErrorCode.Unauthorized,
      })
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
        )
      )
      await storage.set(SESSION_KEY, JSON.stringify(validToken('jwt-new')))
      feed(p, rejection)
      await result
      expect(onError).not.toHaveBeenCalled()
      expect(JSON.parse((await storage.get(SESSION_KEY)) ?? '{}').token).toBe(
        'jwt-new'
      )
      p.close()
    })

    it('stops all registered private channels without changing public socket status', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      const errors = [vi.fn(), vi.fn(), vi.fn()]
      const data = vi.fn()
      const status = vi.fn()
      const release = await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        data,
        status,
        errors[0]
      )
      await p.subscribe(
        { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
        data,
        undefined,
        errors[1]
      )
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        data,
        undefined,
        errors[2]
      )
      const publicData = vi.fn()
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'orderbook', dex: 'ondo', marketId: 'AAPL-USD.P' },
        publicData,
        undefined,
        publicError
      )
      feed(p, rejection)
      feed(p, rejection)
      await vi.waitFor(() => expect(errors[0]).toHaveBeenCalledTimes(1))
      for (const listener of errors) {
        expect(listener).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
        )
      }
      await vi.waitFor(async () =>
        expect(await storage.get(SESSION_KEY)).toBeNull()
      )
      feed(p, { type: 'update', channel: 'ordersPerps', data: [RAW_ORDER] })
      expect(data).not.toHaveBeenCalled()
      feed(p, {
        type: 'update',
        channel: 'depthBooksPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            bids: [],
            asks: [],
            time: '2026-01-01T00:00:00Z',
          },
        ],
      })
      expect(publicData).toHaveBeenCalledTimes(1)
      expect(publicError).not.toHaveBeenCalled()
      expect(status.mock.calls).toEqual([['connected']])
      send.mockClear()
      const replay = Reflect.get(p, 'replaySubs').bind(p)
      await replay()
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw).channel)).toEqual([
        'depthBooksPerps',
      ])
      await storage.set(SESSION_KEY, JSON.stringify(validToken('jwt-new')))
      const restored = vi.fn()
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        restored
      )
      release()
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })
      expect(restored).toHaveBeenCalledTimes(1)
      expect(data).not.toHaveBeenCalled()
      p.close()
    })

    it.each([
      'account already has too many connections',
      'already logged in on this connection',
    ])('does not evict a session for the connection error "%s"', async (msg) => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      send.mockImplementation((raw: string) => {
        if (JSON.parse(raw).op === 'login') {
          queueMicrotask(() => feed(p, { type: 'error', msg }))
        }
      })
      const onError = vi.fn()
      await expect(
        p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn(),
          undefined,
          onError
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.ThirdPartyError })
      expect(await storage.get(SESSION_KEY)).not.toBeNull()
      expect(onError).not.toHaveBeenCalled()
      p.close()
    })

    it('rejects a login without an acknowledgement as a timeout and keeps the session', async () => {
      vi.useFakeTimers()
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      send.mockImplementation(() => {})
      const onError = vi.fn()
      const opening = p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
        )
      )
      expect((p as any).loginAttempt).toBeDefined()
      const result = expect(opening).rejects.toMatchObject({
        code: PerpsErrorCode.TimeoutError,
      })
      await vi.advanceTimersByTimeAsync(10_000)
      await result
      expect(onError).not.toHaveBeenCalled()
      expect((p as any).rws.reconnect).toHaveBeenCalledTimes(1)
      expect((p as any).wireSubs.size).toBe(0)
      expect(await storage.get(SESSION_KEY)).not.toBeNull()
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      feed(p, { type: 'loggedIn', msg: 'Login successful' })
      feed(p, rejection)
      expect(log).toHaveBeenCalledTimes(1)
      expect(await storage.get(SESSION_KEY)).not.toBeNull()
      log.mockRestore()
      p.close()
    })

    it('stops the acknowledgement timer once the venue accepts the login', async () => {
      vi.useFakeTimers()
      const storage = seededStorage()
      const p = makeProvider(storage)
      stubSocket(p)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      await vi.advanceTimersByTimeAsync(10_000)
      expect(onError).not.toHaveBeenCalled()
      expect((p as any).rws.reconnect).not.toHaveBeenCalled()
      expect((p as any).wireSubs.has('positionsPerps')).toBe(true)
      p.close()
    })

    it('ignores a jwt rejection frame without a pending login', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      stubSocket(p)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderbook', dex: 'ondo', marketId: 'AAPL-USD.P' },
        vi.fn(),
        undefined,
        onError
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      feed(p, rejection)
      expect(log).toHaveBeenCalledTimes(1)
      expect(onError).not.toHaveBeenCalled()
      expect(await storage.get(SESSION_KEY)).not.toBeNull()
      log.mockRestore()
      p.close()
    })

    it('delivers a login rejection after registration on a connecting socket', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubConnectingSocket(p)
      send.mockImplementation(() => {})
      const onError = vi.fn()
      const release = await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const replay = Reflect.get(p, 'replaySubs').call(p)
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
        )
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      feed(p, rejection)
      await replay
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
      )
      release()
      feed(p, rejection)
      expect(onError).toHaveBeenCalledTimes(1)
      log.mockRestore()
      p.close()
    })

    it('keeps missing sessions on the initial SetupRequired route', async () => {
      const p = makeProvider(createMemoryStorage())
      stubSocket(p)
      const onError = vi.fn()
      await expect(
        p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn(),
          undefined,
          onError
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
      expect(onError).not.toHaveBeenCalled()
      p.close()
    })
  })
  it('defaults to the production Ondo WS endpoint', () => {
    expect(DEFAULT_ONDO_WS_URL).toBe('wss://api.ondoperps.xyz/ws')
  })

  it('keeps the connection alive with Ondo-framed pings', () => {
    const p = makeProvider()
    expect((p as any).rws.pingPayload).toBe('{"op":"ping"}')
    p.close()
  })

  it('emits a single empty snapshot for spotBalances and holds the wire', async () => {
    const p = makeProvider()
    const send = stubSocket(p)
    const listener = vi.fn()

    await p.subscribe(
      { channel: 'spotBalances', dex: 'ondo', address: TEST_ADDR },
      listener
    )

    expect(listener).toHaveBeenCalledTimes(1)
    expect(listener).toHaveBeenCalledWith({ channel: 'spotBalances', data: [] })
    expect(send).not.toHaveBeenCalled()
    p.close()
  })

  describe('public market channels', () => {
    it('subscribes to depthBooksPerps for the market and unsubscribes on teardown', async () => {
      vi.useFakeTimers()
      const p = makeProvider()
      const send = stubSocket(p)

      const unsubscribe = await p.subscribe(
        { channel: 'orderbook', dex: 'ondo', marketId: 'AAPL-USD.P' },
        vi.fn()
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          op: 'subscribe',
          channel: 'depthBooksPerps',
          markets: ['AAPL-USD.P'],
        })
      )

      unsubscribe()
      // Teardown lingers briefly so a quick resubscribe reuses the channel.
      await vi.advanceTimersByTimeAsync(300)
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          op: 'unsubscribe',
          channel: 'depthBooksPerps',
          markets: ['AAPL-USD.P'],
        })
      )
      p.close()
    })

    it('subscribes with no stored session — public channels need no token', async () => {
      const p = makeProvider(createMemoryStorage())
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderbook', dex: 'ondo', marketId: 'AAPL-USD.P' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          op: 'subscribe',
          channel: 'depthBooksPerps',
          markets: ['AAPL-USD.P'],
        })
      )
      p.close()
    })

    it('subscribes to tradesPerps for the market', async () => {
      const p = makeProvider()
      const send = stubSocket(p)
      await p.subscribe(
        { channel: 'trades', dex: 'ondo', marketId: 'NVDA-USD.P' },
        vi.fn()
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          op: 'subscribe',
          channel: 'tradesPerps',
          markets: ['NVDA-USD.P'],
        })
      )
      p.close()
    })

    it('maps tradesPerps updates onto the generic trades event', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:AAPL-USD.P', listener)

      feed(p, {
        type: 'update',
        channel: 'tradesPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            price: '227.50',
            size: '5.00',
            cost: '1137.50',
            aggressor_side: 'buy',
            time: '2025-03-05T14:30:00Z',
            id: '70a37d8f',
          },
        ],
      })

      expect(listener).toHaveBeenCalledWith({
        channel: 'trades',
        data: [
          {
            provider: 'ondo',
            marketId: 'AAPL-USD.P',
            price: '227.50',
            size: '5.00',
            timestamp: Date.parse('2025-03-05T14:30:00Z'),
            side: 'buy',
            id: '70a37d8f',
          },
        ],
      })
      p.close()
    })

    it('demuxes multi-market trade batches to their own subscriptions', () => {
      const p = makeProvider()
      const aapl = vi.fn()
      const nvda = vi.fn()
      inject(p, 'trades:AAPL-USD.P', aapl)
      inject(p, 'trades:NVDA-USD.P', nvda)

      feed(p, {
        type: 'update',
        channel: 'tradesPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            price: '227.50',
            size: '5.00',
            cost: '1137.50',
            aggressor_side: 'buy',
            time: '2025-03-05T14:30:00Z',
            id: 't-1',
          },
          {
            market: 'NVDA-USD.P',
            price: '900.00',
            size: '1.00',
            cost: '900.00',
            aggressor_side: 'sell',
            time: '2025-03-05T14:30:01Z',
            id: 't-2',
          },
        ],
      })

      expect(aapl).toHaveBeenCalledOnce()
      expect(aapl.mock.calls[0][0].data[0].id).toBe('t-1')
      expect(nvda).toHaveBeenCalledOnce()
      expect(nvda.mock.calls[0][0].data[0].side).toBe('sell')
      p.close()
    })

    it('maps depthBooksPerps snapshots onto the orderbook event, bids high→low and asks low→high', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:AAPL-USD.P', listener)

      feed(p, {
        type: 'update',
        channel: 'depthBooksPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            time: '2025-03-05T14:30:00Z',
            // Deliberately unsorted with single- and multi-digit integers so
            // a lexical sort would misorder ('9' vs '100').
            asks: [
              ['101', '4'],
              ['9.5', '5'],
              ['100.5', '6'],
            ],
            bids: [
              ['100', '1'],
              ['9', '2'],
              ['99.5', '3'],
            ],
          },
        ],
      })

      expect(listener).toHaveBeenCalledOnce()
      const book = listener.mock.calls[0][0]
      expect(book.channel).toBe('orderbook')
      expect(book.data.provider).toBe('ondo')
      expect(book.data.marketId).toBe('AAPL-USD.P')
      expect(book.data.timestamp).toBe(Date.parse('2025-03-05T14:30:00Z'))
      expect(book.data.bids).toEqual([
        { price: '100', size: '1' },
        { price: '99.5', size: '3' },
        { price: '9', size: '2' },
      ])
      expect(book.data.asks).toEqual([
        { price: '9.5', size: '5' },
        { price: '100.5', size: '6' },
        { price: '101', size: '4' },
      ])
      p.close()
    })

    it('skips a level with an invalid price or size', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:AAPL-USD.P', listener)

      feed(p, {
        type: 'update',
        channel: 'depthBooksPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            time: '2025-03-05T14:30:00Z',
            asks: [
              ['101', '4'],
              ['abc', '5'],
            ],
            bids: [
              ['100', '1'],
              ['99', 'NaN'],
            ],
          },
        ],
      })

      const book = listener.mock.calls[0][0]
      expect(book.data.bids).toEqual([{ price: '100', size: '1' }])
      expect(book.data.asks).toEqual([{ price: '101', size: '4' }])
      p.close()
    })

    it('replaces the book from each snapshot instead of merging deltas', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:AAPL-USD.P', listener)

      const snapshot = (bids: string[][], asks: string[][]) =>
        feed(p, {
          type: 'update',
          channel: 'depthBooksPerps',
          data: [
            { market: 'AAPL-USD.P', time: '2025-03-05T14:30:00Z', bids, asks },
          ],
        })

      snapshot([['100', '1']], [['101', '2']])
      snapshot([['99', '3']], [])

      const book = listener.mock.calls[1][0]
      expect(book.data.bids).toEqual([{ price: '99', size: '3' }])
      expect(book.data.asks).toEqual([])
      p.close()
    })
  })

  describe('candles', () => {
    it('maps the SDK interval onto an Ondo kline resolution on subscribe', async () => {
      const p = makeProvider()
      const send = stubSocket(p)
      await p.subscribe(
        {
          channel: 'candle',
          dex: 'ondo',
          marketId: 'AAPL-USD.P',
          interval: '1h',
        },
        vi.fn()
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          op: 'subscribe',
          channel: 'kLinePerps',
          markets: ['AAPL-USD.P'],
          resolution: '1H',
        })
      )
      p.close()
    })

    it('rejects OHLCV intervals Ondo does not offer', async () => {
      const p = makeProvider()
      await expect(
        p.subscribe(
          {
            channel: 'candle',
            dex: 'ondo',
            marketId: 'AAPL-USD.P',
            interval: '3m',
          },
          vi.fn()
        )
      ).rejects.toThrow(/does not support OHLCV interval/)
      p.close()
    })

    it('rejects availableToTrade which Ondo does not expose', async () => {
      const p = makeProvider()
      await expect(
        p.subscribe(
          {
            channel: 'availableToTrade',
            dex: 'ondo',
            address: '0x1234567890123456789012345678901234567890',
            marketId: 'AAPL-USD.P',
          },
          vi.fn()
        )
      ).rejects.toThrow(/does not support channel: availableToTrade/)
      p.close()
    })

    it('maps kline updates onto the candle event, recovering the interval from the bar span', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:AAPL-USD.P:1m', listener)

      // The kline frame carries no resolution field — only the interval
      // start/end. e − s = 60s identifies the 1m subscription. The emitted
      // candle time is the bucket-open `s`, not the per-update `t`.
      feed(p, {
        type: 'update',
        channel: 'kLinePerps',
        data: {
          m: 'AAPL-USD.P',
          t: 1709648375,
          s: 1709648340,
          e: 1709648400,
          o: 226.8,
          h: 228.1,
          l: 226.5,
          c: 227.5,
          v: 12345.67,
          x: false,
        },
      })

      expect(listener).toHaveBeenCalledWith({
        channel: 'candle',
        data: {
          t: 1709648340 * 1000,
          o: '226.8',
          h: '228.1',
          l: '226.5',
          c: '227.5',
          v: '12345.67',
        },
      })
      p.close()
    })

    it.each([
      ['a sub-micro', 1e-7, '0.0000001'],
      ['a 1e21', 1e21, '1000000000000000000000'],
    ])('spells %s kline figure without an exponent', (_label, figure, decimal) => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:AAPL-USD.P:1m', listener)

      feed(p, {
        type: 'update',
        channel: 'kLinePerps',
        data: {
          m: 'AAPL-USD.P',
          t: 1709648375,
          s: 1709648340,
          e: 1709648400,
          o: figure,
          h: figure,
          l: figure,
          c: figure,
          v: figure,
          x: false,
        },
      })

      const { data } = listener.mock.calls[0][0]
      expect(data).toEqual({
        t: 1709648340 * 1000,
        o: decimal,
        h: decimal,
        l: decimal,
        c: decimal,
        v: decimal,
      })
      for (const value of [data.o, data.h, data.l, data.c, data.v]) {
        expect(isDecimalString(value)).toBe(true)
      }
      p.close()
    })

    it('logs and drops a kline frame with a missing figure instead of emitting it', () => {
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:AAPL-USD.P:1m', listener)

      feed(p, {
        type: 'update',
        channel: 'kLinePerps',
        data: {
          m: 'AAPL-USD.P',
          t: 1709648375,
          s: 1709648340,
          e: 1709648400,
          h: 228.1,
          l: 226.5,
          c: 227.5,
          v: 12345.67,
          x: false,
        },
      })

      expect(listener).not.toHaveBeenCalled()
      expect(errorLog).toHaveBeenCalledWith(
        '[ondo:ws] message handler threw',
        expect.objectContaining({ code: PerpsErrorCode.ValidationError })
      )
      errorLog.mockRestore()
      p.close()
    })

    it('keys consecutive updates within one bucket to the same bucket-open time so the forming candle updates in place', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:AAPL-USD.P:15m', listener)

      const bucketStart = 1709648100
      const bucketEnd = bucketStart + 900
      const frame = (t: number, c: number) => ({
        type: 'update' as const,
        channel: 'kLinePerps' as const,
        data: {
          m: 'AAPL-USD.P',
          t,
          s: bucketStart,
          e: bucketEnd,
          o: 226.8,
          h: 228.1,
          l: 226.5,
          c,
          v: 12345.67,
          x: false,
        },
      })

      feed(p, frame(bucketStart + 1, 227.0))
      feed(p, frame(bucketStart + 2, 227.5))

      const [first, second] = listener.mock.calls.map(([e]) => e.data.t)
      expect(first).toBe(bucketStart * 1000)
      expect(second).toBe(bucketStart * 1000)
      // Widget keys candles by Math.floor(t / 1000); an unchanged key across a
      // bucket's lifetime is what makes the merge update rather than append.
      expect(Math.floor(first / 1000)).toBe(Math.floor(second / 1000))
    })
  })

  describe('markets context', () => {
    it('fans marketsContext out to markPricesPerps and fundingRatesPerps with no market filter', async () => {
      const p = makeProvider()
      const send = stubSocket(p)
      await p.subscribe({ channel: 'marketsContext', dex: 'ondo' }, vi.fn())
      expect(send.mock.calls).toEqual([
        [JSON.stringify({ op: 'subscribe', channel: 'markPricesPerps' })],
        [JSON.stringify({ op: 'subscribe', channel: 'fundingRatesPerps' })],
      ])
      p.close()
    })

    const markFrame = (market: string, markPrice: string) => ({
      type: 'update',
      channel: 'markPricesPerps',
      data: [{ market, markPrice }],
    })

    const lastContext = (listener: ReturnType<typeof vi.fn>, market: string) =>
      listener.mock.calls.at(-1)?.[0].data[market]

    it('delivers one marketsContext event per gap and the newest frame when the gap ends', () => {
      vi.useFakeTimers()
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'marketsContext', listener)

      feed(p, markFrame('AAPL-USD.P', '227.50'))
      expect(listener).toHaveBeenCalledTimes(1)
      const first = lastContext(listener, 'AAPL-USD.P')

      feed(p, markFrame('AAPL-USD.P', '227.60'))
      feed(p, markFrame('AAPL-USD.P', '227.70'))
      vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS - 1)
      expect(listener).toHaveBeenCalledTimes(1)

      vi.advanceTimersByTime(1)
      expect(listener).toHaveBeenCalledTimes(2)
      expect(lastContext(listener, 'AAPL-USD.P').markPrice).toBe('227.70')
      // The delivered snapshot is its own object: later frames do not touch it.
      expect(first.markPrice).toBe('227.50')
      p.close()
    })

    it('emits the aggregated context record on mark price updates, with no midPrice', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'marketsContext', listener)

      feed(p, {
        type: 'update',
        channel: 'markPricesPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            markPrice: '227.50',
            oraclePrice: '227.47',
          },
          {
            market: 'NVDA-USD.P',
            markPrice: '900.00',
            oraclePrice: '899.95',
          },
        ],
      })

      expect(listener.mock.calls.at(-1)?.[0]).toStrictEqual({
        channel: 'marketsContext',
        data: {
          'AAPL-USD.P': {
            provider: 'ondo',
            marketId: 'AAPL-USD.P',
            markPrice: '227.50',
            oraclePrice: '227.47',
          },
          'NVDA-USD.P': {
            provider: 'ondo',
            marketId: 'NVDA-USD.P',
            markPrice: '900.00',
            oraclePrice: '899.95',
          },
        },
      })
      p.close()
    })

    it('reports no oracle price for a mark price frame that carries none', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'marketsContext', listener)

      feed(p, {
        type: 'update',
        channel: 'markPricesPerps',
        data: [{ market: 'AAPL-USD.P', markPrice: '227.50' }],
      })

      const context = listener.mock.calls.at(-1)?.[0].data['AAPL-USD.P']
      expect(context.markPrice).toBe('227.50')
      expect(context.oraclePrice).toBeUndefined()
      p.close()
    })

    it('drops a known oracle price when a later frame omits it', () => {
      vi.useFakeTimers()
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'marketsContext', listener)

      feed(p, {
        type: 'update',
        channel: 'markPricesPerps',
        data: [
          { market: 'AAPL-USD.P', markPrice: '227.50', oraclePrice: '227.47' },
        ],
      })
      // Every frame carries a mark price, so a frame is a complete statement of
      // the venue's prices, not a patch. An absent oracle price means the venue
      // publishes none now; holding the earlier one would emit a stale price.
      feed(p, {
        type: 'update',
        channel: 'markPricesPerps',
        data: [{ market: 'AAPL-USD.P', markPrice: '228.00' }],
      })
      vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS)

      const context = listener.mock.calls.at(-1)?.[0].data['AAPL-USD.P']
      expect(context.markPrice).toBe('228.00')
      expect(context.oraclePrice).toBeUndefined()
      p.close()
    })

    it('merges funding rates into the context once the mark price is known', () => {
      vi.useFakeTimers()
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'marketsContext', listener)
      const lastContext = () => {
        const event = listener.mock.lastCall?.[0]
        expect(event).toBeDefined()
        return event.data['AAPL-USD.P']
      }

      // Funding arriving before any mark price must not fabricate a context
      // entry without prices…
      feed(p, {
        type: 'update',
        channel: 'fundingRatesPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            rate: '0.0000125',
            intervalEnds: '2025-03-05T15:00:00Z',
            premiums: [],
          },
        ],
      })
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'marketsContext',
        data: {},
      })

      // …but must surface on the entry as soon as the mark price lands.
      feed(p, {
        type: 'update',
        channel: 'markPricesPerps',
        data: [{ market: 'AAPL-USD.P', markPrice: '227.50' }],
      })
      vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS)
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'marketsContext',
        data: {
          'AAPL-USD.P': {
            provider: 'ondo',
            marketId: 'AAPL-USD.P',
            markPrice: '227.50',
            funding: {
              rate: '0.0000125',
              nextFundingTime: Date.parse('2025-03-05T15:00:00Z'),
            },
          },
        },
      })
      expect('midPrice' in lastContext()).toBe(false)

      // A later funding frame merges into the known context, and a later mark
      // frame rebuilds it; neither path adds the key.
      feed(p, {
        type: 'update',
        channel: 'fundingRatesPerps',
        data: [
          {
            market: 'AAPL-USD.P',
            rate: '0.0000150',
            intervalEnds: '2025-03-05T16:00:00Z',
            premiums: [],
          },
        ],
      })
      vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS)
      const merged = lastContext()
      expect(merged.funding.rate).toBe('0.0000150')
      expect('midPrice' in merged).toBe(false)

      feed(p, {
        type: 'update',
        channel: 'markPricesPerps',
        data: [{ market: 'AAPL-USD.P', markPrice: '227.60' }],
      })
      vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS)
      const remarked = lastContext()
      expect(remarked.markPrice).toBe('227.60')
      expect(remarked.funding.rate).toBe('0.0000150')
      expect('midPrice' in remarked).toBe(false)
      p.close()
    })

    it('replays exactly the two marketContext frames on open and unsubscribes both on teardown', async () => {
      vi.useFakeTimers()
      const p = makeProvider()
      const send = stubConnectingSocket(p)
      // The open replay and the socket status are private; the spec drives both.
      const internals = p as unknown as {
        replaySubs: () => Promise<void>
        rws: { getStatus: () => string }
      }
      const unsubscribe = await p.subscribe(
        { channel: 'marketContext', dex: 'ondo', marketId: 'AAPL-USD.P' },
        vi.fn()
      )
      expect(send).not.toHaveBeenCalled()

      await internals.replaySubs()
      expect(send.mock.calls).toEqual([
        [
          JSON.stringify({
            op: 'subscribe',
            channel: 'markPricesPerps',
            markets: ['AAPL-USD.P'],
          }),
        ],
        [
          JSON.stringify({
            op: 'subscribe',
            channel: 'fundingRatesPerps',
            markets: ['AAPL-USD.P'],
          }),
        ],
      ])

      send.mockClear()
      internals.rws.getStatus = () => 'connected'
      unsubscribe()
      await vi.advanceTimersByTimeAsync(300)
      expect(send.mock.calls).toEqual([
        [
          JSON.stringify({
            op: 'unsubscribe',
            channel: 'markPricesPerps',
            markets: ['AAPL-USD.P'],
          }),
        ],
        [
          JSON.stringify({
            op: 'unsubscribe',
            channel: 'fundingRatesPerps',
            markets: ['AAPL-USD.P'],
          }),
        ],
      ])
      p.close()
    })

    it('subscribes marketContext with a market filter and emits the single context', async () => {
      const p = makeProvider()
      const send = stubSocket(p)
      const listener = vi.fn()
      await p.subscribe(
        { channel: 'marketContext', dex: 'ondo', marketId: 'AAPL-USD.P' },
        listener
      )
      expect(send.mock.calls).toEqual([
        [
          JSON.stringify({
            op: 'subscribe',
            channel: 'markPricesPerps',
            markets: ['AAPL-USD.P'],
          }),
        ],
        [
          JSON.stringify({
            op: 'subscribe',
            channel: 'fundingRatesPerps',
            markets: ['AAPL-USD.P'],
          }),
        ],
      ])

      feed(p, {
        type: 'update',
        channel: 'markPricesPerps',
        data: [
          { market: 'AAPL-USD.P', markPrice: '227.50', oraclePrice: '227.47' },
        ],
      })
      expect(listener.mock.calls.at(-1)?.[0]).toStrictEqual({
        channel: 'marketContext',
        data: {
          provider: 'ondo',
          marketId: 'AAPL-USD.P',
          markPrice: '227.50',
          oraclePrice: '227.47',
        },
      })
      p.close()
    })

    it('stamps the instance provider key on marketsContext and marketContext emits', () => {
      const p = new OndoWsProvider(
        'ws://127.0.0.1:1',
        'ondo-testnet',
        { storage: seededStorage() },
        freshClient()
      )
      const allListener = vi.fn()
      const oneListener = vi.fn()
      inject(p, 'marketsContext', allListener)
      inject(p, 'marketContext:AAPL-USD.P', oneListener)

      feed(p, markFrame('AAPL-USD.P', '227.50'))
      expect(lastContext(allListener, 'AAPL-USD.P').provider).toBe(
        'ondo-testnet'
      )
      expect(oneListener.mock.calls.at(-1)?.[0].data.provider).toBe(
        'ondo-testnet'
      )
      p.close()
    })
  })

  describe('authenticated channels', () => {
    it('logs in with the stored session JWT before the first private subscribe', async () => {
      const p = makeProvider()
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      expect(send.mock.calls[0][0]).toBe(
        JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
      )
      expect(send.mock.calls[1][0]).toBe(
        JSON.stringify({ op: 'subscribe', channel: 'ordersPerps' })
      )
      p.close()
    })

    it('logs in only once per connection across private channels', async () => {
      const p = makeProvider()
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      const logins = send.mock.calls.filter((c) =>
        String(c[0]).includes('"op":"login"')
      )
      expect(logins).toHaveLength(1)
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ op: 'subscribe', channel: 'positionsPerps' })
      )
      p.close()
    })

    it('logs in again after the socket drops and reconnects', async () => {
      const p = makeProvider()
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      // Simulate a socket drop: the venue forgets the login with the
      // connection, so the next subscribe send must re-authenticate.
      for (const fn of (p as any).rws.listeners.close) {
        fn(1006, 'dropped')
      }
      await p.subscribe(
        { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      const logins = send.mock.calls.filter((c) =>
        String(c[0]).includes('"op":"login"')
      )
      expect(logins).toHaveLength(2)
      p.close()
    })

    it('throws SetupRequired when no session token is stored', async () => {
      const p = makeProvider(createMemoryStorage())
      stubSocket(p)

      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SetupRequired,
        message: expect.stringMatching(/No Ondo session/),
      })
      p.close()
    })

    it('rejects an account subscribe with no session while the socket is still connecting, leaving nothing to replay', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const p = makeProvider(createMemoryStorage())
      const send = stubConnectingSocket(p)

      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow(/session/i)

      expect((p as any).wireSubs.size).toBe(0)
      expect((p as any).accountAddress).toBeUndefined()

      // The open replay has no entry to retry, so nothing fails forever.
      await (p as any).replaySubs()
      expect(send).not.toHaveBeenCalled()
      expect(errSpy).not.toHaveBeenCalled()
      errSpy.mockRestore()
      p.close()
    })

    it('registers the account wire sub while connecting when a session exists, and sends it on the open replay', async () => {
      const p = makeProvider()
      const send = stubConnectingSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )

      expect(send).not.toHaveBeenCalled()
      expect([...(p as any).wireSubs.keys()]).toEqual(['ordersPerps'])

      await (p as any).replaySubs()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ op: 'subscribe', channel: 'ordersPerps' })
      )
      p.close()
    })

    it('reports a session lost before the open replay through the error callback and keeps public channels', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      const rws = Reflect.get(p, 'rws')
      const wireSubs: Map<string, unknown> = Reflect.get(p, 'wireSubs')
      const replay = Reflect.get(p, 'replaySubs').bind(p)
      const data = vi.fn()
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        data,
        undefined,
        onError
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'orderbook', dex: 'ondo', marketId: 'BTC-PERP' },
        vi.fn(),
        undefined,
        publicError
      )
      expect([...wireSubs.keys()]).toEqual([
        'ordersPerps',
        'depthBooksPerps:BTC-PERP',
      ])

      // The session goes away while the sub is registered, and the drop that
      // triggers the replay clears the connection's login.
      await storage.remove(SESSION_KEY)
      for (const fn of rws.listeners.close) {
        fn(1006, 'dropped')
      }
      send.mockClear()

      await replay()

      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          code: PerpsErrorCode.SetupRequired,
          message: expect.stringMatching(/No Ondo session/),
        })
      )
      expect(publicError).not.toHaveBeenCalled()
      expect(errSpy).not.toHaveBeenCalled()
      const ops = send.mock.calls.map(([raw]) => JSON.parse(raw))
      expect(ops).not.toContainEqual(expect.objectContaining({ op: 'login' }))
      expect(ops).toContainEqual({
        op: 'subscribe',
        channel: 'depthBooksPerps',
        markets: ['BTC-PERP'],
      })
      expect(ops).not.toContainEqual({
        op: 'subscribe',
        channel: 'ordersPerps',
      })
      expect([...wireSubs.keys()]).toEqual(['depthBooksPerps:BTC-PERP'])
      expect(rws.reconnect).not.toHaveBeenCalled()
      feed(p, { type: 'update', channel: 'ordersPerps', data: [RAW_ORDER] })
      expect(data).not.toHaveBeenCalled()

      send.mockClear()
      await replay()
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        { op: 'subscribe', channel: 'depthBooksPerps', markets: ['BTC-PERP'] },
      ])
      expect(onError).toHaveBeenCalledTimes(1)

      await storage.set(SESSION_KEY, JSON.stringify(validToken('jwt-new')))
      send.mockClear()
      const restored = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        restored
      )
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        { op: 'login', args: { token: 'jwt-new' } },
        { op: 'subscribe', channel: 'ordersPerps' },
      ])
      feed(p, { type: 'update', channel: 'ordersPerps', data: [RAW_ORDER] })
      expect(restored).toHaveBeenCalledTimes(1)
      expect(data).not.toHaveBeenCalled()
      errSpy.mockRestore()
      p.close()
    })

    it('rejects a second authenticated address on the same connection', async () => {
      // Both addresses hold a session, so the one-address guard — not the
      // session guard ahead of it — is what rejects the second subscribe.
      const p = makeProvider(seededBothStorage())
      stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      await expect(
        p.subscribe(
          { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
          vi.fn()
        )
      ).rejects.toThrow(/address/i)
      p.close()
    })

    it('rebinds to a new address after the previous one unsubscribes to zero, logging in afresh', async () => {
      const p = makeProvider(seededBothStorage())
      const send = stubSocket(p)

      const unsubscribeA = await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      // Release all of A's authenticated channels (unsubscribe-to-zero).
      unsubscribeA()

      // B must reclaim the binding A released (still lingering in the base's
      // teardown window), cycle the connection, and log in cleanly — not throw
      // the one-address guard.
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
        vi.fn()
      )

      expect((p as any).rws.reconnect).toHaveBeenCalledTimes(1)
      const logins = send.mock.calls
        .map((c) => String(c[0]))
        .filter((c) => c.includes('"op":"login"'))
      expect(logins).toEqual([
        JSON.stringify({ op: 'login', args: { token: 'jwt-a' } }),
        JSON.stringify({ op: 'login', args: { token: 'jwt-b' } }),
      ])
      p.close()
    })

    it('clears the address binding on a socket drop so a different address binds afterwards', async () => {
      const p = makeProvider(seededBothStorage())
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      expect((p as any).accountAddress).toBe(TEST_ADDR.toLowerCase())

      // The venue forgets the login with the connection, so the binding must
      // reset on close — not just loginPromise.
      for (const fn of (p as any).rws.listeners.close) {
        fn(1006, 'dropped')
      }
      expect((p as any).accountAddress).toBeUndefined()

      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
        vi.fn()
      )
      expect((p as any).accountAddress).toBe(OTHER_ADDR.toLowerCase())
      const lastLogin = send.mock.calls
        .map((c) => String(c[0]))
        .filter((c) => c.includes('"op":"login"'))
        .at(-1)
      expect(lastLogin).toBe(
        JSON.stringify({ op: 'login', args: { token: 'jwt-b' } })
      )
      p.close()
    })

    it('rolls back the address binding when the login fails', async () => {
      // No stored session for TEST_ADDR → the login throws.
      const p = makeProvider(createMemoryStorage())
      stubSocket(p)

      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow(/session/i)

      // A failed login must not leave the connection bound to TEST_ADDR.
      expect((p as any).accountAddress).toBeUndefined()
      p.close()
    })

    it('does not cycle the connection when the session is lost between the open guard and the login', async () => {
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      const rws = Reflect.get(p, 'rws')
      const wireSubs: Map<string, unknown> = Reflect.get(p, 'wireSubs')
      // The registry sync runs between the session guard and the login op.
      marketsFetchMock.mockImplementationOnce(async () => {
        await storage.remove(SESSION_KEY)
        return { markets: ONDO_MARKETS }
      })

      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })

      expect(send).not.toHaveBeenCalled()
      expect(rws.reconnect).not.toHaveBeenCalled()
      expect(Reflect.get(p, 'accountAddress')).toBeUndefined()
      expect(Reflect.get(p, 'authBindingRefs')).toBe(0)
      expect(wireSubs.size).toBe(0)
      p.close()
    })

    it('cycles the connection when the last private channel releases while the replay login awaits its acknowledgement', async () => {
      vi.useFakeTimers()
      const p = makeProvider()
      const send = stubSocket(p)
      const rws = Reflect.get(p, 'rws')
      const unsubscribe = await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      for (const fn of rws.listeners.close) {
        fn(1006, 'dropped')
      }
      // The venue answers no login on this connection until the test feeds it.
      send.mockImplementation(() => {})
      send.mockClear()

      const replay = Reflect.get(p, 'replaySubs').call(p)
      await vi.waitFor(() =>
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'login', args: { token: 'jwt-abc' } })
        )
      )
      unsubscribe()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS)

      expect(rws.reconnect).toHaveBeenCalledTimes(1)
      expect(Reflect.get(p, 'wireSubs').size).toBe(0)
      feed(p, { type: 'loggedIn', msg: 'Login successful' })
      await replay
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        { op: 'login', args: { token: 'jwt-abc' } },
        { op: 'unsubscribe', channel: 'ordersPerps' },
      ])
      p.close()
    })

    it('maps order updates and retains terminal rows and ids', async () => {
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        listener
      )
      feed(p, {
        type: 'update',
        channel: 'ordersPerps',
        data: [
          RAW_ORDER,
          RAW_TRIGGER_ORDER,
          { ...RAW_ORDER, orderId: 'ord-3', status: 'canceled' },
        ],
      })

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('orderUpdates')
      expect(event.data.orders).toHaveLength(3)
      expect(event.data.orders[0]).toMatchObject({
        orderId: 'ord-1',
        price: '227.50',
        originalSize: '10.00',
        remainingSize: '10',
      })
      expect(event.data.orders[0].market.baseAsset.displaySymbol).toBe('AAPL')
      expect(event.data.orders[1].orderId).toBe('ord-2')
      expect(event.data.orders[2]).toMatchObject({
        orderId: 'ord-3',
        status: OrderStatus.CANCELLED,
      })
      expect(event.data.terminated).toEqual(['ord-3'])
      p.close()
    })

    it('carries both sizes of a partially filled ordersPerps order', async () => {
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await p.subscribe(
        { channel: 'orderUpdates', dex: 'ondo', address: TEST_ADDR },
        listener
      )
      feed(p, {
        type: 'update',
        channel: 'ordersPerps',
        data: [{ ...RAW_ORDER, filledSize: '4.00', status: 'open' }],
      })

      const event = listener.mock.calls[0][0]
      expect(event.data.orders[0]).toMatchObject({
        orderId: 'ord-1',
        originalSize: '10.00',
        remainingSize: '6',
        filledSize: '4.00',
        status: OrderStatus.PARTIALLY_FILLED,
      })
      p.close()
    })

    it('maps fillsPerps updates onto the generic fills event', async () => {
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await p.subscribe(
        { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
        listener
      )
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('fills')
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({
        id: 'fill-1',
        orderId: 'ord-1',
        size: '5.00',
        price: '227.50',
        // fee netted against Ondo's rebate
        fee: { amount: '0.4', asset: 'USD' },
      })
      expect(event.data[0].market.id).toBe('AAPL-USD.P')
      p.close()
    })

    it('gives a live closing fill the ROE at the current leverage of its market', async () => {
      const leverageUrls: string[] = []
      vi.stubGlobal(
        'fetch',
        async (input: RequestInfo | URL): Promise<Response> => {
          const url = input.toString()
          if (url.includes('/markets')) {
            return Response.json({ markets: ONDO_MARKETS })
          }
          if (url.includes('/v1/perps/leverage')) {
            leverageUrls.push(url)
            return Response.json({
              success: true,
              result: [{ market: 'AAPL-USD.P', leverage: '9' }],
            })
          }
          throw new Error(`Unexpected fetch: ${url}`)
        }
      )
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await p.subscribe(
        { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
        listener
      )
      feed(p, {
        type: 'update',
        channel: 'fillsPerps',
        data: [
          {
            ...RAW_FILL,
            id: 'fill-2',
            side: 'sell',
            direction: 'closeLong',
            pnl: '12.5',
          },
          RAW_FILL,
        ],
      })

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const [closing, opening] = listener.mock.calls[0][0].data
      expect(closing).toMatchObject({
        id: 'fill-2',
        closedSize: '5.00',
        entryPrice: '225',
        returnOnEquity: '10',
      })
      expect(opening).not.toHaveProperty('returnOnEquity')
      expect(leverageUrls).toEqual([
        'https://api.ondoperps.xyz/v1/perps/leverage',
      ])
      p.close()
    })

    describe('fills frame with a leverage read', () => {
      const CLOSING_FILL = {
        ...RAW_FILL,
        id: 'fill-2',
        side: 'sell',
        direction: 'closeLong',
        pnl: '12.5',
      }
      const stubLeverageFetch = (
        leverage: (init: RequestInit | undefined) => Promise<Response>
      ) =>
        vi.stubGlobal(
          'fetch',
          async (
            input: RequestInfo | URL,
            init?: RequestInit
          ): Promise<Response> => {
            const url = input.toString()
            if (url.includes('/markets')) {
              return Response.json({ markets: ONDO_MARKETS })
            }
            if (url.includes('/v1/perps/leverage')) {
              return leverage(init)
            }
            throw new Error(`Unexpected fetch: ${url}`)
          }
        )
      const leverageResponse = () =>
        Response.json({
          success: true,
          result: [{ market: 'AAPL-USD.P', leverage: '9' }],
        })

      it('emits frames in arrival order while a leverage read is pending', async () => {
        let release!: () => void
        const pending = new Promise<void>((resolve) => {
          release = resolve
        })
        stubLeverageFetch(async () => {
          await pending
          return leverageResponse()
        })
        const p = makeProvider()
        stubSocket(p)
        const listener = vi.fn()
        await p.subscribe(
          { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
          listener
        )

        feed(p, { type: 'update', channel: 'fillsPerps', data: [CLOSING_FILL] })
        feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
        await new Promise<void>((resolve) => setTimeout(resolve, 0))
        expect(listener).not.toHaveBeenCalled()

        release()
        await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2))
        expect(listener.mock.calls.map(([event]) => event.data[0].id)).toEqual([
          'fill-2',
          'fill-1',
        ])
        expect(listener.mock.calls[0][0].data[0].returnOnEquity).toBe('10')
        p.close()
      })

      it('emits the closing fill without ROE when the session read fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const storageError = new Error('storage unavailable')
        stubLeverageFetch(async () => leverageResponse())
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)
        const listener = vi.fn()
        await p.subscribe(
          { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
          listener
        )
        vi.spyOn(storage, 'get').mockRejectedValue(storageError)

        feed(p, { type: 'update', channel: 'fillsPerps', data: [CLOSING_FILL] })

        await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
        const [closing] = listener.mock.calls[0][0].data
        expect(closing).toMatchObject({ id: 'fill-2', entryPrice: '225' })
        expect(closing).not.toHaveProperty('returnOnEquity')
        expect(warn).toHaveBeenCalledWith(
          '[ondo:ws] fill leverage read failed; the frame emits without it',
          storageError
        )
        p.close()
      })

      it('emits the closing fill without ROE when the leverage read exceeds the timeout', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        stubLeverageFetch(
          (init) =>
            new Promise<Response>((_resolve, reject) => {
              const signal = init?.signal
              signal?.addEventListener('abort', () => reject(signal.reason))
            })
        )
        const p = makeProvider()
        stubSocket(p)
        const listener = vi.fn()
        await p.subscribe(
          { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
          listener
        )
        vi.useFakeTimers()

        feed(p, { type: 'update', channel: 'fillsPerps', data: [CLOSING_FILL] })
        await vi.advanceTimersByTimeAsync(WS_FRAME_ENRICHMENT_TIMEOUT_MS - 1)
        expect(listener).not.toHaveBeenCalled()
        await vi.advanceTimersByTimeAsync(1)

        expect(listener).toHaveBeenCalledOnce()
        const [closing] = listener.mock.calls[0][0].data
        expect(closing).toMatchObject({ id: 'fill-2', closedSize: '5.00' })
        expect(closing).not.toHaveProperty('returnOnEquity')
        expect(warn).toHaveBeenCalledWith(
          '[ondo:ws] fill leverage read failed; the frame emits without it',
          expect.objectContaining({ name: 'TimeoutError' })
        )
        p.close()
      })
    })

    it('emits positionsPerps updates as a full open-position snapshot, dropping neutral rows', async () => {
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        listener
      )
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [
          RAW_POSITION,
          {
            ...RAW_POSITION,
            market: 'NVDA-USD.P',
            direction: 'neutral',
            netQuantity: '0',
          },
        ],
      })

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('positions')
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({
        size: '10',
        entryPrice: '225.00',
        markPrice: '227.50',
        positionValue: '2275',
        returnOnEquity: '2.2',
        effectiveLeverage: '2.02',
        liquidationDistance: '20.88',
      })
      expect(event.data[0].market.id).toBe('AAPL-USD.P')
      p.close()
    })
  })

  describe('positions with a bad row', () => {
    it('skips a positionsPerps row with an invalid netQuantity and keeps the rest', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        listener
      )
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [
          RAW_POSITION,
          {
            ...RAW_POSITION,
            market: 'NVDA-USD.P',
            netQuantity: 'ws-bad-quantity',
          },
        ],
      })

      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0].market.id).toBe('AAPL-USD.P')
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "[ondo] skipping position row on market 'NVDA-USD.P': `netQuantity` is not a valid decimal: 'ws-bad-quantity'"
        )
      )
      warn.mockRestore()
      p.close()
    })
  })

  describe('accountSummary (venue balance, re-read on positions and fills)', () => {
    const BALANCE = {
      walletBalance: '1000',
      realizedPnl: '0',
      unrealizedPnl: '50',
      marginBalance: '1050',
      usedMargin: '200',
      availableMargin: '850',
      withdrawableMargin: '850',
      maintenanceMarginRequirement: '0',
      totalMaintenanceMargin: '0',
      marginRatio: '0',
      leverage: '1',
      underLiquidation: false,
      totalFundingPayments: '0',
      totalTradingFees: '0',
      totalPnL: '0',
    }

    // Serve `/markets` (registry) and `/v1/perps/balance` (summary seed); the
    // balance result is mutable so a fills-driven refresh can observe a change.
    const stubFetch = (balance: () => unknown) => {
      vi.stubGlobal(
        'fetch',
        async (input: RequestInfo | URL): Promise<Response> => {
          const url = input.toString()
          const body = url.includes('/markets')
            ? { markets: ONDO_MARKETS }
            : url.includes('/v1/perps/balance')
              ? { success: true, result: balance() }
              : undefined
          if (body === undefined) {
            throw new Error(`Unexpected fetch: ${url}`)
          }
          return new Response(JSON.stringify(body), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
        }
      )
    }

    const subscribeSummary = async (p: OndoWsProvider, listener: () => void) =>
      p.subscribe(
        { channel: 'accountSummary', dex: 'ondo', address: TEST_ADDR },
        listener
      )

    it('removes both summary wires after a venue login rejection', async () => {
      stubFetch(() => BALANCE)
      const p = makeProvider()
      const send = stubSocket(p)
      const listener = vi.fn()
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'accountSummary', dex: 'ondo', address: TEST_ADDR },
        listener,
        undefined,
        onError
      )
      listener.mockClear()
      feed(p, {
        type: 'error',
        msg: 'error parsing jwt: token signature is invalid: signing method HS256 is invalid',
      })
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
      )
      expect(listener).not.toHaveBeenCalled()
      send.mockClear()
      await Reflect.get(p, 'replaySubs').call(p)
      expect(send).not.toHaveBeenCalled()
      p.close()
    })

    it('reports a session lost before the open replay to the summary and positions listeners', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      stubFetch(() => BALANCE)
      const storage = seededStorage()
      const p = makeProvider(storage)
      const send = stubSocket(p)
      const rws = Reflect.get(p, 'rws')
      const wireSubs: Map<string, unknown> = Reflect.get(p, 'wireSubs')
      const summaryError = vi.fn()
      const positionsError = vi.fn()
      await p.subscribe(
        { channel: 'accountSummary', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        summaryError
      )
      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn(),
        undefined,
        positionsError
      )
      expect([...wireSubs.keys()]).toEqual(['positionsPerps', 'fillsPerps'])

      await storage.remove(SESSION_KEY)
      for (const fn of rws.listeners.close) {
        fn(1006, 'dropped')
      }
      send.mockClear()
      await Reflect.get(p, 'replaySubs').call(p)

      expect(summaryError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.SetupRequired })
      )
      expect(positionsError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.SetupRequired })
      )
      expect(errSpy).not.toHaveBeenCalled()
      expect(wireSubs.size).toBe(0)
      expect(rws.reconnect).not.toHaveBeenCalled()
      send.mockClear()
      await Reflect.get(p, 'replaySubs').call(p)
      expect(send).not.toHaveBeenCalled()
      errSpy.mockRestore()
      p.close()
    })

    it('seeds from the REST balance and emits an initial summary', async () => {
      stubFetch(() => BALANCE)
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)

      expect(listener).toHaveBeenCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '1050',
          availableMargin: '850',
          marginUsed: '200',
          unrealizedPnl: '50',
        },
      })
      p.close()
    })

    it('re-reads the venue balance on a positionsPerps frame', async () => {
      let balance = BALANCE
      stubFetch(() => balance)
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)
      balance = {
        ...BALANCE,
        unrealizedPnl: '25',
        marginBalance: '1025',
        usedMargin: '1125',
        availableMargin: '-100',
      }
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })

      await vi.waitFor(() =>
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1025',
            availableMargin: '-100',
            marginUsed: '1125',
            unrealizedPnl: '25',
          },
        })
      )
      p.close()
    })

    it('re-reads the venue balance on a fillsPerps frame', async () => {
      let balance = BALANCE
      stubFetch(() => balance)
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)
      balance = {
        ...BALANCE,
        walletBalance: '1500',
        marginBalance: '1550',
        availableMargin: '1350',
      }
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })

      await vi.waitFor(() =>
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1550',
            availableMargin: '1350',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })
      )
      p.close()
    })

    /**
     * As {@link stubFetch}, but each `/v1/perps/balance` read takes the next
     * scripted result and resolves after its own delay, so a later read can
     * overtake an earlier one. The last entry serves every further read.
     */
    const stubBalanceQueue = (
      reads: { delayMs: number; balance: unknown; authToken?: string }[]
    ) => {
      let calls = 0
      vi.stubGlobal(
        'fetch',
        async (
          input: RequestInfo | URL,
          init?: RequestInit
        ): Promise<Response> => {
          const url = input.toString()
          const json = (body: unknown) =>
            new Response(JSON.stringify(body), {
              status: 200,
              headers: { 'Content-Type': 'application/json' },
            })
          if (url.includes('/markets')) {
            return json({ markets: ONDO_MARKETS })
          }
          if (!url.includes('/v1/perps/balance')) {
            throw new Error(`Unexpected fetch: ${url}`)
          }
          const read = reads[Math.min(calls, reads.length - 1)]
          calls += 1
          if (
            read.authToken !== undefined &&
            new Headers(init?.headers).get('Authorization') !==
              `Bearer ${read.authToken}`
          ) {
            throw new Error('Balance request used the wrong wallet session')
          }
          await new Promise((resolve) => setTimeout(resolve, read.delayMs))
          return json({ success: true, result: read.balance })
        }
      )
      return () => calls
    }

    it.each([
      'registry',
      'balance',
    ])('keeps a pending summary bound when the last wire expires during %s', async (stage) => {
      vi.useFakeTimers()
      stubFetch(() => BALANCE)
      const immediateFetch = fetch
      let finishRead!: (response: Response) => void
      const pending = new Promise<Response>((resolve) => {
        finishRead = resolve
      })
      let marketReads = 0
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString()
        if (
          (url.includes('/markets') &&
            ++marketReads === 2 &&
            stage === 'registry') ||
          (url.includes('/v1/perps/balance') && stage === 'balance')
        ) {
          return pending
        }
        return immediateFetch(input, init)
      })
      const p = makeProvider(seededBothStorage())
      const send = stubSocket(p)
      try {
        const releasePositions = await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
        releasePositions()
        const listener = vi.fn()
        const opening = subscribeSummary(p, listener)
        await vi.advanceTimersByTimeAsync(300)
        finishRead(
          Response.json(
            stage === 'registry'
              ? { markets: ONDO_MARKETS }
              : { success: true, result: BALANCE }
          )
        )
        const releaseSummary = await opening
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'subscribe', channel: 'fillsPerps' })
        )
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1050',
            availableMargin: '850',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })
        releaseSummary()
        await vi.advanceTimersByTimeAsync(300)
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'unsubscribe', channel: 'fillsPerps' })
        )
        const replacement = vi.fn()
        await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
          replacement
        )
        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        expect(replacement).toHaveBeenCalledWith({
          channel: 'positions',
          data: [expect.objectContaining({ size: '10', entryPrice: '225.00' })],
        })
      } finally {
        p.close()
      }
    })

    it('preserves a live sibling when the opening that first bound the wallet fails', async () => {
      stubFetch(() => BALANCE)
      vi.useFakeTimers()
      const immediateFetch = fetch
      let failBalance!: (response: Response) => void
      const pending = new Promise<Response>((resolve) => {
        failBalance = resolve
      })
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
        input.toString().includes('/v1/perps/balance')
          ? pending
          : immediateFetch(input, init)
      )
      const p = makeProvider(seededBothStorage())
      stubSocket(p)
      try {
        const opening = subscribeSummary(p, vi.fn())
        const rejected = expect(opening).rejects.toThrow()
        const fills = vi.fn()
        const releaseFills = await p.subscribe(
          { channel: 'fills', dex: 'ondo', address: TEST_ADDR },
          fills
        )
        failBalance(
          Response.json(
            { success: false, message: 'balance unavailable' },
            { status: 500 }
          )
        )
        await rejected
        feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
        await vi.waitFor(() =>
          expect(fills).toHaveBeenCalledWith({
            channel: 'fills',
            data: [expect.objectContaining({ id: 'fill-1', size: '5.00' })],
          })
        )
        releaseFills()
        await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
          vi.fn()
        )
      } finally {
        p.close()
      }
    })

    it.each([
      'registry',
      'balance',
      'second wire',
    ])('releases a failed summary acquisition at %s and lets another wallet stream', async (stage) => {
      vi.useFakeTimers()
      stubFetch(() => BALANCE)
      const immediateFetch = fetch
      let fail = true
      vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString()
        if (fail && stage === 'registry' && url.includes('/markets')) {
          return Promise.resolve(
            Response.json(
              { code: 1, message: 'markets unavailable' },
              { status: 400 }
            )
          )
        }
        if (fail && stage === 'balance' && url.includes('/v1/perps/balance')) {
          return Promise.resolve(
            Response.json(
              { success: false, message: 'balance unavailable' },
              { status: 500 }
            )
          )
        }
        return immediateFetch(input, init)
      })
      const p = makeProvider(seededBothStorage())
      const send = stubSocket(p)
      send.mockImplementation((raw: string) => {
        const frame = JSON.parse(raw)
        if (frame.op === 'login') {
          queueMicrotask(() =>
            feed(p, { type: 'loggedIn', msg: 'Login successful' })
          )
        }
        if (
          fail &&
          stage === 'second wire' &&
          frame.op === 'subscribe' &&
          frame.channel === 'fillsPerps'
        ) {
          throw new Error('wire send failed')
        }
      })
      try {
        await expect(subscribeSummary(p, vi.fn())).rejects.toThrow()
        if (stage === 'second wire') {
          expect(send).toHaveBeenCalledWith(
            JSON.stringify({ op: 'unsubscribe', channel: 'positionsPerps' })
          )
        }
        fail = false
        send.mockClear()
        const listener = vi.fn()
        const release = await p.subscribe(
          { channel: 'accountSummary', dex: 'ondo', address: OTHER_ADDR },
          listener
        )
        expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
          { op: 'login', args: { token: 'jwt-b' } },
          { op: 'subscribe', channel: 'positionsPerps' },
          { op: 'subscribe', channel: 'fillsPerps' },
        ])
        expect(listener).toHaveBeenCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1050',
            availableMargin: '850',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })
        release()
        await vi.advanceTimersByTimeAsync(300)
        expect(
          send.mock.calls.slice(-2).map(([raw]) => JSON.parse(raw))
        ).toEqual([
          { op: 'unsubscribe', channel: 'positionsPerps' },
          { op: 'unsubscribe', channel: 'fillsPerps' },
        ])
      } finally {
        p.close()
      }
    })

    it('coalesces same-tick fills and positions frames into one balance read', async () => {
      const MOVED = {
        ...BALANCE,
        walletBalance: '1500',
        marginBalance: '1550',
        usedMargin: '300',
        availableMargin: '1250',
      }
      const reads = stubBalanceQueue([
        { delayMs: 0, balance: BALANCE },
        { delayMs: 0, balance: MOVED },
      ])
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })

      await vi.waitFor(() =>
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '1550',
            availableMargin: '1250',
            marginUsed: '300',
            unrealizedPnl: '50',
          },
        })
      )
      expect(reads()).toBe(2)
      p.close()
    })

    it('keeps the newest balance when an earlier read resolves last', async () => {
      const STALE = {
        ...BALANCE,
        marginBalance: '1025',
        availableMargin: '825',
      }
      const FRESH = {
        ...BALANCE,
        marginBalance: '1200',
        availableMargin: '1000',
      }
      const reads = stubBalanceQueue([
        { delayMs: 0, balance: BALANCE },
        { delayMs: 100, balance: STALE },
        { delayMs: 0, balance: FRESH },
      ])
      const p = makeProvider()
      stubSocket(p)
      const listener = vi.fn()

      await subscribeSummary(p, listener)
      feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
      // Let the slow fills-driven read start — but not finish — before the
      // positions frame lands, so the two reads genuinely overlap.
      await vi.waitFor(() => expect(reads()).toBe(2), { interval: 1 })
      feed(p, {
        type: 'update',
        channel: 'positionsPerps',
        data: [RAW_POSITION],
      })
      await new Promise((resolve) => setTimeout(resolve, 400))

      expect(reads()).toBe(3)
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '1200',
          availableMargin: '1000',
          marginUsed: '200',
          unrealizedPnl: '50',
        },
      })
      p.close()
    })

    it.each([
      { address: OTHER_ADDR, authToken: 'jwt-b', teardownMs: 0 },
      { address: TEST_ADDR, authToken: 'jwt-a', teardownMs: 300 },
    ])('discards an old refresh after resubscribing for $address', async ({
      address,
      authToken,
      teardownMs,
    }) => {
      vi.useFakeTimers()
      stubBalanceQueue([
        { delayMs: 0, balance: BALANCE, authToken: 'jwt-a' },
        {
          delayMs: 1000,
          balance: {
            ...BALANCE,
            marginBalance: '1025',
            availableMargin: '825',
          },
          authToken: 'jwt-a',
        },
        {
          delayMs: 0,
          balance: {
            ...BALANCE,
            marginBalance: '2200',
            availableMargin: '2000',
          },
          authToken,
        },
        {
          delayMs: 0,
          balance: {
            ...BALANCE,
            marginBalance: '2300',
            availableMargin: '2100',
          },
          authToken,
        },
      ])
      const p = makeProvider(seededBothStorage())
      p.close()
      stubSocket(p)
      const oldListener = vi.fn()
      const listener = vi.fn()

      try {
        const opening = subscribeSummary(p, oldListener)
        await vi.advanceTimersByTimeAsync(0)
        const unsubscribe = await opening
        feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
        await vi.advanceTimersByTimeAsync(0)
        unsubscribe()
        await vi.advanceTimersByTimeAsync(teardownMs)

        const reopening = p.subscribe(
          { channel: 'accountSummary', dex: 'ondo', address },
          listener
        )
        await vi.advanceTimersByTimeAsync(0)
        await reopening
        await vi.advanceTimersByTimeAsync(1000)

        expect(listener.mock.calls).toEqual([
          [
            {
              channel: 'accountSummary',
              data: {
                portfolioValue: '2200',
                availableMargin: '2000',
                marginUsed: '200',
                unrealizedPnl: '50',
              },
            },
          ],
        ])
        expect(oldListener).toHaveBeenCalledTimes(1)

        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '2300',
            availableMargin: '2100',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })
      } finally {
        p.close()
      }
    })

    it.each([
      { address: OTHER_ADDR, authToken: 'jwt-b' },
      { address: TEST_ADDR, authToken: 'jwt-a' },
    ])('discards an old seed after close and resubscribe for $address', async ({
      address,
      authToken,
    }) => {
      vi.useFakeTimers()
      stubBalanceQueue([
        { delayMs: 1000, balance: BALANCE, authToken: 'jwt-a' },
        {
          delayMs: 0,
          balance: {
            ...BALANCE,
            marginBalance: '2200',
            availableMargin: '2000',
          },
          authToken,
        },
        {
          delayMs: 0,
          balance: {
            ...BALANCE,
            marginBalance: '2300',
            availableMargin: '2100',
          },
          authToken,
        },
      ])
      const p = makeProvider(seededBothStorage())
      p.close()
      const send = stubSocket(p)
      const oldListener = vi.fn()
      const listener = vi.fn()

      try {
        const opening = subscribeSummary(p, oldListener)
        await vi.advanceTimersByTimeAsync(0)
        p.close()

        const reopening = p.subscribe(
          { channel: 'accountSummary', dex: 'ondo', address },
          listener
        )
        await vi.advanceTimersByTimeAsync(0)
        const unsubscribe = await reopening
        await vi.advanceTimersByTimeAsync(1000)
        await opening

        expect(listener.mock.calls).toEqual([
          [
            {
              channel: 'accountSummary',
              data: {
                portfolioValue: '2200',
                availableMargin: '2000',
                marginUsed: '200',
                unrealizedPnl: '50',
              },
            },
          ],
        ])
        expect(oldListener).not.toHaveBeenCalled()

        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '2300',
            availableMargin: '2100',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })

        unsubscribe()
        await vi.advanceTimersByTimeAsync(300)
        send.mockClear()
        await p.subscribe(
          {
            channel: 'positions',
            dex: 'ondo',
            address: address === TEST_ADDR ? OTHER_ADDR : TEST_ADDR,
          },
          vi.fn()
        )
        expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
          {
            op: 'login',
            args: { token: address === TEST_ADDR ? 'jwt-b' : 'jwt-a' },
          },
          { op: 'subscribe', channel: 'positionsPerps' },
        ])
      } finally {
        p.close()
      }
    })

    it.each([
      'success',
      'rejection',
    ] as const)('keeps replacement wires owned when an old login settles with %s', async (outcome) => {
      vi.useFakeTimers()
      const stored = seededBothStorage()
      let reads = 0
      let resolveLogin!: (token: string | null) => void
      let rejectLogin!: (error: Error) => void
      const loginRead = new Promise<string | null>((resolve, reject) => {
        resolveLogin = resolve
        rejectLogin = reject
      })
      const storage: StorageAdapter = {
        ...stored,
        get: (key) => {
          if (key === SESSION_KEY && ++reads === 3) {
            return loginRead
          }
          return stored.get(key)
        },
      }
      let balance = BALANCE
      stubFetch(() => balance)
      const p = makeProvider(storage)
      p.close()
      const send = stubSocket(p)
      const listener = vi.fn()

      try {
        const opening = subscribeSummary(p, vi.fn())
        const settled = opening.then(
          () => 'success',
          () => 'rejection'
        )
        await vi.advanceTimersByTimeAsync(0)
        expect(reads).toBe(3)
        p.close()

        balance = {
          ...BALANCE,
          marginBalance: '2200',
          availableMargin: '2000',
        }
        const unsubscribe = await p.subscribe(
          { channel: 'accountSummary', dex: 'ondo', address: OTHER_ADDR },
          listener
        )
        send.mockClear()
        if (outcome === 'success') {
          resolveLogin(await stored.get(SESSION_KEY))
        } else {
          rejectLogin(new Error('Old login storage read failed'))
        }
        expect(await settled).toBe(outcome)

        const releasePositions = await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
          vi.fn()
        )
        expect(send).not.toHaveBeenCalled()

        balance = {
          ...BALANCE,
          marginBalance: '2300',
          availableMargin: '2100',
        }
        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        await vi.advanceTimersByTimeAsync(0)
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '2300',
            availableMargin: '2100',
            marginUsed: '200',
            unrealizedPnl: '50',
          },
        })

        releasePositions()
        unsubscribe()
        await vi.advanceTimersByTimeAsync(300)
        send.mockClear()
        await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
        expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
          { op: 'login', args: { token: 'jwt-a' } },
          { op: 'subscribe', channel: 'positionsPerps' },
        ])
      } finally {
        p.close()
      }
    })

    it.each([
      'fills',
      'accountSummary',
    ] as const)('opens concurrent positions and %s when switching a lingering wallet', async (channel) => {
      vi.useFakeTimers()
      stubFetch(() => BALANCE)
      const p = makeProvider(seededBothStorage())
      p.close()
      const send = stubSocket(p)
      const positions = vi.fn()
      const second = vi.fn()

      try {
        const releaseOld = await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
        releaseOld()
        send.mockClear()

        const [releasePositions, releaseSecond] = await Promise.all([
          p.subscribe(
            { channel: 'positions', dex: 'ondo', address: OTHER_ADDR },
            positions
          ),
          p.subscribe({ channel, dex: 'ondo', address: OTHER_ADDR }, second),
        ])
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'subscribe', channel: 'positionsPerps' })
        )
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({ op: 'subscribe', channel: 'fillsPerps' })
        )

        feed(p, {
          type: 'update',
          channel: 'positionsPerps',
          data: [RAW_POSITION],
        })
        feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
        await vi.advanceTimersByTimeAsync(0)
        expect(positions.mock.calls[0][0]).toMatchObject({
          channel: 'positions',
          data: [{ market: { id: 'AAPL-USD.P' } }],
        })
        if (channel === 'accountSummary') {
          expect(second).toHaveBeenLastCalledWith({
            channel: 'accountSummary',
            data: {
              portfolioValue: '1050',
              availableMargin: '850',
              marginUsed: '200',
              unrealizedPnl: '50',
            },
          })
        } else {
          expect(second.mock.calls[0][0]).toMatchObject({
            channel: 'fills',
            data: [{ id: 'fill-1' }],
          })
        }

        send.mockClear()
        releasePositions()
        releaseSecond()
        await vi.advanceTimersByTimeAsync(300)
        expect(send.mock.calls).toEqual([
          [JSON.stringify({ op: 'unsubscribe', channel: 'positionsPerps' })],
          [JSON.stringify({ op: 'unsubscribe', channel: 'fillsPerps' })],
        ])
        send.mockClear()
        await p.subscribe(
          { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
          vi.fn()
        )
        expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
          { op: 'login', args: { token: 'jwt-a' } },
          { op: 'subscribe', channel: 'positionsPerps' },
        ])
      } finally {
        p.close()
      }
    })

    it('discards an open closed during the initial session read for the same wallet', async () => {
      vi.useFakeTimers()
      const stored = seededStorage()
      let resolveSession!: (token: string | null) => void
      const sessionRead = new Promise<string | null>((resolve) => {
        resolveSession = resolve
      })
      let firstRead = true
      const storage: StorageAdapter = {
        ...stored,
        get: (key) => {
          if (firstRead) {
            firstRead = false
            return sessionRead
          }
          return stored.get(key)
        },
      }
      stubFetch(() => BALANCE)
      const p = makeProvider(storage)
      p.close()
      const send = stubSocket(p)
      const listener = vi.fn()

      try {
        const opening = subscribeSummary(p, vi.fn())
        p.close()
        const release = await subscribeSummary(p, listener)
        send.mockClear()
        resolveSession(await stored.get(SESSION_KEY))
        await opening

        expect(listener.mock.calls).toEqual([
          [
            {
              channel: 'accountSummary',
              data: {
                portfolioValue: '1050',
                availableMargin: '850',
                marginUsed: '200',
                unrealizedPnl: '50',
              },
            },
          ],
        ])
        expect(send).not.toHaveBeenCalled()
        release()
        await vi.advanceTimersByTimeAsync(300)
      } finally {
        p.close()
      }
    })

    it('shares one positionsPerps wire sub with a positions subscription', async () => {
      stubFetch(() => BALANCE)
      const p = makeProvider()
      const send = stubSocket(p)

      await p.subscribe(
        { channel: 'positions', dex: 'ondo', address: TEST_ADDR },
        vi.fn()
      )
      await subscribeSummary(p, vi.fn())

      const positionsSubs = send.mock.calls.filter(
        (c) =>
          c[0] ===
          JSON.stringify({ op: 'subscribe', channel: 'positionsPerps' })
      )
      expect(positionsSubs).toHaveLength(1)
      p.close()
    })

    describe('venue session rejection', () => {
      /**
       * Each `/v1/perps/balance` read takes the next scripted HTTP status and
       * waits for its gate; the last entry serves every further read. Returns
       * the Authorization header of every read and every fetched URL.
       */
      const stubBalanceStatuses = (
        reads: { status: number; gate?: Promise<void> }[]
      ) => {
        const authHeaders: string[] = []
        const urls: string[] = []
        vi.stubGlobal(
          'fetch',
          async (
            input: RequestInfo | URL,
            init?: RequestInit
          ): Promise<Response> => {
            const url = input.toString()
            urls.push(url)
            if (url.includes('/markets')) {
              return Response.json({ markets: ONDO_MARKETS })
            }
            if (!url.includes('/v1/perps/balance')) {
              throw new Error(`Unexpected fetch: ${url}`)
            }
            const read = reads[Math.min(authHeaders.length, reads.length - 1)]
            authHeaders.push(
              new Headers(init?.headers).get('Authorization') ?? ''
            )
            await read.gate
            return read.status === 200
              ? Response.json({ success: true, result: BALANCE })
              : Response.json(
                  { success: false, message: 'balance unavailable' },
                  { status: read.status }
                )
          }
        )
        return { authHeaders, urls }
      }

      const gate = () => {
        let open!: () => void
        const promise = new Promise<void>((resolve) => {
          open = resolve
        })
        return { promise, open }
      }

      it('evicts the stored session and rejects with Unauthorized on a seed 401', async () => {
        stubBalanceStatuses([{ status: 401 }])
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)
        const listener = vi.fn()

        try {
          const error = await subscribeSummary(p, listener).catch(
            (err: unknown) => err
          )

          expect(error).toMatchObject({
            code: PerpsErrorCode.Unauthorized,
            tool: ONDO_PROVIDER_KEY,
            cause: expect.any(OndoSessionExpiredError),
          })
          expect(await storage.get(SESSION_KEY)).toBeNull()
          expect(listener).not.toHaveBeenCalled()
        } finally {
          p.close()
        }
      })

      it.each([
        'accountSummary',
        'orderUpdates',
        'fills',
        'positions',
      ] as const)('throws SetupRequired for a later %s subscribe without a venue request', async (channel) => {
        const { urls } = stubBalanceStatuses([{ status: 401 }])
        const p = makeProvider()
        const send = stubSocket(p)

        try {
          await expect(subscribeSummary(p, vi.fn())).rejects.toMatchObject({
            code: PerpsErrorCode.Unauthorized,
          })
          send.mockClear()
          urls.length = 0

          await expect(
            p.subscribe({ channel, dex: 'ondo', address: TEST_ADDR }, vi.fn())
          ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
          expect(urls).toEqual([])
          expect(send).not.toHaveBeenCalled()
        } finally {
          p.close()
        }
      })

      it('evicts the stored session on a refresh 401 and emits nothing more', async () => {
        const { authHeaders } = stubBalanceStatuses([
          { status: 200 },
          { status: 401 },
        ])
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)
        const listener = vi.fn()

        try {
          await subscribeSummary(p, listener)
          feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })

          await vi.waitFor(async () =>
            expect(await storage.get(SESSION_KEY)).toBeNull()
          )
          expect(authHeaders).toEqual(['Bearer jwt-abc', 'Bearer jwt-abc'])
          expect(listener).toHaveBeenCalledTimes(1)
        } finally {
          p.close()
        }
      })

      it('keeps the session and propagates a non-401 seed error unchanged', async () => {
        stubBalanceStatuses([{ status: 500 }])
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)

        try {
          await expect(subscribeSummary(p, vi.fn())).rejects.toBeInstanceOf(
            OndoApiError
          )
          expect(await storage.get(SESSION_KEY)).not.toBeNull()
        } finally {
          p.close()
        }
      })

      it('keeps the session on a non-401 refresh error', async () => {
        const { authHeaders } = stubBalanceStatuses([
          { status: 200 },
          { status: 500 },
        ])
        const storage = seededStorage()
        const p = makeProvider(storage)
        stubSocket(p)

        try {
          await subscribeSummary(p, vi.fn())
          feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })

          await vi.waitFor(() => expect(authHeaders).toHaveLength(2))
          await new Promise((resolve) => setTimeout(resolve, 0))
          expect(await storage.get(SESSION_KEY)).not.toBeNull()
        } finally {
          p.close()
        }
      })

      it('evicts only the read wallet when a seed superseded by a close is rejected', async () => {
        vi.useFakeTimers()
        const held = gate()
        stubBalanceStatuses([
          { status: 401, gate: held.promise },
          { status: 200 },
        ])
        const storage = seededBothStorage()
        const p = makeProvider(storage)
        p.close()
        stubSocket(p)
        const oldListener = vi.fn()
        const listener = vi.fn()

        try {
          const opening = subscribeSummary(p, oldListener)
          const rejected = expect(opening).rejects.toMatchObject({
            code: PerpsErrorCode.Unauthorized,
          })
          await vi.advanceTimersByTimeAsync(0)
          p.close()
          await p.subscribe(
            { channel: 'accountSummary', dex: 'ondo', address: OTHER_ADDR },
            listener
          )
          held.open()
          await rejected

          expect(await storage.get(SESSION_KEY)).toBeNull()
          expect(await storage.get(OTHER_SESSION_KEY)).not.toBeNull()
          expect(oldListener).not.toHaveBeenCalled()
          expect(listener).toHaveBeenCalledTimes(1)
        } finally {
          p.close()
        }
      })

      it('evicts only the read wallet when a refresh superseded by a wallet switch is rejected', async () => {
        vi.useFakeTimers()
        const held = gate()
        const { authHeaders } = stubBalanceStatuses([
          { status: 200 },
          { status: 401, gate: held.promise },
          { status: 200 },
        ])
        const storage = seededBothStorage()
        const p = makeProvider(storage)
        p.close()
        stubSocket(p)
        const oldListener = vi.fn()
        const listener = vi.fn()

        try {
          const opening = subscribeSummary(p, oldListener)
          await vi.advanceTimersByTimeAsync(0)
          const unsubscribe = await opening
          feed(p, { type: 'update', channel: 'fillsPerps', data: [RAW_FILL] })
          await vi.advanceTimersByTimeAsync(0)
          unsubscribe()
          await vi.advanceTimersByTimeAsync(300)

          const reopening = p.subscribe(
            { channel: 'accountSummary', dex: 'ondo', address: OTHER_ADDR },
            listener
          )
          await vi.advanceTimersByTimeAsync(0)
          await reopening
          held.open()
          await vi.advanceTimersByTimeAsync(0)

          expect(authHeaders).toEqual([
            'Bearer jwt-a',
            'Bearer jwt-a',
            'Bearer jwt-b',
          ])
          expect(await storage.get(SESSION_KEY)).toBeNull()
          expect(await storage.get(OTHER_SESSION_KEY)).not.toBeNull()
          expect(oldListener).toHaveBeenCalledTimes(1)
          expect(listener).toHaveBeenCalledTimes(1)
        } finally {
          p.close()
        }
      })
    })

    it('throws SetupRequired when no session token is stored', async () => {
      stubFetch(() => BALANCE)
      const p = makeProvider(createMemoryStorage())
      stubSocket(p)

      await expect(subscribeSummary(p, vi.fn())).rejects.toMatchObject({
        code: PerpsErrorCode.SetupRequired,
      })
      p.close()
    })
  })

  describe('protocol frames', () => {
    it('ignores acks and error frames without crashing', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:AAPL-USD.P', listener)

      feed(p, { type: 'pong' })
      feed(p, { type: 'loggedIn', msg: 'Login successful' })
      feed(p, { type: 'subscribed', channel: 'tradesPerps' })
      feed(p, { type: 'unsubscribed', channel: 'tradesPerps' })
      feed(p, { type: 'error', msg: 'login required' })
      ;(p as any).handleMessage('not json')

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })
  })

  describe('factory', () => {
    it('builds a provider bound to the discovered WS URL and provider key', () => {
      const factory = ondoWsProvider({ storage: createMemoryStorage() })
      const provider = factory({
        provider: 'ondo',
        wsUrl: 'ws://127.0.0.1:1',
        client: freshClient(),
      })
      expect(provider).toBeInstanceOf(OndoWsProvider)
      provider.close()
    })

    it('reports streamsCandles true', () => {
      expect(ondoWsProvider().streamsCandles).toBe(true)
    })

    it('reports streamsAvailableToTrade false', () => {
      expect(ondoWsProvider().streamsAvailableToTrade).toBe(false)
    })

    it('defaults the API URL to production for session lookups', () => {
      const p = makeProvider()
      expect((p as any).tokenStore).toBeDefined()
      expect(DEFAULT_ONDO_API_URL).toBe('https://api.ondoperps.xyz')
      p.close()
    })
  })
})
