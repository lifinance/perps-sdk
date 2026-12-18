import {
  createMemoryStorage,
  isDecimalString,
  type PerpsSDKClient,
} from '@lifi/perps-sdk'
import {
  type AccountConfig,
  type LighterAccountConfig,
  MarginMode,
  PerpsErrorCode,
  SPOT_CATEGORY_ID,
} from '@lifi/perps-types'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  LIGHTER_ASSET_DETAILS_RESPONSE,
  LIGHTER_RH_ASSET_DETAILS_RESPONSE,
} from '../test/assetDetails.js'
import {
  ACCOUNT_PAYLOAD,
  ADDRESS,
  APIKEYS_EMPTY,
  ASSETS_RESPONSE,
  type FetchOverride,
  fetchMock,
  MARKETS_CONTEXT_RESPONSE,
  MARKETS_RESPONSE,
  overrideFetch,
  PROVIDERS_RESPONSE,
  RH_STORED_API_KEY,
  recorded,
  respond,
  SIMPLE_ACCOUNT,
  STORED_API_KEY,
  STUB_CLIENT,
  seedReadOnlyToken,
  sentToken,
  storageWithApiKey,
  storageWithReadOnlyToken,
  stubAccount,
} from '../test/LighterProviderFixtures.js'
import {
  DEFAULT_LIGHTER_REST_URL,
  LIGHTER_CODE_ACCOUNT_NOT_FOUND,
  LIGHTER_RH_PROVIDER_KEY,
  LIGHTER_RH_REST_URL,
} from './constants.js'
import {
  type LighterPerpsProvider,
  lighterProvider,
  lighterRhProvider,
} from './LighterProvider.js'
import {
  LT_ACCOUNT_TRADING_MODE_SIMPLE,
  LT_ACCOUNT_TRADING_MODE_UNIFIED,
  LT_MARGIN_MODE_ISOLATED,
} from './types/index.js'

describe('LighterProvider — pooled collateral', () => {
  it.each([
    ['lighter', LT_ACCOUNT_TRADING_MODE_UNIFIED, true, lighterProvider],
    ['lighter', LT_ACCOUNT_TRADING_MODE_SIMPLE, false, lighterProvider],
    ['lighter-rh', LT_ACCOUNT_TRADING_MODE_UNIFIED, true, lighterRhProvider],
    ['lighter-rh', LT_ACCOUNT_TRADING_MODE_SIMPLE, false, lighterRhProvider],
  ])('%s reports account_trading_mode %i as pooledCollateral %s', async (_key, mode, pooled, create) => {
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [
              { ...ACCOUNT_PAYLOAD.accounts[0], account_trading_mode: mode },
            ],
          })
        : undefined
    )
    const provider = create({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ pooledCollateral: pooled })
  })
})

