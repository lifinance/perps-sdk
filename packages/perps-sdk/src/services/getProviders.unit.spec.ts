import {
  OrderSide,
  PerpsErrorCode,
  type ProviderCategory,
  type ProvidersResponse,
  type VenueFeeScheduleTier,
} from '@lifi/perps-types'
import { HttpResponse, http } from 'msw'
import { assert, describe, expect, it } from 'vitest'
import { mockProviders, server } from '../../test/handlers.js'
import {
  createPerpsClient,
  DEFAULT_API_URL,
} from '../client/createPerpsClient.js'
import {
  getBaseFeeTier,
  getProviders,
  resolveTakerRate,
} from './getProviders.js'

describe('resolveTakerRate', () => {
  const tier: VenueFeeScheduleTier = {
    id: '2',
    label: 'Tier 2',
    threshold: '>$5M',
    endsAt: null,
    note: null,
    taker: { perps: '0.00030', spot: null },
    takerByFeeGroup: { RWA: '0.00012', promo: '0' },
  }

  it('applies the selected tier and preserves an explicit zero', () => {
    expect(resolveTakerRate(tier, 'perps', 'RWA')).toBe('0.00012')
    expect(resolveTakerRate(tier, 'perps', 'promo')).toBe('0')
    expect(resolveTakerRate(tier, 'spot', 'RWA')).toBeNull()
  })

  it.each([
    undefined,
    'Crypto',
    'constructor',
  ])('keeps the trade type rate for group %s', (group) => {
    expect(resolveTakerRate(tier, 'perps', group)).toBe('0.00030')
  })

  it('uses the trade type rate for a tier without group rates', () => {
    const { takerByFeeGroup: _groups, ...defaults } = tier
    expect(resolveTakerRate(defaults, 'perps', 'RWA')).toBe('0.00030')
  })
})

