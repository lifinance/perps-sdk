import { createPerpsClient, type PerpsSDKClient } from '@lifi/perps-sdk'
import type { AccountSummary } from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_IDX,
  connectedProvider,
  freshClient,
  inject,
  type LighterWsProviderInternals,
  makeProvider,
  seedAccount,
  seedAccountAndMarkets,
  TEST_ADDR,
} from '../../test/LighterWsProviderFixtures.js'
import { getAccountSummary } from '../accountSummary.js'
import {
  LIGHTER_COLLATERAL_ASSETS,
  LIGHTER_RH_PROVIDER_KEY,
  LIGHTER_RH_WS_URL,
} from '../constants.js'
import { lighterProvider } from '../LighterProvider.js'
import { LighterWsProvider } from './LighterWsProvider.js'

// Spot-holding account shaped like account 690490: USDC (the settlement
// asset, with a perps-route margin balance that portfolioValue never adds),
// ETH and LIT priced by spot markets, and XYZ that no spot market prices.
const ADDRESS = '0x00000000000000000000000000000000000a8a0a' as const

const ACCOUNT_INDEX = 690490

const USDC = 3

const ETH = 1

const LIT = 2

const XYZ = 5

const asset = (
  symbol: string,
  assetId: number,
  balance: string,
  marginBalance = '0'
) => ({
  symbol,
  asset_id: assetId,
  balance,
  locked_balance: '0',
  margin_mode: 'disabled' as const,
  margin_balance: marginBalance,
  multiplier: '1',
})

const ASSETS = [
  asset('USDC', USDC, '50.25', '100'),
  asset('ETH', ETH, '0.0125'),
  asset('LIT', LIT, '40'),
  asset('XYZ', XYZ, '7'),
]

const SPOT_MARKS = [
  { marketId: '2048', assetId: ETH, symbol: 'ETH', mid: '2500.5' },
  { marketId: '2049', assetId: LIT, symbol: 'LIT', mid: '1.8125' },
]

const accountPayload = (totalAssetValue: string) => ({
  code: 200,
  total: 1,
  accounts: [
    {
      code: 0,
      account_type: 0,
      index: ACCOUNT_INDEX,
      l1_address: ADDRESS,
      cancel_all_time: 0,
      total_order_count: 0,
      total_isolated_order_count: 0,
      pending_order_count: 0,
      available_balance: totalAssetValue,
      status: 1,
      collateral: totalAssetValue,
      transaction_time: 0,
      account_trading_mode: 0,
      account_index: ACCOUNT_INDEX,
      name: '',
      description: '',
      positions: [],
      assets: ASSETS,
      total_asset_value: totalAssetValue,
      cross_asset_value: totalAssetValue,
      cross_initial_margin_requirement: '0',
    },
  ],
})

const lighterAsset = (id: number | string, displaySymbol: string) => ({
  providerId: 'lighter',
  id: String(id),
  displaySymbol,
  logoURI: '',
})

const MARKETS_RESPONSE = {
  markets: SPOT_MARKS.map((m) => ({
    providerId: 'lighter',
    id: m.marketId,
    categoryId: 'spot',
    baseAsset: lighterAsset(m.assetId, m.symbol),
    quoteAsset: lighterAsset('USDC', 'USDC'),
  })),
}

const MARKETS_CONTEXT_RESPONSE = {
  prices: SPOT_MARKS.map((m) => ({
    provider: 'lighter',
    marketId: m.marketId,
    midPrice: m.mid,
    markPrice: m.mid,
  })),
}

const providersResponse = (spotCategoryId: string) => ({
  providers: [
    {
      key: 'lighter',
      categories: [
        { id: 'perps', quoteAsset: lighterAsset('USDC', 'USDC') },
        { id: spotCategoryId, quoteAsset: null },
      ],
    },
  ],
})

const ASSETS_RESPONSE = {
  assets: ASSETS.map((a) => lighterAsset(a.asset_id, a.symbol)),
}

const respond = (body: unknown): Response =>
  new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

const stubFetch = (totalAssetValue: string, providersSpotCategoryId = 'spot') =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/marketsContext')) {
        return respond(MARKETS_CONTEXT_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/assets')) {
        return respond(ASSETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond(providersResponse(providersSpotCategoryId))
      }
      if (u.includes('/api/v1/account?')) {
        return respond(accountPayload(totalAssetValue))
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })
  )

type WsInternals = {
  accountIndexCache: Map<string, number>
  rws: {
    ready(): Promise<void>
    getStatus(): string
    send(data: string): void
  }
  handleMessage(raw: string): void
}

type Frame = 'spot_marks' | 'account_all' | 'user_stats'

const FRAME_ORDERS: ReadonlyArray<readonly Frame[]> = [
  ['spot_marks', 'account_all', 'user_stats'],
  ['spot_marks', 'user_stats', 'account_all'],
  ['account_all', 'spot_marks', 'user_stats'],
  ['account_all', 'user_stats', 'spot_marks'],
  ['user_stats', 'spot_marks', 'account_all'],
  ['user_stats', 'account_all', 'spot_marks'],
]