describe('LighterProvider — account tier', () => {
  /** The Lighter arm of the account config, narrowed by its discriminant. */
  const lighterConfigOf = (config: AccountConfig): LighterAccountConfig => {
    if (config.provider !== 'lighter') {
      throw new Error(`expected the lighter config arm, got ${config.provider}`)
    }
    return config
  }

  const USER_TIER_CODE: Readonly<Record<string, string>> = {
    standard: 'STD',
    plus: 'PLS',
    premium: 'PRM',
  }

  const limitsWith = (userTierName: string): Response =>
    respond({
      code: 0,
      max_llp_percentage: 0,
      max_llp_amount: '0',
      user_tier: USER_TIER_CODE[userTierName] ?? userTierName,
      user_tier_name: userTierName,
      can_create_public_pool: false,
      current_maker_fee_tick: 50,
      current_taker_fee_tick: 50,
      leased_lit: '0',
      effective_lit_stakes: '0',
    })

  it.each([
    ['lighter', '0'],
    [SPOT_CATEGORY_ID, '2048'],
  ])('returns the account fee tier for a %s market', async (categoryId, marketId) => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId, categoryId },
      })
    ).resolves.toEqual({ maker: '0.0001', taker: '0.00028' })
  })

  it('returns the zero account tier when no read credential exists', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)

    await expect(
      provider.getFeeTierForMarket?.({
        address: ADDRESS,
        market: { marketId: '0', categoryId: 'lighter' },
      })
    ).resolves.toEqual({ maker: '0', taker: '0' })
  })

  it.each([
    'plus',
    'standard',
  ])('carries the accountLimits tier string "%s" into the account config', async (tier) => {
    overrideFetch((url) =>
      url.includes('/api/v1/accountLimits') ? limitsWith(tier) : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountLimits'))
    ).toBeDefined()
    expect(lighterConfigOf(account.config).userTierName).toBe(tier)
  })

  it('leaves the tier string absent when accountLimits omits it', async () => {
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountLimits'))
    ).toBeDefined()
    expect(lighterConfigOf(account.config).userTierName).toBeUndefined()
  })

  it.each([
    ['a sub-micro', 0.35, '0.00000035'],
    ['a 1e21', 1e27, '1000000000000000000000'],
  ])('spells %s fee tier from the fee tick without an exponent', async (_label, tick, fee) => {
    overrideFetch((url) =>
      url.includes('/api/v1/accountLimits')
        ? respond({
            code: 0,
            user_tier: 'STD',
            current_maker_fee_tick: tick,
            current_taker_fee_tick: tick,
          })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    const { feeTier } = await provider.getAccount({ address: ADDRESS })
    expect(feeTier).toEqual({ maker: fee, taker: fee })
    expect(isDecimalString(feeTier.maker)).toBe(true)
    expect(isDecimalString(feeTier.taker)).toBe(true)
  })

  it.each([
    [
      'a non-numeric',
      { current_maker_fee_tick: 'abc', current_taker_fee_tick: 'abc' },
    ],
    ['an absent', {}],
  ])('rejects getAccount with ValidationError on %s fee tick', async (_label, ticks) => {
    overrideFetch((url) =>
      url.includes('/api/v1/accountLimits')
        ? respond({ code: 0, user_tier: 'STD', ...ticks })
        : undefined
    )
    const provider = lighterProvider({
      storage: await storageWithReadOnlyToken('caller-token'),
    })
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('leaves the tier string absent on the unauthenticated read', async () => {
    const provider = lighterProvider({ storage: createMemoryStorage() })
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/accountLimits'))
    ).toBeUndefined()
    expect(lighterConfigOf(account.config).userTierName).toBeUndefined()
  })
})

describe('LighterProvider — referralPresent', () => {
  const APPLIED_CODE = 'TEST-REF-CODE'

  const stubProvidersMetadata = (providerKeys: string[]): void => {
    overrideFetch((url) =>
      url.includes('backend.test/v1/perps/providers')
        ? respond({
            providers: providerKeys.map((key) => ({
              ...PROVIDERS_RESPONSE.providers[0],
              key,
            })),
          })
        : undefined
    )
  }

  it('uses the referral marker persisted by SET_REFERRAL without an authenticated referral read', async () => {
    stubProvidersMetadata(['lighter'])
    const storage = await storageWithApiKey({
      ...STORED_API_KEY,
      appliedReferralCode: APPLIED_CODE,
    })
    await seedReadOnlyToken(storage, 'ref-token')
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ referralPresent: true })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/referral/userReferrals'))
    ).toBeUndefined()
  })

  it('is true when the persisted marker names a foreign referral code', async () => {
    stubProvidersMetadata(['lighter'])
    const storage = await storageWithApiKey({
      ...STORED_API_KEY,
      appliedReferralCode: 'SOMEONE-ELSE',
    })
    const provider = lighterProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ referralPresent: true })
  })

  it('is false when the key record has no persisted referral marker', async () => {
    stubProvidersMetadata(['lighter'])
    const provider = lighterProvider({ storage: await storageWithApiKey() })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ referralPresent: false })
  })

  it('selects the persisted referral marker by provider instance', async () => {
    stubProvidersMetadata(['lighter', LIGHTER_RH_PROVIDER_KEY])
    const storage = await storageWithApiKey({
      ...RH_STORED_API_KEY,
      appliedReferralCode: APPLIED_CODE,
    })
    const provider = lighterRhProvider({ storage })
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.config).toMatchObject({ referralPresent: true })
    expect(
      recorded.find((r) => r.url.includes('/api/v1/referral/userReferrals'))
    ).toBeUndefined()
  })
})

