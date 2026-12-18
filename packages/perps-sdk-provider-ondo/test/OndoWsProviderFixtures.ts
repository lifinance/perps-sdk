import {
  createMemoryStorage,
  createPerpsClient,
  type StorageAdapter,
} from '@lifi/perps-sdk'
import { PositionMarginAdjustment } from '@lifi/perps-types'
import type { Address } from 'viem'
import { afterEach, beforeEach, type Mock, vi } from 'vitest'
import { OndoWsProvider } from '../src/websocket/OndoWsProvider.js'

const marketsFetchMock: Mock = vi.fn()

const TEST_ADDR = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef' as Address

const OTHER_ADDR = '0xcafecafecafecafecafecafecafecafecafecafe' as Address

const SESSION_KEY = `lifi-perps-ondo-session:api.ondoperps.xyz:${TEST_ADDR}`

const validToken = (jwt = 'jwt-abc') => ({
  identifier: TEST_ADDR,
  authType: 'siwe',
  accountId: 'acct-1',
  issuedAtSecs: Math.floor(Date.now() / 1000) - 60,
  expirationSecs: Math.floor(Date.now() / 1000) + 3600,
  token: jwt,
})

const seededStorage = (): StorageAdapter => {
  const storage = createMemoryStorage()
  void storage.set(SESSION_KEY, JSON.stringify(validToken()))
  return storage
}

const OTHER_SESSION_KEY = `lifi-perps-ondo-session:api.ondoperps.xyz:${OTHER_ADDR}`

const seededBothStorage = (): StorageAdapter => {
  const storage = createMemoryStorage()
  void storage.set(SESSION_KEY, JSON.stringify(validToken('jwt-a')))
  void storage.set(OTHER_SESSION_KEY, JSON.stringify(validToken('jwt-b')))
  return storage
}

const RAW_ORDER = {
  orderId: 'ord-1',
  side: 'buy',
  price: '227.50',
  size: '10.00',
  market: 'AAPL-USD.P',
  filledSize: '0.00',
  lastFillSize: '0.00',
  filledCost: '0.00',
  fee: '0.00',
  status: 'open',
  createdAt: '2025-03-05T14:30:00Z',
  type: 'limit',
  timeInForce: 'GTC',
}

const RAW_FILL = {
  id: 'fill-1',
  orderId: 'ord-1',
  market: 'AAPL-USD.P',
  price: '227.50',
  size: '5.00',
  side: 'buy',
  filledCost: '1137.50',
  fee: '0.50',
  feeRebate: '0.10',
  time: '2025-03-05T14:30:00Z',
  isMaker: true,
  direction: 'openLong',
  pnl: '0',
}

const RAW_POSITION = {
  market: 'AAPL-USD.P',
  direction: 'long',
  netQuantity: '10.00',
  averageEntryPrice: '225.00',
  usedMargin: '1125.00',
  unrealizedPnl: '25.00',
  markPrice: '227.50',
  liquidationPrice: '180.00',
  bankruptcyPrice: '170.00',
  maintenanceMargin: '112.50',
  notionalValue: '2275.00',
  leverage: '2.0',
  netFundingSinceNeutral: '-1.23',
  returnOnEquity: '0.022',
}

const ONDO_MARKETS = [
  {
    providerId: 'ondo',
    id: 'AAPL-USD.P',
    categoryId: 'ondo',
    baseAsset: {
      providerId: 'ondo',
      id: 'AAPL',
      displaySymbol: 'AAPL',
      logoURI: 'https://cdn.test/aapl.svg',
    },
    quoteAsset: {
      providerId: 'ondo',
      id: 'USD',
      displaySymbol: 'USD',
      logoURI: '',
    },
    positionMarginAdjustment: PositionMarginAdjustment.NONE,
  },
  {
    providerId: 'ondo',
    id: 'NVDA-USD.P',
    categoryId: 'ondo',
    baseAsset: {
      providerId: 'ondo',
      id: 'NVDA',
      displaySymbol: 'NVDA',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'ondo',
      id: 'USD',
      displaySymbol: 'USD',
      logoURI: '',
    },
    positionMarginAdjustment: PositionMarginAdjustment.NONE,
  },
]

beforeEach(() => {
  vi.stubGlobal(
    'fetch',
    async (input: RequestInfo | URL): Promise<Response> => {
      const url = input.toString()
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
  marketsFetchMock.mockReset()
  marketsFetchMock.mockResolvedValue({ markets: ONDO_MARKETS })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

const freshClient = () =>
  createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })

const makeProvider = (storage: StorageAdapter = seededStorage()) =>
  new OndoWsProvider(
    // Non-resolvable URL — we never open the socket in these tests.
    'ws://127.0.0.1:1',
    'ondo',
    { storage },
    freshClient()
  )

const stubSocket = (p: OndoWsProvider) => {
  Reflect.get(p, 'rws').close()
  const send = vi.fn((raw: string) => {
    if (JSON.parse(raw).op === 'login') {
      queueMicrotask(() =>
        feed(p, { type: 'loggedIn', msg: 'Login successful' })
      )
    }
  })
  ;(p as any).rws.ready = vi.fn().mockResolvedValue(undefined)
  ;(p as any).rws.getStatus = () => 'connected'
  ;(p as any).rws.send = send
  ;(p as any).rws.reconnect = vi.fn()
  return send
}

const stubConnectingSocket = (p: OndoWsProvider) => {
  const send = stubSocket(p)
  ;(p as any).rws.getStatus = () => 'reconnecting'
  return send
}

const inject = (p: OndoWsProvider, key: string, fn: (e: any) => void) => {
  ;(p as any).channels.set(key, { listeners: new Map([[fn, 1]]) })
}

const feed = (p: OndoWsProvider, frame: unknown) =>
  (p as any).handleMessage(JSON.stringify(frame))

export {
  feed,
  freshClient,
  inject,
  makeProvider,
  marketsFetchMock,
  ONDO_MARKETS,
  OTHER_ADDR,
  OTHER_SESSION_KEY,
  RAW_FILL,
  RAW_ORDER,
  RAW_POSITION,
  SESSION_KEY,
  seededBothStorage,
  seededStorage,
  stubConnectingSocket,
  stubSocket,
  TEST_ADDR,
  validToken,
}
