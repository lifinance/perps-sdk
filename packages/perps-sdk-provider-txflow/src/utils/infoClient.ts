import {
  errorCodeFromStatus,
  fetchWithRetry,
  isAbortRejection,
  PerpsError,
  type PerpsSDKClient,
  type ResolvedRetryPolicy,
  resolveRetryPolicy,
  type SDKRequestOptions,
} from '@lifi/perps-sdk'
import { PerpsErrorCode } from '@lifi/perps-types'
import { TXFLOW_API_VERSION, TXFLOW_PROVIDER_KEY } from '../constants.js'

/** @internal */
export const TXFLOW_RETRY_DEFAULTS: ResolvedRetryPolicy = {
  enabled: true,
  maxAttempts: 3,
  baseDelayMs: 2_000,
  maxDelayMs: 15_000,
  respectRetryAfter: true,
  classify: ({ response }) => {
    if (response.status === 429) {
      return 'retry-rate-limit'
    }
    if (
      response.status === 502 ||
      response.status === 503 ||
      response.status === 504
    ) {
      return 'retry-server'
    }
    return 'fail'
  },
}

/** Transport options for a TxFlow `/info` request. @public */
export interface InfoRequestOptions {
  signal?: AbortSignal
  policy?: ResolvedRetryPolicy
  fetchImpl?: typeof fetch
}

/** Resolve the client's retry and fetch configuration for {@link infoRequest}. @internal */
export const txflowInfoOptions = (
  client: PerpsSDKClient,
  options?: SDKRequestOptions
): InfoRequestOptions => ({
  signal: options?.signal,
  policy: resolveRetryPolicy(
    TXFLOW_RETRY_DEFAULTS,
    client.config.retry,
    TXFLOW_PROVIDER_KEY
  ),
  fetchImpl: client.config.fetch,
})

const venueError = (code: PerpsErrorCode, message: string): PerpsError => {
  const error = new PerpsError(code, message)
  error.tool = TXFLOW_PROVIDER_KEY
  return error
}

interface InfoEnvelope<T> {
  success: boolean
  code: number
  data?: T
  message?: string
}

/**
 * POST a read to TxFlow's `/info` and return the `data` of its
 * `{ success, code, data }` envelope.
 *
 * A non-2xx status, or an envelope with `success: false`, throws a
 * {@link PerpsError} tagged with the TxFlow provider key. A transport failure
 * or a body that is not JSON throws `ServerError`. A caller abort rejects
 * untouched.
 *
 * @public
 */
export async function infoRequest<T>(
  apiUrl: string,
  body: Record<string, unknown>,
  options?: InfoRequestOptions
): Promise<T> {
  const type = String(body.type)
  try {
    const response = await fetchWithRetry(
      `${apiUrl}/info`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-api-version': TXFLOW_API_VERSION,
        },
        body: JSON.stringify(body),
      },
      {
        policy: options?.policy ?? TXFLOW_RETRY_DEFAULTS,
        fetchImpl: options?.fetchImpl,
        signal: options?.signal,
      }
    )
    if (!response.ok) {
      throw venueError(
        errorCodeFromStatus(response.status, PerpsErrorCode.ThirdPartyError),
        `TxFlow ${type} read failed: ${response.status}`
      )
    }
    const envelope = (await response.json()) as InfoEnvelope<T>
    if (envelope.success !== true || envelope.data === undefined) {
      throw venueError(
        PerpsErrorCode.ThirdPartyError,
        `TxFlow ${type} read failed: ${envelope.message ?? `code ${envelope.code}`}`
      )
    }
    return envelope.data
  } catch (error) {
    if (
      error instanceof PerpsError ||
      isAbortRejection(error, options?.signal)
    ) {
      throw error
    }
    throw venueError(
      PerpsErrorCode.ServerError,
      error instanceof Error ? error.message : `TxFlow ${type} read failed`
    )
  }
}
