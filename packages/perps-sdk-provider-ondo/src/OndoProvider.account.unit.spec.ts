import { createMemoryStorage, PerpsClient, PerpsError } from '@lifi/perps-sdk'
import {
  type AccountResponse,
  ActionRelay,
  ActionType,
  MarginMode,
  type OndoAccountBalance,
  PerpsErrorCode,
  PerpsSigner,
  PositionMarginAdjustment,
  PositionSide,
  type Provider,
  type SetupAction,
  SigningMethod,
  SPOT_CATEGORY_ID,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import { ONDO_RULES } from '../test/fixtures.js'
import {
  ACCOUNT_FEE_TIER,
  ACCOUNT_INFO_RESULT,
  ACCOUNT_PROVIDER_METADATA,
  ADDRESS,
  API_KEY,
  API_URL,
  AUTH_TOKEN,
  AUTH_TOKEN_EXPIRY,
  authHeaderOf,
  BALANCE_RESULT,
  DEPOSIT_ADDRESS,
  envelope,
  fetchMock,
  loggedInProvider,
  loggedOutProvider,
  MARK_PRICES_RESULT,
  MARKET_DISPLAY,
  MARKETS_RESPONSE,
  ONDO_COLLATERAL_ASSET,
  POSITION_RESULT,
  recorded,
  respond,
  STUB_CLIENT,
  venueMock,
} from '../test/OndoProviderFixtures.js'
import { OndoApiKeyStore } from './auth/OndoApiKeyStore.js'
import { OndoTokenStore } from './auth/OndoTokenStore.js'
import { ONDO_PROVIDER_KEY } from './constants.js'
import { ondoProvider } from './OndoProvider.js'
import type { OndoLeverage } from './types/wire.js'
import { OndoApiError } from './utils/apiClient.js'

const PERPS_MARKET_DISPLAY = {
  ...MARKET_DISPLAY,
  positionMarginAdjustment: PositionMarginAdjustment.NONE,
}

describe('Ondo market fee tiers', () => {
  it.each([
    ['AAPL-USD.P', 'ondo', { maker: '0.000135', taker: '0.000405' }],
    ['TSLA-USD.P', 'ondo', { maker: '-0.00003', taker: '0.00036' }],
    ['SPY-USDC', SPOT_CATEGORY_ID, { maker: '0.00015', taker: '0.000525' }],
  ])('returns the effective rates for %s', async (marketId, categoryId, expected) => {
    venueMock.referralResult = { code: 'K04HBJ', rebate: '0.1' }
    const { provider } = await loggedInProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId, categoryId },
      })
    ).resolves.toEqual(expected)
    expect(
      recorded
        .filter(({ url }) => url.endsWith('/v1/perps/fee_tier'))
        .map(authHeaderOf)
    ).toEqual([`Bearer ${AUTH_TOKEN.token}`])
  })

  it('preserves the rates for an authenticated account without a referral', async () => {
    venueMock.referralResult = null
    const { provider } = await loggedInProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      })
    ).resolves.toEqual({ maker: '0.00015', taker: '0.00045' })
  })

  it('rejects a market that has no entry in the venue response', async () => {
    const { provider } = await loggedInProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'SPY-USDC', categoryId: 'ondo' },
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('rejects a market when the venue omits its fee map', async () => {
    venueMock.accountFeeTierResult = {
      ...ACCOUNT_FEE_TIER,
      perpsFeesByMarket: undefined,
    }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.ValidationError,
      message: 'Ondo reports no fee rates for market AAPL-USD.P.',
      tool: ONDO_PROVIDER_KEY,
    })
  })

  it.each([
    '-0.01',
    '1.01',
  ])('rejects the out-of-range referral rebate %s', async (rebate) => {
    venueMock.referralResult = { code: 'K04HBJ', rebate }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: 'Ondo referral.rebate must be between 0 and 1.',
      tool: ONDO_PROVIDER_KEY,
    })
  })

  it('returns the backend base tier without an Ondo session', async () => {
    venueMock.providersResult = [
      {
        ...ACCOUNT_PROVIDER_METADATA,
        rules: {
          ...ONDO_RULES,
          fees: {
            ...ONDO_RULES.fees,
            schedule: {
              ...ONDO_RULES.fees.schedule,
              baseMaker: '0.0003',
              tiers: [
                {
                  ...ONDO_RULES.fees.schedule.tiers[0],
                  taker: { perps: '0.0007', spot: '0.0008' },
                },
                ...ONDO_RULES.fees.schedule.tiers,
              ],
            },
          },
        },
      },
    ]
    const provider = loggedOutProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'SPY-USDC', categoryId: SPOT_CATEGORY_ID },
      })
    ).resolves.toEqual({ maker: '0.0003', taker: '0.0008' })
    expect(recorded).toEqual([])
  })

  it('uses the base tier and removes the session when Ondo rejects it', async () => {
    const fetch = fetchMock.getMockImplementation()
    if (fetch === undefined) {
      throw new Error('Expected the venue fetch mock.')
    }
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) =>
        String(url).endsWith('/v1/perps/fee_tier')
          ? respond({ success: false, error: 'token expired' }, 401)
          : fetch(url, init)
    )
    const { provider, store } = await loggedInProvider()
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: 'AAPL-USD.P', categoryId: 'ondo' },
      })
    ).resolves.toEqual({ maker: '0.0002', taker: '0.0005' })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })
})

