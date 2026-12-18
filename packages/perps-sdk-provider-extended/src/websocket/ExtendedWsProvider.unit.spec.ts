import {
  createMemoryStorage,
  createPerpsClient,
  WS_CHANNEL_TEARDOWN_LINGER_MS,
} from '@lifi/perps-sdk'
import {
  LiquidationMethod,
  type OrderbookResponse,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  PositionSide,
  type SubscriptionEvent,
} from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { signingKey } from '../../test/fixtures/starkFixtures.js'
import {
  MARKETS_RESPONSE,
  OPEN_ORDERS,
  OPEN_POSITION,
  PROVIDER_METADATA,
  tradeRow,
  venueBody,
} from '../../test/venueFixtures.js'
import {
  ExtendedCredentialStore,
  type ExtendedCredentials,
} from '../auth/ExtendedCredentialStore.js'
import { DEFAULT_EXTENDED_API_URL } from '../constants.js'
import { ExtendedWsProvider } from './ExtendedWsProvider.js'

const ADDRESS = '0x1Ed5dAf4D58d3Dd03De489101167A1258a840340'
const CREDENTIALS: ExtendedCredentials = {
  starkPrivateKey: signingKey.starkPrivateKey,
  starkPublicKey: signingKey.starkPublicKey,
  accountId: '330870',
  positionId: '430876',
  apiKey: 'test-api-key',
}

async function setup(credentials: ExtendedCredentials | null = CREDENTIALS) {
  const storage = createMemoryStorage()
  const store = new ExtendedCredentialStore(storage, DEFAULT_EXTENDED_API_URL)
  if (credentials !== null) {
    await store.set(ADDRESS, credentials)
  }
  const provider = new ExtendedWsProvider(
    'ws://127.0.0.1:1',
    'extended',
    { storage },
    createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })
  )
  // The socket never opens: subscribes send inline through the stub.
  const rws = Reflect.get(provider, 'rws')
  rws.close()
  const sent: Record<string, unknown>[] = []
  rws.send = (raw: string) => sent.push(JSON.parse(raw))
  rws.ready = vi.fn().mockResolvedValue(undefined)
  rws.getStatus = () => 'connected'
  rws.reconnect = vi.fn()
  const feed = (frame: string) =>
    Reflect.get(provider, 'handleMessage').call(provider, frame)
  return { provider, store, sent, feed, rws }
}

const collect = () => {
  const events: SubscriptionEvent[] = []
  return { events, listener: (event: SubscriptionEvent) => events.push(event) }
}

