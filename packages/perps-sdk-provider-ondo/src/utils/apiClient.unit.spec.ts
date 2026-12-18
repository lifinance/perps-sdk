import type { ResolvedRetryPolicy } from '@lifi/perps-sdk'
import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import type { OndoAuthToken, OndoGenericResponse } from '../types/auth.js'
import {
  ONDO_RETRY_DEFAULTS,
  OndoApiClient,
  OndoApiError,
  OndoSessionExpiredError,
} from './apiClient.js'

import { ondoErrorFromBody } from './ondoErrorCode.js'

const BASE_URL = 'https://api.ondoperps-sandbox.xyz'

const AUTH_TOKEN_FIXTURE: OndoAuthToken = {
  identifier: '0x1111111111111111111111111111111111111111',
  authType: 'erc4361',
  accountId: 'acct-1',
  issuedAtSecs: 1_750_000_000,
  expirationSecs: 1_750_086_400,
  token: 'ondo-jwt-token',
}

const jsonResponse = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })

const envelope = <T>(result: T): OndoGenericResponse<T> => ({
  success: true,
  result,
})

const zeroDelayRetry: ResolvedRetryPolicy = {
  enabled: true,
  maxAttempts: 2,
  baseDelayMs: 0,
  maxDelayMs: 0,
  respectRetryAfter: false,
  classify: ({ response }) =>
    response.status === 503 ? 'retry-server' : 'fail',
}

/** Keeps a policy's own `classify` and `maxAttempts` while removing the wall-clock backoff. */
const withoutBackoff = (policy: ResolvedRetryPolicy): ResolvedRetryPolicy => ({
  ...policy,
  baseDelayMs: 0,
  maxDelayMs: 0,
  respectRetryAfter: false,
})

const createClient = (
  responses: Response[],
  options?: { policy?: ResolvedRetryPolicy }
) => {
  const fetchImpl = vi.fn<typeof fetch>()
  for (const response of responses) {
    fetchImpl.mockResolvedValueOnce(response)
  }
  const client = new OndoApiClient(BASE_URL, {
    fetchImpl,
    policy: options?.policy ?? zeroDelayRetry,
  })
  return { client, fetchImpl }
}

const requestHeaders = (fetchImpl: ReturnType<typeof vi.fn>, call = 0) => {
  const init = fetchImpl.mock.calls[call]?.[1] as RequestInit | undefined
  return new Headers(init?.headers)
}

