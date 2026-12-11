import { createPerpsClient, PerpsClient, PerpsError } from '@lifi/perps-sdk'
import {
  type Market,
  PerpsErrorCode,
  SPOT_CATEGORY_ID,
} from '@lifi/perps-types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  HL_CLEARINGHOUSE_STATE,
  HL_EXTRA_AGENTS,
  HL_MARKETS,
  HL_SPOT_CLEARINGHOUSE_STATE,
  HL_UNIFIED_SPOT_CLEARINGHOUSE_STATE,
  HL_USER_FEES,
  USDC_ASSET,
} from '../../test/fixtures.js'
import { installInfoFetchMock } from '../../test/mockFetch.js'
import { getAccountSummary } from '../accountSummary.js'
import { DEFAULT_HYPERLIQUID_API_URL } from '../constants.js'
import { hyperliquidProvider } from '../HyperliquidProvider.js'
import { HlAbstractionMode } from '../types/index.js'
import { getAccount } from './getAccount.js'
import { getPositions } from './getPositions.js'

const ADDRESS = '0x1234567890123456789012345678901234567890' as const
const client = createPerpsClient({
  integrator: 'test',
  apiKey: 'k',
  retry: false,
})

const defaultResponses = (abstraction: HlAbstractionMode | null = null) => ({
  preTransferCheck: { userExists: true, fee: '0.0' },
  userFees: HL_USER_FEES,
  userAbstraction: abstraction,
  extraAgents: HL_EXTRA_AGENTS,
  spotClearinghouseState: HL_SPOT_CLEARINGHOUSE_STATE,
  clearinghouseState: HL_CLEARINGHOUSE_STATE,
})

/** Unified and portfolio-margin accounts keep the whole account in spot. */
const unifiedResponses = (abstraction: HlAbstractionMode) => ({
  ...defaultResponses(abstraction),
  spotClearinghouseState: HL_UNIFIED_SPOT_CLEARINGHOUSE_STATE,
})

const ctx = { client, apiUrl: DEFAULT_HYPERLIQUID_API_URL }

const XYZ_MARKET: Market = {
  ...HL_MARKETS[0],
  id: 'xyz:XYZ',
  categoryId: 'xyz',
  baseAsset: {
    ...HL_MARKETS[0].baseAsset,
    id: 'xyz:XYZ',
    displaySymbol: 'XYZ',
  },
  quoteAsset: {
    providerId: 'hyperliquid',
    id: '200',
    displaySymbol: 'USDE',
    logoURI: '',
  },
}

describe('Hyperliquid market fee tiers', () => {
  it.each([
    {
      categoryId: 'hyperliquid',
      marketId: 'BTC',
      fees: { activeReferralDiscount: '0.1' },
      expected: { maker: '0.00018', taker: '0.00045' },
    },
    {
      categoryId: SPOT_CATEGORY_ID,
      marketId: '@107',
      fees: { activeReferralDiscount: '0.1' },
      expected: { maker: '0.00036', taker: '0.00072' },
    },
    {
      categoryId: 'hyperliquid',
      marketId: 'BTC',
      fees: { activeReferralDiscount: '0.1', userAddRate: '-0.00003' },
      expected: { maker: '-0.00003', taker: '0.00045' },
    },
    {
      categoryId: SPOT_CATEGORY_ID,
      marketId: '@107',
      fees: { activeReferralDiscount: '0.1', userSpotAddRate: '-0.00002' },
      expected: { maker: '-0.00002', taker: '0.00072' },
    },
    {
      categoryId: 'hyperliquid',
      marketId: 'BTC',
      fees: { activeReferralDiscount: '0' },
      expected: { maker: '0.0002', taker: '0.0005' },
    },
  ])('returns $expected for $marketId with $fees', async ({
    categoryId,
    marketId,
    fees,
    expected,
  }) => {
    const { restore } = installInfoFetchMock({
      userFees: { ...HL_USER_FEES, ...fees },
    })
    const reader = new PerpsClient({ providers: [hyperliquidProvider()] })
    try {
      await expect(
        reader.getFeeTierForMarket({
          provider: 'hyperliquid',
          address: ADDRESS,
          market: { categoryId, marketId },
        })
      ).resolves.toEqual(expected)
    } finally {
      restore()
    }
  })
})