it('uses the public base taker rate for a quote even with an active session', async () => {
  const { provider } = await loggedInProvider()
  await expect(
    provider.getQuote({
      type: 'perps',
      symbol: 'AAPL',
      side: 'buy',
      size: '1000',
    })
  ).resolves.toMatchObject({ feeUsd: '0.5' })
  expect(recorded).toEqual([])
})

describe('OndoProvider — getMarginHealth (logged in)', () => {
  it.each([
    ['the venue margin ratio', '0.039'],
    ['the venue value for a margin balance of zero or below', '9999'],
  ])('returns %s', async (_, marginRatio) => {
    venueMock.balanceResult = { ...BALANCE_RESULT, marginRatio }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getMarginHealth!({ address: ADDRESS })
    ).resolves.toEqual({ ratio: marginRatio, liquidationThreshold: '1' })
  })
})

describe('OndoProvider — getAvailableToTrade (logged in)', () => {
  const read = async () => {
    const { provider } = await loggedInProvider()
    return provider.getAvailableToTrade!({
      address: ADDRESS,
      marketId: 'AAPL-USD.P',
    })
  }

  it('converts the percent100 tier into margin at the market leverage', async () => {
    // buy: 3 × 202.05 ÷ 5; sell: 12.5 × 202.05 ÷ 5.
    await expect(read()).resolves.toEqual({
      providerId: 'ondo',
      marketId: 'AAPL-USD.P',
      asset: {
        providerId: 'ondo',
        id: ONDO_COLLATERAL_ASSET.id,
        displaySymbol: ONDO_COLLATERAL_ASSET.displaySymbol,
        displayName: 'USD Coin from market metadata',
        logoURI: ONDO_COLLATERAL_ASSET.logoURI,
      },
      buy: '121.23',
      sell: '505.125',
    })
  })

  it('sends buffer=1 and the market on the max-order-size read', async () => {
    await read()
    const call = recorded.find((r) =>
      r.url.includes('/v1/perps/max_order_size')
    )
    const url = new URL(call!.url)
    expect(url.searchParams.get('market')).toBe('AAPL-USD.P')
    expect(url.searchParams.get('buffer')).toBe('1')
    expect(authHeaderOf(call!)).toBe(`Bearer ${AUTH_TOKEN.token}`)
  })

  it('reads the leverage for the requested market', async () => {
    await read()
    const call = recorded.find((r) => r.url.includes('/v1/perps/leverage'))
    expect(new URL(call!.url).searchParams.get('market')).toBe('AAPL-USD.P')
    expect(authHeaderOf(call!)).toBe(`Bearer ${AUTH_TOKEN.token}`)
  })

  it('returns zero on both sides on a venue insufficient_margin rejection', async () => {
    venueMock.maxOrderSizeResponse = {
      body: {
        success: false,
        error: 'insufficient margin',
        error_code: 'insufficient_margin',
      },
      status: 400,
    }
    await expect(read()).resolves.toEqual({
      providerId: 'ondo',
      marketId: 'AAPL-USD.P',
      asset: {
        providerId: 'ondo',
        id: ONDO_COLLATERAL_ASSET.id,
        displaySymbol: ONDO_COLLATERAL_ASSET.displaySymbol,
        displayName: 'USD Coin from market metadata',
        logoURI: ONDO_COLLATERAL_ASSET.logoURI,
      },
      buy: '0',
      sell: '0',
    })
  })

  it('returns zero on insufficient_margin even when the companion reads fail', async () => {
    venueMock.maxOrderSizeResponse = {
      body: {
        success: false,
        error: 'insufficient margin',
        error_code: 'insufficient_margin',
      },
      status: 400,
    }
    venueMock.markPricesResponse = {
      body: { success: false, error: 'forbidden', error_code: 'forbidden' },
      status: 403,
    }
    await expect(read()).resolves.toMatchObject({ buy: '0', sell: '0' })
  })

  it('rejects when the mark-price read fails on a non-zero result', async () => {
    venueMock.markPricesResponse = {
      body: { success: false, error: 'forbidden', error_code: 'forbidden' },
      status: 403,
    }
    const error = await read().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OndoApiError)
    expect(error).toMatchObject({ errorCode: 'forbidden' })
  })

  it('rejects any other venue error as an OndoApiError', async () => {
    venueMock.maxOrderSizeResponse = {
      body: {
        success: false,
        error: 'unknown market',
        error_code: 'invalid_market',
      },
      status: 400,
    }
    const error = await read().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OndoApiError)
    expect(error).toMatchObject({ errorCode: 'invalid_market' })
  })

  it('rejects when the venue returns no leverage row for the market', async () => {
    venueMock.leverageResponse = {
      body: envelope([{ market: 'TSLA-USD.P', leverage: '5' }]),
      status: 200,
    }
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: "Ondo returned no leverage for market 'AAPL-USD.P'",
      tool: 'ondo',
    })
  })

  it('rejects when the venue returns no mark price for the market', async () => {
    venueMock.markPricesResponse = {
      body: envelope({ 'TSLA-USD.P': MARK_PRICES_RESULT['TSLA-USD.P'] }),
      status: 200,
    }
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: "Ondo returned no mark price for market 'AAPL-USD.P'",
      tool: 'ondo',
    })
  })

  it('rejects an unknown market before any venue read', async () => {
    const { provider } = await loggedInProvider()
    await expect(
      provider.getAvailableToTrade!({ address: ADDRESS, marketId: 'NOPE' })
    ).rejects.toBeInstanceOf(PerpsError)
    expect(recorded).toHaveLength(0)
  })

  it('answers PerpsClient.getAvailableToTrade instead of the account fallback', async () => {
    const storage = createMemoryStorage()
    await new OndoTokenStore(storage, API_URL).set(ADDRESS, AUTH_TOKEN)
    const client = new PerpsClient({
      integrator: 'test-app',
      apiKey: 'test-key',
      apiUrl: STUB_CLIENT.config.apiUrl,
      providers: [ondoProvider({ apiUrl: API_URL, storage })],
    })

    const result = await client.getAvailableToTrade({
      provider: 'ondo',
      address: ADDRESS,
      marketId: 'AAPL-USD.P',
    })

    expect(result).toMatchObject({ buy: '121.23', sell: '505.125' })
    expect(result.buy).not.toBe(BALANCE_RESULT.availableMargin)
    expect(recorded.some((r) => r.url.includes('/v1/perps/balance'))).toBe(
      false
    )
  })
})

