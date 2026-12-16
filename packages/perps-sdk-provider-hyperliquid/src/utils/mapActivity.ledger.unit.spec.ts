import {
  ActivityType,
  type DepositActivity,
  type InternalTransferActivity,
  type LiquidationActivity,
  type WithdrawalActivity,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  assetRegistry,
  COUNTERPARTY,
  HYPE,
  PROVIDER,
  PURR,
  QUERIED,
  resolveMarket,
  USDC,
  ZERO_HASH,
} from '../../test/mapActivityFixtures.js'
import type { HlLedgerUpdate } from '../types/index.js'
import { mapLedgerEntry } from './mapActivity.js'

describe('mapLedgerEntry — fees and rewards', () => {
  // Recorded `userNonFundingLedgerUpdates` rows from the public `/info` endpoint.
  const cases = [
    {
      entry: {
        time: 1777575767045,
        hash: '0x298562a202dad0762aff043a58e40702012a00879dddef48cd4e0df4c1deaa60',
        delta: {
          type: 'gossipPriorityGasAuction',
          token: 'HYPE',
          amount: '0.30773712',
        },
      },
      type: ActivityType.FEE,
      asset: HYPE,
      amount: '0.30773712',
      ledgerType: 'gossipPriorityGasAuction',
      timestamp: '2026-04-30T19:02:47.045Z',
    },
    {
      entry: {
        time: 1778857074057,
        hash: '0x358fca921369ed063709043b7612810204390077ae6d0bd8d95875e4d26dc6f0',
        delta: {
          type: 'accountActivationGas',
          amount: '0.02283782',
          token: 'HYPE',
        },
      },
      type: ActivityType.FEE,
      asset: HYPE,
      amount: '0.02283782',
      ledgerType: 'accountActivationGas',
      timestamp: '2026-05-15T14:57:54.057Z',
    },
    {
      entry: {
        time: 1762336872722,
        hash: '0x546aff0681417b4155e4042ee191e702094900ec1c449a13f833aa594045552b',
        delta: {
          type: 'rewardsClaim',
          amount: '18.40514403',
          token: 'USDC',
        },
      },
      type: ActivityType.REWARD,
      asset: USDC,
      amount: '18.40514403',
      ledgerType: 'rewardsClaim',
      timestamp: '2025-11-05T10:01:12.722Z',
    },
  ]

  it.each(cases)('maps recorded $ledgerType', ({
    entry,
    type,
    asset,
    amount,
    ledgerType,
    timestamp,
  }) => {
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )
    expect(result).toEqual({
      id: entry.hash,
      provider: PROVIDER,
      timestamp,
      type,
      asset,
      amount,
      meta: { ledgerType },
      explorerLink: `https://app.hyperliquid.xyz/explorer/tx/${entry.hash}`,
    })
  })

  it.each(
    cases
  )('preserves precision and zero-hash identity for $ledgerType', ({
    entry: recorded,
    type,
    ledgerType,
    timestamp,
  }) => {
    const delta = {
      ...recorded.delta,
      token: 'PURR',
      amount: '123456789.0000000001234500',
    }
    const entry = { time: recorded.time, hash: ZERO_HASH, delta }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )
    expect(result).toEqual({
      id: `${ledgerType}:PURR:123456789.0000000001234500:${timestamp}`,
      provider: PROVIDER,
      timestamp,
      type,
      asset: PURR,
      amount: '123456789.0000000001234500',
      meta: { ledgerType },
    })
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toEqual(result)
  })

  it.each(cases)('skips an unresolved token for $ledgerType', ({
    entry,
    ledgerType,
  }) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const provider = `hyperliquid-${ledgerType}`
    const result = mapLedgerEntry(
      { ...entry, delta: { ...entry.delta, token: 'UNLISTED' } },
      provider,
      QUERIED,
      assetRegistry,
      resolveMarket
    )
    expect(result).toBeNull()
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('UNLISTED'))
  })

  it.each(
    cases.flatMap(({ entry, ledgerType }) => {
      const { delta } = entry
      return [
        {
          label: `${ledgerType} without an amount`,
          delta: { type: delta.type, token: delta.token },
        },
        {
          label: `${ledgerType} with a numeric amount`,
          delta: { ...delta, amount: Number(delta.amount) },
        },
        {
          label: `${ledgerType} without a token`,
          delta: { type: delta.type, amount: delta.amount },
        },
      ]
    })
  )('excludes $label', ({ delta }) => {
    expect(
      mapLedgerEntry(
        { time: 1_760_000_000_000, hash: ZERO_HASH, delta },
        PROVIDER,
        QUERIED,
        assetRegistry,
        resolveMarket
      )
    ).toBeNull()
  })
})

