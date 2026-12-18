import { createPerpsClient, PerpsError } from '@lifi/perps-sdk'
import {
  type Market,
  type MarketContext,
  PerpsErrorCode,
  type Provider,
} from '@lifi/perps-types'
import type { Address } from 'viem'
import { afterEach, describe, expect, it } from 'vitest'
import {
  HYPERLIQUID_PROVIDER,
  HYPERLIQUID_RULES,
  USDC_ASSET,
} from '../../test/fixtures.js'
import { installInfoFetchMock } from '../../test/mockFetch.js'
import {
  PM_MARKETS,
  PM_PRICES,
  PM_SNAPSHOT,
  type RecordedSnapshot,
  STANDARD_MARKETS,
  STANDARD_PRICES,
  STANDARD_SNAPSHOT,
  UNIFIED_MARKETS,
  UNIFIED_PRICES,
  UNIFIED_SNAPSHOT,
} from '../../test/venueFixtures.js'
import { DEFAULT_HYPERLIQUID_API_URL } from '../constants.js'
import {
  HlAbstractionMode,
  type HlClearinghouseState,
  type HlSpotBalance,
  type HlSpotClearinghouseState,
} from '../types/account.js'
import { hyperliquidWithdrawableBalances } from '../utils/withdrawableBalances.js'
import { getWithdrawableBalances } from './getWithdrawableBalances.js'

