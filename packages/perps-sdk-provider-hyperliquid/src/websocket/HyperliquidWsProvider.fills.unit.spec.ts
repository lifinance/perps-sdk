import {
  WS_CHANNEL_TEARDOWN_LINGER_MS,
  WS_FRAME_ENRICHMENT_TIMEOUT_MS,
  wsLog,
} from '@lifi/perps-sdk'
import {
  type Fill,
  LiquidationMethod,
  OrderSide,
  type Subscription,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  HL_MARKETS,
  HL_TWAP_SLICE_FILL_REFERENCE,
} from '../../test/fixtures.js'
import {
  activeAssetDataFetchMock,
  allDexsFrame,
  createEnrichingProvider,
  createProvider,
  flushMicrotasks,
  freshClient,
  getMockRwsInstance,
  marketsFetchMock,
  orderMetadata,
  orderStatusFetchMock,
  providerKey,
  sparseOrderUpdate,
} from '../../test/HyperliquidWsProviderFixtures.js'
import { HyperliquidWsProvider } from './HyperliquidWsProvider.js'

describe('HyperliquidWsProvider', () => {
  describe('subscribe', () => {
    it('subscribes fills to the userFills and userTwapSliceFills feeds', async () => {
      const provider = createProvider()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )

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

    it('shares both fill feeds between listeners and unsubscribes both when the last listener releases', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()
        const sub: Subscription = {
          channel: 'fills',
          dex: 'hyperliquid',
          address: '0xabc',
        }

        const unsubFirst = await provider.subscribe(sub, vi.fn())
        const unsubSecond = await provider.subscribe(sub, vi.fn())
        expect(getMockRwsInstance().sent).toHaveLength(2)

        getMockRwsInstance().sent = []
        unsubFirst()
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
        expect(getMockRwsInstance().sent).toEqual([])

        unsubSecond()
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
        expect(getMockRwsInstance().sent.map((s) => JSON.parse(s))).toEqual([
          {
            method: 'unsubscribe',
            subscription: { type: 'userFills', user: '0xabc' },
          },
          {
            method: 'unsubscribe',
            subscription: { type: 'userTwapSliceFills', user: '0xabc' },
          },
        ])
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('message handling', () => {
    it('should emit fills event for userFills channel', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userFills',
          data: {
            isSnapshot: false,
            user: '0xuser1',
            fills: [
              {
                tid: 555,
                coin: 'BTC',
                side: 'B',
                px: '94000',
                sz: '0.1',
                dir: 'Open Long',
                fee: '4.70',
                closedPnl: '0',
                time: 1704067200000,
                startPosition: '0.0',
              },
            ],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('fills')
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({
        id: '555',
        market: { id: 'BTC' },
        side: OrderSide.BUY,
        price: '94000',
        size: '0.1',
        fee: { amount: '4.70', asset: 'USDC' },
      })
    })

    describe('return on equity of a live closing fill', () => {
      const user = '0x1234567890123456789012345678901234567890'
      const btcFill = (tid: number, closing: boolean) => ({
        tid,
        coin: 'BTC',
        side: closing ? 'A' : 'B',
        px: '101000',
        sz: '0.1',
        dir: closing ? 'Close Long' : 'Open Long',
        fee: '4.70',
        closedPnl: closing ? '100' : '0',
        time: 1704067200000,
        startPosition: closing ? '0.2' : '0.0',
      })
      const fillsFrame = (fills: unknown[]) =>
        JSON.stringify({
          channel: 'userFills',
          data: { isSnapshot: false, user, fills },
        })
      const leverageData = (body: { user: string; coin: string }) => ({
        user: body.user,
        coin: body.coin,
        leverage: { type: 'cross', value: 20 },
        maxTradeSzs: ['1.5', '1.5'],
        availableToTrade: ['15000.0', '15000.0'],
        markPx: '101000.0',
      })

      it('reads the current leverage once for the market of the closing fills', async () => {
        activeAssetDataFetchMock.mockReset().mockImplementation(leverageData)
        const provider = createEnrichingProvider()
        const listener = vi.fn()
        await provider.subscribe(
          { channel: 'fills', dex: 'hyperliquid', address: user },
          listener
        )

        getMockRwsInstance().simulateMessage(
          fillsFrame([btcFill(1, true), btcFill(2, true), btcFill(3, false)])
        )

        await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
        const [first, second, opening] = listener.mock.calls[0][0].data
        for (const fill of [first, second]) {
          expect(fill).toMatchObject({
            closedSize: '0.1',
            entryPrice: '100000',
            returnOnEquity: '20',
          })
        }
        expect(opening).not.toHaveProperty('returnOnEquity')
        expect(activeAssetDataFetchMock).toHaveBeenCalledOnce()
        expect(activeAssetDataFetchMock).toHaveBeenCalledWith(
          { type: 'activeAssetData', user, coin: 'BTC' },
          expect.any(AbortSignal)
        )
      })

      it('emits frames in arrival order while a leverage read is pending', async () => {
        let release!: () => void
        const pending = new Promise<void>((resolve) => {
          release = resolve
        })
        activeAssetDataFetchMock
          .mockReset()
          .mockImplementation(async (body) => {
            await pending
            return leverageData(body)
          })
        const provider = createEnrichingProvider()
        const listener = vi.fn()
        await provider.subscribe(
          { channel: 'fills', dex: 'hyperliquid', address: user },
          listener
        )

        getMockRwsInstance().simulateMessage(fillsFrame([btcFill(1, true)]))
        getMockRwsInstance().simulateMessage(fillsFrame([btcFill(2, false)]))
        await flushMicrotasks()
        expect(listener).not.toHaveBeenCalled()

        release()
        await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2))
        expect(listener.mock.calls.map(([event]) => event.data[0].id)).toEqual([
          '1',
          '2',
        ])
        expect(listener.mock.calls[0][0].data[0].returnOnEquity).toBe('20')
      })

      it('emits the closing fill without ROE when the leverage read fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        activeAssetDataFetchMock
          .mockReset()
          .mockResolvedValue(new Response('{}', { status: 500 }))
        const provider = createEnrichingProvider()
        const listener = vi.fn()
        await provider.subscribe(
          { channel: 'fills', dex: 'hyperliquid', address: user },
          listener
        )

        getMockRwsInstance().simulateMessage(fillsFrame([btcFill(1, true)]))

        await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
        const [fill] = listener.mock.calls[0][0].data
        expect(fill).toMatchObject({ closedSize: '0.1', entryPrice: '100000' })
        expect(fill).not.toHaveProperty('returnOnEquity')
        warn.mockRestore()
      })

      it('emits the closing fill without ROE when the leverage read exceeds the timeout', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        activeAssetDataFetchMock.mockReset().mockImplementation(
          (_body: unknown, signal: AbortSignal) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => reject(signal.reason))
            })
        )
        const provider = createEnrichingProvider()
        const listener = vi.fn()
        await provider.subscribe(
          { channel: 'fills', dex: 'hyperliquid', address: user },
          listener
        )
        vi.useFakeTimers()
        try {
          getMockRwsInstance().simulateMessage(fillsFrame([btcFill(1, true)]))
          getMockRwsInstance().simulateMessage(fillsFrame([btcFill(2, false)]))
          await vi.advanceTimersByTimeAsync(WS_FRAME_ENRICHMENT_TIMEOUT_MS - 1)
          expect(listener).not.toHaveBeenCalled()

          await vi.advanceTimersByTimeAsync(1)
          expect(listener).toHaveBeenCalledTimes(2)
        } finally {
          vi.useRealTimers()
        }
        const [closing] = listener.mock.calls[0][0].data
        expect(closing).toMatchObject({ id: '1', closedSize: '0.1' })
        expect(closing).not.toHaveProperty('returnOnEquity')
        expect(listener.mock.calls[1][0].data[0].id).toBe('2')
        expect(warn).toHaveBeenCalledWith(
          '[hyperliquid:ws] fill leverage read failed; the frame emits without it',
          expect.objectContaining({ name: 'TimeoutError' })
        )
        warn.mockRestore()
      })

      it('emits nothing for a frame whose leverage read settles after close', async () => {
        let release!: () => void
        const pending = new Promise<void>((resolve) => {
          release = resolve
        })
        activeAssetDataFetchMock
          .mockReset()
          .mockImplementation(async (body) => {
            await pending
            return leverageData(body)
          })
        const provider = createEnrichingProvider()
        const listener = vi.fn()
        await provider.subscribe(
          { channel: 'fills', dex: 'hyperliquid', address: user },
          listener
        )

        getMockRwsInstance().simulateMessage(fillsFrame([btcFill(1, true)]))
        await flushMicrotasks()
        provider.close()
        release()
        await vi.waitFor(() =>
          expect(activeAssetDataFetchMock).toHaveBeenCalledOnce()
        )
        await flushMicrotasks()

        expect(listener).not.toHaveBeenCalled()
      })
    })

    it('marks a live liquidation fill only for the liquidated subscriber', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      const liquidationFill = (tid: number, liquidatedUser: string) => ({
        tid,
        coin: 'BTC',
        side: 'A',
        px: '94000',
        sz: '0.1',
        dir: 'Close Long',
        fee: '4.70',
        closedPnl: '-12',
        crossed: true,
        time: 1704067200000,
        startPosition: '0.1',
        liquidation: { liquidatedUser, markPx: '94100', method: 'market' },
      })

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userFills',
          data: {
            isSnapshot: false,
            user: '0xuser1',
            fills: [
              liquidationFill(556, '0xuser1'),
              liquidationFill(557, '0xother'),
            ],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const [own, counterparty] = listener.mock.calls[0][0].data
      expect(own.liquidation).toEqual({
        method: LiquidationMethod.MARKET,
        markPrice: '94100',
      })
      expect(counterparty).not.toHaveProperty('liquidation')
    })

    it('suppresses the isSnapshot history and emits only the subsequent live fill', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      const historical = (tid: number) => ({
        tid,
        coin: 'BTC',
        side: 'B',
        px: '90000',
        sz: '0.1',
        dir: 'Open Long',
        fee: '4.50',
        closedPnl: '0',
        time: 1704067200000,
        startPosition: '0.0',
      })

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userFills',
          data: {
            isSnapshot: true,
            user: '0xuser1',
            fills: [historical(1), historical(2), historical(3)],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      expect(listener.mock.calls[0][0]).toMatchObject({
        channel: 'fills',
        data: [],
      })

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userFills',
          data: {
            isSnapshot: false,
            user: '0xuser1',
            fills: [{ ...historical(999), px: '94000' }],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2))
      const live = listener.mock.calls[1][0]
      expect(live.data).toHaveLength(1)
      expect(live.data[0]).toMatchObject({ id: '999', price: '94000' })
    })

    it('does not re-emit snapshot fills when a reconnect replays the subscription', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      const snapshotFrame = JSON.stringify({
        channel: 'userFills',
        data: {
          isSnapshot: true,
          user: '0xuser1',
          fills: [
            {
              tid: 42,
              coin: 'BTC',
              side: 'B',
              px: '90000',
              sz: '0.1',
              dir: 'Open Long',
              fee: '4.50',
              closedPnl: '0',
              time: 1704067200000,
              startPosition: '0.0',
            },
          ],
        },
      })

      getMockRwsInstance().simulateMessage(snapshotFrame)

      // Reconnect: the base replays the subscribe and the venue re-sends the
      // same snapshot.
      getMockRwsInstance().simulateOpen()
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(snapshotFrame)

      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2))
      for (const call of listener.mock.calls) {
        expect(call[0].data).toHaveLength(0)
      }
    })

    it('emits a live userTwapSliceFills frame without isSnapshot on the fills channel', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userTwapSliceFills',
          data: {
            user: '0xuser1',
            twapSliceFills: [HL_TWAP_SLICE_FILL_REFERENCE],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('fills')
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({
        id: '648473049019291',
        orderId: '590716607007',
        market: { id: 'ETH' },
        side: OrderSide.SELL,
        size: '0.0161',
        price: '3101.5',
        fee: { amount: '0.022455', asset: 'USDC' },
        realizedPnl: '1.288',
        createdAt: '2026-10-29T18:55:20.247Z',
      })
      expect(event.data[0].explorerLink).toBeUndefined()
    })

    it('suppresses the userTwapSliceFills snapshot and emits only the subsequent live slice', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      const snapshotFrame = JSON.stringify({
        channel: 'userTwapSliceFills',
        data: {
          isSnapshot: true,
          user: '0xuser1',
          twapSliceFills: [HL_TWAP_SLICE_FILL_REFERENCE],
        },
      })
      getMockRwsInstance().simulateMessage(snapshotFrame)
      getMockRwsInstance().simulateOpen()
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(snapshotFrame)

      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2))
      for (const call of listener.mock.calls) {
        expect(call[0]).toMatchObject({ channel: 'fills', data: [] })
      }

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userTwapSliceFills',
          data: {
            isSnapshot: false,
            user: '0xuser1',
            twapSliceFills: [
              {
                ...HL_TWAP_SLICE_FILL_REFERENCE,
                fill: { ...HL_TWAP_SLICE_FILL_REFERENCE.fill, tid: 999 },
              },
            ],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(3))
      expect(
        listener.mock.calls[2][0].data.map((fill: Fill) => fill.id)
      ).toEqual(['999'])
    })

    it('skips a userTwapSliceFills frame without a twapSliceFills array', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const warn = vi.spyOn(wsLog, 'parseFailure').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userTwapSliceFills',
          data: { user: '0xuser1' },
        })
      )

      expect(listener).not.toHaveBeenCalled()
      expect(warn).toHaveBeenCalledOnce()
      warn.mockRestore()
    })

    it('delivers fills when the venue echoes the user address in checksummed form', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xAbCdUser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userFills',
          data: {
            isSnapshot: false,
            user: '0xAbCdUser1',
            fills: [
              {
                tid: 555,
                coin: 'BTC',
                side: 'B',
                px: '94000',
                sz: '0.1',
                dir: 'Open Long',
                fee: '4.70',
                closedPnl: '0',
                time: 1704067200000,
                startPosition: '0.0',
              },
            ],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('fills')
      expect(event.data[0]).toMatchObject({ id: '555', market: { id: 'BTC' } })
    })

    it('surfaces (logs) a fill on a market absent from /markets instead of swallowing it', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userFills',
          data: {
            isSnapshot: false,
            user: '0xuser1',
            fills: [
              {
                tid: 555,
                coin: '@142',
                side: 'B',
                px: '94000',
                sz: '0.1',
                dir: 'Buy',
                fee: '4.70',
                closedPnl: '0',
                time: 1704067200000,
                startPosition: '0.0',
              },
            ],
          },
        })
      )

      expect(warnSpy).toHaveBeenCalledOnce()
      await vi.waitFor(() =>
        expect(listener).toHaveBeenCalledWith({ channel: 'fills', data: [] })
      )
      warnSpy.mockRestore()
    })
  })

  describe('unknown-market items in account streams', () => {
    it('emits the known market positions when a frame also carries an unknown market', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        allDexsFrame('0xuser1', [
          ['', ['BTC']],
          ['xyz', ['xyz:BRENTOIL']],
        ])
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('positions')
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({ market: { id: 'BTC' } })
      expect(warnSpy).toHaveBeenCalledOnce()
      warnSpy.mockRestore()
    })

    it('emits the known market fill when a frame also carries an unknown market', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      const fill = {
        side: 'B',
        px: '94000',
        sz: '0.1',
        dir: 'Buy',
        fee: '4.70',
        closedPnl: '0',
        time: 1704067200000,
        startPosition: '0.0',
      }
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userFills',
          data: {
            isSnapshot: false,
            user: '0xuser1',
            fills: [
              { ...fill, tid: 1, coin: '@999' },
              { ...fill, tid: 2, coin: 'BTC' },
            ],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({ id: '2', market: { id: 'BTC' } })
      warnSpy.mockRestore()
    })

    it('emits the known market order when a frame also carries an unknown market', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      orderStatusFetchMock
        .mockReset()
        .mockResolvedValue(orderMetadata({ oid: 101 }))

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [
            sparseOrderUpdate({ oid: 100, coin: 'xyz:BRENTOIL' }),
            sparseOrderUpdate({ oid: 101 }),
          ],
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const event = listener.mock.calls[0][0]
      expect(event.data.orders).toHaveLength(1)
      expect(event.data.orders[0]).toMatchObject({
        orderId: '101',
        market: { id: 'BTC' },
      })
      warnSpy.mockRestore()
    })

    it('skips an unknown market id without refetching the registry', async () => {
      marketsFetchMock.mockReset()
      marketsFetchMock.mockResolvedValue({ markets: HL_MARKETS })
      const provider = new HyperliquidWsProvider(
        'wss://api.hyperliquid.xyz/ws',
        providerKey,
        freshClient()
      )
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      expect(marketsFetchMock).toHaveBeenCalledTimes(1)

      const frame = allDexsFrame('0xuser1', [
        ['', ['BTC']],
        ['xyz', ['xyz:BRENTOIL']],
      ])
      getMockRwsInstance().simulateMessage(frame)
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(frame)

      expect(marketsFetchMock).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenCalledTimes(2)
      expect(
        listener.mock.calls[0][0].data.map((p: any) => p.market.id)
      ).toEqual(['BTC'])
      expect(
        listener.mock.calls[1][0].data.map((p: any) => p.market.id)
      ).toEqual(['BTC'])
      warnSpy.mockRestore()
    })
  })
})
