import {
  createPerpsClient,
  PerpsError,
  type PerpsSDKClient,
  WS_MARKETS_CONTEXT_INTERVAL_MS,
} from '@lifi/perps-sdk'
import {
  OrderStatus,
  PerpsErrorCode,
  PositionMarginAdjustment,
} from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  DEFAULT_LIGHTER_REST_URL,
  LIGHTER_CODE_ACCOUNT_NOT_FOUND,
  LIGHTER_COLLATERAL_ASSETS,
  LIGHTER_PROVIDER_KEY,
  LIGHTER_RH_PROVIDER_KEY,
  LIGHTER_RH_REST_URL,
  LIGHTER_RH_WS_URL,
} from '../constants.js'
import { lighterProvider, lighterRhProvider } from '../LighterProvider.js'
import type { LtWsUserStatsMessage } from '../types/index.js'
import { mapFill, mapOrder } from '../utils/index.js'
import {
  LighterWsProvider,
  type LighterWsProviderOptions,
  lighterWsProvider,
} from './LighterWsProvider.js'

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

// The market registry fetches `${apiUrl}/markets` over HTTP — served by the
// global fetch stub installed in beforeEach below.
const marketsFetchMock = vi.fn()

const marketsFailureResponse = () =>
  new Response(JSON.stringify({ code: 1, message: 'markets fetch failed' }), {
    status: 400,
    headers: { 'Content-Type': 'application/json' },
  })

// Minimal valid Lighter raw payloads matching the perps-types shapes.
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

