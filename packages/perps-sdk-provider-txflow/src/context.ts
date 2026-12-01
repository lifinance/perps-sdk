import {
  getMarketRegistry,
  type MarketRegistry,
  type ProviderContext,
  type SDKRequestOptions,
} from '@lifi/perps-sdk'
import type { Address } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from './constants.js'
import { infoRequest, txflowInfoOptions } from './utils/infoClient.js'

/** Runtime context of the TxFlow read services: the bound client and the TxFlow host. */
export type TxflowContext = ProviderContext

/** POST one `/info` read for `user`, who is sent in lower case. */
export const readInfo = <T>(
  context: TxflowContext,
  type: string,
  user: Address,
  extra: Record<string, unknown> = {},
  opts?: SDKRequestOptions
): Promise<T> =>
  infoRequest<T>(
    context.apiUrl,
    { type, user: user.toLowerCase(), ...extra },
    txflowInfoOptions(context.client, opts)
  )

export const marketRegistry = (context: TxflowContext): MarketRegistry =>
  getMarketRegistry(context.client, TXFLOW_PROVIDER_KEY)