describe('LighterProvider — assetCollateral projection', () => {
  it("decodes each held asset's margin_mode into an enabled flag", async () => {
    stubAccount([
      {
        symbol: 'BTC',
        asset_id: 0,
        balance: '1',
        locked_balance: '0',
        margin_balance: '0',
        multiplier: '1.000000000000000000',
        margin_mode: 'enabled',
      },
      {
        symbol: 'USDC',
        asset_id: 3,
        balance: '5',
        locked_balance: '0',
        margin_balance: '0',
        multiplier: '1.000000000000000000',
        margin_mode: 'disabled',
      },
    ])
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      provider: 'lighter',
      assetCollateral: [
        { assetId: '0', enabled: true },
        { assetId: '3', enabled: false },
      ],
    })
  })

  it('omits assets whose margin_mode Lighter does not surface', async () => {
    stubAccount([
      {
        symbol: 'BTC',
        asset_id: 0,
        balance: '1',
        locked_balance: '0',
        margin_balance: '0',
        multiplier: '1.000000000000000000',
        margin_mode: 'enabled',
      },
      {
        symbol: 'ETH',
        asset_id: 5,
        balance: '2',
        locked_balance: '0',
        margin_balance: '0',
        multiplier: '1.000000000000000000',
      },
    ])
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(account.config).toMatchObject({
      assetCollateral: [{ assetId: '0', enabled: true }],
    })
  })
})

describe('LighterProvider — spot transferable', () => {
  const heldUsdc = (balance: string, lockedBalance: string) => ({
    symbol: 'USDC',
    asset_id: 3,
    balance,
    locked_balance: lockedBalance,
    margin_balance: '0',
    multiplier: '1.000000000000000000',
    margin_mode: 'enabled',
  })

  it.each([
    ['a partial lock', '27.69', '5', '22.69'],
    ['a full lock', '5303.615000', '5303.615000', '0'],
    ['no lock', '27.69', '0', '27.69'],
    ['a lock above the balance', '27.69', '30', '0'],
  ])('releases balance minus locked_balance for %s', async (_case, balance, lockedBalance, expected) => {
    stubAccount([heldUsdc(balance, lockedBalance)])
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      account.balances.map((b) => [b.categoryId, b.units, b.transferable])
    ).toEqual([['spot', balance, expected]])
  })
})

