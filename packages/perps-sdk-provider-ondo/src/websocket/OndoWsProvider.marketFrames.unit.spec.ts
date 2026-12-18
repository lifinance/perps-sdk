import {
  createMemoryStorage,
  isDecimalString,
  WS_MARKETS_CONTEXT_INTERVAL_MS,
} from '@lifi/perps-sdk'
import { PerpsErrorCode, SigningMethod } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import { ONDO_RULES } from '../../test/fixtures.js'
import {
  feed,
  freshClient,
  inject,
  makeProvider,
  marketsFetchMock,
  ONDO_MARKETS,
  seededStorage,
  stubConnectingSocket,
  stubSocket,
} from '../../test/OndoWsProviderFixtures.js'
import { OndoWsProvider } from './OndoWsProvider.js'

describe('OndoWsProvider', () => {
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
})
