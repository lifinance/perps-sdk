import { describe, expect, expectTypeOf, it } from 'vitest'
import type {
  AccountConfig,
  ActivityItem,
  DepositActivity,
  Fee,
  FeeActivity,
  Fill,
  FillLiquidation,
  InternalTransferActivity,
  InternalTransferBalance,
  LiquidationActivity,
  MarketSettings,
  OndoAccountConfig,
  Order,
  OrderBase,
  OrdersResponse,
  RegularOrder,
  RewardActivity,
  TransferActivity,
  TriggerOrder,
  TwapOrder,
  WithdrawalActivity,
} from './account.js'
import type { Asset } from './asset.js'
import {
  ActivityType,
  DepositStatus,
  FillClassification,
  LiquidationMethod,
  LiquidityRole,
  MarginMode,
  OrderSide,
  type OrderStatus,
  type OrderType,
} from './enums.js'
import type { MarketDisplay } from './market.js'

const USDC_ASSET: Asset = {
  providerId: 'hyperliquid',
  id: '0',
  displaySymbol: 'USDC',
  logoURI: 'usdc.svg',
}

// Type-level coverage for `TransferActivity`: the structural shape, narrowing
// off the `type` discriminator, and rejection of misshaped variants. Vitest
// runs the file via the `.unit.spec.ts` glob so a regression also fails
// `pnpm test:unit` via tsc.
describe('TransferActivity', () => {
  it('requires registry identity on every ledger activity', () => {
    expectTypeOf<TransferActivity['asset']>().toEqualTypeOf<Asset>()
    expectTypeOf<DepositActivity['asset']>().toEqualTypeOf<Asset>()
    expectTypeOf<WithdrawalActivity['asset']>().toEqualTypeOf<Asset>()
  })
  it('participates in the ActivityItem discriminated union and narrows on type', () => {
    const item: ActivityItem = {
      id: 'transfer-3',
      provider: 'lighter',
      timestamp: '2026-05-07T12:02:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'IN',
      counterpartyAccountIndex: 1,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '1',
    }

    if (item.type === ActivityType.TRANSFER) {
      // Type narrowing: TS must allow access to TransferActivity-only fields.
      const direction: 'IN' | 'OUT' = item.direction
      const counterparty: number = item.counterpartyAccountIndex
      expect(direction).toBe('IN')
      expect(counterparty).toBe(1)
    } else {
      throw new Error('expected TRANSFER variant')
    }
  })

  it('narrows away from sibling variants', () => {
    const depositConcrete: DepositActivity = {
      id: 'deposit-1',
      provider: 'lighter',
      timestamp: '2026-05-07T12:03:00.000Z',
      type: ActivityType.DEPOSIT,
      asset: USDC_ASSET,
      amount: '500',
    }

    // Wrap in a function-parameter to widen back to the union — direct
    // assignments narrow to the RHS type and would defeat the test.
    const assertNotTransfer = (item: ActivityItem): void => {
      if (item.type !== ActivityType.TRANSFER) {
        expect(item.type).toBe(ActivityType.DEPOSIT)
        expect('direction' in item).toBe(false)
        expect('counterpartyAccountIndex' in item).toBe(false)
      } else {
        throw new Error('deposit should not narrow to TRANSFER')
      }
    }
    assertNotTransfer(depositConcrete)
  })

  it('rejects misshaped TRANSFER fixtures (compile-time check via @ts-expect-error)', () => {
    // Wrong direction literal — only 'IN' | 'OUT' are admissible.
    const badDirection: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:04:00.000Z',
      type: ActivityType.TRANSFER,
      // @ts-expect-error direction must be 'IN' | 'OUT'
      direction: 'INBOUND',
      counterpartyAccountIndex: 1,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '1',
    }

    // Missing BOTH counterparty fields — `TransferActivity` is a union that
    // requires at least one of `counterpartyAccountIndex` / `counterpartyAddress`.
    // TS2322 attaches to the object literal opening brace, so place the
    // directive there.
    // @ts-expect-error at least one of counterpartyAccountIndex / counterpartyAddress is required
    const missingCounterparty: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:05:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'IN',
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '1',
    }

    // Wrong discriminant — cannot mark a non-TRANSFER variant with TRANSFER fields.
    const wrongType: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:06:00.000Z',
      // @ts-expect-error type must be ActivityType.TRANSFER
      type: ActivityType.DEPOSIT,
      direction: 'IN',
      counterpartyAccountIndex: 1,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '1',
    }

    // Wrong amount type — string per wire-format convention.
    const numericAmount: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:07:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'IN',
      counterpartyAccountIndex: 1,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      // @ts-expect-error amount must be a string
      amount: 1,
    }

    expect(badDirection.type).toBe(ActivityType.TRANSFER)
    expect(missingCounterparty.type).toBe(ActivityType.TRANSFER)
    // Runtime value reflects the literal we wrote, even though TS now thinks
    // it's TRANSFER (the @ts-expect-error suppressed the discriminant error).
    expect(wrongType.type).toBe(ActivityType.DEPOSIT)
    expect(numericAmount.type).toBe(ActivityType.TRANSFER)
  })
})