describe('LighterProvider — data-read account-access contract', () => {
  type Access = 'no credential' | 'rejected credential' | 'no account' | 'empty'
  const ACCESS: readonly Access[] = [
    'no credential',
    'rejected credential',
    'no account',
    'empty',
  ]
  /** The thrown code, or the value the read's projection resolves to. */
  type Outcome = PerpsErrorCode | { resolves: object }

  const DEFAULT_LEVERAGE = 20
  const EMPTY = { resolves: [] }
  const VENUE_DEFAULT = {
    resolves: {
      isDefault: true,
      marginMode: MarginMode.CROSS,
      leverage: String(DEFAULT_LEVERAGE),
    },
  }
  const AUTHED: Record<Access, Outcome> = {
    'no credential': PerpsErrorCode.SetupRequired,
    'rejected credential': PerpsErrorCode.Unauthorized,
    'no account': PerpsErrorCode.AccountNotFound,
    empty: EMPTY,
  }
  // Lighter serves the account read without a token, so these reads have no
  // credential to miss or to be rejected.
  const PUBLIC_ACCOUNT: Record<Access, Outcome> = {
    'no credential': EMPTY,
    'rejected credential': EMPTY,
    'no account': PerpsErrorCode.AccountNotFound,
    empty: EMPTY,
  }

  const access: Record<Access, FetchOverride> = {
    'no credential': () => undefined,
    'rejected credential': (_url, init) =>
      sentToken(init) === null
        ? undefined
        : respond({ message: 'unauthorized' }, 401),
    'no account': (url) =>
      url.includes('/api/v1/account?')
        ? respond({ code: 21100, message: 'account not found' }, 400)
        : undefined,
    empty: (url) => {
      if (url.includes('/api/v1/accountInactiveOrders')) {
        return respond({ code: 0, next_cursor: '', orders: [] })
      }
      if (url.includes('/api/v1/trades')) {
        return respond({ code: 0, next_cursor: '', trades: [] })
      }
      if (url.includes('/api/v1/deposit/history')) {
        return respond({ code: 0, deposits: [] })
      }
      if (url.includes('/api/v1/pnl')) {
        return respond({ code: 200, resolution: '1h', pnl: [] })
      }
      return undefined
    },
  }

  const READS: ReadonlyArray<
    [
      string,
      (p: LighterPerpsProvider) => Promise<unknown>,
      Record<Access, Outcome>,
    ]
  > = [
    [
      'getOrders',
      (p) => p.getOrders({ address: ADDRESS }).then((r) => r.orders),
      AUTHED,
    ],
    [
      'getOrder',
      (p) => p.getOrder({ address: ADDRESS, id: '7' }),
      { ...AUTHED, empty: PerpsErrorCode.OrderNotFound },
    ],
    [
      'getFills',
      (p) => p.getFills({ address: ADDRESS }).then((r) => r.items),
      AUTHED,
    ],
    [
      'getActivity',
      (p) => p.getActivity({ address: ADDRESS }).then((r) => r.items),
      AUTHED,
    ],
    [
      'getPortfolioHistory',
      (p) =>
        p.getPortfolioHistory!({ address: ADDRESS, range: '7d' }).then(
          (r) => r.points
        ),
      AUTHED,
    ],
    [
      'getPositions',
      (p) => p.getPositions({ address: ADDRESS }).then((r) => r.positions),
      PUBLIC_ACCOUNT,
    ],
    [
      'getWithdrawableBalances',
      (p) => p.getWithdrawableBalances!({ address: ADDRESS }),
      PUBLIC_ACCOUNT,
    ],
    [
      'getAvailableToTrade',
      (p) => p.getAvailableToTrade!({ address: ADDRESS, marketId: '0' }),
      {
        'no credential': { resolves: { marketId: '0' } },
        'rejected credential': PerpsErrorCode.Unauthorized,
        'no account': PerpsErrorCode.AccountNotFound,
        empty: { resolves: { marketId: '0' } },
      },
    ],
    // A wallet without an account has no saved setting, just like an account without a market row.
    [
      'getMarketSettings',
      (p) =>
        p.getMarketSettings({
          address: ADDRESS,
          market: { marketId: '0', categoryId: 'lighter' },
        }),
      {
        'no credential': VENUE_DEFAULT,
        'rejected credential': VENUE_DEFAULT,
        'no account': VENUE_DEFAULT,
        empty: VENUE_DEFAULT,
      },
    ],
  ]

  it.each(
    READS.flatMap(([read, call, outcomes]) =>
      ACCESS.map((state) => [read, state, call, outcomes[state]] as const)
    )
  )('%s with %s', async (_read, state, call, outcome) => {
    overrideFetch((url, init) => {
      if (
        url.includes('backend.test/v1/perps/markets') &&
        !url.includes('marketsContext')
      ) {
        return respond({
          markets: [
            {
              ...MARKETS_RESPONSE.markets[0],
              defaultLeverage: DEFAULT_LEVERAGE,
            },
          ],
        })
      }
      return access[state](url, init)
    })
    const provider = lighterProvider(
      state === 'no credential'
        ? {}
        : { storage: await storageWithReadOnlyToken('caller-token') }
    )
    provider.bind(STUB_CLIENT)

    if (typeof outcome === 'object') {
      await expect(call(provider)).resolves.toMatchObject(outcome.resolves)
      return
    }
    await expect(call(provider)).rejects.toMatchObject({
      name: 'PerpsError',
      code: outcome,
    })
    if (outcome === PerpsErrorCode.SetupRequired) {
      expect(recorded).toEqual([])
    }
  })
})

describe('LighterProvider — getAccount carries positions', () => {
  const accountWithPosition = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '5.00',
            open_order_count: 0,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '1.0',
            avg_entry_price: '50000',
            position_value: '50000',
            unrealized_pnl: '10',
            realized_pnl: '0',
            liquidation_price: '40000',
            total_funding_paid_out: '0',
            margin_mode: 0,
            allocated_margin: '2500',
            total_discount: '0',
          },
        ],
      },
    ],
  }

  beforeEach(() => {
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) => {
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
          return respond(PROVIDERS_RESPONSE)
        }
        recorded.push({ url: u, init })
        if (u.includes('/api/v1/account?')) {
          return respond(accountWithPosition)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond(APIKEYS_EMPTY)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      }
    )
  })

  it('exposes positions deep-equal to getPositions for identical fixtures', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })
    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(account.positions).toEqual(positions)
    expect(account.positions).toHaveLength(1)
    expect(account.positions[0].market.id).toBe('0')
  })
})