describe('OndoProvider — getMarketSettings', () => {
  const perpsMarket = { marketId: 'AAPL-USD.P', categoryId: 'ondo' }
  const read = async () => {
    const { provider } = await loggedInProvider()
    return provider.getMarketSettings({ address: ADDRESS, market: perpsMarket })
  }
  const leverageRows = (rows: OndoLeverage[]) => {
    venueMock.leverageResponse = { body: envelope(rows), status: 200 }
  }

  it('resolves the stored leverage with cross margin', async () => {
    await expect(read()).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '5',
    })
    const call = recorded.find((r) => r.url.includes('/v1/perps/leverage'))
    expect(new URL(call!.url).searchParams.get('market')).toBe('AAPL-USD.P')
    expect(authHeaderOf(call!)).toBe(`Bearer ${AUTH_TOKEN.token}`)
  })

  it('keeps a fractional leverage string exactly', async () => {
    leverageRows([{ market: 'AAPL-USD.P', leverage: '2.50' }])
    await expect(read()).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '2.50',
    })
  })

  it('rejects when the venue read fails', async () => {
    venueMock.leverageResponse = {
      body: { success: false, error: 'venue exploded' },
      status: 500,
    }
    const error = await read().catch((e: unknown) => e)
    expect(error).toBeInstanceOf(OndoApiError)
    expect(error).toBeInstanceOf(PerpsError)
    expect(error).toMatchObject({ code: PerpsErrorCode.ThirdPartyError })
  })

  it('rejects when the venue returns no leverage row for the market', async () => {
    leverageRows([{ market: 'TSLA-USD.P', leverage: '5' }])
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: "Ondo returned no leverage for market 'AAPL-USD.P'",
      tool: 'ondo',
    })
  })

  it('rejects an unparsable leverage string', async () => {
    leverageRows([{ market: 'AAPL-USD.P', leverage: 'n/a' }])
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      tool: 'ondo',
    })
  })

  it('rejects a non-positive leverage', async () => {
    leverageRows([{ market: 'AAPL-USD.P', leverage: '0' }])
    await expect(read()).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: "Ondo field `leverage` must be positive: '0'",
      tool: 'ondo',
    })
  })

  it('rejects a market outside the perps category without a venue read', async () => {
    const { provider } = await loggedInProvider()
    await expect(
      provider.getMarketSettings({
        address: ADDRESS,
        market: { marketId: 'AAPL', categoryId: 'spot' },
      })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.ValidationError,
      tool: 'ondo',
    })
    expect(recorded).toEqual([])
  })
})

