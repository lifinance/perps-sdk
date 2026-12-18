import {
  createPerpsClient,
  isDecimalString,
  WS_CHANNEL_TEARDOWN_LINGER_MS,
  WS_FRAME_ENRICHMENT_TIMEOUT_MS,
  WS_MARKETS_CONTEXT_INTERVAL_MS,
  wsLog,
} from '@lifi/perps-sdk'
import type {
  Balance,
  Fill,
  Market,
  Order,
  Subscription,
} from '@lifi/perps-types'
import {
  LiquidationMethod,
  OrderSide,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  PositionMarginAdjustment,
  TriggerCondition,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  HL_CLEARINGHOUSE_STATE,
  HL_DELISTED_MARKET,
  HL_FRONTEND_OPEN_ORDERS,
  HL_MARKETS,
  HL_SPOT_MARKET,
  HL_TWAP_SLICE_FILL_REFERENCE,
  HL_USER_FEES,
  USDC_ASSET,
} from '../../test/fixtures.js'
import { installInfoFetchMock } from '../../test/mockFetch.js'
import { getAccountSummary } from '../accountSummary.js'
import { DEFAULT_HYPERLIQUID_API_URL } from '../constants.js'
import { getAccount } from '../services/getAccount.js'
import { getOrders } from '../services/getOrders.js'
import type {
  HlFrontendOpenOrder,
  HlOrderDetail,
  HlOrderStatusFound,
  HlOrderStatusResponse,
  HlSpotBalance,
  HlWsOrder,
} from '../types/index.js'
import {
  HyperliquidWsProvider,
  hyperliquidWsProvider,
} from './HyperliquidWsProvider.js'

const XYZ_BRENTOIL_MARKET: Market = {
  providerId: 'hyperliquid',
  id: 'xyz:BRENTOIL',
  categoryId: 'xyz',
  baseAsset: {
    providerId: 'hyperliquid',
    id: 'BRENTOIL',
    displaySymbol: 'BRENTOIL',
    logoURI: '',
  },
  quoteAsset: {
    providerId: 'hyperliquid',
    id: 'USDC',
    displaySymbol: 'USDC',
    logoURI: '',
  },
  positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
} as Market

const assetPositionOf = (coin: string) => ({
  position: {
    coin,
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
})

const allDexsFrame = (user: string, states: Array<[string, string[]]>) =>
  JSON.stringify({
    channel: 'allDexsClearinghouseState',
    data: {
      user,
      clearinghouseStates: states.map(([dex, coins]) => [
        dex,
        { assetPositions: coins.map(assetPositionOf) },
      ]),
    },
  })

const flushMicrotasks = () => new Promise<void>((r) => setTimeout(r, 0))

const indexedPerpCtx = (midPx: string) => ({
  funding: '0.0001',
  openInterest: '100',
  dayNtlVlm: '1000000',
  prevDayPx: midPx,
  markPx: midPx,
  midPx,
  oraclePx: midPx,
})

const perpCtx = (coin: string, midPx: string) => ({
  coin,
  ...indexedPerpCtx(midPx),
})

// Seed the provider's live perp mids by replaying an `allDexsAssetCtxs` frame,
// so reference-price lookups resolve.
const seedMids = (mids: Record<string, string>) =>
  getMockRwsInstance().simulateMessage(
    JSON.stringify({
      channel: 'allDexsAssetCtxs',
      data: {
        assetCtxs: [
          ['', Object.entries(mids).map(([coin, mid]) => perpCtx(coin, mid))],
        ],
      },
    })
  )

// Encode a compressed payload the way HL does: base64 + raw DEFLATE.
const encodeCompressed = async (payload: unknown): Promise<string> => {
  const bytes = new TextEncoder().encode(JSON.stringify(payload))
  const stream = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream('deflate-raw'))
  const buf = new Uint8Array(await new Response(stream).arrayBuffer())
  let bin = ''
  for (const b of buf) {
    bin += String.fromCharCode(b)
  }
  return btoa(bin)
}

// Dispatch a `fastAssetCtxs` frame. The provider decodes the payload off the
// async DecompressionStream queue, so callers must `vi.waitFor` the resulting
// emission rather than asserting against a fixed decode-time budget.
const seedFast = async (
  ctxs: Record<string, { markPx?: string; midPx?: string | null }>
) => {
  const data = await encodeCompressed(ctxs)
  getMockRwsInstance().simulateMessage(
    JSON.stringify({ channel: 'fastAssetCtxs', data })
  )
}

// Poll like `vi.waitFor`, but run out the `marketsContext` delivery gap before
// each check so a frame the base holds back lands. Needs fake timers.
const waitForMarketsContext = (check: () => void) =>
  vi.waitFor(() => {
    vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS)
    check()
  })

// --- Mock ReconnectingWebSocket ---

const { MockRws, getMockRwsInstance } = vi.hoisted(() => {
  let instance: MockRws

  class MockRws {
    onMessageHandlers: Array<(data: string) => void> = []
    onOpenHandlers: Array<() => void> = []
    onStatusHandlers: Array<(status: string) => void> = []
    sent: string[] = []
    closed = false
    status = 'connected'
    options: unknown

    constructor(_url?: string, options?: unknown) {
      this.options = options
      instance = this
    }

    on(event: string, fn: (...args: any[]) => void) {
      if (event === 'message') {
        this.onMessageHandlers.push(fn)
      }
      if (event === 'open') {
        this.onOpenHandlers.push(fn)
      }
    }

    off() {}

    onStatus(fn: (status: string) => void) {
      this.onStatusHandlers.push(fn)
    }

    offStatus() {}

    getStatus() {
      return this.status
    }

    send(data: string) {
      this.sent.push(data)
    }

    // Mirrors ReconnectingWebSocket.ready(): terminal 'disconnected' rejects.
    ready() {
      if (this.status === 'disconnected') {
        return Promise.reject(
          new Error('WebSocket max reconnect attempts reached')
        )
      }
      return Promise.resolve()
    }

    close() {
      this.closed = true
    }

    reconnect() {
      this.simulateStatus('reconnecting')
    }

    simulateMessage(data: string) {
      for (const fn of this.onMessageHandlers) {
        fn(data)
      }
    }

    simulateOpen() {
      this.status = 'connected'
      for (const fn of this.onOpenHandlers) {
        fn()
      }
    }

    simulateStatus(status: string) {
      this.status = status
      for (const fn of this.onStatusHandlers) {
        fn(status)
      }
    }
  }

  return { MockRws, getMockRwsInstance: () => instance }
})

vi.mock('@lifi/perps-sdk', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@lifi/perps-sdk')>()
  return {
    ...actual,
    ReconnectingWebSocket: MockRws,
  }
})

