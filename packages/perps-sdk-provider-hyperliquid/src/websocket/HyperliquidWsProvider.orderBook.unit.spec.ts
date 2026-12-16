import { WS_CHANNEL_TEARDOWN_LINGER_MS } from '@lifi/perps-sdk'
import { describe, expect, it, vi } from 'vitest'
import {
  createEnrichingProvider,
  createProvider,
  encodeCompressed,
  getMockRwsInstance,
  seedMids,
} from '../../test/HyperliquidWsProviderFixtures.js'

describe('HyperliquidWsProvider', () => {
  describe('subscribe', () => {
    it('subscribes to the compact l2 orderbook stream', async () => {
      const provider = createProvider()

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        vi.fn()
      )

      const payloads = getMockRwsInstance().sent.map((s) => JSON.parse(s))
      expect(payloads).toEqual([
        {
          method: 'subscribe',
          subscription: { type: 'l2', c: 'BTC', s: null, m: null },
        },
      ])
    })

    it('dedupes orderbook steps that collapse to the same l2 payload', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()

        const unsubFine = await provider.subscribe(
          {
            channel: 'orderbook',
            dex: 'hyperliquid',
            marketId: 'BTC',
            priceStep: 0.1,
          },
          vi.fn()
        )
        const unsubCoarser = await provider.subscribe(
          {
            channel: 'orderbook',
            dex: 'hyperliquid',
            marketId: 'BTC',
            priceStep: 1,
          },
          vi.fn()
        )

        expect(getMockRwsInstance().sent.map((s) => JSON.parse(s))).toEqual([
          {
            method: 'subscribe',
            subscription: { type: 'l2', c: 'BTC', s: null, m: null },
          },
        ])

        getMockRwsInstance().sent = []
        unsubFine()
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
        expect(getMockRwsInstance().sent).toEqual([])

        unsubCoarser()
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
        expect(getMockRwsInstance().sent.map((s) => JSON.parse(s))).toEqual([
          {
            method: 'unsubscribe',
            subscription: { type: 'l2', c: 'BTC', s: null, m: null },
          },
        ])
      } finally {
        vi.useRealTimers()
      }
    })

    it('unsubscribes the compact l2 orderbook stream', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()
        const unsub = await provider.subscribe(
          { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
          vi.fn()
        )

        getMockRwsInstance().sent = []
        unsub()
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)

        const payloads = getMockRwsInstance().sent.map((s) => JSON.parse(s))
        expect(payloads).toEqual([
          {
            method: 'unsubscribe',
            subscription: { type: 'l2', c: 'BTC', s: null, m: null },
          },
        ])
      } finally {
        vi.useRealTimers()
      }
    })

    it('maps priceStep onto compact l2 significant figures against the live mid', async () => {
      // BTC mid 95000: floor(log10) = 4, step 10 → nSigFigs 4.
      const provider = createEnrichingProvider()
      seedMids({ BTC: '95000' })

      await provider.subscribe(
        {
          channel: 'orderbook',
          dex: 'hyperliquid',
          marketId: 'BTC',
          depth: 30,
          priceStep: 10,
        },
        vi.fn()
      )

      const subscription = JSON.parse(getMockRwsInstance().sent[0]).subscription
      expect(subscription).toEqual({
        type: 'l2',
        c: 'BTC',
        s: 4,
        m: null,
      })
      expect(subscription).not.toHaveProperty('nLevels')
      expect(subscription).not.toHaveProperty('priceStep')
    })

    it('reopens the orderbook wire subscription when priceStep changes', async () => {
      vi.useFakeTimers()
      try {
        const provider = createEnrichingProvider()
        seedMids({ BTC: '95000' })

        const unsub = await provider.subscribe(
          {
            channel: 'orderbook',
            dex: 'hyperliquid',
            marketId: 'BTC',
            priceStep: 1,
          },
          vi.fn()
        )

        getMockRwsInstance().sent = []
        unsub()

        await provider.subscribe(
          {
            channel: 'orderbook',
            dex: 'hyperliquid',
            marketId: 'BTC',
            priceStep: 10,
          },
          vi.fn()
        )

        const payloads = getMockRwsInstance().sent.map((s) => JSON.parse(s))
        expect(payloads).toEqual([
          {
            method: 'unsubscribe',
            subscription: {
              type: 'l2',
              c: 'BTC',
              s: 5,
              m: null,
            },
          },
          {
            method: 'subscribe',
            subscription: {
              type: 'l2',
              c: 'BTC',
              s: 4,
              m: null,
            },
          },
        ])
      } finally {
        vi.useRealTimers()
      }
    })

    it('emits mantissa for a non-power-of-ten priceStep at the 5-sig-fig boundary', async () => {
      // BTC mid 95000: step 2 → nSigFigs 5, mantissa 2.
      const provider = createEnrichingProvider()
      seedMids({ BTC: '95000' })

      await provider.subscribe(
        {
          channel: 'orderbook',
          dex: 'hyperliquid',
          marketId: 'BTC',
          priceStep: 2,
        },
        vi.fn()
      )

      expect(JSON.parse(getMockRwsInstance().sent[0]).subscription).toEqual({
        type: 'l2',
        c: 'BTC',
        s: 5,
        m: 2,
      })
    })

    it('requests full precision when the priceStep is finer than HL resolves', async () => {
      // BTC mid 95000: step 0.1 needs 6 sig figs, beyond HL's max of 5.
      const provider = createEnrichingProvider()
      seedMids({ BTC: '95000' })

      await provider.subscribe(
        {
          channel: 'orderbook',
          dex: 'hyperliquid',
          marketId: 'BTC',
          priceStep: 0.1,
        },
        vi.fn()
      )

      expect(JSON.parse(getMockRwsInstance().sent[0]).subscription).toEqual({
        type: 'l2',
        c: 'BTC',
        s: null,
        m: null,
      })
    })

    it('uses the latest book mid to aggregate when market context is unavailable', async () => {
      const provider = createProvider()
      const unsub = await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        vi.fn()
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            s: {
              coin: 'BTC',
              levels: [
                [{ px: '62500', sz: '1', n: 1 }],
                [{ px: '62600', sz: '1', n: 1 }],
              ],
              time: 1704067200000,
            },
          },
        })
      )

      getMockRwsInstance().sent = []
      unsub()
      await provider.subscribe(
        {
          channel: 'orderbook',
          dex: 'hyperliquid',
          marketId: 'BTC',
          priceStep: 100,
        },
        vi.fn()
      )

      expect(JSON.parse(getMockRwsInstance().sent.at(-1) ?? '{}')).toEqual({
        method: 'subscribe',
        subscription: {
          type: 'l2',
          c: 'BTC',
          s: 3,
          m: null,
        },
      })
    })

    it('skips an order-book level with an invalid price or size', async () => {
      const provider = createProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            s: {
              coin: 'BTC',
              levels: [
                [
                  { px: 'bad', sz: '1', n: 1 },
                  { px: '62500', sz: '2', n: 1 },
                ],
                [
                  { px: '62600', sz: '', n: 1 },
                  { px: '62700', sz: '3', n: 1 },
                ],
              ],
              time: 1704067200000,
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data).toMatchObject({
        bids: [{ price: '62500', size: '2' }],
        asks: [{ price: '62700', size: '3' }],
      })
    })

    it('requests full precision when no live mid is available for the market', async () => {
      // No fastAssetCtxs frame received → no reference magnitude.
      const provider = createProvider()

      await provider.subscribe(
        {
          channel: 'orderbook',
          dex: 'hyperliquid',
          marketId: 'BTC',
          priceStep: 10,
        },
        vi.fn()
      )

      expect(JSON.parse(getMockRwsInstance().sent[0]).subscription).toEqual({
        type: 'l2',
        c: 'BTC',
        s: null,
        m: null,
      })
    })
  })

  describe('message handling', () => {
    it('emits orderbook event for compact l2 snapshot frames', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            s: {
              coin: 'BTC',
              levels: [
                [{ px: '94999', sz: '1.5', n: 3 }],
                [{ px: '95001', sz: '1.0', n: 2 }],
              ],
              time: 1704067200000,
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledWith({
        channel: 'orderbook',
        data: {
          provider: 'hyperliquid',
          marketId: 'BTC',
          bids: [{ price: '94999', size: '1.5' }],
          asks: [{ price: '95001', size: '1.0' }],
          timestamp: 1704067200000,
        },
      })
    })

    it('applies compressed l2 deltas to the latest snapshot', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            s: {
              coin: 'BTC',
              levels: [
                [
                  { px: '95000', sz: '1.0', n: 1 },
                  { px: '94990', sz: '2.0', n: 1 },
                  { px: '94980', sz: '3.0', n: 1 },
                ],
                [
                  { px: '95010', sz: '1.5', n: 1 },
                  { px: '95020', sz: '2.5', n: 1 },
                ],
              ],
              time: 1704067200000,
            },
          },
        })
      )
      const compressed = await encodeCompressed({
        c: 'BTC',
        t: 1704067200500,
        l: [
          [
            { p: '95000', s: '1.1' },
            { p: '94995', s: '0.4' },
          ],
          [{ p: '95010', s: '0' }],
        ],
        r: [['94980'], []],
      })
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: { c: compressed },
        })
      )

      // The compressed delta decodes off the microtask/threadpool queue; poll
      // until the decoded-delta event lands rather than racing a fixed timeout.
      await vi.waitFor(() => {
        const event = listener.mock.calls.at(-1)?.[0]
        expect(event).toEqual({
          channel: 'orderbook',
          data: {
            provider: 'hyperliquid',
            marketId: 'BTC',
            bids: [
              { price: '95000', size: '1.1' },
              { price: '94995', size: '0.4' },
              { price: '94990', size: '2.0' },
            ],
            asks: [{ price: '95020', size: '2.5' }],
            timestamp: 1704067200500,
          },
        })
      })
    })

    it('applies every backlogged compact l2 delta in arrival order', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            s: {
              coin: 'BTC',
              levels: [
                [{ px: '95000', sz: '1.0', n: 1 }],
                [{ px: '95010', sz: '1.5', n: 1 }],
              ],
              time: 1000,
            },
          },
        })
      )

      // Encode up front, then dispatch synchronously so all three deltas
      // queue behind the first decode — the stalled-backlog case. Unlike
      // snapshot channels, deltas must NOT coalesce: each one's level change
      // is carried by no later frame.
      const deltas = await Promise.all(
        [
          { t: 1001, l: [[{ p: '94990', s: '2.0' }], []] },
          { t: 1002, l: [[{ p: '94980', s: '3.0' }], []] },
          { t: 1003, l: [[{ p: '95000', s: '0.5' }], []] },
        ].map((d) => encodeCompressed({ c: 'BTC', r: [[], []], ...d }))
      )
      for (const c of deltas) {
        getMockRwsInstance().simulateMessage(
          JSON.stringify({ channel: 'l2', data: { c } })
        )
      }

      await vi.waitFor(() => {
        expect(listener).toHaveBeenCalledTimes(4)
      })

      const timestamps = listener.mock.calls.map(([e]) => e.data.timestamp)
      expect(timestamps).toEqual([1000, 1001, 1002, 1003])
      expect(listener.mock.calls.at(-1)?.[0].data.bids).toEqual([
        { price: '95000', size: '0.5' },
        { price: '94990', size: '2.0' },
        { price: '94980', size: '3.0' },
      ])
    })

    it('discards a compact delta that decodes after a newer frame applied', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            s: {
              coin: 'BTC',
              levels: [
                [{ px: '95000', sz: '1.0', n: 1 }],
                [{ px: '95010', sz: '1.5', n: 1 }],
              ],
              time: 1000,
            },
          },
        })
      )

      // Compressed delta with an older timestamp; its decode is async and
      // completes only after the synchronous update below has been applied.
      const stale = await encodeCompressed({
        c: 'BTC',
        t: 1500,
        l: [[{ p: '95000', s: '9.9' }], []],
        r: [[], []],
      })
      getMockRwsInstance().simulateMessage(
        JSON.stringify({ channel: 'l2', data: { c: stale } })
      )

      // Uncompressed update with a NEWER timestamp applies synchronously,
      // before the compressed delta finishes decoding.
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            u: {
              c: 'BTC',
              t: 2000,
              l: [[{ p: '95000', s: '5.5' }], []],
              r: [[], []],
            },
          },
        })
      )

      // Release the deferred decode of the compressed delta.
      await new Promise((resolve) => setTimeout(resolve, 10))

      const event = listener.mock.calls.at(-1)?.[0]
      expect(event.data.bids).toEqual([{ price: '95000', size: '5.5' }])
      expect(event.data.timestamp).toBe(2000)
    })

    it('applies uncompressed l2 update frames with index removals', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'STX' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            s: {
              coin: 'STX',
              levels: [
                [
                  { px: '0.17698', sz: '9142.2', n: 1 },
                  { px: '0.1769', sz: '100', n: 1 },
                ],
                [
                  { px: '0.1772', sz: '505.9', n: 1 },
                  { px: '0.17721', sz: '9049.3', n: 1 },
                  { px: '0.17811', sz: '3548.9', n: 1 },
                ],
              ],
              time: 1782230105000,
            },
          },
        })
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            u: {
              c: 'STX',
              t: 1782230105876,
              l: [
                [],
                [
                  { p: '0.1772', s: '600' },
                  { p: '0.17811', s: '3000' },
                ],
              ],
              r: [[], [1]],
              s: '0.00015',
            },
          },
        })
      )

      const event = listener.mock.calls.at(-1)?.[0]
      expect(event).toEqual({
        channel: 'orderbook',
        data: {
          provider: 'hyperliquid',
          marketId: 'STX',
          bids: [
            { price: '0.17698', size: '9142.2' },
            { price: '0.1769', size: '100' },
          ],
          asks: [
            { price: '0.1772', size: '600' },
            { price: '0.17811', size: '3000' },
          ],
          timestamp: 1782230105876,
        },
      })
    })

    it('caps emitted orderbook levels at HL per-side limit of 20', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      const side = Array.from({ length: 25 }, (_, i) => ({
        px: String(95000 - i),
        sz: '1',
        n: 1,
      }))
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'l2',
          data: {
            s: { coin: 'BTC', levels: [side, side], time: 1704067200000 },
          },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.bids).toHaveLength(20)
      expect(event.data.asks).toHaveLength(20)
    })
  })
})