describe('explorerLink on on-chain item types', () => {
  it('accepts a resolved explorerLink on deposit / withdrawal / transfer', () => {
    const deposit: DepositActivity = {
      id: 'd',
      provider: 'lighter',
      timestamp: '2026-05-07T12:00:00.000Z',
      type: ActivityType.DEPOSIT,
      asset: USDC_ASSET,
      amount: '1',
      explorerLink: 'https://etherscan.io/tx/0xabc',
    }
    const withdrawal: WithdrawalActivity = {
      id: 'w',
      provider: 'lighter',
      timestamp: '2026-05-07T12:00:00.000Z',
      type: ActivityType.WITHDRAWAL,
      asset: USDC_ASSET,
      amount: '1',
      fee: { amount: '0', asset: 'USDC' },
      explorerLink: 'https://etherscan.io/tx/0xdef',
    }
    const transfer: TransferActivity = {
      id: 't',
      provider: 'lighter',
      timestamp: '2026-05-07T12:00:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'IN',
      counterpartyAccountIndex: 1,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '1',
      explorerLink: 'https://app.lighter.xyz/explorer/logs/0000abcd',
    }

    expect(deposit.explorerLink).toBe('https://etherscan.io/tx/0xabc')
    expect(withdrawal.explorerLink).toBe('https://etherscan.io/tx/0xdef')
    expect(transfer.explorerLink).toBe(
      'https://app.lighter.xyz/explorer/logs/0000abcd'
    )
  })

  it('treats explorerLink as optional (absent ⇒ no on-chain tx)', () => {
    const deposit: DepositActivity = {
      id: 'd',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:00:00.000Z',
      type: ActivityType.DEPOSIT,
      asset: USDC_ASSET,
      amount: '1',
    }
    expect(deposit.explorerLink).toBeUndefined()
  })
})

describe('counterpartyAddress on DepositActivity', () => {
  it('accepts a source address the venue reports', () => {
    const deposit: DepositActivity = {
      id: 'd',
      provider: 'ondo',
      timestamp: '2026-05-07T12:00:00.000Z',
      type: ActivityType.DEPOSIT,
      asset: USDC_ASSET,
      amount: '1',
      counterpartyAddress: '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF',
    }
    expect(deposit.counterpartyAddress).toBe(
      '0x054A94b753CBf65D1Bc484F6D41897b48251fbfF'
    )
  })

  it('treats counterpartyAddress as optional (absent ⇒ venue names no source)', () => {
    const deposit: DepositActivity = {
      id: 'd',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:00:00.000Z',
      type: ActivityType.DEPOSIT,
      asset: USDC_ASSET,
      amount: '1',
    }
    expect(deposit.counterpartyAddress).toBeUndefined()
  })
})

describe('txHash and status on DepositActivity', () => {
  it('accepts the funding transaction and the venue status', () => {
    const deposit: DepositActivity = {
      id: 'd',
      provider: 'lighter',
      timestamp: '2026-05-07T12:00:00.000Z',
      type: ActivityType.DEPOSIT,
      asset: USDC_ASSET,
      amount: '1',
      txHash:
        '0x9b2f4c1e7a3d5b6c8e0f1a2b3c4d5e6f708192a3b4c5d6e7f8091a2b3c4d5e6f',
      status: DepositStatus.PENDING,
    }
    expect(deposit.status).toBe(DepositStatus.PENDING)
    expectTypeOf<DepositActivity['txHash']>().toEqualTypeOf<
      string | undefined
    >()
    expectTypeOf<DepositActivity['status']>().toEqualTypeOf<
      DepositStatus | undefined
    >()
  })
})