// The market registry fetches `${apiUrl}/markets` over HTTP — serve it here.
const marketsFetchMock = vi.fn()

const marketsFailureResponse = () =>
  new Response(JSON.stringify({ code: 1, message: 'markets fetch failed' }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  })

// The asset registry fetches `${apiUrl}/assets`; unset resolves the USDC asset.
const assetsFetchMock = vi.fn()

// The summary gate reads `userAbstraction` from `${apiUrl}/info` — serve it
// here. Unset/cleared resolves `null` (= never set = standard mode).
const abstractionFetchMock = vi.fn()
const orderStatusFetchMock = vi.fn()
const frontendOpenOrdersFetchMock = vi.fn()
const activeAssetDataFetchMock = vi.fn()
const accountExistsFetchMock = vi.fn(async () => ({
  userExists: true,
  fee: '0.0',
}))

const orderMetadata = (
  overrides: Partial<HlOrderDetail['order']> = {}
): HlOrderStatusFound => ({
  status: 'order',
  order: {
    order: {
      coin: 'BTC',
      side: 'B',
      limitPx: '93000',
      sz: '0',
      oid: 100,
      timestamp: 1704067200000,
      origSz: '0.1',
      cloid: null,
      orderType: 'Limit',
      reduceOnly: false,
      tif: 'Gtc',
      triggerCondition: 'N/A',
      triggerPx: null,
      ...overrides,
    },
    status: 'filled',
    statusTimestamp: 1704067201000,
  },
})

const sparseOrderUpdate = (
  overrides: Partial<HlWsOrder['order']> = {},
  status = 'open'
): HlWsOrder => ({
  order: {
    coin: 'BTC',
    side: 'B',
    limitPx: '93000',
    sz: '0.05',
    oid: 100,
    timestamp: 1704067200000,
    origSz: '0.1',
    ...overrides,
  },
  status,
  statusTimestamp: 1704067200000,
})

vi.stubGlobal(
  'fetch',
  async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const url = input.toString()
    if (url.includes('/info')) {
      const body = JSON.parse(String(init?.body ?? '{}'))
      if (body.type === 'orderStatus') {
        return Response.json(await orderStatusFetchMock(body, url))
      }
      if (body.type === 'frontendOpenOrders') {
        const result = await frontendOpenOrdersFetchMock(body, init?.signal)
        return result instanceof Response ? result : Response.json(result)
      }
      if (body.type === 'twapHistory') {
        return Response.json([])
      }
      if (body.type === 'preTransferCheck') {
        return Response.json(await accountExistsFetchMock())
      }
      if (body.type === 'activeAssetData') {
        const result = await activeAssetDataFetchMock(body, init?.signal)
        return result instanceof Response ? result : Response.json(result)
      }
      if (body.type !== 'userAbstraction') {
        throw new Error(`Unexpected info request: ${body.type}`)
      }
      const result = (await abstractionFetchMock()) ?? null
      return result instanceof Response
        ? result
        : new Response(JSON.stringify(result), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })
    }
    if (url.includes('/assets')) {
      return Response.json(
        (await assetsFetchMock()) ?? { assets: [USDC_ASSET] }
      )
    }
    if (!url.includes('/markets')) {
      throw new Error(`Unexpected fetch: ${url}`)
    }
    const result = await marketsFetchMock()
    return result instanceof Response
      ? result
      : new Response(JSON.stringify(result), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })
  }
)

// --- Test setup ---

const providerKey = 'hyperliquid'

function createProvider(): HyperliquidWsProvider {
  return new HyperliquidWsProvider('wss://api.hyperliquid.xyz/ws', providerKey)
}

// Fresh client per provider: the market registry is cached per (client, provider).
const freshClient = () =>
  createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })

/** Provider whose market registry is served `markets`. */
function createEnrichingProvider(
  markets = [...HL_MARKETS, HL_SPOT_MARKET]
): HyperliquidWsProvider {
  marketsFetchMock.mockResolvedValue({ markets })
  return new HyperliquidWsProvider(
    'wss://api.hyperliquid.xyz/ws',
    providerKey,
    freshClient()
  )
}