describe('mapLedgerEntry — vault transfers', () => {
  const deposit: HlLedgerUpdate = {
    hash: 'vault-deposit',
    time: 0,
    delta: { type: 'vaultDeposit', vault: COUNTERPARTY, usdc: '100' },
  }
  const withdrawal: HlLedgerUpdate = {
    hash: 'vault-withdraw',
    time: 1,
    delta: {
      type: 'vaultWithdraw',
      vault: COUNTERPARTY,
      user: QUERIED,
      requestedUsd: '200',
      netWithdrawnUsd: '190',
      commission: '8',
      closingCost: '2',
      basis: '100',
    },
  }

  it('maps a vault deposit as an outbound collateral transfer', () => {
    expect(
      mapLedgerEntry(deposit, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toMatchObject({
      type: ActivityType.TRANSFER,
      direction: 'OUT',
      counterpartyAddress: COUNTERPARTY,
      asset: USDC,
      amount: '100',
      meta: { transferType: 'vaultDeposit' },
    })
  })

  it('maps net vault withdrawals and preserves the accounting fields', () => {
    expect(
      mapLedgerEntry(
        withdrawal,
        PROVIDER,
        QUERIED,
        assetRegistry,
        resolveMarket
      )
    ).toMatchObject({
      type: ActivityType.TRANSFER,
      direction: 'IN',
      counterpartyAddress: COUNTERPARTY,
      asset: USDC,
      amount: '190',
      meta: {
        transferType: 'vaultWithdraw',
        requestedUsd: '200',
        commission: '8',
        closingCost: '2',
        basis: '100',
      },
    })
  })

  it('derives the withdrawal direction from the queried vault account', () => {
    expect(
      mapLedgerEntry(
        withdrawal,
        PROVIDER,
        COUNTERPARTY,
        assetRegistry,
        resolveMarket
      )
    ).toMatchObject({
      direction: 'OUT',
      counterpartyAddress: QUERIED,
      asset: USDC,
      amount: '190',
    })
  })

  it('skips a vault-side deposit whose payload identifies no depositor and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const provider = 'hyperliquid-vault-side-deposit'
    const secondDeposit: HlLedgerUpdate = {
      hash: 'vault-deposit-2',
      time: 2,
      delta: { type: 'vaultDeposit', vault: COUNTERPARTY, usdc: '5' },
    }

    for (const entry of [deposit, secondDeposit]) {
      expect(
        mapLedgerEntry(
          entry,
          provider,
          COUNTERPARTY,
          assetRegistry,
          resolveMarket
        )
      ).toBeNull()
    }
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('`depositor`'))
  })

  it('excludes a withdrawal back to the same vault account', () => {
    const entry: HlLedgerUpdate = {
      ...withdrawal,
      delta: { ...withdrawal.delta, user: COUNTERPARTY },
    }
    expect(
      mapLedgerEntry(
        entry,
        PROVIDER,
        COUNTERPARTY,
        assetRegistry,
        resolveMarket
      )
    ).toBeNull()
  })

  it.each([
    deposit,
    withdrawal,
  ])('rejects unresolved collateral on $hash', async (entry) => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response(JSON.stringify({ assets: [PURR] }), { status: 200 })
    )
    await assetRegistry.sync()
    expect(() =>
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toThrow(/stale or mis-keyed/)
  })
})

