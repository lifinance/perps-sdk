import {
  createPerpsClient,
  WS_MARKETS_CONTEXT_INTERVAL_MS,
} from '@lifi/perps-sdk'
import { type Market, PositionMarginAdjustment } from '@lifi/perps-types'
import { type Mock, vi } from 'vitest'
import type {
  HlOrderDetail,
  HlOrderStatusFound,
  HlWsOrder,
} from '../src/types/index.js'
import { HyperliquidWsProvider } from '../src/websocket/HyperliquidWsProvider.js'
import { HL_MARKETS, HL_SPOT_MARKET, USDC_ASSET } from './fixtures.js'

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

const seedFast = async (
  ctxs: Record<string, { markPx?: string; midPx?: string | null }>
) => {
  const data = await encodeCompressed(ctxs)
  getMockRwsInstance().simulateMessage(
    JSON.stringify({ channel: 'fastAssetCtxs', data })
  )
}

const waitForMarketsContext = (check: () => void) =>
  vi.waitFor(() => {
    vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS)
    check()
  })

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

const marketsFetchMock: Mock = vi.fn()

const marketsFailureResponse = () =>
  new Response(JSON.stringify({ code: 1, message: 'markets fetch failed' }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  })

const assetsFetchMock: Mock = vi.fn()

const abstractionFetchMock: Mock = vi.fn()

const orderStatusFetchMock: Mock = vi.fn()

const frontendOpenOrdersFetchMock: Mock = vi.fn()

const activeAssetDataFetchMock: Mock = vi.fn()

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

const providerKey = 'hyperliquid'

function createProvider(): HyperliquidWsProvider {
  return new HyperliquidWsProvider('wss://api.hyperliquid.xyz/ws', providerKey)
}

const freshClient = () =>
  createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })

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

export {
  abstractionFetchMock,
  accountExistsFetchMock,
  activeAssetDataFetchMock,
  allDexsFrame,
  assetPositionOf,
  assetsFetchMock,
  createEnrichingProvider,
  createProvider,
  encodeCompressed,
  flushMicrotasks,
  freshClient,
  frontendOpenOrdersFetchMock,
  getMockRwsInstance,
  indexedPerpCtx,
  marketsFailureResponse,
  marketsFetchMock,
  orderMetadata,
  orderStatusFetchMock,
  perpCtx,
  providerKey,
  seedFast,
  seedMids,
  sparseOrderUpdate,
  waitForMarketsContext,
  XYZ_BRENTOIL_MARKET,
}
