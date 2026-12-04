import { readFileSync } from 'node:fs'
import type { PerpsSDKClient } from '@lifi/perps-sdk'
import {
  OrderStatus,
  OrderType,
  PositionSide,
  type SubscriptionEvent,
  TimeInForce,
} from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MARKETS_RESPONSE,
  PROVIDER_METADATA,
  RECORDED_ADDRESS,
  recordedBody,
  TESTNET_WS_URL,
} from '../../test/venueFixtures.js'
import { TxflowWsProvider } from './TxflowWsProvider.js'

const BACKEND = 'https://backend.test/v1/perps'
const CLIENT = { config: { apiUrl: BACKEND } } as PerpsSDKClient
const USER = RECORDED_ADDRESS.toLowerCase()

/** Recorded `/ws` frames from the TxFlow testnet, as the node sends them. */
const recordedFrames = (channel: string): string[] =>
  (
    JSON.parse(
      readFileSync(
        new URL(`../../test/fixtures/ws-${channel}.json`, import.meta.url),
        'utf8'
      )
    ) as unknown[]
  ).map((frame) => JSON.stringify(frame))

function setup() {
  const provider = new TxflowWsProvider(TESTNET_WS_URL, 'txflow', {}, CLIENT)
  // The socket never opens: subscribes send inline through the stub.
  const rws = Reflect.get(provider, 'rws')
  rws.close()
  const sent: Record<string, unknown>[] = []
  rws.send = (raw: string) => sent.push(JSON.parse(raw))
  rws.ready = vi.fn().mockResolvedValue(undefined)
  rws.getStatus = () => 'connected'
  const feed = (frame: string) =>
    Reflect.get(provider, 'handleMessage').call(provider, frame)
  return { provider, sent, feed, rws }
}

const collect = () => {
  const events: SubscriptionEvent[] = []
  return { events, listener: (event: SubscriptionEvent) => events.push(event) }
}

