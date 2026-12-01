import { PerpsErrorCode } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import type { PerpsSDKClient } from '../types/provider.js'
import { ProviderContextRef } from './providerContext.js'

describe('ProviderContextRef', () => {
  it('names the factory when it is read before binding', () => {
    const ref = new ProviderContextRef('https://venue.test', 'venueProvider')

    expect(() => ref.require()).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.SDKError,
        message:
          'venueProvider used before binding. Register it via ' +
          'createPerpsClient({ providers: [venueProvider()] }).',
      })
    )
  })

  it('gives the bound client with the venue URL', () => {
    const ref = new ProviderContextRef('https://venue.test', 'venueProvider')
    const client = { config: { apiUrl: 'https://backend.test' } }

    ref.bind(client as PerpsSDKClient)

    expect(ref.require()).toEqual({ client, apiUrl: 'https://venue.test' })
  })
})
