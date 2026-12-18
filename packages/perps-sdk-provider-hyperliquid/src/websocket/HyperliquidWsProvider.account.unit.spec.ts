import {
  WS_CHANNEL_TEARDOWN_LINGER_MS,
  WS_FRAME_ENRICHMENT_TIMEOUT_MS,
} from '@lifi/perps-sdk'
import {
  type Market,
  type Order,
  OrderSide,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  type Subscription,
  TriggerCondition,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  HL_DELISTED_MARKET,
  HL_FRONTEND_OPEN_ORDERS,
  HL_MARKETS,
  HL_SPOT_MARKET,
} from '../../test/fixtures.js'
import {
  accountExistsFetchMock,
  allDexsFrame,
  createEnrichingProvider,
  createProvider,
  freshClient,
  frontendOpenOrdersFetchMock,
  getMockRwsInstance,
  orderMetadata,
  orderStatusFetchMock,
  providerKey,
  seedFast,
  sparseOrderUpdate,
  XYZ_BRENTOIL_MARKET,
} from '../../test/HyperliquidWsProviderFixtures.js'
import { getOrders } from '../services/getOrders.js'
import type {
  HlFrontendOpenOrder,
  HlOrderStatusResponse,
  HlWsOrder,
} from '../types/index.js'

describe('HyperliquidWsProvider', () => {
  describe('account access', () => {
    const address = '0x3A18b8e1e653DF2a60e312e342084604F5E3e876'
    const subscriptions: Subscription[] = [
      { channel: 'orderUpdates', dex: providerKey, address },
      { channel: 'fills', dex: providerKey, address },
      { channel: 'positions', dex: providerKey, address },
      { channel: 'spotBalances', dex: providerKey, address },
      { channel: 'accountSummary', dex: providerKey, address },
      {
        channel: 'availableToTrade',
        dex: providerKey,
        address,
        marketId: 'BTC',
      },
    ]

    it.each(
      subscriptions
    )('$channel rejects an address with no Hyperliquid account', async (subscription) => {
      accountExistsFetchMock.mockResolvedValueOnce({
        userExists: false,
        fee: '1.0',
      })
      const provider = createProvider()

      await expect(
        provider.subscribe(subscription, vi.fn())
      ).rejects.toMatchObject({
        code: PerpsErrorCode.AccountNotFound,
        tool: providerKey,
      })
      expect(getMockRwsInstance().sent).toEqual([])
    })

    it('coalesces concurrent checks and retries after a missing account is funded', async () => {
      accountExistsFetchMock.mockClear()
      let resolveCheck!: (value: { userExists: boolean; fee: string }) => void
      accountExistsFetchMock.mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveCheck = resolve
          })
      )
      const provider = createProvider()
      const attempts = subscriptions.map((subscription) =>
        provider.subscribe(subscription, vi.fn())
      )

      await vi.waitFor(() => {
        expect(accountExistsFetchMock).toHaveBeenCalledOnce()
      })
      resolveCheck({ userExists: false, fee: '1.0' })
      const results = await Promise.allSettled(attempts)

      for (const result of results) {
        expect(result.status).toBe('rejected')
        if (result.status === 'rejected') {
          expect(result.reason).toMatchObject({
            code: PerpsErrorCode.AccountNotFound,
            tool: providerKey,
          })
        }
      }
      expect(getMockRwsInstance().sent).toEqual([])

      const unsubscribe = await provider.subscribe(subscriptions[0], vi.fn())
      expect(accountExistsFetchMock).toHaveBeenCalledTimes(2)
      unsubscribe()
    })
  })

  describe('availableToTrade channel', () => {
    const address = '0x3A18b8e1e653DF2a60e312e342084604F5E3e876'

    const subscriptionFor = (marketId: string): Subscription => ({
      channel: 'availableToTrade',
      dex: 'hyperliquid',
      address,
      marketId,
    })

    const activeAssetDataFrame = (
      coin: string,
      availableToTrade: unknown = ['431.749348', '182.319517']
    ) =>
      JSON.stringify({
        channel: 'activeAssetData',
        data: {
          user: address.toLowerCase(),
          coin,
          leverage: { type: 'cross', value: 10 },
          maxTradeSzs: ['1.0', '2.0'],
          availableToTrade,
          markPx: '95000.0',
        },
      })

    it('subscribes to activeAssetData for the selected market', async () => {
      const provider = createEnrichingProvider()

      await provider.subscribe(subscriptionFor('BTC'), vi.fn())

      expect(JSON.parse(getMockRwsInstance().sent[0])).toEqual({
        method: 'subscribe',
        subscription: {
          type: 'activeAssetData',
          user: address.toLowerCase(),
          coin: 'BTC',
        },
      })
    })

    it('emits both sides against the market margin asset', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(subscriptionFor('BTC'), listener)

      getMockRwsInstance().simulateMessage(activeAssetDataFrame('BTC'))

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0]).toEqual({
        channel: 'availableToTrade',
        data: {
          providerId: 'hyperliquid',
          marketId: 'BTC',
          asset: {
            providerId: 'hyperliquid',
            id: '0',
            displaySymbol: 'USDC',
            logoURI: '',
          },
          buy: '431.749348',
          sell: '182.319517',
        },
      })
    })

    it('opens one wire subscription per selected market', async () => {
      const provider = createEnrichingProvider()
      const btcListener = vi.fn()
      const ethListener = vi.fn()
      await provider.subscribe(subscriptionFor('BTC'), btcListener)
      await provider.subscribe(subscriptionFor('ETH'), ethListener)

      getMockRwsInstance().simulateMessage(activeAssetDataFrame('ETH'))

      expect(ethListener).toHaveBeenCalledOnce()
      expect(btcListener).not.toHaveBeenCalled()
      expect(
        getMockRwsInstance().sent.map((s) => JSON.parse(s).subscription.coin)
      ).toEqual(['BTC', 'ETH'])
    })

    it('rejects a subscription for a delisted market', async () => {
      accountExistsFetchMock.mockClear()
      const provider = createEnrichingProvider([
        ...HL_MARKETS,
        HL_DELISTED_MARKET,
      ])
      accountExistsFetchMock.mockResolvedValueOnce({
        userExists: false,
        fee: '1.0',
      })

      await expect(
        provider.subscribe(subscriptionFor('DELISTED'), vi.fn())
      ).rejects.toMatchObject({
        code: PerpsErrorCode.MarketNotFound,
        tool: 'hyperliquid',
      })
      expect(accountExistsFetchMock).not.toHaveBeenCalled()
      accountExistsFetchMock.mockReset()
      accountExistsFetchMock.mockResolvedValue({
        userExists: true,
        fee: '0.0',
      })
    })

    it('rejects a spot market and sends no wire subscription', async () => {
      accountExistsFetchMock.mockClear()
      const provider = createEnrichingProvider()
      accountExistsFetchMock.mockResolvedValueOnce({
        userExists: false,
        fee: '1.0',
      })

      await expect(
        provider.subscribe(subscriptionFor(HL_SPOT_MARKET.id), vi.fn())
      ).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
        tool: 'hyperliquid',
      })
      expect(getMockRwsInstance().sent).toHaveLength(0)
      expect(accountExistsFetchMock).not.toHaveBeenCalled()
      accountExistsFetchMock.mockReset()
      accountExistsFetchMock.mockResolvedValue({
        userExists: true,
        fee: '0.0',
      })
    })

    it.each([
      ['a single amount', ['431.749348']],
      ['an empty list', []],
      ['three amounts', ['1', '2', '3']],
    ])('drops a frame carrying %s and emits nothing', async (_name, amounts) => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      await provider.subscribe(subscriptionFor('BTC'), listener)

      getMockRwsInstance().simulateMessage(activeAssetDataFrame('BTC', amounts))

      expect(listener).not.toHaveBeenCalled()
      expect(warnSpy).toHaveBeenCalledOnce()
      warnSpy.mockRestore()
    })

    it('skips a frame naming an unknown market and keeps the stream open', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      await provider.subscribe(subscriptionFor('BTC'), listener)

      getMockRwsInstance().simulateMessage(activeAssetDataFrame('UNLISTED'))
      getMockRwsInstance().simulateMessage(activeAssetDataFrame('BTC'))

      expect(errorSpy).toHaveBeenCalledOnce()
      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data).toMatchObject({ marketId: 'BTC' })
      warnSpy.mockRestore()
      errorSpy.mockRestore()
    })
  })

  describe('subscribe', () => {
    it.each([
      ['orderUpdates', 'orderUpdates'],
      ['fills', 'userFills'],
      ['positions', 'allDexsClearinghouseState'],
      ['accountSummary', 'allDexsClearinghouseState'],
      ['spotBalances', 'spotState'],
    ] as const)('lowercases the user for the %s subscription payload', async (channel, payloadType) => {
      const provider = createProvider()
      const wallet = '0x3A18b8e1e653DF2a60e312e342084604F5E3e876'
      const subscription: Subscription = {
        channel,
        dex: 'hyperliquid',
        address: wallet,
      }

      await provider.subscribe(subscription, vi.fn())

      expect(JSON.parse(getMockRwsInstance().sent[0])).toMatchObject({
        method: 'subscribe',
        subscription: { type: payloadType, user: wallet.toLowerCase() },
      })
    })

    it('should map orderUpdates subscription to orderUpdates payload', async () => {
      const provider = createProvider()

      await provider.subscribe(
        {
          channel: 'orderUpdates',
          dex: 'hyperliquid',
          address: '0xabc',
        },
        vi.fn()
      )

      expect(JSON.parse(getMockRwsInstance().sent[0])).toEqual({
        method: 'subscribe',
        subscription: { type: 'orderUpdates', user: '0xabc' },
      })
    })

    it('rejects a second orderUpdates subscribe for a different address while the first is live', async () => {
      const provider = createEnrichingProvider()
      const listenerA = vi.fn()
      const listenerB = vi.fn()

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xaaa' },
        listenerA
      )

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xbbb' },
          listenerB
        )
      ).rejects.toThrow(/one orderUpdates address/)

      // No wire subscribe for the rejected address.
      const payloads = getMockRwsInstance().sent.map((s) => JSON.parse(s))
      expect(payloads).not.toContainEqual({
        method: 'subscribe',
        subscription: { type: 'orderUpdates', user: '0xbbb' },
      })

      // Frames keep flowing to the active subscriber only.
      getMockRwsInstance().simulateMessage(
        JSON.stringify({ channel: 'orderUpdates', data: [] })
      )
      await vi.waitFor(() => expect(listenerA).toHaveBeenCalledOnce())
      expect(listenerB).not.toHaveBeenCalled()
    })

    it('rejects a conflicting orderUpdates subscribe even while the first open is still in flight', async () => {
      const provider = createEnrichingProvider()

      const subA = provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xaaa' },
        vi.fn()
      )
      const subB = provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xbbb' },
        vi.fn()
      )

      await expect(subB).rejects.toThrow(/one orderUpdates address/)
      await expect(subA).resolves.toBeTypeOf('function')
    })

    it('shares one orderUpdates channel across listeners for the same address regardless of casing', async () => {
      const provider = createEnrichingProvider()
      const listenerA = vi.fn()
      const listenerB = vi.fn()

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xAAA' },
        listenerA
      )
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xaaa' },
        listenerB
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({ channel: 'orderUpdates', data: [] })
      )
      await vi.waitFor(() => expect(listenerA).toHaveBeenCalledOnce())
      expect(listenerB).toHaveBeenCalledOnce()
    })

    it('expires a lingering orderUpdates channel so an address switch within the linger succeeds', async () => {
      vi.useFakeTimers()
      try {
        const provider = createEnrichingProvider()
        const listenerA = vi.fn()
        const listenerB = vi.fn()

        const unsubA = await provider.subscribe(
          { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xaaa' },
          listenerA
        )
        unsubA() // teardown deferred by the linger window
        getMockRwsInstance().sent = []

        await provider.subscribe(
          { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xbbb' },
          listenerB
        )

        const payloads = getMockRwsInstance().sent.map((s) => JSON.parse(s))
        expect(payloads).toEqual([
          {
            method: 'unsubscribe',
            subscription: { type: 'orderUpdates', user: '0xaaa' },
          },
          {
            method: 'subscribe',
            subscription: { type: 'orderUpdates', user: '0xbbb' },
          },
        ])

        // The expired channel's linger timer must not fire a second teardown.
        getMockRwsInstance().sent = []
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
        expect(getMockRwsInstance().sent).toHaveLength(0)

        getMockRwsInstance().simulateMessage(
          JSON.stringify({ channel: 'orderUpdates', data: [] })
        )
        await vi.waitFor(() => expect(listenerB).toHaveBeenCalledOnce())
        expect(listenerA).not.toHaveBeenCalled()
      } finally {
        vi.useRealTimers()
      }
    })

    it('allows a different orderUpdates address after the previous channel fully tore down', async () => {
      vi.useFakeTimers()
      try {
        const provider = createEnrichingProvider()
        const listenerB = vi.fn()

        const unsubA = await provider.subscribe(
          { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xaaa' },
          vi.fn()
        )
        unsubA()
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)

        await provider.subscribe(
          { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xbbb' },
          listenerB
        )

        getMockRwsInstance().simulateMessage(
          JSON.stringify({ channel: 'orderUpdates', data: [] })
        )
        await vi.waitFor(() => expect(listenerB).toHaveBeenCalledOnce())
      } finally {
        vi.useRealTimers()
      }
    })

    it('sends a single allDexsClearinghouseState subscribe for positions', async () => {
      const provider = createProvider()

      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )

      expect(getMockRwsInstance().sent).toHaveLength(1)
      expect(JSON.parse(getMockRwsInstance().sent[0])).toEqual({
        method: 'subscribe',
        subscription: { type: 'allDexsClearinghouseState', user: '0xabc' },
      })
    })

    it('sends a single allDexsClearinghouseState unsubscribe when the positions listener unsubscribes', async () => {
      vi.useFakeTimers()
      try {
        const provider = createProvider()

        const unsub = await provider.subscribe(
          { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
          vi.fn()
        )

        getMockRwsInstance().sent = [] // Clear subscribe messages
        unsub()
        vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS) // fire the deferred teardown

        expect(getMockRwsInstance().sent).toHaveLength(1)
        expect(JSON.parse(getMockRwsInstance().sent[0])).toEqual({
          method: 'unsubscribe',
          subscription: { type: 'allDexsClearinghouseState', user: '0xabc' },
        })
      } finally {
        vi.useRealTimers()
      }
    })
  })

  describe('message handling', () => {
    it('enriches a documented sparse update without replacing its lifecycle with a newer REST state', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      orderStatusFetchMock
        .mockReset()
        .mockResolvedValue(
          orderMetadata({ cloid: '0x1234567890abcdef1234567890abcdef' })
        )
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate()],
        })
      )
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      expect(orderStatusFetchMock).toHaveBeenCalledWith(
        { type: 'orderStatus', user: '0xuser1', oid: 100 },
        'https://api.hyperliquid.xyz/info'
      )
      expect(listener.mock.calls[0][0].data).toMatchObject({
        orders: [
          {
            orderId: '100',
            type: OrderType.LIMIT,
            status: OrderStatus.PARTIALLY_FILLED,
            originalSize: '0.1',
            remainingSize: '0.05',
            filledSize: '0.05',
            clientOrderId: '0x1234567890abcdef1234567890abcdef',
            updatedAt: '2024-01-01T00:00:00.000Z',
          },
        ],
        terminated: [],
      })
    })

    it('drops a row the mapper rejects, warns once and still emits the frame', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      orderStatusFetchMock.mockReset().mockResolvedValue(orderMetadata())
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [
            sparseOrderUpdate({ oid: 100 }, 'unknownVenueStatus'),
            sparseOrderUpdate({ oid: 101 }),
          ],
        })
      )
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      expect(listener.mock.calls[0][0].data.orders).toHaveLength(1)
      expect(listener.mock.calls[0][0].data.orders[0].orderId).toBe('101')
      expect(warn).toHaveBeenCalledWith(
        '[hyperliquid] dropped order row: Unknown Hyperliquid order status: unknownVenueStatus'
      )
      warn.mockRestore()
    })

    it('drops a row whose metadata lookup fails, warns once and still emits the frame', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      orderStatusFetchMock
        .mockReset()
        .mockImplementation(async (body: { oid: number }) =>
          body.oid === 100
            ? { status: 'unknownOid' }
            : orderMetadata({ oid: 101 })
        )
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [
            sparseOrderUpdate({ oid: 100 }),
            sparseOrderUpdate({ oid: 101 }),
          ],
        })
      )
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      expect(listener.mock.calls[0][0].data.orders).toHaveLength(1)
      expect(listener.mock.calls[0][0].data.orders[0].orderId).toBe('101')
      expect(warn).toHaveBeenCalledWith(
        '[hyperliquid:ws] skipping order row: 100: Hyperliquid order metadata not found: 100'
      )
      warn.mockRestore()
    })

    it('gets trigger type and price from HTTP metadata for a sparse trigger update', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      orderStatusFetchMock.mockReset().mockResolvedValue(
        orderMetadata({
          oid: 300,
          orderType: 'Stop Market',
          triggerPx: '90000',
          reduceOnly: true,
          tif: null,
        })
      )
      frontendOpenOrdersFetchMock.mockReset().mockResolvedValue([])
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate({ oid: 300, side: 'A', origSz: '0.05' })],
        })
      )
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      expect(listener.mock.calls[0][0].data).toMatchObject({
        orders: [
          {
            orderId: '300',
            type: OrderType.STOP_MARKET,
            triggerPrice: '90000',
            triggerCondition: TriggerCondition.BELOW,
            side: OrderSide.SELL,
            status: OrderStatus.OPEN,
          },
        ],
        terminated: [],
      })
    })

    it('retains terminal rows and ids from a documented sparse cancellation', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      orderStatusFetchMock.mockReset().mockResolvedValue(
        orderMetadata({
          oid: 200,
          orderType: 'Stop Market',
          triggerPx: '90000',
          reduceOnly: true,
          tif: null,
        })
      )
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [
            sparseOrderUpdate({ oid: 200, side: 'A' }, 'siblingFilledCanceled'),
          ],
        })
      )
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      expect(listener.mock.calls[0][0].data).toMatchObject({
        orders: [
          {
            orderId: '200',
            status: OrderStatus.CANCELLED,
            statusReason: 'Cancelled: the linked TP/SL order filled.',
          },
        ],
        terminated: ['200'],
      })
    })

    it('drops an order update for a coin the registry does not carry', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      orderStatusFetchMock.mockReset().mockResolvedValue(orderMetadata())
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate({ coin: 'NOTLISTED' }, 'canceled')],
        })
      )
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      expect(listener.mock.calls[0][0].data).toEqual({
        orders: [],
        terminated: [],
      })
      expect(orderStatusFetchMock).not.toHaveBeenCalled()
    })

    it('preserves stream order while metadata reads are pending', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      let finish!: (response: HlOrderStatusResponse) => void
      const pending = new Promise<HlOrderStatusResponse>((resolve) => {
        finish = resolve
      })
      orderStatusFetchMock
        .mockReset()
        .mockReturnValueOnce(pending)
        .mockResolvedValue(orderMetadata())
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({ channel: 'orderUpdates', data: [sparseOrderUpdate()] })
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate({ sz: '0' }, 'filled')],
        })
      )
      await vi.waitFor(() =>
        expect(orderStatusFetchMock).toHaveBeenCalledOnce()
      )
      expect(listener).not.toHaveBeenCalled()
      finish(orderMetadata())
      await vi.waitFor(() => expect(listener).toHaveBeenCalledTimes(2))
      expect(
        listener.mock.calls.map(([event]) => event.data.orders[0].status)
      ).toEqual([OrderStatus.PARTIALLY_FILLED, OrderStatus.FILLED])
    })

    it('discards metadata from an earlier account subscription', async () => {
      const provider = createEnrichingProvider()
      const oldListener = vi.fn()
      const newListener = vi.fn()
      let finish!: (response: HlOrderStatusResponse) => void
      const pending = new Promise<HlOrderStatusResponse>((resolve) => {
        finish = resolve
      })
      orderStatusFetchMock
        .mockReset()
        .mockReturnValueOnce(pending)
        .mockResolvedValue(orderMetadata({ oid: 101 }))
      const unsubscribe = await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        oldListener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({ channel: 'orderUpdates', data: [sparseOrderUpdate()] })
      )
      await vi.waitFor(() =>
        expect(orderStatusFetchMock).toHaveBeenCalledOnce()
      )
      unsubscribe()
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser2' },
        newListener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate({ oid: 101 })],
        })
      )
      finish(orderMetadata())
      await vi.waitFor(() => expect(newListener).toHaveBeenCalledOnce())
      expect(oldListener).not.toHaveBeenCalled()
      expect(newListener.mock.calls[0][0].data.orders[0].orderId).toBe('101')
    })

    it('does not invent execution metadata when orderStatus cannot find the order', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      orderStatusFetchMock
        .mockReset()
        .mockResolvedValue({ status: 'unknownOid' })
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate({ oid: 102 })],
        })
      )
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      expect(listener.mock.calls[0][0].data).toEqual({
        orders: [],
        terminated: [],
      })
      expect(warn).toHaveBeenCalledWith(
        '[hyperliquid:ws] skipping order row: 102: Hyperliquid order metadata not found: 102'
      )
      warn.mockRestore()
    })

    describe('TP/SL legs', () => {
      const user = '0x1234567890123456789012345678901234567890'
      const leg = (
        oid: number,
        orderType: string,
        triggerPx: string,
        isPositionTpsl = false
      ): HlFrontendOpenOrder => ({
        oid,
        coin: 'BTC',
        side: 'A',
        sz: '0.05',
        limitPx: triggerPx,
        orderType,
        origSz: '0.05',
        reduceOnly: true,
        timestamp: 1704067200000,
        isTrigger: true,
        isPositionTpsl,
        triggerCondition: 'N/A',
        triggerPx,
        children: [],
        tif: null,
        cloid: null,
      })
      const tp = leg(621153252859, 'Take Profit Market', '99000')
      const sl = leg(621153252860, 'Stop Market', '88000')
      const restingLimit: HlFrontendOpenOrder = {
        ...HL_FRONTEND_OPEN_ORDERS[0],
        oid: 621153252858,
        children: [tp, sl],
      }
      const streamed = (
        order: HlFrontendOpenOrder,
        status = 'open'
      ): HlWsOrder => ({
        order: {
          coin: order.coin,
          side: order.side,
          limitPx: order.limitPx,
          sz: order.sz,
          oid: order.oid,
          timestamp: order.timestamp,
          origSz: order.origSz,
        },
        status,
        statusTimestamp: order.timestamp,
      })
      const lifecycle = ({ orderId, status, parentOrderId }: Order) => ({
        orderId,
        status,
        parentOrderId,
      })

      const openOrderReadBodies = () =>
        frontendOpenOrdersFetchMock.mock.calls.map(([body]) => body)

      const answerOrderStatus = (rows: HlFrontendOpenOrder[], status: string) =>
        orderStatusFetchMock
          .mockReset()
          .mockImplementation(async (body: { oid: number }) => ({
            status: 'order',
            order: {
              order: rows.find((row) => row.oid === body.oid),
              status,
              statusTimestamp: 1704067200000,
            },
          }))

      const sendFrame = (rows: HlFrontendOpenOrder[], status: string) =>
        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'orderUpdates',
            data: rows.map((row) => streamed(row, status)),
          })
        )

      const streamFrames = async (
        frames: HlFrontendOpenOrder[][],
        status = 'open',
        markets?: Market[]
      ): Promise<Order[][]> => {
        const provider = createEnrichingProvider(markets)
        const listener = vi.fn()
        answerOrderStatus(frames.flat(), status)
        await provider.subscribe(
          { channel: 'orderUpdates', dex: 'hyperliquid', address: user },
          listener
        )
        for (const rows of frames) {
          sendFrame(rows, status)
        }
        await vi.waitFor(() =>
          expect(listener).toHaveBeenCalledTimes(frames.length)
        )
        return listener.mock.calls.map(([event]) => event.data.orders)
      }

      const streamOrders = async (
        openOrders: HlFrontendOpenOrder[] | Response,
        rows: HlFrontendOpenOrder[],
        status = 'open'
      ): Promise<Order[]> => {
        frontendOpenOrdersFetchMock.mockReset().mockResolvedValue(openOrders)
        const [orders] = await streamFrames([rows], status)
        return orders
      }

      const readOrders = async (legs: HlFrontendOpenOrder[]) => {
        const { orders } = await getOrders(
          { client: freshClient(), apiUrl: 'https://api.hyperliquid.xyz' },
          { address: user }
        )
        return orders.filter((order) =>
          legs.some((row) => String(row.oid) === order.orderId)
        )
      }

      it('streams the PENDING status of the open-order read for the legs of a resting limit', async () => {
        const stream = await streamOrders([restingLimit], [tp, sl])
        const streamReads = frontendOpenOrdersFetchMock.mock.calls.length
        const rest = await readOrders([tp, sl])
        expect(
          stream
            .map(lifecycle)
            .sort((a, b) => a.orderId.localeCompare(b.orderId))
        ).toEqual(
          rest.map(lifecycle).sort((a, b) => a.orderId.localeCompare(b.orderId))
        )
        expect(stream.map(lifecycle)).toEqual([
          {
            orderId: '621153252859',
            status: OrderStatus.PENDING,
            parentOrderId: '621153252858',
          },
          {
            orderId: '621153252860',
            status: OrderStatus.PENDING,
            parentOrderId: '621153252858',
          },
        ])
        expect(streamReads).toBe(1)
        expect(openOrderReadBodies()[0]).toEqual({
          type: 'frontendOpenOrders',
          user,
        })
      })

      it('reads the open orders of the dex of each leg market', async () => {
        const xyzLeg: HlFrontendOpenOrder = {
          ...leg(621153252871, 'Stop Market', '60'),
          coin: 'xyz:BRENTOIL',
        }
        const xyzLimit: HlFrontendOpenOrder = {
          ...restingLimit,
          oid: 621153252870,
          coin: 'xyz:BRENTOIL',
          children: [xyzLeg],
        }
        frontendOpenOrdersFetchMock
          .mockReset()
          .mockImplementation(async ({ dex }: { dex?: string }) =>
            dex === 'xyz' ? [xyzLimit] : [restingLimit]
          )
        const [stream] = await streamFrames([[tp, xyzLeg]], 'open', [
          ...HL_MARKETS,
          XYZ_BRENTOIL_MARKET,
        ])
        expect(stream.map(lifecycle)).toEqual([
          {
            orderId: '621153252859',
            status: OrderStatus.PENDING,
            parentOrderId: '621153252858',
          },
          {
            orderId: '621153252871',
            status: OrderStatus.PENDING,
            parentOrderId: '621153252870',
          },
        ])
        expect(openOrderReadBodies()).toHaveLength(2)
        expect(openOrderReadBodies()).toEqual(
          expect.arrayContaining([
            { type: 'frontendOpenOrders', user },
            { type: 'frontendOpenOrders', user, dex: 'xyz' },
          ])
        )
      })

      it('reads the open orders again for each frame', async () => {
        frontendOpenOrdersFetchMock
          .mockReset()
          .mockResolvedValue([restingLimit])
        const frames = await streamFrames([[tp], [sl]])
        expect(frames.map((orders) => orders.map(lifecycle))).toEqual([
          [
            {
              orderId: '621153252859',
              status: OrderStatus.PENDING,
              parentOrderId: '621153252858',
            },
          ],
          [
            {
              orderId: '621153252860',
              status: OrderStatus.PENDING,
              parentOrderId: '621153252858',
            },
          ],
        ])
        expect(frontendOpenOrdersFetchMock).toHaveBeenCalledTimes(2)
      })

      it.each([
        {
          name: 'a leg after its parent fills',
          row: leg(621153252859, 'Take Profit Market', '99000', true),
          openOrderReads: 0,
        },
        {
          name: 'a standalone trigger order',
          row: leg(621153252861, 'Stop Market', '88000'),
          openOrderReads: 1,
        },
      ])('streams the OPEN status of the open-order read for $name', async ({
        row,
        openOrderReads,
      }) => {
        const stream = await streamOrders([row], [row])
        const streamReads = frontendOpenOrdersFetchMock.mock.calls.length
        const rest = await readOrders([row])
        expect(stream.map(lifecycle)).toEqual(rest.map(lifecycle))
        expect(stream.map(lifecycle)).toEqual([
          {
            orderId: String(row.oid),
            status: OrderStatus.OPEN,
            parentOrderId: undefined,
          },
        ])
        expect(streamReads).toBe(openOrderReads)
      })

      it.each([
        ['canceled', OrderStatus.CANCELLED],
        ['filled', OrderStatus.FILLED],
        ['triggered', OrderStatus.TRIGGERED],
        ['rejected', OrderStatus.REJECTED],
      ])('keeps the %s status of a leg without an open-order read', async (status, expected) => {
        const stream = await streamOrders([restingLimit], [tp], status)
        expect(frontendOpenOrdersFetchMock).not.toHaveBeenCalled()
        expect(stream.map(lifecycle)).toEqual([
          {
            orderId: '621153252859',
            status: expected,
            parentOrderId: undefined,
          },
        ])
      })

      it('keeps the OPEN status of each leg when their shared open-order read fails', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        const stream = await streamOrders(
          Response.json({ error: 'bad request' }, { status: 400 }),
          [{ ...restingLimit, children: [] }, tp, sl]
        )
        expect(stream.map(lifecycle)).toEqual([
          {
            orderId: '621153252858',
            status: OrderStatus.OPEN,
            parentOrderId: undefined,
          },
          {
            orderId: '621153252859',
            status: OrderStatus.OPEN,
            parentOrderId: undefined,
          },
          {
            orderId: '621153252860',
            status: OrderStatus.OPEN,
            parentOrderId: undefined,
          },
        ])
        expect(frontendOpenOrdersFetchMock).toHaveBeenCalledOnce()
        expect(warn).toHaveBeenCalledOnce()
        expect(warn).toHaveBeenCalledWith(
          '[hyperliquid:ws] open order parent read failed; the frame emits without it',
          expect.objectContaining({ code: PerpsErrorCode.ThirdPartyError })
        )
        warn.mockRestore()
      })

      it('keeps the OPEN status of a leg when the open-order read exceeds the timeout', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
        frontendOpenOrdersFetchMock.mockReset().mockImplementation(
          (_body: unknown, signal: AbortSignal) =>
            new Promise((_resolve, reject) => {
              signal.addEventListener('abort', () => reject(signal.reason))
            })
        )
        answerOrderStatus([tp], 'open')
        const provider = createEnrichingProvider()
        const listener = vi.fn()
        await provider.subscribe(
          { channel: 'orderUpdates', dex: 'hyperliquid', address: user },
          listener
        )
        vi.useFakeTimers()
        try {
          sendFrame([tp], 'open')
          await vi.advanceTimersByTimeAsync(WS_FRAME_ENRICHMENT_TIMEOUT_MS - 1)
          expect(listener).not.toHaveBeenCalled()

          await vi.advanceTimersByTimeAsync(1)
          expect(listener).toHaveBeenCalledOnce()
        } finally {
          vi.useRealTimers()
        }
        expect(listener.mock.calls[0][0].data.orders.map(lifecycle)).toEqual([
          {
            orderId: '621153252859',
            status: OrderStatus.OPEN,
            parentOrderId: undefined,
          },
        ])
        expect(warn).toHaveBeenCalledWith(
          '[hyperliquid:ws] open order parent read failed; the frame emits without it',
          expect.objectContaining({ name: 'TimeoutError' })
        )
        warn.mockRestore()
      })
    })

    it('routes every address-keyed channel case-insensitively on a checksummed echo', async () => {
      const provider = createEnrichingProvider()
      const address = '0xAbCdUser1'
      const fillsListener = vi.fn()
      const positionsListener = vi.fn()
      const spotListener = vi.fn()
      const ordersListener = vi.fn()

      await provider.subscribe(
        { channel: 'fills', dex: 'hyperliquid', address },
        fillsListener
      )
      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address },
        positionsListener
      )
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address },
        spotListener
      )
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address },
        ordersListener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'userFills',
          data: { isSnapshot: false, user: address, fills: [] },
        })
      )
      getMockRwsInstance().simulateMessage(
        allDexsFrame(address, [['', ['BTC']]])
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'spotState',
          data: { user: address, spotState: { balances: [] } },
        })
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({ channel: 'orderUpdates', data: [] })
      )

      await vi.waitFor(() => expect(fillsListener).toHaveBeenCalledOnce())
      expect(positionsListener).toHaveBeenCalledOnce()
      expect(spotListener).toHaveBeenCalledOnce()
      await vi.waitFor(() => expect(ordersListener).toHaveBeenCalledOnce())
    })

    it('keeps the spot frame when a balance total or hold does not match the decimal pattern', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'spotState',
          data: {
            user: '0xuser1',
            spotState: {
              balances: [
                { coin: 'USDC', token: 0, total: '500', hold: 'abc' },
                { coin: 'GHOST', token: 9, total: 'abc', hold: '0' },
              ],
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const rows = listener.mock.calls[0][0].data
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        units: '500',
        locked: 'abc',
        transferable: '0',
      })
      warn.mockRestore()
    })

    it('derives the spot PnL from the wire entry notional and skips a malformed one', async () => {
      const spotMarket = (symbol: string, id: string): Market => ({
        providerId: 'hyperliquid',
        id: `${symbol}/USDC`,
        categoryId: 'spot',
        baseAsset: {
          providerId: 'hyperliquid',
          id,
          displaySymbol: symbol,
          logoURI: '',
        },
        quoteAsset: {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: '',
        },
        szDecimals: 2,
      })
      const provider = createEnrichingProvider([
        ...HL_MARKETS,
        spotMarket('PURR', '5'),
        spotMarket('HFUN', '6'),
      ])
      const listener = vi.fn()
      const midProbe = vi.fn()
      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        midProbe
      )
      await seedFast({
        'PURR/USDC': { midPx: '0.5' },
        'HFUN/USDC': { midPx: '2' },
      })
      await vi.waitFor(() => {
        const mids = midProbe.mock.calls.at(-1)?.[0]?.data
        expect(mids?.['PURR/USDC']?.midPrice).toBe('0.5')
        expect(mids?.['HFUN/USDC']?.midPrice).toBe('2')
      })
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'spotState',
          data: {
            user: '0xuser1',
            spotState: {
              balances: [
                {
                  coin: 'PURR',
                  token: 5,
                  total: '100',
                  hold: '0',
                  entryNtl: '40',
                },
                {
                  coin: 'HFUN',
                  token: 6,
                  total: '1',
                  hold: '0',
                  entryNtl: 'abc',
                },
              ],
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const [purr, hfun] = listener.mock.calls[0][0].data
      expect(purr).toMatchObject({
        valueUsd: '50',
        unrealizedPnl: '10',
        returnOnEquity: '25',
      })
      expect(hfun).toMatchObject({ valueUsd: '2' })
      expect(hfun).not.toHaveProperty('unrealizedPnl')

      await seedFast({ 'PURR/USDC': { midPx: '0.6' } })
      await vi.waitFor(() => {
        expect(listener.mock.calls.at(-1)?.[0].data[0]).toMatchObject({
          valueUsd: '60',
          unrealizedPnl: '20',
          returnOnEquity: '50',
        })
      })
    })

    it('emits typed non-zero spot Balances keyed on the wire token index', async () => {
      const PURR_SPOT: Market = {
        providerId: 'hyperliquid',
        id: 'PURR/USDC',
        categoryId: 'spot',
        baseAsset: {
          providerId: 'hyperliquid',
          id: '5',
          displaySymbol: 'PURR',
          logoURI: '',
        },
        quoteAsset: {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: '',
        },
        szDecimals: 2,
      } as Market
      const provider = createEnrichingProvider([...HL_MARKETS, PURR_SPOT])
      const listener = vi.fn()

      // The fast mid decodes off the async DecompressionStream queue; observe it
      // via marketsContext and wait until it has applied, so the single spotState
      // frame prices against a known mid instead of racing the decode.
      const midProbe = vi.fn()
      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        midProbe
      )
      await seedFast({ 'PURR/USDC': { midPx: '0.5' } })
      await vi.waitFor(() => {
        expect(
          midProbe.mock.calls.at(-1)?.[0]?.data['PURR/USDC']?.midPrice
        ).toBe('0.5')
      })

      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'spotState',
          data: {
            user: '0xuser1',
            spotState: {
              balances: [
                { coin: 'PURR', token: 5, total: '100', hold: '10' },
                { coin: 'USDC', token: 0, total: '500', hold: '0' },
                { coin: 'GHOST', token: 9, total: '1', hold: '0' },
                { coin: 'ZERO', token: 10, total: '0', hold: '0' },
              ],
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('spotBalances')
      expect(event.data).toEqual([
        {
          categoryId: 'spot',
          asset: {
            providerId: 'hyperliquid',
            id: '5',
            displaySymbol: 'PURR',
            logoURI: 'https://app.hyperliquid.xyz/coins/PURR_spot.svg',
          },
          units: '100',
          valueUsd: '50',
          price: '0.5',
          locked: '10',
          transferable: '90',
        },
        {
          categoryId: 'spot',
          asset: {
            providerId: 'hyperliquid',
            id: '0',
            displaySymbol: 'USDC',
            logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
          },
          units: '500',
          valueUsd: '500',
          price: '1',
          locked: '0',
          transferable: '500',
        },
        {
          categoryId: 'spot',
          asset: {
            providerId: 'hyperliquid',
            id: '9',
            displaySymbol: 'GHOST',
            logoURI: 'https://app.hyperliquid.xyz/coins/GHOST_spot.svg',
          },
          units: '1',
          // No market for GHOST → unpriced.
          valueUsd: '0',
          locked: '0',
          transferable: '1',
        },
      ])
      // Contract invariant: a held Balance.asset.id equals that token's
      // SpotMarket.baseAsset.id (the token index), so the widget joins by id.
      expect(event.data[0].asset.id).toBe(PURR_SPOT.baseAsset.id)
    })

    it('emits combined positions across dexes from one allDexsClearinghouseState frame', async () => {
      const provider = createEnrichingProvider([
        ...HL_MARKETS,
        XYZ_BRENTOIL_MARKET,
      ])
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
              [
                'xyz',
                {
                  assetPositions: [
                    {
                      position: {
                        coin: 'xyz:BRENTOIL',
                        szi: '-0.45',
                        entryPx: '70.50',
                        positionValue: '31.725',
                        liquidationPx: '90.00',
                        unrealizedPnl: '-2.50',
                        marginUsed: '15.86',
                        leverage: { type: 'isolated', value: 2 },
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

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('positions')
      expect(event.data).toHaveLength(2)
      expect(event.data.map((p: any) => p.market.id)).toContain('BTC')
      expect(event.data.map((p: any) => p.market.id)).toContain('xyz:BRENTOIL')
      expect(event.data.find((p: any) => p.market.id === 'BTC')).toMatchObject({
        size: '0.1',
        entryPrice: '94000',
        leverage: '10',
        positionValue: '9500',
        returnOnEquity: '10.63829787234042553191489361702127659574',
        effectiveLeverage: '10.11',
        liquidationDistance: '10.53',
      })
    })

    it('drops zero-size assetPositions, matching the REST getPositions policy', async () => {
      const provider = createEnrichingProvider()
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
                    {
                      position: {
                        coin: 'ETH',
                        szi: '0',
                        entryPx: '3300',
                        positionValue: '0',
                        liquidationPx: null,
                        unrealizedPnl: '0',
                        marginUsed: '0',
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

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('positions')
      expect(event.data).toHaveLength(1)
      expect(event.data[0].market.id).toBe('BTC')
    })

    it('skips a position row with an invalid size and emits the others', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const provider = createEnrichingProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      const position = (coin: string, szi: string) => ({
        position: {
          coin,
          szi,
          entryPx: '94000',
          positionValue: '9500',
          liquidationPx: '85000',
          unrealizedPnl: '100',
          marginUsed: '940',
          leverage: { type: 'cross', value: 10 },
          cumFunding: { allTime: '0', sinceOpen: '0', sinceChange: '0' },
        },
      })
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
                    position('BTC', '0.1'),
                    position('ETH', 'bad'),
                  ],
                },
              ],
            ],
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data.map((p: any) => p.market.id)).toEqual(['BTC'])
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "[hyperliquid] skipping position row on market 'ETH': `szi`"
        )
      )
    })

    it('enriches a spot order onto the backend BASE/QUOTE display and spot logo', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      orderStatusFetchMock
        .mockReset()
        .mockResolvedValue(orderMetadata({ coin: '@142' }))

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'orderUpdates',
          data: [sparseOrderUpdate({ coin: '@142' })],
        })
      )
      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())

      const event = listener.mock.calls[0][0]
      expect(event.data.orders[0].market.baseAsset.displaySymbol).toBe(
        'BTC/USDC'
      )
      expect(event.data.orders[0].market.baseAsset.logoURI).toBe(
        'https://app.hyperliquid.xyz/coins/BTC_spot.svg'
      )
    })

    it('leaves a perp position display unchanged after enrichment', async () => {
      const provider = createEnrichingProvider()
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

      const event = listener.mock.calls[0][0]
      expect(event.data[0].market.id).toBe('BTC')
      expect(event.data[0].market.baseAsset.displaySymbol).toBe('BTC')
    })
  })
})
