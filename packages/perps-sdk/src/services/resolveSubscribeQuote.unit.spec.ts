import type {
  Market,
  MarketContext,
  OrderbookResponse,
  PerpsMarket,
  Subscription,
  SubscriptionEvent,
} from '@lifi/perps-types'
import { PerpsErrorCode, PositionMarginAdjustment } from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { afterEach, assert, describe, expect, it, vi } from 'vitest'
import { mockProviders, server } from '../../test/handlers.js'
import {
  createPerpsClient,
  DEFAULT_API_URL,
} from '../client/createPerpsClient.js'
import type { SubscriptionListener } from '../websocket/types.js'
import { resolveQuote } from './resolveQuote.js'
import {
  QUOTE_THROTTLE_MS,
  resolveSubscribeQuote,
} from './resolveSubscribeQuote.js'

const client = createPerpsClient({ integrator: 'test-app', apiKey: 'test-key' })

const BTC_PERP: PerpsMarket = {
  providerId: 'hyperliquid',
  id: 'BTC',
  categoryId: 'hyperliquid',
  baseAsset: {
    providerId: 'hyperliquid',
    id: 'BTC',
    displaySymbol: 'BTC',
    logoURI: '',
  },
  quoteAsset: {
    providerId: 'hyperliquid',
    id: 'USDC',
    displaySymbol: 'USDC',
    logoURI: '',
  },
  szDecimals: 5,
  maxLeverage: 50,
  onlyIsolated: false,
  positionMarginAdjustment: PositionMarginAdjustment.ADD_AND_REMOVE,
}

const PRICES: MarketContext[] = [
  {
    provider: 'hyperliquid',
    marketId: 'BTC',
    midPrice: '100',
    markPrice: '100',
    funding: { rate: '0.0001', nextFundingTime: 1704067200000 },
  },
]

const BOOK: OrderbookResponse = {
  provider: 'hyperliquid',
  marketId: 'BTC',
  bids: [
    { price: '99', size: '1' },
    { price: '98', size: '2' },
  ],
  asks: [
    { price: '100', size: '1' },
    { price: '101', size: '2' },
  ],
  timestamp: 1704067200000,
}

const bookEvent = (data: OrderbookResponse): SubscriptionEvent => ({
  channel: 'orderbook',
  data,
})

const installMarkets = (markets: Market[]) => {
  server.use(
    http.get(`${DEFAULT_API_URL}/markets`, () =>
      HttpResponse.json({ markets })
    ),
    http.get(`${DEFAULT_API_URL}/marketsContext`, () =>
      HttpResponse.json({ prices: PRICES })
    )
  )
}

const FEE = { maker: '0.00015', taker: '0.00045' }
const PARAMS = {
  symbol: 'BTC',
  side: 'buy',
  size: '201',
  type: 'perps',
} as const

const setup = async () => {
  installMarkets([BTC_PERP])
  const listeners = new Map<string, SubscriptionListener>()
  const wireUnsubs: ReturnType<typeof vi.fn>[] = []
  const subscribe = vi.fn(
    async (sub: Subscription, l: SubscriptionListener): Promise<() => void> => {
      listeners.set(sub.channel, l)
      const wireUnsub = vi.fn()
      wireUnsubs.push(wireUnsub)
      return wireUnsub
    }
  )
  const onQuote = vi.fn()
  const unsubscribe = await resolveSubscribeQuote(
    client,
    'hyperliquid',
    { subscribe },
    PARAMS,
    FEE,
    onQuote
  )
  return {
    subscribe,
    wireUnsubs,
    onQuote,
    unsubscribe,
    push: (data: OrderbookResponse) =>
      listeners.get('orderbook')?.(bookEvent(data)),
    pushRaw: (event: SubscriptionEvent) => listeners.get('orderbook')?.(event),
    pushContext: (data: MarketContext) =>
      listeners.get('marketContext')?.({ channel: 'marketContext', data }),
  }
}