describe('ActivityType.TRANSFER enum member', () => {
  it('has wire value "TRANSFER"', () => {
    expect(ActivityType.TRANSFER).toBe('TRANSFER')
  })

  it('is distinct from sibling members', () => {
    const all = new Set<string>([
      ActivityType.DEPOSIT,
      ActivityType.WITHDRAWAL,
      ActivityType.LIQUIDATION,
      ActivityType.FUNDING,
      ActivityType.TRANSFER,
    ])
    expect(all.size).toBe(5)
  })
})

describe('OndoAccountConfig', () => {
  it('accepts a logged-in fixture with authTokenExpiry', () => {
    const config: OndoAccountConfig = {
      provider: 'ondo',
      loggedIn: true,
      authTokenExpiry: 1_780_000_000,
      termsAccepted: true,
      apiKeyRegistered: true,
      referralSet: true,
      depositAddress: null,
      pooledCollateral: false,
    }

    expect(config.loggedIn).toBe(true)
    expect(config.authTokenExpiry).toBe(1_780_000_000)
    expect(config.termsAccepted).toBe(true)
    expect(config.apiKeyRegistered).toBe(true)
    expect(config.referralSet).toBe(true)
  })

  it('accepts a logged-out fixture without authTokenExpiry', () => {
    const config: OndoAccountConfig = {
      provider: 'ondo',
      loggedIn: false,
      termsAccepted: false,
      apiKeyRegistered: true,
      referralSet: false,
      depositAddress: null,
      pooledCollateral: false,
    }

    expect(config.loggedIn).toBe(false)
    expect(config.authTokenExpiry).toBeUndefined()
    expect(config.apiKeyRegistered).toBe(true)
  })

  it('requires termsAccepted and apiKeyRegistered on every fixture', () => {
    // @ts-expect-error termsAccepted and apiKeyRegistered are required
    const missing: OndoAccountConfig = {
      provider: 'ondo',
      loggedIn: false,
      referralSet: false,
      depositAddress: null,
    }

    expect(missing.provider).toBe('ondo')
  })

  it('participates in the AccountConfig union and narrows on provider', () => {
    const config: AccountConfig = {
      provider: 'ondo',
      loggedIn: true,
      authTokenExpiry: 1_780_000_000,
      termsAccepted: true,
      apiKeyRegistered: false,
      referralSet: false,
      depositAddress: null,
      pooledCollateral: false,
    }

    if (config.provider === 'ondo') {
      const loggedIn: boolean = config.loggedIn
      expect(loggedIn).toBe(true)
    } else {
      throw new Error('expected ondo variant')
    }
  })

  it('types referralRebateRate as an optional number', () => {
    expectTypeOf<
      Pick<OndoAccountConfig, 'referralRebateRate'>
    >().toEqualTypeOf<{ referralRebateRate?: number }>()
  })

  it('rejects credential material on the config object', () => {
    const withToken: OndoAccountConfig = {
      provider: 'ondo',
      loggedIn: true,
      termsAccepted: true,
      apiKeyRegistered: false,
      referralSet: false,
      depositAddress: null,
      pooledCollateral: false,
      // @ts-expect-error the JWT itself never appears in AccountConfig
      authToken: 'eyJhbGciOiJIUzI1NiJ9',
    }

    expect(withToken.provider).toBe('ondo')
  })
})

const liquidatedMarket = (providerId: string): MarketDisplay => ({
  providerId,
  id: 'ETH',
  categoryId: 'perps',
  baseAsset: { providerId, id: 'ETH', displaySymbol: 'ETH', logoURI: '' },
  quoteAsset: { providerId, id: 'USDC', displaySymbol: 'USDC', logoURI: '' },
})

