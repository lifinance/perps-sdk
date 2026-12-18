import { PerpsError, type PerpsSDKClient } from '@lifi/perps-sdk'
import {
  PerpsErrorCode,
  type PricesResponse,
  SPOT_CATEGORY_ID,
  WithdrawalType,
} from '@lifi/perps-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_PAYLOAD,
  ADDRESS,
  APIKEYS_EMPTY,
  ASSETS_RESPONSE,
  authHeader,
  MARKETS_CONTEXT_RESPONSE,
  MARKETS_RESPONSE,
  overrideFetch,
  PROVIDERS_RESPONSE,
  RH_STORED_API_KEY,
  recorded,
  respond,
  SIMPLE_ACCOUNT,
  STUB_CLIENT,
  sentToken,
  storageWithReadOnlyToken,
} from '../test/LighterProviderFixtures.js'
import { LIGHTER_PROVIDER_KEY, LIGHTER_RH_PROVIDER_KEY } from './constants.js'
import {
  type LighterPerpsProvider,
  lighterProvider,
  lighterRhProvider,
} from './LighterProvider.js'

describe('LighterProvider — getWithdrawableBalances', () => {
  // `assets` captured verbatim from live
  // `GET https://mainnet.zklighter.elliot.ai/api/v1/account?by=index&value=12`.
  const LIVE_ASSETS = [
    {
      symbol: 'ETH',
      asset_id: 1,
      balance: '0.00609091',
      locked_balance: '0.00000000',
      margin_mode: 'disabled',
      margin_balance: '0.00000000',
      multiplier: '1.000000000000000000',
    },
    {
      symbol: 'USDC',
      asset_id: 3,
      balance: '10.988600',
      locked_balance: '0.000000',
      margin_mode: 'disabled',
      margin_balance: '11.009697536',
      multiplier: '1.000000000000000000',
    },
  ]

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_RESPONSE)
        }
        if (u.includes('/api/v1/account?')) {
          return respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [{ ...ACCOUNT_PAYLOAD.accounts[0], assets: LIVE_ASSETS }],
          })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  it('reports one row per funded (asset, category) pair', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([
      {
        assetId: '1',
        categoryId: SPOT_CATEGORY_ID,
        available: '0.00609091',
        max: '0.00609091',
      },
      {
        assetId: '3',
        categoryId: SPOT_CATEGORY_ID,
        available: '10.9886',
        max: '10.9886',
      },
      {
        assetId: '3',
        categoryId: 'lighter',
        available: '11.009697536',
        max: '11.009697536',
      },
    ])
  })

  // Account 7684, captured live: open positions hold part of the margin.
  const OPEN_POSITIONS_USDC = {
    symbol: 'USDC',
    asset_id: 3,
    balance: '103.00085138124',
    locked_balance: '0.000000',
    margin_mode: 'disabled',
    margin_balance: '388482.377119189308',
    multiplier: '1.000000000000000000',
  }

  const stubAccount = (fields: Record<string, unknown>) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_RESPONSE)
        }
        if (u.includes('/api/v1/account?')) {
          return respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [{ ...ACCOUNT_PAYLOAD.accounts[0], ...fields }],
          })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  }

  it('caps the settlement perps row at the account available_balance', async () => {
    stubAccount({
      available_balance: '364310.903135',
      assets: [OPEN_POSITIONS_USDC],
    })
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([
      {
        assetId: '3',
        categoryId: SPOT_CATEGORY_ID,
        available: '103.00085138124',
        max: '103.00085138124',
      },
      {
        assetId: '3',
        categoryId: 'lighter',
        available: '364310.903135',
        max: '364310.903135',
      },
    ])
  })

  it('drops the settlement perps row when available_balance is zero', async () => {
    stubAccount({
      available_balance: '0.000000',
      assets: [OPEN_POSITIONS_USDC],
    })
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).resolves.toEqual([
      {
        assetId: '3',
        categoryId: SPOT_CATEGORY_ID,
        available: '103.00085138124',
        max: '103.00085138124',
      },
    ])
  })

  it('throws when the account body carries no available_balance', async () => {
    stubAccount({ available_balance: undefined, assets: [OPEN_POSITIONS_USDC] })
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getWithdrawableBalances!({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: expect.stringContaining('available_balance'),
    })
  })
})