describe('OndoProvider — getAccount (logged in)', () => {
  it.each([
    ['above the wallet balance', '1200', '1000'],
    ['below zero', '-60', '0'],
  ])('bounds a withdrawableMargin %s to the collateral row units', async (_case, withdrawableMargin, transferable) => {
    venueMock.balanceResult = { ...BALANCE_RESULT, withdrawableMargin }
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances[0]).toMatchObject({
      units: '1000',
      transferable,
    })
  })

  it('rejects a malformed withdrawableMargin with a named error', async () => {
    venueMock.balanceResult = { ...BALANCE_RESULT, withdrawableMargin: 'n/a' }
    const { provider } = await loggedInProvider()

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: expect.stringContaining('balance.withdrawableMargin'),
    })
  })

  it('omits the collateral row when the wallet balance is zero', async () => {
    venueMock.balanceResult = { ...BALANCE_RESULT, walletBalance: '0' }
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toEqual([])
  })

  it('maps the balance summary and positions, exposing the session expiry in config', async () => {
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.provider).toBe('ondo')
    expect(account.address).toBe(ADDRESS)
    expect(account.balances).toEqual([])
    expect(account.collateralBalances).toEqual([
      {
        categoryId: 'ondo',
        asset: ONDO_COLLATERAL_ASSET,
        units: '1000',
        valueUsd: '1000',
        price: '1',
        transferable: '599',
      },
    ])
    expect(account.marginUsed).toBe('401')
    expect(account.unrealizedPnl).toBe('15.5')
    expect(account.feeTier).toEqual({ maker: '0.0002', taker: '0.0005' })
    expect(account.config).toEqual({
      provider: 'ondo',
      loggedIn: true,
      authTokenExpiry: AUTH_TOKEN_EXPIRY,
      termsAccepted: true,
      apiKeyRegistered: false,
      referralSet: true,
      referralRebateRate: 0.1,
      depositAddress: null,
      pooledCollateral: false,
      balance: {
        walletBalance: '1000',
        unrealizedPnl: '15.5',
        marginBalance: '1015.5',
        usedMargin: '401',
        availableMargin: '614.5',
        withdrawableMargin: '599',
      },
    })
    expect(account.positions).toEqual([
      {
        market: PERPS_MARKET_DISPLAY,
        side: PositionSide.LONG,
        size: '10',
        entryPrice: '200.5',
        markPrice: '202.05',
        liquidationPrice: '182.3',
        unrealizedPnl: '15.5',
        accruedFunding: '-0.12',
        leverage: '5',
        marginUsed: '401',
        initialMarginRequirement: '401',
        positionValue: '2020.5',
        returnOnEquity: '3.8',
        effectiveLeverage: '5.04',
        liquidationDistance: '9.77',
        marginMode: MarginMode.CROSS,
      },
    ])

    const venueCalls = recorded.filter((r) => r.url.startsWith(API_URL))
    expect(venueCalls.length).toBeGreaterThanOrEqual(3)
    for (const call of venueCalls) {
      expect(authHeaderOf(call)).toBe('Bearer ondo-jwt-token')
    }
    expect(
      venueCalls.some((r) => r.url === `${API_URL}/v1/account/referral`)
    ).toBe(true)
    expect(venueCalls.some((r) => r.url === `${API_URL}/v1/account`)).toBe(true)
  })

  it.each([
    {
      case: 'the provider is absent',
      providers: [] as Provider[],
    },
    {
      case: 'the category is absent',
      providers: [{ ...ACCOUNT_PROVIDER_METADATA, categories: [] }],
    },
    {
      case: 'the category quote asset is null',
      providers: [
        {
          ...ACCOUNT_PROVIDER_METADATA,
          categories: [{ id: 'ondo', quoteAsset: null }],
        },
      ],
    },
  ])('rejects account metadata when $case', async ({
    providers: incompleteProviders,
  }) => {
    venueMock.providersResult = incompleteProviders
    const { provider } = await loggedInProvider()

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: 'Ondo provider metadata is missing its collateral asset',
      tool: 'ondo',
    })
  })

  it('exposes the canonical Ethereum USDC deposit address and leaves it absent when none exists', async () => {
    venueMock.depositAddressResult = [
      { address: DEPOSIT_ADDRESS, coin: 'USDC', network: 'ethereum' },
    ]
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({ depositAddress: DEPOSIT_ADDRESS })

    venueMock.depositAddressResult = []
    const empty = await provider.getAccount({ address: ADDRESS })
    expect(empty.config).toMatchObject({ depositAddress: null })
  })

  it('does not turn a malformed deposit-address result into an unsatisfied setup state', async () => {
    venueMock.depositAddressResult = {
      addresses: [{ coin: 'USDC', network: 'ethereum' }],
    }
    const { provider } = await loggedInProvider()
    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /deposit-address response is malformed/
    )
  })

  it('reads a null deposit-address result as an empty list', async () => {
    venueMock.depositAddressResult = null
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({ depositAddress: null })
  })

  it('rejects a deposit-address envelope that omits the result', async () => {
    // `JSON.stringify` drops undefined values, so the wire body arrives as
    // `{ "success": true }` with no `result` key at all.
    venueMock.depositAddressResult = undefined
    const { provider } = await loggedInProvider()
    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /deposit-address response is malformed/
    )
  })

  it('evicts the session when the deposit-address query is unauthorized', async () => {
    const { provider, store } = await loggedInProvider()
    venueMock.depositAddressResult = undefined
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: venueMock.providersResult })
      }
      if (u.includes('/v1/wallet/deposit_address/list')) {
        return respond({ success: false, error: 'token expired' }, 401)
      }
      return respond(envelope([]))
    })
    await expect(
      provider.getAccount({ address: ADDRESS })
    ).resolves.toMatchObject({
      config: { loggedIn: false, depositAddress: null },
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })

  it('reports referralSet: false when no referral is applied to the account', async () => {
    venueMock.referralResult = null
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toEqual({
      provider: 'ondo',
      loggedIn: true,
      authTokenExpiry: AUTH_TOKEN_EXPIRY,
      termsAccepted: true,
      apiKeyRegistered: false,
      referralSet: false,
      depositAddress: null,
      pooledCollateral: false,
      balance: {
        walletBalance: '1000',
        unrealizedPnl: '15.5',
        marginBalance: '1015.5',
        usedMargin: '401',
        availableMargin: '614.5',
        withdrawableMargin: '599',
      },
    })
  })

  it('exposes the decimal-text rebate of the observed referral response', async () => {
    venueMock.referralResult = {
      code: 'd4yzz3',
      commission: '0.1',
      rebate: '0.05',
    }
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      referralSet: true,
      referralRebateRate: 0.05,
    })
  })

  it.each([
    ['a positive rate', { code: 'K04HBJ', rebate: 0.25 }, 0.25],
    ['an explicit zero rate', { code: 'K04HBJ', rebate: 0 }, 0],
    ['a decimal-text rate', { code: 'K04HBJ', rebate: '0.25' }, 0.25],
    ['an explicit zero decimal-text rate', { code: 'K04HBJ', rebate: '0' }, 0],
  ])('exposes %s as referralRebateRate', async (_case, referral, rate) => {
    venueMock.referralResult = referral
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      referralSet: true,
      referralRebateRate: rate,
    })
  })

  it.each([
    ['a referral without a rate', { code: 'K04HBJ' }, true],
    ['a null rate', { code: 'K04HBJ', rebate: null }, true],
    ['an empty text rate', { code: 'K04HBJ', rebate: '' }, true],
    ['a percent text rate', { code: 'K04HBJ', rebate: '5%' }, true],
    ['a non-decimal text rate', { code: 'K04HBJ', rebate: 'abc' }, true],
    ['a non-finite rate', { code: 'K04HBJ', rebate: Number.NaN }, true],
    ['no referral', null, false],
  ])('omits referralRebateRate for %s', async (_case, referral, referralSet) => {
    venueMock.referralResult = referral
    const { provider } = await loggedInProvider()
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({ referralSet })
    expect(account.config).not.toHaveProperty('referralRebateRate')
  })

  it('reports apiKeyRegistered from local key presence, logged in or out', async () => {
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, API_KEY)

    const loggedIn = await provider.getAccount({ address: ADDRESS })
    expect(loggedIn.config).toMatchObject({ apiKeyRegistered: true })

    const keyOnlyStorage = createMemoryStorage()
    await new OndoApiKeyStore(keyOnlyStorage, API_URL).set(ADDRESS, API_KEY)
    const loggedOut = ondoProvider({ apiUrl: API_URL, storage: keyOnlyStorage })
    loggedOut.bind(STUB_CLIENT)
    const account = await loggedOut.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      loggedIn: false,
      apiKeyRegistered: true,
    })
  })

  it('reports apiKeyRegistered: false for a stored key without the transfer scope', async () => {
    const { provider, storage } = await loggedInProvider()
    await new OndoApiKeyStore(storage, API_URL).set(ADDRESS, {
      ...API_KEY,
      scopes: ['trade'],
    })

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ apiKeyRegistered: false })
  })

  it('reports termsAccepted: false when the account terms version is stale', async () => {
    venueMock.accountInfoResult = { ...ACCOUNT_INFO_RESULT, termsVersion: 2 }
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      loggedIn: true,
      termsAccepted: false,
    })
  })

  it('reports termsAccepted: false when the account privacy version is stale', async () => {
    venueMock.accountInfoResult = { ...ACCOUNT_INFO_RESULT, privacyVersion: 2 }
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      loggedIn: true,
      termsAccepted: false,
    })
  })

  it('reflects acceptance after the agreement POST, without re-login', async () => {
    venueMock.accountInfoResult = {
      ...ACCOUNT_INFO_RESULT,
      termsVersion: 2,
      privacyVersion: 2,
    }
    const { provider } = await loggedInProvider()

    const before = await provider.getAccount({ address: ADDRESS })
    expect(before.config).toMatchObject({ termsAccepted: false })

    await provider.signActions?.(
      SigningMethod.SESSION,
      [{ action: ActionType.ACCEPT_PROVIDER_TERMS, session: {} }],
      ADDRESS
    )

    const after = await provider.getAccount({ address: ADDRESS })
    expect(after.config).toMatchObject({ termsAccepted: true })
  })

  it('evicts the stored token and returns the logged-out snapshot when the venue rejects it', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: venueMock.providersResult })
      }
      return respond({ success: false, error: 'token expired' }, 401)
    })

    const account = await provider.getAccount({ address: ADDRESS })
    expect(account).toEqual({
      provider: 'ondo',
      address: ADDRESS,
      balances: [],
      collateralBalances: [],
      positions: [],
      marginUsed: '0',
      unrealizedPnl: '0',
      feeTier: { maker: '0.0002', taker: '0.0005' },
      config: {
        provider: 'ondo',
        loggedIn: false,
        termsAccepted: false,
        apiKeyRegistered: false,
        referralSet: false,
        depositAddress: null,
        pooledCollateral: false,
      },
    })
    await expect(store.get(ADDRESS)).resolves.toBeNull()
  })

  it('propagates non-session venue errors and keeps the stored token', async () => {
    const { provider, store } = await loggedInProvider()
    fetchMock.mockImplementation(async (url: string | URL) => {
      const u = String(url)
      if (u.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_RESPONSE)
      }
      if (u.includes('backend.test/v1/perps/providers')) {
        return respond({ providers: venueMock.providersResult })
      }
      return respond({ success: false, error: 'venue exploded' }, 500)
    })

    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toThrowError(/Ondo API request failed/)
    await expect(store.get(ADDRESS)).resolves.toEqual(AUTH_TOKEN)
  })
})