describe('LighterProvider — getPositions keeps a row with a bad position_value', () => {
  it('keeps the row without the derived mark price and the mark-based fields, and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const goodRow = {
      market_id: 0,
      symbol: 'BTC',
      initial_margin_fraction: '5.00',
      open_order_count: 0,
      pending_order_count: 0,
      position_tied_order_count: 0,
      sign: 1,
      position: '1.0',
      avg_entry_price: '50000',
      position_value: '50000',
      unrealized_pnl: '10',
      realized_pnl: '0',
      liquidation_price: '40000',
      total_funding_paid_out: '0',
      margin_mode: LT_MARGIN_MODE_ISOLATED,
      allocated_margin: '3000',
      total_discount: '0',
    }
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [
              {
                ...ACCOUNT_PAYLOAD.accounts[0],
                positions: [
                  goodRow,
                  { ...goodRow, position_value: 'rest-bad-value' },
                ],
              },
            ],
          })
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(positions).toHaveLength(2)
    expect(positions[0]).toMatchObject({
      markPrice: '50000',
      positionValue: '50000',
      marginUsed: '3000',
      // 10 ÷ (1 × 50000 ÷ 20) × 100: entry notional ÷ leverage, not allocated_margin
      returnOnEquity: '0.4',
      effectiveLeverage: '16.67',
      liquidationDistance: '20',
    })
    expect(positions[1].size).toBe('1')
    expect(positions[1].markPrice).toBeUndefined()
    expect(positions[1].marginUsed).toBe('3000')
    expect(positions[1].returnOnEquity).toBe('0.4')
    expect(positions[1]).not.toHaveProperty('positionValue')
    expect(positions[1]).not.toHaveProperty('effectiveLeverage')
    expect(positions[1]).not.toHaveProperty('liquidationDistance')
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        "[lighter] position `position_value` is not readable, so the derived fields are absent: 'rest-bad-value'"
      )
    )
    warn.mockRestore()
  })
})

describe('LighterProvider — getPositions without a liquidation price', () => {
  it('leaves liquidationPrice absent for a cross row with liquidation_price "0"', async () => {
    // Cross BTC row from live `GET /api/v1/account?by=index&value=7684`.
    const crossRow = {
      market_id: 0,
      symbol: 'BTC',
      initial_margin_fraction: '2.00',
      open_order_count: 14,
      pending_order_count: 0,
      position_tied_order_count: 0,
      sign: 1,
      position: '0.56759',
      avg_entry_price: '84114.6',
      position_value: '47898.579546',
      unrealized_pnl: '155.946751',
      realized_pnl: '0.000000',
      liquidation_price: '0',
      total_funding_paid_out: '-2.506444',
      margin_mode: 0,
      margin_set_flag: 1,
      allocated_margin: '0.000000',
    }
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [
              { ...ACCOUNT_PAYLOAD.accounts[0], positions: [crossRow] },
            ],
          })
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const { positions } = await provider.getPositions({ address: ADDRESS })

    expect(positions).toHaveLength(1)
    expect(positions[0].marginMode).toBe(MarginMode.CROSS)
    expect(positions[0]).not.toHaveProperty('liquidationPrice')
  })
})

describe('LighterProvider — getAccount keeps a position with a bad position_value', () => {
  it('returns the position and totals instead of a throw', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const badRow = {
      market_id: 0,
      symbol: 'BTC',
      initial_margin_fraction: '5.00',
      open_order_count: 0,
      pending_order_count: 0,
      position_tied_order_count: 0,
      sign: 1,
      position: '1.0',
      avg_entry_price: '50000',
      position_value: 'rest-bad-value',
      unrealized_pnl: '10',
      realized_pnl: '0',
      liquidation_price: '40000',
      total_funding_paid_out: '0',
      margin_mode: 0,
      allocated_margin: '2500',
      total_discount: '0',
    }
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({
            ...ACCOUNT_PAYLOAD,
            accounts: [{ ...ACCOUNT_PAYLOAD.accounts[0], positions: [badRow] }],
          })
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toHaveLength(1)
    expect(account.positions[0].market.id).toBe('0')
    expect(account.positions[0].markPrice).toBeUndefined()
    expect(account.unrealizedPnl).toBe('10')
    warn.mockRestore()
  })
})