describe('LighterProvider — getWithdrawalTypes', () => {
  // Shapes from the Lighter OpenAPI `RespGetFastwithdrawalInfo` and
  // `TransferFeeInfo` schemas; limits and fee are L2 6-decimal integers.
  const FAST_INFO = {
    code: 200,
    to_account_index: 7,
    withdraw_limit: '25000000',
    max_withdrawal_amount: '40000000',
  }
  const FEE_INFO = { code: 200, transfer_fee_usdc: 3_000_000 }
  const FUNDED_ACCOUNT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        available_balance: '100',
        assets: [
          {
            symbol: 'USDC',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '60',
            margin_mode: 'disabled',
          },
          {
            symbol: 'BTC',
            asset_id: 0,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
            margin_mode: 'enabled',
          },
        ],
      },
    ],
  }
  const STANDARD = { mode: 'standard' }
  const standardOnly = (categoryId: string, assetId: string, max: string) => ({
    source: { categoryId, asset: { id: assetId } },
    options: [
      { type: WithdrawalType.STANDARD, max, withdrawalOptions: STANDARD },
    ],
  })

  const stubFast = (
    info: unknown = FAST_INFO,
    fee: unknown = FEE_INFO,
    account: unknown = FUNDED_ACCOUNT
  ) =>
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        return respond(account)
      }
      if (url.includes('/api/v1/fastwithdraw/info')) {
        return info instanceof Response ? info : respond(info)
      }
      if (url.includes('/api/v1/transferFeeInfo')) {
        return respond(fee)
      }
      return undefined
    })

  const withdrawalTypes = async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('ro-seeded'),
    })
    provider.bind(STUB_CLIENT)
    return provider.getWithdrawalTypes!({ address: ADDRESS })
  }

  const fastInfoCalls = () =>
    recorded.filter((r) => r.url.includes('/api/v1/fastwithdraw/info'))

  it('offers FAST on the collateral perps row, capped at the lower venue limit', async () => {
    stubFast()

    await expect(withdrawalTypes()).resolves.toEqual([
      standardOnly(SPOT_CATEGORY_ID, '3', '10'),
      {
        source: { categoryId: 'lighter', asset: { id: '3' } },
        options: [
          {
            type: WithdrawalType.STANDARD,
            max: '60',
            withdrawalOptions: STANDARD,
          },
          {
            type: WithdrawalType.FAST,
            max: '25',
            withdrawalOptions: {
              mode: 'fast',
              toAccountIndex: 7,
              fee: 3_000_000,
            },
          },
        ],
      },
      standardOnly(SPOT_CATEGORY_ID, '0', '2'),
    ])
  })

  it('reads the fee for the transfer from the account to the operator account', async () => {
    stubFast()

    await withdrawalTypes()

    const [info] = fastInfoCalls()
    expect(new URL(info.url).searchParams.get('account_index')).toBe('42')
    expect(authHeader(info)).toBe('ro-seeded')
    const fee = recorded.find((r) => r.url.includes('/api/v1/transferFeeInfo'))
    const query = new URL(fee!.url).searchParams
    expect(query.get('account_index')).toBe('42')
    expect(query.get('to_account_index')).toBe('7')
  })

  it('caps FAST at the row max when the venue limits are higher', async () => {
    stubFast({
      ...FAST_INFO,
      withdraw_limit: '900000000',
      max_withdrawal_amount: '800000000',
    })

    const rows = await withdrawalTypes()

    expect(rows![1].options[1]).toMatchObject({
      type: WithdrawalType.FAST,
      max: '60',
    })
  })

  it.each([
    [
      'a code other than 200 on /fastwithdraw/info',
      { ...FAST_INFO, code: 0 },
      FEE_INFO,
    ],
    [
      'an error code on /fastwithdraw/info',
      { code: 21500, message: 'unavailable' },
      FEE_INFO,
    ],
    ['to_account_index 0', { ...FAST_INFO, to_account_index: 0 }, FEE_INFO],
    [
      'a code other than 200 on /transferFeeInfo',
      FAST_INFO,
      { ...FEE_INFO, code: 0 },
    ],
    [
      'a failed /fastwithdraw/info read',
      new Response('boom', { status: 500 }),
      FEE_INFO,
    ],
  ])('offers STANDARD only for %s', async (_case, info, fee) => {
    stubFast(info, fee)

    await expect(withdrawalTypes()).resolves.toEqual([
      standardOnly(SPOT_CATEGORY_ID, '3', '10'),
      standardOnly('lighter', '3', '60'),
      standardOnly(SPOT_CATEGORY_ID, '0', '2'),
    ])
  })

  it('offers STANDARD only and reads no fast-withdraw terms without an API key', async () => {
    stubFast()
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getWithdrawalTypes!({ address: ADDRESS })
    ).resolves.toEqual([
      standardOnly(SPOT_CATEGORY_ID, '3', '10'),
      standardOnly('lighter', '3', '60'),
      standardOnly(SPOT_CATEGORY_ID, '0', '2'),
    ])
    expect(fastInfoCalls()).toHaveLength(0)
  })

  it('retries /fastwithdraw/info with the standard token when the read-only token is rejected', async () => {
    overrideFetch((url, init) => {
      if (url.includes('/api/v1/account?')) {
        return respond(FUNDED_ACCOUNT)
      }
      if (url.includes('/api/v1/fastwithdraw/info')) {
        return sentToken(init)?.startsWith('ro-')
          ? respond({ code: 20013, message: 'invalid auth string' })
          : respond(FAST_INFO)
      }
      if (url.includes('/api/v1/transferFeeInfo')) {
        return respond(FEE_INFO)
      }
      return undefined
    })

    const rows = await withdrawalTypes()

    expect(rows![1].options.map((o) => o.type)).toEqual([
      WithdrawalType.STANDARD,
      WithdrawalType.FAST,
    ])
    const calls = fastInfoCalls()
    expect(calls).toHaveLength(2)
    expect(authHeader(calls[1])).toMatch(/^std-\d+$/)
  })

  it('offers FAST on the Robinhood instance under its own perps category', async () => {
    stubFast()
    const provider = lighterRhProvider({
      storage: await storageWithReadOnlyToken('ro-seeded', RH_STORED_API_KEY),
    })
    provider.bind(STUB_CLIENT)

    const rows = await provider.getWithdrawalTypes!({ address: ADDRESS })

    expect(rows![1]).toMatchObject({
      source: { categoryId: LIGHTER_RH_PROVIDER_KEY, asset: { id: '3' } },
      options: [
        { type: WithdrawalType.STANDARD, max: '60' },
        { type: WithdrawalType.FAST, max: '25' },
      ],
    })
  })
})

