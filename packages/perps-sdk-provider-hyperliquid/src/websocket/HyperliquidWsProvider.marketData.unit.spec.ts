import {
  isDecimalString,
  WS_CHANNEL_TEARDOWN_LINGER_MS,
  WS_MARKETS_CONTEXT_INTERVAL_MS,
  wsLog,
} from '@lifi/perps-sdk'
import type { Market } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  HL_DELISTED_MARKET,
  HL_MARKETS,
  HL_SPOT_MARKET,
} from '../../test/fixtures.js'
import {
  createEnrichingProvider,
  createProvider,
  encodeCompressed,
  flushMicrotasks,
  freshClient,
  getMockRwsInstance,
  indexedPerpCtx,
  marketsFetchMock,
  perpCtx,
  providerKey,
  seedFast,
  seedMids,
  waitForMarketsContext,
} from '../../test/HyperliquidWsProviderFixtures.js'
import { HyperliquidWsProvider } from './HyperliquidWsProvider.js'

describe('HyperliquidWsProvider', () => {
  describe('subscribe', () => {
    it('subscribes to pac, sac, and the fastAssetCtxs feed', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      expect(getMockRwsInstance().sent).toHaveLength(3)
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
    })

    it('maps marketContext subscription to activeAssetCtx payload', async () => {
      const provider = createProvider()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'hyperliquid', marketId: 'BTC' },
        vi.fn()
      )

      expect(JSON.parse(getMockRwsInstance().sent[0])).toEqual({
        method: 'subscribe',
        subscription: { type: 'activeAssetCtx', coin: 'BTC' },
      })
    })

    it('unsubscribes all marketsContext wire feeds when the listener unsubscribes', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()

        const unsub = await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          vi.fn()
        )

        getMockRwsInstance().sent = [] // Clear subscribe messages.
        unsub()
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS) // fire the deferred teardown

        expect(getMockRwsInstance().sent).toHaveLength(3)
        const unsubPayloads = getMockRwsInstance().sent.map((s) =>
          JSON.parse(s)
        )
        expect(unsubPayloads).toContainEqual({
          method: 'unsubscribe',
          subscription: { type: 'pac' },
        })
        expect(unsubPayloads).toContainEqual({
          method: 'unsubscribe',
          subscription: { type: 'sac' },
        })
        expect(unsubPayloads).toContainEqual({
          method: 'unsubscribe',
          subscription: { type: 'fastAssetCtxs' },
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('rejects live subscriptions for a known delisted market', async () => {
      const provider = createEnrichingProvider([
        ...HL_MARKETS,
        HL_DELISTED_MARKET,
      ])

      await expect(
        provider.subscribe(
          {
            channel: 'orderbook',
            dex: 'hyperliquid',
            marketId: 'DELISTED',
          },
          vi.fn()
        )
      ).rejects.toThrow(/not available for live use/)
      expect(getMockRwsInstance().sent).toHaveLength(0)
    })

    it('should map candle subscription to candle payload', async () => {
      const provider = createProvider()

      await provider.subscribe(
        {
          channel: 'candle',
          dex: 'hyperliquid',
          marketId: 'BTC',
          interval: '1h',
        },
        vi.fn()
      )

      expect(JSON.parse(getMockRwsInstance().sent[0])).toEqual({
        method: 'subscribe',
        subscription: { type: 'candle', coin: 'BTC', interval: '1h' },
      })
    })

    it('should map trades subscription to trades payload', async () => {
      const provider = createProvider()

      await provider.subscribe(
        { channel: 'trades', dex: 'hyperliquid', marketId: 'BTC' },
        vi.fn()
      )

      expect(JSON.parse(getMockRwsInstance().sent[0])).toEqual({
        method: 'subscribe',
        subscription: { type: 'trades', coin: 'BTC' },
      })
    })
  })

  describe('message handling', () => {
    it('emits marketsContext with oracle/mark/mid for the allDexsAssetCtxs feed', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'allDexsAssetCtxs',
          data: {
            assetCtxs: [
              [
                '',
                [
                  {
                    coin: 'BTC',
                    funding: '0.0001',
                    openInterest: '100',
                    dayNtlVlm: '1000000',
                    prevDayPx: '94000',
                    markPx: '95000',
                    midPx: '95001',
                    oraclePx: '94998',
                  },
                ],
              ],
            ],
          },
        })
      )

      const event = listener.mock.calls.at(-1)?.[0]
      expect(event.channel).toBe('marketsContext')
      expect(event.data.BTC).toMatchObject({
        provider: providerKey,
        marketId: 'BTC',
        midPrice: '95001',
        markPrice: '95000',
        oraclePrice: '94998',
      })
    })

    it('delivers one marketsContext event per gap and the newest frame when the gap ends', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        seedMids({ BTC: '95001' })
        expect(listener).toHaveBeenCalledTimes(1)
        const first = listener.mock.calls[0][0]

        seedMids({ BTC: '95002' })
        seedMids({ BTC: '95003' })
        vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS - 1)
        expect(listener).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(1)
        expect(listener).toHaveBeenCalledTimes(2)
        expect(listener.mock.calls[1][0].data.BTC.midPrice).toBe('95003')
        // The delivered snapshot is its own object: later frames do not touch it.
        expect(first.data.BTC.midPrice).toBe('95001')
      } finally {
        vi.useRealTimers()
      }
    })

    it('emits marketContext with oracle/mark/funding/volume from activeAssetCtx', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'activeAssetCtx',
          data: {
            coin: 'BTC',
            ctx: {
              funding: 0.0001,
              openInterest: 100,
              dayNtlVlm: 1000000,
              prevDayPx: 94000,
              markPx: 95000,
              midPx: 95001,
              oraclePx: 94998,
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0]).toMatchObject({
        channel: 'marketContext',
        data: {
          provider: providerKey,
          marketId: 'BTC',
          midPrice: '95001',
          markPrice: '95000',
          oraclePrice: '94998',
          volume24h: '1000000',
          funding: { rate: '0.0001' },
        },
      })
    })

    it.each([
      ['a sub-micro', 1e-7],
      ['a 1e21', 1e21],
    ])('spells %s numeric activeAssetCtx figure without an exponent', async (_label, figure) => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'activeAssetCtx',
          data: {
            coin: 'BTC',
            ctx: {
              funding: figure,
              openInterest: figure,
              dayNtlVlm: figure,
              prevDayPx: figure,
              markPx: figure,
              midPx: figure,
              oraclePx: figure,
            },
          },
        })
      )

      const { data } = listener.mock.calls[0][0]
      for (const value of [
        data.midPrice,
        data.markPrice,
        data.oraclePrice,
        data.prevDayPrice,
        data.volume24h,
        data.openInterest,
        data.funding.rate,
      ]) {
        expect(isDecimalString(value), String(value)).toBe(true)
      }
    })

    it('emits marketContext from activeAssetCtx when midPx is omitted', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'activeAssetCtx',
          data: {
            coin: 'BTC',
            ctx: {
              funding: 0.0001,
              openInterest: 100,
              dayNtlVlm: 1000000,
              prevDayPx: 94000,
              markPx: 95000,
              oraclePx: 94998,
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data).toMatchObject({
        provider: providerKey,
        marketId: 'BTC',
        midPrice: '95000',
        markPrice: '95000',
        oraclePrice: '94998',
      })
    })

    it('emits marketContext from activeSpotAssetCtx', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        {
          channel: 'marketContext',
          dex: 'hyperliquid',
          marketId: 'PURR/USDC',
        },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'activeSpotAssetCtx',
          data: {
            coin: 'PURR/USDC',
            ctx: {
              prevDayPx: '0.09',
              dayNtlVlm: '1234567.89',
              markPx: '0.1',
              midPx: '0.11',
              circulatingSupply: '590000000000000.123456',
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0]).toMatchObject({
        channel: 'marketContext',
        data: {
          provider: providerKey,
          marketId: 'PURR/USDC',
          midPrice: '0.11',
          markPrice: '0.1',
          prevDayPrice: '0.09',
          volume24h: '1234567.89',
          marketCap: '59000000000000.0123456',
        },
      })
      expect(listener.mock.calls[0][0].data.openInterest).toBeUndefined()
      expect(listener.mock.calls[0][0].data.funding).toBeUndefined()
    })

    it.each([
      ['a sub-micro', 1e-7],
      ['a 1e21', 1e21],
    ])('spells %s numeric activeSpotAssetCtx figure without an exponent', async (_label, figure) => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        {
          channel: 'marketContext',
          dex: 'hyperliquid',
          marketId: 'PURR/USDC',
        },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'activeSpotAssetCtx',
          data: {
            coin: 'PURR/USDC',
            ctx: {
              prevDayPx: figure,
              dayNtlVlm: figure,
              markPx: figure,
              midPx: figure,
              circulatingSupply: figure,
            },
          },
        })
      )

      const { data } = listener.mock.calls[0][0]
      for (const value of [
        data.midPrice,
        data.markPrice,
        data.prevDayPrice,
        data.volume24h,
        data.marketCap,
      ]) {
        expect(isDecimalString(value), String(value)).toBe(true)
      }
    })

    it('logs and drops activeAssetCtx snapshots with missing required fields', async () => {
      const provider = createProvider()
      const listener = vi.fn()
      const parseFailure = vi
        .spyOn(wsLog, 'parseFailure')
        .mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'marketContext', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      const raw = JSON.stringify({
        channel: 'activeAssetCtx',
        data: {
          coin: 'BTC',
          ctx: {
            funding: 0.0001,
            openInterest: 100,
            dayNtlVlm: 1000000,
            prevDayPx: 94000,
            midPx: 95001,
            oraclePx: 94998,
          },
        },
      })
      getMockRwsInstance().simulateMessage(raw)

      expect(listener).not.toHaveBeenCalled()
      expect(parseFailure).toHaveBeenCalledWith(providerKey, raw)
      parseFailure.mockRestore()
    })

    it('ignores unkeyed allDexsAssetCtxs ctxs entries', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'allDexsAssetCtxs',
          data: {
            ctxs: [['', [indexedPerpCtx('95001'), indexedPerpCtx('3401')]]],
          },
        })
      )

      const event = listener.mock.calls.at(-1)?.[0]
      expect(event.channel).toBe('marketsContext')
      expect(event.data).toEqual({})
    })

    it('recomputes perp open-interest notional from compressed pac partial updates', async () => {
      vi.useFakeTimers()
      try {
        const provider = createEnrichingProvider()
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'pac',
            data: await encodeCompressed([
              ['', [perpCtx('BTC', '95001'), perpCtx('ETH', '3401')]],
            ]),
          })
        )

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data.BTC).toMatchObject({
            provider: providerKey,
            marketId: 'BTC',
            midPrice: '95001',
            prevDayPrice: '95001',
            openInterest: '9500100',
          })
        })

        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'pac',
            data: await encodeCompressed([
              [
                '',
                [
                  { coin: 'BTC', markPx: '95100', midPx: '95101' },
                  { coin: 'ETH', midPx: '3410' },
                ],
              ],
            ]),
          })
        )

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data.BTC).toMatchObject({
            provider: providerKey,
            marketId: 'BTC',
            midPrice: '95101',
            markPrice: '95100',
            prevDayPrice: '95001',
            openInterest: '9510000',
          })
          expect(event.data.ETH).toMatchObject({
            provider: providerKey,
            marketId: 'ETH',
            midPrice: '3410',
            markPrice: '3401',
          })
        })

        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'pac',
            data: await encodeCompressed([
              ['', [{ coin: 'BTC', openInterest: '101' }]],
            ]),
          })
        )

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data.BTC).toMatchObject({
            provider: providerKey,
            marketId: 'BTC',
            midPrice: '95101',
            markPrice: '95100',
            openInterest: '9605100',
          })
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('does not assign unkeyed compressed pac entries by registry order', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'pac',
          data: await encodeCompressed([
            ['', [indexedPerpCtx('0.000392'), indexedPerpCtx('13.339')]],
          ]),
        })
      )

      await vi.waitFor(() => {
        const event = listener.mock.calls.at(-1)?.[0]
        expect(event.data).toEqual({})
      })
    })

    it('emits known spot context from compressed sac and ignores unknown keys', async () => {
      vi.useFakeTimers()
      try {
        const spotMarket: Market = {
          ...HL_SPOT_MARKET,
          id: 'PURR/USDC',
          baseAsset: {
            ...HL_SPOT_MARKET.baseAsset,
            id: '142',
            displaySymbol: 'PURR',
          },
        }
        const provider = createEnrichingProvider([...HL_MARKETS, spotMarket])
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'sac',
            data: await encodeCompressed({
              PURR: {
                prevDayPx: '1',
                dayNtlVlm: '2',
                markPx: '3',
                midPx: '4',
              },
              '@142': {
                prevDayPx: '1',
                dayNtlVlm: '2',
                markPx: '3',
                midPx: '4',
              },
              'PURR/USDC': {
                prevDayPx: '0.09',
                dayNtlVlm: '1234567.89',
                markPx: '0.1',
                midPx: '0.1',
                dayBaseVlm: '13',
                circulatingSupply: '590000000000000.123456',
              },
              '#999': {
                prevDayPx: '1',
                dayNtlVlm: '2',
                markPx: '3',
                midPx: '4',
              },
            }),
          })
        )

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data['PURR/USDC']).toMatchObject({
            provider: providerKey,
            marketId: 'PURR/USDC',
            midPrice: '0.1',
            markPrice: '0.1',
            prevDayPrice: '0.09',
            volume24h: '1234567.89',
            marketCap: '59000000000000.0123456',
          })
          expect(event.data['PURR/USDC'].openInterest).toBeUndefined()
          expect(event.data['#999']).toBeUndefined()
        })

        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'sac',
            data: await encodeCompressed({
              'PURR/USDC': { dayNtlVlm: '1235000' },
            }),
          })
        )

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data['PURR/USDC']).toMatchObject({
            midPrice: '0.1',
            markPrice: '0.1',
            prevDayPrice: '0.09',
            volume24h: '1235000',
            marketCap: '59000000000000.0123456',
          })
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('merges perp asset contexts across sub-dexs into the marketsContext map', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'allDexsAssetCtxs',
          data: {
            assetCtxs: [
              [
                '',
                [
                  {
                    coin: 'BTC',
                    funding: '0.0001',
                    openInterest: '100',
                    dayNtlVlm: '1',
                    prevDayPx: '94000',
                    markPx: '95000',
                    midPx: '95001',
                    oraclePx: '94998',
                  },
                ],
              ],
              [
                'xyz',
                [
                  {
                    coin: 'xyz:BRENTOIL',
                    funding: '0.0002',
                    openInterest: '50',
                    dayNtlVlm: '2',
                    prevDayPx: '70',
                    markPx: '70.50',
                    midPx: '70.49',
                    oraclePx: '70.48',
                  },
                ],
              ],
            ],
          },
        })
      )

      const event = listener.mock.calls.at(-1)?.[0]
      expect(Object.keys(event.data).sort()).toEqual(['BTC', 'xyz:BRENTOIL'])
      expect(event.data['xyz:BRENTOIL'].midPrice).toBe('70.49')
    })

    it('overlays fastAssetCtxs mid+mark onto a perp without clearing oracle/metadata', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'allDexsAssetCtxs',
            data: {
              assetCtxs: [
                [
                  '',
                  [
                    {
                      coin: 'BTC',
                      funding: '0.0001',
                      openInterest: '100',
                      dayNtlVlm: '1000000',
                      prevDayPx: '94000',
                      markPx: '95000',
                      midPx: '95001',
                      oraclePx: '94998',
                    },
                  ],
                ],
              ],
            },
          })
        )

        // A later fastAssetCtxs frame updates mid + mark; the rarer asset-context
        // feed's oracle/metadata must persist (field-level last-write-wins). The
        // open-interest notional follows the emitted mark: 100 × 95480.
        await seedFast({ BTC: { midPx: '95500', markPx: '95480' } })

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data.BTC).toMatchObject({
            provider: providerKey,
            marketId: 'BTC',
            midPrice: '95500',
            markPrice: '95480',
            oraclePrice: '94998',
            openInterest: '9548000',
          })
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('emits a perp mid+mark from fastAssetCtxs with no allDexsAssetCtxs frame', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        // No allDexsAssetCtxs frame at all (HL's aggregate feed is idle); the
        // high-frequency fastAssetCtxs feed alone drives mid + mark.
        await seedFast({ ETH: { midPx: '3400', markPx: '3401' } })
        await seedFast({ ETH: { midPx: '3411', markPx: '3412' } })

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.channel).toBe('marketsContext')
          expect(event.data.ETH).toEqual({
            provider: providerKey,
            marketId: 'ETH',
            midPrice: '3411',
            markPrice: '3412',
          })
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('coalesces a fastAssetCtxs backlog to its newest frame', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      // Encode up front, then dispatch the three frames synchronously: the
      // decode is async by construction, so all three queue behind the chain
      // before any decode can complete — the stalled-backlog case.
      const frames = await Promise.all([
        encodeCompressed({ BTC: { midPx: '95000', markPx: '95001' } }),
        encodeCompressed({ ETH: { midPx: '3400', markPx: '3401' } }),
        encodeCompressed({ SOL: { midPx: '150', markPx: '151' } }),
      ])
      for (const data of frames) {
        getMockRwsInstance().simulateMessage(
          JSON.stringify({ channel: 'fastAssetCtxs', data })
        )
      }

      await vi.waitFor(() => {
        const event = listener.mock.calls.at(-1)?.[0]
        expect(event.data.SOL).toEqual({
          provider: providerKey,
          marketId: 'SOL',
          midPrice: '150',
          markPrice: '151',
        })
      })
      await flushMicrotasks()

      // Only the newest queued frame decoded and applied; the stale backlog
      // frames never surfaced in any emission.
      for (const [event] of listener.mock.calls) {
        expect(event.data.BTC).toBeUndefined()
        expect(event.data.ETH).toBeUndefined()
      }
    })

    it('updates a builder/sub-dex coin and merges incremental frames', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        await seedFast({
          BTC: { midPx: '95000', markPx: '95001' },
          'xyz:NVDA': { midPx: '145.2', markPx: '145.3' },
        })
        // Incremental frame: only BTC changes; xyz:NVDA must persist, and BTC's
        // mark (absent from this frame) keeps its prior value.
        await seedFast({ BTC: { midPx: '95500' } })

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data.BTC).toEqual({
            provider: providerKey,
            marketId: 'BTC',
            midPrice: '95500',
            markPrice: '95001',
          })
          expect(event.data['xyz:NVDA']).toEqual({
            provider: providerKey,
            marketId: 'xyz:NVDA',
            midPrice: '145.2',
            markPrice: '145.3',
          })
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('keeps untouched markets referentially stable across incremental frames', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        seedMids({ BTC: '95001', ETH: '3401' })
        const first = listener.mock.calls.at(-1)?.[0]

        // fastAssetCtxs frame touches only BTC.
        await seedFast({ BTC: { midPx: '95500' } })

        await waitForMarketsContext(() => {
          const second = listener.mock.calls.at(-1)?.[0]
          expect(second.data).not.toBe(first.data)
          expect(second.data.ETH).toBe(first.data.ETH)
          expect(second.data.BTC).not.toBe(first.data.BTC)
          expect(second.data.BTC.midPrice).toBe('95500')
          // The earlier snapshot must not have been mutated by the later frame.
          expect(first.data.BTC.midPrice).toBe('95001')
        })

        const second = listener.mock.calls.at(-1)?.[0]

        // pac frame touches only ETH.
        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'pac',
            data: await encodeCompressed([
              ['', [{ coin: 'ETH', midPx: '3410' }]],
            ]),
          })
        )

        await waitForMarketsContext(() => {
          const third = listener.mock.calls.at(-1)?.[0]
          expect(third.data).not.toBe(second.data)
          expect(third.data.BTC).toBe(second.data.BTC)
          expect(third.data.ETH).not.toBe(second.data.ETH)
          expect(third.data.ETH.midPrice).toBe('3410')
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('drops a fast-only market whose mid is nulled and no other feed covers it', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        await seedFast({ ETH: { midPx: '3400' } })

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data.ETH).toEqual({
            provider: providerKey,
            marketId: 'ETH',
            midPrice: '3400',
            markPrice: '3400',
          })
        })

        // HL sends midPx null when the book empties; with no mark and no
        // asset-context frame the market no longer maps to a context.
        await seedFast({ ETH: { midPx: null } })

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data.ETH).toBeUndefined()
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it('keeps perp entries referentially stable across sac frames touching only spot', async () => {
      vi.useFakeTimers()
      try {
        const spotMarket: Market = {
          ...HL_SPOT_MARKET,
          id: 'PURR/USDC',
          baseAsset: {
            ...HL_SPOT_MARKET.baseAsset,
            id: '142',
            displaySymbol: 'PURR',
          },
        }
        const provider = createEnrichingProvider([...HL_MARKETS, spotMarket])
        const listener = vi.fn()

        await provider.subscribe(
          { channel: 'marketsContext', dex: 'hyperliquid' },
          listener
        )

        seedMids({ BTC: '95001' })
        const first = listener.mock.calls.at(-1)?.[0]

        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'sac',
            data: await encodeCompressed({
              'PURR/USDC': {
                prevDayPx: '0.09',
                dayNtlVlm: '2',
                markPx: '0.1',
                midPx: '0.11',
              },
            }),
          })
        )

        await waitForMarketsContext(() => {
          const second = listener.mock.calls.at(-1)?.[0]
          expect(second.data).not.toBe(first.data)
          expect(second.data.BTC).toBe(first.data.BTC)
          expect(second.data['PURR/USDC']).toMatchObject({
            provider: providerKey,
            marketId: 'PURR/USDC',
            midPrice: '0.11',
            markPrice: '0.1',
          })
        })
      } finally {
        vi.useRealTimers()
      }
    })

    it.each([
      'hyperliquid',
      'hyperliquid-testnet',
    ])('stamps the %s provider key on every emitted market context', async (key) => {
      vi.useFakeTimers()
      try {
        const spotMarket: Market = {
          ...HL_SPOT_MARKET,
          id: 'PURR/USDC',
          baseAsset: {
            ...HL_SPOT_MARKET.baseAsset,
            id: '142',
            displaySymbol: 'PURR',
          },
        }
        marketsFetchMock.mockResolvedValue({
          markets: [...HL_MARKETS, spotMarket],
        })
        const provider = new HyperliquidWsProvider(
          'wss://api.hyperliquid.xyz/ws',
          key,
          freshClient()
        )
        const allListener = vi.fn()
        const perpListener = vi.fn()
        const spotListener = vi.fn()
        await provider.subscribe(
          { channel: 'marketsContext', dex: key },
          allListener
        )
        await provider.subscribe(
          { channel: 'marketContext', dex: key, marketId: 'BTC' },
          perpListener
        )
        await provider.subscribe(
          { channel: 'marketContext', dex: key, marketId: 'PURR/USDC' },
          spotListener
        )

        seedMids({ BTC: '95001' })
        await seedFast({ ETH: { midPx: '3400', markPx: '3401' } })
        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'sac',
            data: await encodeCompressed({
              'PURR/USDC': {
                prevDayPx: '0.09',
                dayNtlVlm: '2',
                markPx: '0.1',
                midPx: '0.11',
              },
            }),
          })
        )
        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'activeAssetCtx',
            data: {
              coin: 'BTC',
              ctx: {
                funding: 0.0001,
                openInterest: 100,
                dayNtlVlm: 1000000,
                prevDayPx: 94000,
                markPx: 95000,
                midPx: 95001,
                oraclePx: 94998,
              },
            },
          })
        )
        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'activeSpotAssetCtx',
            data: {
              coin: 'PURR/USDC',
              ctx: {
                prevDayPx: '0.09',
                dayNtlVlm: '2',
                markPx: '0.1',
                midPx: '0.11',
              },
            },
          })
        )

        await waitForMarketsContext(() => {
          const data = allListener.mock.calls.at(-1)?.[0].data
          expect(data?.BTC?.provider).toBe(key)
          expect(data?.ETH?.provider).toBe(key)
          expect(data?.['PURR/USDC']?.provider).toBe(key)
        })
        expect(perpListener.mock.calls.at(-1)?.[0].data.provider).toBe(key)
        expect(spotListener.mock.calls.at(-1)?.[0].data.provider).toBe(key)
      } finally {
        vi.useRealTimers()
      }
    })

    it('should emit candle event for candle channel', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        {
          channel: 'candle',
          dex: 'hyperliquid',
          marketId: 'BTC',
          interval: '1h',
        },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'candle',
          data: {
            t: 1704063600000,
            T: 1704067200000,
            s: 'BTC',
            i: '1h',
            o: '94000',
            c: '95000',
            h: '95500',
            l: '93500',
            v: '100',
            n: 50,
          },
        })
      )

      expect(listener).toHaveBeenCalledWith({
        channel: 'candle',
        data: {
          t: 1704063600000,
          o: '94000',
          h: '95500',
          l: '93500',
          c: '95000',
          v: '100',
        },
      })
    })

    it('emits public trades for the subscribed market', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'trades', dex: 'hyperliquid', marketId: 'BTC' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'trades',
          data: [
            {
              coin: 'BTC',
              side: 'B',
              px: '94000',
              sz: '0.1',
              time: 1704067200000,
              tid: 123,
            },
          ],
        })
      )

      expect(listener).toHaveBeenCalledWith({
        channel: 'trades',
        data: [
          {
            provider: 'hyperliquid',
            marketId: 'BTC',
            price: '94000',
            size: '0.1',
            timestamp: 1704067200000,
            side: 'buy',
            id: '123',
          },
        ],
      })
    })
  })
})
