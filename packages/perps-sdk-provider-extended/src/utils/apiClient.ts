import {
  DISABLED_RETRY,
  errorCodeFromStatus,
  fetchWithRetry,
  PerpsError,
  type ResolvedRetryPolicy,
} from '@lifi/perps-sdk'
import { type PerpsErrorBody, PerpsErrorCode } from '@lifi/perps-types'
import {
  EXTENDED_DEFAULT_PAGE_LIMIT,
  EXTENDED_MAX_PAGE_REQUESTS,
  EXTENDED_USER_AGENT,
} from '../constants.js'
import { extendedErrorFromBody } from './extendedErrorCode.js'
import { parseVenueJson } from './parseVenueJson.js'

/** @internal */
export type ExtendedHttpMethod = 'GET' | 'POST' | 'PATCH' | 'DELETE'

/**
 * Extended answered with a failure: a non-2xx status or an `ERROR` envelope.
 * `code` is `ExchangeRejected`, `Unauthorized` or `RateLimitExceeded` when
 * Extended refused the request, and `ThirdPartyError` when the outcome stays
 * open (a 5xx, or a 2xx without an `OK` envelope). A 4xx whose body names an
 * Extended error code carries a plain message without the path or the code.
 *
 * @public
 */
export class ExtendedApiError extends PerpsError {
  /** Extended's numeric error code, for example `1140`, when the body has one. */
  readonly venueCode: number | undefined
  readonly httpStatus: number

  constructor(
    message: string,
    httpStatus: number,
    venueCode: number | undefined,
    code: PerpsErrorCode
  ) {
    super(code, message)
    this.httpStatus = httpStatus
    this.venueCode = venueCode
  }
}

/**
 * The LI.FI API refused a proxied request before it reached Extended, so
 * Extended did not act on it. `code` is `ThirdPartyError`.
 *
 * @internal
 */
export class LifiApiRefusalError extends PerpsError {
  constructor(message: string) {
    super(PerpsErrorCode.ThirdPartyError, message)
  }
}

/** @internal */
export const EXTENDED_RETRY_DEFAULTS: ResolvedRetryPolicy = {
  enabled: true,
  maxAttempts: 2,
  baseDelayMs: 1_000,
  maxDelayMs: 30_000,
  respectRetryAfter: true,
  classify: ({ response }) => {
    if (response.status === 429) {
      return 'retry-rate-limit'
    }
    if ([502, 503, 504].includes(response.status)) {
      return 'retry-server'
    }
    return 'fail'
  },
}

/** @internal */
export interface ExtendedApiClientOptions {
  signal?: AbortSignal
  policy?: ResolvedRetryPolicy
  fetchImpl?: typeof fetch
  /** `baseUrl` is a proxy, so headers with an underscore get a proxy-safe name. */
  proxied?: boolean
  /** Called with the `X-Api-Key` of a request that Extended answered with 401. */
  onRefusedApiKey?: (apiKey: string) => void
}

// Proxies such as nginx drop header names with an underscore by default. The
// LI.FI proxy renames these back before it calls Extended.
const PROXY_HEADER_NAMES: Readonly<Record<string, string>> = {
  L1_SIGNATURE: 'X-L1-Signature',
  L1_MESSAGE_TIME: 'X-L1-Message-Time',
}

const renameForProxy = (
  headers: Record<string, string>
): Record<string, string> =>
  Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      PROXY_HEADER_NAMES[name] ?? name,
      value,
    ])
  )

/** @internal */
export interface ExtendedRequestOptions {
  body?: unknown
  /** The account's API key, sent as `X-Api-Key`. */
  apiKey?: string
  headers?: Record<string, string>
  /** The response carries a secret, so errors leave its body out. */
  secretResponse?: boolean
}

interface ExtendedEnvelope {
  status?: unknown
  data?: unknown
  error?: { code?: unknown; message?: unknown }
  pagination?: { cursor?: unknown }
}

/** One page of a paginated Extended response. @internal */
export interface ExtendedPage<T> {
  data: T[]
  /** Id after which the next page starts; absent on the last page. */
  cursor: string | undefined
}

const bodyPreview = (text: string): string =>
  text.trim() === '' ? 'empty body' : text.slice(0, 200)

const parseBody = (text: string): ExtendedEnvelope | undefined => {
  try {
    const data = parseVenueJson(text)
    return typeof data === 'object' && data !== null
      ? (data as ExtendedEnvelope)
      : undefined
  } catch {
    return undefined
  }
}