describe('mapLedgerEntry — collateral transfers', () => {
  it.each([
    'internalTransfer',
    'subAccountTransfer',
  ] as const)('maps both directions of %s with registry collateral', (type) => {
    const entry: HlLedgerUpdate = {
      hash: '0xtransfer',
      time: 1_700_000_000_000,
      delta: {
        type,
        user: QUERIED,
        destination: COUNTERPARTY,
        usdc: '12.5',
        ...(type === 'internalTransfer' ? { fee: '0.1' } : {}),
      },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toMatchObject({
      type: ActivityType.TRANSFER,
      direction: 'OUT',
      asset: USDC,
      amount: '12.5',
      counterpartyAddress: COUNTERPARTY,
    })
    expect(
      mapLedgerEntry(
        entry,
        PROVIDER,
        COUNTERPARTY,
        assetRegistry,
        resolveMarket
      )
    ).toMatchObject({ direction: 'IN', counterpartyAddress: QUERIED })
  })

  it.each([
    'internalTransfer',
    'subAccountTransfer',
  ] as const)('excludes same-account %s movements', (type) => {
    const entry: HlLedgerUpdate = {
      hash: 'self',
      time: 0,
      delta: { type, user: QUERIED, destination: QUERIED, usdc: '1' },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toBeNull()
  })

  it('preserves the internal transfer fee in collateral units', () => {
    const entry: HlLedgerUpdate = {
      hash: 'internal',
      time: 0,
      delta: {
        type: 'internalTransfer',
        user: QUERIED,
        destination: COUNTERPARTY,
        usdc: '1',
        fee: '0.1',
      },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toMatchObject({ fees: [{ amount: '0.1', asset: 'USDC' }] })
  })

  it('rejects collateral transfers when the registry omits collateral', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response(JSON.stringify({ assets: [PURR] }), { status: 200 })
    )
    await assetRegistry.sync()
    const entry: HlLedgerUpdate = {
      hash: 'internal',
      time: 0,
      delta: {
        type: 'internalTransfer',
        user: QUERIED,
        destination: COUNTERPARTY,
        usdc: '1',
      },
    }
    expect(() =>
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toThrow(/stale or mis-keyed/)
  })
})

describe('mapLedgerEntry — non-transfer branches', () => {
  it('maps a deposit', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xdep',
      delta: { type: 'deposit', usdc: '100' },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    ) as DepositActivity
    expect(result.type).toBe(ActivityType.DEPOSIT)
    expect(result.asset).toEqual(USDC)
    expect(result.amount).toBe('100')
    expect(result.explorerLink).toBe(
      'https://app.hyperliquid.xyz/explorer/tx/0xdep'
    )
  })

  it('omits the counterparty address on a deposit', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xdep-no-counterparty',
      delta: { type: 'deposit', usdc: '100' },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    ) as DepositActivity
    expect(result).not.toHaveProperty('counterpartyAddress')
  })

  it('drops a deposit entry that carries no amount', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xdep-no-amount',
      delta: { type: 'deposit' },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toBeNull()
  })

  it('maps a withdrawal', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xwdr',
      delta: { type: 'withdraw', usdc: '50', fee: '0.5' },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    ) as WithdrawalActivity
    expect(result.type).toBe(ActivityType.WITHDRAWAL)
    expect(result.asset).toEqual(USDC)
    expect(result.amount).toBe('50')
    expect(result.explorerLink).toBe(
      'https://app.hyperliquid.xyz/explorer/tx/0xwdr'
    )
  })

  it('denominates the withdrawal fee in the withdrawn asset', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xwdr-fee',
      delta: { type: 'withdraw', usdc: '50', fee: '0.5' },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    ) as WithdrawalActivity
    expect(result.fee).toEqual({ amount: '0.5', asset: 'USDC' })
    expect(result.fee?.asset).toBe(result.asset.displaySymbol)
  })

  it('omits the withdrawal fee when the venue reports none', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xwdr-no-fee',
      delta: { type: 'withdraw', usdc: '50' },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )
    expect(result?.type).toBe(ActivityType.WITHDRAWAL)
    expect(result).not.toHaveProperty('fee')
  })

  it('maps a liquidation', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xliq',
      delta: {
        type: 'liquidation',
        liquidatedNtlPos: '1000',
        accountValue: '500',
        leverageType: 'cross',
        liquidatedPositions: [{ coin: 'ETH', szi: '-1.5' }],
      },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    ) as LiquidationActivity
    expect(result.type).toBe(ActivityType.LIQUIDATION)
    expect(result.liquidatedNotionalPosition).toBe('1000')
    expect(result.leverageType).toBe('cross')
    expect(result.liquidatedPositions[0].market.id).toBe('ETH')
  })

  it('retains every market and size of a multi-position liquidation', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xliq-multi',
      delta: {
        type: 'liquidation',
        liquidatedNtlPos: '3000',
        accountValue: '250',
        leverageType: 'cross',
        liquidatedPositions: [
          { coin: 'ETH', szi: '-1.5' },
          { coin: 'BTC', szi: '0.25' },
        ],
      },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    ) as LiquidationActivity

    expect(
      result.liquidatedPositions.map((p) => [p.market.id, p.size])
    ).toEqual([
      ['ETH', '-1.5'],
      ['BTC', '0.25'],
    ])
  })

  it('omits unavailable liquidation metrics instead of reporting zero', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xliq-no-metrics',
      delta: {
        type: 'liquidation',
        leverageType: 'isolated',
        liquidatedPositions: [{ coin: 'ETH', szi: '-1.5' }],
      },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )

    expect(result).not.toBeNull()
    expect(result).not.toHaveProperty('liquidatedNotionalPosition')
    expect(result).not.toHaveProperty('accountValue')
  })

  it('returns null for liquidation entries with missing liquidatedPositions', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xliq-missing-positions',
      delta: {
        type: 'liquidation',
        liquidatedNtlPos: '1000',
        accountValue: '500',
        leverageType: 'cross',
      },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toBeNull()
  })

  it('drops a liquidated position the resolver cannot identify', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xliq-partial',
      delta: {
        type: 'liquidation',
        liquidatedNtlPos: '3000',
        accountValue: '250',
        leverageType: 'cross',
        liquidatedPositions: [
          { coin: 'GHOST', szi: '-1.5' },
          { coin: 'BTC', szi: '0.25' },
        ],
      },
    }
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      QUERIED,
      assetRegistry,
      (coin) => (coin === 'GHOST' ? undefined : resolveMarket(coin))
    ) as LiquidationActivity

    expect(result.liquidatedPositions).toEqual([
      { market: resolveMarket('BTC'), size: '0.25' },
    ])
  })

  it('returns null when no liquidated position resolves to a market', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xliq-unresolvable',
      delta: {
        type: 'liquidation',
        liquidatedNtlPos: '1000',
        accountValue: '500',
        leverageType: 'cross',
        liquidatedPositions: [{ coin: 'GHOST', szi: '-1.5' }],
      },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, () => undefined)
    ).toBeNull()
  })

  it('returns null for liquidation entries with empty liquidatedPositions', () => {
    const entry: HlLedgerUpdate = {
      time: 1_700_000_000_000,
      hash: '0xliq-empty-positions',
      delta: {
        type: 'liquidation',
        liquidatedNtlPos: '1000',
        accountValue: '500',
        leverageType: 'cross',
        liquidatedPositions: [],
      },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toBeNull()
  })

  it('returns null for unsupported delta types', () => {
    const types = ['somethingNew']
    for (const type of types) {
      const entry: HlLedgerUpdate = {
        time: 1_700_000_000_000,
        hash: `0xnull-${type}`,
        delta: { type, usdc: '1' },
      }
      expect(
        mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
      ).toBeNull()
    }
  })
})