describe('OndoApiClient', () => {
  it('unwraps the GenericResponse envelope on GET', async () => {
    const { client, fetchImpl } = createClient([
      jsonResponse(envelope(AUTH_TOKEN_FIXTURE)),
    ])

    const result = await client.get<OndoAuthToken>('/v1/auth/whoami')

    expect(result).toEqual(AUTH_TOKEN_FIXTURE)
    expect(fetchImpl).toHaveBeenCalledWith(
      `${BASE_URL}/v1/auth/whoami`,
      expect.anything()
    )
  })

  it('appends URL-encoded query params on GET', async () => {
    const { client, fetchImpl } = createClient([jsonResponse(envelope([]))])

    await client.get('/v1/perps/orders', {
      params: { market: 'BTC/USDC', limit: 50 },
    })

    expect(fetchImpl).toHaveBeenCalledWith(
      `${BASE_URL}/v1/perps/orders?market=BTC%2FUSDC&limit=50`,
      expect.anything()
    )
  })

  it('trims a trailing slash from the base URL', async () => {
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(envelope(null)))
    const client = new OndoApiClient(`${BASE_URL}/`, {
      fetchImpl,
      policy: zeroDelayRetry,
    })

    await client.get('/v1/perps/markets')

    expect(fetchImpl).toHaveBeenCalledWith(
      `${BASE_URL}/v1/perps/markets`,
      expect.anything()
    )
  })

  it('attaches Authorization: Bearer when an authToken is supplied', async () => {
    const { client, fetchImpl } = createClient([
      jsonResponse(envelope(null)),
      jsonResponse(envelope(null)),
    ])

    await client.get('/v1/perps/positions', { authToken: 'session-jwt' })
    await client.post(
      '/v1/perps/orders',
      { size: '1' },
      {
        authToken: 'session-jwt',
      }
    )

    expect(requestHeaders(fetchImpl, 0).get('authorization')).toBe(
      'Bearer session-jwt'
    )
    expect(requestHeaders(fetchImpl, 1).get('authorization')).toBe(
      'Bearer session-jwt'
    )
  })

  it.each([
    'https://other.example.invalid/resource',
    '//other.example.invalid/resource',
  ])('refuses the session request path %s before transport', async (path) => {
    const { client, fetchImpl } = createClient([])

    await expect(
      client.get(path, { authToken: 'session-jwt' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it('checks the origin when Authorization is supplied as a header', async () => {
    const { client, fetchImpl } = createClient([])

    await expect(
      client.send('GET', 'https://other.example.invalid/resource', {
        headers: { authorization: 'Bearer fixture-token' },
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it.each([
    '/v1/positions',
    '/@account',
    '/v1\\positions',
  ])('keeps the configured path prefix for the session request path %s', async (path) => {
    const baseUrl = 'https://ondo.example.invalid/service'
    const fetchImpl = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(jsonResponse(envelope('fixture-result')))
    const client = new OndoApiClient(baseUrl, { fetchImpl })

    await expect(client.get(path, { authToken: 'session-jwt' })).resolves.toBe(
      'fixture-result'
    )
    expect(fetchImpl.mock.calls[0]?.[0]).toBe(`${baseUrl}${path}`)
    expect(requestHeaders(fetchImpl).get('authorization')).toBe(
      'Bearer session-jwt'
    )
  })

  it.each([
    [
      'an HTTP redirect',
      () => Response.redirect(`${BASE_URL}/v1/perps/positions`, 307),
    ],
    [
      'an opaque redirect',
      () => {
        const response = Response.error()
        vi.spyOn(response, 'type', 'get').mockReturnValue('opaqueredirect')
        return response
      },
    ],
    [
      'a response marked as redirected',
      () => {
        const response = jsonResponse(envelope([]))
        vi.spyOn(response, 'redirected', 'get').mockReturnValue(true)
        return response
      },
    ],
    [
      'a response from another origin',
      () => {
        const response = jsonResponse(envelope([]))
        vi.spyOn(response, 'url', 'get').mockReturnValue(
          'https://other.example.invalid/v1/perps/positions'
        )
        return response
      },
    ],
  ] as const)('rejects %s without retrying a session request', async (_label, respond) => {
    const { client, fetchImpl } = createClient([respond()], {
      policy: { ...zeroDelayRetry, classify: () => 'retry-server' },
    })

    await expect(
      client.get('/v1/perps/positions', { authToken: 'session-jwt' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    expect(fetchImpl).toHaveBeenCalledExactlyOnceWith(
      `${BASE_URL}/v1/perps/positions`,
      expect.objectContaining({ redirect: 'manual' })
    )
  })

  it('sends no Authorization header for anonymous calls', async () => {
    const { client, fetchImpl } = createClient([jsonResponse(envelope(null))])

    await client.get('/v1/perps/markets')

    expect(requestHeaders(fetchImpl).get('authorization')).toBeNull()
    expect(fetchImpl.mock.calls[0]?.[1]?.redirect).toBeUndefined()
  })

  it('POSTs a JSON body with content-type and unwraps the result', async () => {
    const { client, fetchImpl } = createClient([
      jsonResponse(envelope(AUTH_TOKEN_FIXTURE)),
    ])

    const result = await client.post<OndoAuthToken>(
      '/v1/auth/erc-4361/login/complete_challenge',
      { id: 'challenge-1', signature: '0xsig' }
    )

    expect(result).toEqual(AUTH_TOKEN_FIXTURE)
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${BASE_URL}/v1/auth/erc-4361/login/complete_challenge`)
    expect(init.method).toBe('POST')
    expect(new Headers(init.headers).get('content-type')).toBe(
      'application/json'
    )
    expect(JSON.parse(init.body as string)).toEqual({
      id: 'challenge-1',
      signature: '0xsig',
    })
  })

  it('throws OndoApiError carrying error_code when success is false', async () => {
    const { client } = createClient([
      jsonResponse({
        success: false,
        error: 'order size below minimum',
        error_code: 'ORDER_SIZE_TOO_SMALL',
      }),
    ])

    const promise = client.post('/v1/perps/orders', {})
    await expect(promise).rejects.toBeInstanceOf(OndoApiError)
    await expect(promise).rejects.toMatchObject({
      code: PerpsErrorCode.ThirdPartyError,
      errorCode: 'ORDER_SIZE_TOO_SMALL',
      message: expect.stringContaining('order size below minimum'),
    })
  })

  it('maps the insufficient_margin error_code to InsufficientMargin', async () => {
    const { client } = createClient([
      jsonResponse(
        {
          success: false,
          error: 'reducing leverage with insufficient margin',
          error_code: 'insufficient_margin',
        },
        400
      ),
    ])

    const promise = client.post('/v1/perps/leverage', {})
    await expect(promise).rejects.toBeInstanceOf(OndoApiError)
    await expect(promise).rejects.toMatchObject({
      code: PerpsErrorCode.InsufficientMargin,
      errorCode: 'insufficient_margin',
    })
  })

  it('maps the clientOrderID_collision error_code to NonceAlreadyUsed', async () => {
    const { client } = createClient([
      jsonResponse({
        success: false,
        error: 'client order id already used',
        error_code: 'clientOrderID_collision',
      }),
    ])

    await expect(client.post('/v1/perps/orders', {})).rejects.toMatchObject({
      code: PerpsErrorCode.NonceAlreadyUsed,
      errorCode: 'clientOrderID_collision',
    })
  })

  it('maps the clientOrderID_collision error_code on a non-2xx status too', async () => {
    const { client } = createClient([
      jsonResponse(
        {
          success: false,
          error: 'client order id already used',
          error_code: 'clientOrderID_collision',
        },
        409
      ),
    ])

    await expect(client.post('/v1/perps/orders', {})).rejects.toMatchObject({
      code: PerpsErrorCode.NonceAlreadyUsed,
      errorCode: 'clientOrderID_collision',
    })
  })

  it('replaces the venue text with the classifier message for an address book error_code', async () => {
    const { client } = createClient([
      jsonResponse(
        {
          success: false,
          error: 'not found',
          error_code: 'withdrawal_address_not_found',
        },
        400
      ),
    ])

    await expect(
      client.post('/v1/auth/erc-4361/address_book/complete_challenge', {})
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SetupRequired,
      errorCode: 'withdrawal_address_not_found',
      message:
        'Ondo API error for /v1/auth/erc-4361/address_book/complete_challenge: withdrawal_address_not_found — The withdrawal destination is not in the Ondo address book. Add the withdrawal address first.',
    })
  })

  it('keeps the status-resolved code for an unrecognised error_code on a non-2xx status', async () => {
    const { client } = createClient([
      jsonResponse(
        {
          success: false,
          error: 'post only order has a match',
          error_code: 'post_only_has_match',
        },
        400
      ),
    ])

    await expect(client.post('/v1/perps/orders', {})).rejects.toMatchObject({
      code: PerpsErrorCode.ThirdPartyError,
      errorCode: 'post_only_has_match',
    })
  })

  it('throws OndoApiError on a non-2xx HTTP status', async () => {
    const { client } = createClient([
      jsonResponse({ success: false, error: 'internal' }, 500),
    ])

    const promise = client.get('/v1/perps/markets')
    await expect(promise).rejects.toBeInstanceOf(OndoApiError)
    await expect(promise).rejects.toMatchObject({
      code: PerpsErrorCode.ThirdPartyError,
      message: expect.stringContaining('500'),
    })
  })

  it('throws RateLimitExceeded on HTTP 429', async () => {
    const { client } = createClient([
      jsonResponse({ success: false, error: 'too many requests' }, 429),
    ])

    const promise = client.get('/v1/perps/markets')
    await expect(promise).rejects.toBeInstanceOf(OndoApiError)
    await expect(promise).rejects.toMatchObject({
      code: PerpsErrorCode.RateLimitExceeded,
      message: expect.stringContaining('429'),
    })
  })

  it('reports RateLimitExceeded after the 429 retry budget is exhausted', async () => {
    const { client, fetchImpl } = createClient(
      [
        jsonResponse({ success: false, error: 'too many requests' }, 429),
        jsonResponse({ success: false, error: 'too many requests' }, 429),
      ],
      { policy: withoutBackoff(ONDO_RETRY_DEFAULTS) }
    )

    const promise = client.get('/v1/perps/markets')
    await expect(promise).rejects.toBeInstanceOf(OndoApiError)
    await expect(promise).rejects.toMatchObject({
      code: PerpsErrorCode.RateLimitExceeded,
    })
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  it('keeps ThirdPartyError on a non-429 client error status', async () => {
    const { client } = createClient([
      jsonResponse({ success: false, error: 'bad request' }, 400),
    ])

    await expect(client.get('/v1/perps/markets')).rejects.toMatchObject({
      code: PerpsErrorCode.ThirdPartyError,
    })
  })

  it('throws OndoSessionExpiredError on HTTP 401', async () => {
    const { client } = createClient([
      jsonResponse({ success: false, error: 'token expired' }, 401),
    ])

    const promise = client.get('/v1/perps/positions', {
      authToken: 'stale-jwt',
    })
    await expect(promise).rejects.toBeInstanceOf(OndoSessionExpiredError)
    await expect(promise).rejects.toMatchObject({
      code: PerpsErrorCode.Unauthorized,
    })
  })

  it('throws OndoSessionExpiredError on HTTP 401 carrying a recognised error_code', async () => {
    const { client } = createClient([
      jsonResponse(
        {
          success: false,
          error: 'reducing leverage with insufficient margin',
          error_code: 'insufficient_margin',
        },
        401
      ),
    ])

    const promise = client.get('/v1/perps/positions', {
      authToken: 'stale-jwt',
    })
    await expect(promise).rejects.toBeInstanceOf(OndoSessionExpiredError)
    await expect(promise).rejects.toMatchObject({
      code: PerpsErrorCode.Unauthorized,
    })
  })

  it('throws OndoApiError when a 2xx body is not a GenericResponse envelope', async () => {
    const { client } = createClient([jsonResponse({ unexpected: true })])

    await expect(client.get('/v1/perps/markets')).rejects.toBeInstanceOf(
      OndoApiError
    )
  })

  it('returns the page result alongside pageInfo on getPage', async () => {
    const { client } = createClient([
      jsonResponse({
        success: true,
        result: [{ orderId: 'ord-1' }],
        pageInfo: { nextCursor: 'cur-2', prevCursor: 'cur-0' },
      }),
    ])

    const page = await client.getPage<{ orderId: string }>('/v1/perps/orders', {
      authToken: 'session-jwt',
    })

    expect(page.result).toEqual([{ orderId: 'ord-1' }])
    expect(page.pageInfo).toEqual({ nextCursor: 'cur-2', prevCursor: 'cur-0' })
  })

  it('normalizes a pageInfo-less page to an empty-cursor page', async () => {
    const { client } = createClient([
      jsonResponse({ success: true, result: [] }),
    ])

    const page = await client.getPage('/v1/perps/fills')

    expect(page.result).toEqual([])
    expect(page.pageInfo).toBeUndefined()
  })

  it('returns no cursor on getPage for an empty pageInfo cursor', async () => {
    const { client } = createClient([
      jsonResponse({
        success: true,
        result: [{ orderId: 'ord-1' }],
        pageInfo: { nextCursor: '', prevCursor: '' },
      }),
    ])

    const page = await client.getPage('/v1/perps/orders')

    expect(page.pageInfo).toEqual({})
  })

  it('throws OndoApiError when getPage sees success: false', async () => {
    const { client } = createClient([
      jsonResponse({ success: false, error: 'nope', error_code: 'BAD' }),
    ])

    await expect(client.getPage('/v1/perps/orders')).rejects.toBeInstanceOf(
      OndoApiError
    )
  })

  it('sends arbitrary-method requests with prebuilt headers via send', async () => {
    const { client, fetchImpl } = createClient([
      jsonResponse(envelope({ orderId: 'ord-1' })),
    ])

    const result = await client.send<{ orderId: string }>(
      'POST',
      '/v1/perps/orders',
      {
        body: { market: 'AAPL-USD.P', size: '1' },
        headers: { Authorization: 'Bearer prebuilt-jwt' },
      }
    )

    expect(result).toEqual({ orderId: 'ord-1' })
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit]
    expect(url).toBe(`${BASE_URL}/v1/perps/orders`)
    expect(init.method).toBe('POST')
    expect(init.redirect).toBe('manual')
    expect(new Headers(init.headers).get('authorization')).toBe(
      'Bearer prebuilt-jwt'
    )
    expect(JSON.parse(init.body as string)).toEqual({
      market: 'AAPL-USD.P',
      size: '1',
    })
  })

  it('supports JWT-authorized DELETE via send and never retries it', async () => {
    const { client, fetchImpl } = createClient([
      jsonResponse({ success: false, error: 'unavailable' }, 503),
      jsonResponse(envelope(null)),
    ])

    await expect(
      client.send('DELETE', '/v1/api_keys/key-1', {
        authToken: 'session-jwt',
      })
    ).rejects.toBeInstanceOf(OndoApiError)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
    expect((fetchImpl.mock.calls[0]?.[1] as RequestInit).method).toBe('DELETE')
    expect(requestHeaders(fetchImpl).get('authorization')).toBe(
      'Bearer session-jwt'
    )
  })

  it.each([
    undefined,
    'session-jwt',
  ])('retries GET on 503 per the injected policy (token: %s)', async (authToken) => {
    const { client, fetchImpl } = createClient([
      jsonResponse({ success: false, error: 'unavailable' }, 503),
      jsonResponse(envelope(AUTH_TOKEN_FIXTURE)),
    ])

    const result = await client.get<OndoAuthToken>('/v1/auth/whoami', {
      authToken,
    })

    expect(result).toEqual(AUTH_TOKEN_FIXTURE)
    expect(fetchImpl).toHaveBeenCalledTimes(2)
  })

  describe('a body that is not JSON', () => {
    const HTML_503 =
      '<html><head><title>503 Service Temporarily Unavailable</title></head><body>nginx</body></html>'

    const htmlResponse = (body: string, status: number): Response =>
      new Response(body, {
        status,
        headers: { 'Content-Type': 'text/html' },
      })

    const createClientRepeating = (response: () => Response) => {
      const fetchImpl = vi
        .fn<typeof fetch>()
        .mockImplementation(() => Promise.resolve(response()))
      const client = new OndoApiClient(BASE_URL, {
        fetchImpl,
        policy: zeroDelayRetry,
      })
      return { client, fetchImpl }
    }

    const calls: [string, (client: OndoApiClient) => Promise<unknown>][] = [
      ['get', (client) => client.get('/v1/perps/positions')],
      ['getPage', (client) => client.getPage('/v1/perps/orders')],
      ['send', (client) => client.send('DELETE', '/v1/api_keys/key-1')],
      ['post', (client) => client.post('/v1/perps/orders', {})],
    ]

    it.each(
      calls
    )('throws a ThirdPartyError OndoApiError with a body preview for an HTML 503 on %s', async (_name, call) => {
      const { client } = createClientRepeating(() =>
        htmlResponse(HTML_503, 503)
      )

      const promise = call(client)
      await expect(promise).rejects.toBeInstanceOf(OndoApiError)
      await expect(promise).rejects.toMatchObject({
        code: PerpsErrorCode.ThirdPartyError,
        errorCode: undefined,
        message: expect.stringContaining(
          '503 — <html><head><title>503 Service Temporarily Unavailable'
        ),
      })
    })

    it.each(
      calls
    )('throws a ThirdPartyError OndoApiError naming the empty body for an empty 502 on %s', async (_name, call) => {
      const { client } = createClientRepeating(
        () => new Response(null, { status: 502 })
      )

      const promise = call(client)
      await expect(promise).rejects.toBeInstanceOf(OndoApiError)
      await expect(promise).rejects.toMatchObject({
        code: PerpsErrorCode.ThirdPartyError,
        message: expect.stringContaining('502 — empty body'),
      })
    })

    it('keeps the status-resolved code for an HTML 429', async () => {
      const { client } = createClientRepeating(() =>
        htmlResponse('<html>Too Many Requests</html>', 429)
      )

      await expect(client.get('/v1/perps/positions')).rejects.toMatchObject({
        code: PerpsErrorCode.RateLimitExceeded,
      })
    })

    it('limits the body preview to 200 characters', async () => {
      const { client } = createClientRepeating(() =>
        htmlResponse(`<html>${'x'.repeat(500)}</html>`, 503)
      )

      const error = await client
        .get('/v1/perps/positions')
        .catch((e: unknown) => e)
      expect(error).toBeInstanceOf(OndoApiError)
      const preview = (error as OndoApiError).message.split('503 — ')[1]
      expect(preview).toHaveLength(200)
    })

    it('throws an unexpected-body OndoApiError for an HTML 200', async () => {
      const { client } = createClientRepeating(() =>
        htmlResponse('<html>challenge</html>', 200)
      )

      const promise = client.get('/v1/perps/positions')
      await expect(promise).rejects.toBeInstanceOf(OndoApiError)
      await expect(promise).rejects.toMatchObject({
        code: PerpsErrorCode.ThirdPartyError,
        message:
          'Ondo API returned an unexpected body for /v1/perps/positions: <html>challenge</html>',
      })
    })

    it('throws an unexpected-body OndoApiError for an empty 200', async () => {
      const { client } = createClientRepeating(
        () => new Response(null, { status: 200 })
      )

      await expect(client.post('/v1/perps/orders', {})).rejects.toMatchObject({
        code: PerpsErrorCode.ThirdPartyError,
        message:
          'Ondo API returned an unexpected body for /v1/perps/orders: empty body',
      })
    })

    it('throws OndoSessionExpiredError for an HTML 401', async () => {
      const { client } = createClientRepeating(() =>
        htmlResponse('<html>Unauthorized</html>', 401)
      )

      const promise = client.get('/v1/perps/positions', {
        authToken: 'stale-jwt',
      })
      await expect(promise).rejects.toBeInstanceOf(OndoSessionExpiredError)
      await expect(promise).rejects.toMatchObject({
        code: PerpsErrorCode.Unauthorized,
      })
    })
  })

  it('never retries POST, even when the policy would', async () => {
    const { client, fetchImpl } = createClient([
      jsonResponse({ success: false, error: 'unavailable' }, 503),
      jsonResponse(envelope(AUTH_TOKEN_FIXTURE)),
    ])

    await expect(
      client.post('/v1/perps/orders', { size: '1' })
    ).rejects.toBeInstanceOf(OndoApiError)
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  describe('an abort reason', () => {
    const abortReasons = [
      ['an Error', () => new Error('user cancelled')],
      [
        'a TimeoutError',
        () => new DOMException('signal timed out', 'TimeoutError'),
      ],
    ] as const

    const calls: [string, (client: OndoApiClient) => Promise<unknown>][] = [
      ['get', (client) => client.get('/v1/perps/positions')],
      ['post', (client) => client.post('/v1/perps/orders', {})],
    ]

    const cases = calls.flatMap(([method, call]) =>
      abortReasons.map(
        ([reasonName, createReason]) =>
          [method, reasonName, call, createReason] as const
      )
    )

    it.each(
      cases
    )('%s rejects with %s abort reason before the fetch', async (_method, _reasonName, call, createReason) => {
      const reason = createReason()
      const controller = new AbortController()
      controller.abort(reason)
      const fetchImpl = vi.fn<typeof fetch>()
      const client = new OndoApiClient(BASE_URL, {
        fetchImpl,
        signal: controller.signal,
      })

      await expect(call(client)).rejects.toBe(reason)
      expect(fetchImpl).not.toHaveBeenCalled()
    })

    it.each(
      cases
    )('%s rejects with %s abort reason during the fetch', async (_method, _reasonName, call, createReason) => {
      const reason = createReason()
      const controller = new AbortController()
      const fetchImpl = vi.fn<typeof fetch>(async () => {
        controller.abort(reason)
        throw reason
      })
      const client = new OndoApiClient(BASE_URL, {
        fetchImpl,
        signal: controller.signal,
      })

      await expect(call(client)).rejects.toBe(reason)
      expect(fetchImpl).toHaveBeenCalledTimes(1)
    })
  })
})

describe('ondoErrorFromBody', () => {
  it.each([
    undefined,
    'post_only_has_match',
    'api_key_not_found',
    'INSUFFICIENT_MARGIN',
  ])('returns undefined for %s', (errorCode) => {
    expect(ondoErrorFromBody(errorCode)).toBeUndefined()
  })
})