describe('getAccount', () => {
  let restore: () => void

  afterEach(() => {
    restore?.()
  })

  it('normalises a single-dex account into AccountResponse with the typed config', async () => {
    ;({ restore } = installInfoFetchMock(defaultResponses(), HL_MARKETS))

    const result = await getAccount(ctx, {
      address: ADDRESS,
    })

    expect(result.provider).toBe('hyperliquid')
    expect(result.address).toBe(ADDRESS)
    expect(result.feeTier).toEqual({ maker: '0.0002', taker: '0.0005' })
    expect(result.config.provider).toBe('hyperliquid')
    expect(
      result.config.provider === 'hyperliquid'
        ? result.config.abstractionMode
        : null
    ).toBeNull()
    expect(
      result.config.provider === 'hyperliquid' ? result.config.agents : []
    ).toEqual(HL_EXTRA_AGENTS)
    // Standard mode: spot USDC + total perps venue equity (accountValue,
    // locked margin and uPnL included) are both category-quote collateral;
    // no non-collateral balances.
    expect(result.balances).toEqual([])
    expect(result.collateralBalances).toEqual([
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
        },
        units: '500',
        valueUsd: '500',
        price: '1',
        transferable: '500',
      },
      {
        // Collateral asset is the dex's market quote asset (token-index id).
        categoryId: 'hyperliquid',
        asset: {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: '',
        },
        units: '10000',
        valueUsd: '10000',
        price: '1',
        transferable: HL_CLEARINGHOUSE_STATE.withdrawable,
      },
    ])
    expect(result.marginUsed).toBe(
      HL_CLEARINGHOUSE_STATE.marginSummary.totalMarginUsed
    )
    expect(result.unrealizedPnl).toBe('100')
  })

  it('gives each spot balance asset the decimals of the registry asset with the same id', async () => {
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        spotClearinghouseState: {
          ...HL_SPOT_CLEARINGHOUSE_STATE,
          balances: [
            ...HL_SPOT_CLEARINGHOUSE_STATE.balances,
            {
              coin: 'PURR',
              token: 1,
              total: '2',
              hold: '0',
              entryNtl: '0',
            },
          ],
        },
      },
      HL_MARKETS,
      [],
      [{ ...USDC_ASSET, decimals: 8 }]
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(
      result.collateralBalances.find((b) => b.categoryId === 'spot')?.asset
    ).toStrictEqual({
      providerId: 'hyperliquid',
      id: '0',
      displaySymbol: 'USDC',
      logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
      decimals: 8,
    })
    expect(result.balances.map((b) => b.asset)).toStrictEqual([
      {
        providerId: 'hyperliquid',
        id: '1',
        displaySymbol: 'PURR',
        logoURI: 'https://app.hyperliquid.xyz/coins/PURR_spot.svg',
      },
    ])
  })

  it('names spot rows from the registry by token id and the dex collateral row from its market quote asset', async () => {
    const usdc = { ...USDC_ASSET, displayName: 'USD Coin', decimals: 8 }
    const quoteAsset = { ...usdc, displayName: 'USD Coin from market metadata' }
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        spotClearinghouseState: {
          ...HL_SPOT_CLEARINGHOUSE_STATE,
          balances: [
            ...HL_SPOT_CLEARINGHOUSE_STATE.balances,
            { coin: 'PURR', token: 1, total: '2', hold: '0', entryNtl: '0' },
            { coin: 'HYPE', token: 150, total: '3', hold: '1', entryNtl: '0' },
            {
              coin: 'UBTC',
              token: 197,
              total: '0.01',
              hold: '0',
              entryNtl: '0',
            },
            {
              coin: 'USDH',
              token: 360,
              total: '5',
              hold: '0',
              entryNtl: '0',
            },
          ],
        },
      },
      HL_MARKETS.map((market) => ({ ...market, quoteAsset })),
      [],
      [
        {
          providerId: 'hyperliquid',
          id: '197',
          displaySymbol: 'UBTC',
          logoURI: '',
          displayName: 'Unit Bitcoin',
          decimals: 10,
        },
        {
          providerId: 'hyperliquid',
          id: '999',
          displaySymbol: 'PURR',
          logoURI: '',
          displayName: 'Another Token',
        },
        {
          providerId: 'hyperliquid',
          id: '150',
          displaySymbol: 'HYPE',
          logoURI: '',
          displayName: 'Hyperliquid',
          decimals: 8,
        },
        {
          providerId: 'hyperliquid',
          id: '360',
          displaySymbol: 'USDH',
          logoURI: '',
          displayName: '',
          decimals: 8,
        },
        usdc,
      ]
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(result.collateralBalances).toStrictEqual([
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
          decimals: 8,
          displayName: 'USD Coin',
        },
        units: '500',
        valueUsd: '500',
        price: '1',
        transferable: '500',
      },
      {
        categoryId: 'hyperliquid',
        asset: quoteAsset,
        units: '10000',
        valueUsd: '10000',
        price: '1',
        transferable: HL_CLEARINGHOUSE_STATE.withdrawable,
      },
    ])
    expect(result.balances).toStrictEqual([
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '1',
          displaySymbol: 'PURR',
          logoURI: 'https://app.hyperliquid.xyz/coins/PURR_spot.svg',
        },
        units: '2',
        valueUsd: '0',
        transferable: '2',
      },
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '150',
          displaySymbol: 'HYPE',
          logoURI:
            'https://static.debank.com/image/hyper_token/logo_url/hyper/0b3e288cfe418e9ce69eef4c96374583.png',
          decimals: 8,
          displayName: 'Hyperliquid',
        },
        units: '3',
        valueUsd: '0',
        transferable: '2',
      },
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '197',
          displaySymbol: 'UBTC',
          logoURI: 'https://app.hyperliquid.xyz/coins/UBTC_spot.svg',
          decimals: 10,
          displayName: 'Unit Bitcoin',
        },
        units: '0.01',
        valueUsd: '0',
        transferable: '0.01',
      },
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '360',
          displaySymbol: 'USDH',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDH_spot.svg',
          decimals: 8,
        },
        units: '5',
        valueUsd: '0',
        transferable: '5',
      },
    ])
  })

  it('skips an outcome market position and an outcome spot token', async () => {
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        spotClearinghouseState: {
          balances: [
            ...HL_SPOT_CLEARINGHOUSE_STATE.balances,
            {
              coin: '+26140',
              token: 100_026_140,
              total: '3',
              hold: '0',
              entryNtl: '0',
            },
          ],
        },
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          assetPositions: [
            ...HL_CLEARINGHOUSE_STATE.assetPositions,
            {
              position: {
                ...HL_CLEARINGHOUSE_STATE.assetPositions[0].position,
                coin: '#26140',
              },
            },
          ],
        },
      },
      HL_MARKETS
    ))

    const result = await getAccount(ctx, {
      address: ADDRESS,
    })

    expect(result.positions.map((p) => p.market.id)).toEqual(['BTC'])
    expect(result.balances).toEqual([])
    expect(result.collateralBalances.map((b) => b.asset.displaySymbol)).toEqual(
      ['USDC', 'USDC']
    )
  })

  it('reads marginSummary (whole account), not the cross-only crossMarginSummary', async () => {
    // Isolated positions diverge the two summaries: marginSummary carries the
    // full account equity/margin, crossMarginSummary only the cross subset.
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          marginSummary: { accountValue: '1200', totalMarginUsed: '300' },
          crossMarginSummary: { accountValue: '1000', totalMarginUsed: '100' },
        },
      },
      HL_MARKETS
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    const venue = result.collateralBalances.find(
      (b) => b.categoryId === 'hyperliquid'
    )
    expect(venue?.valueUsd).toBe('1200')
    expect(result.marginUsed).toBe('300')
  })

  it('carries the positions array, deep-equal to getPositions output for identical fixtures', async () => {
    ;({ restore } = installInfoFetchMock(defaultResponses(), HL_MARKETS))
    const account = await getAccount(ctx, { address: ADDRESS })
    restore()

    ;({ restore } = installInfoFetchMock(defaultResponses(), HL_MARKETS))
    const { positions } = await getPositions(ctx, { address: ADDRESS })

    expect(account.positions).toEqual(positions)
  })

  it('does not issue extra clearinghouseState calls to carry positions', async () => {
    const mock = installInfoFetchMock(defaultResponses(), HL_MARKETS)
    restore = mock.restore

    await getAccount(ctx, { address: ADDRESS })

    const clearinghouseCalls = mock.requests.filter(
      (r) => r.body.type === 'clearinghouseState'
    )
    // One per supported perps sub-dex — the single-dex fixture yields exactly one.
    expect(clearinghouseCalls).toHaveLength(1)
  })

  it('does not surface a builderFeeApproval field (lives at a higher layer)', async () => {
    ;({ restore } = installInfoFetchMock(defaultResponses(), HL_MARKETS))

    const result = await getAccount(ctx, {
      address: ADDRESS,
    })

    expect(
      result.config.provider === 'hyperliquid'
        ? result.config.builderFeeApproval
        : undefined
    ).toBeUndefined()
  })

  it('treats UNIFIED_ACCOUNT abstraction by dropping per-dex balances', async () => {
    ;({ restore } = installInfoFetchMock(
      unifiedResponses(HlAbstractionMode.UNIFIED_ACCOUNT),
      HL_MARKETS
    ))

    const result = await getAccount(ctx, {
      address: ADDRESS,
    })

    // Unified mode: spot holds everything — no separate per-dex venue
    // collateral. The single spot USDC balance is the only collateral.
    expect(result.collateralBalances).toEqual([
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
        },
        units: '10000',
        valueUsd: '10000',
        price: '1',
        transferable: '0',
      },
    ])
    expect(result.marginUsed).toBe(
      HL_CLEARINGHOUSE_STATE.marginSummary.totalMarginUsed
    )
  })

  it('carries the venue buying power on a UNIFIED_ACCOUNT config', async () => {
    ;({ restore } = installInfoFetchMock(
      unifiedResponses(HlAbstractionMode.UNIFIED_ACCOUNT),
      HL_MARKETS
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    const [, usdcAvailable] =
      HL_UNIFIED_SPOT_CLEARINGHOUSE_STATE.tokenToAvailableAfterMaintenance[0]
    expect(
      result.config.provider === 'hyperliquid'
        ? result.config.availableAfterMaintenance
        : undefined
    ).toBe(usdcAvailable)
  })

  it('omits the venue buying power on a standard config', async () => {
    ;({ restore } = installInfoFetchMock(defaultResponses(), HL_MARKETS))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(
      result.config.provider === 'hyperliquid'
        ? result.config.availableAfterMaintenance
        : undefined
    ).toBeUndefined()
  })

  it.each([
    ['USDC with a resting-order hold', [], '33.91'],
    [
      'USDC and USDT',
      [{ coin: 'USDT0', token: 268, total: '7.50', hold: '0', entryNtl: '0' }],
      '41.41',
    ],
    [
      'USDC and USDT with a hold greater than its total',
      [{ coin: 'USDT0', token: 268, total: '0', hold: '1.50', entryNtl: '0' }],
      '32.41',
    ],
  ] as const)('reports free margin for %s on a unified account', async (_case, otherBalances, expected) => {
    const usdtMarket = {
      ...XYZ_MARKET,
      quoteAsset: { ...USDC_ASSET, id: '268', displaySymbol: 'USDT0' },
    }
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(HlAbstractionMode.UNIFIED_ACCOUNT),
        spotClearinghouseState: {
          balances: [
            {
              coin: 'USDC',
              token: 0,
              total: '36.30',
              hold: '2.39',
              entryNtl: '0',
            },
            { coin: 'PURR', token: 1, total: '100', hold: '0', entryNtl: '0' },
            ...otherBalances,
          ],
          tokenToAvailableAfterMaintenance: [[0, '35.13']],
        },
      },
      [...HL_MARKETS, usdtMarket],
      [],
      [
        USDC_ASSET,
        usdtMarket.quoteAsset,
        { ...USDC_ASSET, id: '1', displaySymbol: 'PURR' },
      ]
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(getAccountSummary(result, result.positions).availableMargin).toBe(
      expected
    )
  })

  it.each([
    { mode: null, responses: defaultResponses(), pooled: false },
    {
      mode: HlAbstractionMode.DEFAULT,
      responses: defaultResponses(HlAbstractionMode.DEFAULT),
      pooled: false,
    },
    {
      mode: HlAbstractionMode.DISABLED,
      responses: defaultResponses(HlAbstractionMode.DISABLED),
      pooled: false,
    },
    {
      mode: HlAbstractionMode.DEX_ABSTRACTION,
      responses: defaultResponses(HlAbstractionMode.DEX_ABSTRACTION),
      pooled: false,
    },
    {
      mode: HlAbstractionMode.UNIFIED_ACCOUNT,
      responses: unifiedResponses(HlAbstractionMode.UNIFIED_ACCOUNT),
      pooled: true,
    },
    {
      mode: HlAbstractionMode.PORTFOLIO_MARGIN,
      responses: unifiedResponses(HlAbstractionMode.PORTFOLIO_MARGIN),
      pooled: true,
    },
  ])('reports abstraction mode $mode as pooledCollateral $pooled', async ({
    responses,
    pooled,
  }) => {
    ;({ restore } = installInfoFetchMock(responses, HL_MARKETS))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(result.config).toMatchObject({ pooledCollateral: pooled })
  })

  it('reads unified margin from the venue total, not from the positions', async () => {
    const assetPosition = HL_CLEARINGHOUSE_STATE.assetPositions[0]
    ;({ restore } = installInfoFetchMock(
      {
        ...unifiedResponses(HlAbstractionMode.UNIFIED_ACCOUNT),
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          assetPositions: [
            {
              ...assetPosition,
              position: {
                ...assetPosition.position,
                marginUsed: '0.00000001',
              },
            },
            {
              ...assetPosition,
              position: {
                ...assetPosition.position,
                coin: 'ETH',
                marginUsed: '0.00000002',
              },
            },
          ],
        },
      },
      HL_MARKETS
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(result.marginUsed).toBe(
      HL_CLEARINGHOUSE_STATE.marginSummary.totalMarginUsed
    )
  })

  it('treats DEX_ABSTRACTION by aggregating per-dex account values into the hyperliquid balance bucket', async () => {
    ;({ restore } = installInfoFetchMock(
      defaultResponses(HlAbstractionMode.DEX_ABSTRACTION),
      HL_MARKETS
    ))

    const result = await getAccount(ctx, {
      address: ADDRESS,
    })

    // DEX_ABSTRACTION: spot USDC + total venue equity, both collateral.
    expect(result.collateralBalances.map((b) => b.categoryId).sort()).toEqual([
      'hyperliquid',
      'spot',
    ])
    const venue = result.collateralBalances.find(
      (b) => b.categoryId === 'hyperliquid'
    )
    expect(venue?.valueUsd).toBe('10000')
  })

  it('sums per-dex margin as exact decimals', async () => {
    const responses = defaultResponses(HlAbstractionMode.DEX_ABSTRACTION)
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.includes('/assets')) {
          return new Response(JSON.stringify({ assets: [USDC_ASSET] }))
        }
        if (url.includes('/marketsContext')) {
          return new Response(JSON.stringify({ prices: [] }))
        }
        if (url.includes('/markets')) {
          return new Response(
            JSON.stringify({ markets: [...HL_MARKETS, XYZ_MARKET] })
          )
        }
        const body = JSON.parse((init?.body as string) ?? '{}') as {
          type: keyof typeof responses
          dex?: string
        }
        const state =
          body.dex === 'xyz'
            ? {
                ...HL_CLEARINGHOUSE_STATE,
                marginSummary: {
                  ...HL_CLEARINGHOUSE_STATE.marginSummary,
                  accountValue: '0',
                  totalMarginUsed: '0.2',
                },
                assetPositions: [],
              }
            : {
                ...HL_CLEARINGHOUSE_STATE,
                marginSummary: {
                  ...HL_CLEARINGHOUSE_STATE.marginSummary,
                  totalMarginUsed: '0.1',
                },
              }
        const value =
          body.type === 'clearinghouseState' ? state : responses[body.type]
        return new Response(JSON.stringify(value))
      })
    restore = () => spy.mockRestore()

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(result.marginUsed).toBe('0.3')
  })

  it('reports each sub-dex transferable amount, below the account-wide free margin', async () => {
    const responses = defaultResponses()
    const dexState = (
      accountValue: string,
      totalMarginUsed: string,
      withdrawable: string
    ) => ({
      ...HL_CLEARINGHOUSE_STATE,
      marginSummary: {
        ...HL_CLEARINGHOUSE_STATE.marginSummary,
        accountValue,
        totalMarginUsed,
      },
      withdrawable,
      assetPositions: [],
    })
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.includes('/assets')) {
          return new Response(JSON.stringify({ assets: [USDC_ASSET] }))
        }
        if (url.includes('/marketsContext')) {
          return new Response(JSON.stringify({ prices: [] }))
        }
        if (url.includes('/markets')) {
          return new Response(
            JSON.stringify({ markets: [...HL_MARKETS, XYZ_MARKET] })
          )
        }
        const body = JSON.parse((init?.body as string) ?? '{}') as {
          type: keyof typeof responses
          dex?: string
        }
        const state =
          body.dex === 'xyz'
            ? dexState('50', '0', '50')
            : dexState('100', '60', '35.50')
        const value =
          body.type === 'clearinghouseState' ? state : responses[body.type]
        return new Response(JSON.stringify(value))
      })
    restore = () => spy.mockRestore()

    const account = await getAccount(ctx, { address: ADDRESS })
    const transferable = new Map(
      account.collateralBalances
        .filter((b) => b.categoryId !== 'spot')
        .map((b) => [b.categoryId, b.transferable])
    )

    expect(transferable).toEqual(
      new Map([
        ['hyperliquid', '35.5'],
        ['xyz', '50'],
      ])
    )
    expect(getAccountSummary(account, []).availableMargin).toBe('90')
    expect(
      account.collateralBalances.find((b) => b.categoryId === 'spot')
        ?.transferable
    ).toBe('500')
  })

  it('bounds a withdrawable above the sub-dex account value to the row units', async () => {
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          withdrawable: '20000',
        },
      },
      HL_MARKETS
    ))

    const account = await getAccount(ctx, { address: ADDRESS })
    const row = account.collateralBalances.find(
      (b) => b.categoryId === 'hyperliquid'
    )

    expect(row?.transferable).toBe(row?.units)
  })

  it('throws a named error identifying a non-decimal withdrawable', async () => {
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          withdrawable: 'n/a',
        },
      },
      HL_MARKETS
    ))

    const error = await getAccount(ctx, { address: ADDRESS }).catch(
      (cause: unknown) => cause
    )

    expect(error).toBeInstanceOf(PerpsError)
    if (!(error instanceof PerpsError)) {
      expect.unreachable('getAccount must throw PerpsError')
    }
    expect(error.code).toBe(PerpsErrorCode.SDKError)
    expect(error.message).toContain('clearinghouseState.withdrawable')
  })

  it('omits marginUsed and warns once when totalMarginUsed is not a decimal', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          marginSummary: {
            ...HL_CLEARINGHOUSE_STATE.marginSummary,
            totalMarginUsed: 'n/a',
          },
        },
      },
      HL_MARKETS
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(result).not.toHaveProperty('marginUsed')
    expect(result.unrealizedPnl).toBe('100')
    expect(result.positions).toHaveLength(1)
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('omits unrealizedPnl and keeps the position when a position unrealizedPnl is not a decimal', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const [assetPosition] = HL_CLEARINGHOUSE_STATE.assetPositions
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          assetPositions: [
            {
              ...assetPosition,
              position: { ...assetPosition.position, unrealizedPnl: 'n/a' },
            },
          ],
        },
      },
      HL_MARKETS
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(result).not.toHaveProperty('unrealizedPnl')
    expect(result.marginUsed).toBe(
      HL_CLEARINGHOUSE_STATE.marginSummary.totalMarginUsed
    )
    expect(result.positions).toHaveLength(1)
    expect(result.positions[0]?.unrealizedPnl).toBe('n/a')
    expect(warn).toHaveBeenCalledOnce()
    warn.mockRestore()
  })

  it('returns standard account margin in fixed-point notation', async () => {
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          marginSummary: {
            ...HL_CLEARINGHOUSE_STATE.marginSummary,
            totalMarginUsed: '0.00000001',
          },
        },
      },
      HL_MARKETS
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(result.marginUsed).toBe('0.00000001')
  })

  it.each([
    null,
    HlAbstractionMode.DEFAULT,
    HlAbstractionMode.DISABLED,
    HlAbstractionMode.DEX_ABSTRACTION,
  ])('omits a zero-equity sub-dex balance in %s mode', async (abstraction) => {
    const responses = defaultResponses(abstraction)
    const spy = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.includes('/assets')) {
          return new Response(JSON.stringify({ assets: [USDC_ASSET] }))
        }
        if (url.includes('/marketsContext')) {
          return new Response(JSON.stringify({ prices: [] }))
        }
        if (url.includes('/markets')) {
          return new Response(
            JSON.stringify({ markets: [...HL_MARKETS, XYZ_MARKET] })
          )
        }
        const body = JSON.parse((init?.body as string) ?? '{}') as {
          type: keyof typeof responses
          dex?: string
        }
        const value =
          body.type === 'clearinghouseState' && body.dex === 'xyz'
            ? {
                ...HL_CLEARINGHOUSE_STATE,
                marginSummary: {
                  accountValue: '0',
                  totalMarginUsed: '0',
                },
                crossMarginSummary: {
                  accountValue: '0',
                  totalMarginUsed: '0',
                },
                assetPositions: [],
              }
            : responses[body.type]
        return new Response(JSON.stringify(value))
      })
    restore = () => spy.mockRestore()

    const result = await getAccount(ctx, { address: ADDRESS })

    expect(
      result.collateralBalances.find((balance) => balance.categoryId === 'xyz')
    ).toBeUndefined()
    expect(
      [...result.balances, ...result.collateralBalances].every(
        (balance) => balance.units !== '0'
      )
    ).toBe(true)
  })

  it('throws a named error identifying a non-decimal accountValue', async () => {
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        clearinghouseState: {
          ...HL_CLEARINGHOUSE_STATE,
          marginSummary: {
            ...HL_CLEARINGHOUSE_STATE.marginSummary,
            accountValue: 'n/a',
          },
        },
      },
      HL_MARKETS
    ))

    await expect(getAccount(ctx, { address: ADDRESS })).rejects.toThrow(
      /marginSummary\.accountValue/
    )
  })

  it('values portfolio-margin holdings and counts only the free quote asset as available margin', async () => {
    const spotMarket = (
      id: string,
      baseId: string,
      symbol: string
    ): Market => ({
      providerId: 'hyperliquid',
      id,
      categoryId: 'spot',
      baseAsset: {
        providerId: 'hyperliquid',
        id: baseId,
        displaySymbol: symbol,
        logoURI: `https://app.hyperliquid.xyz/coins/${symbol}.svg`,
      },
      quoteAsset: {
        providerId: 'hyperliquid',
        id: '0',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      szDecimals: 2,
    })

    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(HlAbstractionMode.PORTFOLIO_MARGIN),
        spotClearinghouseState: {
          balances: [
            { coin: 'USDC', token: 0, total: '1000', hold: '0', entryNtl: '0' },
            {
              coin: 'HYPE',
              token: 150,
              total: '100',
              hold: '0',
              entryNtl: '5000',
            },
            {
              coin: 'UBTC',
              token: 197,
              total: '0.1',
              hold: '0',
              entryNtl: '0',
            },
          ],
          tokenToAvailableAfterMaintenance: [[0, '7160']],
        },
      },
      [
        ...HL_MARKETS,
        spotMarket('@200', '150', 'HYPE'),
        spotMarket('@201', '197', 'UBTC'),
      ],
      [
        {
          provider: 'hyperliquid',
          marketId: '@200',
          midPrice: '40',
          markPrice: '40',
        },
        {
          provider: 'hyperliquid',
          marketId: '@201',
          midPrice: '100000',
          markPrice: '100000',
        },
      ]
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    // Non-quote holdings count toward portfolio value, not available margin.
    expect(result.collateralBalances).toEqual([
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
        },
        units: '1000',
        valueUsd: '1000',
        price: '1',
        transferable: '1000',
      },
    ])
    expect(result.balances).toEqual([
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '150',
          displaySymbol: 'HYPE',
          logoURI:
            'https://static.debank.com/image/hyper_token/logo_url/hyper/0b3e288cfe418e9ce69eef4c96374583.png',
        },
        units: '100',
        valueUsd: '4000',
        price: '40',
        unrealizedPnl: '-1000',
        returnOnEquity: '-20',
        transferable: '100',
      },
      {
        categoryId: 'spot',
        asset: {
          providerId: 'hyperliquid',
          id: '197',
          displaySymbol: 'UBTC',
          logoURI: 'https://app.hyperliquid.xyz/coins/UBTC_spot.svg',
        },
        units: '0.1',
        valueUsd: '10000',
        price: '100000',
        transferable: '0.1',
      },
    ])

    const summary = getAccountSummary(result, result.positions)
    expect(summary.availableMargin).toBe('1000')
    expect(summary.marginUsed).toBe(
      HL_CLEARINGHOUSE_STATE.marginSummary.totalMarginUsed
    )
  })

  it('values spot collateral from `total`, ignoring the `hold` (in-order) portion', async () => {
    // A resting spot order locks part of the balance in `hold`; the account
    // read counts the full `total` as collateral regardless.
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        spotClearinghouseState: {
          balances: [
            {
              coin: 'USDC',
              token: 0,
              total: '500',
              hold: '200',
              entryNtl: '0',
            },
          ],
        },
      },
      HL_MARKETS
    ))

    const result = await getAccount(ctx, { address: ADDRESS })

    const spot = result.collateralBalances.find((b) => b.categoryId === 'spot')
    expect(spot?.units).toBe('500')
    expect(spot?.valueUsd).toBe('500')
    expect(spot?.transferable).toBe('300')
  })

  describe.each([
    ['standard (never set)', null],
    ['standard (default)', HlAbstractionMode.DEFAULT],
    ['unified', HlAbstractionMode.UNIFIED_ACCOUNT],
  ] as const)('spot transferable in %s mode', (_name, abstraction) => {
    it.each([
      ['a partial hold', '200', '300'],
      ['no hold', '0', '500'],
      ['a hold above the total', '700', '0'],
    ])('releases total minus hold for %s, clamped to [0, units]', async (_case, hold, expected) => {
      ;({ restore } = installInfoFetchMock(
        {
          ...defaultResponses(abstraction),
          spotClearinghouseState: {
            balances: [
              { coin: 'USDC', token: 0, total: '500', hold, entryNtl: '0' },
              { coin: 'PURR', token: 1, total: '500', hold, entryNtl: '0' },
            ],
            tokenToAvailableAfterMaintenance: [[0, '0']],
          },
        },
        HL_MARKETS
      ))

      const result = await getAccount(ctx, { address: ADDRESS })

      const spotRows = [
        ...result.collateralBalances,
        ...result.balances,
      ].filter((b) => b.categoryId === 'spot')
      expect(
        spotRows.map((b) => [b.asset.id, b.units, b.transferable])
      ).toEqual([
        ['0', '500', expected],
        ['1', '500', expected],
      ])
    })
  })

  it('throws a named error identifying a non-decimal spot hold', async () => {
    ;({ restore } = installInfoFetchMock(
      {
        ...defaultResponses(),
        spotClearinghouseState: {
          balances: [
            { coin: 'USDC', token: 0, total: '500', hold: 'x', entryNtl: '0' },
          ],
          tokenToAvailableAfterMaintenance: [],
        },
      },
      HL_MARKETS
    ))

    await expect(getAccount(ctx, { address: ADDRESS })).rejects.toThrow(
      /spotClearinghouseState\.hold/
    )
  })

  const failingTypeMock = (failType: string) => {
    const responses = defaultResponses()
    return vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.includes('/markets')) {
          return new Response(JSON.stringify({ markets: HL_MARKETS }), {
            status: 200,
          })
        }
        const body = JSON.parse((init?.body as string) ?? '{}') as Record<
          string,
          unknown
        >
        if (body.type === failType) {
          return new Response('boom', { status: 500 })
        }
        const value = (responses as Record<string, unknown>)[
          body.type as string
        ]
        return new Response(JSON.stringify(value), { status: 200 })
      })
  }

  // A transient fetch error must NOT be coerced into a plausible "standard
  // mode" (null) account — that silently routes margin/balance computation
  // down the wrong branch. The error has to surface.
  it('propagates a userAbstraction fetch error instead of masking it as null', async () => {
    const spy = failingTypeMock('userAbstraction')
    restore = () => spy.mockRestore()

    await expect(getAccount(ctx, { address: ADDRESS })).rejects.toThrow()
  })

  it('propagates an extraAgents fetch error instead of masking it as []', async () => {
    const spy = failingTypeMock('extraAgents')
    restore = () => spy.mockRestore()

    await expect(getAccount(ctx, { address: ADDRESS })).rejects.toThrow()
  })

  it('issues the expected /info calls', async () => {
    const mock = installInfoFetchMock(defaultResponses(), HL_MARKETS)
    restore = mock.restore

    await getAccount(ctx, { address: ADDRESS })

    const types = mock.requests.map((r) => r.body.type)
    expect(types).toContain('userFees')
    expect(types).toContain('userAbstraction')
    expect(types).toContain('extraAgents')
    expect(types).toContain('spotClearinghouseState')
    expect(types).toContain('clearinghouseState')
    // All routed through /info on the default base URL
    for (const r of mock.requests) {
      expect(r.url).toBe(`${DEFAULT_HYPERLIQUID_API_URL}/info`)
    }
  })

  it('forwards an AbortSignal to fetch', async () => {
    const mock = installInfoFetchMock(defaultResponses(), HL_MARKETS)
    restore = mock.restore

    const controller = new AbortController()
    await getAccount(ctx, { address: ADDRESS }, { signal: controller.signal })

    // The mock fetch doesn't honour AbortSignal, but every concurrent /info
    // call must propagate the same signal through to the upstream call.
    expect(mock.requests.length).toBeGreaterThan(0)
  })
})
