import {
  type ReferralActivityResponse,
  ReferralCodeRejection,
  type ReferralStatus,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { describe, expect, expectTypeOf, it } from 'vitest'
import { mockMeta, mockTermsNotAccepted, server } from '../../test/handlers.js'
import {
  createPerpsClient,
  DEFAULT_API_URL,
} from '../client/createPerpsClient.js'
import type {
  Meta,
  Notice,
  NoticeAffectedComponent,
  NoticeKind,
  NoticeSeverity,
  NoticeSource,
  NoticeStatus,
} from '../index.js'
import { getMeta } from './getMeta.js'
import { getReferralActivity } from './getReferralActivity.js'
import { getReferralStatus } from './getReferralStatus.js'
import { getTermsAcceptance } from './getTermsAcceptance.js'

const legacyNotice: Notice = {
  timestamp: 1735689600000,
  title: 'Scheduled maintenance',
  message: 'Trading paused 02:00–03:00 UTC for an upgrade.',
  link: 'https://status.li.fi/maintenance',
}

const providerMaintenanceNotice: Notice = {
  timestamp: 1767225600000,
  title: 'Hyperliquid scheduled maintenance',
  message: 'Hyperliquid order entry pauses during the network upgrade.',
  link: 'https://hyperliquid.statuspage.io/incidents/abc123',
  id: 'notice-42',
  revision: 'r3',
  providerKeys: ['hyperliquid'],
  kind: 'maintenance',
  status: 'upcoming',
  severity: 'warning',
  validFrom: 1767225600000,
  validTo: 1767398400000,
  startsAt: 1767312000000,
  endsAt: 1767319200000,
  affectedComponents: [
    { id: 'cmp-api', name: 'API', status: 'under_maintenance' },
    { id: 'cmp-ws', name: 'WebSocket' },
  ],
  source: {
    eventId: 'abc123',
    url: 'https://hyperliquid.statuspage.io/incidents/abc123',
  },
  sourceUpdatedAt: 1767225000000,
  lastCheckedAt: 1767225500000,
  sourceStale: false,
}

describe('getMeta', () => {
  const client = createPerpsClient({
    integrator: 'test-app',
    apiKey: 'test-key',
  })

  it('should return platform version and notices', async () => {
    const result = await getMeta(client)

    expect(result).toEqual(mockMeta)
    expect(result.version).toBe('1.4.2')
    expect(result.notices).toHaveLength(2)
  })

  it('returns global and provider-scoped notices as served, without visibility filtering', async () => {
    const expiredNotice: Notice = {
      ...providerMaintenanceNotice,
      id: 'notice-7',
      status: 'resolved',
      resolvedAt: 1735700000000,
      validTo: 1735786400000,
    }
    const served: Meta = {
      version: '1.5.0',
      notices: [legacyNotice, providerMaintenanceNotice, expiredNotice],
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/meta`, () => HttpResponse.json(served))
    )

    const result = await getMeta(client)

    expect(result).toEqual(served)
  })

  it('should support AbortSignal', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(
      getMeta(client, { signal: controller.signal })
    ).rejects.toThrow()
  })
})

describe('Notice contract', () => {
  it('keeps every extension optional, so a legacy notice stays assignable', () => {
    expectTypeOf<Meta>().toEqualTypeOf<{
      version: string
      notices: Notice[]
    }>()
    expectTypeOf(getMeta).returns.resolves.toEqualTypeOf<Meta>()
    expectTypeOf(legacyNotice).toEqualTypeOf<Notice>()
    expectTypeOf<
      Pick<Notice, 'timestamp' | 'title' | 'message' | 'link'>
    >().toEqualTypeOf<{
      timestamp: number
      title: string
      message: string
      link?: string
    }>()
    expectTypeOf<
      Omit<Notice, 'timestamp' | 'title' | 'message'>
    >().toEqualTypeOf<
      Partial<Omit<Notice, 'timestamp' | 'title' | 'message'>>
    >()
  })

  it('types provider scope, lifecycle, times, and source context', () => {
    expectTypeOf(providerMaintenanceNotice).toEqualTypeOf<Notice>()
    expectTypeOf<Notice['providerKeys']>().toEqualTypeOf<string[] | undefined>()
    expectTypeOf<NoticeKind>().toEqualTypeOf<
      'info' | 'maintenance' | 'incident'
    >()
    expectTypeOf<NoticeStatus>().toEqualTypeOf<
      'upcoming' | 'active' | 'resolved'
    >()
    expectTypeOf<NoticeSeverity>().toEqualTypeOf<
      'info' | 'warning' | 'critical'
    >()
    expectTypeOf<
      Notice[
        | 'validFrom'
        | 'validTo'
        | 'startsAt'
        | 'endsAt'
        | 'resolvedAt'
        | 'sourceUpdatedAt'
        | 'lastCheckedAt']
    >().toEqualTypeOf<number | undefined>()
    expectTypeOf<NoticeAffectedComponent>().toEqualTypeOf<{
      id: string
      name: string
      status?: string
    }>()
    expectTypeOf<NoticeSource>().toEqualTypeOf<{
      eventId: string
      url: string
    }>()
  })
})

const UNACCEPTED_ADDRESS = '0x2222222222222222222222222222222222222222' as const

const client = createPerpsClient({
  integrator: 'test-app',
  apiKey: 'test-key',
  retry: false,
})

describe('getTermsAcceptance', () => {
  it('passes the address as a query param to GET /meta/terms', async () => {
    let queriedAddress: string | null = null
    server.use(
      http.get(`${DEFAULT_API_URL}/meta/terms`, ({ request }) => {
        queriedAddress = new URL(request.url).searchParams.get('address')
        return HttpResponse.json(mockTermsNotAccepted)
      })
    )

    await getTermsAcceptance(client, UNACCEPTED_ADDRESS)

    expect(queriedAddress).toBe(UNACCEPTED_ADDRESS)
  })
})

const ADDRESS = '0x1111111111111111111111111111111111111111' as const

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

const ATTACHED = '0x2222222222222222222222222222222222222222' as const

const emptyActivity: ReferralActivityResponse = {
  items: [],
  pagination: { limit: 0, hasMore: false },
}

describe('getReferralActivity', () => {
  it('passes address, limit, and cursor as query params to GET /meta/referral/activity', async () => {
    let params: URLSearchParams | undefined
    server.use(
      http.get(`${DEFAULT_API_URL}/meta/referral/activity`, ({ request }) => {
        params = new URL(request.url).searchParams
        return HttpResponse.json(emptyActivity)
      })
    )

    await getReferralActivity(client, {
      address: ADDRESS,
      limit: 50,
      cursor: 'abc',
    })

    expect(params?.get('address')).toBe(ADDRESS)
    expect(params?.get('limit')).toBe('50')
    expect(params?.get('cursor')).toBe('abc')
  })

  it('omits limit and cursor when they are not supplied', async () => {
    let params: URLSearchParams | undefined
    server.use(
      http.get(`${DEFAULT_API_URL}/meta/referral/activity`, ({ request }) => {
        params = new URL(request.url).searchParams
        return HttpResponse.json(emptyActivity)
      })
    )

    await getReferralActivity(client, { address: ADDRESS })

    expect(params?.has('limit')).toBe(false)
    expect(params?.has('cursor')).toBe(false)
  })

  it('relays the attachment records with their pagination cursor', async () => {
    const response: ReferralActivityResponse = {
      items: [
        {
          address: ATTACHED,
          attachedAt: 1_735_689_600_000,
          notional: '12500.5',
        },
      ],
      pagination: { limit: 1, hasMore: true, cursor: 'next' },
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/meta/referral/activity`, () =>
        HttpResponse.json(response)
      )
    )

    const activity = await getReferralActivity(client, {
      address: ADDRESS,
      limit: 1,
    })

    expect(activity).toEqual(response)
  })
})