describe('getProviders', () => {
  const client = createPerpsClient({
    integrator: 'test-app',
    apiKey: 'test-key',
  })

  it('should return list of providers', async () => {
    const result = await getProviders(client)

    expect(result).toEqual(mockProviders)
    expect(result.providers).toHaveLength(2)
    expect(result.providers.map((p) => p.key)).toEqual([
      'hyperliquid',
      'lighter',
    ])
  })

  it('should include setup descriptors for each provider', async () => {
    const result = await getProviders(client)

    expect(result.providers[0].setup).toBeDefined()
    expect(result.providers[0].setup).toHaveLength(3)
    expect(result.providers[0].setup.map((d) => d.options !== null)).toEqual([
      false,
      false,
      true,
    ])
  })

  it('returns the rules of each provider unchanged', async () => {
    const served: ProvidersResponse = {
      providers: [
        mockProviders.providers[1],
        {
          ...mockProviders.providers[0],
          key: 'announced',
          active: false,
          rules: null,
        },
      ],
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/providers`, () => HttpResponse.json(served))
    )

    const { providers } = await getProviders(client)

    expect(providers.map((provider) => provider.rules)).toStrictEqual([
      mockProviders.providers[1].rules,
      null,
    ])
    expect(providers[0].rules?.transfers.withdrawableAssetIds).toBeNull()
    expect(providers[0].rules?.fees).not.toHaveProperty('builderFeeSides')
    expect(providers[0].rules?.orders.trigger.marketSlippagePct).toEqual({
      min: '1',
      max: '10',
      step: '0.01',
      default: '1',
    })
  })

  it('preserves explicit builder fee sides for each trade type', async () => {
    const base = mockProviders.providers[0]
    assert(base.rules !== null)
    const builderFeeSides = {
      perps: [OrderSide.BUY, OrderSide.SELL],
      spot: [OrderSide.SELL],
    }
    const served: ProvidersResponse = {
      providers: [
        {
          ...base,
          rules: {
            ...base.rules,
            fees: { ...base.rules.fees, builderFeeSides },
          },
        },
      ],
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/providers`, () => HttpResponse.json(served))
    )

    const { providers } = await getProviders(client)
    expect(providers[0].rules?.fees.builderFeeSides).toEqual(builderFeeSides)
  })

  it.each([
    'announced',
    'not-listed',
  ])('rejects a base tier read when %s has no schedule', async (key) => {
    const served: ProvidersResponse = {
      providers: [
        {
          ...mockProviders.providers[0],
          key: 'announced',
          active: false,
          rules: null,
        },
      ],
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/providers`, () => HttpResponse.json(served))
    )
    await expect(getBaseFeeTier(client, key, 'perps')).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      tool: key,
    })
  })

  it('uses the trade type rate when the backend sends a null group rate', async () => {
    const provider = structuredClone(mockProviders.providers[0])
    assert(provider.rules)
    const tier = provider.rules.fees.schedule.tiers[0]
    tier.taker.perps = '0.00035'
    Object.assign(tier, { takerByFeeGroup: { RWA: null } })
    server.use(
      http.get(`${DEFAULT_API_URL}/providers`, () =>
        HttpResponse.json({ providers: [provider] })
      )
    )

    await expect(
      getBaseFeeTier(client, provider.key, 'perps', { feeGroup: 'RWA' })
    ).resolves.toMatchObject({ taker: '0.00035' })
  })

  it('uses the full range list only when the backend omits the portfolio rule', async () => {
    const base = mockProviders.providers[0]
    assert(base.rules !== null)
    const { portfolio: _portfolio, ...rules } = base.rules
    const served: ProvidersResponse = {
      providers: [
        { ...base, rules },
        {
          ...base,
          key: 'ondo',
          rules: {
            ...rules,
            portfolio: { historyRanges: ['7d', '30d', 'all'] },
          },
        },
        {
          ...base,
          key: 'extended',
          rules: { ...rules, portfolio: { historyRanges: [] } },
        },
      ],
    }
    server.use(
      http.get(`${DEFAULT_API_URL}/providers`, () => HttpResponse.json(served))
    )

    const { providers } = await getProviders(client)

    expect(
      providers.map(({ rules }) => rules?.portfolio?.historyRanges)
    ).toEqual([['24h', '7d', '30d', 'all'], ['7d', '30d', 'all'], []])
  })

  describe('collateralLedgerDecimals', () => {
    const usdc = {
      providerId: 'hyperliquid',
      id: '0',
      displaySymbol: 'USDC',
      logoURI: 'https://example.com/usdc.png',
      decimals: 8,
    }

    const serveCategories = (categories: ProviderCategory[]) => {
      const served: ProvidersResponse = {
        providers: [{ ...mockProviders.providers[0], categories }],
      }
      server.use(
        http.get(`${DEFAULT_API_URL}/providers`, () =>
          HttpResponse.json(served)
        )
      )
    }

    it('keeps the ledger precision that the backend returns', async () => {
      serveCategories([
        { id: 'hyperliquid', quoteAsset: usdc, collateralLedgerDecimals: 6 },
        { id: 'spot', quoteAsset: null },
      ])

      const [category, spot] = (await getProviders(client)).providers[0]
        .categories

      expect(category.collateralLedgerDecimals).toBe(6)
      expect(category.quoteAsset?.decimals).toBe(8)
      expect(spot).toEqual({ id: 'spot', quoteAsset: null })
    })

    it('does not take a value from quoteAsset.decimals when the field is absent', async () => {
      serveCategories([{ id: 'hyperliquid', quoteAsset: usdc }])

      const [category] = (await getProviders(client)).providers[0].categories

      expect(category).toEqual({ id: 'hyperliquid', quoteAsset: usdc })
      expect(category).not.toHaveProperty('collateralLedgerDecimals')
    })
  })

  it('should support AbortSignal', async () => {
    const controller = new AbortController()
    controller.abort()

    await expect(
      getProviders(client, { signal: controller.signal })
    ).rejects.toThrow()
  })
})