describe('LiquidationActivity', () => {
  it('accepts a fixture that omits leverageType', () => {
    const item: LiquidationActivity = {
      id: 'liquidation-1',
      provider: 'lighter',
      timestamp: '2026-05-07T12:00:00.000Z',
      type: ActivityType.LIQUIDATION,
      liquidatedPositions: [{ market: liquidatedMarket('lighter') }],
    }

    expect(item.leverageType).toBeUndefined()
  })

  it('accepts a fixture that carries a venue margin mode', () => {
    const item: LiquidationActivity = {
      id: 'liquidation-2',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:01:00.000Z',
      type: ActivityType.LIQUIDATION,
      liquidatedNotionalPosition: '1000',
      accountValue: '500',
      leverageType: 'cross',
      liquidatedPositions: [
        { market: liquidatedMarket('hyperliquid'), size: '-1.5' },
      ],
    }

    expect(item.leverageType).toBe('cross')
  })

  it('rejects misshaped liquidation fixtures', () => {
    const numericLeverageType: LiquidationActivity = {
      id: 'liquidation-3',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:02:00.000Z',
      type: ActivityType.LIQUIDATION,
      liquidatedNotionalPosition: '1000',
      accountValue: '500',
      // @ts-expect-error leverageType must be a string
      leverageType: 1,
      liquidatedPositions: [{ market: liquidatedMarket('hyperliquid') }],
    }

    // TS2741 attaches to the object literal opening brace.
    // @ts-expect-error liquidatedPositions is required
    const missingPositions: LiquidationActivity = {
      id: 'liquidation-4',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:03:00.000Z',
      type: ActivityType.LIQUIDATION,
      liquidatedNotionalPosition: '1000',
      accountValue: '500',
    }

    expect(numericLeverageType.type).toBe(ActivityType.LIQUIDATION)
    expect(missingPositions.type).toBe(ActivityType.LIQUIDATION)
  })

  it('rejects an empty liquidatedPositions array', () => {
    const emptyPositions: LiquidationActivity = {
      id: 'liquidation-5',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:04:00.000Z',
      type: ActivityType.LIQUIDATION,
      // @ts-expect-error liquidatedPositions must hold at least one entry
      liquidatedPositions: [],
    }

    expect(emptyPositions.type).toBe(ActivityType.LIQUIDATION)
  })
})

const BASE_FILL: Fill = {
  id: 'fill-1',
  orderId: 'order-1',
  market: liquidatedMarket('hyperliquid'),
  side: OrderSide.BUY,
  size: '1',
  price: '2000',
  liquidity: LiquidityRole.TAKER,
  classification: FillClassification.OPENED_LONG,
  createdAt: '2026-05-07T12:00:00.000Z',
}

describe('Fill leverage', () => {
  it('accepts a decimal string multiple', () => {
    const fill: Fill = { ...BASE_FILL, leverage: '10' }

    expect(fill.leverage).toBe('10')
  })

  it('rejects a numeric leverage', () => {
    const fill: Fill = {
      ...BASE_FILL,
      // @ts-expect-error leverage is a decimal string, not a number
      leverage: 10,
    }

    expect(fill.id).toBe('fill-1')
  })

  it('omits leverage when the venue reports none on the fill', () => {
    expect(BASE_FILL.leverage).toBeUndefined()
  })
})