describe('OndoProvider — null list results', () => {
  it('reads a null positions result as no positions in getAccount', async () => {
    venueMock.positionsResult = null
    const { provider } = await loggedInProvider()

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toEqual([])
  })

  it('reads a null positions result as no positions in getPositions', async () => {
    venueMock.positionsResult = null
    const { provider } = await loggedInProvider()

    await expect(provider.getPositions({ address: ADDRESS })).resolves.toEqual({
      provider: 'ondo',
      positions: [],
      pagination: { limit: 0, hasMore: false },
    })
  })
})

describe('OndoProvider — getPositions skips a bad row', () => {
  it('drops only the row with an invalid netQuantity and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    venueMock.positionsResult = [
      POSITION_RESULT,
      { ...POSITION_RESULT, netQuantity: 'rest-bad-quantity' },
    ]
    const { provider } = await loggedInProvider()

    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(positions).toHaveLength(1)
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        "[ondo] skipping position row on market 'AAPL-USD.P': `netQuantity` is not a valid decimal: 'rest-bad-quantity'"
      )
    )
    warn.mockRestore()
  })
})

describe('OndoProvider — getPositions calculated fields', () => {
  it('returns the venue positionValue and returnOnEquity with the calculated fields', async () => {
    const { provider } = await loggedInProvider()

    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(positions[0]).toMatchObject({
      markPrice: '202.05',
      unrealizedPnl: '15.5',
      marginUsed: '401',
      leverage: '5',
      positionValue: '2020.5',
      returnOnEquity: '3.8',
      effectiveLeverage: '5.04',
      liquidationDistance: '9.77',
    })
  })
})

