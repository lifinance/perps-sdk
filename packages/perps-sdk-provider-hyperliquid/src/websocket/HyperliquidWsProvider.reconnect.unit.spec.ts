import { describe, expect, it, vi } from 'vitest'
import { HL_MARKETS } from '../../test/fixtures.js'
import {
  createEnrichingProvider,
  createProvider,
  flushMicrotasks,
  freshClient,
  getMockRwsInstance,
  marketsFailureResponse,
  marketsFetchMock,
  orderMetadata,
  orderStatusFetchMock,
  providerKey,
  seedMids,
  sparseOrderUpdate,
  XYZ_BRENTOIL_MARKET,
} from '../../test/HyperliquidWsProviderFixtures.js'
import { HyperliquidWsProvider } from './HyperliquidWsProvider.js'

describe('HyperliquidWsProvider', () => {
  describe('keepalive framing', () => {
    it('configures the socket keepalive with the Hyperliquid ping frame', () => {
      createProvider()
      expect(getMockRwsInstance().options).toEqual({
        pingPayload: '{"method":"ping"}',
      })
    })
  })

  describe('subscribe', () => {
    it('auto-heals subscribe after reconnect exhaustion and stays recoverable', async () => {
      const provider = createProvider()
      getMockRwsInstance().simulateStatus('disconnected')

      const firstUnsub = await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        vi.fn()
      )
      expect(typeof firstUnsub).toBe('function')
      expect(getMockRwsInstance().status).toBe('reconnecting')

      // Repeated terminal drops remain recoverable via subscribe intent.
      getMockRwsInstance().simulateStatus('disconnected')
      const secondUnsub = await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        vi.fn()
      )
      expect(typeof secondUnsub).toBe('function')
    })

    it('forwards a channel failure to the fourth subscription callback', async () => {
      const provider = createProvider()
      const onError = vi.fn()
      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        vi.fn(),
        undefined,
        onError
      )
      const error = new Error('subscription failed')
      Reflect.get(provider, 'rejectChannel').call(
        provider,
        'marketsContext',
        error
      )
      expect(onError).toHaveBeenCalledExactlyOnceWith(error)
      provider.close()
    })

    it('replays both fill feeds on reconnect', async () => {
      const provider = createProvider()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      getMockRwsInstance().sent = []

      getMockRwsInstance().simulateOpen()
      await flushMicrotasks()

      expect(getMockRwsInstance().sent.map((s) => JSON.parse(s))).toEqual([
        {
          method: 'subscribe',
          subscription: { type: 'userFills', user: '0xabc' },
        },
        {
          method: 'subscribe',
          subscription: { type: 'userTwapSliceFills', user: '0xabc' },
        },
      ])
    })

    it.each([
      [
        'positions',
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
      ],
      [
        'orderbook',
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
      ],
    ] as const)('leaves no %s wire to replay when the connection fails during the open', async (_label, sub) => {
      const provider = createProvider()
      const socket = getMockRwsInstance()
      const ready = vi
        .spyOn(socket, 'ready')
        .mockRejectedValueOnce(new Error('connection failed'))
      try {
        await expect(provider.subscribe(sub, vi.fn())).rejects.toThrow(
          'connection failed'
        )
        socket.sent = []
        socket.simulateOpen()
        expect(socket.sent).toEqual([])

        await provider.subscribe(sub, vi.fn())
        expect(socket.sent.map((frame) => JSON.parse(frame).method)).toEqual([
          'subscribe',
        ])
      } finally {
        ready.mockRestore()
        provider.close()
      }
    })

    it('retries the markets fetch on the next subscribe after a transient failure', async () => {
      marketsFetchMock.mockReset()
      marketsFetchMock
        .mockResolvedValueOnce(marketsFailureResponse())
        .mockResolvedValue({ markets: [...HL_MARKETS, XYZ_BRENTOIL_MARKET] })
      const provider = new HyperliquidWsProvider(
        'wss://api.hyperliquid.xyz/ws',
        providerKey,
        freshClient()
      )

      await expect(
        provider.subscribe(
          { channel: 'positions', dex: 'hyperliquid', address: '0xuser1' },
          vi.fn()
        )
      ).rejects.toThrow('markets fetch failed')

      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'allDexsClearinghouseState',
          data: {
            user: '0xuser1',
            clearinghouseStates: [
              [
                '',
                {
                  assetPositions: [
                    {
                      position: {
                        coin: 'BTC',
                        szi: '0.1',
                        entryPx: '94000',
                        positionValue: '9500',
                        liquidationPx: '85000',
                        unrealizedPnl: '100',
                        marginUsed: '940',
                        leverage: { type: 'cross', value: 10 },
                        cumFunding: {
                          allTime: '-23403.892773',
                          sinceOpen: '5.788917',
                          sinceChange: '0.0',
                        },
                      },
                    },
                  ],
                },
              ],
            ],
          },
        })
      )

      expect(marketsFetchMock).toHaveBeenCalledTimes(2)
      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data[0]).toMatchObject({
        market: { id: 'BTC' },
        size: '0.1',
      })
    })
  })

  describe('message handling', () => {
    it('should ignore pong messages', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      getMockRwsInstance().simulateMessage(JSON.stringify({ channel: 'pong' }))

      expect(listener).not.toHaveBeenCalled()
    })

    it('should ignore subscriptionResponse messages', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'subscriptionResponse',
          data: { method: 'subscribe' },
        })
      )

      expect(listener).not.toHaveBeenCalled()
    })

    it('logs and skips malformed JSON without emitting', async () => {
      const provider = createProvider()
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      getMockRwsInstance().simulateMessage('not valid json{{{')

      expect(listener).not.toHaveBeenCalled()
      expect(warnSpy).toHaveBeenCalledOnce()
      warnSpy.mockRestore()
    })

    it('surfaces an error-channel frame as a server error, not a parse failure', async () => {
      const provider = createProvider()
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'error',
          data: 'Already subscribed: {"type":"fastAssetCtxs"}',
        })
      )

      expect(listener).not.toHaveBeenCalled()
      expect(warnSpy).not.toHaveBeenCalled()
      expect(errorSpy).toHaveBeenCalledOnce()
      expect(errorSpy).toHaveBeenCalledWith(
        expect.stringContaining('server error'),
        'Already subscribed: {"type":"fastAssetCtxs"}'
      )
      warnSpy.mockRestore()
      errorSpy.mockRestore()
    })

    it('logs and skips a structurally-invalid frame before it reaches the mapper', async () => {
      const provider = createProvider()
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      // Parseable l2Book frame missing the required `levels` tuple.
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2Book',
          data: { coin: 'BTC', time: 1704067200000 },
        })
      )

      expect(listener).not.toHaveBeenCalled()
      expect(warnSpy).toHaveBeenCalledOnce()
      expect(errorSpy).not.toHaveBeenCalled()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
    })

    it('isolates a throwing frame so a later good frame on another channel still delivers', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const priceListener = vi.fn()
      const orderListener = vi.fn()
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      // A malformed metadata body throws a TypeError, which is not a PerpsError
      // and so escapes the per-row catch.
      orderStatusFetchMock
        .mockReset()
        .mockResolvedValue({ status: 'order', order: null })

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        priceListener
      )
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        orderListener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate()],
        })
      )

      // A subsequent good frame on a different channel must still be delivered.
      seedMids({ BTC: '95000' })

      await vi.waitFor(() => expect(errorSpy).toHaveBeenCalledOnce())
      expect(orderListener).not.toHaveBeenCalled()
      const event = priceListener.mock.calls.at(-1)?.[0]
      expect(event.channel).toBe('marketsContext')
      expect(event.data.BTC.midPrice).toBe('95000')
      errorSpy.mockRestore()
    })

    it('skips an order update with an out-of-range timestamp and warns, without an error', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const orderListener = vi.fn()
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      orderStatusFetchMock.mockReset().mockResolvedValue(orderMetadata())

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        orderListener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate({ timestamp: 1e20 })],
        })
      )

      await vi.waitFor(() => expect(orderListener).toHaveBeenCalledOnce())
      expect(orderListener.mock.calls[0][0].data).toEqual({
        orders: [],
        terminated: [],
      })
      expect(warnSpy).toHaveBeenCalledWith(
        expect.stringContaining(
          "[hyperliquid] skipping order row on market 'BTC': `timestamp`"
        )
      )
      expect(errorSpy).not.toHaveBeenCalled()
      errorSpy.mockRestore()
      warnSpy.mockRestore()
    })

    it('should not notify a listener after it unsubscribes', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      const unsub = await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      unsub()

      seedMids({ BTC: '96000' })

      expect(listener).not.toHaveBeenCalled()
    })

    it('should route messages to correct subscription only', async () => {
      const provider = createProvider()
      const btcListener = vi.fn()
      const ethListener = vi.fn()

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        btcListener
      )
      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'ETH' },
        ethListener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2Book',
          data: {
            coin: 'BTC',
            levels: [
              [{ px: '95000', sz: '1', n: 1 }],
              [{ px: '95001', sz: '1', n: 1 }],
            ],
            time: 1704067200000,
          },
        })
      )

      expect(btcListener).toHaveBeenCalledOnce()
      expect(ethListener).not.toHaveBeenCalled()
    })
  })

  describe('resubscribe on reconnect', () => {
    it('should resend all active subscriptions on open', async () => {
      const provider = createProvider()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        vi.fn()
      )
      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        vi.fn()
      )

      getMockRwsInstance().sent = [] // Clear initial subscribe messages

      // Simulate reconnection; the base's replay loop awaits each send.
      getMockRwsInstance().simulateOpen()
      await flushMicrotasks()

      // pac + sac + fastAssetCtxs + compact l2 orderbook
      expect(getMockRwsInstance().sent).toHaveLength(4)
      const payloads = getMockRwsInstance().sent.map((s) => JSON.parse(s))
      expect(payloads).toContainEqual({
        method: 'subscribe',
        subscription: { type: 'pac' },
      })
      expect(payloads).toContainEqual({
        method: 'subscribe',
        subscription: { type: 'sac' },
      })
      expect(payloads).toContainEqual({
        method: 'subscribe',
        subscription: { type: 'fastAssetCtxs' },
      })
      expect(payloads).toContainEqual({
        method: 'subscribe',
        subscription: { type: 'l2', c: 'BTC', s: null, m: null },
      })
    })

    it('does not double-subscribe when subscribing before the socket opens', async () => {
      const provider = createProvider()
      // Subscriptions made while the socket is still connecting are recorded
      // but must not be sent inline — the open handler resubscribes them.
      // Sending in both places makes HL reply "Already subscribed".
      getMockRwsInstance().status = 'reconnecting'

      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )

      expect(getMockRwsInstance().sent).toHaveLength(0)

      getMockRwsInstance().simulateOpen()
      await flushMicrotasks()

      const payloads = getMockRwsInstance().sent.map((s) => JSON.parse(s))
      expect(payloads).toEqual([
        {
          method: 'subscribe',
          subscription: { type: 'allDexsClearinghouseState', user: '0xabc' },
        },
      ])
    })
  })

  describe('connection status', () => {
    it('forwards underlying connection status to the subscriber onStatus', async () => {
      const provider = createProvider()
      const onStatus = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        vi.fn(),
        onStatus
      )

      // Current status delivered synchronously on subscribe.
      expect(onStatus).toHaveBeenLastCalledWith('connected')

      getMockRwsInstance().simulateStatus('reconnecting')
      expect(onStatus).toHaveBeenLastCalledWith('reconnecting')

      getMockRwsInstance().simulateStatus('disconnected')
      expect(onStatus).toHaveBeenLastCalledWith('disconnected')
    })

    it('stops notifying onStatus after the subscription is removed', async () => {
      const provider = createProvider()
      const onStatus = vi.fn()

      const unsubscribe = await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        vi.fn(),
        onStatus
      )
      onStatus.mockClear()
      unsubscribe()

      getMockRwsInstance().simulateStatus('disconnected')
      expect(onStatus).not.toHaveBeenCalled()
    })

    it('delivers status to each active subscription and drops it on unsubscribe', async () => {
      const provider = createProvider()
      const onStatusA = vi.fn()
      const onStatusB = vi.fn()

      const unsubA = await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        vi.fn(),
        onStatusA
      )
      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        vi.fn(),
        onStatusB
      )

      unsubA()
      onStatusA.mockClear()
      onStatusB.mockClear()

      getMockRwsInstance().simulateStatus('reconnecting')
      expect(onStatusA).not.toHaveBeenCalled()
      expect(onStatusB).toHaveBeenCalledWith('reconnecting')
    })
  })

  describe('close', () => {
    it('should close the underlying WebSocket', () => {
      const provider = createProvider()
      provider.close()

      expect(getMockRwsInstance().closed).toBe(true)
    })

    it('should not emit events after close', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      provider.close()

      seedMids({ BTC: '95000' })

      expect(listener).not.toHaveBeenCalled()
    })
  })
})
