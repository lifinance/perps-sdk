import {
  getMarketRegistry,
  type MarketRegistry,
  PerpsError,
  type PerpsSDKClient,
  type SDKRequestOptions,
} from '@lifi/perps-sdk'
import type { Address } from '@lifi/perps-types'
import { PerpsErrorCode } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from './constants.js'
import { infoRequest, txflowInfoOptions } from './utils/infoClient.js'

/**
 * Runtime context the TxFlow read services resolve their deps from: the
 * bound {@link PerpsSDKClient} and the TxFlow host.
 */
export interface TxflowContext {
  client: PerpsSDKClient
  apiUrl: string
}

/**
 * Single-assignment holder for the {@link TxflowContext}. The provider
 * factory creates one per instance; the read services call
 * {@link TxflowContextRef.require} at call time.
 */
export class TxflowContextRef {
  private context: TxflowContext | undefined

  constructor(private readonly apiUrl: string) {}

  bind(client: PerpsSDKClient): void {
    this.context = { client, apiUrl: this.apiUrl }
  }

  require(): TxflowContext {
    if (this.context === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        'txflowProvider used before binding. Register it via ' +
          'createPerpsClient({ providers: [txflowProvider()] }).'
      )
    }
    return this.context
  }
}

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
