import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import { createFetchMock, errorAnswer, okAnswer } from '../../test/fetchMock.js'
import { ExtendedApiClient, ExtendedApiError } from './apiClient.js'

const L1_HEADERS = {
  L1_SIGNATURE: 'abc',
  L1_MESSAGE_TIME: '2026-11-23T12:00:00Z',
}

describe('ExtendedApiClient headers', () => {
  it('sends the L1 headers under their Extended names without a proxy', async () => {
    const { fetchImpl, requests } = createFetchMock([okAnswer({})])
    const client = new ExtendedApiClient('https://venue.test', { fetchImpl })

    await client.send('POST', '/api/v1/user/account/api-key', {
      headers: L1_HEADERS,
    })

    expect(requests[0]!.headers).toMatchObject({
      l1_signature: 'abc',
      l1_message_time: '2026-11-23T12:00:00Z',
    })
  })

  it('renames the L1 headers without an underscore through a proxy', async () => {
    const { fetchImpl, requests } = createFetchMock([okAnswer({})])
    const client = new ExtendedApiClient('https://api.test/extended', {
      fetchImpl,
      proxied: true,
    })

    await client.send('POST', '/api/v1/user/account/api-key', {
      headers: L1_HEADERS,
      apiKey: 'key',
    })

    const { headers } = requests[0]!
    expect(headers).toMatchObject({
      'x-l1-signature': 'abc',
      'x-l1-message-time': '2026-11-23T12:00:00Z',
      'x-api-key': 'key',
    })
    expect(Object.keys(headers).some((name) => name.includes('_'))).toBe(false)
  })
})

describe('ExtendedApiClient paths', () => {
  it('sends through a relative proxy base', async () => {
    const { fetchImpl, requests } = createFetchMock([okAnswer([])])
    const client = new ExtendedApiClient('/api/perps/extended', {
      fetchImpl,
      proxied: true,
    })

    await client.send('GET', '/api/v1/user/account/api-keys')

    expect(requests[0]!.url).toBe(
      '/api/perps/extended/api/v1/user/account/api-keys'
    )
  })

  it.each([
    'https://venue.test',
    '/api/perps/extended',
  ])('refuses a path that leaves the base %s', async (baseUrl) => {
    const { fetchImpl, requests } = createFetchMock([])
    const client = new ExtendedApiClient(baseUrl, { fetchImpl })

    await expect(
      client.send('GET', '//attacker.test/api/v1/user/balance')
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
    expect(requests).toEqual([])
  })
})

describe('ExtendedApiClient 401', () => {
  const LIFI_401 = {
    status: 401,
    body: '{"code":2013,"message":"Invalid or unauthorized API key"}',
  }

  const request = async (proxied: boolean, answer: typeof LIFI_401) => {
    const { fetchImpl } = createFetchMock([answer])
    const onRefusedApiKey = vi.fn()
    const client = new ExtendedApiClient('https://api.test/extended', {
      fetchImpl,
      proxied,
      onRefusedApiKey,
    })
    const error = await client
      .send('GET', '/api/v1/user/balance', { apiKey: 'key' })
      .catch((caught: unknown) => caught)
    return { error, onRefusedApiKey }
  }

  it('reads a proxied 401 with an empty body as Extended refusing the key', async () => {
    const { error, onRefusedApiKey } = await request(true, {
      status: 401,
      body: '',
    })

    expect(error).toBeInstanceOf(ExtendedApiError)
    expect(error).toMatchObject({ code: PerpsErrorCode.Unauthorized })
    expect(onRefusedApiKey).toHaveBeenCalledWith('key')
  })

  it('reads a proxied 401 with a PerpsErrorBody as the LI.FI API refusing the request', async () => {
    const { error, onRefusedApiKey } = await request(true, LIFI_401)

    expect(error).not.toBeInstanceOf(ExtendedApiError)
    expect(error).toMatchObject({
      code: PerpsErrorCode.ThirdPartyError,
      message:
        'The LI.FI API refused the Extended /api/v1/user/balance request (2013): Invalid or unauthorized API key',
    })
    expect(onRefusedApiKey).not.toHaveBeenCalled()
  })

  it('reads a proxied 401 with a body that is not a PerpsErrorBody as the LI.FI API refusing the request', async () => {
    const { error, onRefusedApiKey } = await request(true, {
      status: 401,
      body: 'Unauthorized',
    })

    expect(error).not.toBeInstanceOf(ExtendedApiError)
    expect(error).toMatchObject({
      code: PerpsErrorCode.ThirdPartyError,
      message:
        'The LI.FI API refused the Extended /api/v1/user/balance request (401): Unauthorized',
    })
    expect(onRefusedApiKey).not.toHaveBeenCalled()
  })

  it('reads every direct 401 as Extended refusing the key', async () => {
    const { error, onRefusedApiKey } = await request(false, LIFI_401)

    expect(error).toBeInstanceOf(ExtendedApiError)
    expect(error).toMatchObject({ code: PerpsErrorCode.Unauthorized })
    expect(onRefusedApiKey).toHaveBeenCalledWith('key')
  })
})

describe('ExtendedApiClient refusals', () => {
  const refuse = async (answer: { status: number; body: string }) => {
    const { fetchImpl } = createFetchMock([answer])
    const client = new ExtendedApiClient('https://venue.test', { fetchImpl })
    return client
      .send('POST', '/api/v1/user/order', { apiKey: 'key' })
      .catch((caught: unknown) => caught)
  }

  it('gives a known code a plain message without the path or the code', async () => {
    const error = await refuse(errorAnswer(400, 1141, 'Invalid price value.'))

    expect(error).toBeInstanceOf(ExtendedApiError)
    expect(error).toMatchObject({
      code: PerpsErrorCode.ValidationError,
      venueCode: 1141,
      httpStatus: 400,
      message:
        'The limit price is too far from the mark price for Extended. Move it closer to the mark price.',
    })
  })

  it('classifies a known code by its meaning', async () => {
    const error = await refuse(
      errorAnswer(400, 1140, 'New order cost exceeds available balance')
    )

    expect(error).toMatchObject({
      code: PerpsErrorCode.InsufficientBalance,
      message: 'The order costs more than the available balance.',
    })
  })

  it("keeps an unknown code's venue message and drops the path and the code", async () => {
    const error = await refuse(errorAnswer(400, 1999, 'Something new'))

    expect(error).toMatchObject({
      code: PerpsErrorCode.ExchangeRejected,
      venueCode: 1999,
      message: 'Something new',
    })
  })

  it('keeps the diagnostic text when the outcome stays open', async () => {
    const error = await refuse(errorAnswer(500, 1141, 'Invalid price value.'))

    expect(error).toMatchObject({
      code: PerpsErrorCode.ThirdPartyError,
      message:
        'Extended /api/v1/user/order failed (1141): Invalid price value.',
    })
  })

  it('keeps the diagnostic text when the body names no error code', async () => {
    const error = await refuse({ status: 404, body: 'Not Found' })

    expect(error).toMatchObject({
      code: PerpsErrorCode.ExchangeRejected,
      message: 'Extended /api/v1/user/order failed (404): Not Found',
    })
  })
})
