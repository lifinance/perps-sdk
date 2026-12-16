import { createPerpsClient } from '@lifi/perps-sdk'
import { OrderStatus, PerpsErrorCode } from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_IDX,
  BTC_LOGO,
  connectedProvider,
  freshClient,
  inject,
  type LighterWsProviderInternals,
  makeProvider,
  RAW_ORDER,
  RAW_POSITION,
  seedAccountAndMarkets,
  TEST_ADDR,
} from '../../test/LighterWsProviderFixtures.js'
import { LIGHTER_PROVIDER_KEY, LIGHTER_RH_PROVIDER_KEY } from '../constants.js'
import { lighterProvider, lighterRhProvider } from '../LighterProvider.js'
import { mapFill, mapOrder } from '../utils/index.js'
import { LighterWsProvider } from './LighterWsProvider.js'

const RAW_TRADE = {
  trade_id: 1,
  trade_id_str: '1',
  tx_hash: '0xabc',
  type: 'trade',
  market_id: 0,
  size: '0.5',
  price: '50000',
  usd_amount: '25000',
  ask_id: 1,
  bid_id: 2,
  ask_id_str: '1',
  bid_id_str: '2',
  ask_client_id_str: '0',
  bid_client_id_str: '0',
  ask_account_id: 99,
  bid_account_id: 42,
  is_maker_ask: true,
  block_height: 100,
  timestamp: 1000,
  taker_fee: 0,
  maker_fee: 0,
  // µs, not ms. This block keeps every clock on one small synthetic scale, so
  // the µs field stays 1000x the `timestamp` ms field above rather than
  // jumping to a real 16-digit epoch that would contradict its own row.
  transaction_time: 1_000_000,
}

const UNSAFE_ORDER_ID = '9570149379440277'

const UNSAFE_ORDER_ID_PARSED = 9570149379440276