/**
 * HTTP boundary against Extended's REST API, directly or through a proxy that
 * forwards the request as it is. The client unwraps `data` from an `OK` envelope and throws
 * {@link ExtendedApiError} for every answer that is not a success. A proxied
 * 401 with a body comes from the LI.FI API, not Extended, and throws a
 * `ThirdPartyError` instead. Only GET requests are retried, because Extended
 * writes are not idempotent.
 *
 * @public
 */
export class ExtendedApiClient {
  private readonly baseUrl: string
  private readonly signal: AbortSignal | undefined
  private readonly policy: ResolvedRetryPolicy
  private readonly fetchImpl: typeof fetch | undefined
  private readonly proxied: boolean
  private readonly onRefusedApiKey: ((apiKey: string) => void) | undefined

  constructor(baseUrl: string, options?: ExtendedApiClientOptions) {
    this.baseUrl = baseUrl.replace(/\/$/, '')
    this.signal = options?.signal
    this.policy = options?.policy ?? EXTENDED_RETRY_DEFAULTS
    this.fetchImpl = options?.fetchImpl
    this.proxied = options?.proxied ?? false
    this.onRefusedApiKey = options?.onRefusedApiKey
  }

  async send<T>(
    method: ExtendedHttpMethod,
    path: string,
    options?: ExtendedRequestOptions
  ): Promise<T> {
    const envelope = await this.request(method, path, options)
    return envelope.data as T
  }