describe('LighterProvider — getAccount balance asset identity', () => {
  const USDC_LOGO = 'https://cdn.test/usdc.png'
  const BTC_LOGO = 'https://cdn.test/btc.png'

  const PROVIDERS_WITH_LOGO = {
    providers: [
      {
        key: 'lighter',
        categories: [
          {
            id: 'lighter',
            quoteAsset: {
              providerId: 'lighter',
              id: 'USDC',
              displaySymbol: 'USDC',
              logoURI: USDC_LOGO,
            },
          },
          { id: 'spot', quoteAsset: null },
        ],
      },
    ],
  }

  const ASSETS_WITH_LOGO = {
    assets: [
      {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: USDC_LOGO,
      },
      {
        providerId: 'lighter',
        id: '0',
        displaySymbol: 'BTC',
        logoURI: BTC_LOGO,
      },
    ],
  }

  const ACCOUNT_WITH_SPOT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        cross_asset_value: '450',
        assets: [
          {
            symbol: 'USDC',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '60',
            margin_mode: 'disabled',
          },
          {
            symbol: 'BTC',
            asset_id: 0,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
            margin_mode: 'enabled',
          },
        ],
      },
    ],
  }

  let accountPayload = ACCOUNT_WITH_SPOT

  beforeEach(() => {
    accountPayload = ACCOUNT_WITH_SPOT
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/marketsContext')) {
          return respond(MARKETS_CONTEXT_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond(MARKETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/assets')) {
          return respond(ASSETS_WITH_LOGO)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_WITH_LOGO)
        }
        if (u.includes('/api/v1/account?')) {
          return respond(accountPayload)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond(APIKEYS_EMPTY)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  it('resolves the collateral (USDC) asset from the provider category metadata, carrying its logoURI', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toHaveLength(1)
    expect(account.collateralBalances[0].asset).toMatchObject({
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: USDC_LOGO,
    })
    expect(account.collateralBalances[0].price).toBe('1')
  })

  it('reports the perps-route margin_balance, not the free margin, when available_balance is positive', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    // available_balance is 100 in the fixture; margin_balance is 60.
    expect(account.collateralBalances[0].units).toBe('60')
    expect(account.collateralBalances[0].valueUsd).toBe('60')
    expect(account.collateralBalances[0].transferable).toBe('60')
  })

  it('caps the settlement row transferable at a smaller available_balance, in fixed-point notation', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          available_balance: '0.0000001',
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances[0]).toMatchObject({
      units: '60',
      transferable: '0.0000001',
    })
  })

  it('rejects a malformed available_balance', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          available_balance: 'not-a-decimal',
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /available_balance/
    )
  })

  it.each([
    '',
    'n/a',
  ])('rejects a malformed margin_balance (%j)', async (marginBalance) => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              ...ACCOUNT_WITH_SPOT.accounts[0].assets[0],
              margin_balance: marginBalance,
            },
            ACCOUNT_WITH_SPOT.accounts[0].assets[1],
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /margin_balance/
    )
  })

  it('resolves spot balance assets from the backend asset registry by asset_id, carrying their logoURI', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    const usdc = account.balances.find((b) => b.asset.displaySymbol === 'USDC')
    const btc = account.balances.find((b) => b.asset.displaySymbol === 'BTC')
    expect(usdc?.asset.logoURI).toBe(USDC_LOGO)
    expect(btc?.asset.logoURI).toBe(BTC_LOGO)
    // USDC spot is valued 1:1; BTC has no spot market, so it stays unpriced.
    expect(usdc?.units).toBe('10')
    expect(usdc?.valueUsd).toBe('10')
    expect(usdc?.price).toBe('1')
    expect(btc?.units).toBe('2')
    expect(btc?.valueUsd).toBe('0')
    expect(btc?.price).toBeUndefined()
  })

  it.each([
    '0',
    '-20',
  ])('keeps the margin_balance row when available_balance is %s', async (available) => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          available_balance: available,
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(
      account.collateralBalances.map(({ units, transferable }) => ({
        units,
        transferable,
      }))
    ).toEqual([{ units: '60', transferable: '0' }])
  })

  it('spells transferable in plain notation for a sub-micro spot holding', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              ...ACCOUNT_WITH_SPOT.accounts[0].assets[0],
              balance: '5e-7',
              locked_balance: '2e-7',
              margin_balance: '0',
            },
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(
      account.balances.map(({ units, transferable }) => ({
        units,
        transferable,
      }))
    ).toEqual([{ units: '0.0000005', transferable: '0.0000003' }])
  })

  it('omits a collateral row for an asset whose margin_balance is zero', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              ...ACCOUNT_WITH_SPOT.accounts[0].assets[0],
              margin_balance: '0.000000',
            },
            ACCOUNT_WITH_SPOT.accounts[0].assets[1],
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toEqual([])
  })

  it('reports the margin of an account whose open position uses all the free margin', async () => {
    // `assets` and balance fields captured from live
    // `GET https://mainnet.zklighter.elliot.ai/api/v1/account?by=l1_address&value=0x86DBd094BC7436BD106C53a6a137Ab0Ab810A6A9`.
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          available_balance: '0.000000',
          collateral: '8.227924',
          total_asset_value: '7.146448',
          cross_initial_margin_requirement: '10.997579',
          assets: [
            {
              symbol: 'USDC',
              asset_id: 3,
              balance: '0.000000',
              locked_balance: '0.000000',
              margin_mode: 'enabled',
              margin_balance: '8.227924674749',
            },
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toEqual([
      {
        categoryId: 'lighter',
        asset: {
          providerId: 'lighter',
          id: 'USDC',
          displaySymbol: 'USDC',
          logoURI: USDC_LOGO,
        },
        units: '8.227924674749',
        valueUsd: '8.227924674749',
        price: '1',
        transferable: '0',
      },
    ])
    expect(account.balances).toEqual([])
    expect(account.config).toMatchObject({ availableBalance: '0.000000' })
  })

  it('omits zero-unit spot holdings', async () => {
    accountPayload = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            { ...ACCOUNT_WITH_SPOT.accounts[0].assets[0], balance: '0' },
            ACCOUNT_WITH_SPOT.accounts[0].assets[1],
          ],
        },
      ],
    }
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(
      account.balances.map((balance) => balance.asset.displaySymbol)
    ).toEqual(['BTC'])
  })
})

