import { createPerpsClient } from '@lifi/perps-sdk'
import { PositionMarginAdjustment } from '@lifi/perps-types'
import { afterEach, beforeEach, type Mock, vi } from 'vitest'
import type { LtWsUserStatsMessage } from '../src/types/index.js'
import { LighterWsProvider } from '../src/websocket/LighterWsProvider.js'

type LighterWsProviderInternals = {
  accountIndexCache: Map<string, number>
  accountSummaryInputs: Map<string, unknown>
  wireSubs: Map<string, unknown>
  replaySubs(): Promise<void>
  rws: {
    ready(): Promise<void>
    getStatus(): string
    send(data: string): void
  }
  handleMessage(raw: string): void
  resolveAccountIndex(address: string): Promise<number>
  handleUserStats(message: LtWsUserStatsMessage): void
  emitAccountSummary(address: string, onlyOnChange: boolean): void
}

const marketsFetchMock: Mock = vi.fn()

const RAW_ORDER = {
  order_index: 1,
  client_order_index: 0,
  order_id: '1',
  client_order_id: '0',
  market_index: 0,
  owner_account_index: 42,
  initial_base_amount: '1.0',
  price: '50000',
  nonce: 1,
  remaining_base_amount: '1.0',
  is_ask: true,
  filled_base_amount: '0',
  filled_quote_amount: '0',
  side: 'sell',
  type: 'limit',
  time_in_force: 'good_till_time',
  reduce_only: false,
  trigger_price: '0',
  order_expiry: 0,
  status: 'open',
  trigger_status: 'na',
  trigger_time: 0,
  block_height: 100,
  timestamp: 1000,
  created_at: 1000,
  updated_at: 1000,
  transaction_time: 1000,
}

const RAW_POSITION = {
  market_id: 0,
  symbol: 'BTC',
  initial_margin_fraction: '5.00',
  open_order_count: 0,
  pending_order_count: 0,
  position_tied_order_count: 0,
  sign: 1,
  position: '1.0',
  avg_entry_price: '50000',
  position_value: '50000',
  unrealized_pnl: '0',
  realized_pnl: '0',
  liquidation_price: '40000',
  total_funding_paid_out: '0',
  margin_mode: 0,
  allocated_margin: '2500',
  total_discount: '0',
}

const TEST_ADDR = '0xdeadbeefdeadbeefdeadbeefdeadbeefdeadbeef'

const ACCOUNT_IDX = 42

const BTC_LOGO = 'https://cdn.test/btc.svg'

const LIGHTER_MARKETS = [
  {
    providerId: 'lighter',
    id: '0',
    categoryId: 'lighter',
    baseAsset: {
      providerId: 'lighter',
      id: '0',
      displaySymbol: 'BTC',
      logoURI: BTC_LOGO,
    },
    quoteAsset: {
      providerId: 'lighter',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
    positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
  },
  {
    providerId: 'lighter',
    id: '1',
    categoryId: 'lighter',
    baseAsset: {
      providerId: 'lighter',
      id: '1',
      displaySymbol: 'ETH',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'lighter',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
    positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
  },
  {
    providerId: 'lighter',
    id: '2048',
    categoryId: 'spot',
    baseAsset: {
      providerId: 'lighter',
      id: '2048',
      displaySymbol: 'LIT',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'lighter',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
  },
  // Lighter's new market ids start at 4095 and carry no type information, so
  // the perps row sits above the spot row in id order.
  {
    providerId: 'lighter',
    id: '4095',
    categoryId: 'perps',
    baseAsset: {
      providerId: 'lighter',
      id: '4095',
      displaySymbol: 'SOL',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'lighter',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
    positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
  },
  {
    providerId: 'lighter',
    id: '4096',
    categoryId: 'spot',
    baseAsset: {
      providerId: 'lighter',
      id: '4096',
      displaySymbol: 'XPL',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'lighter',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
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
  marketsFetchMock.mockResolvedValue({ markets: LIGHTER_MARKETS })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

const freshClient = () =>
  createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })

const makeProvider = () =>
  new LighterWsProvider(
    // Non-resolvable URL — we never open the socket in these tests.
    'ws://127.0.0.1:1',
    'lighter',
    {},
    freshClient()
  )

const seedAccount = (p: LighterWsProvider) => {
  const internals = p as unknown as LighterWsProviderInternals
  internals.accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
  internals.accountSummaryInputs.set(TEST_ADDR, {})
}

const seedAccountAndMarkets = async (p: LighterWsProvider) => {
  seedAccount(p)
  await (p as any).registry.sync()
}

const connectedProvider = (p: LighterWsProvider = makeProvider()) => {
  const internals = p as unknown as LighterWsProviderInternals
  const send: Mock = vi.fn()
  internals.rws.ready = vi.fn().mockResolvedValue(undefined)
  internals.rws.getStatus = () => 'connected'
  internals.rws.send = send
  internals.accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
  return { p, internals, send }
}

const inject = (p: LighterWsProvider, key: string, fn: () => void) => {
  ;(p as any).channels.set(key, { listeners: new Map([[fn, 1]]) })
}

export {
  ACCOUNT_IDX,
  BTC_LOGO,
  connectedProvider,
  freshClient,
  inject,
  LIGHTER_MARKETS,
  type LighterWsProviderInternals,
  makeProvider,
  marketsFetchMock,
  RAW_ORDER,
  RAW_POSITION,
  seedAccount,
  seedAccountAndMarkets,
  TEST_ADDR,
}