/** Frame text as the venue sends it, with `seq` and the subscription name. */
const frame = (
  subscription: string,
  seq: number,
  type: string,
  data: unknown
) =>
  venueBody(data).replace(
    /^\{"status":"OK",/,
    `{"type":"${type}","seq":${seq},"subscription":"${subscription}",`
  )

describe('ExtendedWsProvider', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      async () => new Response(JSON.stringify(MARKETS_RESPONSE))
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('subscribes with a JSON-RPC frame for each public stream', async () => {
    const { provider, sent } = await setup()
    const { listener } = collect()

    await provider.subscribe(
      { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
      listener
    )
    await provider.subscribe(
      {
        dex: 'extended',
        channel: 'candle',
        marketId: 'BTC-USD',
        interval: '1d',
      },
      listener
    )

    expect(sent).toEqual([
      {
        jsonrpc: '2.0',
        id: '1',
        method: 'subscribe',
        params: {
          scope: 'orderbooks',
          selector: { market: 'ETH-USD', depth: 'full', rfqOnly: false },
        },
      },
      {
        jsonrpc: '2.0',
        id: '2',
        method: 'subscribe',
        params: {
          scope: 'candles',
          selector: { market: 'BTC-USD', type: 'last', interval: 'PT24H' },
        },
      },
    ])
  })

  it('refuses an interval that Extended does not stream', async () => {
    const { provider } = await setup()

    await expect(
      provider.subscribe(
        {
          dex: 'extended',
          channel: 'candle',
          marketId: 'BTC-USD',
          interval: '3m',
        },
        () => {}
      )
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  describe('orderbook', () => {
    // Levels from a live ETH-USD snapshot and its next deltas.
    const SNAPSHOT = {
      t: 'SNAPSHOT',
      m: 'ETH-USD',
      b: [
        { q: '0.462', p: '1758.7' },
        { q: '22.075', p: '1758.8' },
      ],
      a: [
        { q: '27.862', p: '1759.1' },
        { q: '22.085', p: '1758.9' },
      ],
      d: 'f',
    }

    it.each([
      ['uses the backend fee schedule in a streamed quote', PROVIDER_METADATA],
      [
        'rejects a quote subscription without a backend fee schedule',
        { ...PROVIDER_METADATA, active: false, rules: null },
      ],
    ])('%s', async (_title, metadata) => {
      vi.stubGlobal('fetch', async (input: RequestInfo | URL) => {
        const path = new URL(input.toString()).pathname
        if (path.endsWith('/providers')) {
          return new Response(JSON.stringify({ providers: [metadata] }))
        }
        if (path.endsWith('/marketsContext')) {
          return new Response(
            JSON.stringify({
              prices: [
                {
                  provider: 'extended',
                  marketId: 'BTC-USD',
                  markPrice: '64000',
                },
              ],
            })
          )
        }
        return new Response(JSON.stringify(MARKETS_RESPONSE))
      })
      const { provider, feed } = await setup(null)
      const listener = vi.fn()
      try {
        const subscription = provider.subscribeQuote(
          { type: 'perps', symbol: 'BTC', side: 'buy', size: '1000' },
          listener
        )
        if (metadata.rules === null) {
          await expect(subscription).rejects.toMatchObject({
            code: PerpsErrorCode.SDKError,
            message: 'No public base fee tier for extended perps markets.',
            tool: 'extended',
          })
          return
        }
        await subscription
        feed(
          frame('orderbooks.BTC-USD', 1, 'ORDERBOOKS.SNAPSHOT', {
            ...SNAPSHOT,
            m: 'BTC-USD',
            b: [{ q: '1', p: '63999' }],
            a: [{ q: '1', p: '64000' }],
          })
        )
        expect(listener).toHaveBeenCalledWith(
          expect.objectContaining({ feeTier: { maker: '0', taker: '0.00035' } })
        )
      } finally {
        provider.close()
      }
    })

    const lastBook = (events: SubscriptionEvent[]) =>
      events.at(-1)?.data as OrderbookResponse

    it('keeps the book from a snapshot and its deltas, best price first', async () => {
      const { provider, feed } = await setup()
      const { events, listener } = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
        listener
      )

      feed(frame('orderbooks.ETH-USD', 1, 'ORDERBOOKS.SNAPSHOT', SNAPSHOT))
      expect(lastBook(events)).toMatchObject({
        bids: [
          { price: '1758.8', size: '22.075' },
          { price: '1758.7', size: '0.462' },
        ],
        asks: [
          { price: '1758.9', size: '22.085' },
          { price: '1759.1', size: '27.862' },
        ],
      })

      feed(
        frame('orderbooks.ETH-USD', 2, 'ORDERBOOKS.DELTA', {
          t: 'DELTA',
          m: 'ETH-USD',
          b: [
            { q: '0.462', p: '1758.8', c: '22.537' },
            { q: '-0.462', p: '1758.7', c: '0' },
          ],
          a: [],
          d: 'f',
        })
      )
      expect(lastBook(events).bids).toEqual([
        { price: '1758.8', size: '22.537' },
      ])
    })

    it('applies a delta to the snapshot level at the same price, however spelled', async () => {
      const { provider, feed } = await setup()
      const { events, listener } = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
        listener
      )

      feed(
        frame('orderbooks.ETH-USD', 1, 'ORDERBOOKS.SNAPSHOT', {
          ...SNAPSHOT,
          b: [
            { q: '1', p: '46664.000000' },
            { q: '5', p: '9.000000' },
            { q: '6', p: '10.000000' },
            { q: '2', p: '0.10130' },
          ],
          a: [
            { q: '3', p: '46665.000000' },
            { q: '4', p: '46666.500000' },
            { q: '7', p: '100000.000000' },
          ],
        })
      )
      feed(
        frame('orderbooks.ETH-USD', 2, 'ORDERBOOKS.DELTA', {
          t: 'DELTA',
          m: 'ETH-USD',
          b: [
            { q: '-1', p: '46664', c: '0' },
            { q: '1', p: '0.1013', c: '3' },
          ],
          a: [
            { q: '1', p: '46665', c: '4' },
            { q: '-4', p: '46666.5', c: '0' },
          ],
        })
      )

      expect(lastBook(events)).toMatchObject({
        bids: [
          { price: '10', size: '6' },
          { price: '9', size: '5' },
          { price: '0.1013', size: '3' },
        ],
        asks: [
          { price: '46665', size: '4' },
          { price: '100000', size: '7' },
        ],
      })
    })

    it('skips a level whose price is not a decimal', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const { provider, feed } = await setup()
      const { events, listener } = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
        listener
      )

      feed(frame('orderbooks.ETH-USD', 1, 'ORDERBOOKS.SNAPSHOT', SNAPSHOT))
      feed(
        frame('orderbooks.ETH-USD', 2, 'ORDERBOOKS.DELTA', {
          t: 'DELTA',
          m: 'ETH-USD',
          b: [
            { q: '1', p: 'abc', c: '1' },
            { q: '1', c: '1' },
          ],
          a: [],
        })
      )

      expect(lastBook(events).bids).toEqual([
        { price: '1758.8', size: '22.075' },
        { price: '1758.7', size: '0.462' },
      ])
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('`p`'))
    })

    it('emits copies of the levels it keeps', async () => {
      const { provider, feed } = await setup()
      const { events, listener } = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
        listener
      )

      feed(frame('orderbooks.ETH-USD', 1, 'ORDERBOOKS.SNAPSHOT', SNAPSHOT))
      lastBook(events).bids[0].size = '999'
      feed(
        frame('orderbooks.ETH-USD', 2, 'ORDERBOOKS.DELTA', {
          t: 'DELTA',
          m: 'ETH-USD',
          b: [],
          a: [],
        })
      )

      expect(lastBook(events).bids[0]).toEqual({
        price: '1758.8',
        size: '22.075',
      })
    })

    it('ignores a delta that arrives before any snapshot', async () => {
      const { provider, feed } = await setup()
      const { events, listener } = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
        listener
      )

      feed(
        frame('orderbooks.ETH-USD', 1, 'ORDERBOOKS.DELTA', {
          t: 'DELTA',
          m: 'ETH-USD',
          b: [{ q: '1', p: '1758.8', c: '1' }],
          a: [],
        })
      )

      expect(events).toEqual([])
    })

    it('reconnects on a gap in the connection sequence', async () => {
      const { provider, feed, rws } = await setup()
      await provider.subscribe(
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
        () => {}
      )

      feed(frame('orderbooks.ETH-USD', 1, 'ORDERBOOKS.SNAPSHOT', SNAPSHOT))
      feed(frame('orderbooks.ETH-USD', 3, 'ORDERBOOKS.SNAPSHOT', SNAPSHOT))

      expect(rws.reconnect).toHaveBeenCalledTimes(1)
    })

    it('starts the sequence again on the next connection', async () => {
      const { provider, feed, rws } = await setup()
      const { events, listener } = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
        listener
      )
      feed(frame('orderbooks.ETH-USD', 1, 'ORDERBOOKS.SNAPSHOT', SNAPSHOT))
      feed(frame('orderbooks.ETH-USD', 3, 'ORDERBOOKS.SNAPSHOT', SNAPSHOT))

      for (const onClose of Reflect.get(rws, 'listeners').close) {
        onClose(1006, '')
      }
      feed(frame('orderbooks.ETH-USD', 0, 'ORDERBOOKS.SNAPSHOT', SNAPSHOT))
      feed(
        frame('orderbooks.ETH-USD', 1, 'ORDERBOOKS.DELTA', {
          t: 'DELTA',
          m: 'ETH-USD',
          b: [{ q: '-0.462', p: '1758.7', c: '0' }],
          a: [],
        })
      )

      expect(rws.reconnect).toHaveBeenCalledTimes(1)
      expect(lastBook(events).bids).toEqual([
        { price: '1758.8', size: '22.075' },
      ])
    })
  })

  it('merges mark price and funding into the market context', async () => {
    const { provider, feed } = await setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'extended', channel: 'marketContext', marketId: 'BTC-USD' },
      listener
    )

    feed(
      frame('funding-rates.BTC-USD', 1, 'FUNDING_RATES', {
        m: 'BTC-USD',
        f: '0.000013',
        T: 1795013083107,
      })
    )
    feed(
      frame('prices.mark.BTC-USD', 2, 'PRICES.MP', {
        m: 'BTC-USD',
        p: '63132.596699000001',
        ts: 0,
      })
    )

    expect(events).toEqual([
      {
        channel: 'marketContext',
        data: {
          provider: 'extended',
          marketId: 'BTC-USD',
          markPrice: '63132.596699000001',
          funding: { rate: '0.000013', nextFundingTime: 1795014000000 },
        },
      },
    ])
  })

  it('keeps public trade ids above 2^53 exact', async () => {
    const { provider, feed } = await setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'extended', channel: 'trades', marketId: 'BTC-USD' },
      listener
    )

    feed(
      '{"type":"TRADES","data":[{"i":2123065412999450626,"m":"BTC-USD","S":"BUY","tT":"TRADE","T":1795013213764,"p":"63180","q":"0.00012"}],"ts":1795013269715,"seq":0,"subscription":"trades.BTC-USD"}'
    )

    expect(events[0]).toEqual({
      channel: 'trades',
      data: [
        {
          provider: 'extended',
          marketId: 'BTC-USD',
          price: '63180',
          size: '0.00012',
          timestamp: 1795013213764,
          side: 'buy',
          id: '2123065412999450626',
        },
      ],
    })
  })

  it('routes candles by their subscription', async () => {
    const { provider, feed } = await setup()
    const { events, listener } = collect()
    await provider.subscribe(
      {
        dex: 'extended',
        channel: 'candle',
        marketId: 'BTC-USD',
        interval: '1m',
      },
      listener
    )

    feed(
      frame('candles.last.BTC-USD.PT1M', 1, 'CANDLES', [
        {
          o: '63163',
          l: '63104.5',
          h: '63241.5',
          c: '63173.5',
          v: '0.16222',
          T: 1795013220000,
        },
      ])
    )

    expect(events).toEqual([
      {
        channel: 'candle',
        data: {
          t: 1795013220000,
          o: '63163',
          h: '63241.5',
          l: '63104.5',
          c: '63173.5',
          v: '0.16222',
        },
      },
    ])
  })

  describe('account channels', () => {
    it('require the setup when this device holds no credentials', async () => {
      const { provider, sent } = await setup(null)

      await expect(
        provider.subscribe(
          { dex: 'extended', channel: 'positions', address: ADDRESS },
          () => {}
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
      expect(sent).toEqual([])
    })

    it('share one account subscription that carries the API key', async () => {
      const { provider, sent } = await setup()

      await provider.subscribe(
        { dex: 'extended', channel: 'positions', address: ADDRESS },
        () => {}
      )
      await provider.subscribe(
        { dex: 'extended', channel: 'orderUpdates', address: ADDRESS },
        () => {}
      )

      expect(sent).toEqual([
        {
          jsonrpc: '2.0',
          id: '1',
          method: 'subscribe',
          params: {
            scope: 'account',
            selector: { account: '330870' },
            apiKey: 'test-api-key',
          },
        },
      ])
    })

    it.each([
      ['account', { dex: 'extended', channel: 'positions', address: ADDRESS }],
      [
        'orderbook',
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
      ],
    ] as const)('leave no %s wire to replay when the connection fails during the open', async (_label, sub) => {
      const { provider, sent, rws } = await setup()
      rws.ready.mockRejectedValueOnce(new Error('connection failed'))

      await expect(provider.subscribe(sub, () => {})).rejects.toThrow(
        'connection failed'
      )
      expect(Reflect.get(provider, 'wireSubs').size).toBe(0)

      sent.length = 0
      await provider.subscribe(sub, () => {})
      expect(sent.map(({ method }) => method)).toEqual(['subscribe'])
    })

    it('map the account frames to positions, orders and the summary', async () => {
      const { provider, feed } = await setup()
      const positions = collect()
      const orders = collect()
      const summary = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'positions', address: ADDRESS },
        positions.listener
      )
      await provider.subscribe(
        { dex: 'extended', channel: 'orderUpdates', address: ADDRESS },
        orders.listener
      )
      await provider.subscribe(
        { dex: 'extended', channel: 'accountSummary', address: ADDRESS },
        summary.listener
      )

      feed(
        frame('account.330870', 0, 'ACCOUNT.ORDER', {
          isSnapshot: true,
          orders: OPEN_ORDERS,
        })
      )
      feed(
        frame('account.330870', 1, 'ACCOUNT.POSITION', {
          isSnapshot: true,
          positions: [OPEN_POSITION],
        })
      )
      feed(
        frame('account.330870', 2, 'ACCOUNT.BALANCE', {
          isSnapshot: true,
          balance: {
            collateralName: 'USD',
            balance: '100',
            equity: '140',
            availableForTrade: '76',
            availableForWithdrawal: '76',
            unrealisedPnl: '40',
            initialMargin: '64',
            updatedTime: 1794998617564,
          },
        })
      )
      feed(
        frame('account.330870', 3, 'ACCOUNT.POSITION', {
          isSnapshot: false,
          positions: [{ ...OPEN_POSITION, status: 'CLOSED' }],
        })
      )
      feed(
        frame('account.330870', 4, 'ACCOUNT.POSITION', {
          isSnapshot: false,
          positions: [OPEN_POSITION],
        })
      )
      feed(
        frame('account.330870', 5, 'ACCOUNT.POSITION', {
          isSnapshot: false,
          positions: [{ ...OPEN_POSITION, size: '0' }],
        })
      )

      expect(
        orders.events[0]?.channel === 'orderUpdates' &&
          orders.events[0].data.orders.map((order) => [
            order.orderId,
            order.type,
            order.status,
          ])
      ).toEqual([
        ['2123010000000000002', OrderType.TAKE_PROFIT_LIMIT, OrderStatus.OPEN],
        ['2123010000000000002', OrderType.STOP_MARKET, OrderStatus.OPEN],
        ['2123010000000000003', OrderType.STOP_LIMIT, OrderStatus.OPEN],
      ])
      expect(positions.events.map((event) => event.data)).toEqual([
        [
          expect.objectContaining({
            side: PositionSide.LONG,
            size: '0.01',
            marginUsed: '64',
          }),
        ],
        [],
        [expect.objectContaining({ size: '0.01' })],
        [],
      ])
      expect(summary.events).toEqual([
        {
          channel: 'accountSummary',
          data: {
            portfolioValue: '140',
            availableMargin: '76',
            marginUsed: '64',
            unrealizedPnl: '40',
          },
        },
      ])
    })

    describe('a refused subscribe', () => {
      const refuse = (
        sent: Record<string, unknown>[],
        scope: string,
        code?: number
      ) => {
        const request = sent.find(
          (frame) =>
            frame.method === 'subscribe' &&
            (frame.params as { scope: string }).scope === scope
        )
        return JSON.stringify({
          id: request?.id,
          error: { code, message: 'Refused' },
          jsonrpc: '2.0',
        })
      }

      it('rejects the public channel with the Extended code and drops its wire', async () => {
        const { provider, feed, sent } = await setup()
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const onError = vi.fn()
        await provider.subscribe(
          { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
          () => {},
          undefined,
          onError
        )

        feed(refuse(sent, 'orderbooks', 1001))

        expect(onError).toHaveBeenCalledTimes(1)
        expect(onError.mock.calls[0][0]).toMatchObject({
          code: PerpsErrorCode.ExchangeRejected,
          tool: 'extended',
          message: expect.stringContaining('Refused (code 1001)'),
        })
        expect(Reflect.get(provider, 'wireSubs').size).toBe(0)
        expect(sent.map(({ method }) => method)).toEqual(['subscribe'])
        expect(log).not.toHaveBeenCalled()
      })

      it('leaves the code out of the message when the reply has no code', async () => {
        const { provider, feed, sent } = await setup()
        const onError = vi.fn()
        await provider.subscribe(
          { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
          () => {},
          undefined,
          onError
        )

        feed(refuse(sent, 'orderbooks'))

        expect(onError.mock.calls[0][0].message).toBe(
          'Extended refused the orderbooks.ETH-USD subscription: Refused.'
        )
      })

      it('rejects a two-wire channel once and drops both wires', async () => {
        const { provider, feed, sent } = await setup()
        const onError = vi.fn()
        await provider.subscribe(
          { dex: 'extended', channel: 'marketsContext' },
          () => {},
          undefined,
          onError
        )

        feed(refuse(sent, 'funding-rates', 1001))

        expect(onError).toHaveBeenCalledTimes(1)
        expect(onError.mock.calls[0][0].code).toBe(
          PerpsErrorCode.ExchangeRejected
        )
        expect(sent.at(-1)).toMatchObject({
          method: 'unsubscribe',
          params: { subscription: 'prices.mark.all' },
        })
        expect(Reflect.get(provider, 'wireSubs').size).toBe(0)
      })

      it('ignores a late refusal of an earlier request when the channel opened again', async () => {
        const { provider, feed, sent } = await setup()
        const log = vi.spyOn(console, 'error').mockImplementation(() => {})
        const unsubscribe = await provider.subscribe(
          { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
          () => {},
          undefined,
          () => {}
        )
        vi.useFakeTimers()
        unsubscribe()
        await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS)
        vi.useRealTimers()
        const onError = vi.fn()
        await provider.subscribe(
          { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
          () => {},
          undefined,
          onError
        )
        expect(sent.map(({ method }) => method)).toEqual([
          'subscribe',
          'unsubscribe',
          'subscribe',
        ])

        feed(refuse(sent, 'orderbooks', 1001))

        expect(onError).not.toHaveBeenCalled()
        expect(Reflect.get(provider, 'wireSubs').size).toBe(1)
        expect(log).toHaveBeenCalledTimes(1)
      })

      it('does not replay the refused wire on reconnect', async () => {
        const { provider, feed, sent } = await setup()
        await provider.subscribe(
          { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
          () => {},
          undefined,
          () => {}
        )
        feed(refuse(sent, 'orderbooks', 1001))

        sent.length = 0
        await Reflect.get(provider, 'replaySubs').call(provider)

        expect(sent).toEqual([])
      })

      it('keeps a channel on another wire open', async () => {
        const { provider, feed, sent } = await setup()
        const trades = collect()
        const onTradesError = vi.fn()
        await provider.subscribe(
          { dex: 'extended', channel: 'trades', marketId: 'BTC-USD' },
          trades.listener,
          undefined,
          onTradesError
        )
        await provider.subscribe(
          { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
          () => {},
          undefined,
          () => {}
        )

        feed(refuse(sent, 'orderbooks', 1001))
        feed(
          '{"type":"TRADES","data":[{"i":1,"m":"BTC-USD","S":"BUY","tT":"TRADE","T":1795013213764,"p":"63180","q":"0.00012"}],"ts":1795013269715,"seq":0,"subscription":"trades.BTC-USD"}'
        )

        expect(onTradesError).not.toHaveBeenCalled()
        expect(trades.events).toHaveLength(1)
      })

      it('rejects the account channels on another code and keeps the credentials', async () => {
        const { provider, feed, sent, store } = await setup()
        const onError = vi.fn()
        await provider.subscribe(
          { dex: 'extended', channel: 'positions', address: ADDRESS },
          () => {},
          undefined,
          onError
        )
        await provider.subscribe(
          { dex: 'extended', channel: 'fills', address: ADDRESS },
          () => {},
          undefined,
          onError
        )

        feed(refuse(sent, 'account', 429))

        expect(onError.mock.calls.map(([error]) => error.code)).toEqual([
          PerpsErrorCode.ExchangeRejected,
          PerpsErrorCode.ExchangeRejected,
        ])
        expect(Reflect.get(provider, 'wireSubs').size).toBe(0)
        expect(await store.get(ADDRESS)).not.toBeNull()
      })
    })

    it('map a TWAP order frame', async () => {
      const { provider, feed } = await setup()
      const orders = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'orderUpdates', address: ADDRESS },
        orders.listener
      )

      feed(
        frame('account.330870', 0, 'ACCOUNT.ORDER', {
          isSnapshot: true,
          orders: [
            {
              ...OPEN_ORDERS[1],
              type: 'TWAP',
              status: 'NEW',
              twap: {
                durationSeconds: 600,
                frequencySeconds: 30,
                randomise: true,
              },
            },
          ],
        })
      )

      expect(
        orders.events[0]?.channel === 'orderUpdates' &&
          orders.events[0].data.orders
      ).toMatchObject([
        {
          orderId: '2123010000000000003',
          type: OrderType.TWAP,
          status: OrderStatus.OPEN,
          filledSize: '0',
          durationSeconds: 600,
        },
      ])
    })

    it('mark the taker side of liquidation and deleverage trades on the fills stream', async () => {
      const { provider, feed } = await setup()
      const fills = collect()
      await provider.subscribe(
        { dex: 'extended', channel: 'fills', address: ADDRESS },
        fills.listener
      )

      feed(
        frame('account.330870', 0, 'ACCOUNT.TRADE', {
          trades: [
            tradeRow('2123010000000000011', 'TRADE'),
            tradeRow('2123010000000000012', 'LIQUIDATION'),
            tradeRow('2123010000000000013', 'DELEVERAGE'),
            tradeRow('2123010000000000014', 'DELEVERAGE', false),
          ],
        })
      )

      expect(fills.events).toHaveLength(1)
      const [event] = fills.events
      expect(
        event.channel === 'fills' &&
          event.data.map((fill) => [fill.id, fill.liquidation])
      ).toStrictEqual([
        ['2123010000000000011', undefined],
        ['2123010000000000012', {}],
        ['2123010000000000013', { method: LiquidationMethod.DELEVERAGE }],
        ['2123010000000000014', undefined],
      ])
    })

    it('reject every account channel and remove the credentials when Extended refuses the key', async () => {
      const { provider, feed, store } = await setup()
      const onError = vi.fn()
      await provider.subscribe(
        { dex: 'extended', channel: 'positions', address: ADDRESS },
        () => {},
        undefined,
        onError
      )
      await provider.subscribe(
        { dex: 'extended', channel: 'fills', address: ADDRESS },
        () => {},
        undefined,
        onError
      )

      feed(
        '{"id":"1","error":{"code":-32602,"message":"Invalid auth token"},"jsonrpc":"2.0"}'
      )
      await vi.waitFor(() => expect(onError).toHaveBeenCalledTimes(2))

      expect(onError.mock.calls.map(([error]) => error.code)).toEqual([
        PerpsErrorCode.Unauthorized,
        PerpsErrorCode.Unauthorized,
      ])
      expect(await store.get(ADDRESS)).toBeNull()
    })

    it('keeps a newer API key when Extended refuses the earlier one late, and subscribes with it', async () => {
      const { provider, feed, store, sent } = await setup()
      const onError = vi.fn()
      await provider.subscribe(
        { dex: 'extended', channel: 'positions', address: ADDRESS },
        () => {},
        undefined,
        onError
      )
      const renewed = { ...CREDENTIALS, apiKey: 'new-api-key' }
      await store.set(ADDRESS, renewed)

      feed(
        '{"id":"1","error":{"code":-32602,"message":"Invalid auth token"},"jsonrpc":"2.0"}'
      )
      await vi.waitFor(() => expect(sent).toHaveLength(2))

      expect(sent[1]).toMatchObject({
        id: '2',
        method: 'subscribe',
        params: { scope: 'account', apiKey: 'new-api-key' },
      })
      expect(onError).not.toHaveBeenCalled()
      expect(await store.get(ADDRESS)).toEqual(renewed)
    })

    it('keeps the credentials when Extended refuses a market subscription', async () => {
      const { provider, feed, store } = await setup()
      vi.spyOn(console, 'error').mockImplementation(() => undefined)
      await provider.subscribe(
        { dex: 'extended', channel: 'orderbook', marketId: 'ETH-USD' },
        () => {}
      )

      feed(
        '{"id":"1","error":{"code":-32602,"message":"Invalid params"},"jsonrpc":"2.0"}'
      )
      await Promise.resolve()

      expect(await store.get(ADDRESS)).toEqual(CREDENTIALS)
    })
  })
})