describe('venue snapshots', () => {
  const client = createPerpsClient({
    integrator: 'test',
    apiKey: 'k',
    retry: false,
  })

  const ctx = { client, apiUrl: DEFAULT_HYPERLIQUID_API_URL }

  let restore: (() => void) | undefined

  afterEach(() => restore?.())

  const load = async (
    snapshot: RecordedSnapshot,
    markets: Market[],
    prices: MarketContext[],
    providers: Provider[] | Response = [HYPERLIQUID_PROVIDER]
  ) => {
    ;({ restore } = installInfoFetchMock(
      {
        userAbstraction: snapshot.userAbstraction,
        clearinghouseState: snapshot.clearinghouseState,
        spotClearinghouseState: snapshot.spotClearinghouseState,
      },
      markets,
      prices,
      [USDC_ASSET],
      providers
    ))
    return getWithdrawableBalances(ctx, {
      address: snapshot.address as Address,
    })
  }

  describe('getWithdrawableBalances.venue: unified account', () => {
    it('returns a spot row per held token and the perps withdrawable row', async () => {
      const rows = await load(UNIFIED_SNAPSHOT, UNIFIED_MARKETS, UNIFIED_PRICES)
      expect(rows).toEqual([
        {
          assetId: '0',
          categoryId: 'spot',
          available: '102.54975228',
          max: '102.54975228',
          withdrawalFee: '1',
          isFeeDeducted: true,
        },
        { assetId: '73', categoryId: 'spot', available: '6.15', max: '6.15' },
        {
          assetId: '150',
          categoryId: 'spot',
          available: '2.10613124',
          max: '2.10613124',
        },
        {
          assetId: '339',
          categoryId: 'spot',
          available: '40.230704',
          max: '40.230704',
        },
        {
          assetId: '734',
          categoryId: 'spot',
          available: '68598.161692',
          max: '68598.161692',
        },
        {
          assetId: '0',
          categoryId: 'hyperliquid',
          available: '0.6975',
          max: '0.6975',
          withdrawalFee: '1',
          isFeeDeducted: true,
        },
      ])
    })

    it('draws the perps row from clearinghouseState.withdrawable', async () => {
      const rows = await load(UNIFIED_SNAPSHOT, UNIFIED_MARKETS, UNIFIED_PRICES)
      expect(
        rows.find((row) => row.categoryId === 'hyperliquid')?.available
      ).toBe(UNIFIED_SNAPSHOT.clearinghouseState.withdrawable)
    })
  })

  describe('getWithdrawableBalances.venue: withdrawal fee', () => {
    it('sets the backend rules.transfers.withdrawalFeeUsd on the USDC rows only', async () => {
      const rows = await load(UNIFIED_SNAPSHOT, UNIFIED_MARKETS, UNIFIED_PRICES)
      expect(
        rows
          .filter((row) => row.withdrawalFee !== undefined)
          .map((row) => row.assetId)
      ).toEqual(['0', '0'])
    })

    it.each([
      [
        'a null withdrawal fee rule',
        {
          ...HYPERLIQUID_PROVIDER,
          rules: {
            ...HYPERLIQUID_RULES,
            transfers: {
              ...HYPERLIQUID_RULES.transfers,
              withdrawalFeeUsd: null,
            },
          },
        },
      ],
      ['null rules', { ...HYPERLIQUID_PROVIDER, active: false, rules: null }],
    ])('sets no fee when the provider descriptor has %s', async (_case, provider) => {
      const rows = await load(
        UNIFIED_SNAPSHOT,
        UNIFIED_MARKETS,
        UNIFIED_PRICES,
        [provider]
      )
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) {
        expect(row).not.toHaveProperty('withdrawalFee')
      }
    })

    it('sets no fee when the providers list carries no hyperliquid entry', async () => {
      const rows = await load(
        UNIFIED_SNAPSHOT,
        UNIFIED_MARKETS,
        UNIFIED_PRICES,
        [{ ...HYPERLIQUID_PROVIDER, key: 'lighter' }]
      )
      expect(rows.length).toBeGreaterThan(0)
      for (const row of rows) {
        expect(row).not.toHaveProperty('withdrawalFee')
      }
    })

    it('rejects when the backend /providers read fails', async () => {
      await expect(
        load(
          UNIFIED_SNAPSHOT,
          UNIFIED_MARKETS,
          UNIFIED_PRICES,
          new Response('{}', { status: 503 })
        )
      ).rejects.toBeInstanceOf(PerpsError)
    })

    it('rejects a descriptor fee that is not a decimal with a PerpsError', async () => {
      const body = {
        providers: [
          {
            ...HYPERLIQUID_PROVIDER,
            rules: {
              ...HYPERLIQUID_RULES,
              transfers: {
                ...HYPERLIQUID_RULES.transfers,
                withdrawalFeeUsd: '$1',
              },
            },
          },
        ],
      }
      await expect(
        load(
          UNIFIED_SNAPSHOT,
          UNIFIED_MARKETS,
          UNIFIED_PRICES,
          new Response(JSON.stringify(body), {
            headers: { 'Content-Type': 'application/json' },
          })
        )
      ).rejects.toMatchObject({
        code: PerpsErrorCode.SDKError,
        message:
          "hyperliquid field `providers.rules.transfers.withdrawalFeeUsd` is not a valid decimal: '$1'",
      })
    })
  })

  describe('getWithdrawableBalances.venue: standard account', () => {
    it('returns no row because the recorded withdrawable is zero', async () => {
      const rows = await load(
        STANDARD_SNAPSHOT,
        STANDARD_MARKETS,
        STANDARD_PRICES
      )
      expect(STANDARD_SNAPSHOT.clearinghouseState.withdrawable).toBe('0.0')
      expect(rows).toEqual([])
    })
  })

  describe('getWithdrawableBalances.venue: portfolio margin account', () => {
    it('returns a spot row per held token and no perps row', async () => {
      const rows = await load(PM_SNAPSHOT, PM_MARKETS, PM_PRICES)
      expect(rows).toEqual([
        {
          assetId: '0',
          categoryId: 'spot',
          available: '3573826.69076083',
          max: '3573826.69076083',
          withdrawalFee: '1',
          isFeeDeducted: true,
        },
        {
          assetId: '146',
          categoryId: 'spot',
          available: '7.43118',
          max: '7.43118',
        },
        {
          assetId: '150',
          categoryId: 'spot',
          available: '0.00338262',
          max: '0.00338262',
        },
        {
          assetId: '154',
          categoryId: 'spot',
          available: '0.01435139',
          max: '0.01435139',
        },
        {
          assetId: '307',
          categoryId: 'spot',
          available: '220.32122253',
          max: '220.32122253',
        },
        {
          assetId: '734',
          categoryId: 'spot',
          available: '6923.026638',
          max: '6923.026638',
        },
      ])
    })
  })
})

const spotBalance = (
  coin: string,
  token: number,
  total: string,
  hold: string
): HlSpotBalance => ({ coin, token, total, hold, entryNtl: '0' })

const spotState = (balances: HlSpotBalance[]): HlSpotClearinghouseState => ({
  balances,
  tokenToAvailableAfterMaintenance: [],
})