describe('resolveSubscribeQuote', () => {
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it.each([
    { symbol: 'SHOP', feeGroup: 'RWA', taker: '0.00015', feeUsd: '1.5' },
    { symbol: 'BTC', feeGroup: undefined, taker: '0.00035', feeUsd: '3.5' },
  ])('quotes the same $10,000 fee for $symbol over REST and WebSocket', async ({
    symbol,
    feeGroup,
    taker,
    feeUsd,
  }) => {
    const provider = structuredClone(mockProviders.providers[0])
    provider.key = 'extended'
    assert(provider.rules)
    const schedule = provider.rules.fees.schedule
    schedule.baseMaker = '0'
    schedule.tiers[0].taker = { perps: '0.00035', spot: null }
    schedule.tiers[0].takerByFeeGroup = { RWA: '0.00015' }
    const marketId = `${symbol}-USD`
    const market: PerpsMarket = {
      ...BTC_PERP,
      providerId: provider.key,
      categoryId: provider.key,
      id: marketId,
      feeGroup,
      baseAsset: {
        providerId: provider.key,
        id: symbol,
        displaySymbol: symbol,
        logoURI: '',
      },
      quoteAsset: { ...BTC_PERP.quoteAsset, providerId: provider.key },
    }
    const book = {
      ...BOOK,
      provider: provider.key,
      marketId,
      asks: [{ price: '100', size: '100' }],
    }
    const price = { provider: provider.key, marketId, markPrice: '100' }
    server.use(
      http.get(`${DEFAULT_API_URL}/providers`, () =>
        HttpResponse.json({ providers: [provider] })
      ),
      http.get(`${DEFAULT_API_URL}/markets`, () =>
        HttpResponse.json({ markets: [market] })
      ),
      http.get(`${DEFAULT_API_URL}/marketsContext`, () =>
        HttpResponse.json({ prices: [price] })
      ),
      http.get(`${DEFAULT_API_URL}/orderbook`, () => HttpResponse.json(book))
    )

    const params = { ...PARAMS, symbol, size: '10000' }
    const expected = { marketId, feeTier: { maker: '0', taker }, feeUsd }
    await expect(
      resolveQuote(client, provider.key, params, undefined)
    ).resolves.toMatchObject(expected)

    const onQuote = vi.fn()
    const unsubscribe = await resolveSubscribeQuote(
      client,
      provider.key,
      {
        async subscribe(sub, listener) {
          if (sub.channel === 'orderbook') {
            listener(bookEvent(book))
          }
          return vi.fn<() => void>()
        },
      },
      params,
      undefined,
      onQuote
    )
    expect(onQuote).toHaveBeenCalledWith(expect.objectContaining(expected))
    unsubscribe()
  })

  it('subscribes to the orderbook and marketContext channels of the resolved market', async () => {
    const { subscribe } = await setup()

    expect(subscribe).toHaveBeenCalledWith(
      { channel: 'orderbook', dex: 'hyperliquid', marketId: 'BTC' },
      expect.any(Function)
    )
    expect(subscribe).toHaveBeenCalledWith(
      { channel: 'marketContext', dex: 'hyperliquid', marketId: 'BTC' },
      expect.any(Function)
    )
  })

  it('emits a Quote built from each book update via the one-shot transform', async () => {
    const { onQuote, push } = await setup()

    push(BOOK)

    expect(onQuote).toHaveBeenCalledTimes(1)
    const quote = onQuote.mock.calls[0][0]
    expect(quote.marketId).toBe('BTC')
    expect(quote.type).toBe('perps')
    // 100 USD @100 + 101 USD @101 → vwap 100.5.
    expect(quote.expectedFillPrice).toBe('100.5')
    expect(Number(quote.feeUsd)).toBe(0.09045)
    expect(quote.funding).toEqual(PRICES[0].funding)
    expect(quote.insufficientLiquidity).toBe(false)
  })

  it('ignores events from other channels', async () => {
    const { onQuote, pushRaw } = await setup()

    pushRaw({ channel: 'marketsContext', data: {} })

    expect(onQuote).not.toHaveBeenCalled()
  })

  it('throttles emissions and flushes the latest book on the trailing edge', async () => {
    const { onQuote, push } = await setup()
    vi.useFakeTimers()

    push(BOOK)
    expect(onQuote).toHaveBeenCalledTimes(1)

    push({ ...BOOK, asks: [{ price: '110', size: '10' }] })
    push({ ...BOOK, asks: [{ price: '120', size: '10' }] })
    expect(onQuote).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(QUOTE_THROTTLE_MS)
    expect(onQuote).toHaveBeenCalledTimes(2)
    expect(onQuote.mock.calls[1][0].expectedFillPrice).toBe('120')
  })

  it('tears down every underlying subscription exactly once and cancels a pending emission', async () => {
    const { onQuote, push, wireUnsubs, unsubscribe } = await setup()
    vi.useFakeTimers()

    push(BOOK)
    push({ ...BOOK, asks: [{ price: '110', size: '10' }] })
    expect(onQuote).toHaveBeenCalledTimes(1)

    unsubscribe()
    unsubscribe()

    for (const wireUnsub of wireUnsubs) {
      expect(wireUnsub).toHaveBeenCalledTimes(1)
    }
    vi.advanceTimersByTime(QUOTE_THROTTLE_MS * 2)
    expect(onQuote).toHaveBeenCalledTimes(1)
  })

  it('rebuilds quotes against the live market context, not the subscribe-time snapshot', async () => {
    const { onQuote, push, pushContext } = await setup()
    vi.useFakeTimers()

    push(BOOK)
    expect(onQuote).toHaveBeenCalledTimes(1)
    expect(onQuote.mock.calls[0][0].markPrice).toBe('100')

    const movedContext: MarketContext = {
      provider: 'hyperliquid',
      marketId: 'BTC',
      midPrice: '100.5',
      markPrice: '100.5',
      funding: { rate: '0.0002', nextFundingTime: 1704070800000 },
    }
    pushContext(movedContext)
    vi.advanceTimersByTime(QUOTE_THROTTLE_MS)
    push({ ...BOOK, asks: [{ price: '100.5', size: '10' }] })

    expect(onQuote).toHaveBeenCalledTimes(2)
    const quote = onQuote.mock.calls[1][0]
    expect(quote.markPrice).toBe('100.5')
    expect(quote.funding).toEqual(movedContext.funding)
    // Execution at mark after the move → 0 impact, not ~50bps phantom.
    expect(quote.priceImpactBps).toBe('0')
  })

  describe('a quote that cannot be built', () => {
    const UNPARSABLE_MARK: MarketContext = {
      ...PRICES[0],
      markPrice: 'abc',
    }
    const QUOTE_FAILURE =
      "[hyperliquid:ws] listener threw during 'quote' fan-out"

    it('logs the failure on the immediate path and skips the emission', async () => {
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { onQuote, push, pushContext } = await setup()

      pushContext(UNPARSABLE_MARK)
      expect(() => push(BOOK)).not.toThrow()

      expect(onQuote).not.toHaveBeenCalled()
      expect(errorLog).toHaveBeenCalledWith(
        QUOTE_FAILURE,
        expect.objectContaining({ code: PerpsErrorCode.ValidationError })
      )
    })

    it('logs the failure on the trailing-timer path and keeps streaming', async () => {
      const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
      const { onQuote, push, pushContext } = await setup()
      vi.useFakeTimers()

      push(BOOK)
      expect(onQuote).toHaveBeenCalledTimes(1)
      pushContext(UNPARSABLE_MARK)
      push(BOOK)
      expect(() => vi.advanceTimersByTime(QUOTE_THROTTLE_MS)).not.toThrow()

      expect(onQuote).toHaveBeenCalledTimes(1)
      expect(errorLog).toHaveBeenCalledWith(
        QUOTE_FAILURE,
        expect.objectContaining({ code: PerpsErrorCode.ValidationError })
      )

      pushContext(PRICES[0])
      vi.advanceTimersByTime(QUOTE_THROTTLE_MS)
      push(BOOK)
      expect(onQuote).toHaveBeenCalledTimes(2)
    })
  })

  it.each([
    'NaN',
    'Infinity',
    'abc',
  ])('rejects a non-decimal size (%s) before it subscribes', async (size) => {
    installMarkets([BTC_PERP])
    const subscribe = vi.fn()

    await expect(
      resolveSubscribeQuote(
        client,
        'hyperliquid',
        { subscribe },
        { ...PARAMS, size },
        FEE,
        vi.fn()
      )
    ).rejects.toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
        message: expect.stringContaining('Quote size must be a decimal string'),
      })
    )
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('releases the marketContext subscription when the orderbook subscribe fails', async () => {
    installMarkets([BTC_PERP])
    const contextUnsub = vi.fn()
    const subscribe = vi.fn(async (sub: Subscription): Promise<() => void> => {
      if (sub.channel === 'orderbook') {
        throw new Error('wire failure')
      }
      return contextUnsub
    })

    await expect(
      resolveSubscribeQuote(
        client,
        'hyperliquid',
        { subscribe },
        PARAMS,
        FEE,
        vi.fn()
      )
    ).rejects.toThrow('wire failure')
    expect(contextUnsub).toHaveBeenCalledTimes(1)
  })

  it('throws MarketNotFound when no market matches the symbol+type', async () => {
    installMarkets([BTC_PERP])

    await expect(
      resolveSubscribeQuote(
        client,
        'hyperliquid',
        { subscribe: vi.fn() },
        { ...PARAMS, symbol: 'DOGE' },
        FEE,
        vi.fn()
      )
    ).rejects.toThrow(
      /No perps market found on 'hyperliquid' for symbol 'DOGE'/
    )
  })
})
