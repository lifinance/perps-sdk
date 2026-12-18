import { WS_FRAME_ENRICHMENT_TIMEOUT_MS } from '@lifi/perps-sdk'
import { OrderStatus } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  feed,
  makeProvider,
  ONDO_MARKETS,
  RAW_FILL,
  RAW_ORDER,
  RAW_POSITION,
  seededStorage,
  stubSocket,
  TEST_ADDR,
} from '../../test/OndoWsProviderFixtures.js'

const RAW_TRIGGER_ORDER = {
  ...RAW_ORDER,
  orderId: 'ord-2',
  type: 'stopMarket',
  status: 'untriggered',
  stopOrderType: 'stopLoss',
  triggerPrice: '220.00',
}

describe('OndoWsProvider', () => {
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

  describe('authenticated channels', () => {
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
})