const restPortfolioValue = async (client: PerpsSDKClient) => {
  const provider = lighterProvider()
  provider.bind(client)
  const account = await provider.getAccount({ address: ADDRESS })
  const { positions } = await provider.getPositions({ address: ADDRESS })
  return getAccountSummary(account, positions).portfolioValue
}

const backendClient = (): PerpsSDKClient =>
  ({
    config: { apiUrl: 'https://backend.test/v1/perps' },
    providers: [],
    getProvider: () => undefined,
  }) as unknown as PerpsSDKClient

const streamedSummaries = async (
  client: PerpsSDKClient,
  totalAssetValue: string,
  order: readonly Frame[],
  spotMid: (mark: (typeof SPOT_MARKS)[number]) => string = (mark) => mark.mid
): Promise<AccountSummary[]> => {
  const ws = new LighterWsProvider('ws://127.0.0.1:1', 'lighter', {}, client)
  const internals = ws as unknown as WsInternals
  internals.accountIndexCache.set(ADDRESS.toLowerCase(), ACCOUNT_INDEX)
  internals.rws.ready = vi.fn().mockResolvedValue(undefined)
  internals.rws.getStatus = () => 'connected'
  internals.rws.send = vi.fn()
  const listener = vi.fn()
  await ws.subscribe(
    { channel: 'accountSummary', dex: 'lighter', address: ADDRESS },
    listener
  )

  const frames: Record<Frame, string> = {
    spot_marks: JSON.stringify({
      type: 'update/spot_market_stats',
      spot_market_stats: Object.fromEntries(
        SPOT_MARKS.map((m) => [
          m.marketId,
          {
            market_id: Number(m.marketId),
            symbol: `${m.symbol}/USDC`,
            index_price: spotMid(m),
            mid_price: spotMid(m),
            last_trade_price: spotMid(m),
            daily_base_token_volume: 0,
            daily_quote_token_volume: 0,
            daily_price_low: 0,
            daily_price_high: 0,
            daily_price_change: 0,
          },
        ])
      ),
    }),
    account_all: JSON.stringify({
      type: 'subscribed/account_all',
      channel: `account_all:${ACCOUNT_INDEX}`,
      assets: Object.fromEntries(
        ASSETS.map(({ symbol, asset_id, balance, locked_balance }) => [
          String(asset_id),
          { symbol, asset_id, balance, locked_balance },
        ])
      ),
    }),
    user_stats: JSON.stringify({
      type: 'update/user_stats',
      channel: `user_stats:${ACCOUNT_INDEX}`,
      stats: {
        collateral: totalAssetValue,
        portfolio_value: totalAssetValue,
        available_balance: totalAssetValue,
      },
    }),
  }
  for (const frame of order) {
    internals.handleMessage(frames[frame])
  }
  ws.close()
  return listener.mock.calls.map(([event]) => event.data)
}

describe('LighterWsProvider accountSummary parity with REST getAccountSummary', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe.each([
    // 0 + 50.25 + 0.0125 × 2500.5 + 40 × 1.8125 + 7 × 0
    ['0', '154.00625'],
    ['12.5', '166.50625'],
  ])('with total_asset_value %s', (totalAssetValue, expected) => {
    beforeEach(() => {
      stubFetch(totalAssetValue)
    })

    it.each(
      FRAME_ORDERS.map((order) => [order.join(', '), order] as const)
    )('streams the REST portfolioValue after the frames %s', async (_label, order) => {
      const client = backendClient()

      const rest = await restPortfolioValue(client)
      const streamed = await streamedSummaries(client, totalAssetValue, order)

      expect(rest).toBe(expected)
      expect(streamed.at(-1)?.portfolioValue).toBe(rest)
    })
  })

  // Both paths price spot assets by the markets that carry
  // SPOT_CATEGORY_ID, whatever the /providers null-quote category id is.
  it('streams the REST portfolioValue when /providers names a different spot category id', async () => {
    stubFetch('0', 'cash')
    const client = backendClient()

    const rest = await restPortfolioValue(client)
    const streamed = await streamedSummaries(client, '0', FRAME_ORDERS[0])

    expect(rest).toBe('154.00625')
    expect(streamed).toHaveLength(1)
    expect(streamed[0].portfolioValue).toBe(rest)
  })

  it('emits no summary and warns when a held asset mark does not match the decimal pattern', async () => {
    stubFetch('0')
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const client = backendClient()

    const streamed = await streamedSummaries(
      client,
      '0',
      FRAME_ORDERS[0],
      (mark) => (mark.assetId === ETH ? 'bad-mid' : mark.mid)
    )

    expect(streamed).toHaveLength(0)
    expect(warn).toHaveBeenCalledWith(
      '[perps-sdk] heldPortfolioValue failed',
      expect.anything()
    )
    warn.mockRestore()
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

describe('LighterWsProvider', () => {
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
})