describe('LighterWsProvider', () => {
  describe.each([
    LIGHTER_PROVIDER_KEY,
    LIGHTER_RH_PROVIDER_KEY,
  ])('public positions on %s', (providerKey) => {
    const positionsSub = {
      channel: 'positions',
      dex: providerKey,
      address: TEST_ADDR,
    } as const
    const ordersSub = {
      channel: 'orderUpdates',
      dex: providerKey,
      address: TEST_ADDR,
    } as const
    const positionsSubscribeFrame = {
      type: 'subscribe',
      channel: `account_all_positions/${ACCOUNT_IDX}`,
    }
    const positionsUpdate = JSON.stringify({
      type: 'update/account_all_positions',
      channel: `account_all_positions:${ACCOUNT_IDX}`,
      positions: { '0': RAW_POSITION },
    })
    const ordersUpdate = JSON.stringify({
      type: 'update/account_all_orders',
      channel: `account_all_orders:${ACCOUNT_IDX}`,
      orders: { '0': [RAW_ORDER] },
    })
    const tokenProvider = (
      resolveAuthToken: () => Promise<string | undefined>
    ) =>
      new LighterWsProvider(
        'ws://127.0.0.1:1',
        providerKey,
        { resolveAuthToken },
        freshClient()
      )

    it.each([
      [
        'without an auth resolver or a Lighter plugin',
        () =>
          new LighterWsProvider(
            'ws://127.0.0.1:1',
            providerKey,
            {},
            freshClient()
          ),
      ],
      [
        'when the resolver yields no token',
        () => tokenProvider(async () => undefined),
      ],
      [
        'when the Lighter plugin holds no token',
        () =>
          new LighterWsProvider(
            'ws://127.0.0.1:1',
            providerKey,
            {},
            createPerpsClient({
              integrator: 'test-app',
              apiKey: 'test-key',
              providers: [
                providerKey === LIGHTER_RH_PROVIDER_KEY
                  ? lighterRhProvider()
                  : lighterProvider(),
              ],
            })
          ),
      ],
    ])('subscribes account_all_positions without auth %s', async (_, create) => {
      const { p, internals, send } = connectedProvider(create())
      const listener = vi.fn()

      await p.subscribe(positionsSub, listener)
      internals.handleMessage(positionsUpdate)

      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        positionsSubscribeFrame,
      ])
      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data).toMatchObject([
        { market: { id: '0' }, size: '1' },
      ])
      p.close()
    })

    it('replays positions without auth after the token is deleted, and reports SetupRequired to order listeners only', async () => {
      let token: string | undefined = 'read-token'
      const { p, internals, send } = connectedProvider(
        tokenProvider(async () => token)
      )
      const positions = vi.fn()
      const positionsError = vi.fn()
      const orders = vi.fn()
      const ordersError = vi.fn()
      await p.subscribe(positionsSub, positions, undefined, positionsError)
      await p.subscribe(ordersSub, orders, undefined, ordersError)
      token = undefined
      send.mockClear()

      await internals.replaySubs()
      internals.handleMessage(positionsUpdate)
      internals.handleMessage(ordersUpdate)

      expect(ordersError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.SetupRequired })
      )
      expect(positionsError).not.toHaveBeenCalled()
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        positionsSubscribeFrame,
      ])
      expect(positions).toHaveBeenCalledOnce()
      expect(orders).not.toHaveBeenCalled()
      p.close()
    })

    it('reports an account_all_orders auth rejection as Unauthorized to order listeners and keeps positions', async () => {
      const { p, internals, send } = connectedProvider(
        tokenProvider(async () => 'read-token')
      )
      const positions = vi.fn()
      const positionsError = vi.fn()
      const ordersError = vi.fn()
      await p.subscribe(positionsSub, positions, undefined, positionsError)
      await p.subscribe(ordersSub, vi.fn(), undefined, ordersError)
      send.mockClear()

      internals.handleMessage(
        JSON.stringify({
          error: {
            code: 20013,
            message: `invalid auth: account_all_orders:${ACCOUNT_IDX}`,
          },
        })
      )
      internals.handleMessage(positionsUpdate)

      expect(ordersError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
      )
      expect(positionsError).not.toHaveBeenCalled()
      expect(send).not.toHaveBeenCalled()
      expect([...internals.wireSubs.keys()]).toEqual([
        `account_all_positions/${ACCOUNT_IDX}`,
      ])
      expect(positions).toHaveBeenCalledOnce()

      await internals.replaySubs()
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        positionsSubscribeFrame,
      ])
      p.close()
    })
  })

  it('reports connection status to the subscriber onStatus and forwards transitions', async () => {
    const provider = makeProvider()
    ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
    ;(provider as any).rws.send = vi.fn()
    const onStatus = vi.fn()
    const unsubscribe = await provider.subscribe(
      { channel: 'marketsContext', dex: 'lighter' },
      vi.fn(),
      onStatus
    )

    // Current status delivered synchronously; socket starts reconnecting.
    expect(onStatus).toHaveBeenLastCalledWith('reconnecting')

    // The provider bridges the underlying rws status to its subscribers.
    for (const fn of (provider as any).statusListeners.keys()) {
      fn('disconnected')
    }
    expect(onStatus).toHaveBeenLastCalledWith('disconnected')

    unsubscribe()
    expect((provider as any).statusListeners.size).toBe(0)
    provider.close()
  })

  it('delivers status to each active subscription and drops it on unsubscribe', async () => {
    const provider = makeProvider()
    ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
    ;(provider as any).rws.send = vi.fn()
    const onStatusA = vi.fn()
    const onStatusB = vi.fn()

    const unsubA = await provider.subscribe(
      { channel: 'marketsContext', dex: 'lighter' },
      vi.fn(),
      onStatusA
    )
    await provider.subscribe(
      { channel: 'orderbook', dex: 'lighter', marketId: '5' },
      vi.fn(),
      onStatusB
    )

    unsubA()
    onStatusA.mockClear()
    onStatusB.mockClear()

    for (const fn of (provider as any).statusListeners.keys()) {
      fn('reconnecting')
    }
    expect(onStatusA).not.toHaveBeenCalled()
    expect(onStatusB).toHaveBeenCalledWith('reconnecting')
    provider.close()
  })

  it('stops delivering data to a listener after it unsubscribes', async () => {
    const provider = makeProvider()
    ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
    ;(provider as any).rws.send = vi.fn()
    const listener = vi.fn()

    const unsubscribe = await provider.subscribe(
      { channel: 'marketsContext', dex: 'lighter' },
      listener
    )
    unsubscribe()
    listener.mockClear()

    ;(provider as any).handleMessage(
      JSON.stringify({
        type: 'update/market_stats',
        market_stats: { '0': { market_id: 0, last_trade_price: '50000' } },
      })
    )
    expect(listener).not.toHaveBeenCalled()
    provider.close()
  })

  it('rejects spotBalances which Lighter does not expose', async () => {
    const provider = makeProvider()
    await expect(
      provider.subscribe(
        {
          channel: 'spotBalances',
          dex: 'lighter',
          address: '0x1234567890123456789012345678901234567890',
        },
        () => {}
      )
    ).rejects.toThrow(/does not support channel: spotBalances/)
    provider.close()
  })

  it('rejects availableToTrade which Lighter does not expose', async () => {
    const provider = makeProvider()
    await expect(
      provider.subscribe(
        {
          channel: 'availableToTrade',
          dex: 'lighter',
          address: '0x1234567890123456789012345678901234567890',
          marketId: '1',
        },
        () => {}
      )
    ).rejects.toThrow(/does not support channel: availableToTrade/)
    provider.close()
  })

  describe('handleMessage — auth channels (indexed-by-market format)', () => {
    it('emits orderUpdates when orders arrive as { marketIndex: [Order] } object', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: { '0': [RAW_ORDER] },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('orderUpdates')
      expect(event.data.orders).toHaveLength(1)
      expect(event.data.orders[0].orderId).toBe('1')
      expect(event.data.orders[0].originalSize).toBe('1.0')
      expect(event.data.orders[0].remainingSize).toBe('1.0')
      p.close()
    })

    it('emits partial fills and terminal rows with their eviction ids', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: {
            '0': [
              {
                ...RAW_ORDER,
                remaining_base_amount: '0.4',
                filled_base_amount: '0.6',
              },
              {
                ...RAW_ORDER,
                order_index: 2,
                order_id: '2',
                status: 'canceled-expired',
              },
            ],
          },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.orders[0].originalSize).toBe('1.0')
      expect(event.data.orders[0].remainingSize).toBe('0.4')
      expect(event.data.orders[0].filledSize).toBe('0.6')
      expect(
        event.data.orders.map((order: { status: OrderStatus }) => order.status)
      ).toEqual([OrderStatus.PARTIALLY_FILLED, OrderStatus.EXPIRED])
      expect(event.data.terminated).toEqual(['2'])
      p.close()
    })

    it('drops a row whose market index the registry does not carry, and still evicts it when terminal', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: {
            '99': [
              { ...RAW_ORDER, order_index: 3, order_id: '3', market_index: 99 },
              {
                ...RAW_ORDER,
                order_index: 4,
                order_id: '4',
                market_index: 99,
                status: 'canceled-expired',
              },
            ],
          },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.orders).toEqual([])
      expect(event.data.terminated).toEqual(['4'])
      p.close()
    })

    it('emits orderUpdates when orders span multiple markets', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      const ethOrder = {
        ...RAW_ORDER,
        order_index: 2,
        order_id: '2',
        market_index: 1,
      }
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: { '0': [RAW_ORDER], '1': [ethOrder] },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.orders).toHaveLength(2)
      p.close()
    })

    it('emits fills when trades arrive as { marketIndex: [Trade] } object', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `fills:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_trades',
          channel: `account_all_trades:${ACCOUNT_IDX}`,
          trades: { '0': [RAW_TRADE] },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('fills')
      expect(event.data).toHaveLength(1)
      expect(event.data[0].id).toBe('1')
      expect(event.data[0].market.baseAsset.logoURI).toBe(BTC_LOGO)
      p.close()
    })

    it('emits the exact ids above 2^53 that the REST mappers produce', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const fillListener = vi.fn()
      const orderListener = vi.fn()
      inject(p, `fills:${TEST_ADDR}`, fillListener)
      inject(p, `orderUpdates:${TEST_ADDR}`, orderListener)

      // The wire carries the exact numeric twin; `JSON.parse` rounds it.
      const toWire = (frame: unknown): string =>
        JSON.stringify(frame).replaceAll(
          String(UNSAFE_ORDER_ID_PARSED),
          UNSAFE_ORDER_ID
        )
      const tradeFrame = toWire({
        type: 'update/account_all_trades',
        channel: `account_all_trades:${ACCOUNT_IDX}`,
        trades: {
          '0': [
            {
              ...RAW_TRADE,
              trade_id: UNSAFE_ORDER_ID_PARSED,
              trade_id_str: UNSAFE_ORDER_ID,
              bid_id: UNSAFE_ORDER_ID_PARSED,
              bid_id_str: UNSAFE_ORDER_ID,
            },
          ],
        },
      })
      const orderFrame = toWire({
        type: 'update/account_all_orders',
        channel: `account_all_orders:${ACCOUNT_IDX}`,
        orders: {
          '0': [
            {
              ...RAW_ORDER,
              order_index: UNSAFE_ORDER_ID_PARSED,
              order_id: UNSAFE_ORDER_ID,
              client_order_index: UNSAFE_ORDER_ID_PARSED,
              client_order_id: UNSAFE_ORDER_ID,
            },
          ],
        },
      })
      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(tradeFrame)
      internals.handleMessage(orderFrame)

      const [fill] = fillListener.mock.calls[0][0].data
      expect(fill.id).toBe(UNSAFE_ORDER_ID)
      expect(fill.orderId).toBe(UNSAFE_ORDER_ID)
      expect(fill).toEqual(
        mapFill(JSON.parse(tradeFrame).trades['0'][0], ACCOUNT_IDX, fill.market)
      )
      const [order] = orderListener.mock.calls[0][0].data.orders
      expect(order.orderId).toBe(UNSAFE_ORDER_ID)
      expect(order.clientOrderId).toBe(UNSAFE_ORDER_ID)
      expect(order).toEqual(
        mapOrder(JSON.parse(orderFrame).orders['0'][0], order.market)
      )
      p.close()
    })

    it('emits fills with empty array on initial subscribed snapshot (trades: [])', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `fills:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_trades',
          channel: `account_all_trades:${ACCOUNT_IDX}`,
          trades: [],
          total_volume: 0,
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data).toHaveLength(0)
      p.close()
    })

    it('emits positions when positions arrive as { marketIndex: Position } object', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '0': { ...RAW_POSITION, initial_margin_fraction: '6.67' },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('positions')
      expect(event.data).toHaveLength(1)
      expect(event.data[0].entryPrice).toBe('50000')
      expect(event.data[0].leverage).toBe('15')
      expect(event.data[0].initialMarginFractionBps).toBe('667')
      p.close()
    })

    it('skips a position row with an invalid size and keeps the rest', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '0': RAW_POSITION,
            '1': {
              ...RAW_POSITION,
              market_id: 1,
              symbol: 'ETH',
              position: 'ws-bad-size',
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0].market.id).toBe('0')
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "[lighter] skipping position row on market '1': `position` is not a valid decimal: 'ws-bad-size'"
        )
      )
      warn.mockRestore()
      p.close()
    })

    it('defaults accruedFunding to "0" when the frame omits total_funding_paid_out', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      const { total_funding_paid_out, ...positionWithoutFunding } = RAW_POSITION
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': positionWithoutFunding },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0].accruedFunding).toBe('0')
      p.close()
    })

    it('leaves liquidationPrice absent when the frame sends liquidation_price "0"', async () => {
      const { p, internals } = connectedProvider(
        new LighterWsProvider(
          'ws://127.0.0.1:1',
          'lighter',
          { resolveAuthToken: async () => 'token' },
          freshClient()
        )
      )
      const listener = vi.fn()
      await p.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        listener
      )

      internals.handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': { ...RAW_POSITION, liquidation_price: '0' } },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).not.toHaveProperty('liquidationPrice')
      p.close()
    })

    it('emits positionValue and the calculated fields on a positions frame', async () => {
      const { p, internals } = connectedProvider(
        new LighterWsProvider(
          'ws://127.0.0.1:1',
          'lighter',
          { resolveAuthToken: async () => 'token' },
          freshClient()
        )
      )
      const listener = vi.fn()
      await p.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        listener
      )

      internals.handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': { ...RAW_POSITION, unrealized_pnl: '125' } },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data[0]).toMatchObject({
        markPrice: '50000',
        marginUsed: '2500',
        positionValue: '50000',
        returnOnEquity: '5',
        effectiveLeverage: '20',
        liquidationDistance: '20',
      })
      p.close()
    })

    it('keeps a close observable: a zero-size update removes the market from the emitted snapshot', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '0': RAW_POSITION,
            '1': { ...RAW_POSITION, market_id: 1, symbol: 'ETH' },
          },
        })
      )
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '0': { ...RAW_POSITION, position: '0', position_value: '0' },
          },
        })
      )

      expect(listener).toHaveBeenCalledTimes(2)
      const snapshot = listener.mock.calls[1][0]
      expect(snapshot.data).toHaveLength(1)
      expect(snapshot.data[0].market.id).toBe('1')
      p.close()
    })

    it('merges partial updates into the snapshot instead of emitting them bare', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': RAW_POSITION },
        })
      )
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '1': { ...RAW_POSITION, market_id: 1, symbol: 'ETH' },
          },
        })
      )

      expect(listener).toHaveBeenCalledTimes(2)
      const snapshot = listener.mock.calls[1][0]
      expect(snapshot.data.map((pos: any) => pos.market.id).sort()).toEqual([
        '0',
        '1',
      ])
      p.close()
    })

    it('reseeds positions state from a fresh subscribed snapshot', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': RAW_POSITION },
        })
      )
      // Reconnect resubscription: the new snapshot replaces prior state, so a
      // market that closed while disconnected does not linger.
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '1': { ...RAW_POSITION, market_id: 1, symbol: 'ETH' },
          },
        })
      )

      expect(listener).toHaveBeenCalledTimes(2)
      const snapshot = listener.mock.calls[1][0]
      expect(snapshot.data).toHaveLength(1)
      expect(snapshot.data[0].market.id).toBe('1')
      p.close()
    })

    it('ignores auth channel messages whose account index is not cached', () => {
      const p = makeProvider()
      // Intentionally do NOT populate accountIndexCache.
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:999',
          orders: { '0': [RAW_ORDER] },
        })
      )

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })
  })

  describe('resubscribe error isolation', () => {
    /**
     * Drive the base's replay loop with two active auth subs where the first
     * channel's auth fetch rejects. The second must still be sent and the
     * rejection must be caught (no unhandled promise rejection escaping the
     * open handler).
     */
    it('resubscribes remaining channels when one channel auth fetch rejects, and surfaces the failure', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const failingAddr = TEST_ADDR
      const okAddr = '0x1111111111111111111111111111111111111111'
      const provider = new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {
        resolveAuthToken: async (address) => {
          if (address.toLowerCase() === failingAddr.toLowerCase()) {
            throw new Error('RO token revoked')
          }
          return 'token'
        },
      })
      const send = vi.fn()
      ;(provider as any).rws.send = send
      // Socket is down, so registerSub records without sending.
      await (provider as any).registerSub('account_all_orders/42', {
        channel: 'account_all_orders/42',
        address: failingAddr,
        needsAuth: true,
      })
      await (provider as any).registerSub('account_all_orders/7', {
        channel: 'account_all_orders/7',
        address: okAddr,
        needsAuth: true,
      })

      await expect((provider as any).replaySubs()).resolves.toBeUndefined()

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: 'account_all_orders/7',
          auth: 'token',
        })
      )
      expect(send).not.toHaveBeenCalledWith(
        expect.stringContaining('account_all_orders/42')
      )
      expect(errSpy).toHaveBeenCalledWith(
        expect.stringContaining('account_all_orders/42'),
        expect.any(Error)
      )
      errSpy.mockRestore()
      provider.close()
    })

    it('does not double-subscribe when subscribing before the socket opens', async () => {
      const provider = makeProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      const send = vi.fn()
      ;(provider as any).rws.send = send
      // Socket is still connecting (real rws getStatus stays 'reconnecting').

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'lighter' },
        vi.fn()
      )

      // Nothing sent inline while disconnected — the open replay is the sole sender.
      expect(send).not.toHaveBeenCalled()

      await (provider as any).replaySubs()

      // `marketsContext` fans out to perp + spot stats channels.
      expect(send).toHaveBeenCalledTimes(2)
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'market_stats/all' })
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'spot_market_stats/all' })
      )
      provider.close()
    })
  })

  describe('handleMessage — failure isolation', () => {
    it('logs and skips a frame that is not valid JSON', () => {
      const p = makeProvider()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      ;(p as any).handleMessage('not valid json{{{')

      expect(warnSpy).toHaveBeenCalledOnce()
      warnSpy.mockRestore()
      p.close()
    })

    it('logs and skips a structurally-invalid frame before it reaches the handler', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:5', listener)
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      // order_book frame missing the required `order_book` payload.
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/order_book',
          channel: 'order_book:5',
        })
      )

      expect(listener).not.toHaveBeenCalled()
      expect(warnSpy).toHaveBeenCalledOnce()
      expect(errorSpy).not.toHaveBeenCalled()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
      p.close()
    })

    it('logs a throwing handler instead of swallowing it, and keeps handling later frames', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      const throwingListener = vi.fn(() => {
        throw new Error('subscriber blew up')
      })
      inject(p, `fills:${TEST_ADDR}`, throwingListener)

      const goodListener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, goodListener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_trades',
          channel: `account_all_trades:${ACCOUNT_IDX}`,
          trades: { '0': [RAW_TRADE] },
        })
      )

      // The bad frame surfaced via the error log rather than vanishing.
      expect(throwingListener).toHaveBeenCalledOnce()
      expect(errorSpy).toHaveBeenCalledOnce()

      // A subsequent good frame on another channel is still delivered.
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: { '0': [RAW_ORDER] },
        })
      )

      expect(goodListener).toHaveBeenCalledOnce()
      errorSpy.mockRestore()
      p.close()
    })
  })

  describe('keepalive framing', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('sends exactly one Lighter-native keepalive per interval and never a method-framed ping', () => {
      const provider = makeProvider()
      const rws = (provider as any).rws
      const send = vi.fn()
      ;(rws as any).socket = {
        readyState: 1,
        retryCount: 0,
        send,
        close: vi.fn(),
        reconnect: vi.fn(),
      }
      ;(rws as any).handleOpen()
      send.mockClear()

      vi.advanceTimersByTime(30_000)

      expect(send).toHaveBeenCalledTimes(1)
      expect(send).toHaveBeenCalledWith(JSON.stringify({ type: 'ping' }))
      expect(
        send.mock.calls.some(([frame]) =>
          String(frame).includes('"method":"ping"')
        )
      ).toBe(false)
      provider.close()
    })
  })
})