describe('OndoProvider — getAccountSummary', () => {
  const accountWith = (
    balance: OndoAccountBalance | undefined
  ): AccountResponse => ({
    provider: 'ondo',
    address: ADDRESS,
    balances: [],
    collateralBalances: [],
    positions: [],
    marginUsed: '401',
    unrealizedPnl: '15.5',
    feeTier: { maker: '0.0002', taker: '0.0005' },
    config: {
      provider: 'ondo',
      loggedIn: balance !== undefined,
      termsAccepted: true,
      apiKeyRegistered: true,
      referralSet: true,
      depositAddress: null,
      pooledCollateral: false,
      balance,
    },
  })

  const VENUE_BALANCE: OndoAccountBalance = {
    walletBalance: '1000',
    unrealizedPnl: '15.5',
    marginBalance: '1015.5',
    usedMargin: '401',
    availableMargin: '614.5',
    withdrawableMargin: '599',
  }

  it('reads the four figures from the venue balance', () => {
    const provider = ondoProvider()
    expect(provider.getAccountSummary(accountWith(VENUE_BALANCE), [])).toEqual({
      portfolioValue: '1015.5',
      availableMargin: '614.5',
      marginUsed: '401',
      unrealizedPnl: '15.5',
    })
  })

  it('does not recompute availableMargin from walletBalance and positions', () => {
    // `availableMargin` is below `marginBalance - usedMargin` whenever the
    // venue reserves more than the positions' margin.
    const provider = ondoProvider()
    const summary = provider.getAccountSummary(
      accountWith({ ...VENUE_BALANCE, availableMargin: '500' }),
      []
    )
    expect(summary.availableMargin).toBe('500')
  })

  it('summarizes a logged-out account as zero', () => {
    const provider = ondoProvider()
    expect(provider.getAccountSummary(accountWith(undefined), [])).toEqual({
      portfolioValue: '0',
      availableMargin: '0',
      marginUsed: '0',
      unrealizedPnl: '0',
    })
  })

  it('rejects a non-Ondo account config', () => {
    const provider = ondoProvider()
    const foreign = {
      ...accountWith(VENUE_BALANCE),
      config: { provider: 'lighter' },
    } as unknown as AccountResponse
    expect(() => provider.getAccountSummary(foreign, [])).toThrow(PerpsError)
  })
})

