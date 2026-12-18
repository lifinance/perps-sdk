import {
  type FeeTier,
  type Market,
  type MarketContext,
  PerpsErrorCode,
  type Quote,
} from '@lifi/perps-types'
import { PerpsError } from '../errors/PerpsError.js'
import { buildQuote } from '../math/order.js'
import type { SDKRequestOptions } from '../types/config.js'
import type {
  PerpsSDKClient,
  ProviderGetQuoteParams,
} from '../types/provider.js'
import { getMarkets } from './getMarkets.js'
import { getMarketsContext } from './getMarketsContext.js'
import { getOrderbook } from './getOrderbook.js'
import { getBaseFeeTier } from './getProviders.js'

/**
 * Shared provider-side `getQuote` implementation: resolve `params.symbol` to a
 * market on `provider` (matching `baseAsset.displaySymbol`, scoped by
 * `params.type`), fetch the orderbook snapshot, and build the {@link Quote}.
 * If `feeTier` is absent, use the public base tier from `/providers`.
 *
 * @throws {PerpsError} `MarketNotFound` when no market matches symbol+type.
 * @internal
 */
export async function resolveQuote(
  client: PerpsSDKClient,
  provider: string,
  params: ProviderGetQuoteParams,
  feeTier: FeeTier | undefined,
  options?: SDKRequestOptions
): Promise<Quote> {
  const market = await resolveQuoteMarket(client, provider, params, options)

  const [{ bids, asks }, price, baseFeeTier] = await Promise.all([
    getOrderbook(client, { provider, marketId: market.id }, options),
    resolveQuotePrice(client, provider, market.id, options),
    feeTier ??
      getBaseFeeTier(client, provider, params.type, {
        ...options,
        feeGroup: market.feeGroup,
      }),
  ])

  return buildQuote({
    provider,
    symbol: params.symbol,
    type: params.type,
    side: params.side,
    sizeUsd: params.size,
    market,
    price,
    bids,
    asks,
    feeTier: baseFeeTier,
    timestamp: Date.now(),
  })
}

/**
 * Resolve `params.symbol` to a market on `provider` (matching
 * `baseAsset.displaySymbol`, scoped by `params.type`). Shared by the one-shot
 * {@link resolveQuote} and the streaming quote subscription so both quote the
 * same market for a given symbol+type.
 *
 * @throws {PerpsError} `MarketNotFound` when no market matches symbol+type.
 * @internal
 */
export async function resolveQuoteMarket(
  client: PerpsSDKClient,
  provider: string,
  params: Pick<ProviderGetQuoteParams, 'symbol' | 'type'>,
  options?: SDKRequestOptions
): Promise<Market> {
  const { markets } = await getMarkets(client, { provider }, options)
  const market = markets.find(
    (m) =>
      m.baseAsset.displaySymbol === params.symbol &&
      isMarketOfType(m, params.type)
  )
  if (market === undefined) {
    throw new PerpsError(
      PerpsErrorCode.MarketNotFound,
      `No ${params.type} market found on '${provider}' for symbol '${params.symbol}'.`
    )
  }
  return market
}

const isMarketOfType = (
  market: Market,
  type: ProviderGetQuoteParams['type']
): boolean => ('maxLeverage' in market ? type === 'perps' : type === 'spot')

/**
 * Fetch the live {@link MarketContext} for `marketId` on `provider`, the source
 * of the `markPrice` and `funding` a {@link Quote} carries. Shared by the
 * one-shot {@link resolveQuote} and the streaming quote subscription.
 *
 * @throws {PerpsError} `MarketNotFound` when the provider returns no price for
 * the market.
 * @internal
 */
export async function resolveQuotePrice(
  client: PerpsSDKClient,
  provider: string,
  marketId: string,
  options?: SDKRequestOptions
): Promise<MarketContext> {
  const { prices } = await getMarketsContext(
    client,
    { provider, marketIds: [marketId] },
    options
  )
  const price = prices.find((p) => p.marketId === marketId)
  if (price === undefined) {
    throw new PerpsError(
      PerpsErrorCode.MarketNotFound,
      `No price returned by '${provider}' for marketId '${marketId}'.`
    )
  }
  return price
}
