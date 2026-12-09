import {
  PORTFOLIO_HISTORY_RANGES,
  type ProvidersResponse,
} from '@lifi/perps-types'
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