describe('OndoProvider — projectConfig', () => {
  const SIWE_DESCRIPTOR: SetupAction = {
    type: ActionType.SIWE_LOGIN,
    options: null,
    revoke: null,
    signer: PerpsSigner.USER,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SIWE,
  }
  const REFERRAL_DESCRIPTOR: SetupAction = {
    type: ActionType.SET_REFERRAL,
    options: null,
    revoke: null,
    signer: PerpsSigner.SDK,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SESSION,
  }
  const TERMS_DESCRIPTOR: SetupAction = {
    type: ActionType.ACCEPT_PROVIDER_TERMS,
    options: null,
    revoke: null,
    signer: PerpsSigner.USER,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SESSION,
  }
  const REGISTER_KEY_DESCRIPTOR: SetupAction = {
    type: ActionType.REGISTER_API_KEY,
    options: null,
    revoke: null,
    signer: PerpsSigner.USER,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SESSION,
  }

  const DEPOSIT_DESCRIPTOR: SetupAction = {
    type: ActionType.CREATE_DEPOSIT_ADDRESS,
    options: null,
    revoke: null,
    signer: PerpsSigner.USER,
    relay: ActionRelay.CLIENT,
    signingMethod: SigningMethod.SESSION,
  }

  const loggedOutConfig = {
    provider: 'ondo',
    loggedIn: false,
    termsAccepted: false,
    apiKeyRegistered: false,
    referralSet: false,
    depositAddress: null,
    pooledCollateral: false,
  } as const

  it('projects CREATE_DEPOSIT_ADDRESS only when a valid address is present', () => {
    const provider = ondoProvider()
    const unsatisfied = provider.projectConfig(
      {
        ...loggedOutConfig,
        depositAddress: null,
      },
      [DEPOSIT_DESCRIPTOR]
    )
    expect(unsatisfied[0]).toEqual({
      type: ActionType.CREATE_DEPOSIT_ADDRESS,
      values: [{ name: 'depositAddress', value: null }],
      satisfied: false,
    })

    expect(
      provider.projectConfig(
        {
          ...loggedOutConfig,
          depositAddress: '',
        },
        [DEPOSIT_DESCRIPTOR]
      )
    ).toEqual([
      {
        type: ActionType.CREATE_DEPOSIT_ADDRESS,
        values: [{ name: 'depositAddress', value: '' }],
        satisfied: false,
      },
    ])

    expect(
      provider.projectConfig(
        {
          ...loggedOutConfig,
          depositAddress: DEPOSIT_ADDRESS,
        },
        [DEPOSIT_DESCRIPTOR]
      )
    ).toEqual([
      {
        type: ActionType.CREATE_DEPOSIT_ADDRESS,
        values: [{ name: 'depositAddress', value: DEPOSIT_ADDRESS }],
        satisfied: true,
      },
    ])
  })

  it('projects SIWE_LOGIN with the session expiry when logged in', () => {
    const provider = ondoProvider()
    expect(
      provider.projectConfig(
        {
          provider: 'ondo',
          loggedIn: true,
          authTokenExpiry: AUTH_TOKEN_EXPIRY,
          termsAccepted: true,
          apiKeyRegistered: false,
          referralSet: false,
          depositAddress: null,
          pooledCollateral: false,
        },
        [SIWE_DESCRIPTOR]
      )
    ).toEqual([
      {
        type: ActionType.SIWE_LOGIN,
        values: [{ name: 'authTokenExpiry', value: AUTH_TOKEN_EXPIRY }],
        satisfied: true,
      },
    ])
  })

  it('projects SIWE_LOGIN as unsatisfied with a null expiry when logged out', () => {
    const provider = ondoProvider()
    expect(provider.projectConfig(loggedOutConfig, [SIWE_DESCRIPTOR])).toEqual([
      {
        type: ActionType.SIWE_LOGIN,
        values: [{ name: 'authTokenExpiry', value: null }],
        satisfied: false,
      },
    ])
  })

  it('projects ACCEPT_PROVIDER_TERMS satisfaction from termsAccepted', () => {
    const provider = ondoProvider()
    expect(
      provider.projectConfig(
        { ...loggedOutConfig, loggedIn: true, termsAccepted: true },
        [TERMS_DESCRIPTOR]
      )
    ).toEqual([
      { type: ActionType.ACCEPT_PROVIDER_TERMS, values: [], satisfied: true },
    ])
    expect(provider.projectConfig(loggedOutConfig, [TERMS_DESCRIPTOR])).toEqual(
      [{ type: ActionType.ACCEPT_PROVIDER_TERMS, values: [], satisfied: false }]
    )
  })

  it('projects REGISTER_API_KEY satisfaction from apiKeyRegistered', () => {
    const provider = ondoProvider()
    expect(
      provider.projectConfig({ ...loggedOutConfig, apiKeyRegistered: true }, [
        REGISTER_KEY_DESCRIPTOR,
      ])
    ).toEqual([
      { type: ActionType.REGISTER_API_KEY, values: [], satisfied: true },
    ])
    expect(
      provider.projectConfig(loggedOutConfig, [REGISTER_KEY_DESCRIPTOR])
    ).toEqual([
      { type: ActionType.REGISTER_API_KEY, values: [], satisfied: false },
    ])
  })

  it('projects SET_REFERRAL satisfaction from referralSet', () => {
    const provider = ondoProvider()
    expect(
      provider.projectConfig(
        {
          provider: 'ondo',
          loggedIn: true,
          authTokenExpiry: AUTH_TOKEN_EXPIRY,
          termsAccepted: true,
          apiKeyRegistered: true,
          referralSet: true,
          depositAddress: null,
          pooledCollateral: false,
        },
        [SIWE_DESCRIPTOR, REFERRAL_DESCRIPTOR]
      )
    ).toEqual([
      {
        type: ActionType.SIWE_LOGIN,
        values: [{ name: 'authTokenExpiry', value: AUTH_TOKEN_EXPIRY }],
        satisfied: true,
      },
      {
        type: ActionType.SET_REFERRAL,
        values: [],
        satisfied: true,
      },
    ])
    expect(
      provider.projectConfig(loggedOutConfig, [REFERRAL_DESCRIPTOR])
    ).toEqual([
      {
        type: ActionType.SET_REFERRAL,
        values: [],
        satisfied: false,
      },
    ])
  })

  it('throws SDKError on a non-ondo config or an unknown descriptor', () => {
    const provider = ondoProvider()
    expect(() =>
      provider.projectConfig(
        {
          provider: 'hyperliquid',
          abstractionMode: null,
          agents: [],
          dexStates: [],
          pooledCollateral: false,
        },
        [SIWE_DESCRIPTOR]
      )
    ).toThrowError(PerpsError)
    expect(() =>
      provider.projectConfig(loggedOutConfig, [
        { ...SIWE_DESCRIPTOR, type: ActionType.PLACE_ORDER },
      ])
    ).toThrowError(PerpsError)
  })
})

describe('Ondo leverage comparison', () => {
  it.each([
    ['15', '15.00', true],
    ['15', '14.99', false],
    ['1.0000000000000001', '1', false],
  ])('compares %sx with %sx exactly', (requested, reported, expected) => {
    expect(
      ondoProvider().isLeverageEqual(requested, {
        marginMode: MarginMode.CROSS,
        leverage: reported,
      })
    ).toBe(expected)
  })

  it.each([
    '0',
    '-1',
    '',
    'NaN',
    '1e1',
  ])('rejects invalid leverage %j on either side', (value) => {
    const provider = ondoProvider()
    const error = expect.objectContaining({
      code: PerpsErrorCode.ValidationError,
    })
    expect(() =>
      provider.isLeverageEqual(value, {
        marginMode: MarginMode.CROSS,
        leverage: '15',
      })
    ).toThrow(error)
    expect(() =>
      provider.isLeverageEqual('15', {
        marginMode: MarginMode.CROSS,
        leverage: value,
      })
    ).toThrow(error)
  })
})
