import { HttpResponse, http } from 'msw'
import { describe, expect, it } from 'vitest'
import { mockTermsNotAccepted, server } from '../../test/handlers.js'
import {
  createPerpsClient,
  DEFAULT_API_URL,
} from '../client/createPerpsClient.js'
import { getTermsAcceptance } from './getTermsAcceptance.js'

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
