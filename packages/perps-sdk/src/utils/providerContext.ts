import { PerpsErrorCode } from '@lifi/perps-types'
import { PerpsError } from '../errors/PerpsError.js'
import type { PerpsSDKClient } from '../types/provider.js'

/**
 * Runtime context that the read services of a provider resolve their deps
 * from: the bound {@link PerpsSDKClient} and the venue REST base URL.
 *
 * @public
 */
export interface ProviderContext {
  client: PerpsSDKClient
  apiUrl: string
}

/**
 * Single-assignment holder for a {@link ProviderContext}. A provider factory
 * creates one and binds the client; the read services call
 * {@link ProviderContextRef.require} at call time. `factoryName` names the
 * factory in the error message, for example `hyperliquidProvider`.
 *
 * @public
 */
export class ProviderContextRef {
  private context: ProviderContext | undefined

  constructor(
    private readonly apiUrl: string,
    private readonly factoryName: string
  ) {}

  bind(client: PerpsSDKClient): void {
    this.context = { client, apiUrl: this.apiUrl }
  }

  /** @throws {PerpsError} `SDKError` before {@link ProviderContextRef.bind}. */
  require(): ProviderContext {
    if (this.context === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `${this.factoryName} used before binding. Register it via ` +
          `createPerpsClient({ providers: [${this.factoryName}()] }).`
      )
    }
    return this.context
  }
}