describe('LighterProvider — getAccount spot balance pricing', () => {
  const ETH_USDC_SPOT_MARKET = {
    providerId: 'lighter',
    id: '2048',
    categoryId: 'spot',
    baseAsset: {
      providerId: 'lighter',
      id: '1',
      displaySymbol: 'ETH',
      logoURI: '',
    },
    quoteAsset: {
      providerId: 'lighter',
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    },
    szDecimals: 4,
  }
  // An unparsable mark on the settlement asset's spot market: getAccount
  // rejects if the settlement asset is ever requested for pricing.
  const USDC_SPOT_MARKET = {
    ...ETH_USDC_SPOT_MARKET,
    id: '2049',
    baseAsset: {
      providerId: 'lighter',
      id: '3',
      displaySymbol: 'USDC',
      logoURI: '',
    },
  }
  // An unparsable mark on a spot market the account holds zero of.
  const LINK_SPOT_MARKET = {
    ...ETH_USDC_SPOT_MARKET,
    id: '2050',
    baseAsset: {
      providerId: 'lighter',
      id: '5',
      displaySymbol: 'LINK',
      logoURI: '',
    },
  }
  const MARKETS_WITH_SPOT = {
    markets: [
      ...MARKETS_RESPONSE.markets,
      ETH_USDC_SPOT_MARKET,
      USDC_SPOT_MARKET,
      LINK_SPOT_MARKET,
    ],
  }
  // The perps BTC market '0' has baseAsset id '0', the same string as the BTC
  // spot asset_id, so a price it carries must not reach the BTC spot row.
  const CONTEXT: PricesResponse = {
    prices: [
      {
        provider: 'lighter',
        marketId: '2048',
        midPrice: '2714.1',
        markPrice: '2714.1',
      },
      {
        provider: 'lighter',
        marketId: '2049',
        midPrice: 'n/a',
        markPrice: 'n/a',
      },
      {
        provider: 'lighter',
        marketId: '2050',
        midPrice: 'n/a',
        markPrice: 'n/a',
      },
      {
        provider: 'lighter',
        marketId: '0',
        midPrice: '50000',
        markPrice: '50000',
      },
    ],
  }
  const ACCOUNT_WITH_SPOT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        assets: [
          {
            symbol: 'USDC',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '0',
          },
          {
            symbol: 'ETH',
            asset_id: 1,
            balance: '0.3',
            locked_balance: '0',
            margin_balance: '0',
          },
          {
            symbol: 'BTC',
            asset_id: 0,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
          },
          {
            symbol: 'LINK',
            asset_id: 5,
            balance: '0',
            locked_balance: '0',
            margin_balance: '0',
          },
        ],
      },
    ],
  }

  let contextUrls: string[] = []

  beforeEach(() => {
    contextUrls = []
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        contextUrls.push(url)
        return respond(CONTEXT)
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_SPOT)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(ACCOUNT_WITH_SPOT)
      }
      return undefined
    })
  })

  const balanceOf = async (symbol: string) => {
    const provider = lighterProvider()
    provider.bind({
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient)
    const account = await provider.getAccount({ address: ADDRESS })
    return account.balances.find((b) => b.asset.displaySymbol === symbol)
  }

  it('prices a spot row from the mark of the spot market whose base asset is the row asset_id', async () => {
    const eth = await balanceOf('ETH')
    expect(eth?.price).toBe('2714.1')
    // 0.3 * 2714.1 is 814.2299999999999 in float math.
    expect(eth?.valueUsd).toBe('814.23')
  })

  it('leaves a spot asset unpriced when only a perps market shares its id', async () => {
    const btc = await balanceOf('BTC')
    expect(btc?.valueUsd).toBe('0')
    expect(btc?.price).toBeUndefined()
  })

  it('prices held spot rows when an unheld spot market carries an unparsable mark', async () => {
    const eth = await balanceOf('ETH')
    expect(eth?.price).toBe('2714.1')
    expect(await balanceOf('LINK')).toBeUndefined()
  })

  it('keeps the settlement row at a price of 1', async () => {
    const usdc = await balanceOf('USDC')
    expect(usdc?.price).toBe('1')
    expect(usdc?.valueUsd).toBe('10')
  })

  it('reads the market context for its own provider', async () => {
    await balanceOf('ETH')
    expect(contextUrls).toHaveLength(1)
    expect(new URL(contextUrls[0]).searchParams.get('provider')).toBe('lighter')
  })

  it('rejects the account read when the market context read fails', async () => {
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        return new Response('boom', { status: 500 })
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_SPOT)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(ACCOUNT_WITH_SPOT)
      }
      return undefined
    })
    await expect(balanceOf('ETH')).rejects.toBeInstanceOf(PerpsError)
  })

  it('rejects the account read when a margin-only asset has an unparsable spot mark', async () => {
    const LINK_MARGIN_ACCOUNT = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              symbol: 'LINK',
              asset_id: 5,
              balance: '0',
              locked_balance: '0',
              margin_balance: '4',
            },
          ],
        },
      ],
    }
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        return respond(CONTEXT)
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_SPOT)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(LINK_MARGIN_ACCOUNT)
      }
      return undefined
    })
    const provider = lighterProvider()
    provider.bind({
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient)

    await expect(provider.getAccount({ address: ADDRESS })).rejects.toThrow(
      /markPrice/
    )
  })

  it('gives each asset with a margin_balance its own collateral row, priced like the spot rows', async () => {
    const MARGIN_ACCOUNT = {
      ...ACCOUNT_WITH_SPOT,
      accounts: [
        {
          ...ACCOUNT_WITH_SPOT.accounts[0],
          assets: [
            {
              symbol: 'USDC',
              asset_id: 3,
              balance: '0',
              locked_balance: '0',
              margin_balance: '25.5',
            },
            {
              symbol: 'ETH',
              asset_id: 1,
              balance: '0',
              locked_balance: '0',
              margin_balance: '0.3',
            },
            {
              symbol: 'BTC',
              asset_id: 0,
              balance: '0',
              locked_balance: '0',
              margin_balance: '2',
            },
          ],
        },
      ],
    }
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/marketsContext')) {
        return respond(CONTEXT)
      }
      if (url.includes('backend.test/v1/perps/markets')) {
        return respond(MARKETS_WITH_SPOT)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(MARGIN_ACCOUNT)
      }
      return undefined
    })
    const provider = lighterProvider()
    provider.bind({
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(
      account.collateralBalances.map(
        ({ asset, units, valueUsd, price, transferable }) => ({
          id: asset.id,
          units,
          valueUsd,
          price,
          transferable,
        })
      )
    ).toEqual([
      {
        id: 'USDC',
        units: '25.5',
        valueUsd: '25.5',
        price: '1',
        transferable: '25.5',
      },
      {
        id: '1',
        units: '0.3',
        valueUsd: '814.23',
        price: '2714.1',
        transferable: '0',
      },
      {
        id: '0',
        units: '2',
        valueUsd: '0',
        price: undefined,
        transferable: '0',
      },
    ])
    expect(account.balances).toEqual([])
  })
})