describe('LighterProvider — per-user reads without a Lighter account', () => {
  const accountNotFound: FetchOverride = (url) =>
    url.includes('/api/v1/account?')
      ? respond({ code: 21100, message: 'account not found' }, 400)
      : undefined

  it.each([
    ['lighter', lighterProvider],
    ['lighter-rh', lighterRhProvider],
  ])('%s getPositions throws AccountNotFound for the account-not-found body', async (_key, create) => {
    overrideFetch(accountNotFound)
    const provider = create()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getPositions({ address: ADDRESS, limit: 50 })
    ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
  })

  it('throws a failed account read', async () => {
    overrideFetch((url) =>
      url.includes('/api/v1/account?')
        ? respond({ code: 29500, message: 'internal server error' }, 500)
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getPositions({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ThirdPartyError })
  })

  it('throws a transport failure on the account read', async () => {
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        throw new TypeError('fetch failed')
      }
      return undefined
    })
    const provider = lighterProvider()
    provider.bind({
      config: { ...STUB_CLIENT.config, retry: false },
    } as PerpsSDKClient)
    await expect(provider.getPositions({ address: ADDRESS })).rejects.toThrow(
      new TypeError('fetch failed')
    )
  })

  it('throws a failed market registry sync', async () => {
    overrideFetch((url) =>
      url.includes('backend.test/v1/perps/markets')
        ? new Response('boom', { status: 500 })
        : undefined
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getPositions({ address: ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.DefaultError,
      message: 'Request failed with status code 500',
    })
  })

  it('keeps the getAccount account-not-found error', async () => {
    overrideFetch(accountNotFound)
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(
      provider.getAccount({ address: ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.AccountNotFound })
  })
})

describe('LighterProvider — getAccount margin and PnL totals', () => {
  const isolatedPosition = (
    allocatedMargin: string,
    unrealizedPnl: string
  ) => ({
    market_id: 0,
    symbol: 'BTC',
    initial_margin_fraction: '5.00',
    open_order_count: 0,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '0.001',
    avg_entry_price: '50000',
    position_value: '50',
    unrealized_pnl: unrealizedPnl,
    realized_pnl: '0',
    liquidation_price: '40000',
    total_funding_paid_out: '0',
    margin_mode: 1,
    allocated_margin: allocatedMargin,
    total_discount: '0',
  })

  let positions: ReturnType<typeof isolatedPosition>[]

  beforeEach(() => {
    positions = [isolatedPosition('0.1', '0.1'), isolatedPosition('0.2', '0.2')]
    fetchMock.mockImplementation(async (url: string | URL) => {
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
        return respond(PROVIDERS_RESPONSE)
      }
      if (u.includes('/api/v1/account?')) {
        return respond({
          ...ACCOUNT_PAYLOAD,
          accounts: [
            {
              ...ACCOUNT_PAYLOAD.accounts[0],
              positions,
            },
          ],
        })
      }
      if (u.includes('/api/v1/apikeys')) {
        return respond(APIKEYS_EMPTY)
      }
      throw new Error(`Unhandled URL in test: ${u}`)
    })
  })

  it('sums marginUsed and unrealizedPnl as exact decimals', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toHaveLength(2)
    expect(account.marginUsed).toBe('0.3')
    expect(account.unrealizedPnl).toBe('0.3')
  })

  it('renders a total below 1e-7 as a plain decimal', async () => {
    positions = [
      isolatedPosition('0.00000001', '0.00000001'),
      isolatedPosition('0.00000002', '0.00000002'),
    ]
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.marginUsed).toBe('0.00000003')
    expect(account.unrealizedPnl).toBe('0.00000003')
  })

  it.each([
    [
      'marginUsed',
      'unrealizedPnl',
      isolatedPosition('not-a-decimal', '0.1'),
      '0.2',
    ],
    [
      'unrealizedPnl',
      'marginUsed',
      isolatedPosition('0.1', 'not-a-decimal'),
      '0.2',
    ],
  ] as const)('omits the %s total, keeps %s and the rows, and warns once for a malformed term', async (absent, kept, malformed, keptTotal) => {
    positions = [malformed, isolatedPosition('0.1', '0.1')]
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    const account = await provider.getAccount({ address: ADDRESS })

    expect(account.positions).toHaveLength(2)
    expect(account).not.toHaveProperty(absent)
    expect(account[kept]).toBe(keptTotal)
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })
})

