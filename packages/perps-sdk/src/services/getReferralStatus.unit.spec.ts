import type { ReferralStatus } from '@lifi/perps-types'
import { ReferralCodeRejection } from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { server } from '../../test/handlers.js'
import {
  createPerpsClient,
  DEFAULT_API_URL,
} from '../client/createPerpsClient.js'
import { getReferralStatus } from './getReferralStatus.js'

const ADDRESS = '0x1111111111111111111111111111111111111111' as const

const client = createPerpsClient({
  integrator: 'test-app',
  apiKey: 'test-key',
  retry: false,
})

const emptyStatus: ReferralStatus = {
  address: ADDRESS,
  termsVersion: 'v3',
  termsAccepted: false,
  ownedCodeEligibility: { eligible: false },
}

describe('getReferralStatus', () => {
  it('passes the address and candidate code as query params to GET /meta/referral', async () => {
    let params: URLSearchParams | undefined
    server.use(
      http.get(`${DEFAULT_API_URL}/meta/referral`, ({ request }) => {
        params = new URL(request.url).searchParams
        return HttpResponse.json(emptyStatus)
      })
    )

    await getReferralStatus(client, { address: ADDRESS, code: 'ABC123' })

    expect(params?.get('address')).toBe(ADDRESS)
    expect(params?.get('code')).toBe('ABC123')
  })

  it('omits the code param when no candidate is supplied', async () => {
    let params: URLSearchParams | undefined
    server.use(
      http.get(`${DEFAULT_API_URL}/meta/referral`, ({ request }) => {
        params = new URL(request.url).searchParams
        return HttpResponse.json(emptyStatus)
      })
    )

    await getReferralStatus(client, { address: ADDRESS })

    expect(params?.has('code')).toBe(false)
  })

  it('relays a combined onboarding requirement carrying both terms and a code', async () => {
    server.use(
      http.get(`${DEFAULT_API_URL}/meta/referral`, () =>
        HttpResponse.json({
          ...emptyStatus,
          candidate: {
            code: 'ABC123',
            valid: true,
            normalizedCode: 'ABC123',
          },
          onboarding: { termsVersion: 'v3', referralCode: 'ABC123' },
        } satisfies ReferralStatus)
      )
    )

    const status = await getReferralStatus(client, {
      address: ADDRESS,
      code: 'ABC123',
    })

    expect(status.onboarding).toEqual({
      termsVersion: 'v3',
      referralCode: 'ABC123',
    })
  })

  it('relays the backend rejection for an invalid candidate code', async () => {
    server.use(
      http.get(`${DEFAULT_API_URL}/meta/referral`, () =>
        HttpResponse.json({
          ...emptyStatus,
          candidate: {
            code: 'nope!',
            valid: false,
            rejection: ReferralCodeRejection.MALFORMED,
          },
          onboarding: { termsVersion: 'v3' },
        } satisfies ReferralStatus)
      )
    )

    const status = await getReferralStatus(client, {
      address: ADDRESS,
      code: 'nope!',
    })

    expect(status.candidate?.valid).toBe(false)
    expect(status.candidate?.rejection).toBe(ReferralCodeRejection.MALFORMED)
    expect(status.candidate?.normalizedCode).toBeUndefined()
    // The invalid candidate does not enter the step the address must sign.
    expect(status.onboarding?.referralCode).toBeUndefined()
  })
})
