import {
  type FeeTier,
  PerpsErrorCode,
  PORTFOLIO_HISTORY_RANGES,
  type Provider,
  type ProvidersResponse,
  type TradeType,
  type VenueFeeScheduleTier,
} from '@lifi/perps-types'
import { PerpsError } from '../errors/PerpsError.js'
import { request } from '../transport/request.js'
import type { SDKRequestOptions } from '../types/config.js'
import type { PerpsSDKClient } from '../types/provider.js'

/**
 * Get all available providers.
 * If the backend omits the portfolio rule, use the full SDK range list.
 *
 * @returns List of supported providers with their authorization requirements
 * @throws {PerpsError} On API error responses
 * @throws {PerpsError} On network or parsing errors
 *
 * @example
 * ```ts
 * const client = createPerpsClient({ apiKey: 'your-api-key' })
 * const { providers } = await getProviders(client)
 * console.log(providers) // [{ key: 'hyperliquid', name: 'Hyperliquid', ... }]
 * ```
 * @public
 */
export async function getProviders(
  client: PerpsSDKClient,
  options?: SDKRequestOptions
): Promise<ProvidersResponse> {
  const response = await request<ProvidersResponse>(
    client.config,
    `${client.config.apiUrl}/providers`,
    {},
    options
  )
  for (const { rules } of response.providers) {
    if (rules && rules.portfolio === undefined) {
      rules.portfolio = { historyRanges: [...PORTFOLIO_HISTORY_RANGES] }
    }
  }
  return response
}

/** Reads the public base tier from the backend's venue fee schedule. @public */
export async function getBaseFeeTier(
  client: PerpsSDKClient,
  provider: string,
  type: TradeType,
  options?: SDKRequestOptions & { feeGroup?: string }
): Promise<FeeTier> {
  const { providers } = await getProviders(client, options)
  return resolveBaseFeeTier(providers, provider, type, options?.feeGroup)
}

/** A null default excludes the trade type even when the market group has a rate. @public */
export function resolveTakerRate(
  tier: VenueFeeScheduleTier,
  type: TradeType,
  feeGroup?: string
): FeeTier['taker'] | null {
  const rate = tier.taker[type]
  const groups = tier.takerByFeeGroup
  if (
    rate !== null &&
    feeGroup !== undefined &&
    groups !== undefined &&
    Object.hasOwn(groups, feeGroup)
  ) {
    return groups[feeGroup] ?? rate
  }
  return rate
}

/** Selects the base tier from provider metadata without another request. @public */
export function resolveBaseFeeTier(
  providers: readonly Provider[],
  provider: string,
  type: TradeType,
  feeGroup?: string
): FeeTier {
  const entry = providers.find(({ key }) => key === provider)
  const schedule = entry?.rules?.fees.schedule
  const tier = schedule?.tiers[0]
  const taker = tier && resolveTakerRate(tier, type, feeGroup)
  if (schedule === undefined || taker == null) {
    const error = new PerpsError(
      PerpsErrorCode.SDKError,
      `No public base fee tier for ${provider} ${type} markets.`
    )
    error.tool = provider
    throw error
  }
  return { maker: schedule.baseMaker, taker }
}