const RAW_TRADE = {
  trade_id: 1,
  trade_id_str: '1',
  tx_hash: '0xabc',
  type: 'trade',
  market_id: 0,
  size: '0.5',
  price: '50000',
  usd_amount: '25000',
  ask_id: 1,
  bid_id: 2,
  ask_id_str: '1',
  bid_id_str: '2',
  ask_client_id_str: '0',
  bid_client_id_str: '0',
  ask_account_id: 99,
  bid_account_id: 42,
  is_maker_ask: true,
  block_height: 100,
  timestamp: 1000,
  taker_fee: 0,
  maker_fee: 0,
  // µs, not ms. This block keeps every clock on one small synthetic scale, so
  // the µs field stays 1000x the `timestamp` ms field above rather than
  // jumping to a real 16-digit epoch that would contradict its own row.
  transaction_time: 1_000_000,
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
// A market 33 order index above 2^53: `JSON.parse` rounds the numeric twin to
// ...276, so only the string twin carries the exact id.
const UNSAFE_ORDER_ID = '9570149379440277'
const UNSAFE_ORDER_ID_PARSED = 9570149379440276
const LAST_FUNDING_PAYMENT_TIME = 1704067200000
const NEXT_FUNDING_PAYMENT_TIME = 1704070800000

describe('LighterWsProvider', () => {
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

  // Fresh client per provider: the market registry is cached per
  // (client, provider) pair, so a shared client would leak registry state
  // across tests.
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

  /** Seed the account-index cache and the per-address summary inputs that `openChannel` creates. */
  const seedAccount = (p: LighterWsProvider) => {
    const internals = p as unknown as LighterWsProviderInternals
    internals.accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
    internals.accountSummaryInputs.set(TEST_ADDR, {})
  }

  /** As {@link seedAccount}, plus a market registry sync so handleMessage can route without a live socket. */
  const seedAccountAndMarkets = async (p: LighterWsProvider) => {
    seedAccount(p)
    await (p as any).registry.sync()
  }

  /** Mock the socket as connected so `subscribe` runs the real open path and `send` records the frames. */
  const connectedProvider = (p: LighterWsProvider = makeProvider()) => {
    const internals = p as unknown as LighterWsProviderInternals
    const send = vi.fn()
    internals.rws.ready = vi.fn().mockResolvedValue(undefined)
    internals.rws.getStatus = () => 'connected'
    internals.rws.send = send
    internals.accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
    return { p, internals, send }
  }

  /** Inject a listener directly, bypassing the subscribe WS path. */
  const inject = (p: LighterWsProvider, key: string, fn: () => void) => {
    ;(p as any).channels.set(key, { listeners: new Map([[fn, 1]]) })
  }

  describe('venue authentication rejection', () => {
    const rejected = {
      error: { code: 20013, message: 'invalid auth: account_all_orders:42' },
    }

    it('stops private account channels but retains public fills, positions, and other accounts', async () => {
      let token = 'old-read-token'
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => token },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      const other = '0xcafecafecafecafecafecafecafecafecafecafe'
      internals.accountIndexCache.set(other, 43)
      const errors = [vi.fn(), vi.fn()]
      const data = vi.fn()
      const release = await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        data,
        undefined,
        errors[0]
      )
      await p.subscribe(
        { channel: 'accountSummary', dex: 'lighter', address: TEST_ADDR },
        data,
        undefined,
        errors[1]
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      await p.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      const otherError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: other },
        vi.fn(),
        undefined,
        otherError
      )
      data.mockClear()
      internals.handleMessage(JSON.stringify(rejected))
      internals.handleMessage(JSON.stringify(rejected))
      for (const listener of errors) {
        expect(listener).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
        )
      }
      expect(publicError).not.toHaveBeenCalled()
      expect(otherError).not.toHaveBeenCalled()
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:42',
          orders: { 0: [RAW_ORDER] },
        })
      )
      expect(data).not.toHaveBeenCalled()
      send.mockClear()
      await internals.replaySubs()
      const frames = send.mock.calls.map(([raw]) => JSON.parse(raw))
      expect(frames).not.toContainEqual(
        expect.objectContaining({
          channel: 'account_all_orders/42',
        })
      )
      expect(frames).toContainEqual(
        expect.objectContaining({
          channel: 'account_all_trades/42',
        })
      )
      expect(frames).toContainEqual({
        type: 'subscribe',
        channel: 'account_all_positions/42',
      })
      expect(frames).toContainEqual(
        expect.objectContaining({
          channel: 'account_all_orders/43',
        })
      )
      await expect(
        p.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
      token = 'replacement-read-token'
      const restored = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        restored
      )
      release()
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:42',
          orders: { 0: [RAW_ORDER] },
        })
      )
      expect(restored).toHaveBeenCalledTimes(1)
      expect(data).not.toHaveBeenCalled()
      p.close()
    })

    it('reports a credential lost before the open replay and stops only that account', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      let token: string | undefined = 'read-token'
      const other = '0xcafecafecafecafecafecafecafecafecafecafe'
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        {
          resolveAuthToken: async (address) =>
            address.toLowerCase() === other ? 'other-token' : token,
        },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      internals.accountIndexCache.set(other, 43)
      const data = vi.fn()
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        data,
        undefined,
        onError
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      const otherError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: other },
        vi.fn(),
        undefined,
        otherError
      )
      token = undefined
      send.mockClear()

      await internals.replaySubs()

      expect(onError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          code: PerpsErrorCode.SetupRequired,
          message: expect.stringContaining('no token was available'),
        })
      )
      expect(publicError).not.toHaveBeenCalled()
      expect(otherError).not.toHaveBeenCalled()
      expect(errSpy).not.toHaveBeenCalled()
      const frames = send.mock.calls.map(([raw]) => JSON.parse(raw))
      expect(frames).not.toContainEqual(
        expect.objectContaining({ channel: 'account_all_orders/42' })
      )
      expect(frames).toContainEqual({
        type: 'subscribe',
        channel: 'account_all_trades/42',
      })
      expect(frames).toContainEqual({
        type: 'subscribe',
        channel: 'account_all_orders/43',
        auth: 'other-token',
      })
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:42',
          orders: { 0: [RAW_ORDER] },
        })
      )
      expect(data).not.toHaveBeenCalled()

      send.mockClear()
      await internals.replaySubs()
      await internals.replaySubs()
      expect(
        send.mock.calls.map(([raw]) => JSON.parse(raw))
      ).not.toContainEqual(
        expect.objectContaining({ channel: 'account_all_orders/42' })
      )
      expect(onError).toHaveBeenCalledTimes(1)

      token = 'fresh-token'
      const restored = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        restored
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: 'account_all_orders/42',
          auth: 'fresh-token',
        })
      )
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:42',
          orders: { 0: [RAW_ORDER] },
        })
      )
      expect(restored).toHaveBeenCalledTimes(1)
      expect(data).not.toHaveBeenCalled()
      errSpy.mockRestore()
      p.close()
    })

    it('logs a resolver failure at the open replay, keeps the wire registered, and sends it on the next open', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      let resolverError: Error | undefined
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        {
          resolveAuthToken: async () => {
            if (resolverError !== undefined) {
              throw resolverError
            }
            return 'read-token'
          },
        },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      resolverError = new Error('token endpoint unreachable')
      send.mockClear()

      await internals.replaySubs()

      expect(onError).not.toHaveBeenCalled()
      expect(send).not.toHaveBeenCalled()
      expect(errSpy).toHaveBeenCalledExactlyOnceWith(
        expect.stringContaining("'account_all_orders/42'"),
        resolverError
      )
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)

      resolverError = undefined
      await internals.replaySubs()
      expect(send).toHaveBeenCalledExactlyOnceWith(
        JSON.stringify({
          type: 'subscribe',
          channel: 'account_all_orders/42',
          auth: 'read-token',
        })
      )
      errSpy.mockRestore()
      p.close()
    })

    it('keeps malformed requests and server failures distinct from authentication', async () => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'read-token' },
        freshClient()
      )
      const { p, internals } = connectedProvider(provider)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      internals.handleMessage(
        JSON.stringify({
          error: { code: 20001, message: 'invalid param' },
        })
      )
      internals.handleMessage(
        JSON.stringify({
          error: { code: 29500, message: 'internal server error' },
        })
      )
      expect(onError).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)
      log.mockRestore()
      p.close()
    })

    it('sends no unsubscribe frame for a rejected wire and keeps a replacement wire on a stale release', async () => {
      let token = 'old-read-token'
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => token },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      const release = await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        vi.fn()
      )
      send.mockClear()
      internals.handleMessage(JSON.stringify(rejected))
      expect(send).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(false)
      token = 'replacement-read-token'
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )
      send.mockClear()
      release()
      expect(send).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)
      p.close()
    })

    it('reports the invalid api token form once and keeps public channels and other accounts', async () => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'expired-read-token' },
        freshClient()
      )
      const { p, internals, send } = connectedProvider(provider)
      const other = '0xcafecafecafecafecafecafecafecafecafecafe'
      internals.accountIndexCache.set(other, 43)
      const errors = [vi.fn(), vi.fn()]
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        errors[0]
      )
      await p.subscribe(
        { channel: 'accountSummary', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        errors[1]
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      const otherError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: other },
        vi.fn(),
        undefined,
        otherError
      )
      const expired = {
        error: {
          code: 20013,
          message: 'invalid auth: invalid api token: account_all_orders:42',
        },
      }
      internals.handleMessage(JSON.stringify(expired))
      internals.handleMessage(JSON.stringify(expired))
      for (const listener of errors) {
        expect(listener).toHaveBeenCalledExactlyOnceWith(
          expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
        )
      }
      expect(publicError).not.toHaveBeenCalled()
      expect(otherError).not.toHaveBeenCalled()
      send.mockClear()
      await internals.replaySubs()
      const frames = send.mock.calls.map(([raw]) => JSON.parse(raw))
      expect(frames).not.toContainEqual(
        expect.objectContaining({ channel: 'account_all_orders/42' })
      )
      expect(frames).toContainEqual({
        type: 'subscribe',
        channel: 'account_all_trades/42',
      })
      expect(frames).toContainEqual(
        expect.objectContaining({ channel: 'account_all_orders/43' })
      )
      p.close()
    })

    it.each([
      'invalid auth: invalid api token: account_all_orders:7',
      'invalid auth: invalid api token: account_all_trades:42',
      'invalid api token: account_all_orders:42',
      'invalid auth: invalid api token: xaccount_all_orders:42',
    ])('logs the 20013 message %j and keeps every subscription', async (message) => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'read-token' },
        freshClient()
      )
      const { p, internals } = connectedProvider(provider)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const publicError = vi.fn()
      await p.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        publicError
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      internals.handleMessage(
        JSON.stringify({ error: { code: 20013, message } })
      )
      expect(log).toHaveBeenCalledExactlyOnceWith(
        '[lighter:ws] server error',
        'Venue error code: 20013'
      )
      expect(onError).not.toHaveBeenCalled()
      expect(publicError).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)
      expect(internals.wireSubs.has('account_all_trades/42')).toBe(true)
      log.mockRestore()
      p.close()
    })

    it('logs a 20013 that names no presented wire and keeps every subscription', async () => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'read-token' },
        freshClient()
      )
      const { p, internals } = connectedProvider(provider)
      const onError = vi.fn()
      await p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
      const log = vi.spyOn(console, 'error').mockImplementation(() => {})
      internals.handleMessage(
        JSON.stringify({
          error: { code: 20013, message: 'invalid auth: account_all_orders:7' },
        })
      )
      expect(log).toHaveBeenCalledExactlyOnceWith(
        '[lighter:ws] server error',
        'Venue error code: 20013'
      )
      expect(onError).not.toHaveBeenCalled()
      expect(internals.wireSubs.has('account_all_orders/42')).toBe(true)
      log.mockRestore()
      p.close()
    })
  })

  describe.each([
    LIGHTER_PROVIDER_KEY,
    LIGHTER_RH_PROVIDER_KEY,
  ])('public positions on %s', (providerKey) => {
    const positionsSub = {
      channel: 'positions',
      dex: providerKey,
      address: TEST_ADDR,
    } as const
    const ordersSub = {
      channel: 'orderUpdates',
      dex: providerKey,
      address: TEST_ADDR,
    } as const
    const positionsSubscribeFrame = {
      type: 'subscribe',
      channel: `account_all_positions/${ACCOUNT_IDX}`,
    }
    const positionsUpdate = JSON.stringify({
      type: 'update/account_all_positions',
      channel: `account_all_positions:${ACCOUNT_IDX}`,
      positions: { '0': RAW_POSITION },
    })
    const ordersUpdate = JSON.stringify({
      type: 'update/account_all_orders',
      channel: `account_all_orders:${ACCOUNT_IDX}`,
      orders: { '0': [RAW_ORDER] },
    })
    const tokenProvider = (
      resolveAuthToken: () => Promise<string | undefined>
    ) =>
      new LighterWsProvider(
        'ws://127.0.0.1:1',
        providerKey,
        { resolveAuthToken },
        freshClient()
      )

    it.each([
      [
        'without an auth resolver or a Lighter plugin',
        () =>
          new LighterWsProvider(
            'ws://127.0.0.1:1',
            providerKey,
            {},
            freshClient()
          ),
      ],
      [
        'when the resolver yields no token',
        () => tokenProvider(async () => undefined),
      ],
      [
        'when the Lighter plugin holds no token',
        () =>
          new LighterWsProvider(
            'ws://127.0.0.1:1',
            providerKey,
            {},
            createPerpsClient({
              integrator: 'test-app',
              apiKey: 'test-key',
              providers: [
                providerKey === LIGHTER_RH_PROVIDER_KEY
                  ? lighterRhProvider()
                  : lighterProvider(),
              ],
            })
          ),
      ],
    ])('subscribes account_all_positions without auth %s', async (_, create) => {
      const { p, internals, send } = connectedProvider(create())
      const listener = vi.fn()

      await p.subscribe(positionsSub, listener)
      internals.handleMessage(positionsUpdate)

      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        positionsSubscribeFrame,
      ])
      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data).toMatchObject([
        { market: { id: '0' }, size: '1' },
      ])
      p.close()
    })

    it('replays positions without auth after the token is deleted, and reports SetupRequired to order listeners only', async () => {
      let token: string | undefined = 'read-token'
      const { p, internals, send } = connectedProvider(
        tokenProvider(async () => token)
      )
      const positions = vi.fn()
      const positionsError = vi.fn()
      const orders = vi.fn()
      const ordersError = vi.fn()
      await p.subscribe(positionsSub, positions, undefined, positionsError)
      await p.subscribe(ordersSub, orders, undefined, ordersError)
      token = undefined
      send.mockClear()

      await internals.replaySubs()
      internals.handleMessage(positionsUpdate)
      internals.handleMessage(ordersUpdate)

      expect(ordersError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.SetupRequired })
      )
      expect(positionsError).not.toHaveBeenCalled()
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        positionsSubscribeFrame,
      ])
      expect(positions).toHaveBeenCalledOnce()
      expect(orders).not.toHaveBeenCalled()
      p.close()
    })

    it('reports an account_all_orders auth rejection as Unauthorized to order listeners and keeps positions', async () => {
      const { p, internals, send } = connectedProvider(
        tokenProvider(async () => 'read-token')
      )
      const positions = vi.fn()
      const positionsError = vi.fn()
      const ordersError = vi.fn()
      await p.subscribe(positionsSub, positions, undefined, positionsError)
      await p.subscribe(ordersSub, vi.fn(), undefined, ordersError)
      send.mockClear()

      internals.handleMessage(
        JSON.stringify({
          error: {
            code: 20013,
            message: `invalid auth: account_all_orders:${ACCOUNT_IDX}`,
          },
        })
      )
      internals.handleMessage(positionsUpdate)

      expect(ordersError).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({ code: PerpsErrorCode.Unauthorized })
      )
      expect(positionsError).not.toHaveBeenCalled()
      expect(send).not.toHaveBeenCalled()
      expect([...internals.wireSubs.keys()]).toEqual([
        `account_all_positions/${ACCOUNT_IDX}`,
      ])
      expect(positions).toHaveBeenCalledOnce()

      await internals.replaySubs()
      expect(send.mock.calls.map(([raw]) => JSON.parse(raw))).toEqual([
        positionsSubscribeFrame,
      ])
      p.close()
    })
  })

  it('rejects a synchronous venue failure only through the initial promise', async () => {
    const provider = new LighterWsProvider(
      'ws://127.0.0.1:1',
      'lighter',
      { resolveAuthToken: async () => 'read-token' },
      freshClient()
    )
    const { p, internals, send } = connectedProvider(provider)
    send.mockImplementation((raw: string) => {
      if (JSON.parse(raw).type === 'subscribe') {
        internals.handleMessage(
          JSON.stringify({
            error: {
              code: 20013,
              message: 'invalid auth: account_all_orders:42',
            },
          })
        )
      }
    })
    const onError = vi.fn()
    await expect(
      p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
    ).rejects.toMatchObject({ code: PerpsErrorCode.Unauthorized })
    expect(onError).not.toHaveBeenCalled()
    expect(internals.wireSubs.size).toBe(0)
    p.close()
  })

  it('keeps missing credentials on the initial SetupRequired route', async () => {
    const provider = new LighterWsProvider(
      'ws://127.0.0.1:1',
      'lighter',
      { resolveAuthToken: async () => undefined },
      freshClient()
    )
    const { p } = connectedProvider(provider)
    const onError = vi.fn()
    await expect(
      p.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn(),
        undefined,
        onError
      )
    ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
    expect(onError).not.toHaveBeenCalled()
    p.close()
  })

  describe('candle', () => {
    const BAR = {
      t: 1792080540000,
      o: 82442,
      h: 82519.1,
      l: 82442,
      c: 82496.4,
      v: 11.59658,
      V: 956565.3256,
      i: 34861288152,
    }

    it('subscribes to the candle/{market_id}/{resolution} wire channel', async () => {
      const { p, send } = connectedProvider()

      await p.subscribe(
        { channel: 'candle', dex: 'lighter', marketId: '1', interval: '1m' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'candle/1/1m' })
      )
      p.close()
    })

    it('maps a subscribed/candle snapshot bar to a CandleEvent', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:1:1m', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          candles: [BAR],
          channel: 'candle:1:1m',
          timestamp: 1792080577005,
          type: 'subscribed/candle',
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener).toHaveBeenCalledWith({
        channel: 'candle',
        data: {
          t: 1792080540000,
          o: '82442',
          h: '82519.1',
          l: '82442',
          c: '82496.4',
          v: '11.59658',
        },
      })
      p.close()
    })

    it('emits one CandleEvent per bar of an update/candle frame', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:1:1m', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          candles: [
            { ...BAR, t: 1792080480000, c: 82442 },
            { ...BAR, c: 82498.7, v: 11.5967, V: 956575.2255 },
          ],
          channel: 'candle:1:1m',
          timestamp: 1792080577164,
          type: 'update/candle',
        })
      )

      expect(listener).toHaveBeenCalledTimes(2)
      expect(listener.mock.calls.map(([event]) => event.data)).toEqual([
        {
          t: 1792080480000,
          o: '82442',
          h: '82519.1',
          l: '82442',
          c: '82442',
          v: '11.59658',
        },
        {
          t: 1792080540000,
          o: '82442',
          h: '82519.1',
          l: '82442',
          c: '82498.7',
          v: '11.5967',
        },
      ])
      p.close()
    })

    it('does not route a bar to another interval of the same market', () => {
      const p = makeProvider()
      const oneHour = vi.fn()
      inject(p, 'candle:1:1h', oneHour)

      ;(p as any).handleMessage(
        JSON.stringify({
          candles: [BAR],
          channel: 'candle:1:1m',
          type: 'update/candle',
        })
      )

      expect(oneHour).not.toHaveBeenCalled()
      p.close()
    })

    it.each([
      'candle:abc:1m',
      'candle:1',
    ])('drops a frame whose channel %s names no market and interval', (channel) => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'candle:1:1m', listener)

      ;(p as any).handleMessage(
        JSON.stringify({ candles: [BAR], channel, type: 'update/candle' })
      )

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })

    it.each([
      '3m',
      '1w',
    ] as const)('rejects the unsupported interval %s with the REST ValidationError', async (interval) => {
      const { p, send } = connectedProvider()

      const subscribe = p.subscribe(
        { channel: 'candle', dex: 'lighter', marketId: '1', interval },
        vi.fn()
      )

      await expect(subscribe).rejects.toBeInstanceOf(PerpsError)
      await expect(subscribe).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
      })
      await expect(subscribe).rejects.toThrow(
        `Lighter does not support OHLCV interval '${interval}'`
      )
      expect(send).not.toHaveBeenCalled()
      p.close()
    })

    it('rejects a non-numeric marketId', async () => {
      const { p, send } = connectedProvider()

      await expect(
        p.subscribe(
          {
            channel: 'candle',
            dex: 'lighter',
            marketId: 'BTC',
            interval: '1h',
          },
          vi.fn()
        )
      ).rejects.toThrow(/MarketId must be a numeric market_id string/)
      expect(send).not.toHaveBeenCalled()
      p.close()
    })

    it('streams candles for a Lighter-rh provider', async () => {
      const { p, send } = connectedProvider(
        new LighterWsProvider(
          LIGHTER_RH_WS_URL,
          LIGHTER_RH_PROVIDER_KEY,
          {},
          freshClient()
        )
      )
      const listener = vi.fn()

      await p.subscribe(
        { channel: 'candle', dex: 'lighter', marketId: '1', interval: '1m' },
        listener
      )
      ;(p as any).handleMessage(
        JSON.stringify({
          candles: [BAR],
          channel: 'candle:1:1m',
          type: 'update/candle',
        })
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'candle/1/1m' })
      )
      expect(listener).toHaveBeenCalledOnce()
      expect(listener).toHaveBeenCalledWith({
        channel: 'candle',
        data: {
          t: 1792080540000,
          o: '82442',
          h: '82519.1',
          l: '82442',
          c: '82496.4',
          v: '11.59658',
        },
      })
      p.close()
    })
  })

  it('reports streamsCandles true on the factory', () => {
    expect(lighterWsProvider().streamsCandles).toBe(true)
  })

  it('reports streamsAvailableToTrade false on the factory', () => {
    expect(lighterWsProvider().streamsAvailableToTrade).toBe(false)
  })

  it('reports connection status to the subscriber onStatus and forwards transitions', async () => {
    const provider = makeProvider()
    ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
    ;(provider as any).rws.send = vi.fn()
    const onStatus = vi.fn()
    const unsubscribe = await provider.subscribe(
      { channel: 'marketsContext', dex: 'lighter' },
      vi.fn(),
      onStatus
    )

    // Current status delivered synchronously; socket starts reconnecting.
    expect(onStatus).toHaveBeenLastCalledWith('reconnecting')

    // The provider bridges the underlying rws status to its subscribers.
    for (const fn of (provider as any).statusListeners.keys()) {
      fn('disconnected')
    }
    expect(onStatus).toHaveBeenLastCalledWith('disconnected')

    unsubscribe()
    expect((provider as any).statusListeners.size).toBe(0)
    provider.close()
  })

  it('delivers status to each active subscription and drops it on unsubscribe', async () => {
    const provider = makeProvider()
    ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
    ;(provider as any).rws.send = vi.fn()
    const onStatusA = vi.fn()
    const onStatusB = vi.fn()

    const unsubA = await provider.subscribe(
      { channel: 'marketsContext', dex: 'lighter' },
      vi.fn(),
      onStatusA
    )
    await provider.subscribe(
      { channel: 'orderbook', dex: 'lighter', marketId: '5' },
      vi.fn(),
      onStatusB
    )

    unsubA()
    onStatusA.mockClear()
    onStatusB.mockClear()

    for (const fn of (provider as any).statusListeners.keys()) {
      fn('reconnecting')
    }
    expect(onStatusA).not.toHaveBeenCalled()
    expect(onStatusB).toHaveBeenCalledWith('reconnecting')
    provider.close()
  })

  it('stops delivering data to a listener after it unsubscribes', async () => {
    const provider = makeProvider()
    ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
    ;(provider as any).rws.send = vi.fn()
    const listener = vi.fn()

    const unsubscribe = await provider.subscribe(
      { channel: 'marketsContext', dex: 'lighter' },
      listener
    )
    unsubscribe()
    listener.mockClear()

    ;(provider as any).handleMessage(
      JSON.stringify({
        type: 'update/market_stats',
        market_stats: { '0': { market_id: 0, last_trade_price: '50000' } },
      })
    )
    expect(listener).not.toHaveBeenCalled()
    provider.close()
  })

  it('rejects spotBalances which Lighter does not expose', async () => {
    const provider = makeProvider()
    await expect(
      provider.subscribe(
        {
          channel: 'spotBalances',
          dex: 'lighter',
          address: '0x1234567890123456789012345678901234567890',
        },
        () => {}
      )
    ).rejects.toThrow(/does not support channel: spotBalances/)
    provider.close()
  })

  it('rejects availableToTrade which Lighter does not expose', async () => {
    const provider = makeProvider()
    await expect(
      provider.subscribe(
        {
          channel: 'availableToTrade',
          dex: 'lighter',
          address: '0x1234567890123456789012345678901234567890',
          marketId: '1',
        },
        () => {}
      )
    ).rejects.toThrow(/does not support channel: availableToTrade/)
    provider.close()
  })

  it('rejects orderbook subscription for unknown assets', async () => {
    const provider = makeProvider()
    await expect(
      provider.subscribe(
        { channel: 'orderbook', dex: 'lighter', marketId: 'UNKNOWN_COIN' },
        () => {}
      )
    ).rejects.toThrow(/unknown market/)
    provider.close()
  })

  describe('addressFromChannel', () => {
    it('resolves address with slash separator (subscribe format)', () => {
      const p = makeProvider()
      ;(p as any).accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
      expect(
        (p as any).addressFromChannel(
          `account_all_orders/${ACCOUNT_IDX}`,
          'account_all_orders'
        )
      ).toBe(TEST_ADDR)
      p.close()
    })

    it('resolves address with colon separator (server response format)', () => {
      const p = makeProvider()
      ;(p as any).accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
      expect(
        (p as any).addressFromChannel(
          `account_all_orders:${ACCOUNT_IDX}`,
          'account_all_orders'
        )
      ).toBe(TEST_ADDR)
      p.close()
    })

    it('returns null for unknown account index', () => {
      const p = makeProvider()
      ;(p as any).accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
      expect(
        (p as any).addressFromChannel(
          'account_all_orders:99',
          'account_all_orders'
        )
      ).toBeNull()
      p.close()
    })

    it('returns null when separator is missing', () => {
      const p = makeProvider()
      ;(p as any).accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
      expect(
        (p as any).addressFromChannel(
          `account_all_orders${ACCOUNT_IDX}`,
          'account_all_orders'
        )
      ).toBeNull()
      p.close()
    })
  })

  describe('public trades', () => {
    it('subscribes to the trade channel for the market', async () => {
      const provider = makeProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'trades', dex: 'lighter', marketId: '5' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'trade/5' })
      )
      provider.close()
    })

    it('maps update/trade frames to the trades event (is_maker_ask → taker side)', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:0', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/trade',
          channel: 'trade:0',
          trades: [
            {
              trade_id: 16164557907,
              trade_id_str: '16164557907',
              size: '0.1336',
              price: '2181.83',
              is_maker_ask: false,
              timestamp: 1773854156654,
            },
          ],
        })
      )

      expect(listener).toHaveBeenCalledWith({
        channel: 'trades',
        data: [
          {
            provider: 'lighter',
            marketId: '0',
            price: '2181.83',
            size: '0.1336',
            timestamp: 1773854156654,
            side: 'sell',
            id: '16164557907',
          },
        ],
      })
      p.close()
    })

    it('treats is_maker_ask=true as a taker buy and prefers trade_id_str', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:0', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/trade',
          channel: 'trade:0',
          trades: [
            {
              trade_id: 1,
              trade_id_str: '99999999999999',
              size: '0.5',
              price: '50000',
              is_maker_ask: true,
              timestamp: 1000,
            },
          ],
        })
      )

      expect(listener).toHaveBeenCalledWith({
        channel: 'trades',
        data: [
          {
            provider: 'lighter',
            marketId: '0',
            price: '50000',
            size: '0.5',
            timestamp: 1000,
            side: 'buy',
            id: '99999999999999',
          },
        ],
      })
      p.close()
    })

    // Mainnet `trade/182` deleverage row in the live `subscribed/trade` frame
    // shape. Lighter reports a zero `price`; `usd_amount` carries the notional.
    const DELEVERAGE_WS_TRADE = {
      trade_id: 36907412776,
      trade_id_str: '36907412776',
      tx_hash:
        '00000020b3ee1c24000001a18376f25a000000000000000000000000000000000000000000000000',
      type: 'deleverage',
      market_id: 182,
      market_symbol: 'H100',
      market_kind: 'perps',
      size: '445.00',
      price: '0.0000',
      usd_amount: '1315.774894',
      ask_id: 0,
      ask_id_str: '0',
      bid_id: 0,
      bid_id_str: '0',
      ask_account_id: 281474976710654,
      bid_account_id: 742436,
      is_maker_ask: true,
      block_height: 367909102,
      timestamp: 1793206973018,
      transaction_time: 1793206973026121,
    }

    const emittedTradePrice = (trade: Record<string, unknown>) => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:182', listener)
      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(
        JSON.stringify({
          type: 'subscribed/trade',
          channel: 'trade:182',
          trades: [trade],
        })
      )
      p.close()
      return listener.mock.calls[0][0].data[0].price
    }

    it('prices a deleverage trade at usd_amount / size', () => {
      expect(emittedTradePrice(DELEVERAGE_WS_TRADE)).toBe(
        '2.9567975146067415730337078651685393258427'
      )
    })

    it('keeps a non-zero venue price on a deleverage trade', () => {
      expect(
        emittedTradePrice({ ...DELEVERAGE_WS_TRADE, price: '2.9568' })
      ).toBe('2.9568')
    })

    it('keeps a zero venue price on a trade that is not a deleverage', () => {
      expect(emittedTradePrice({ ...DELEVERAGE_WS_TRADE, type: 'trade' })).toBe(
        '0.0000'
      )
    })

    it('emits nothing for an empty trades batch', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'trades:0', listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/trade',
          channel: 'trade:0',
          trades: [],
        })
      )

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })
  })

  describe('orderbook', () => {
    const feedBook = (
      p: LighterWsProvider,
      type: 'subscribed/order_book' | 'update/order_book',
      bids: Array<{ price: string; size: string }>,
      asks: Array<{ price: string; size: string }>
    ) =>
      (p as any).handleMessage(
        JSON.stringify({
          type,
          channel: 'order_book:0',
          order_book: { bids, asks },
        })
      )

    it('emits bids high→low and asks low→high, sorted by numeric price', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      // Wire order is deliberately unsorted and mixes single- and multi-digit
      // integers so a lexical sort would misorder ('9' vs '100').
      feedBook(
        p,
        'subscribed/order_book',
        [
          { price: '100', size: '1' },
          { price: '9', size: '2' },
          { price: '99.5', size: '3' },
        ],
        [
          { price: '101', size: '4' },
          { price: '9.5', size: '5' },
          { price: '100.5', size: '6' },
        ]
      )

      expect(listener).toHaveBeenCalledOnce()
      const book = listener.mock.calls[0][0]
      expect(book.channel).toBe('orderbook')
      expect(book.data.provider).toBe('lighter')
      expect(book.data.marketId).toBe('0')
      expect(book.data.bids).toEqual([
        { price: '100', size: '1' },
        { price: '99.5', size: '3' },
        { price: '9', size: '2' },
      ])
      expect(book.data.asks).toEqual([
        { price: '9.5', size: '5' },
        { price: '100.5', size: '6' },
        { price: '101', size: '4' },
      ])
      p.close()
    })

    it('skips a level with an invalid price or size', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      feedBook(
        p,
        'subscribed/order_book',
        [
          { price: '100', size: '1' },
          { price: 'abc', size: '2' },
          { price: '99', size: 'NaN' },
        ],
        [{ price: '101', size: '4' }]
      )

      const book = listener.mock.calls[0][0]
      expect(book.data.bids).toEqual([{ price: '100', size: '1' }])
      expect(book.data.asks).toEqual([{ price: '101', size: '4' }])
      p.close()
    })

    it('stamps a second instance’s provider key on emitted data', () => {
      const p = new LighterWsProvider(
        LIGHTER_RH_WS_URL,
        LIGHTER_RH_PROVIDER_KEY,
        {},
        freshClient()
      )
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)
      feedBook(
        p,
        'subscribed/order_book',
        [{ price: '100', size: '1' }],
        [{ price: '101', size: '2' }]
      )
      expect(listener.mock.calls[0][0].data.provider).toBe(
        LIGHTER_RH_PROVIDER_KEY
      )
      p.close()
    })

    it('applies deltas incrementally: inserts, size updates, and zero-size deletes', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      feedBook(
        p,
        'subscribed/order_book',
        [
          { price: '100', size: '1' },
          { price: '99', size: '2' },
        ],
        [{ price: '101', size: '3' }]
      )
      // Insert a new bid, resize an existing bid, delete a bid (size 0).
      feedBook(
        p,
        'update/order_book',
        [
          { price: '99.5', size: '9' },
          { price: '100', size: '5' },
          { price: '99', size: '0' },
        ],
        []
      )

      const book = listener.mock.calls[1][0]
      expect(book.data.bids).toEqual([
        { price: '100', size: '5' },
        { price: '99.5', size: '9' },
      ])
      expect(book.data.asks).toEqual([{ price: '101', size: '3' }])
      p.close()
    })

    it('reseeds the book from a fresh snapshot rather than merging into stale state', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      feedBook(
        p,
        'subscribed/order_book',
        [{ price: '100', size: '1' }],
        [{ price: '101', size: '2' }]
      )
      feedBook(
        p,
        'subscribed/order_book',
        [{ price: '200', size: '7' }],
        [{ price: '201', size: '8' }]
      )

      const book = listener.mock.calls[1][0]
      expect(book.data.bids).toEqual([{ price: '200', size: '7' }])
      expect(book.data.asks).toEqual([{ price: '201', size: '8' }])
      p.close()
    })

    it('maintains full depth (no level cap) — Lighter streams the whole book', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:0', listener)

      const bids = Array.from({ length: 50 }, (_, i) => ({
        price: String(1000 - i),
        size: '1',
      }))
      const asks = Array.from({ length: 50 }, (_, i) => ({
        price: String(1001 + i),
        size: '1',
      }))
      feedBook(p, 'subscribed/order_book', bids, asks)

      const book = listener.mock.calls[0][0]
      expect(book.data.bids).toHaveLength(50)
      expect(book.data.asks).toHaveLength(50)
      expect(book.data.bids[0].price).toBe('1000')
      expect(book.data.asks[0].price).toBe('1001')
      p.close()
    })
  })

  describe('handleMessage — auth channels (indexed-by-market format)', () => {
    it('emits orderUpdates when orders arrive as { marketIndex: [Order] } object', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: { '0': [RAW_ORDER] },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('orderUpdates')
      expect(event.data.orders).toHaveLength(1)
      expect(event.data.orders[0].orderId).toBe('1')
      expect(event.data.orders[0].originalSize).toBe('1.0')
      expect(event.data.orders[0].remainingSize).toBe('1.0')
      p.close()
    })

    it('emits partial fills and terminal rows with their eviction ids', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: {
            '0': [
              {
                ...RAW_ORDER,
                remaining_base_amount: '0.4',
                filled_base_amount: '0.6',
              },
              {
                ...RAW_ORDER,
                order_index: 2,
                order_id: '2',
                status: 'canceled-expired',
              },
            ],
          },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.orders[0].originalSize).toBe('1.0')
      expect(event.data.orders[0].remainingSize).toBe('0.4')
      expect(event.data.orders[0].filledSize).toBe('0.6')
      expect(
        event.data.orders.map((order: { status: OrderStatus }) => order.status)
      ).toEqual([OrderStatus.PARTIALLY_FILLED, OrderStatus.EXPIRED])
      expect(event.data.terminated).toEqual(['2'])
      p.close()
    })

    it('drops a row whose market index the registry does not carry, and still evicts it when terminal', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: {
            '99': [
              { ...RAW_ORDER, order_index: 3, order_id: '3', market_index: 99 },
              {
                ...RAW_ORDER,
                order_index: 4,
                order_id: '4',
                market_index: 99,
                status: 'canceled-expired',
              },
            ],
          },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.orders).toEqual([])
      expect(event.data.terminated).toEqual(['4'])
      p.close()
    })

    it('emits orderUpdates when orders span multiple markets', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      const ethOrder = {
        ...RAW_ORDER,
        order_index: 2,
        order_id: '2',
        market_index: 1,
      }
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: { '0': [RAW_ORDER], '1': [ethOrder] },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.orders).toHaveLength(2)
      p.close()
    })

    it('emits fills when trades arrive as { marketIndex: [Trade] } object', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `fills:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_trades',
          channel: `account_all_trades:${ACCOUNT_IDX}`,
          trades: { '0': [RAW_TRADE] },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('fills')
      expect(event.data).toHaveLength(1)
      expect(event.data[0].id).toBe('1')
      expect(event.data[0].market.baseAsset.logoURI).toBe(BTC_LOGO)
      p.close()
    })

    it('emits the exact ids above 2^53 that the REST mappers produce', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const fillListener = vi.fn()
      const orderListener = vi.fn()
      inject(p, `fills:${TEST_ADDR}`, fillListener)
      inject(p, `orderUpdates:${TEST_ADDR}`, orderListener)

      // The wire carries the exact numeric twin; `JSON.parse` rounds it.
      const toWire = (frame: unknown): string =>
        JSON.stringify(frame).replaceAll(
          String(UNSAFE_ORDER_ID_PARSED),
          UNSAFE_ORDER_ID
        )
      const tradeFrame = toWire({
        type: 'update/account_all_trades',
        channel: `account_all_trades:${ACCOUNT_IDX}`,
        trades: {
          '0': [
            {
              ...RAW_TRADE,
              trade_id: UNSAFE_ORDER_ID_PARSED,
              trade_id_str: UNSAFE_ORDER_ID,
              bid_id: UNSAFE_ORDER_ID_PARSED,
              bid_id_str: UNSAFE_ORDER_ID,
            },
          ],
        },
      })
      const orderFrame = toWire({
        type: 'update/account_all_orders',
        channel: `account_all_orders:${ACCOUNT_IDX}`,
        orders: {
          '0': [
            {
              ...RAW_ORDER,
              order_index: UNSAFE_ORDER_ID_PARSED,
              order_id: UNSAFE_ORDER_ID,
              client_order_index: UNSAFE_ORDER_ID_PARSED,
              client_order_id: UNSAFE_ORDER_ID,
            },
          ],
        },
      })
      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(tradeFrame)
      internals.handleMessage(orderFrame)

      const [fill] = fillListener.mock.calls[0][0].data
      expect(fill.id).toBe(UNSAFE_ORDER_ID)
      expect(fill.orderId).toBe(UNSAFE_ORDER_ID)
      expect(fill).toEqual(
        mapFill(JSON.parse(tradeFrame).trades['0'][0], ACCOUNT_IDX, fill.market)
      )
      const [order] = orderListener.mock.calls[0][0].data.orders
      expect(order.orderId).toBe(UNSAFE_ORDER_ID)
      expect(order.clientOrderId).toBe(UNSAFE_ORDER_ID)
      expect(order).toEqual(
        mapOrder(JSON.parse(orderFrame).orders['0'][0], order.market)
      )
      p.close()
    })

    it('emits fills with empty array on initial subscribed snapshot (trades: [])', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `fills:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_trades',
          channel: `account_all_trades:${ACCOUNT_IDX}`,
          trades: [],
          total_volume: 0,
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data).toHaveLength(0)
      p.close()
    })

    it('emits positions when positions arrive as { marketIndex: Position } object', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '0': { ...RAW_POSITION, initial_margin_fraction: '6.67' },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('positions')
      expect(event.data).toHaveLength(1)
      expect(event.data[0].entryPrice).toBe('50000')
      expect(event.data[0].leverage).toBe('15')
      expect(event.data[0].initialMarginFractionBps).toBe('667')
      p.close()
    })

    it('skips a position row with an invalid size and keeps the rest', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '0': RAW_POSITION,
            '1': {
              ...RAW_POSITION,
              market_id: 1,
              symbol: 'ETH',
              position: 'ws-bad-size',
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0].market.id).toBe('0')
      expect(warn).toHaveBeenCalledWith(
        expect.stringContaining(
          "[lighter] skipping position row on market '1': `position` is not a valid decimal: 'ws-bad-size'"
        )
      )
      warn.mockRestore()
      p.close()
    })

    it('defaults accruedFunding to "0" when the frame omits total_funding_paid_out', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      const { total_funding_paid_out, ...positionWithoutFunding } = RAW_POSITION
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': positionWithoutFunding },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0].accruedFunding).toBe('0')
      p.close()
    })

    it('leaves liquidationPrice absent when the frame sends liquidation_price "0"', async () => {
      const { p, internals } = connectedProvider(
        new LighterWsProvider(
          'ws://127.0.0.1:1',
          'lighter',
          { resolveAuthToken: async () => 'token' },
          freshClient()
        )
      )
      const listener = vi.fn()
      await p.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        listener
      )

      internals.handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': { ...RAW_POSITION, liquidation_price: '0' } },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data).toHaveLength(1)
      expect(event.data[0]).not.toHaveProperty('liquidationPrice')
      p.close()
    })

    it('emits positionValue and the calculated fields on a positions frame', async () => {
      const { p, internals } = connectedProvider(
        new LighterWsProvider(
          'ws://127.0.0.1:1',
          'lighter',
          { resolveAuthToken: async () => 'token' },
          freshClient()
        )
      )
      const listener = vi.fn()
      await p.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        listener
      )

      internals.handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': { ...RAW_POSITION, unrealized_pnl: '125' } },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data[0]).toMatchObject({
        markPrice: '50000',
        marginUsed: '2500',
        positionValue: '50000',
        returnOnEquity: '5',
        effectiveLeverage: '20',
        liquidationDistance: '20',
      })
      p.close()
    })

    it('keeps a close observable: a zero-size update removes the market from the emitted snapshot', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '0': RAW_POSITION,
            '1': { ...RAW_POSITION, market_id: 1, symbol: 'ETH' },
          },
        })
      )
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '0': { ...RAW_POSITION, position: '0', position_value: '0' },
          },
        })
      )

      expect(listener).toHaveBeenCalledTimes(2)
      const snapshot = listener.mock.calls[1][0]
      expect(snapshot.data).toHaveLength(1)
      expect(snapshot.data[0].market.id).toBe('1')
      p.close()
    })

    it('merges partial updates into the snapshot instead of emitting them bare', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': RAW_POSITION },
        })
      )
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '1': { ...RAW_POSITION, market_id: 1, symbol: 'ETH' },
          },
        })
      )

      expect(listener).toHaveBeenCalledTimes(2)
      const snapshot = listener.mock.calls[1][0]
      expect(snapshot.data.map((pos: any) => pos.market.id).sort()).toEqual([
        '0',
        '1',
      ])
      p.close()
    })

    it('reseeds positions state from a fresh subscribed snapshot', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const listener = vi.fn()
      inject(p, `positions:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': RAW_POSITION },
        })
      )
      // Reconnect resubscription: the new snapshot replaces prior state, so a
      // market that closed while disconnected does not linger.
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: {
            '1': { ...RAW_POSITION, market_id: 1, symbol: 'ETH' },
          },
        })
      )

      expect(listener).toHaveBeenCalledTimes(2)
      const snapshot = listener.mock.calls[1][0]
      expect(snapshot.data).toHaveLength(1)
      expect(snapshot.data[0].market.id).toBe('1')
      p.close()
    })

    it('ignores auth channel messages whose account index is not cached', () => {
      const p = makeProvider()
      // Intentionally do NOT populate accountIndexCache.
      const listener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, listener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: 'account_all_orders:999',
          orders: { '0': [RAW_ORDER] },
        })
      )

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })
  })

  describe('resubscribe error isolation', () => {
    /**
     * Drive the base's replay loop with two active auth subs where the first
     * channel's auth fetch rejects. The second must still be sent and the
     * rejection must be caught (no unhandled promise rejection escaping the
     * open handler).
     */
    it('resubscribes remaining channels when one channel auth fetch rejects, and surfaces the failure', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const failingAddr = TEST_ADDR
      const okAddr = '0x1111111111111111111111111111111111111111'
      const provider = new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {
        resolveAuthToken: async (address) => {
          if (address.toLowerCase() === failingAddr.toLowerCase()) {
            throw new Error('RO token revoked')
          }
          return 'token'
        },
      })
      const send = vi.fn()
      ;(provider as any).rws.send = send
      // Socket is down, so registerSub records without sending.
      await (provider as any).registerSub('account_all_orders/42', {
        channel: 'account_all_orders/42',
        address: failingAddr,
        needsAuth: true,
      })
      await (provider as any).registerSub('account_all_orders/7', {
        channel: 'account_all_orders/7',
        address: okAddr,
        needsAuth: true,
      })

      await expect((provider as any).replaySubs()).resolves.toBeUndefined()

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: 'account_all_orders/7',
          auth: 'token',
        })
      )
      expect(send).not.toHaveBeenCalledWith(
        expect.stringContaining('account_all_orders/42')
      )
      expect(errSpy).toHaveBeenCalledWith(
        expect.stringContaining('account_all_orders/42'),
        expect.any(Error)
      )
      errSpy.mockRestore()
      provider.close()
    })

    it('does not double-subscribe when subscribing before the socket opens', async () => {
      const provider = makeProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      const send = vi.fn()
      ;(provider as any).rws.send = send
      // Socket is still connecting (real rws getStatus stays 'reconnecting').

      await provider.subscribe(
        { channel: 'marketsContext', dex: 'lighter' },
        vi.fn()
      )

      // Nothing sent inline while disconnected — the open replay is the sole sender.
      expect(send).not.toHaveBeenCalled()

      await (provider as any).replaySubs()

      // `marketsContext` fans out to perp + spot stats channels.
      expect(send).toHaveBeenCalledTimes(2)
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'market_stats/all' })
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'spot_market_stats/all' })
      )
      provider.close()
    })
  })

  describe('handleMessage — failure isolation', () => {
    it('logs and skips a frame that is not valid JSON', () => {
      const p = makeProvider()
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})

      ;(p as any).handleMessage('not valid json{{{')

      expect(warnSpy).toHaveBeenCalledOnce()
      warnSpy.mockRestore()
      p.close()
    })

    it('logs and skips a structurally-invalid frame before it reaches the handler', () => {
      const p = makeProvider()
      const listener = vi.fn()
      inject(p, 'orderbook:5', listener)
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      // order_book frame missing the required `order_book` payload.
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/order_book',
          channel: 'order_book:5',
        })
      )

      expect(listener).not.toHaveBeenCalled()
      expect(warnSpy).toHaveBeenCalledOnce()
      expect(errorSpy).not.toHaveBeenCalled()
      warnSpy.mockRestore()
      errorSpy.mockRestore()
      p.close()
    })

    it('logs a throwing handler instead of swallowing it, and keeps handling later frames', async () => {
      const p = makeProvider()
      await seedAccountAndMarkets(p)
      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {})

      const throwingListener = vi.fn(() => {
        throw new Error('subscriber blew up')
      })
      inject(p, `fills:${TEST_ADDR}`, throwingListener)

      const goodListener = vi.fn()
      inject(p, `orderUpdates:${TEST_ADDR}`, goodListener)

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_trades',
          channel: `account_all_trades:${ACCOUNT_IDX}`,
          trades: { '0': [RAW_TRADE] },
        })
      )

      // The bad frame surfaced via the error log rather than vanishing.
      expect(throwingListener).toHaveBeenCalledOnce()
      expect(errorSpy).toHaveBeenCalledOnce()

      // A subsequent good frame on another channel is still delivered.
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/account_all_orders',
          channel: `account_all_orders:${ACCOUNT_IDX}`,
          orders: { '0': [RAW_ORDER] },
        })
      )

      expect(goodListener).toHaveBeenCalledOnce()
      errorSpy.mockRestore()
      p.close()
    })
  })

  describe('keepalive framing', () => {
    beforeEach(() => {
      vi.useFakeTimers()
    })

    afterEach(() => {
      vi.useRealTimers()
    })

    it('sends exactly one Lighter-native keepalive per interval and never a method-framed ping', () => {
      const provider = makeProvider()
      const rws = (provider as any).rws
      const send = vi.fn()
      ;(rws as any).socket = {
        readyState: 1,
        retryCount: 0,
        send,
        close: vi.fn(),
        reconnect: vi.fn(),
      }
      ;(rws as any).handleOpen()
      send.mockClear()

      vi.advanceTimersByTime(30_000)

      expect(send).toHaveBeenCalledTimes(1)
      expect(send).toHaveBeenCalledWith(JSON.stringify({ type: 'ping' }))
      expect(
        send.mock.calls.some(([frame]) =>
          String(frame).includes('"method":"ping"')
        )
      ).toBe(false)
      provider.close()
    })
  })

  describe('markets fetch coupling', () => {
    const makeFetchingProvider = () =>
      new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {}, freshClient())

    it('subscribes to marketsContext even when the /markets fetch fails', async () => {
      marketsFetchMock.mockReset()
      marketsFetchMock.mockResolvedValue(marketsFailureResponse())
      const provider = makeFetchingProvider()
      // Stub the socket as open so subscribe sends inline without a real connection.
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      const listener = vi.fn()
      const unsubscribe = await provider.subscribe(
        { channel: 'marketsContext', dex: 'lighter' },
        listener
      )

      expect(typeof unsubscribe).toBe('function')
      expect(marketsFetchMock).not.toHaveBeenCalled()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'market_stats/all' })
      )
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'spot_market_stats/all' })
      )

      vi.useFakeTimers()
      try {
        // Perp context (keyed by String(market_id)) carries oracle/mark/mid.
        ;(provider as any).handleMessage(
          JSON.stringify({
            type: 'update/market_stats',
            market_stats: {
              '0': {
                market_id: 0,
                index_price: '49998',
                mark_price: '50000',
                mid_price: '50001',
                open_interest: '12.5',
                last_trade_price: '50002',
                current_funding_rate: '0.0012',
                funding_rate: '0.0001',
                funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
                daily_base_token_volume: 10,
                daily_quote_token_volume: 500000,
                daily_price_change: 1.2,
              },
            },
          })
        )
        expect(listener).toHaveBeenCalledOnce()
        const perpEvent = listener.mock.calls[0][0]
        expect(perpEvent.channel).toBe('marketsContext')
        expect(perpEvent.data['0']).toMatchObject({
          provider: 'lighter',
          marketId: '0',
          midPrice: '50001',
          markPrice: '50000',
          oraclePrice: '49998',
          priceChange24h: '1.2',
          openInterest: '12.5',
          funding: {
            rate: '0.000012',
            nextFundingTime: NEXT_FUNDING_PAYMENT_TIME,
          },
        })

        // Spot ticks arrive on the spot channel and merge into the same
        // `marketsContext` emit; spot carries oracle + mid, mark folds to mid.
        // The tick lands inside the delivery gap, so it waits for the gap end.
        ;(provider as any).handleMessage(
          JSON.stringify({
            type: 'update/spot_market_stats',
            spot_market_stats: {
              '2048': {
                market_id: 2048,
                symbol: 'LIT/USDC',
                index_price: '1814.00',
                mid_price: '1814.34',
                best_ask_price: '1814.40',
                best_bid_price: '1814.28',
                last_trade_price: '1814.34',
                daily_base_token_volume: 100,
                daily_quote_token_volume: 200,
                daily_price_low: 1800,
                daily_price_high: 1820,
                daily_price_change: 0.5,
              },
            },
          })
        )
        expect(listener).toHaveBeenCalledOnce()
        vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS)
        expect(listener).toHaveBeenCalledTimes(2)
        const spotEvent = listener.mock.calls[1][0]
        expect(Object.keys(spotEvent.data).sort()).toEqual(['0', '2048'])
        expect(spotEvent.data['2048']).toMatchObject({
          provider: 'lighter',
          marketId: '2048',
          midPrice: '1814.34',
          markPrice: '1814.34',
          oraclePrice: '1814.00',
          priceChange24h: '0.5',
        })
      } finally {
        vi.useRealTimers()
      }
      provider.close()
    })

    it('delivers one marketsContext event per gap and the newest frame when the gap ends', async () => {
      const provider = makeFetchingProvider()
      const internals = provider as unknown as {
        rws: {
          ready: () => Promise<void>
          getStatus: () => string
          send: (payload: string) => void
        }
        handleMessage: (raw: string) => void
      }
      internals.rws.ready = vi.fn().mockResolvedValue(undefined)
      internals.rws.getStatus = () => 'connected'
      internals.rws.send = vi.fn()
      const statsFrame = (midPrice: string) =>
        JSON.stringify({
          type: 'update/market_stats',
          market_stats: {
            '0': {
              market_id: 0,
              index_price: '49998',
              mark_price: '50000',
              mid_price: midPrice,
              open_interest: '12.5',
              last_trade_price: '50002',
              current_funding_rate: '0.0012',
              funding_rate: '0.0001',
              funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
              daily_base_token_volume: 10,
              daily_quote_token_volume: 500000,
              daily_price_change: 1.2,
            },
          },
        })
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'marketsContext', dex: 'lighter' },
        listener
      )

      vi.useFakeTimers()
      try {
        internals.handleMessage(statsFrame('50001'))
        expect(listener).toHaveBeenCalledTimes(1)

        internals.handleMessage(statsFrame('50002'))
        internals.handleMessage(statsFrame('50003'))
        vi.advanceTimersByTime(WS_MARKETS_CONTEXT_INTERVAL_MS - 1)
        expect(listener).toHaveBeenCalledTimes(1)

        vi.advanceTimersByTime(1)
        expect(listener).toHaveBeenCalledTimes(2)
        expect(listener.mock.calls[1][0].data['0'].midPrice).toBe('50003')
      } finally {
        vi.useRealTimers()
      }
      provider.close()
    })

    it('keeps every market in the all-markets frame when one record omits its daily figures', async () => {
      const provider = makeFetchingProvider()
      // The suite installs no socket double, so the spec holds the open
      // socket and the frame callback through their declared shapes.
      const internals = provider as unknown as {
        rws: {
          ready: () => Promise<void>
          getStatus: () => string
          send: (payload: string) => void
        }
        handleMessage: (raw: string) => void
      }
      internals.rws.ready = vi.fn().mockResolvedValue(undefined)
      internals.rws.getStatus = () => 'connected'
      internals.rws.send = vi.fn()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'marketsContext', dex: 'lighter' },
        listener
      )

      // A market listed inside the last 24h: the venue sends `null` for both
      // daily figures while every other market carries them.
      internals.handleMessage(
        JSON.stringify({
          type: 'update/market_stats',
          market_stats: {
            '0': {
              market_id: 0,
              index_price: '1.49',
              mark_price: '1.5',
              mid_price: '1.51',
              open_interest: '0',
              last_trade_price: '1.5',
              current_funding_rate: '0.0012',
              funding_rate: '0.0001',
              funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
              daily_base_token_volume: 0,
              daily_quote_token_volume: null,
              daily_price_change: null,
            },
            '1': {
              market_id: 1,
              index_price: '49998',
              mark_price: '50000',
              mid_price: '50001',
              open_interest: '12.5',
              last_trade_price: '50002',
              current_funding_rate: '0.0012',
              funding_rate: '0.0001',
              funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
              daily_base_token_volume: 10,
              daily_quote_token_volume: 500000,
              daily_price_change: 1.2,
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const { data } = listener.mock.calls[0][0]
      expect(Object.keys(data).sort()).toEqual(['0', '1'])
      expect(data['0'].markPrice).toBe('1.5')
      expect(data['0'].priceChange24h).toBeUndefined()
      expect(data['0'].volume24h).toBeUndefined()
      expect(data['1'].priceChange24h).toBe('1.2')
      expect(data['1'].volume24h).toBe('500000')
      provider.close()
    })

    it('subscribes to one perp marketContext channel and emits a single context', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'lighter', marketId: '0' },
        listener
      )

      expect(marketsFetchMock).toHaveBeenCalledOnce()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'market_stats/0' })
      )

      ;(provider as any).handleMessage(
        JSON.stringify({
          type: 'update/market_stats',
          channel: 'market_stats/0',
          market_stats: {
            market_id: 0,
            index_price: '49998',
            mark_price: '50000',
            mid_price: '50001',
            open_interest: '12.5',
            last_trade_price: '50002',
            current_funding_rate: '0.0012',
            funding_rate: '0.0001',
            funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
            daily_base_token_volume: 10,
            daily_quote_token_volume: 500000,
            daily_price_change: 1.2,
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0]).toMatchObject({
        channel: 'marketContext',
        data: {
          provider: 'lighter',
          marketId: '0',
          midPrice: '50001',
          markPrice: '50000',
          oraclePrice: '49998',
          volume24h: '500000',
          funding: {
            rate: '0.000012',
            nextFundingTime: NEXT_FUNDING_PAYMENT_TIME,
          },
        },
      })
      provider.close()
    })

    it('subscribes to one spot marketContext channel and emits a single context', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send
      const listener = vi.fn()

      await provider.subscribe(
        { channel: 'marketContext', dex: 'lighter', marketId: '2048' },
        listener
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'spot_market_stats/2048' })
      )

      ;(provider as any).handleMessage(
        JSON.stringify({
          type: 'update/spot_market_stats',
          channel: 'spot_market_stats/2048',
          spot_market_stats: {
            market_id: 2048,
            symbol: 'LIT/USDC',
            index_price: '1814.00',
            mid_price: '1814.34',
            best_ask_price: '1814.40',
            best_bid_price: '1814.28',
            last_trade_price: '1814.34',
            daily_base_token_volume: 100,
            daily_quote_token_volume: 200,
            daily_price_low: 1800,
            daily_price_high: 1820,
            daily_price_change: 0.5,
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0]).toMatchObject({
        channel: 'marketContext',
        data: {
          provider: 'lighter',
          marketId: '2048',
          midPrice: '1814.34',
          markPrice: '1814.34',
          oraclePrice: '1814.00',
          volume24h: '200',
          priceChange24h: '0.5',
        },
      })
      expect(listener.mock.calls[0][0].data.funding).toBeUndefined()
      expect(listener.mock.calls[0][0].data.openInterest).toBeUndefined()
      provider.close()
    })

    it.each([
      LIGHTER_PROVIDER_KEY,
      LIGHTER_RH_PROVIDER_KEY,
    ])('stamps the %s provider key on marketsContext and marketContext emits', (providerKey) => {
      const { p, internals } = connectedProvider(
        new LighterWsProvider(
          'ws://127.0.0.1:1',
          providerKey,
          {},
          freshClient()
        )
      )
      const allListener = vi.fn()
      const oneListener = vi.fn()
      inject(p, 'marketsContext', allListener)
      inject(p, 'marketContext:0', oneListener)
      const stats = {
        market_id: 0,
        index_price: '49998',
        mark_price: '50000',
        mid_price: '50001',
        open_interest: '12.5',
        last_trade_price: '50002',
        current_funding_rate: '0.0012',
        funding_rate: '0.0001',
        funding_timestamp: LAST_FUNDING_PAYMENT_TIME,
        daily_base_token_volume: 10,
        daily_quote_token_volume: 500000,
        daily_price_change: 1.2,
      }

      internals.handleMessage(
        JSON.stringify({
          type: 'update/market_stats',
          market_stats: { '0': stats },
        })
      )
      internals.handleMessage(
        JSON.stringify({
          type: 'update/market_stats',
          channel: 'market_stats/0',
          market_stats: stats,
        })
      )

      expect(allListener.mock.calls[0][0].data['0'].provider).toBe(providerKey)
      expect(oneListener.mock.calls[0][0].data.provider).toBe(providerKey)
      p.close()
    })

    it('routes a perps market with a high market id to the perps stats channel', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'marketContext', dex: 'lighter', marketId: '4095' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'market_stats/4095' })
      )
      provider.close()
    })

    it('routes a spot market with a neighbouring market id to the spot stats channel', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'marketContext', dex: 'lighter', marketId: '4096' },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'spot_market_stats/4096' })
      )
      provider.close()
    })

    it('rejects a marketContext subscription for a market the registry does not hold', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      ;(provider as any).rws.send = vi.fn()

      await expect(
        provider.subscribe(
          { channel: 'marketContext', dex: 'lighter', marketId: '9999' },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.MarketNotFound,
        message: expect.stringContaining("'9999'"),
      })
      provider.close()
    })

    it('rejects a marketContext subscription when no client bound a market registry', async () => {
      const provider = new LighterWsProvider('ws://127.0.0.1:1', 'lighter')
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      ;(provider as any).rws.send = vi.fn()

      await expect(
        provider.subscribe(
          { channel: 'marketContext', dex: 'lighter', marketId: '0' },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.MarketNotFound,
        message: expect.stringContaining("'0'"),
      })
      provider.close()
    })

    it('subscribes to orderbook even when the /markets fetch fails', async () => {
      marketsFetchMock.mockReset()
      marketsFetchMock.mockResolvedValue(marketsFailureResponse())
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      const unsubscribe = await provider.subscribe(
        { channel: 'orderbook', dex: 'lighter', marketId: '5' },
        vi.fn()
      )

      expect(typeof unsubscribe).toBe('function')
      expect(marketsFetchMock).not.toHaveBeenCalled()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'order_book/5' })
      )
      provider.close()
    })

    it('ignores the orderbook priceStep hint — Lighter streams the full book', async () => {
      const provider = makeFetchingProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        {
          channel: 'orderbook',
          dex: 'lighter',
          marketId: '5',
          depth: 30,
          priceStep: 10,
        },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({ type: 'subscribe', channel: 'order_book/5' })
      )
      provider.close()
    })

    it('retries the markets fetch on the next subscribe after a transient failure', async () => {
      marketsFetchMock.mockReset()
      marketsFetchMock
        .mockResolvedValueOnce(marketsFailureResponse())
        .mockResolvedValue({ markets: LIGHTER_MARKETS })
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'token' },
        freshClient()
      )
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.send = vi.fn()
      vi.spyOn(provider as any, 'resolveAccountIndex').mockResolvedValue(
        ACCOUNT_IDX
      )

      await expect(
        provider.subscribe(
          { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow('markets fetch failed')

      // Connectivity restored — the next subscribe must refetch and succeed.
      await provider.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(marketsFetchMock).toHaveBeenCalledTimes(2)
      expect((provider as any).registry.get('0')?.baseAsset.displaySymbol).toBe(
        'BTC'
      )
      provider.close()
    })

    it('fails the subscribe at once on a 405 and recovers the account-index lookup on the next subscribe', async () => {
      const accountFetch = vi
        .fn()
        .mockResolvedValueOnce(
          new Response('blocked', {
            status: 405,
            headers: { 'Retry-After': '0' },
          })
        )
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify({ code: 200, accounts: [{ index: ACCOUNT_IDX }] }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          )
        )
      vi.stubGlobal('fetch', accountFetch)
      try {
        const provider = new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {
          resolveAuthToken: async () => 'token',
        })
        ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
        ;(provider as any).rws.getStatus = () => 'connected'
        const send = vi.fn()
        ;(provider as any).rws.send = send

        await expect(
          provider.subscribe(
            { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
            vi.fn()
          )
        ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })
        expect(accountFetch).toHaveBeenCalledTimes(1)

        await provider.subscribe(
          { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )

        expect(accountFetch).toHaveBeenCalledTimes(2)
        expect((provider as any).accountIndexCache.get(TEST_ADDR)).toBe(
          ACCOUNT_IDX
        )
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({
            type: 'subscribe',
            channel: `account_all_positions/${ACCOUNT_IDX}`,
          })
        )
        provider.close()
      } finally {
        vi.unstubAllGlobals()
      }
    })

    it('retries the account-index fetch on the next subscribe after a transient failure', async () => {
      const provider = new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {
        resolveAuthToken: async () => 'token',
      })
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.send = vi.fn()
      const fetchSpy = vi
        .spyOn(provider as any, 'fetchAccountIndex')
        .mockRejectedValueOnce(new Error('account route 500'))
        .mockResolvedValue(ACCOUNT_IDX)

      await expect(
        provider.subscribe(
          { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow('account route 500')

      await provider.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(fetchSpy).toHaveBeenCalledTimes(2)
      expect((provider as any).accountIndexCache.get(TEST_ADDR)).toBe(
        ACCOUNT_IDX
      )
      provider.close()
    })

    it('still syncs the market registry for account channels (positions)', async () => {
      const provider = new LighterWsProvider(
        'ws://127.0.0.1:1',
        'lighter',
        { resolveAuthToken: async () => 'token' },
        freshClient()
      )
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.send = vi.fn()
      // Skip the live /api/v1/account resolution.
      ;(provider as any).accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)
      vi.spyOn(provider as any, 'resolveAccountIndex').mockResolvedValue(
        ACCOUNT_IDX
      )

      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'positions', dex: 'lighter', address: TEST_ADDR },
        listener
      )

      expect(marketsFetchMock).toHaveBeenCalledOnce()
      expect((provider as any).registry.get('0')?.baseAsset.displaySymbol).toBe(
        'BTC'
      )

      ;(provider as any).handleMessage(
        JSON.stringify({
          type: 'subscribed/account_all_positions',
          channel: `account_all_positions:${ACCOUNT_IDX}`,
          positions: { '0': RAW_POSITION },
        })
      )
      const event = listener.mock.calls[0][0]
      expect(event.data[0].market.baseAsset.displaySymbol).toBe('BTC')
      provider.close()
    })
  })

  const sendAccountAll = (
    p: LighterWsProvider,
    type: `${'subscribed' | 'update'}/${'account_all' | 'account_all_assets'}`,
    assets: Record<string, { asset_id: number; balance: string }> | null
  ) => {
    ;(p as unknown as LighterWsProviderInternals).handleMessage(
      JSON.stringify({
        type,
        channel: `${type.split('/')[1]}:${ACCOUNT_IDX}`,
        assets:
          assets &&
          Object.fromEntries(
            Object.entries(assets).map(([key, a]) => [
              key,
              { symbol: key, locked_balance: '0', ...a },
            ])
          ),
      })
    )
  }

  const sendUserStats = (p: LighterWsProvider, portfolioValue: string) => {
    ;(p as unknown as LighterWsProviderInternals).handleMessage(
      JSON.stringify({
        type: 'update/user_stats',
        channel: `user_stats:${ACCOUNT_IDX}`,
        stats: {
          collateral: portfolioValue,
          portfolio_value: portfolioValue,
          available_balance: portfolioValue,
        },
      })
    )
  }

  describe('accountSummary via user_stats', () => {
    it('maps the free cross collateral, not the account-wide withdrawable', () => {
      const p = makeProvider()
      seedAccount(p)
      const listener = vi.fn()
      inject(p, `accountSummary:${TEST_ADDR}`, listener)
      sendAccountAll(p, 'subscribed/account_all', {})

      // Live capture of an account with an isolated BTC position: the
      // top-level available_balance (5.50) includes the position's excess
      // margin; only cross_stats carries the tradable figure (1.51).
      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/user_stats',
          channel: `user_stats:${ACCOUNT_IDX}`,
          stats: {
            collateral: '11.686533',
            portfolio_value: '11.677736',
            available_balance: '5.502356',
            cross_stats: {
              collateral: '1.506802',
              portfolio_value: '1.506802',
              available_balance: '1.506802',
            },
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.channel).toBe('accountSummary')
      expect(event.data.portfolioValue).toBe('11.677736')
      expect(event.data.availableMargin).toBe('1.506802')
      // marginUsed = collateral − free cross (≈ the isolated allocation);
      // unrealizedPnl = portfolio − collateral. Exact decimal arithmetic:
      // the emitted strings carry no float artifacts.
      expect(event.data.marginUsed).toBe('10.179731')
      expect(event.data.unrealizedPnl).toBe('-0.008797')
      p.close()
    })

    it('renders values below 1e-7 as plain decimals', () => {
      const p = makeProvider()
      seedAccount(p)
      const listener = vi.fn()
      inject(p, `accountSummary:${TEST_ADDR}`, listener)
      sendAccountAll(p, 'subscribed/account_all', {})

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/user_stats',
          channel: `user_stats:${ACCOUNT_IDX}`,
          stats: {
            collateral: '0.00000001',
            portfolio_value: '0.00000003',
            available_balance: '0.00000002',
            cross_stats: {
              collateral: '0.00000001',
              portfolio_value: '0.00000003',
              available_balance: '0.00000002',
            },
          },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.portfolioValue).toBe('0.00000003')
      expect(event.data.availableMargin).toBe('0.00000002')
      expect(event.data.marginUsed).toBe('0.00000001')
      expect(event.data.unrealizedPnl).toBe('0.00000002')
      p.close()
    })

    it.each([
      ['positive', '1600', '1100', '800', '100'],
      ['negative', '1400', '900', '600', '-100'],
    ])('keeps %s cross PnL out of margin used', (_direction, portfolioValue, crossPortfolio, crossAvailable, pnl) => {
      const p = makeProvider()
      const internals = p as unknown as LighterWsProviderInternals
      seedAccount(p)
      const listener = vi.fn()
      inject(p, `accountSummary:${TEST_ADDR}`, listener)
      sendAccountAll(p, 'subscribed/account_all', {})

      internals.handleMessage(
        JSON.stringify({
          type: 'update/user_stats',
          channel: `user_stats:${ACCOUNT_IDX}`,
          stats: {
            collateral: '1500',
            portfolio_value: portfolioValue,
            available_balance: '9999',
            cross_stats: {
              collateral: '1000',
              portfolio_value: crossPortfolio,
              available_balance: crossAvailable,
            },
          },
        })
      )

      const event = listener.mock.calls[0][0]
      expect(event.data.availableMargin).toBe(crossAvailable)
      // Cross margin = cross portfolio − cross available = 300;
      // isolated allocation = total collateral − cross collateral = 500.
      expect(event.data.marginUsed).toBe('800')
      expect(event.data.unrealizedPnl).toBe(pnl)
      p.close()
    })

    it('keeps the last summary and warns when current cross_stats is malformed', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const p = makeProvider()
      seedAccount(p)
      const listener = vi.fn()
      inject(p, `accountSummary:${TEST_ADDR}`, listener)
      sendAccountAll(p, 'subscribed/account_all', {})
      const stats = (crossAvailable: string) =>
        JSON.stringify({
          type: 'update/user_stats',
          channel: `user_stats:${ACCOUNT_IDX}`,
          stats: {
            collateral: '1500',
            portfolio_value: '1600',
            available_balance: '9999',
            cross_stats: {
              collateral: '1000',
              portfolio_value: '1100',
              available_balance: crossAvailable,
            },
          },
        })

      const internals = p as unknown as LighterWsProviderInternals
      internals.handleMessage(stats('800'))
      expect(() =>
        internals.handleMessage(stats('not-a-decimal'))
      ).not.toThrow()

      expect(listener).toHaveBeenCalledOnce()
      expect(listener.mock.calls[0][0].data.availableMargin).toBe('800')
      expect(warn).toHaveBeenCalledWith(
        '[perps-sdk] unknownToDecimalString failed',
        expect.objectContaining({
          message: expect.stringContaining('cross_stats.available_balance'),
        })
      )
      warn.mockRestore()
      p.close()
    })

    it('falls back to the account-wide identities without cross_stats', () => {
      const p = makeProvider()
      seedAccount(p)
      const listener = vi.fn()
      inject(p, `accountSummary:${TEST_ADDR}`, listener)
      sendAccountAll(p, 'subscribed/account_all', {})

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/user_stats',
          channel: `user_stats:${ACCOUNT_IDX}`,
          stats: {
            collateral: '25.777769',
            portfolio_value: '35.072119',
            available_balance: '11.056250',
          },
        })
      )

      expect(listener).toHaveBeenCalledOnce()
      const event = listener.mock.calls[0][0]
      expect(event.data.portfolioValue).toBe('35.072119')
      expect(event.data.availableMargin).toBe('11.056250')
      // marginUsed = portfolio - available; unrealizedPnl = portfolio - collateral
      expect(event.data.marginUsed).toBe('24.015869')
      expect(event.data.unrealizedPnl).toBe('9.29435')
      p.close()
    })

    it('drops frames without parseable figures', () => {
      const p = makeProvider()
      seedAccount(p)
      const listener = vi.fn()
      inject(p, `accountSummary:${TEST_ADDR}`, listener)
      sendAccountAll(p, 'subscribed/account_all', {})

      ;(p as any).handleMessage(
        JSON.stringify({
          type: 'update/user_stats',
          channel: `user_stats:${ACCOUNT_IDX}`,
          stats: {},
        })
      )

      expect(listener).not.toHaveBeenCalled()
      p.close()
    })

    it('subscribes user_stats without an auth token', async () => {
      const provider = makeProvider()
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      const send = vi.fn()
      ;(provider as any).rws.send = send
      ;(provider as any).accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)

      await provider.subscribe(
        { channel: 'accountSummary', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `user_stats/${ACCOUNT_IDX}`,
        })
      )
      provider.close()
    })

    describe('spot route', () => {
      const USDC = 3
      const LIT = 2048

      const sendSpotMid = (
        p: LighterWsProvider,
        marketId: number,
        symbol: string,
        mid: string
      ) => {
        ;(p as unknown as LighterWsProviderInternals).handleMessage(
          JSON.stringify({
            type: 'update/spot_market_stats',
            spot_market_stats: {
              [String(marketId)]: {
                market_id: marketId,
                symbol,
                index_price: mid,
                mid_price: mid,
                last_trade_price: mid,
                daily_base_token_volume: 0,
                daily_quote_token_volume: 0,
                daily_price_low: 0,
                daily_price_high: 0,
                daily_price_change: 0,
              },
            },
          })
        )
      }
      const sendLitMid = (p: LighterWsProvider, mid: string) =>
        sendSpotMid(p, LIT, 'LIT/USDC', mid)

      const accountSummarySub = {
        channel: 'accountSummary',
        dex: 'lighter',
        address: TEST_ADDR,
      } as const

      const portfolioValues = (listener: ReturnType<typeof vi.fn>) =>
        listener.mock.calls.map(([event]) => event.data.portfolioValue)

      it('emits nothing before the first account_all snapshot', async () => {
        const p = makeProvider()
        await seedAccountAndMarkets(p)
        const listener = vi.fn()
        inject(p, `accountSummary:${TEST_ADDR}`, listener)

        sendUserStats(p, '100')
        expect(listener).not.toHaveBeenCalled()

        sendAccountAll(p, 'subscribed/account_all', {
          [USDC]: { asset_id: USDC, balance: '10' },
        })
        expect(portfolioValues(listener)).toEqual(['110'])
        p.close()
      })

      it('drops an account_all update that arrives before the snapshot', async () => {
        const p = makeProvider()
        await seedAccountAndMarkets(p)
        const listener = vi.fn()
        inject(p, `accountSummary:${TEST_ADDR}`, listener)

        sendUserStats(p, '100')
        sendAccountAll(p, 'update/account_all', {
          [USDC]: { asset_id: USDC, balance: '10' },
        })
        expect(listener).not.toHaveBeenCalled()
        p.close()
      })

      it('upserts the changed assets of an update and ignores a null update', async () => {
        const p = makeProvider()
        await seedAccountAndMarkets(p)
        const listener = vi.fn()
        inject(p, `accountSummary:${TEST_ADDR}`, listener)

        sendUserStats(p, '100')
        sendAccountAll(p, 'subscribed/account_all', {
          [USDC]: { asset_id: USDC, balance: '10' },
          [LIT]: { asset_id: LIT, balance: '2' },
        })
        sendLitMid(p, '1.5')
        sendAccountAll(p, 'update/account_all', null)
        sendAccountAll(p, 'update/account_all', {
          [USDC]: { asset_id: USDC, balance: '25' },
        })

        // LIT has no mark at the snapshot, so it values at 0 there; the null
        // update emits nothing.
        expect(portfolioValues(listener)).toEqual(['110', '128'])
        p.close()
      })

      it('emits on a spot-mark tick that changes portfolioValue and skips the ticks that do not', async () => {
        const { p } = connectedProvider()
        const listener = vi.fn()
        await p.subscribe(accountSummarySub, listener)

        sendUserStats(p, '100')
        sendAccountAll(p, 'subscribed/account_all', {
          [LIT]: { asset_id: LIT, balance: '2' },
        })
        sendLitMid(p, '1.5')
        sendLitMid(p, '1.5')
        sendSpotMid(p, 4096, 'XPL/USDC', '9')

        expect(portfolioValues(listener)).toEqual(['100', '103'])
        p.close()
      })

      it('drops an account_all frame with a non-decimal balance and keeps the stream alive', async () => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
        try {
          const p = makeProvider()
          await seedAccountAndMarkets(p)
          const listener = vi.fn()
          inject(p, `accountSummary:${TEST_ADDR}`, listener)

          sendUserStats(p, '100')
          sendAccountAll(p, 'subscribed/account_all', {
            [USDC]: { asset_id: USDC, balance: '10' },
          })
          sendAccountAll(p, 'update/account_all', {
            [LIT]: { asset_id: LIT, balance: 'not-a-decimal' },
          })
          sendAccountAll(p, 'update/account_all', {
            [USDC]: { asset_id: USDC, balance: '20' },
          })

          expect(errSpy).toHaveBeenCalledOnce()
          expect(portfolioValues(listener)).toEqual(['110', '120'])
          p.close()
        } finally {
          errSpy.mockRestore()
        }
      })

      it('ignores account frames after the subscription is released', async () => {
        const { p, internals } = connectedProvider()
        const listener = vi.fn()
        const unsubscribe = await p.subscribe(accountSummarySub, listener)
        sendUserStats(p, '100')
        sendAccountAll(p, 'subscribed/account_all', {})
        expect(portfolioValues(listener)).toEqual(['100'])

        vi.useFakeTimers()
        try {
          unsubscribe()
          await vi.runAllTimersAsync()
        } finally {
          vi.useRealTimers()
        }
        sendUserStats(p, '200')
        sendAccountAll(p, 'subscribed/account_all', {})

        expect(portfolioValues(listener)).toEqual(['100'])
        expect(internals.accountSummaryInputs.size).toBe(0)
        p.close()
      })

      it('registers no wire sub when the spot-mark subscribe rejects', async () => {
        const { p, internals, send } = connectedProvider()
        send.mockImplementation((data: string) => {
          if (data.includes('market_stats/all')) {
            throw new Error('socket closed')
          }
        })

        await expect(p.subscribe(accountSummarySub, vi.fn())).rejects.toThrow(
          'socket closed'
        )

        expect(send).not.toHaveBeenCalledWith(
          JSON.stringify({
            type: 'subscribe',
            channel: `user_stats/${ACCOUNT_IDX}`,
          })
        )
        expect(internals.wireSubs.size).toBe(0)
        expect(internals.accountSummaryInputs.size).toBe(0)
        p.close()
      })

      it('values the Robinhood settlement asset at 1', async () => {
        const p = new LighterWsProvider(
          LIGHTER_RH_WS_URL,
          LIGHTER_RH_PROVIDER_KEY,
          {},
          freshClient()
        )
        await seedAccountAndMarkets(p)
        const listener = vi.fn()
        inject(p, `accountSummary:${TEST_ADDR}`, listener)
        const usdg =
          LIGHTER_COLLATERAL_ASSETS[LIGHTER_RH_PROVIDER_KEY].assetIndex

        sendUserStats(p, '100')
        sendAccountAll(p, 'subscribed/account_all', {
          [usdg]: { asset_id: usdg, balance: '10' },
        })

        expect(portfolioValues(listener)).toEqual(['110'])
        p.close()
      })

      it('subscribes account_all and the spot marks without an auth token, and releases them on unsubscribe', async () => {
        const provider = makeProvider()
        const internals = provider as unknown as LighterWsProviderInternals
        internals.rws.ready = vi.fn().mockResolvedValue(undefined)
        internals.rws.getStatus = () => 'connected'
        const send = vi.fn()
        internals.rws.send = send
        internals.accountIndexCache.set(TEST_ADDR, ACCOUNT_IDX)

        const unsubscribe = await provider.subscribe(
          { channel: 'accountSummary', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )

        for (const channel of [
          `account_all/${ACCOUNT_IDX}`,
          'market_stats/all',
          'spot_market_stats/all',
        ]) {
          expect(send).toHaveBeenCalledWith(
            JSON.stringify({ type: 'subscribe', channel })
          )
        }

        vi.useFakeTimers()
        try {
          unsubscribe()
          await vi.runAllTimersAsync()
        } finally {
          vi.useRealTimers()
        }
        for (const channel of [
          `user_stats/${ACCOUNT_IDX}`,
          `account_all/${ACCOUNT_IDX}`,
          'market_stats/all',
          'spot_market_stats/all',
        ]) {
          expect(send).toHaveBeenCalledWith(
            JSON.stringify({ type: 'unsubscribe', channel })
          )
        }
        provider.close()
      })

      it('replaces the balances on an account_all_assets snapshot and upserts them on an update', async () => {
        const p = makeProvider()
        await seedAccountAndMarkets(p)
        const listener = vi.fn()
        inject(p, `accountSummary:${TEST_ADDR}`, listener)

        sendUserStats(p, '100')
        sendAccountAll(p, 'update/account_all_assets', {
          [USDC]: { asset_id: USDC, balance: '99' },
        })
        expect(listener).not.toHaveBeenCalled()

        sendAccountAll(p, 'subscribed/account_all_assets', {
          [USDC]: { asset_id: USDC, balance: '10' },
          [LIT]: { asset_id: LIT, balance: '2' },
        })
        sendLitMid(p, '1.5')
        sendAccountAll(p, 'update/account_all_assets', null)
        sendAccountAll(p, 'update/account_all_assets', {
          [USDC]: { asset_id: USDC, balance: '25' },
        })
        sendAccountAll(p, 'subscribed/account_all_assets', {
          [USDC]: { asset_id: USDC, balance: '5' },
        })

        expect(portfolioValues(listener)).toEqual(['110', '128', '105'])
        p.close()
      })

      const subscribeAccountSummary = async (provider: LighterWsProvider) => {
        const { send } = connectedProvider(provider)
        const unsubscribe = await provider.subscribe(
          { channel: 'accountSummary', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
        const sent = send.mock.calls.map(([frame]) => JSON.parse(frame))
        return { send, sent, unsubscribe }
      }

      it('subscribes account_all_assets with the auth token when a token resolves, not account_all', async () => {
        const provider = new LighterWsProvider(
          'ws://127.0.0.1:1',
          'lighter',
          { resolveAuthToken: async () => 'token' },
          freshClient()
        )

        const { send, sent, unsubscribe } =
          await subscribeAccountSummary(provider)

        expect(sent).toContainEqual({
          type: 'subscribe',
          channel: `account_all_assets/${ACCOUNT_IDX}`,
          auth: 'token',
        })
        expect(sent).toContainEqual({
          type: 'subscribe',
          channel: `user_stats/${ACCOUNT_IDX}`,
        })
        expect(sent.map((frame) => frame.channel)).not.toContain(
          `account_all/${ACCOUNT_IDX}`
        )

        vi.useFakeTimers()
        try {
          unsubscribe()
          await vi.runAllTimersAsync()
        } finally {
          vi.useRealTimers()
        }
        expect(send).toHaveBeenCalledWith(
          JSON.stringify({
            type: 'unsubscribe',
            channel: `account_all_assets/${ACCOUNT_IDX}`,
          })
        )
        provider.close()
      })

      it('keeps the public account_all channel when the resolver yields no token', async () => {
        const provider = new LighterWsProvider(
          'ws://127.0.0.1:1',
          'lighter',
          { resolveAuthToken: async () => undefined },
          freshClient()
        )

        const { sent } = await subscribeAccountSummary(provider)

        expect(sent).toContainEqual({
          type: 'subscribe',
          channel: `account_all/${ACCOUNT_IDX}`,
        })
        expect(sent.map((frame) => frame.channel)).not.toContain(
          `account_all_assets/${ACCOUNT_IDX}`
        )
        provider.close()
      })

      it('keeps the public account_all channel when the resolver throws', async () => {
        const provider = new LighterWsProvider(
          'ws://127.0.0.1:1',
          'lighter',
          {
            resolveAuthToken: async () => {
              throw new Error('tokens/create returned 429')
            },
          },
          freshClient()
        )

        const { sent } = await subscribeAccountSummary(provider)

        expect(sent).toContainEqual({
          type: 'subscribe',
          channel: `account_all/${ACCOUNT_IDX}`,
        })
        expect(sent.map((frame) => frame.channel)).not.toContain(
          `account_all_assets/${ACCOUNT_IDX}`
        )
        provider.close()
      })

      it('resolves the token through the co-registered Lighter plugin', async () => {
        const plugin = lighterProvider()
        vi.spyOn(plugin, 'resolveAuthToken').mockResolvedValue('plugin-token')
        const provider = new LighterWsProvider(
          'ws://127.0.0.1:1',
          'lighter',
          {},
          createPerpsClient({
            integrator: 'test-app',
            apiKey: 'test-key',
            providers: [plugin],
          })
        )

        const { sent } = await subscribeAccountSummary(provider)

        expect(sent).toContainEqual({
          type: 'subscribe',
          channel: `account_all_assets/${ACCOUNT_IDX}`,
          auth: 'plugin-token',
        })
        provider.close()
      })

      it('rejects an accountSummary subscribe for a provider key with no settlement asset', async () => {
        const { p, send } = connectedProvider(
          new LighterWsProvider(
            'ws://127.0.0.1:1',
            'lighter-unknown',
            {},
            freshClient()
          )
        )

        await expect(p.subscribe(accountSummarySub, vi.fn())).rejects.toThrow(
          /no settlement asset/
        )

        expect(send).not.toHaveBeenCalled()
        p.close()
      })
    })
  })

  describe('auth resolution via the co-registered Lighter plugin', () => {
    // Construct exactly as PerpsWsClient does — the bare factory with no
    // `resolveAuthToken` override — so the auth token must come from the
    // `lighterProvider()` plugin registered on the same client.
    const bareProviderFor = (client: ReturnType<typeof createPerpsClient>) => {
      const provider = lighterWsProvider()({
        provider: 'lighter',
        wsUrl: 'ws://127.0.0.1:1',
        client,
      }) as LighterWsProvider
      ;(provider as any).rws.ready = vi.fn().mockResolvedValue(undefined)
      ;(provider as any).rws.getStatus = () => 'connected'
      vi.spyOn(provider as any, 'resolveAccountIndex').mockResolvedValue(
        ACCOUNT_IDX
      )
      return provider
    }

    /**
     * As {@link bareProviderFor}, but leaving the real `getStatus` — the
     * socket is still connecting, so `registerSub` records without sending
     * and the open replay is the sole sender.
     */
    const connectingProviderFor = (
      client: ReturnType<typeof createPerpsClient>
    ) => {
      const provider = bareProviderFor(client)
      ;(provider as any).rws.getStatus = () => 'reconnecting'
      return provider
    }

    it('authenticates a bare-constructed account subscribe and rotates the token on reconnect', async () => {
      // Rotation driven by the test, not by a per-call counter: the token in
      // flight is whatever the venue's credential is at resolve time.
      let issued = 'token-1'
      const plugin = lighterProvider()
      const authToken = vi
        .spyOn(plugin, 'resolveAuthToken')
        .mockImplementation(async () => issued)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [plugin],
      })
      const provider = bareProviderFor(client)
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `account_all_orders/${ACCOUNT_IDX}`,
          auth: 'token-1',
        })
      )
      // The pre-registration guard and the send resolve the token separately,
      // so neither can be dropped in favour of a value the other cached.
      expect(authToken).toHaveBeenCalledTimes(2)

      // Simulated reconnect: the base replays every registered sub, and each
      // replay must re-resolve the token so a rotated credential is used.
      send.mockClear()
      issued = 'token-2'
      await (provider as any).replaySubs()

      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `account_all_orders/${ACCOUNT_IDX}`,
          auth: 'token-2',
        })
      )
      expect(authToken).toHaveBeenCalledTimes(3)
      provider.close()
    })

    it('throws SDKError when no Lighter plugin is registered on the client', async () => {
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      const provider = bareProviderFor(client)
      const internals = provider as unknown as LighterWsProviderInternals
      internals.rws.send = vi.fn()

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringContaining(
          'no auth-token resolver was available'
        ),
      })
      provider.close()
    })

    it('rejects a gated subscribe with no token while the socket is still connecting, leaving nothing to replay', async () => {
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {})
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighterProvider()],
      })
      const provider = connectingProviderFor(client)
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toThrow(/no token was available for/)

      expect((provider as any).wireSubs.size).toBe(0)

      // The open replay has no entry to retry, so nothing fails forever.
      await (provider as any).replaySubs()
      expect(send).not.toHaveBeenCalled()
      expect(errSpy).not.toHaveBeenCalled()
      errSpy.mockRestore()
      provider.close()
    })

    it('registers the gated wire sub while connecting when a token resolves, and sends it on the open replay', async () => {
      const plugin = lighterProvider()
      vi.spyOn(plugin, 'resolveAuthToken').mockResolvedValue('token-1')
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [plugin],
      })
      const provider = connectingProviderFor(client)
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      expect(send).not.toHaveBeenCalled()
      expect([...(provider as any).wireSubs.keys()]).toEqual([
        `account_all_orders/${ACCOUNT_IDX}`,
      ])

      await (provider as any).replaySubs()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `account_all_orders/${ACCOUNT_IDX}`,
          auth: 'token-1',
        })
      )
      provider.close()
    })

    it('subscribes fills with no resolver at all — the channel is publicly readable', async () => {
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
      })
      const provider = connectingProviderFor(client)
      const send = vi.fn()
      ;(provider as any).rws.send = send

      await provider.subscribe(
        { channel: 'fills', dex: 'lighter', address: TEST_ADDR },
        vi.fn()
      )

      await (provider as any).replaySubs()
      expect(send).toHaveBeenCalledWith(
        JSON.stringify({
          type: 'subscribe',
          channel: `account_all_trades/${ACCOUNT_IDX}`,
        })
      )
      provider.close()
    })

    it('throws SetupRequired on an auth channel when the plugin resolves no token', async () => {
      // `lighterProvider()` with no stored API key resolves `undefined`.
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighterProvider()],
      })
      const provider = bareProviderFor(client)
      ;(provider as any).rws.send = vi.fn()

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SetupRequired,
        message: expect.stringMatching(/no token was available for/),
      })
      provider.close()
    })

    it('orderUpdates throws SetupRequired before the account lookup when the wallet has no token and no account', async () => {
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        providers: [lighterProvider()],
      })
      const provider = bareProviderFor(client)
      const internals = provider as unknown as LighterWsProviderInternals
      internals.rws.send = vi.fn()
      const lookup = vi
        .spyOn(internals, 'resolveAccountIndex')
        .mockRejectedValue(
          new PerpsError(PerpsErrorCode.AccountNotFound, 'account not found')
        )

      await expect(
        provider.subscribe(
          { channel: 'orderUpdates', dex: 'lighter', address: TEST_ADDR },
          vi.fn()
        )
      ).rejects.toMatchObject({ code: PerpsErrorCode.SetupRequired })
      expect(lookup).not.toHaveBeenCalled()
      provider.close()
    })
  })

  describe('account lookup', () => {
    const accountResponse = () =>
      Response.json({ code: 200, accounts: [{ index: ACCOUNT_IDX }] })

    /** Venue `fetch` that answers the registry `/markets` read and records each `/api/v1/account` lookup. */
    const venueFetch = (account: () => Response) => {
      const accountUrls: URL[] = []
      const fetchImpl: typeof fetch = async (input) => {
        const url = new URL(String(input))
        if (url.pathname === '/api/v1/account') {
          accountUrls.push(url)
          return account()
        }
        if (url.pathname.endsWith('/markets')) {
          return Response.json(await marketsFetchMock())
        }
        throw new Error(`Unexpected fetch: ${url}`)
      }
      return { accountUrls, fetchImpl }
    }

    /** A provider whose socket reports `connected` and records each sent frame. */
    class ConnectedLighterWsProvider extends LighterWsProvider {
      readonly sent = vi.fn<(data: string) => void>()

      constructor(
        providerKey: string,
        client: PerpsSDKClient,
        options?: LighterWsProviderOptions
      ) {
        super('ws://127.0.0.1:1', providerKey, options, client)
        vi.spyOn(this.rws, 'ready').mockResolvedValue(undefined)
        vi.spyOn(this.rws, 'getStatus').mockReturnValue('connected')
        vi.spyOn(this.rws, 'send').mockImplementation(this.sent)
      }

      sentFrames(): unknown[] {
        return this.sent.mock.calls.map(([raw]) => JSON.parse(raw))
      }
    }

    const fillsSub = (dex: string) =>
      ({ channel: 'fills', dex, address: TEST_ADDR }) as const

    it('sends no account lookup while the co-registered provider holds requests after a 429', async () => {
      const { accountUrls, fetchImpl } = venueFetch(
        () => new Response('{}', { status: 429 })
      )
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
        providers: [lighterProvider()],
      })
      const rest = client.getProvider(LIGHTER_PROVIDER_KEY)
      await expect(
        rest?.accountExists?.({ address: TEST_ADDR })
      ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_PROVIDER_KEY,
        client
      )

      await expect(
        provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())
      ).rejects.toMatchObject({ code: PerpsErrorCode.RateLimitExceeded })

      expect(accountUrls).toHaveLength(1)
      expect(provider.sent).not.toHaveBeenCalled()
      provider.close()
    })

    it('looks up the account index on the REST host of the provider co-registered for the key', async () => {
      const { accountUrls, fetchImpl } = venueFetch(accountResponse)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
        providers: [lighterProvider(), lighterRhProvider()],
      })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_RH_PROVIDER_KEY,
        client
      )

      await provider.subscribe(fillsSub(LIGHTER_RH_PROVIDER_KEY), vi.fn())
      await provider.subscribe(fillsSub(LIGHTER_RH_PROVIDER_KEY), vi.fn())

      expect(accountUrls.map((url) => url.origin)).toEqual([
        LIGHTER_RH_REST_URL,
      ])
      expect(accountUrls[0].searchParams.get('by')).toBe('l1_address')
      expect(accountUrls[0].searchParams.get('value')).toBe(TEST_ADDR)
      expect(provider.sentFrames()).toEqual([
        { type: 'subscribe', channel: `account_all_trades/${ACCOUNT_IDX}` },
      ])
      provider.close()
    })

    it('rejects with AccountNotFound through the co-registered provider and looks up again on the next subscribe', async () => {
      const account = vi.fn(accountResponse).mockReturnValueOnce(
        Response.json(
          {
            code: LIGHTER_CODE_ACCOUNT_NOT_FOUND,
            message: 'account not found',
          },
          { status: 400 }
        )
      )
      const { accountUrls, fetchImpl } = venueFetch(account)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
        providers: [lighterProvider()],
      })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_PROVIDER_KEY,
        client,
        { restUrl: 'https://lighter.test' }
      )

      await expect(
        provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())
      ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
      await provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())

      expect(accountUrls.map((url) => url.origin)).toEqual([
        DEFAULT_LIGHTER_REST_URL,
        DEFAULT_LIGHTER_REST_URL,
      ])
      expect(provider.sentFrames()).toEqual([
        { type: 'subscribe', channel: `account_all_trades/${ACCOUNT_IDX}` },
      ])
      provider.close()
    })

    it('looks up the account index on the restUrl option when the co-registered provider has no getAccountIndex', async () => {
      const { getAccountIndex: _, ...withoutAccountIndexReader } =
        lighterProvider()
      const { accountUrls, fetchImpl } = venueFetch(accountResponse)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
        providers: [withoutAccountIndexReader],
      })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_PROVIDER_KEY,
        client,
        { restUrl: 'https://lighter.test' }
      )

      await provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())

      expect(accountUrls.map((url) => url.origin)).toEqual([
        'https://lighter.test',
      ])
      expect(provider.sentFrames()).toEqual([
        { type: 'subscribe', channel: `account_all_trades/${ACCOUNT_IDX}` },
      ])
      provider.close()
    })

    it.each([
      ['the restUrl option', 'https://lighter.test', 'https://lighter.test'],
      ['mainnet without a restUrl option', undefined, DEFAULT_LIGHTER_REST_URL],
    ])('looks up the account index of a standalone provider on %s', async (_, restUrl, origin) => {
      const { accountUrls, fetchImpl } = venueFetch(accountResponse)
      const client = createPerpsClient({
        integrator: 'test-app',
        apiKey: 'test-key',
        retry: false,
        fetch: fetchImpl,
      })
      const provider = new ConnectedLighterWsProvider(
        LIGHTER_PROVIDER_KEY,
        client,
        { restUrl, resolveAuthToken: async () => 'read-token' }
      )

      await provider.subscribe(fillsSub(LIGHTER_PROVIDER_KEY), vi.fn())

      expect(accountUrls.map((url) => url.origin)).toEqual([origin])
      expect(provider.sentFrames()).toEqual([
        { type: 'subscribe', channel: `account_all_trades/${ACCOUNT_IDX}` },
      ])
      provider.close()
    })
  })
})