describe('TxflowWsProvider', () => {
  let infoReads: string[]
  let openOrders: { oid: number; tif: string }[]
  let fillPages: unknown[][]
  let detailsInFlight: number
  let maxDetailsInFlight: number

  beforeEach(() => {
    infoReads = []
    openOrders = []
    fillPages = []
    detailsInFlight = 0
    maxDetailsInFlight = 0
    vi.stubGlobal(
      'fetch',
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.startsWith(`${BACKEND}/markets`)) {
          return new Response(JSON.stringify(MARKETS_RESPONSE))
        }
        if (url.startsWith(`${BACKEND}/providers`)) {
          return new Response(
            JSON.stringify({ providers: [PROVIDER_METADATA] })
          )
        }
        expect(url).toBe('https://rpc.txflow-testnet.xyz/info')
        const body = JSON.parse(String(init?.body)) as { type: string }
        infoReads.push(body.type)
        if (body.type === 'orderDetails') {
          detailsInFlight += 1
          maxDetailsInFlight = Math.max(maxDetailsInFlight, detailsInFlight)
          await new Promise((resolve) => setTimeout(resolve, 1))
          detailsInFlight -= 1
        }
        if (body.type === 'userFills') {
          const data = { data: fillPages.shift() ?? [], hasMore: false }
          return new Response(JSON.stringify({ success: true, code: 0, data }))
        }
        const data =
          body.type === 'frontendOpenOrders'
            ? openOrders
            : { orderDetails: { order: { tif: 'Gtc' } } }
        return new Response(JSON.stringify({ success: true, code: 0, data }))
      }
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('pings every 10 seconds with the node ping frame', () => {
    const { rws } = setup()

    expect(Reflect.get(rws, 'pingIntervalMs')).toBe(10_000)
    expect(Reflect.get(rws, 'pingPayload')).toBe('{"method":"ping"}')
  })

  it('names the channel type at the top level of each subscribe frame', async () => {
    const { provider, sent } = setup()

    await provider.subscribe(
      { dex: 'txflow', channel: 'orderbook', marketId: '1' },
      () => {}
    )
    await provider.subscribe(
      { dex: 'txflow', channel: 'orderUpdates', address: RECORDED_ADDRESS },
      () => {}
    )

    expect(sent).toEqual([
      {
        method: 'subscribe',
        type: 'l2Book',
        subscription: { type: 'l2Book', coin: '1' },
      },
      {
        method: 'subscribe',
        type: 'orderUpdates',
        subscription: { type: 'orderUpdates', user: USER },
      },
      {
        method: 'subscribe',
        type: 'twapStates',
        subscription: { type: 'twapStates', user: USER },
      },
    ])
  })

  it('shares one clearinghouseState wire between positions and the account summary', async () => {
    const { provider, sent } = setup()

    const releasePositions = await provider.subscribe(
      { dex: 'txflow', channel: 'positions', address: RECORDED_ADDRESS },
      () => {}
    )
    const releaseSummary = await provider.subscribe(
      { dex: 'txflow', channel: 'accountSummary', address: RECORDED_ADDRESS },
      () => {}
    )
    vi.useFakeTimers()
    releasePositions()
    await vi.runAllTimersAsync()
    expect(sent).toHaveLength(1)
    releaseSummary()
    await vi.runAllTimersAsync()
    vi.useRealTimers()

    expect(sent.at(-1)).toEqual({
      method: 'unsubscribe',
      type: 'clearinghouseState',
      subscription: { type: 'clearinghouseState', user: USER },
    })
  })

  it('subscribes every wire again after a reconnect', async () => {
    const { provider, sent } = setup()
    await provider.subscribe(
      { dex: 'txflow', channel: 'marketContext', marketId: '1' },
      () => {}
    )
    await provider.subscribe(
      { dex: 'txflow', channel: 'trades', marketId: '1' },
      () => {}
    )
    sent.length = 0

    await Reflect.get(provider, 'replaySubs').call(provider)

    expect(sent.map((frame) => frame.type)).toEqual([
      'activeAssetCtx',
      'trades',
    ])
  })

  it('maps the market context and gives funding as a fraction', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'marketContext', marketId: '1' },
      listener
    )

    feed(recordedFrames('activeAssetCtx')[0] ?? '')

    expect(events[0]).toEqual({
      channel: 'marketContext',
      data: {
        provider: 'txflow',
        marketId: '1',
        markPrice: '59661.3',
        oraclePrice: '59661.3',
        midPrice: '59661.3',
        openInterest: '444.6908',
        // The node sends 0.2 % per hour.
        funding: { rate: '0.002', nextFundingTime: 1796040000000 },
      },
    })
  })

  it('keeps every market of allAssetCtxs in the markets context', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'marketsContext' },
      listener
    )

    feed(recordedFrames('allAssetCtxs')[0] ?? '')

    const event = events.at(-1)
    expect(event?.channel).toBe('marketsContext')
    expect(Object.keys(event?.data ?? {}).sort()).toEqual(['1', '16'])
  })

  it('routes the order book by the instrument id in the frame', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'orderbook', marketId: '1' },
      listener
    )

    feed(recordedFrames('l2Book')[0] ?? '')
    await vi.waitFor(() => expect(events).toHaveLength(1))

    expect(events[0]).toMatchObject({
      channel: 'orderbook',
      data: {
        marketId: '1',
        bids: [
          { price: '59661.3', size: '8.8495' },
          { price: '59661.2', size: '0.0083' },
          { price: '59661.1', size: '0.5056' },
        ],
        asks: [{ price: '59661.4', size: '1.3490' }, {}, {}],
      },
    })
  })

  it('routes the order book of a market that the stream did not see before', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'orderbook', marketId: '16' },
      listener
    )
    const frame = JSON.parse(recordedFrames('l2Book')[0] ?? '')
    frame.data.id = 16

    feed(JSON.stringify(frame))

    expect(events[0]).toMatchObject({
      channel: 'orderbook',
      data: { marketId: '16' },
    })
    expect(infoReads).toEqual([])
  })

  it('subscribes the wire again after a close', async () => {
    const { provider, sent } = setup()
    await provider.subscribe(
      { dex: 'txflow', channel: 'trades', marketId: '1' },
      () => {}
    )

    provider.close()
    await provider.subscribe(
      { dex: 'txflow', channel: 'trades', marketId: '1' },
      () => {}
    )

    expect(sent.map((frame) => frame.method)).toEqual([
      'subscribe',
      'subscribe',
    ])
  })

  it('maps public trades', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'trades', marketId: '1' },
      listener
    )

    feed(recordedFrames('trades')[0] ?? '')

    expect(events[0]).toEqual({
      channel: 'trades',
      data: [
        {
          provider: 'txflow',
          marketId: '1',
          price: '59633.8',
          size: '0.0003',
          timestamp: 1796038331724,
          side: 'buy',
          id: '200024321135',
        },
      ],
    })
  })

  it('reads the details of each off-book order once, at most four at a time', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'orderUpdates', address: RECORDED_ADDRESS },
      listener
    )
    const frame = JSON.parse(recordedFrames('orderUpdates')[1] ?? '') as {
      data: { order: { oid: number } }[]
    }
    const [row] = frame.data
    frame.data = [1, 1, 2, 3, 4, 5, 6].map((oid) => ({
      ...row,
      order: { ...row?.order, oid },
    })) as typeof frame.data

    feed(JSON.stringify(frame))
    await vi.waitFor(() => expect(events).toHaveLength(1))

    expect(infoReads.filter((type) => type === 'orderDetails')).toHaveLength(6)
    expect(maxDetailsInFlight).toBe(4)
  })

  it('upserts open orders and evicts cancelled ones', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'orderUpdates', address: RECORDED_ADDRESS },
      listener
    )

    openOrders = [{ oid: 263825110300, tif: 'GTC' }]
    const [placed, cancelled] = recordedFrames('orderUpdates')
    feed(placed ?? '')
    await vi.waitFor(() => expect(events).toHaveLength(1))
    openOrders = []
    feed(cancelled ?? '')
    await vi.waitFor(() => expect(events).toHaveLength(2))

    expect(infoReads).toEqual([
      'frontendOpenOrders',
      'frontendOpenOrders',
      'orderDetails',
    ])
    expect(events[0]).toMatchObject({
      channel: 'orderUpdates',
      data: {
        orders: [
          {
            orderId: '263825110300',
            clientOrderId: 'ws-1796038316933',
            type: OrderType.LIMIT,
            status: OrderStatus.OPEN,
            price: '41762.9',
            timeInForce: TimeInForce.GTC,
          },
        ],
        terminated: [],
      },
    })
    expect(events[1]).toMatchObject({
      data: {
        orders: [{ status: OrderStatus.CANCELLED }],
        terminated: ['263825110300'],
      },
    })
  })

  it('reads the time in force of a post-only order from the open orders', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'orderUpdates', address: RECORDED_ADDRESS },
      listener
    )
    openOrders = [{ oid: 263825110300, tif: 'ALO' }]

    feed(recordedFrames('orderUpdates')[0] ?? '')
    await vi.waitFor(() => expect(events).toHaveLength(1))

    expect(events[0]).toMatchObject({
      data: { orders: [{ timeInForce: TimeInForce.POST_ONLY }] },
    })
  })

  it('refuses order updates for a second address', async () => {
    const { provider } = setup()
    await provider.subscribe(
      { dex: 'txflow', channel: 'orderUpdates', address: RECORDED_ADDRESS },
      () => {}
    )

    await expect(
      provider.subscribe(
        {
          dex: 'txflow',
          channel: 'orderUpdates',
          address: '0x0000000000000000000000000000000000000001',
        },
        () => {}
      )
    ).rejects.toThrow('one address per provider')
  })

  it('switches order updates to a new address while the released one lingers', async () => {
    const { provider, sent } = setup()
    const other = '0x0000000000000000000000000000000000000001'
    const releaseFirst = await provider.subscribe(
      { dex: 'txflow', channel: 'orderUpdates', address: RECORDED_ADDRESS },
      () => {}
    )
    vi.useFakeTimers()
    try {
      releaseFirst()
      sent.length = 0

      await provider.subscribe(
        { dex: 'txflow', channel: 'orderUpdates', address: other },
        () => {}
      )

      expect(sent).toEqual([
        {
          method: 'unsubscribe',
          type: 'orderUpdates',
          subscription: { type: 'orderUpdates', user: USER },
        },
        {
          method: 'unsubscribe',
          type: 'twapStates',
          subscription: { type: 'twapStates', user: USER },
        },
        {
          method: 'subscribe',
          type: 'orderUpdates',
          subscription: { type: 'orderUpdates', user: other },
        },
        {
          method: 'subscribe',
          type: 'twapStates',
          subscription: { type: 'twapStates', user: other },
        },
      ])
      sent.length = 0
      await vi.runAllTimersAsync()
      expect(sent).toEqual([])
    } finally {
      vi.useRealTimers()
    }
  })

  it('frees order updates for a new address after a failed open', async () => {
    const { provider } = setup()
    const registry = Reflect.get(provider, 'registry')
    const sync = registry.sync.bind(registry)
    registry.sync = vi
      .fn()
      .mockRejectedValueOnce(new Error('markets down'))
      .mockImplementation(sync)

    await expect(
      provider.subscribe(
        { dex: 'txflow', channel: 'orderUpdates', address: RECORDED_ADDRESS },
        () => {}
      )
    ).rejects.toThrow('markets down')

    await expect(
      provider.subscribe(
        {
          dex: 'txflow',
          channel: 'orderUpdates',
          address: '0x0000000000000000000000000000000000000001',
        },
        () => {}
      )
    ).resolves.toBeTypeOf('function')
  })

  it('maps positions and the account summary from clearinghouseState', async () => {
    const { provider, feed } = setup()
    const positions = collect()
    const summary = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'positions', address: RECORDED_ADDRESS },
      positions.listener
    )
    await provider.subscribe(
      { dex: 'txflow', channel: 'accountSummary', address: RECORDED_ADDRESS },
      summary.listener
    )

    feed(recordedFrames('clearinghouseState')[0] ?? '')

    expect(positions.events[0]).toMatchObject({
      channel: 'positions',
      data: [
        { side: PositionSide.LONG, size: '0.0005', entryPrice: '59730.2' },
      ],
    })
    expect(summary.events[0]).toEqual({
      channel: 'accountSummary',
      data: {
        portfolioValue: '986.879106',
        availableMargin: '981.722664',
        marginUsed: '2.983067',
        unrealizedPnl: '-0.034425',
      },
    })
  })

  it('maps available to trade for the subscribed market', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      {
        dex: 'txflow',
        channel: 'availableToTrade',
        address: RECORDED_ADDRESS,
        marketId: '1',
      },
      listener
    )

    feed(recordedFrames('activeAssetData')[0] ?? '')

    expect(events[0]).toMatchObject({
      channel: 'availableToTrade',
      data: { marketId: '1', buy: '981.722664', sell: '981.722664' },
    })
  })

  it('ignores the pong reply', () => {
    const { feed } = setup()

    expect(() => feed('{"method":"PONG"}')).not.toThrow()
  })

  it('streams running TWAPs on the order updates channel and ends the ones that stop', async () => {
    const { provider, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'orderUpdates', address: RECORDED_ADDRESS },
      listener
    )

    const [running, empty] = recordedFrames('twapStates')
    feed(running!)
    feed(empty!)

    expect(events).toEqual([
      {
        channel: 'orderUpdates',
        data: {
          orders: [
            expect.objectContaining({
              orderId: '14752008745612008547',
              type: OrderType.TWAP,
              status: OrderStatus.PARTIALLY_FILLED,
              originalSize: '0.001',
              filledSize: '0.0001',
              remainingSize: '0.0009',
              averagePrice: '53811.9',
              durationSeconds: 300,
              startedAt: '2026-12-03T09:50:12.808Z',
            }),
          ],
          terminated: [],
        },
      },
      {
        channel: 'orderUpdates',
        data: { orders: [], terminated: ['14752008745612008547'] },
      },
    ])
  })

  it('emits the fills that userFills lists after a filled order update', async () => {
    const fills = (
      JSON.parse(recordedBody('userFills')) as { data: { data: unknown[] } }
    ).data.data
    fillPages = [fills.slice(1), fills]
    const { provider, sent, feed } = setup()
    const { events, listener } = collect()
    await provider.subscribe(
      { dex: 'txflow', channel: 'fills', address: RECORDED_ADDRESS },
      listener
    )
    expect(sent).toEqual([
      {
        method: 'subscribe',
        type: 'orderUpdates',
        subscription: { type: 'orderUpdates', user: USER },
      },
    ])
    expect(infoReads).toEqual(['userFills'])

    vi.useFakeTimers()
    try {
      feed(recordedFrames('orderUpdates-filled')[0]!)
      await vi.runAllTimersAsync()
    } finally {
      vi.useRealTimers()
    }

    // The fill was new at the second read; the other reads are cancelled.
    expect(infoReads.filter((type) => type === 'userFills')).toHaveLength(2)
    expect(events).toEqual([
      {
        channel: 'fills',
        data: [
          expect.objectContaining({
            id: String((fills[0] as { tid: number }).tid),
          }),
        ],
      },
    ])
  })
})
