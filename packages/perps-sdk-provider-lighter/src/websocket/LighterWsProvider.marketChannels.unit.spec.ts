import { PerpsError, WS_MARKETS_CONTEXT_INTERVAL_MS } from '@lifi/perps-sdk'
import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_IDX,
  connectedProvider,
  freshClient,
  inject,
  LIGHTER_MARKETS,
  type LighterWsProviderInternals,
  makeProvider,
  marketsFetchMock,
  RAW_POSITION,
  TEST_ADDR,
} from '../../test/LighterWsProviderFixtures.js'
import {
  LIGHTER_PROVIDER_KEY,
  LIGHTER_RH_PROVIDER_KEY,
  LIGHTER_RH_WS_URL,
} from '../constants.js'
import { LighterWsProvider } from './LighterWsProvider.js'

const marketsFailureResponse = () =>
  new Response(JSON.stringify({ code: 1, message: 'markets fetch failed' }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  })

const LAST_FUNDING_PAYMENT_TIME = 1704067200000

const NEXT_FUNDING_PAYMENT_TIME = 1704070800000

describe('LighterWsProvider', () => {
  describe('candle', () => {
    const BAR = {
      t: 1792080540000,
      o: 82442,
      h: 82519.1,
      l: 82442,
      c: 82496.4,
      v: 11.59658,
      V: 956565.3256,
      i: 34861288152,
    }

    it('subscribes to the candle/{market_id}/{resolution} wire channel', async () => {
      const { p, send } = connectedProvider()

      await p.subscribe(
        { channel: 'candle', dex: 'lighter', marketId: '1', interval: '1m' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'candle/1/1m' })
      )
      p.close()
    })

    it('maps a subscribed/candle snapshot bar to a CandleEvent', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:1:1m', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          candles: [BAR],
          channel: 'candle:1:1m',
          timestamp: 1792080577005,
          type: 'subscribed/candle',
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener).toHaveBeenCalledWith({
        channel: 'candle',
        data: {
          t: 1792080540000,
          o: '82442',
          h: '82519.1',
          l: '82442',
          c: '82496.4',
          v: '11.59658',
        },
      })
      p.close()
    })

    it('emits one CandleEvent per bar of an update/candle frame', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:1:1m', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          candles: [
            { ...BAR, t: 1792080480000, c: 82442 },
            { ...BAR, c: 82498.7, v: 11.5967, V: 956575.2255 },
          ],
          channel: 'candle:1:1m',
          timestamp: 1792080577164,
          type: 'update/candle',
        })
      )

      expect(listener).toHaveBeenCalledTimes(2)
      expect(listener.mock.calls.map(([event]) => event.data)).toEqual([
        {
          t: 1792080480000,
          o: '82442',
          h: '82519.1',
          l: '82442',
          c: '82442',
          v: '11.59658',
        },
        {
          t: 1792080540000,
          o: '82442',
          h: '82519.1',
          l: '82442',
          c: '82498.7',
          v: '11.5967',
        },
      ])
      p.close()
    })

    it('does not route a bar to another interval of the same market', () => {
      const p = makeProvider()
      const oneHour = vi.fn()
      inject(p, 'candle:1:1h', oneHour)

      ;(p as any).handleMessage(
        JSON.stringify({
          candles: [BAR],
          channel: 'candle:1:1m',
          type: 'update/candle',
        })
      )

      expect(oneHour).not.toHaveBeenCalled()
      p.close()
    })

    it.each([
      'candle:abc:1m',
      'candle:1',
    ])('drops a frame whose channel %s names no market and interval', (channel) => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:1:1m', listener)

      ;(p as any).handleMessage(
        JSON.stringify({ candles: [BAR], channel, type: 'update/candle' })
      )

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })

    it.each([
      '3m',
      '1w',
    ] as const)('rejects the unsupported interval %s with the REST ValidationError', async (interval) => {
      const { p, send } = connectedProvider()

      const subscribe = p.subscribe(
        { channel: 'candle', dex: 'lighter', marketId: '1', interval },
        vi.fn()
      )

      await expect(subscribe).rejects.toBeInstanceOf(PerpsError)
      await expect(subscribe).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
      })
      await expect(subscribe).rejects.toThrow(
        `Lighter does not support OHLCV interval '${interval}'`
      )
      expect(send).not.toHaveBeenCalled()
      p.close()
    })

    it('rejects a non-numeric marketId', async () => {
      const { p, send } = connectedProvider()

      await expect(
        p.subscribe(
          {
            channel: 'candle',
            dex: 'lighter',
            marketId: 'BTC',
            interval: '1h',
          },
          vi.fn()
        )
      ).rejects.toThrow(/MarketId must be a numeric market_id string/)
      expect(send).not.toHaveBeenCalled()
      p.close()
    })

    it('streams candles for a Lighter-rh provider', async () => {
      const { p, send } = connectedProvider(
        new LighterWsProvider(
          LIGHTER_RH_WS_URL,
          LIGHTER_RH_PROVIDER_KEY,
          {},
          freshClient()
        )
      )
      const listener = vi.fn()

      await p.subscribe(
        { channel: 'candle', dex: 'lighter', marketId: '1', interval: '1m' },
        listener
      )
      ;(p as any).handleMessage(
        JSON.stringify({
          candles: [BAR],
          channel: 'candle:1:1m',
          type: 'update/candle',
        })
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'candle/1/1m' })
      )
      expect(listener).toHaveBeenCalledOnce()
      expect(listener).toHaveBeenCalledWith({
        channel: 'candle',
        data: {
          t: 1792080540000,
          o: '82442',
          h: '82519.1',
          l: '82442',
          c: '82496.4',
          v: '11.59658',
        },
      })
      p.close()
    })
  })

  it('rejects orderbook subscription for unknown assets', async () => {
    const provider = makeProvider()
    await expect(
      provider.subscribe(
        { channel: 'orderbook', dex: 'lighter', marketId: 'UNKNOWN_COIN' },
        () => {}
      )
    ).rejects.toThrow(/unknown market/)
    provider.close()
  })

  describe('public trades', () => {
    it('subscribes to the trade channel for the market', async () => {
      const provider = makeProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'trades', dex: 'lighter', marketId: '5' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'trade/5' })
      )
      provider.close()
    })

    it('maps update/trade frames to the trades event (is_maker_ask → taker side)', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:0', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/trade',
          channel: 'trade:0',
          trades: [
            {
              trade_id: 16164557907,
              trade_id_str: '16164557907',
              size: '0.1336',
              price: '2181.83',
              is_maker_ask: false,
              timestamp: 1773854156654,
            },
          ],
        })
      )

      expect(listener).toHaveBeenCalledWith({
        channel: 'trades',
        data: [
          {
            provider: 'lighter',
            marketId: '0',
            price: '2181.83',
            size: '0.1336',
            timestamp: 1773854156654,
            side: 'sell',
            id: '16164557907',
          },
        ],
      })
      p.close()
    })

    it('treats is_maker_ask=true as a taker buy and prefers trade_id_str', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:0', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/trade',
          channel: 'trade:0',
          trades: [
            {
              trade_id: 1,
              trade_id_str: '99999999999999',
              size: '0.5',
              price: '50000',
              is_maker_ask: true,
              timestamp: 1000,
            },
          ],
        })
      )

      expect(listener).toHaveBeenCalledWith({
        channel: 'trades',
        data: [
          {
            provider: 'lighter',
            marketId: '0',
            price: '50000',
            size: '0.5',
            timestamp: 1000,
            side: 'buy',
            id: '99999999999999',
          },
        ],
      })
      p.close()
    })

    // Mainnet `trade/182` deleverage row in the live `subscribed/trade` frame
    // shape. Lighter reports a zero `price`; `usd_amount` carries the notional.
    const DELEVERAGE_WS_TRADE = {
      trade_id: 36907412776,
      trade_id_str: '36907412776',
      tx_hash:
        '00000020b3ee1c24000001a18376f25a000000000000000000000000000000000000000000000000',
      type: 'deleverage',
      market_id: 182,
      market_symbol: 'H100',
      market_kind: 'perps',
      size: '445.00',
      price: '0.0000',
      usd_amount: '1315.774894',
      ask_id: 0,
      ask_id_str: '0',
      bid_id: 0,
      bid_id_str: '0',
      ask_account_id: 281474976710654,
      bid_account_id: 742436,
      is_maker_ask: true,
      block_height: 367909102,
      timestamp: 1793206973018,
      transaction_time: 1793206973026121,
    }

    const emittedTradePrice = (trade: Record<string, unknown>) => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:182', listener)
      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(
        JSON.stringify({
          type: 'subscribed/trade',
          channel: 'trade:182',
          trades: [trade],
        })
      )
      p.close()
      return listener.mock.calls[0][0].data[0].price
    }

    it('prices a deleverage trade at usd_amount / size', () => {
      expect(emittedTradePrice(DELEVERAGE_WS_TRADE)).toBe(
        '2.9567975146067415730337078651685393258427'
      )
    })

    it('keeps a non-zero venue price on a deleverage trade', () => {
      expect(
        emittedTradePrice({ ...DELEVERAGE_WS_TRADE, price: '2.9568' })
      ).toBe('2.9568')
    })

    it('keeps a zero venue price on a trade that is not a deleverage', () => {
      expect(emittedTradePrice({ ...DELEVERAGE_WS_TRADE, type: 'trade' })).toBe(
        '0.0000'
      )
    })

    it('emits nothing for an empty trades batch', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:0', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/trade',
          channel: 'trade:0',
          trades: [],
        })
      )

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })
  })

  describe('orderbook', () => {
    const feedBook = (
      p: LighterWsProvider,
      type: 'subscribed/order_book' | 'update/order_book',
      bids: Array<{ price: string; size: string }>,
      asks: Array<{ price: string; size: string }>
    ) =>
      (p as any).handleMessage(
        JSON.stringify({
          type,
          channel: 'order_book:0',
          order_book: { bids, asks },
        })
      )

    it('emits bids high→low and asks low→high, sorted by numeric price', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      // Wire order is deliberately unsorted and mixes single- and multi-digit
      // integers so a lexical sort would misorder ('9' vs '100').
      feedBook(
        p,
        'subscribed/order_book',
        [
          { price: '100', size: '1' },
          { price: '9', size: '2' },
          { price: '99.5', size: '3' },
        ],
        [
          { price: '101', size: '4' },
          { price: '9.5', size: '5' },
          { price: '100.5', size: '6' },
        ]
      )

      expect(listener).toHaveBeenCalledOnce()
      const book = listener.mock.calls[0][0]
      expect(book.channel).toBe('orderbook')
      expect(book.data.provider).toBe('lighter')
      expect(book.data.marketId).toBe('0')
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
      inject(p, 'orderbook:0', listener)

      feedBook(
        p,
        'subscribed/order_book',
        [
          { price: '100', size: '1' },
          { price: 'abc', size: '2' },
          { price: '99', size: 'NaN' },
        ],
        [{ price: '101', size: '4' }]
      )

      const book = listener.mock.calls[0][0]
      expect(book.data.bids).toEqual([{ price: '100', size: '1' }])
      expect(book.data.asks).toEqual([{ price: '101', size: '4' }])
      p.close()
    })

    it('stamps a second instance’s provider key on emitted data', () => {
      const p = new LighterWsProvider(
        LIGHTER_RH_WS_URL,
        LIGHTER_RH_PROVIDER_KEY,
        {},
        freshClient()
      )
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)
      feedBook(
        p,
        'subscribed/order_book',
        [{ price: '100', size: '1' }],
        [{ price: '101', size: '2' }]
      )
      expect(listener.mock.calls[0][0].data.provider).toBe(
        LIGHTER_RH_PROVIDER_KEY
      )
      p.close()
    })

    it('applies deltas incrementally: inserts, size updates, and zero-size deletes', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      feedBook(
        p,
        'subscribed/order_book',
        [
          { price: '100', size: '1' },
          { price: '99', size: '2' },
        ],
        [{ price: '101', size: '3' }]
      )
      // Insert a new bid, resize an existing bid, delete a bid (size 0).
      feedBook(
        p,
        'update/order_book',
        [
          { price: '99.5', size: '9' },
          { price: '100', size: '5' },
          { price: '99', size: '0' },
        ],
        []
      )

      const book = listener.mock.calls[1][0]
      expect(book.data.bids).toEqual([
        { price: '100', size: '5' },
        { price: '99.5', size: '9' },
      ])
      expect(book.data.asks).toEqual([{ price: '101', size: '3' }])
      p.close()
    })

    it('reseeds the book from a fresh snapshot rather than merging into stale state', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      feedBook(
        p,
        'subscribed/order_book',
        [{ price: '100', size: '1' }],
        [{ price: '101', size: '2' }]
      )
      feedBook(
        p,
        'subscribed/order_book',
        [{ price: '200', size: '7' }],
        [{ price: '201', size: '8' }]
      )

      const book = listener.mock.calls[1][0]
      expect(book.data.bids).toEqual([{ price: '200', size: '7' }])
      expect(book.data.asks).toEqual([{ price: '201', size: '8' }])
      p.close()
    })

    it('maintains full depth (no level cap) — Lighter streams the whole book', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      const bids = Array.from({ length: 50 }, (_, i) => ({
        price: String(1000 - i),
        size: '1',
      }))
      const asks = Array.from({ length: 50 }, (_, i) => ({
        price: String(1001 + i),
        size: '1',
      }))
      feedBook(p, 'subscribed/order_book', bids, asks)

      const book = listener.mock.calls[0][0]
      expect(book.data.bids).toHaveLength(50)
      expect(book.data.asks).toHaveLength(50)
      expect(book.data.bids[0].price).toBe('1000')
      expect(book.data.asks[0].price).toBe('1001')
      p.close()
    })
  })

  describe('markets fetch coupling', () => {
    const makeFetchingProvider = () =>
      new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {}, freshClient())

    it('subscribes to marketsContext even when the /markets fetch fails', async () => {
      marketsFetchMock.mockReset()
      marketsFetchMock.mockResolvedValue(marketsFailureResponse())
      const provider = makeFetchingProvider()
      // Stub the socket as open so subscribe sends inline without a real connection.
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      const listener = vi.fn()
      const unsubscribe = await provider.subscribe(
        { channel: 'marketsContext', dex: 'lighter' },
        listener
      )

      expect(typeof unsubscribe).toBe('function')
      expect(marketsFetchMock).not.toHaveBeenCalled()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'market_stats/all' })
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'spot_market_stats/all' })
      )

      vi.useFakeTimers()
      try {
        // Perp context (keyed by String(market_id)) carries oracle/mark/mid.
        ;(provider as any).handleMessage(
          JSON.stringify({
            type: 'update/market_stats',
            market_stats: {
              '0': {
                market_id: 0,
                index_price: '49998',
                mark_price: '50000',
                mid_price: '50001',
                open_interest: '12.5',
                last_trade_price: '50002',
                current_funding_rate: '0.0012',
                funding_rate: '0.0001',
                funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
                daily_base_token_volume: 10,
                daily_quote_token_volume: 500000,
                daily_price_change: 1.2,
              },
            },
          })
        )
        expect(listener).toHaveBeenCalledOnce()
        const perpEvent = listener.mock.calls[0][0]
        expect(perpEvent.channel).toBe('marketsContext')
        expect(perpEvent.data['0']).toMatchObject({
          provider: 'lighter',
          marketId: '0',
          midPrice: '50001',
          markPrice: '50000',
          oraclePrice: '49998',
          priceChange24h: '1.2',
          openInterest: '12.5',
          funding: {
            rate: '0.000012',
            nextFundingTime: NEXT_FUNDING_PAYMENT_TIME,
          },
        })

        // Spot ticks arrive on the spot channel and merge into the same
        // `marketsContext` emit; spot carries oracle + mid, mark folds to mid.
        // The tick lands inside the delivery gap, so it waits for the gap end.
        ;(provider as any).handleMessage(
          JSON.stringify({
            type: 'update/spot_market_stats',
            spot_market_stats: {
              '2048': {
                market_id: 2048,
                symbol: 'LIT/USDC',
                index_price: '1814.00',
                mid_price: '1814.34',
                best_ask_price: '1814.40',
                best_bid_price: '1814.28',
                last_trade_price: '1814.34',
                daily_base_token_volume: 100,
                daily_quote_token_volume: 200,
                daily_price_low: 1800,
                daily_price_high: 1820,
                daily_price_change: 0.5,
              },
            },
          })
        )
        expect(listener).toHaveBeenCalledOnce()
        vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS)
        expect(listener).toHaveBeenCalledTimes(2)
        const spotEvent = listener.mock.calls[1][0]
        expect(Object.keys(spotEvent.data).sort()).toEqual(['0', '2048'])
        expect(spotEvent.data['2048']).toMatchObject({
          provider: 'lighter',
          marketId: '2048',
          midPrice: '1814.34',
          markPrice: '1814.34',
          oraclePrice: '1814.00',
          priceChange24h: '0.5',
        })
      } finally {
        vi.useRealTimers()
      }
      provider.close()
    })

    it('delivers one marketsContext event per gap and the newest frame when the gap ends', async () => {
      const provider = makeFetchingProvider()
      const internals = provider as unknown as {
        rws: {
          ready: () => Promise<void>
          getStatus: () => string
          send: (payload: string) => void
        }
        handleMessage: (raw: string) => void
      }
      internals.rws.ready = vi.fn().mockResolvedValue(undefined)
      internals.rws.getStatus = () => 'connected'
      internals.rws.send = vi.fn()
      const statsFrame = (midPrice: string) =>
        JSON.stringify({
          type: 'update/market_stats',
          market_stats: {
            '0': {
              market_id: 0,
              index_price: '49998',
              mark_price: '50000',
              mid_price: midPrice,
              open_interest: '12.5',
              last_trade_price: '50002',
              current_funding_rate: '0.0012',
              funding_rate: '0.0001',
              funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
              daily_base_token_volume: 10,
              daily_quote_token_volume: 500000,
              daily_price_change: 1.2,
            },
          },
        })
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'marketsContext', dex: 'lighter' },
        listener
      )

      vi.useFakeTimers()
      try {
        internals.handleMessage(statsFrame('50001'))
        expect(listener).toHaveBeenCalledTimes(1)

        internals.handleMessage(statsFrame('50002'))
        internals.handleMessage(statsFrame('50003'))
        vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS - 1)
        expect(listener).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(1)
        expect(listener).toHaveBeenCalledTimes(2)
        expect(listener.mock.calls[1][0].data['0'].midPrice).toBe('50003')
      } finally {
        vi.useRealTimers()
      }
      provider.close()
    })

    it('keeps every market in the all-markets frame when one record omits its daily figures', async () => {
      const provider = makeFetchingProvider()
      // The suite installs no socket double, so the spec holds the open
      // socket and the frame callback through their declared shapes.
      const internals = provider as unknown as {
        rws: {
          ready: () => Promise<void>
          getStatus: () => string
          send: (payload: string) => void
        }
        handleMessage: (raw: string) => void
      }
      internals.rws.ready = vi.fn().mockResolvedValue(undefined)
      internals.rws.getStatus = () => 'connected'
      internals.rws.send = vi.fn()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'marketsContext', dex: 'lighter' },
        listener
      )

      // A market listed inside the last 24h: the venue sends `null` for both
      // daily figures while every other market carries them.
      internals.handleMessage(
        JSON.stringify({
          type: 'update/market_stats',
          market_stats: {
            '0': {
              market_id: 0,
              index_price: '1.49',
              mark_price: '1.5',
              mid_price: '1.51',
              open_interest: '0',
              last_trade_price: '1.5',
              current_funding_rate: '0.0012',
              funding_rate: '0.0001',
              funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
              daily_base_token_volume: 0,
              daily_quote_token_volume: null,
              daily_price_change: null,
            },
            '1': {
              market_id: 1,
              index_price: '49998',
              mark_price: '50000',
              mid_price: '50001',
              open_interest: '12.5',
              last_trade_price: '50002',
              current_funding_rate: '0.0012',
              funding_rate: '0.0001',
              funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
              daily_base_token_volume: 10,
              daily_quote_token_volume: 500000,
              daily_price_change: 1.2,
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const { data } = listener.mock.calls[0][0]
      expect(Object.keys(data).sort()).toEqual(['0', '1'])
      expect(data['0'].markPrice).toBe('1.5')
      expect(data['0'].priceChange24h).toBeUndefined()
      expect(data['0'].volume24h).toBeUndefined()
      expect(data['1'].priceChange24h).toBe('1.2')
      expect(data['1'].volume24h).toBe('500000')
      provider.close()
    })

    it('subscribes to one perp marketContext channel and emits a single context', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'lighter', marketId: '0' },
        listener
      )

      expect(marketsFetchMock).toHaveBeenCalledOnce()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'market_stats/0' })
      )

      ;(provider as any).handleMessage(
        JSON.stringify({
          type: 'update/market_stats',
          channel: 'market_stats/0',
          market_stats: {
            market_id: 0,
            index_price: '49998',
            mark_price: '50000',
            mid_price: '50001',
            open_interest: '12.5',
            last_trade_price: '50002',
            current_funding_rate: '0.0012',
            funding_rate: '0.0001',
            funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
            daily_base_token_volume: 10,
            daily_quote_token_volume: 500000,
            daily_price_change: 1.2,
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0]).toMatchObject({
        channel: 'marketContext',
        data: {
          provider: 'lighter',
          marketId: '0',
          midPrice: '50001',
          markPrice: '50000',
          oraclePrice: '49998',
          volume24h: '500000',
          funding: {
            rate: '0.000012',
            nextFundingTime: NEXT_FUNDING_PAYMENT_TIME,
          },
        },
      })
      provider.close()
    })

    it('subscribes to one spot marketContext channel and emits a single context', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'lighter', marketId: '2048' },
        listener
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'spot_market_stats/2048' })
      )

      ;(provider as any).handleMessage(
        JSON.stringify({
          type: 'update/spot_market_stats',
          channel: 'spot_market_stats/2048',
          spot_market_stats: {
            market_id: 2048,
            symbol: 'LIT/USDC',
            index_price: '1814.00',
            mid_price: '1814.34',
            best_ask_price: '1814.40',
            best_bid_price: '1814.28',
            last_trade_price: '1814.34',
            daily_base_token_volume: 100,
            daily_quote_token_volume: 200,
            daily_price_low: 1800,
            daily_price_high: 1820,
            daily_price_change: 0.5,
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0]).toMatchObject({
        channel: 'marketContext',
        data: {
          provider: 'lighter',
          marketId: '2048',
          midPrice: '1814.34',
          markPrice: '1814.34',
          oraclePrice: '1814.00',
          volume24h: '200',
          priceChange24h: '0.5',
        },
      })
      expect(listener.mock.calls[0][0].data.funding).toBeUndefined()
      expect(listener.mock.calls[0][0].data.openInterest).toBeUndefined()
      provider.close()
    })

    it.each([
      LIGHTER_PROVIDER_KEY,
      LIGHTER_RH_PROVIDER_KEY,
    ])('stamps the %s provider key on marketsContext and marketContext emits', (providerKey) => {
      const { p, internals } = connectedProvider(
        new LighterWsProvider(
          'ws://127.0.0.1:1',
          providerKey,
          {},
          freshClient()
        )
      )
      const allListener = vi.fn()
      const oneListener = vi.fn()
      inject(p, 'marketsContext', allListener)
      inject(p, 'marketContext:0', oneListener)
      const stats = {
        market_id: 0,
        index_price: '49998',
        mark_price: '50000',
        mid_price: '50001',
        open_interest: '12.5',
        last_trade_price: '50002',
        current_funding_rate: '0.0012',
        funding_rate: '0.0001',
        funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
        daily_base_token_volume: 10,
        daily_quote_token_volume: 500000,
        daily_price_change: 1.2,
      }

      internals.handleMessage(
        JSON.stringify({
          type: 'update/market_stats',
          market_stats: { '0': stats },
        })
      )
      internals.handleMessage(
        JSON.stringify({
          type: 'update/market_stats',
          channel: 'market_stats/0',
          market_stats: stats,
        })
      )

      expect(allListener.mock.calls[0][0].data['0'].provider).toBe(providerKey)
      expect(oneListener.mock.calls[0][0].data.provider).toBe(providerKey)
      p.close()
    })

    it('routes a perps market with a high market id to the perps stats channel', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'marketContext', dex: 'lighter', marketId: '4095' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'market_stats/4095' })
      )
      provider.close()
    })

    it('routes a spot market with a neighbouring market id to the spot stats channel', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'marketContext', dex: 'lighter', marketId: '4096' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'spot_market_stats/4096' })
      )
      provider.close()
    })

    it('rejects a marketContext subscription for a market the registry does not hold', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      ;(provider as any).rws.send = vi.fn()

      await expect(
        provider.subscribe(
          { channel: 'marketContext', dex: 'lighter', marketId: '9999' },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.MarketNotFound,
        message: expect.stringContaining("'9999'"),
      })
      provider.close()
    })

    it('rejects a marketContext subscription when no client bound a market registry', async () => {
      const provider = new LighterWsProvider('ws://127.0.0.1:1', 'lighter')
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      ;(provider as any).rws.send = vi.fn()

      await expect(
        provider.subscribe(
          { channel: 'marketContext', dex: 'lighter', marketId: '0' },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.MarketNotFound,
        message: expect.stringContaining("'0'"),
      })
      provider.close()
    })

    it('subscribes to orderbook even when the /markets fetch fails', async () => {
      marketsFetchMock.mockReset()
      marketsFetchMock.mockResolvedValue(marketsFailureResponse())
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      const unsubscribe = await provider.subscribe(
        { channel: 'orderbook', dex: 'lighter', marketId: '5' },
        vi.fn()
      )

      expect(typeof unsubscribe).toBe('function')
      expect(marketsFetchMock).not.toHaveBeenCalled()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'order_book/5' })
      )
      provider.close()
    })

    it('ignores the orderbook priceStep hint — Lighter streams the full book', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        {
          channel: 'orderbook',
          dex: 'lighter',
          marketId: '5',
          depth: 30,
          priceStep: 10,
        },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'order_book/5' })
      )
      provider.close()
    })

    it('retries the markets fetch on the next subscribe after a transient failure', async () => {
      marketsFetchMock.mockReset()
      marketsFetchMock
        .mockResolvedValueOnce(marketsFailureResponse())
        .mockResolvedValue({ markets: LIGHTER_MARKETS })
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'token' },
        freshClient()
      )
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.send = vi.fn()
      vi.spyOn(provider as any, 'resolveAccountIndex').mockResolvedValue(
        ACCOUNT_IDX
      )

      await expect(
        provider.subscribe(
          { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow('markets fetch failed')

      // Connectivity restored — the next subscribe must refetch and succeed.
      await provider.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(marketsFetchMock).toHaveBeenCalledTimes(2)
      expect((provider as any).registry.get('0')?.baseAsset.displaySymbol).toBe(
        'BTC'
      )
      provider.close()
    })

    it('fails the subscribe at once on a 405 and recovers the account-index lookup on the next subscribe', async () => {
      const accountFetch = vi
        .fn()
        .mockResolvedValueOnce(
          new Response('blocked', {
            status: 405,
            headers: { 'Retry-After': '0' },
          })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ code: 200, accounts: [{ index: ACCOUNT_IDX }] }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        )
      vi.stubGlobal('fetch', accountFetch)
      try {
        const provider = new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {
          resolveAuthToken: async () => 'token',
        })
        ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
        ;(provider as any).rws.getStatus = () => 'connected'
        const send = vi.fn()
        ;(provider as any).rws.send = send

        await expect(
          provider.subscribe(
            { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
            vi.fn()
          )
        ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })
        expect(accountFetch).toHaveBeenCalledTimes(1)

        await provider.subscribe(
          { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )

        expect(accountFetch).toHaveBeenCalledTimes(2)
        expect((provider as any).accountIndexCache.get(TEST_ADDR)).toBe(
          ACCOUNT_IDX
        )
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({
            type: 'subscribe',
            channel: `account_all_positions/${ACCOUNT_IDX}`,
          })
        )
        provider.close()
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('retries the account-index fetch on the next subscribe after a transient failure', async () => {
      const provider = new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {
        resolveAuthToken: async () => 'token',
      })
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.send = vi.fn()
      const fetchSpy = vi
        .spyOn(provider as any, 'fetchAccountIndex')
        .mockRejectedValueOnce(new Error('account route 500'))
        .mockResolvedValue(ACCOUNT_IDX)

      await expect(
        provider.subscribe(
          { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow('account route 500')

      await provider.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(fetchSpy).toHaveBeenCalledTimes(2)
      expect((provider as any).accountIndexCache.get(TEST_ADDR)).toBe(
        ACCOUNT_IDX
      )
      provider.close()
    })

    it('still syncs the market registry for account channels (positions)', async () => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'token' },
        freshClient()
      )
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.send = vi.fn()
      // Skip the live /api/v1/account resolution.
      ;(provider as any).accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
      vi.spyOn(provider as any, 'resolveAccountIndex').mockResolvedValue(
        ACCOUNT_IDX
      )

      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        listener
      )

      expect(marketsFetchMock).toHaveBeenCalledOnce()
      expect((provider as any).registry.get('0')?.baseAsset.displaySymbol).toBe(
        'BTC'
      )

      ;(provider as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': RAW_POSITION },
        })
      )
      const event = listener.mock.calls[0][0]
      expect(event.data[0].market.baseAsset.displaySymbol).toBe('BTC')
      provider.close()
    })
  })
})