const perpsState = (withdrawable: string): HlClearinghouseState =>
  ({ withdrawable }) as HlClearinghouseState

describe('hyperliquidWithdrawableBalances', () => {
  it('omits a spot row when hold equals total', () => {
    const rows = hyperliquidWithdrawableBalances(
      HlAbstractionMode.UNIFIED_ACCOUNT,
      perpsState('0'),
      spotState([spotBalance('USDC', 0, '10.5', '10.5')]),
      '0'
    )
    expect(rows).toEqual([])
  })

  it('omits a spot row when hold exceeds total', () => {
    const rows = hyperliquidWithdrawableBalances(
      HlAbstractionMode.UNIFIED_ACCOUNT,
      perpsState('0'),
      spotState([spotBalance('USDC', 0, '10.5', '11')]),
      '0'
    )
    expect(rows).toEqual([])
  })

  it('skips an outcome-market spot token', () => {
    const rows = hyperliquidWithdrawableBalances(
      HlAbstractionMode.PORTFOLIO_MARGIN,
      perpsState('0'),
      spotState([
        spotBalance('#42', 100_000_042, '500', '0'),
        spotBalance('USDC', 0, '10', '4'),
      ]),
      '0'
    )
    expect(rows).toEqual([
      { assetId: '0', categoryId: 'spot', available: '6', max: '6' },
    ])
  })

  it('omits every spot row on a standard account', () => {
    const rows = hyperliquidWithdrawableBalances(
      HlAbstractionMode.DEFAULT,
      perpsState('2.5'),
      spotState([spotBalance('USDC', 0, '10', '0')]),
      '0'
    )
    expect(rows).toEqual([
      { assetId: '0', categoryId: 'hyperliquid', available: '2.5', max: '2.5' },
    ])
  })

  it('sets the deducted fee on every quote-asset row and on no other asset', () => {
    const rows = hyperliquidWithdrawableBalances(
      HlAbstractionMode.UNIFIED_ACCOUNT,
      perpsState('2.5'),
      spotState([
        spotBalance('USDC', 0, '10', '4'),
        spotBalance('HYPE', 150, '3', '0'),
      ]),
      '0',
      '1'
    )
    expect(rows).toEqual([
      {
        assetId: '0',
        categoryId: 'spot',
        available: '6',
        max: '6',
        withdrawalFee: '1',
        isFeeDeducted: true,
      },
      { assetId: '150', categoryId: 'spot', available: '3', max: '3' },
      {
        assetId: '0',
        categoryId: 'hyperliquid',
        available: '2.5',
        max: '2.5',
        withdrawalFee: '1',
        isFeeDeducted: true,
      },
    ])
    expect(rows[1]).not.toHaveProperty('withdrawalFee')
    expect(rows[1]).not.toHaveProperty('isFeeDeducted')
  })

  it('sets no fee key on any row when the fee is undefined', () => {
    const rows = hyperliquidWithdrawableBalances(
      HlAbstractionMode.UNIFIED_ACCOUNT,
      perpsState('2.5'),
      spotState([spotBalance('USDC', 0, '10', '4')]),
      '0'
    )
    for (const row of rows) {
      expect(row).not.toHaveProperty('withdrawalFee')
      expect(row).not.toHaveProperty('isFeeDeducted')
    }
  })

  it('normalises the fee to a plain decimal', () => {
    const rows = hyperliquidWithdrawableBalances(
      HlAbstractionMode.DEFAULT,
      perpsState('2.5'),
      spotState([]),
      '0',
      '1e-7'
    )
    expect(rows).toEqual([
      {
        assetId: '0',
        categoryId: 'hyperliquid',
        available: '2.5',
        max: '2.5',
        withdrawalFee: '0.0000001',
        isFeeDeducted: true,
      },
    ])
  })

  it('rejects a fee that is not a decimal', () => {
    expect(() =>
      hyperliquidWithdrawableBalances(
        HlAbstractionMode.DEFAULT,
        perpsState('2.5'),
        spotState([]),
        '0',
        'abc'
      )
    ).toThrowError(
      "hyperliquid field `providers.rules.transfers.withdrawalFeeUsd` is not a valid decimal: 'abc'"
    )
  })
})