describe('HyperliquidWsProvider', () => {
  describe('factory', () => {
    it('reports streamsCandles true', () => {
      expect(hyperliquidWsProvider().streamsCandles).toBe(true)
    })

    it('reports streamsAvailableToTrade true', () => {
      expect(hyperliquidWsProvider().streamsAvailableToTrade).toBe(true)
    })
  })

  describe('keepalive framing', () => {
    it('configures the socket keepalive with the Hyperliquid ping frame', () => {
      createProvider()
      expect(getMockRwsInstance().options).toEqual({
        pingPayload: '{"method":"ping"}',
      })
    })
  })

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

    it('should return an unsubscribe function', async () => {
      const provider = createProvider()
      const unsub = await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        vi.fn()
      )

      expect(typeof unsub).toBe('function')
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
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      try {
        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'orderUpdates',
            data: [
              sparseOrderUpdate({ oid: 100 }),
              sparseOrderUpdate({ oid: 101 }),
            ],
          })
        )
        await vi.advanceTimersByTimeAsync(1_750)
        await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      } finally {
        vi.useRealTimers()
      }
      expect(listener.mock.calls[0][0].data.orders).toHaveLength(1)
      expect(listener.mock.calls[0][0].data.orders[0].orderId).toBe('101')
      expect(warn).toHaveBeenCalledWith(
        '[hyperliquid:ws] skipping order row: 100: Hyperliquid order metadata not found: 100'
      )
      warn.mockRestore()
    })

    it('reads orderStatus again and emits the row when a later read finds the order', async () => {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      orderStatusFetchMock
        .mockReset()
        .mockResolvedValueOnce({ status: 'unknownOid' })
        .mockResolvedValue(orderMetadata())
      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      try {
        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'orderUpdates',
            data: [sparseOrderUpdate({ oid: 100 })],
          })
        )
        await vi.advanceTimersByTimeAsync(249)
        expect(listener).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(1)
        await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      } finally {
        vi.useRealTimers()
      }
      expect(orderStatusFetchMock).toHaveBeenCalledTimes(2)
      expect(listener.mock.calls[0][0].data.orders).toHaveLength(1)
      expect(listener.mock.calls[0][0].data.orders[0].orderId).toBe('100')
      expect(warn).not.toHaveBeenCalled()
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
      vi.useFakeTimers({ toFake: ['setTimeout'] })
      try {
        getMockRwsInstance().simulateMessage(
          JSON.stringify({
            channel: 'orderUpdates',
            data: [sparseOrderUpdate({ oid: 102 })],
          })
        )
        await vi.advanceTimersByTimeAsync(1_749)
        expect(listener).not.toHaveBeenCalled()

        await vi.advanceTimersByTimeAsync(1)
        await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      } finally {
        vi.useRealTimers()
      }
      expect(orderStatusFetchMock).toHaveBeenCalledTimes(4)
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

  describe('outcome market identities', () => {
    it('drops an outcome coin from the fastAssetCtxs snapshot', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      await seedFast({
        BTC: { midPx: '95000', markPx: '95001' },
        '@1': { midPx: '0.5', markPx: '0.51' },
        '#26140': { midPx: '0.42', markPx: '0.43' },
      })

      await vi.waitFor(() => {
        const event = listener.mock.calls.at(-1)?.[0]
        expect(event.data.BTC).toMatchObject({ marketId: 'BTC' })
        expect(event.data['@1']).toMatchObject({ marketId: '@1' })
      })

      for (const [event] of listener.mock.calls) {
        expect(
          Object.keys(event.data).filter((id: string) => id.startsWith('#'))
        ).toEqual([])
      }
    })

    it('drops an outcome coin from the perp and spot asset-context frames', async () => {
      vi.useFakeTimers()
      try {
        const purrSpot: Market = {
          ...HL_SPOT_MARKET,
          id: 'PURR/USDC',
          baseAsset: {
            ...HL_SPOT_MARKET.baseAsset,
            id: '142',
            displaySymbol: 'PURR',
          },
        }
        const provider = createEnrichingProvider([...HL_MARKETS, purrSpot])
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
                ['', [perpCtx('BTC', '95001'), perpCtx('#26140', '0.42')]],
              ],
            },
          })
        )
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
              '#26140': {
                prevDayPx: '0.4',
                dayNtlVlm: '2',
                markPx: '0.43',
                midPx: '0.42',
              },
            }),
          })
        )

        await waitForMarketsContext(() => {
          const event = listener.mock.calls.at(-1)?.[0]
          expect(event.data.BTC).toMatchObject({ marketId: 'BTC' })
          expect(event.data['PURR/USDC']).toMatchObject({
            marketId: 'PURR/USDC',
          })
        })

        for (const [event] of listener.mock.calls) {
          expect(
            Object.keys(event.data).filter((id: string) => id.startsWith('#'))
          ).toEqual([])
        }
      } finally {
        vi.useRealTimers()
      }
    })

    it('emits no marketsContext entry for a registry-unknown perp coin', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        listener
      )

      await seedFast({
        BTC: { midPx: '95000', markPx: '95001' },
        DOGE: { midPx: '0.2', markPx: '0.21' },
      })

      await vi.waitFor(() => {
        const event = listener.mock.calls.at(-1)?.[0]
        expect(event.data.BTC).toMatchObject({ marketId: 'BTC' })
      })

      for (const [event] of listener.mock.calls) {
        expect(event.data.DOGE).toBeUndefined()
      }
      warnSpy.mockRestore()
    })

    it('emits no marketContext for an outcome coin on the per-market feeds', async () => {
      const provider = createProvider()
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'hyperliquid', marketId: '#26140' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'activeAssetCtx',
          data: { coin: '#26140', ctx: indexedPerpCtx('0.42') },
        })
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'activeSpotAssetCtx',
          data: {
            coin: '#26140',
            ctx: {
              prevDayPx: '0.4',
              dayNtlVlm: '2',
              markPx: '0.43',
              midPx: '0.42',
              circulatingSupply: '1000',
            },
          },
        })
      )

      expect(listener).not.toHaveBeenCalled()
    })

    it('emits no trade and no candle for an outcome coin', async () => {
      const provider = createProvider()
      const tradesListener = vi.fn()
      const candleListener = vi.fn()

      await provider.subscribe(
        { channel: 'trades', dex: 'hyperliquid', marketId: '#26140' },
        tradesListener
      )
      await provider.subscribe(
        {
          channel: 'candle',
          dex: 'hyperliquid',
          marketId: '#26140',
          interval: '1h',
        },
        candleListener
      )

      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'trades',
          data: [
            {
              coin: '#26140',
              side: 'B',
              px: '0.42',
              sz: '10',
              time: 1704067200000,
              tid: 123,
            },
          ],
        })
      )
      getMockRwsInstance().simulateMessage(
        JSON.stringify({
          channel: 'candle',
          data: {
            t: 1704063600000,
            T: 1704067200000,
            s: '#26140',
            i: '1h',
            o: '0.4',
            c: '0.42',
            h: '0.43',
            l: '0.39',
            v: '100',
            n: 50,
          },
        })
      )

      expect(tradesListener).not.toHaveBeenCalled()
      expect(candleListener).not.toHaveBeenCalled()
    })

    it('emits the known market position and stays silent for an outcome coin', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xuser1' },
        listener
      )

      getMockRwsInstance().simulateMessage(
        allDexsFrame('0xuser1', [['', ['BTC', '#26140']]])
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({ market: { id: 'BTC' } })
      expect(warnSpy).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
    })

    it('emits the known market fill and stays silent for an outcome coin', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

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
              { ...fill, tid: 1, coin: '#26140' },
              { ...fill, tid: 2, coin: 'BTC' },
            ],
          },
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({ id: '2', market: { id: 'BTC' } })
      expect(warnSpy).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
    })

    it('emits the known market order and stays silent for an outcome coin', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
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
            sparseOrderUpdate({ oid: 100, coin: '#26140' }),
            sparseOrderUpdate({ oid: 101 }),
          ],
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      // The outcome row is skipped before the metadata read, so the venue is
      // asked about the known market only.
      expect(orderStatusFetchMock).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data.orders).toHaveLength(1)
      expect(event.data.orders[0]).toMatchObject({
        orderId: '101',
        market: { id: 'BTC' },
      })
      expect(warnSpy).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
    })

    it('keeps a terminated outcome order out of the terminated id list', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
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
            sparseOrderUpdate({ oid: 100, coin: '#26140' }, 'filled'),
            sparseOrderUpdate({ oid: 101 }, 'canceled'),
          ],
        })
      )

      await vi.waitFor(() => expect(listener).toHaveBeenCalledOnce())
      const event = listener.mock.calls[0][0]
      expect(event.data.terminated).toEqual(['101'])
      expect(event.data.orders).toHaveLength(1)
      expect(event.data.orders[0]).toMatchObject({
        orderId: '101',
        status: OrderStatus.CANCELLED,
      })
      expect(warnSpy).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
    })

    it('drops an outcome token from the spot balances', async () => {
      const provider = createEnrichingProvider(HL_MARKETS)
      const listener = vi.fn()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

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
                { coin: 'USDC', token: 0, total: '500', hold: '0' },
                { coin: '+26140', token: 100_026_140, total: '3', hold: '0' },
              ],
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).toMatchObject({
        asset: { displaySymbol: 'USDC' },
        units: '500',
      })
      expect(warnSpy).not.toHaveBeenCalled()
      expect(errorSpy).not.toHaveBeenCalled()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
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