describe('LighterProvider — accountExists', () => {
  it('returns true when the account resolves', async () => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(provider.accountExists({ address: ADDRESS })).resolves.toBe(
      true
    )
  })

  it('returns false when Lighter reports the account-not-found body code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('/api/v1/account?')) {
          return respond({ code: LIGHTER_CODE_ACCOUNT_NOT_FOUND }, 400)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(provider.accountExists({ address: ADDRESS })).resolves.toBe(
      false
    )
  })

  it('rethrows on a non-account-not-found account error', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        if (u.includes('/api/v1/account?')) {
          return new Response('boom', { status: 500 })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    await expect(provider.accountExists({ address: ADDRESS })).rejects.toThrow()
  })
})

describe('LighterProvider — getMarginHealth', () => {
  const stubFetch = (
    account: Record<string, unknown>,
    assetDetails: (url: string) => Response = (url) =>
      respond(
        url.includes(LIGHTER_RH_REST_URL)
          ? LIGHTER_RH_ASSET_DETAILS_RESPONSE
          : LIGHTER_ASSET_DETAILS_RESPONSE
      )
  ) => {
    overrideFetch((url) => {
      if (url.includes('/api/v1/account?')) {
        return respond({
          ...ACCOUNT_PAYLOAD,
          accounts: [{ ...SIMPLE_ACCOUNT, ...account }],
        })
      }
      if (url.includes('/api/v1/assetDetails')) {
        return assetDetails(url)
      }
      return undefined
    })
  }

  const usdc = (marginBalance: string) => ({
    symbol: 'USDC',
    asset_id: 3,
    balance: '25',
    locked_balance: '0',
    margin_balance: marginBalance,
    margin_mode: 'disabled',
    multiplier: '1',
  })

  it('divides the venue maintenance margin by the liquidation value from the mainnet asset details', async () => {
    stubFetch({
      assets: [usdc('500')],
      cross_maintenance_margin_requirement: '100',
    })
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)

    expect(await provider.getMarginHealth!({ address: ADDRESS })).toEqual({
      ratio: '0.2',
      liquidationThreshold: '1',
    })
    expect(
      recorded.filter((r) => r.url.includes('/api/v1/assetDetails'))
    ).toEqual([
      expect.objectContaining({
        url: expect.stringContaining(DEFAULT_LIGHTER_REST_URL),
      }),
    ])
  })

  it('values unified margin assets with the asset details of the RH deployment', async () => {
    stubFetch({
      account_trading_mode: LT_ACCOUNT_TRADING_MODE_UNIFIED,
      assets: [
        { ...usdc('10'), symbol: 'USDG', margin_mode: 'enabled' },
        {
          symbol: 'AAPL',
          asset_id: 4,
          balance: '0',
          locked_balance: '0',
          margin_balance: '2',
          margin_mode: 'enabled',
          multiplier: '1.001090616965388660',
        },
      ],
      cross_maintenance_margin_requirement: '5',
    })
    const provider = lighterRhProvider()
    provider.bind(STUB_CLIENT)

    // 5 ÷ (10 × 1 × 1 + 2 × 348.49466 × 0.75)
    expect((await provider.getMarginHealth!({ address: ADDRESS }))?.ratio).toBe(
      '0.0093854062451506779107087091070106938633'
    )
  })

  it('rejects when the asset details read fails', async () => {
    stubFetch(
      {
        assets: [usdc('500')],
        cross_maintenance_margin_requirement: '100',
      },
      () => respond({ code: 29500, message: 'internal server error' }, 400)
    )
    const provider = lighterProvider()
    provider.bind({
      config: { ...STUB_CLIENT.config, retry: false },
    } as PerpsSDKClient)

    await expect(
      provider.getMarginHealth!({ address: ADDRESS })
    ).rejects.toThrow()
  })
})