describe('LighterProvider — deployment-aware collateral display', () => {
  // The RH deployment holds USDG in asset slot 3 — the slot mainnet holds USDC
  // in — alongside its equity tokens, so only the instance disambiguates them.
  const RH_ACCOUNT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        cross_asset_value: '450',
        assets: [
          {
            symbol: 'USDG',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '10',
            margin_mode: 'disabled',
          },
          {
            symbol: 'AAPL',
            asset_id: 4,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
            margin_mode: 'enabled',
          },
        ],
      },
    ],
  }

  // The backend serves no asset registry for this instance, so the spot
  // descriptors fall back to the account payload's own symbols.
  const stubFetch = (providersPayload: unknown) => {
    overrideFetch((url) => {
      if (url.includes('backend.test/v1/perps/assets')) {
        return respond({ assets: [] })
      }
      if (url.includes('backend.test/v1/perps/providers')) {
        return respond(providersPayload)
      }
      if (url.includes('/api/v1/account?')) {
        return respond(RH_ACCOUNT)
      }
      return undefined
    })
  }

  /** Fresh client per call — the market/asset registries are cached per client. */
  const accountFrom = (provider: LighterPerpsProvider) => {
    provider.bind({
      config: { apiUrl: 'https://backend.test/v1/perps' },
    } as PerpsSDKClient)
    return provider.getAccount({ address: ADDRESS })
  }

  it('falls back to the RH deployment collateral (USDG) when the backend has no RH category', async () => {
    stubFetch(PROVIDERS_RESPONSE)
    const account = await accountFrom(lighterRhProvider())
    expect(account.collateralBalances[0].asset).toEqual({
      providerId: LIGHTER_RH_PROVIDER_KEY,
      id: 'USDG',
      displaySymbol: 'USDG',
      logoURI: '',
    })
  })

  it('falls back to USDC for the mainnet instance', async () => {
    stubFetch({ providers: [] })
    const account = await accountFrom(lighterProvider())
    expect(account.collateralBalances[0].asset).toEqual({
      providerId: LIGHTER_PROVIDER_KEY,
      id: 'USDC',
      displaySymbol: 'USDC',
      logoURI: '',
    })
  })

  it("values the RH deployment's own collateral 1:1 and leaves its equity tokens unpriced", async () => {
    stubFetch(PROVIDERS_RESPONSE)
    const account = await accountFrom(lighterRhProvider())
    expect(account.balances).toEqual([
      {
        categoryId: 'spot',
        asset: {
          providerId: LIGHTER_RH_PROVIDER_KEY,
          id: '3',
          displaySymbol: 'USDG',
          logoURI: '',
        },
        units: '10',
        valueUsd: '10',
        price: '1',
        transferable: '10',
      },
      {
        categoryId: 'spot',
        asset: {
          providerId: LIGHTER_RH_PROVIDER_KEY,
          id: '4',
          displaySymbol: 'AAPL',
          logoURI: '',
        },
        units: '2',
        valueUsd: '0',
        transferable: '2',
      },
    ])
  })
})