describe('accountSummary channel', () => {
  it('emits the equity summary from a clearinghouse frame', async () => {
    const provider = createEnrichingProvider()
    const listener = vi.fn()
    await provider.subscribe(
      { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
      listener
    )

    getMockRwsInstance().simulateMessage(
      JSON.stringify({
        channel: 'allDexsClearinghouseState',
        data: {
          user: '0xabc',
          clearinghouseStates: [
            [
              '',
              {
                assetPositions: [assetPositionOf('BTC')],
                marginSummary: {
                  accountValue: '1000',
                  totalMarginUsed: '940',
                },
              },
            ],
          ],
        },
      })
    )
    getMockRwsInstance().simulateMessage(spotFrame('0xabc', []))
    await flushMicrotasks()

    expect(listener).toHaveBeenCalledWith({
      channel: 'accountSummary',
      data: {
        portfolioValue: '1000',
        availableMargin: '60',
        marginUsed: '940',
        unrealizedPnl: '100',
      },
    })
  })

  it('emits the perps equity summary without a client', async () => {
    const provider = createProvider()
    const listener = vi.fn()
    await provider.subscribe(
      { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
      listener
    )

    getMockRwsInstance().simulateMessage(
      JSON.stringify({
        channel: 'allDexsClearinghouseState',
        data: {
          user: '0xabc',
          clearinghouseStates: [
            [
              '',
              {
                assetPositions: [],
                marginSummary: {
                  accountValue: '1000',
                  totalMarginUsed: '940',
                },
              },
            ],
          ],
        },
      })
    )
    await flushMicrotasks()

    expect(listener).toHaveBeenCalledWith({
      channel: 'accountSummary',
      data: {
        portfolioValue: '1000',
        availableMargin: '60',
        marginUsed: '940',
        unrealizedPnl: '0',
      },
    })
  })

  const summaryFrame = (user: string) =>
    JSON.stringify({
      channel: 'allDexsClearinghouseState',
      data: {
        user,
        clearinghouseStates: [
          [
            '',
            {
              assetPositions: [assetPositionOf('BTC')],
              marginSummary: { accountValue: '1000', totalMarginUsed: '940' },
            },
          ],
        ],
      },
    })

  const spotFrame = (
    user: string,
    balances: ReadonlyArray<{
      coin: string
      token: number
      total: string
      hold: string
    }>,
    availableAfterMaintenance?: string
  ) =>
    JSON.stringify({
      channel: 'spotState',
      data: {
        user,
        spotState: {
          balances,
          ...(availableAfterMaintenance === undefined
            ? {}
            : {
                tokenToAvailableAfterMaintenance: [
                  [0, availableAfterMaintenance],
                ],
              }),
        },
      },
    })

  it.each([
    [null],
    ['disabled'],
    ['dexAbstraction'],
  ])('streams the REST portfolio value, spot included, for %s accounts', async (mode) => {
    abstractionFetchMock.mockResolvedValue(mode)
    const provider = createEnrichingProvider()
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(
        spotFrame('0xabc', [{ coin: 'USDC', token: 0, total: '20', hold: '0' }])
      )
      await flushMicrotasks()

      const usdc = {
        providerId: 'hyperliquid',
        id: '0',
        displaySymbol: 'USDC',
        logoURI: '',
      }
      const marginSummary = {
        accountValue: '1000',
        totalNtlPos: '0',
        totalRawUsd: '1000',
        totalMarginUsed: '940',
      }
      const rest = getAccountSummary(
        {
          provider: 'hyperliquid',
          address: '0xabc',
          balances: [],
          collateralBalances: [
            {
              categoryId: 'hyperliquid',
              asset: usdc,
              units: '1000',
              valueUsd: '1000',
            },
            { categoryId: 'spot', asset: usdc, units: '20', valueUsd: '20' },
          ],
          positions: [],
          marginUsed: '940',
          unrealizedPnl: '100',
          feeTier: { maker: '0', taker: '0' },
          config: {
            provider: 'hyperliquid',
            abstractionMode: mode,
            agents: [],
            dexStates: [
              {
                dex: '',
                marginSummary,
                crossMarginSummary: marginSummary,
                crossMaintenanceMarginUsed: '0',
                withdrawable: '60',
              },
            ],
            pooledCollateral: false,
          },
        },
        []
      )
      // Every frame carries the spot balance, so the total never drops.
      expect(listener.mock.calls.map(([event]) => event.data)).toEqual([
        {
          portfolioValue: rest.portfolioValue,
          availableMargin: '60',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      ])
      expect(rest.portfolioValue).toBe('1020')
    } finally {
      provider.close()
      abstractionFetchMock.mockReset()
    }
  })

  it.each([
    ['unifiedAccount'],
    ['portfolioMargin'],
  ])('streams the spot-fed summary for %s accounts', async (mode) => {
    abstractionFetchMock.mockResolvedValue(mode)
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      // The subscribe-time mode read resolves spot-held collateral, so the
      // provider joins the spotState wire alongside the clearinghouse one.
      await flushMicrotasks()
      const spotSubs = getMockRwsInstance()
        .sent.map((raw: string) => JSON.parse(raw))
        .filter((msg: any) => msg.subscription?.type === 'spotState')
      expect(spotSubs).toEqual([
        {
          method: 'subscribe',
          subscription: { type: 'spotState', user: '0xabc' },
        },
      ])

      // Positions envelope alone: the perps-only equity frame is withheld
      // and the pipeline still lacks the collateral side.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await flushMicrotasks()
      expect(listener).not.toHaveBeenCalled()

      // Spot holdings are the portfolio value. The hold reduces available margin.
      getMockRwsInstance().simulateMessage(
        spotFrame(
          '0xabc',
          [{ coin: 'USDC', token: 0, total: '1000', hold: '840' }],
          '200'
        )
      )
      expect(listener).toHaveBeenCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '1000',
          availableMargin: '160',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })

      // Either envelope updating recomputes: spot first…
      getMockRwsInstance().simulateMessage(
        spotFrame(
          '0xabc',
          [{ coin: 'USDC', token: 0, total: '2000', hold: '840' }],
          '1200'
        )
      )
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '2000',
          availableMargin: '1160',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })
      // …then positions.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await flushMicrotasks()
      expect(listener).toHaveBeenCalledTimes(3)
    } finally {
      abstractionFetchMock.mockReset()
    }
  })

  const hypeSpot: Market = {
    ...HL_SPOT_MARKET,
    id: '@200',
    baseAsset: {
      ...HL_SPOT_MARKET.baseAsset,
      id: '150',
      displaySymbol: 'HYPE',
    },
  }
  const holdings = [
    { coin: 'USDC', token: 0, total: '1000', hold: '0' },
    { coin: 'HYPE', token: 150, total: '100', hold: '5' },
  ]
  const seedSpotPrice = async (price: string) =>
    getMockRwsInstance().simulateMessage(
      JSON.stringify({
        channel: 'sac',
        data: await encodeCompressed({
          '@200': { midPx: price, markPx: price },
        }),
      })
    )
  const priceMessages = (method: string) =>
    getMockRwsInstance()
      .sent.map((raw) => JSON.parse(raw))
      .filter(
        (message) =>
          message.method === method &&
          ['pac', 'sac', 'fastAssetCtxs'].includes(message.subscription.type)
      )

  it.each([
    'spotBalances',
    'accountSummary',
  ] as const)('rolls back a failed price acquisition for %s and releases a successful retry', async (channel) => {
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const provider = createEnrichingProvider()
    const releases: Array<() => void> = []
    const subscription = {
      channel,
      dex: 'hyperliquid',
      address: '0xabc',
    } as const
    const spotMessages = (method: string) =>
      getMockRwsInstance()
        .sent.map((raw) => JSON.parse(raw))
        .filter(
          (message) =>
            message.method === method &&
            message.subscription.type === 'spotState'
        )
    try {
      marketsFetchMock
        .mockResolvedValueOnce({ markets: [...HL_MARKETS, HL_SPOT_MARKET] })
        .mockResolvedValueOnce(marketsFailureResponse())
      if (channel === 'spotBalances') {
        await expect(provider.subscribe(subscription, vi.fn())).rejects.toThrow(
          'markets fetch failed'
        )
      } else {
        releases.push(await provider.subscribe(subscription, vi.fn()))
        await vi.advanceTimersByTimeAsync(0)
        expect(errors).toHaveBeenCalled()
      }
      expect(spotMessages('subscribe')).toHaveLength(1)
      expect(spotMessages('unsubscribe')).toHaveLength(1)

      await vi.advanceTimersByTimeAsync(201)
      const listener = vi.fn()
      releases.push(await provider.subscribe(subscription, listener))
      await vi.advanceTimersByTimeAsync(0)
      expect(spotMessages('subscribe')).toHaveLength(2)
      expect(priceMessages('subscribe')).toHaveLength(3)
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(
        spotFrame(
          '0xabc',
          [{ coin: 'USDC', token: 0, total: '1000', hold: '840' }],
          '200'
        )
      )
      expect(listener).toHaveBeenCalledWith({
        channel,
        data:
          channel === 'accountSummary'
            ? expect.objectContaining({
                portfolioValue: '1000',
                availableMargin: '160',
              })
            : [
                expect.objectContaining({
                  units: '1000',
                  valueUsd: '1000',
                }),
              ],
      })
      for (const release of releases) {
        release()
      }
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(spotMessages('unsubscribe')).toHaveLength(2)
      expect(priceMessages('unsubscribe')).toHaveLength(3)
      getMockRwsInstance().sent = []
      getMockRwsInstance().simulateOpen()
      await vi.advanceTimersByTimeAsync(0)
      expect(getMockRwsInstance().sent).toEqual([])
    } finally {
      provider.close()
      errors.mockRestore()
      abstractionFetchMock.mockReset()
      vi.useRealTimers()
    }
  })

  it('rolls back spot and price wires when the connection fails during price acquisition', async () => {
    const provider = createEnrichingProvider()
    try {
      marketsFetchMock
        .mockResolvedValueOnce({ markets: [...HL_MARKETS, HL_SPOT_MARKET] })
        .mockImplementationOnce(() => {
          getMockRwsInstance().simulateStatus('disconnected')
          return { markets: [...HL_MARKETS, HL_SPOT_MARKET] }
        })
      await expect(
        provider.subscribe(
          { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
          vi.fn()
        )
      ).rejects.toThrow('WebSocket max reconnect attempts reached')
      getMockRwsInstance().sent = []
      getMockRwsInstance().simulateOpen()
      await flushMicrotasks()
      expect(getMockRwsInstance().sent).toEqual([])
    } finally {
      provider.close()
    }
  })

  it('does not send rollback frames after closing a pending price acquisition', async () => {
    const provider = createEnrichingProvider()
    const socket = getMockRwsInstance()
    let rejectReady!: (error: Error) => void
    const pendingReady = new Promise<void>((_resolve, reject) => {
      rejectReady = reject
    })
    const ready = vi.spyOn(socket, 'ready').mockReturnValueOnce(pendingReady)
    try {
      const opening = provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      const rejected = expect(opening).rejects.toThrow('connection failed')
      await flushMicrotasks()
      expect(priceMessages('subscribe')).toHaveLength(3)
      provider.close()
      socket.sent = []
      rejectReady(new Error('connection failed'))
      await rejected
      expect(socket.sent).toEqual([])
    } finally {
      ready.mockRestore()
      provider.close()
    }
  })

  it.each([
    'portfolioMargin',
    'unifiedAccount',
  ])('revalues standalone %s summaries when spot prices arrive and change', async (mode) => {
    abstractionFetchMock.mockResolvedValue(mode)
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', holdings))
      expect(listener).not.toHaveBeenCalled()
      expect(priceMessages('subscribe')).toHaveLength(3)

      await seedSpotPrice('40')
      await vi.waitFor(() => {
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '5000',
            availableMargin: '1000',
            marginUsed: '940',
            unrealizedPnl: '100',
          },
        })
      })

      await seedFast({ '@200': { midPx: '45', markPx: '45' } })
      await vi.waitFor(() => {
        expect(listener.mock.calls.at(-1)?.[0].data.portfolioValue).toBe('5500')
      })
    } finally {
      provider.close()
      abstractionFetchMock.mockReset()
    }
  })

  it('revalues standalone spot balances without emitting missing-price zeroes', async () => {
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', holdings))
      expect(listener).not.toHaveBeenCalled()
      expect(priceMessages('subscribe')).toHaveLength(3)
      await seedSpotPrice('40')
      await vi.waitFor(() => {
        expect(listener.mock.calls.at(-1)?.[0].data).toEqual([
          expect.objectContaining({ units: '1000', valueUsd: '1000' }),
          expect.objectContaining({
            units: '100',
            valueUsd: '4000',
            locked: '5',
            transferable: '95',
          }),
        ])
      })
      await seedFast({ '@200': { midPx: '45' } })
      await vi.waitFor(() => {
        expect(listener.mock.calls.at(-1)?.[0].data[1].valueUsd).toBe('4500')
      })
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', []))
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'spotBalances',
        data: [],
      })
    } finally {
      provider.close()
    }
  })

  it('gives each spot balance asset the decimals of the registry asset with the same id', async () => {
    assetsFetchMock.mockResolvedValue({
      assets: [{ ...USDC_ASSET, decimals: 8 }],
    })
    const provider = createEnrichingProvider()
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        spotFrame('0xabc', [
          { coin: 'USDC', token: 0, total: '1000', hold: '0' },
          { coin: 'PURR', token: 1, total: '2', hold: '0' },
        ])
      )
      expect(
        listener.mock.calls
          .at(-1)?.[0]
          .data.map((row: { asset: unknown }) => row.asset)
      ).toStrictEqual([
        {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
          decimals: 8,
        },
        {
          providerId: 'hyperliquid',
          id: '1',
          displaySymbol: 'PURR',
          logoURI: 'https://app.hyperliquid.xyz/coins/PURR_spot.svg',
        },
      ])
    } finally {
      provider.close()
      assetsFetchMock.mockReset()
    }
  })

  it('keeps registry display names on spot balance assets by token id across frames', async () => {
    assetsFetchMock.mockResolvedValue({
      assets: [
        {
          providerId: 'hyperliquid',
          id: '197',
          displaySymbol: 'UBTC',
          logoURI: '',
          displayName: 'Unit Bitcoin',
          decimals: 10,
        },
        {
          providerId: 'hyperliquid',
          id: '999',
          displaySymbol: 'PURR',
          logoURI: '',
          displayName: 'Another Token',
        },
        {
          providerId: 'hyperliquid',
          id: '150',
          displaySymbol: 'HYPE',
          logoURI: '',
          displayName: 'Hyperliquid',
          decimals: 8,
        },
        { ...USDC_ASSET, displayName: 'USD Coin', decimals: 8 },
      ],
    })
    const provider = createEnrichingProvider()
    try {
      const frames: Balance[][] = []
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        (event) => {
          if (event.channel === 'spotBalances') {
            frames.push(event.data)
          }
        }
      )
      const frame = (hypeTotal: string) =>
        spotFrame('0xabc', [
          { coin: 'USDC', token: 0, total: '1000', hold: '0' },
          { coin: 'PURR', token: 1, total: '2', hold: '0' },
          { coin: 'HYPE', token: 150, total: hypeTotal, hold: '1' },
          { coin: 'UBTC', token: 197, total: '0.01', hold: '0' },
        ])
      const expectedAssets = [
        {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
          decimals: 8,
          displayName: 'USD Coin',
        },
        {
          providerId: 'hyperliquid',
          id: '1',
          displaySymbol: 'PURR',
          logoURI: 'https://app.hyperliquid.xyz/coins/PURR_spot.svg',
        },
        {
          providerId: 'hyperliquid',
          id: '150',
          displaySymbol: 'HYPE',
          logoURI:
            'https://static.debank.com/image/hyper_token/logo_url/hyper/0b3e288cfe418e9ce69eef4c96374583.png',
          decimals: 8,
          displayName: 'Hyperliquid',
        },
        {
          providerId: 'hyperliquid',
          id: '197',
          displaySymbol: 'UBTC',
          logoURI: 'https://app.hyperliquid.xyz/coins/UBTC_spot.svg',
          decimals: 10,
          displayName: 'Unit Bitcoin',
        },
      ]

      getMockRwsInstance().simulateMessage(frame('3'))
      expect(frames.at(-1)?.map((row) => row.asset)).toStrictEqual(
        expectedAssets
      )

      getMockRwsInstance().simulateMessage(frame('4'))
      expect(frames.at(-1)?.map((row) => row.asset)).toStrictEqual(
        expectedAssets
      )
      expect(frames.at(-1)?.[2].units).toBe('4')
    } finally {
      provider.close()
      assetsFetchMock.mockReset()
    }
  })

  it('retains early prices after external markets release until the final portfolio consumer leaves', async () => {
    // Fake timers from the start: the spot revalue rides the throttled
    // `marketsContext` delivery, so each price wait runs out the throttle gap
    // instead of racing a real 1 s timer.
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const contextListener = vi.fn()
      const releaseMarkets = await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        contextListener
      )
      await seedSpotPrice('40')
      await waitForMarketsContext(() =>
        expect(
          contextListener.mock.calls.at(-1)?.[0].data['@200']
        ).toBeDefined()
      )
      const summaryListener = vi.fn()
      const spotListener = vi.fn()
      const releaseSummary = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        summaryListener
      )
      const releaseSpot = await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        spotListener
      )
      await vi.advanceTimersByTimeAsync(0)
      expect(priceMessages('subscribe')).toHaveLength(3)

      releaseMarkets()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(priceMessages('unsubscribe')).toEqual([])
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', holdings, '2160'))
      expect(summaryListener.mock.calls.at(-1)?.[0].data.portfolioValue).toBe(
        '5000'
      )
      expect(spotListener.mock.calls.at(-1)?.[0].data[1].valueUsd).toBe('4000')

      releaseSummary()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(priceMessages('unsubscribe')).toEqual([])
      await seedFast({ '@200': { midPx: '45' } })
      await waitForMarketsContext(() =>
        expect(spotListener.mock.calls.at(-1)?.[0].data[1].valueUsd).toBe(
          '4500'
        )
      )

      releaseSpot()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(priceMessages('unsubscribe')).toHaveLength(3)
    } finally {
      provider.close()
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it.each([
    'release',
    'close',
  ])('does not acquire portfolio feeds after %s during an abstraction read', async (action) => {
    vi.useFakeTimers()
    let resolveMode!: (mode: string) => void
    abstractionFetchMock.mockReturnValue(
      new Promise<string>((resolve) => {
        resolveMode = resolve
      })
    )
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const release = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await vi.advanceTimersByTimeAsync(0)
      if (action === 'close') {
        provider.close()
      } else {
        release()
        await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS)
      }
      getMockRwsInstance().sent = []
      resolveMode('unifiedAccount')
      await vi.advanceTimersByTimeAsync(0)
      expect(getMockRwsInstance().sent).toEqual([])
    } finally {
      provider.close()
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('does not reopen price feeds when the socket closes during spot acquisition', async () => {
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    const socket = getMockRwsInstance()
    const send = vi.spyOn(socket, 'send').mockImplementation((raw: string) => {
      socket.sent.push(raw)
      const message = JSON.parse(raw)
      if (
        message.method === 'subscribe' &&
        message.subscription.type === 'spotState'
      ) {
        provider.close()
      }
    })
    try {
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await flushMicrotasks()
      expect(socket.closed).toBe(true)
      expect(priceMessages('subscribe')).toEqual([])
    } finally {
      send.mockRestore()
      provider.close()
      abstractionFetchMock.mockReset()
    }
  })

  it('releases portfolio feeds while a positions consumer retains the clearinghouse wire', async () => {
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const positions = vi.fn()
      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        positions
      )
      const release = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await vi.advanceTimersByTimeAsync(0)
      getMockRwsInstance().sent = []
      release()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(priceMessages('unsubscribe')).toHaveLength(3)
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await vi.advanceTimersByTimeAsync(0)
      expect(positions.mock.calls.at(-1)?.[0].data[0].market.id).toBe('BTC')
      expect(priceMessages('subscribe')).toEqual([])
    } finally {
      provider.close()
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  const usdcBalance: HlSpotBalance = {
    coin: 'USDC',
    token: 0,
    total: '36.30',
    hold: '2.39',
    entryNtl: '0',
  }
  const usdtBalance: HlSpotBalance = {
    coin: 'USDT0',
    token: 268,
    total: '9.00',
    hold: '1.50',
    entryNtl: '0',
  }
  const purrBalance: HlSpotBalance = {
    coin: 'PURR',
    token: 1,
    total: '100',
    hold: '10',
    entryNtl: '0',
  }
  const multiQuoteBalances = [usdcBalance, usdtBalance, purrBalance]

  it.each([
    ['unifiedAccount', '33.91', [usdcBalance], '36.3'],
    ['unifiedAccount', '41.41', multiQuoteBalances, '45.3'],
    ['portfolioMargin', '41.41', multiQuoteBalances, '45.3'],
    ['unifiedAccount', '0', [], '0'],
  ] as const)('reports the same free spot margin on REST and WebSocket for %s (%s)', async (mode, expected, balances, portfolioValue) => {
    const address = '0x1234567890123456789012345678901234567890' as const
    const usdtMarket = {
      ...XYZ_BRENTOIL_MARKET,
      quoteAsset: { ...USDC_ASSET, id: '268', displaySymbol: 'USDT0' },
    }
    const markets = [...HL_MARKETS, HL_SPOT_MARKET, usdtMarket]
    const { restore } = installInfoFetchMock(
      {
        userAbstraction: mode,
        userFees: HL_USER_FEES,
        extraAgents: [],
        spotClearinghouseState: {
          balances,
          tokenToAvailableAfterMaintenance: [[0, '35.13']],
        },
        clearinghouseState: HL_CLEARINGHOUSE_STATE,
      },
      markets,
      [],
      [USDC_ASSET, usdtMarket.quoteAsset]
    )
    const provider = new HyperliquidWsProvider(
      'wss://api.hyperliquid.xyz/ws',
      providerKey,
      freshClient()
    )
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: providerKey, address },
        listener
      )
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(summaryFrame(address))
      getMockRwsInstance().simulateMessage(
        spotFrame(address, balances, '35.13')
      )
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue,
          availableMargin: expected,
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })

      const rest = await getAccount(
        { client: freshClient(), apiUrl: DEFAULT_HYPERLIQUID_API_URL },
        { address }
      )
      expect(getAccountSummary(rest, rest.positions).availableMargin).toBe(
        expected
      )
    } finally {
      provider.close()
      restore()
    }
  })

  it.each([
    'total',
    'hold',
  ] as const)('keeps the previous spot margin and recovers after a malformed %s', async (field) => {
    const address = '0xabc'
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const provider = createEnrichingProvider()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: providerKey, address },
        listener
      )
      await flushMicrotasks()
      const socket = getMockRwsInstance()
      socket.simulateMessage(summaryFrame(address))
      socket.simulateMessage(spotFrame(address, [usdcBalance]))
      expect(listener.mock.calls.at(-1)?.[0].data.availableMargin).toBe('33.91')

      socket.simulateMessage(
        spotFrame(address, [{ ...usdcBalance, [field]: 'abc' }])
      )
      listener.mockClear()
      socket.simulateMessage(summaryFrame(address))
      expect(listener.mock.calls.at(-1)?.[0].data.availableMargin).toBe('33.91')
      expect(error).toHaveBeenCalledWith(
        '[hyperliquid:ws] message handler threw',
        expect.objectContaining({
          message: expect.stringContaining(`spotClearinghouseState.${field}`),
        })
      )

      socket.simulateMessage(
        spotFrame(address, [{ ...usdcBalance, hold: '0' }])
      )
      expect(listener.mock.calls.at(-1)?.[0].data.availableMargin).toBe('36.3')
    } finally {
      provider.close()
      warn.mockRestore()
      error.mockRestore()
      abstractionFetchMock.mockReset()
    }
  })

  it('sums only the sub-dexes that carry a marginSummary', async () => {
    const provider = createEnrichingProvider()
    const listener = vi.fn()
    await provider.subscribe(
      { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
      listener
    )

    getMockRwsInstance().simulateMessage(
      JSON.stringify({
        channel: 'allDexsClearinghouseState',
        data: {
          user: '0xabc',
          clearinghouseStates: [
            [
              '',
              {
                assetPositions: [assetPositionOf('BTC')],
                marginSummary: {
                  accountValue: '1000',
                  totalMarginUsed: '940',
                },
              },
            ],
            ['xyz', { assetPositions: [] }],
          ],
        },
      })
    )
    getMockRwsInstance().simulateMessage(spotFrame('0xabc', []))
    await flushMicrotasks()

    expect(listener).toHaveBeenCalledWith({
      channel: 'accountSummary',
      data: {
        portfolioValue: '1000',
        availableMargin: '60',
        marginUsed: '940',
        unrealizedPnl: '100',
      },
    })
  })

  it('keeps the spot pipeline when a refresh resolves back to standard', async () => {
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      await vi.advanceTimersByTimeAsync(0)
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(
        spotFrame(
          '0xabc',
          [{ coin: 'USDC', token: 0, total: '1000', hold: '0' }],
          '160'
        )
      )
      expect(listener).toHaveBeenCalledTimes(1)

      // The user switches back to standard mid-session; the TTL refresh
      // lands on the next frame, which still computes under the old mode.
      abstractionFetchMock.mockResolvedValue(null)
      await vi.advanceTimersByTimeAsync(20_000)
      getMockRwsInstance().sent = []
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      expect(listener).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(0)

      // Refresh resolved standard: the spot wire stays open, and the summary
      // adds the perps equity to the spot value at once.
      const spotMessages = getMockRwsInstance()
        .sent.map((raw: string) => JSON.parse(raw))
        .filter((msg: any) => msg.subscription?.type === 'spotState')
      expect(spotMessages).toEqual([])
      expect(listener).toHaveBeenCalledTimes(3)
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '2000',
          availableMargin: '60',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('shares the spot wire with the public spotBalances channel', async () => {
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    try {
      const provider = createEnrichingProvider()
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      const unsubSummary = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await vi.advanceTimersByTimeAsync(0)

      const spotMessages = () =>
        getMockRwsInstance()
          .sent.map((raw: string) => JSON.parse(raw))
          .filter((msg: any) => msg.subscription?.type === 'spotState')
      expect(spotMessages()).toEqual([
        {
          method: 'subscribe',
          subscription: { type: 'spotState', user: '0xabc' },
        },
      ])

      // The pipeline's release must not starve the public channel's wire.
      getMockRwsInstance().sent = []
      unsubSummary()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS)
      expect(spotMessages()).toEqual([])
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('re-reads the abstraction mode after the last holder unsubscribes', async () => {
    vi.useFakeTimers()
    try {
      const provider = createEnrichingProvider()
      const unsubscribe = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await vi.advanceTimersByTimeAsync(0)
      expect(abstractionFetchMock).toHaveBeenCalledTimes(1)

      unsubscribe()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)

      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await vi.advanceTimersByTimeAsync(0)
      // A mode change (e.g. switching to unified) lands on resubscribe.
      expect(abstractionFetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  const usdcSpotFrame = () =>
    spotFrame(
      '0xabc',
      [{ coin: 'USDC', token: 0, total: '1000', hold: '840' }],
      '200'
    )
  const standardSummary = {
    channel: 'accountSummary',
    data: {
      portfolioValue: '2000',
      availableMargin: '60',
      marginUsed: '940',
      unrealizedPnl: '100',
    },
  }
  const unifiedSummary = {
    channel: 'accountSummary',
    data: {
      portfolioValue: '1000',
      availableMargin: '160',
      marginUsed: '940',
      unrealizedPnl: '100',
    },
  }

  it('re-reads the mode after the TTL, flipping the formula on an account-mode switch', async () => {
    vi.useFakeTimers()
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )

      // First read: standard mode → perps equity plus spot value.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(usdcSpotFrame())
      await vi.advanceTimersByTimeAsync(0)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenLastCalledWith(standardSummary)

      // The user switches to unified mid-session (no resubscribe).
      abstractionFetchMock.mockResolvedValue('unifiedAccount')
      await vi.advanceTimersByTimeAsync(20_000)

      // First frame past the TTL kicks the background refresh; it still
      // emits under the last-known mode rather than stalling.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      expect(listener).toHaveBeenCalledTimes(2)
      expect(listener).toHaveBeenLastCalledWith(standardSummary)
      await vi.advanceTimersByTimeAsync(0)

      // Refresh resolved: unified — the summary is spot-fed from here on.
      expect(listener).toHaveBeenCalledTimes(3)
      expect(listener).toHaveBeenLastCalledWith(unifiedSummary)
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('re-reads the mode when a fresh summary listener subscribes', async () => {
    vi.useFakeTimers()
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const unsubscribe = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(usdcSpotFrame())
      await vi.advanceTimersByTimeAsync(0)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenLastCalledWith(standardSummary)

      // The consumer observes an account-config change and resubscribes;
      // the gate re-reads immediately instead of waiting out the TTL.
      unsubscribe()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
      abstractionFetchMock.mockResolvedValue('unifiedAccount')
      const relisten = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        relisten
      )
      await vi.advanceTimersByTimeAsync(0)

      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(usdcSpotFrame())
      await vi.advanceTimersByTimeAsync(0)
      expect(relisten).toHaveBeenLastCalledWith(unifiedSummary)
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('re-reads the mode when a listener joins a live channel, coalescing bursts', async () => {
    vi.useFakeTimers()
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(usdcSpotFrame())
      await vi.advanceTimersByTimeAsync(0)
      expect(abstractionFetchMock).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenLastCalledWith(standardSummary)

      // A config-change resubscribe joins the still-open channel (the first
      // listener never detached, so openChannel does not re-run) — the
      // subscribe path itself must trigger the re-read.
      await vi.advanceTimersByTimeAsync(1_000)
      abstractionFetchMock.mockResolvedValue('unifiedAccount')
      const second = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        second
      )
      // A burst of hooks resubscribing in the same commit coalesces to one read.
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await vi.advanceTimersByTimeAsync(0)
      expect(abstractionFetchMock).toHaveBeenCalledTimes(2)

      // The re-read resolved unified: the summary is spot-fed from here on.
      expect(second).toHaveBeenLastCalledWith(unifiedSummary)
      expect(listener).toHaveBeenLastCalledWith(unifiedSummary)
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('retries the abstraction read on the next frame after a failed fetch', async () => {
    abstractionFetchMock.mockRejectedValueOnce(new Error('info unavailable'))
    try {
      marketsFetchMock.mockResolvedValue({
        markets: [...HL_MARKETS, HL_SPOT_MARKET],
      })
      const provider = new HyperliquidWsProvider(
        'wss://api.hyperliquid.xyz/ws',
        providerKey,
        // Retries disabled: the failure must surface on the first attempt so
        // the gate's own next-frame retry is what recovers.
        createPerpsClient({
          integrator: 'test-app',
          apiKey: 'test-key',
          retry: false,
        })
      )
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )

      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', []))
      await flushMicrotasks()
      expect(listener).not.toHaveBeenCalled()

      // Next frame retries the read; the default mock now resolves null.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await flushMicrotasks()
      expect(listener).toHaveBeenCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '1000',
          availableMargin: '60',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })
    } finally {
      abstractionFetchMock.mockReset()
    }
  })

  it('shares one clearinghouse wire subscription with positions', async () => {
    vi.useFakeTimers()
    try {
      const provider = createProvider()
      const unsubPositions = await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )

      const subscribes = getMockRwsInstance().sent.filter((raw: string) =>
        raw.includes('allDexsClearinghouseState')
      )
      expect(subscribes).toHaveLength(1)

      getMockRwsInstance().sent = []
      unsubPositions()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
      // The summary listener still holds the wire sub open.
      expect(getMockRwsInstance().sent).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('unsubscribes the clearinghouse wire once the last holder unsubscribes', async () => {
    vi.useFakeTimers()
    try {
      const provider = createProvider()
      const unsubPositions = await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      const unsubSummary = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )

      getMockRwsInstance().sent = []
      unsubPositions()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
      unsubSummary()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)

      const unsubscribes = getMockRwsInstance().sent.filter((raw: string) =>
        raw.includes('allDexsClearinghouseState')
      )
      expect(unsubscribes).toHaveLength(1)
      expect(JSON.parse(unsubscribes[0])).toEqual({
        method: 'unsubscribe',
        subscription: { type: 'allDexsClearinghouseState', user: '0xabc' },
      })
    } finally {
      vi.useRealTimers()
    }
  })
})