describe('mapLedgerEntry — staking and borrow-lend transfers', () => {
  // Recorded 2026-09-30T18:28:37Z from `userNonFundingLedgerUpdates` on
  // api.hyperliquid.xyz. Rows are verbatim; each `address` is the queried user.
  const STAKER = '0x2f103bc1da4b4de74737c538a01e17822524a6e3'
  const LENDER = '0xa41bbc2063daeaa250d5cd624ccdc4d5904f46b4'
  const STAKE: HlLedgerUpdate = {
    time: 1784136628469,
    hash: '0x3eb07da3cb73f4ed402a0440008f7802054f0089667713bfe27928f68a77ced7',
    delta: {
      type: 'cStakingTransfer',
      token: 'HYPE',
      amount: '5.0',
      isDeposit: true,
    },
  }
  const UNSTAKE: HlLedgerUpdate = {
    time: 1784492879045,
    hash: '0x0000000000000000000000000000000000000000000000000000000000000000',
    delta: {
      type: 'cStakingTransfer',
      token: 'HYPE',
      amount: '25.38015398',
      isDeposit: false,
    },
  }
  const SUPPLY_HYPE: HlLedgerUpdate = {
    time: 1789754574549,
    hash: '0x0fc80e74b96e07e111410444b05fb8020346005a546126b3b390b9c77861e1cb',
    delta: {
      type: 'borrowLend',
      token: 'HYPE',
      operation: 'supply',
      amount: '100.0',
      interestAmount: '0.0',
    },
  }
  const WITHDRAW_HYPE: HlLedgerUpdate = {
    time: 1790608051368,
    hash: '0x9886aa5aa956ff879a000445661bc40206610040445a1e593c4f55ad685ad972',
    delta: {
      type: 'borrowLend',
      token: 'HYPE',
      operation: 'withdraw',
      amount: '90.0',
      interestAmount: '0.0',
    },
  }
  const BORROW_USDC: HlLedgerUpdate = {
    time: 1789754587548,
    hash: '0xcc1e079e99cdbd1bcd970444b0606202046a008434c0dbed6fe6b2f158c19706',
    delta: {
      type: 'borrowLend',
      token: 'USDC',
      operation: 'borrow',
      amount: '4000.0',
      interestAmount: '0.0',
    },
  }
  const REPAY_USDC: HlLedgerUpdate = {
    time: 1790608396569,
    hash: '0xb3f63c1deeea6ac5b56f0445662e8e0207b0000389ed899757bee770adee44b0',
    delta: {
      type: 'borrowLend',
      token: 'USDC',
      operation: 'repay',
      amount: '4005.69059395',
      interestAmount: '5.69059395',
    },
  }

  it('maps a stake from spot to staking with its explorer link', () => {
    expect(
      mapLedgerEntry(STAKE, PROVIDER, STAKER, assetRegistry, resolveMarket)
    ).toEqual({
      id: STAKE.hash,
      provider: PROVIDER,
      timestamp: '2026-07-15T17:30:28.469Z',
      type: ActivityType.INTERNAL_TRANSFER,
      sourceBalance: 'spot',
      destinationBalance: 'staking',
      asset: HYPE,
      amount: '5.0',
      meta: { transferType: 'cStakingTransfer' },
      explorerLink: `https://app.hyperliquid.xyz/explorer/tx/${STAKE.hash}`,
    } satisfies InternalTransferActivity)
  })

  it('maps a zero-hash unstake to spot with a synthesized id and no explorer link', () => {
    const result = mapLedgerEntry(
      UNSTAKE,
      PROVIDER,
      STAKER,
      assetRegistry,
      resolveMarket
    )
    expect(result).toEqual({
      id: 'cStakingTransfer:HYPE:IN:25.38015398:2026-07-19T20:27:59.045Z',
      provider: PROVIDER,
      timestamp: '2026-07-19T20:27:59.045Z',
      type: ActivityType.INTERNAL_TRANSFER,
      sourceBalance: 'staking',
      destinationBalance: 'spot',
      asset: HYPE,
      amount: '25.38015398',
      meta: { transferType: 'cStakingTransfer' },
    } satisfies InternalTransferActivity)
  })

  it.each([
    [UNSTAKE, 'cStakingTransfer:HYPE:IN:25.38015398:2026-07-19T20:27:59.045Z'],
    [
      { ...SUPPLY_HYPE, hash: UNSTAKE.hash },
      'borrowLend:HYPE:supply:100.0:2026-09-18T18:02:54.549Z',
    ],
    [
      { ...STAKE, hash: ZERO_HASH },
      'cStakingTransfer:HYPE:OUT:5.0:2026-07-15T17:30:28.469Z',
    ],
    [
      { ...WITHDRAW_HYPE, hash: ZERO_HASH },
      'borrowLend:HYPE:withdraw:90.0:2026-09-28T15:07:31.368Z',
    ],
    [
      { ...BORROW_USDC, hash: ZERO_HASH },
      'borrowLend:USDC:borrow:4000.0:2026-09-18T18:03:07.548Z',
    ],
    [
      { ...REPAY_USDC, hash: ZERO_HASH },
      'borrowLend:USDC:repay:4005.69059395:2026-09-28T15:13:16.569Z',
    ],
  ] as const)('synthesizes id %# for a zero-hash $delta.type row', (entry, id) => {
    const result = mapLedgerEntry(
      entry,
      PROVIDER,
      LENDER,
      assetRegistry,
      resolveMarket
    )
    expect(result).toMatchObject({ id })
    expect(result).not.toHaveProperty('explorerLink')
  })

  it('gives distinct ids to zero-hash rows that share a time and token', () => {
    const rows: HlLedgerUpdate[] = [
      UNSTAKE,
      { ...UNSTAKE, delta: { ...UNSTAKE.delta, amount: '1.0' } },
      { ...UNSTAKE, delta: { ...UNSTAKE.delta, isDeposit: true } },
      { ...SUPPLY_HYPE, time: UNSTAKE.time, hash: UNSTAKE.hash },
      {
        ...SUPPLY_HYPE,
        time: UNSTAKE.time,
        hash: UNSTAKE.hash,
        delta: { ...SUPPLY_HYPE.delta, operation: 'repay' },
      },
    ]
    const ids = rows.map(
      (entry) =>
        mapLedgerEntry(entry, PROVIDER, STAKER, assetRegistry, resolveMarket)
          ?.id
    )
    expect(new Set(ids).size).toBe(rows.length)
  })

  it.each([
    [SUPPLY_HYPE, 'spot', 'borrowLend', HYPE, '100.0', 'supply', '0.0'],
    [WITHDRAW_HYPE, 'borrowLend', 'spot', HYPE, '90.0', 'withdraw', '0.0'],
    [BORROW_USDC, 'borrowLend', 'spot', USDC, '4000.0', 'borrow', '0.0'],
    [
      REPAY_USDC,
      'spot',
      'borrowLend',
      USDC,
      '4005.69059395',
      'repay',
      '5.69059395',
    ],
  ] as const)('maps borrow-lend row %# between balances', (entry, sourceBalance, destinationBalance, asset, amount, operation, interestAmount) => {
    expect(
      mapLedgerEntry(entry, PROVIDER, LENDER, assetRegistry, resolveMarket)
    ).toEqual({
      id: entry.hash,
      provider: PROVIDER,
      timestamp: new Date(entry.time).toISOString(),
      type: ActivityType.INTERNAL_TRANSFER,
      sourceBalance,
      destinationBalance,
      asset,
      amount,
      meta: { transferType: 'borrowLend', operation, interestAmount },
      explorerLink: `https://app.hyperliquid.xyz/explorer/tx/${entry.hash}`,
    } satisfies InternalTransferActivity)
  })

  it.each([
    STAKE,
    REPAY_USDC,
  ])('retains decimal precision and sign for $delta.type', (entry) => {
    const amount = '-12345678901234567890.123456789012345678'
    expect(
      mapLedgerEntry(
        { ...entry, delta: { ...entry.delta, amount } },
        PROVIDER,
        QUERIED,
        assetRegistry,
        resolveMarket
      )
    ).toMatchObject({
      type: ActivityType.INTERNAL_TRANSFER,
      sourceBalance: 'spot',
      amount,
    })
  })

  it.each([
    ['liquidate', { operation: 'liquidate' }],
    ['null', { operation: null }],
    ['missing', {}],
  ] as const)('drops a borrow-lend row with a %s operation', (_label, operation) => {
    const entry: HlLedgerUpdate = {
      ...SUPPLY_HYPE,
      delta: {
        type: 'borrowLend',
        token: 'HYPE',
        amount: '100.0',
        interestAmount: '0.0',
        ...operation,
      },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, LENDER, assetRegistry, resolveMarket)
    ).toBeNull()
  })

  it.each([
    ['string', { isDeposit: 'true' }],
    ['null', { isDeposit: null }],
    ['missing', {}],
  ] as const)('drops a staking row with a %s isDeposit', (_label, isDeposit) => {
    const entry: HlLedgerUpdate = {
      ...STAKE,
      delta: {
        type: 'cStakingTransfer',
        token: 'HYPE',
        amount: '5.0',
        ...isDeposit,
      },
    }
    expect(
      mapLedgerEntry(entry, PROVIDER, STAKER, assetRegistry, resolveMarket)
    ).toBeNull()
  })

  it.each([
    STAKE,
    SUPPLY_HYPE,
  ])('skips an unresolved $delta.type asset', async (entry) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response(JSON.stringify({ assets: [USDC] }), { status: 200 })
    )
    await assetRegistry.sync()
    expect(
      mapLedgerEntry(entry, PROVIDER, LENDER, assetRegistry, resolveMarket)
    ).toBeNull()
  })
})