  /** GET a paginated route; the data ends at a page without a cursor or an empty page. */
  async getPage<T>(
    path: string,
    apiKey: string,
    params: Record<string, string | number | undefined>
  ): Promise<ExtendedPage<T>> {
    const limit = params.limit ?? EXTENDED_DEFAULT_PAGE_LIMIT
    const query = Object.entries({ ...params, limit })
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`)
      .join('&')
    const envelope = await this.request(
      'GET',
      query === '' ? path : `${path}?${query}`,
      { apiKey }
    )
    const data = Array.isArray(envelope.data) ? (envelope.data as T[]) : []
    const cursor = envelope.pagination?.cursor
    // Extended caps some routes below `limit`, so a short page is not the last one.
    if (cursor === undefined || cursor === null || data.length === 0) {
      return { data, cursor: undefined }
    }
    if (typeof cursor !== 'string' && typeof cursor !== 'number') {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Extended returned an invalid cursor on ${path}.`
      )
    }
    return { data, cursor: String(cursor) }
  }

  /**
   * Page through a newest-first route until `limit` items are on the page,
   * `take` returns `'stop'`, the data ends, or {@link EXTENDED_MAX_PAGE_REQUESTS}
   * requests ran. `onPage` counts the caller's items already on the page.
   * Assumes the venue cursor is a row id: `cursor` is the id of the last row
   * consumed, so a cursor walk takes each row once. `hasMore` without a
   * `cursor` means the first row did not fit: resume from the start.
   */
  async walkPages<T extends { id: string | number }, U>(
    path: string,
    apiKey: string,
    params: Record<string, string | number | undefined>,
    limit: number,
    take: (row: T) => U[] | 'stop',
    onPage = 0
  ): Promise<{ items: U[]; cursor: string | undefined; hasMore: boolean }> {
    const items: U[] = []
    let cursor = params.cursor
    let lastId = params.cursor === undefined ? undefined : String(params.cursor)
    const stopped = () => ({ items, cursor: lastId, hasMore: true })
    const ended = () => ({ items, cursor: undefined, hasMore: false })
    for (let request = 0; request < EXTENDED_MAX_PAGE_REQUESTS; request++) {
      const page = await this.getPage<T>(path, apiKey, {
        ...params,
        cursor,
        limit: limit - onPage,
      })
      for (const row of page.data) {
        const taken = take(row)
        if (taken === 'stop') {
          return ended()
        }
        const count = onPage + items.length
        if (count > 0 && count + taken.length > limit) {
          return stopped()
        }
        items.push(...taken)
        lastId = String(row.id)
        if (onPage + items.length >= limit) {
          return stopped()
        }
      }
      if (page.cursor === undefined) {
        return ended()
      }
      cursor = page.cursor
      lastId = page.cursor
    }
    return stopped()
  }

  private async request(
    method: ExtendedHttpMethod,
    path: string,
    options?: ExtendedRequestOptions
  ): Promise<ExtendedEnvelope> {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': EXTENDED_USER_AGENT,
      ...(options?.headers !== undefined &&
        (this.proxied ? renameForProxy(options.headers) : options.headers)),
    }
    if (options?.apiKey !== undefined) {
      headers['X-Api-Key'] = options.apiKey
    }
    const init: RequestInit = { method, headers }
    if (options?.body !== undefined) {
      headers['Content-Type'] = 'application/json'
      init.body = JSON.stringify(options.body)
    }
    const response = await fetchWithRetry(this.urlOf(path), init, {
      policy: method === 'GET' ? this.policy : DISABLED_RETRY,
      fetchImpl: this.fetchImpl,
      signal: this.signal,
    })
    const text = await response.text()
    const secret = options?.secretResponse === true
    if (response.status === 401) {
      // Extended answers a refused key with an empty body; every 401 of the
      // LI.FI API itself has a JSON body.
      if (this.proxied && text.trim() !== '') {
        throw lifiApiRefusal(path, text, secret)
      }
      if (options?.apiKey !== undefined) {
        this.onRefusedApiKey?.(options.apiKey)
      }
    }
    return unwrap(
      path,
      response.status,
      parseBody(text),
      secret ? undefined : text
    )
  }

  /** A path that does not start with one `/` could name another host. */
  private urlOf(path: string): string {
    const url = `${this.baseUrl}${path}`
    // A relative proxy base (`/api/perps/extended`) needs a placeholder origin to parse.
    const placeholder = 'http://relative.invalid'
    if (
      !path.startsWith('/') ||
      path.startsWith('//') ||
      new URL(url, placeholder).origin !==
        new URL(this.baseUrl, placeholder).origin
    ) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Extended request path '${path}' leaves the Extended host.`
      )
    }
    return url
  }
}

function lifiApiRefusal(
  path: string,
  text: string,
  secret: boolean
): LifiApiRefusalError {
  const body = parseLifiErrorBody(text)
  const detail =
    body !== undefined
      ? `(${body.code}): ${body.message}`
      : `(401): ${secret ? 'body withheld' : bodyPreview(text)}`
  return new LifiApiRefusalError(
    `The LI.FI API refused the Extended ${path} request ${detail}`
  )
}

const parseLifiErrorBody = (text: string): PerpsErrorBody | undefined => {
  try {
    const body: unknown = JSON.parse(text)
    return typeof body === 'object' &&
      body !== null &&
      typeof (body as PerpsErrorBody).code === 'number' &&
      typeof (body as PerpsErrorBody).message === 'string'
      ? (body as PerpsErrorBody)
      : undefined
  } catch {
    return undefined
  }
}

function unwrap(
  path: string,
  httpStatus: number,
  envelope: ExtendedEnvelope | undefined,
  previewText: string | undefined
): ExtendedEnvelope {
  if (httpStatus >= 200 && httpStatus < 300 && envelope?.status === 'OK') {
    return envelope
  }
  const venueCode =
    typeof envelope?.error?.code === 'number' ? envelope.error.code : undefined
  const venueMessage =
    typeof envelope?.error?.message === 'string'
      ? envelope.error.message
      : previewText === undefined
        ? 'body withheld'
        : bodyPreview(previewText)
  if (httpStatus < 300 || httpStatus >= 500) {
    throw new ExtendedApiError(
      `Extended ${path} failed (${venueCode ?? httpStatus}): ${venueMessage}`,
      httpStatus,
      venueCode,
      PerpsErrorCode.ThirdPartyError
    )
  }
  const statusCode = errorCodeFromStatus(
    httpStatus,
    PerpsErrorCode.ExchangeRejected,
    { 401: PerpsErrorCode.Unauthorized }
  )
  // A refusal reads as the venue's sentence; the path and code stay on the error's fields.
  if (venueCode !== undefined && typeof envelope?.error?.message === 'string') {
    const known = extendedErrorFromBody(venueCode)
    throw new ExtendedApiError(
      known?.message ?? envelope.error.message,
      httpStatus,
      venueCode,
      known?.code ?? statusCode
    )
  }
  throw new ExtendedApiError(
    `Extended ${path} failed (${venueCode ?? httpStatus}): ${venueMessage}`,
    httpStatus,
    venueCode,
    statusCode
  )
}