describe('Fee', () => {
  it('rejects a bare fee amount and a fee that names no asset', () => {
    const bareAmount: WithdrawalActivity = {
      id: 'withdrawal-2',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:01:00.000Z',
      type: ActivityType.WITHDRAWAL,
      asset: USDC_ASSET,
      amount: '10',
      // @ts-expect-error a fee must name the asset it is denominated in
      fee: '0.1',
    }

    const missingAsset: WithdrawalActivity = {
      id: 'withdrawal-3',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:02:00.000Z',
      type: ActivityType.WITHDRAWAL,
      asset: USDC_ASSET,
      amount: '10',
      // @ts-expect-error asset is required on a fee
      fee: { amount: '0.1' },
    }

    expect(bareAmount.type).toBe(ActivityType.WITHDRAWAL)
    expect(missingAsset.type).toBe(ActivityType.WITHDRAWAL)
  })

  it('accepts a fill fee denominated in an asset other than the quote one', () => {
    const fill: Fill = {
      ...BASE_FILL,
      fee: { amount: '0.05', asset: 'HYPE' },
    }

    expect(fill.fee).toEqual({ amount: '0.05', asset: 'HYPE' })
  })

  it('rejects a bare fill fee amount', () => {
    const fill: Fill = {
      ...BASE_FILL,
      // @ts-expect-error a fill fee must name the asset it is denominated in
      fee: '0.05',
    }

    expect(fill.id).toBe('fill-1')
  })

  it('omits the fill fee when the venue reports none', () => {
    expect(BASE_FILL.fee).toBeUndefined()
  })

  it('rejects a transfer fee list of bare amounts', () => {
    const item: TransferActivity = {
      id: 'transfer-fee-2',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:04:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'OUT',
      counterpartyAddress: '0xabc',
      asset: {
        providerId: 'hyperliquid',
        id: '0',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '10',
      // @ts-expect-error every transfer fee must name its asset
      fees: ['1.0'],
    }

    expect(item.type).toBe(ActivityType.TRANSFER)
  })
})

describe('exhaustive narrowing across ActivityItem', () => {
  it('routes genuine and internal transfers with exhaustive narrowing', () => {
    const route = (item: ActivityItem): string => {
      switch (item.type) {
        case ActivityType.DEPOSIT:
          return `deposit:${item.amount}`
        case ActivityType.WITHDRAWAL:
          return `withdrawal:${item.amount}:${item.fee?.amount}:${item.fee?.asset}`
        case ActivityType.LIQUIDATION:
          return `liquidation:${item.accountValue}`
        case ActivityType.FUNDING:
          return `funding:${item.fundingRate}`
        case ActivityType.TRANSFER:
          return `transfer:${item.direction}:${item.counterpartyAccountIndex}:${item.amount}`
        case ActivityType.FEE:
          return `fee:${item.asset.id}:${item.amount}`
        case ActivityType.REWARD:
          return `reward:${item.asset.id}:${item.amount}`
        case ActivityType.INTERNAL_TRANSFER:
          return `internal:${item.sourceBalance}:${item.destinationBalance}:${item.amount}`
        default: {
          // If a new variant is added, this assignment fails — locking
          // exhaustiveness for future ActivityType extensions.
          const _exhaustive: never = item
          return _exhaustive
        }
      }
    }

    const transfer: TransferActivity = {
      id: 'transfer-4',
      provider: 'lighter',
      timestamp: '2026-05-07T12:08:00.000Z',
      type: ActivityType.TRANSFER,
      direction: 'OUT',
      counterpartyAccountIndex: 99,
      asset: {
        providerId: 'lighter',
        id: '3',
        displaySymbol: 'USDC',
        logoURI: '',
      },
      amount: '12.34',
    }
    expect(route(transfer)).toBe('transfer:OUT:99:12.34')

    const internalTransfer: InternalTransferActivity = {
      id: 'internal-1',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:08:00.000Z',
      type: ActivityType.INTERNAL_TRANSFER,
      sourceBalance: 'spot',
      destinationBalance: 'staking',
      asset: USDC_ASSET,
      amount: '12.340000000000000001',
      meta: { transferType: 'cStakingTransfer' },
    }
    expect(route(internalTransfer)).toBe(
      'internal:spot:staking:12.340000000000000001'
    )
    expectTypeOf<InternalTransferBalance>().toEqualTypeOf<
      'spot' | 'perps' | 'staking' | 'borrowLend'
    >()
    expectTypeOf<
      Extract<ActivityItem, { type: ActivityType.INTERNAL_TRANSFER }>
    >().toEqualTypeOf<InternalTransferActivity>()

    const withdrawal: WithdrawalActivity = {
      id: 'w-1',
      provider: 'lighter',
      timestamp: '2026-05-07T12:09:00.000Z',
      type: ActivityType.WITHDRAWAL,
      asset: USDC_ASSET,
      amount: '50',
      fee: { amount: '0.1', asset: 'USDC' },
    }
    expect(route(withdrawal)).toBe('withdrawal:50:0.1:USDC')

    const fee: FeeActivity = {
      id: 'fee-1',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:10:00.000Z',
      type: ActivityType.FEE,
      asset: USDC_ASSET,
      amount: '1.00000000',
      meta: { ledgerType: 'accountActivationGas' },
      explorerLink: 'https://app.hyperliquid.xyz/explorer/tx/0xfee',
    }
    const reward: RewardActivity = {
      id: 'reward-1',
      provider: 'hyperliquid',
      timestamp: '2026-05-07T12:11:00.000Z',
      type: ActivityType.REWARD,
      asset: USDC_ASSET,
      amount: '18.4051440300',
    }
    expect(route(fee)).toBe('fee:0:1.00000000')
    expect(route(reward)).toBe('reward:0:18.4051440300')
    expectTypeOf<
      Extract<ActivityItem, { type: ActivityType.FEE }>
    >().toEqualTypeOf<FeeActivity>()
    expectTypeOf<
      Extract<ActivityItem, { type: ActivityType.REWARD }>
    >().toEqualTypeOf<RewardActivity>()
  })
})

describe('MarketSettings', () => {
  it('lets callers distinguish market defaults without requiring providers to report them', () => {
    expectTypeOf<Pick<MarketSettings, 'isDefault'>>().toEqualTypeOf<{
      isDefault?: boolean
    }>()
  })

  it('requires margin mode and leverage as a complete pair', () => {
    const complete: MarketSettings = {
      marginMode: MarginMode.ISOLATED,
      leverage: '2.5',
    }

    // @ts-expect-error a mode without leverage is not a complete setting
    const missingLeverage: MarketSettings = {
      marginMode: MarginMode.CROSS,
    }
    // @ts-expect-error leverage without a mode is not a complete setting
    const missingMode: MarketSettings = { leverage: '3' }

    expect(complete).toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '2.5',
    })
    expect(missingLeverage.marginMode).toBe(MarginMode.CROSS)
    expect(missingMode.leverage).toBe('3')
  })
})