describe('LighterProvider — getAccount balance categoryId', () => {
  // The null-quote category id differs from SPOT_CATEGORY_ID, so the
  // spot assertion fails if getAccount reads the spot id from /providers.
  const PERPS_CATEGORY_ID = 'perps'
  const SPOT_CATEGORY_ID_FROM_METADATA = 'cash'
  const PROVIDERS_PERPS_CATEGORY = {
    providers: [
      {
        key: 'lighter',
        categories: [
          {
            id: PERPS_CATEGORY_ID,
            quoteAsset: {
              providerId: 'lighter',
              id: 'USDC',
              displaySymbol: 'USDC',
              logoURI: 'https://cdn.test/usdc-category.png',
            },
          },
          { id: SPOT_CATEGORY_ID_FROM_METADATA, quoteAsset: null },
        ],
      },
    ],
  }
  const ACCOUNT_WITH_SPOT = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...SIMPLE_ACCOUNT,
        assets: [
          {
            symbol: 'USDC',
            asset_id: 3,
            balance: '10',
            locked_balance: '0',
            margin_balance: '10',
          },
          {
            symbol: 'BTC',
            asset_id: 0,
            balance: '2',
            locked_balance: '0',
            margin_balance: '0',
          },
        ],
      },
    ],
  }

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/marketsContext')) {
          return respond(MARKETS_CONTEXT_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond(MARKETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/assets')) {
          return respond(ASSETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_PERPS_CATEGORY)
        }
        if (u.includes('/api/v1/account?')) {
          return respond(ACCOUNT_WITH_SPOT)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond(APIKEYS_EMPTY)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  it('labels collateral with the fixed-quote category from /providers, not the provider key or markets', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.collateralBalances).toHaveLength(1)
    expect(account.collateralBalances[0].categoryId).toBe(PERPS_CATEGORY_ID)
    expect(account.collateralBalances[0].asset.logoURI).toBe(
      'https://cdn.test/usdc-category.png'
    )
  })

  it('labels spot token holdings with SPOT_CATEGORY_ID, not the null-quote category id from /providers', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.balances.length).toBeGreaterThan(0)
    for (const balance of account.balances) {
      expect(balance.categoryId).toBe(SPOT_CATEGORY_ID)
    }
  })
})
