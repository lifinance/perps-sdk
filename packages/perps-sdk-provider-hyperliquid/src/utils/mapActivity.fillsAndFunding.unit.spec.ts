import { ActivityType } from '@lifi/perps-types'
import { describe, expect, it } from 'vitest'
import {
  COUNTERPARTY,
  PROVIDER,
  QUERIED,
  resolveMarket,
  ZERO_HASH,
} from '../../test/mapActivityFixtures.js'
import type { HlFundingUpdate, HlUserFill } from '../types/index.js'
import { mapFundingActivity, mapLiquidationFills } from './mapActivity.js'

const fundingUpdate = (coin: string, time: number): HlFundingUpdate => ({
  time,
  hash: ZERO_HASH,
  delta: {
    type: 'funding',
    coin,
    usdc: '0.5',
    szi: '0.1',
    fundingRate: '0.0001',
  },
})

describe('mapFundingActivity', () => {
  it('maps a funding entry', () => {
    const result = mapFundingActivity(
      fundingUpdate('BTC', 1_700_000_000_000),
      PROVIDER,
      resolveMarket
    )
    expect(result).toEqual({
      id: 'funding:BTC:2023-11-14T22:13:20.000Z',
      provider: PROVIDER,
      timestamp: '2023-11-14T22:13:20.000Z',
      type: ActivityType.FUNDING,
      market: resolveMarket('BTC'),
      amount: '0.5',
      positionSize: '0.1',
      fundingRate: '0.0001',
    })
  })

  it('gives entries sharing the zero hash distinct ids', () => {
    const entries = [
      fundingUpdate('BTC', 1_700_000_000_000),
      fundingUpdate('BTC', 1_700_003_600_000),
      fundingUpdate('ETH', 1_700_000_000_000),
    ]

    const ids = entries.map(
      (entry) => mapFundingActivity(entry, PROVIDER, resolveMarket)?.id
    )

    expect(new Set(ids).size).toBe(entries.length)
  })

  it('keeps the id stable across repeated maps of the same entry', () => {
    const entry = fundingUpdate('BTC', 1_700_000_000_000)

    const first = mapFundingActivity(entry, PROVIDER, resolveMarket)
    const second = mapFundingActivity(entry, PROVIDER, resolveMarket)

    expect(first).not.toBeNull()
    expect(first?.id).toBe(second?.id)
  })

  it('returns null when the resolver cannot identify the coin', () => {
    expect(
      mapFundingActivity(
        fundingUpdate('GHOST', 1_700_000_000_000),
        PROVIDER,
        () => undefined
      )
    ).toBeNull()
  })
})

describe('mapLiquidationFills', () => {
  const liquidationFill = (
    overrides: Partial<HlUserFill> = {}
  ): HlUserFill => ({
    tid: 1,
    oid: 10,
    hash: '0xaaa',
    coin: 'BTC',
    side: 'A',
    sz: '0.5',
    px: '40000',
    dir: 'Close Long',
    fee: '1',
    closedPnl: '-100',
    crossed: true,
    time: 1_700_000_000_000,
    startPosition: '1',
    liquidation: {
      liquidatedUser: QUERIED,
      markPx: '40000',
      method: 'market',
    },
    ...overrides,
  })

  it('groups the fills of one order into a single activity', () => {
    expect(
      mapLiquidationFills(
        [
          liquidationFill(),
          liquidationFill({ tid: 2, sz: '0.5', time: 1_700_000_060_000 }),
        ],
        PROVIDER,
        QUERIED,
        resolveMarket,
        new Set()
      )
    ).toEqual([
      {
        id: 'liquidation:10',
        provider: PROVIDER,
        timestamp: '2023-11-14T22:14:20.000Z',
        type: ActivityType.LIQUIDATION,
        liquidatedNotionalPosition: '40000',
        liquidatedPositions: [{ market: resolveMarket('BTC'), size: '1' }],
      },
    ])
  })

  it('drops a fill the ledger already reported under the same hash', () => {
    expect(
      mapLiquidationFills(
        [liquidationFill()],
        PROVIDER,
        QUERIED,
        resolveMarket,
        new Set(['0xaaa'])
      )
    ).toEqual([])
  })

  it('keeps a fill that carries no hash to dedup on', () => {
    expect(
      mapLiquidationFills(
        [liquidationFill({ hash: undefined })],
        PROVIDER,
        QUERIED,
        resolveMarket,
        new Set(['0xaaa'])
      )
    ).toHaveLength(1)
  })

  it('drops a fill that liquidated another account', () => {
    expect(
      mapLiquidationFills(
        [
          liquidationFill({
            liquidation: {
              liquidatedUser: COUNTERPARTY,
              markPx: '40000',
              method: 'market',
            },
          }),
        ],
        PROVIDER,
        QUERIED,
        resolveMarket,
        new Set()
      )
    ).toEqual([])
  })

  it('drops a fill whose coin the resolver cannot identify', () => {
    expect(
      mapLiquidationFills(
        [liquidationFill({ coin: 'GHOST' })],
        PROVIDER,
        QUERIED,
        () => undefined,
        new Set()
      )
    ).toEqual([])
  })
})