describe('Order read contract', () => {
  it('narrows the sole type discriminator to the matching order family', () => {
    expectTypeOf<
      Extract<Order, { type: RegularOrder['type'] }>
    >().toEqualTypeOf<RegularOrder>()
    expectTypeOf<
      Extract<Order, { type: TriggerOrder['type'] }>
    >().toEqualTypeOf<TriggerOrder>()
    expectTypeOf<
      Extract<Order, { type: OrderType.TWAP }>
    >().toEqualTypeOf<TwapOrder>()
    expectTypeOf<Order['status']>().toEqualTypeOf<OrderStatus>()
    expectTypeOf<OrdersResponse['orders']>().toEqualTypeOf<Order[]>()
  })
  it('keeps the complete shared lifecycle and identity fields', () => {
    expectTypeOf<keyof OrderBase>().toEqualTypeOf<
      | 'orderId'
      | 'clientOrderId'
      | 'market'
      | 'side'
      | 'status'
      | 'statusReason'
      | 'originalSize'
      | 'remainingSize'
      | 'filledSize'
      | 'averagePrice'
      | 'reduceOnly'
      | 'parentOrderId'
      | 'explorerLink'
      | 'createdAt'
      | 'updatedAt'
    >()
  })
  it('allows the fee rebate to remain absent', () => {
    expectTypeOf<Fee['rebate']>().toEqualTypeOf<string | undefined>()
    expectTypeOf<{ amount: string; asset: string }>().toExtend<Fee>()
  })
  it('marks only a regular order as a venue liquidation', () => {
    expectTypeOf<RegularOrder['isLiquidation']>().toEqualTypeOf<
      true | undefined
    >()
    expectTypeOf<TriggerOrder>().not.toHaveProperty('isLiquidation')
    expectTypeOf<TwapOrder>().not.toHaveProperty('isLiquidation')
  })
})

describe('Fill liquidation', () => {
  it('keeps the liquidation mark price apart from the execution price', () => {
    const fill: Fill = {
      ...BASE_FILL,
      price: '185.64',
      liquidation: { method: LiquidationMethod.MARKET, markPrice: '185.71' },
    }

    expect(fill.price).toBe('185.64')
    expect(fill.liquidation?.markPrice).toBe('185.71')
  })

  it('types the method as LiquidationMethod and the mark price as a decimal string', () => {
    expectTypeOf<FillLiquidation['method']>().toEqualTypeOf<
      LiquidationMethod | undefined
    >()
    expectTypeOf<FillLiquidation['markPrice']>().toEqualTypeOf<
      string | undefined
    >()
  })

  it('omits liquidation on an ordinary fill', () => {
    expect(BASE_FILL.liquidation).toBeUndefined()
  })
})