describe('mapLedgerEntry — account-class transfers', () => {
  // Quicknode Events Dataset: https://www.quicknode.com/docs/hyperliquid/datasets/events
  // The event timestamp is adapted to the REST endpoint's millisecond format.
  const entry: HlLedgerUpdate = {
    time: Date.parse('2025-11-05T10:00:00.064Z'),
    hash: '0x402db380b853070941a7042ee18e5502023c0066535625dbe3f65ed37756e0f3',
    delta: { type: 'accountClassTransfer', usdc: '1.57', toPerp: true },
  }

  it.each([
    [true, 'spot', 'perps'],
    [false, 'perps', 'spot'],
  ] as const)('maps toPerp=%s between balances', (toPerp, sourceBalance, destinationBalance) => {
    // The false case is constructed from the published true case.
    expect(
      mapLedgerEntry(
        { ...entry, delta: { ...entry.delta, toPerp } },
        PROVIDER,
        QUERIED,
        assetRegistry,
        resolveMarket
      )
    ).toEqual({
      id: entry.hash,
      provider: PROVIDER,
      timestamp: '2025-11-05T10:00:00.064Z',
      type: ActivityType.INTERNAL_TRANSFER,
      asset: USDC,
      amount: '1.57',
      sourceBalance,
      destinationBalance,
      meta: { transferType: 'accountClassTransfer' },
      explorerLink: `https://app.hyperliquid.xyz/explorer/tx/${entry.hash}`,
    } satisfies InternalTransferActivity)
  })

  it.each([
    [true, 'spot:perps'],
    [false, 'perps:spot'],
  ] as const)('synthesizes a zero-hash identity for toPerp=%s', (toPerp, balances) => {
    const amount = '-12345678901234567890.123456789012345678'
    const result = mapLedgerEntry(
      {
        ...entry,
        hash: ZERO_HASH,
        delta: { type: 'accountClassTransfer', usdc: amount, toPerp },
      },
      PROVIDER,
      QUERIED,
      assetRegistry,
      resolveMarket
    )
    expect(result).toEqual({
      id: `accountClassTransfer:USDC:${balances}:${amount}:2025-11-05T10:00:00.064Z`,
      provider: PROVIDER,
      timestamp: '2025-11-05T10:00:00.064Z',
      type: ActivityType.INTERNAL_TRANSFER,
      asset: USDC,
      amount,
      sourceBalance: toPerp ? 'spot' : 'perps',
      destinationBalance: toPerp ? 'perps' : 'spot',
      meta: { transferType: 'accountClassTransfer' },
    } satisfies InternalTransferActivity)
  })

  it.each([
    {},
    { toPerp: 'true' },
    { toPerp: null },
    { toPerp: 0 },
  ])('drops a row with an invalid direction: %j', (flag) => {
    expect(
      mapLedgerEntry(
        {
          ...entry,
          delta: { type: 'accountClassTransfer', usdc: '1.57', ...flag },
        },
        PROVIDER,
        QUERIED,
        assetRegistry,
        resolveMarket
      )
    ).toBeNull()
  })

  it.each([
    true,
    false,
  ])('drops a row without a usdc amount for toPerp=%s', (toPerp) => {
    expect(
      mapLedgerEntry(
        { ...entry, delta: { type: 'accountClassTransfer', toPerp } },
        PROVIDER,
        QUERIED,
        assetRegistry,
        resolveMarket
      )
    ).toBeNull()
  })

  it('requires the collateral registry identity', async () => {
    vi.mocked(globalThis.fetch).mockResolvedValue(
      new Response(JSON.stringify({ assets: [HYPE] }), { status: 200 })
    )
    await assetRegistry.sync()
    expect(() =>
      mapLedgerEntry(entry, PROVIDER, QUERIED, assetRegistry, resolveMarket)
    ).toThrow(/stale or mis-keyed/)
  })
})
