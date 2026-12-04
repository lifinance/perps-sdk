import { PerpsError } from '@lifi/perps-sdk'
import type { MarketDisplay } from '@lifi/perps-types'
import {
  OrderSide,
  OrderStatus,
  OrderType,
  TimeInForce,
  TriggerCondition,
} from '@lifi/perps-types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  HlFrontendOpenOrder,
  HlOrderDetail,
  HlTwapHistoryEntry,
} from '../types/index.js'
import { mapOrder } from './mapOrder.js'

const MARKET: MarketDisplay = {
  providerId: 'hyperliquid',
  id: 'ETH',
  categoryId: 'hyperliquid',
  baseAsset: {
    providerId: 'hyperliquid',
    id: 'ETH',
    displaySymbol: 'ETH',
    logoURI: '',
  },
  quoteAsset: {
    providerId: 'hyperliquid',
    id: 'USDC',
    displaySymbol: 'USDC',
    logoURI: '',
  },
}
const raw = (
  overrides: Partial<HlFrontendOpenOrder> = {}
): HlFrontendOpenOrder => ({
  oid: 77,
  coin: 'ETH',
  side: 'B',
  sz: '1.5',
  limitPx: '3000.0',
  orderType: 'Limit',
  origSz: '2.0',
  reduceOnly: false,
  timestamp: 1_700_000_000_000,
  isTrigger: false,
  isPositionTpsl: false,
  triggerCondition: 'N/A',
  triggerPx: '0.0',
  tif: 'Gtc',
  cloid: null,
  ...overrides,
})
const detail = (status: string): HlOrderDetail => ({
  order: raw(),
  status,
  statusTimestamp: 1_700_000_001_000,
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('mapOrder', () => {
  it.each([
    ['origSz', raw({ origSz: 'abc' })],
    ['sz', raw({ sz: '' })],
  ])('skips the row and warns when %s is invalid', (field, order) => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(mapOrder(order, MARKET)).toBeUndefined()
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining(
        `[hyperliquid] skipping order row on market 'ETH': \`${field}\``
      )
    )
  })
  it('keeps a limit order with a non-decimal limitPx as the raw venue string', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(mapOrder(raw({ limitPx: 'NaN' }), MARKET)).toMatchObject({
      type: OrderType.LIMIT,
      price: 'NaN',
    })
    expect(warn).not.toHaveBeenCalled()
  })
  it('keeps a trigger order with a non-decimal triggerPx as the raw venue string', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(
      mapOrder(
        raw({ orderType: 'Stop Market', isTrigger: true, triggerPx: 'x' }),
        MARKET
      )
    ).toMatchObject({ type: OrderType.STOP_MARKET, triggerPrice: 'x' })
    expect(warn).not.toHaveBeenCalled()
  })
  it('keeps a trigger market order whose unused limitPx is invalid', () => {
    expect(
      mapOrder(
        raw({
          orderType: 'Stop Market',
          isTrigger: true,
          triggerPx: '2900',
          limitPx: 'x',
        }),
        MARKET
      )
    ).toMatchObject({ type: OrderType.STOP_MARKET, triggerPrice: '2900' })
  })
  it('skips a TWAP row with an invalid size and omits an invalid average price', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const entry = (
      state: Partial<HlTwapHistoryEntry['state']>
    ): HlTwapHistoryEntry => ({
      twapId: 5,
      time: 1_700_000_002,
      state: {
        coin: 'ETH',
        side: 'B',
        sz: '2',
        executedSz: '0.5',
        executedNtl: '1500',
        minutes: 10,
        reduceOnly: false,
        timestamp: 1_700_000_000_000,
        ...state,
      },
      status: { status: 'activated' },
    })

    expect(mapOrder(entry({ sz: 'bad' }), MARKET)).toBeUndefined()
    expect(mapOrder(entry({ executedSz: 'bad' }), MARKET)).toBeUndefined()
    expect(mapOrder(entry({ executedNtl: 'bad' }), MARKET)).not.toHaveProperty(
      'averagePrice'
    )
  })
  it('preserves exact sizes and derives a partial fill without floating point loss', () => {
    expect(
      mapOrder(raw({ origSz: '1.000000000000000001', sz: '1' }), MARKET)
    ).toMatchObject({
      orderId: '77',
      originalSize: '1.000000000000000001',
      remainingSize: '1',
      filledSize: '0.000000000000000001',
      status: OrderStatus.PARTIALLY_FILLED,
      type: OrderType.LIMIT,
      timeInForce: TimeInForce.GTC,
    })
  })
  it('skips a row with an exponent-form size and does not respell it', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})

    expect(mapOrder(raw({ sz: '1e-3' }), MARKET)).toBeUndefined()
  })
  it('passes the venue size strings verbatim', () => {
    expect(mapOrder(raw({ origSz: '2.50', sz: '0.50' }), MARKET)).toMatchObject(
      {
        originalSize: '2.50',
        remainingSize: '0.50',
        filledSize: '2',
      }
    )
  })
  it.each([
    ['open', OrderStatus.OPEN],
    ['canceled', OrderStatus.CANCELLED],
    ['reduceOnlyCanceled', OrderStatus.CANCELLED],
    ['triggered', OrderStatus.TRIGGERED],
    ['reduceOnlyRejected', OrderStatus.REJECTED],
  ] as const)('keeps %s status when the reduce-only filled size is unknown', (venueStatus, status) => {
    const order = raw({ origSz: '0.0004', sz: '0.0002', reduceOnly: true })
    expect(
      mapOrder(
        venueStatus === 'open' ? order : { ...detail(venueStatus), order },
        MARKET
      )
    ).toMatchObject({
      status,
      originalSize: '0.0004',
      remainingSize: '0.0002',
      filledSize: null,
    })
  })
  it('reports an unknown filled size for a pending reduce-only child', () => {
    expect(
      mapOrder(
        raw({ origSz: '0.0004', sz: '0.0002', reduceOnly: true }),
        MARKET,
        'parent-1'
      )
    ).toMatchObject({
      status: OrderStatus.PENDING,
      parentOrderId: 'parent-1',
      filledSize: null,
    })
  })
  it('reports the size difference of a filled reduce-only order', () => {
    const order = raw({ origSz: '0.0002', sz: '0.0', reduceOnly: true })
    expect(mapOrder({ ...detail('filled'), order }, MARKET)).toMatchObject({
      status: OrderStatus.FILLED,
      originalSize: '0.0002',
      remainingSize: '0.0',
      filledSize: '0.0002',
    })
  })
  it('reports a known zero when the reduce-only size is unchanged', () => {
    expect(
      mapOrder(
        raw({ origSz: '0.0004', sz: '0.0004', reduceOnly: true }),
        MARKET
      )
    ).toMatchObject({ status: OrderStatus.OPEN, filledSize: '0' })
  })
  it('keeps both venue and client ids and omits a null client id', () => {
    expect(mapOrder(raw({ cloid: '0x1234' }), MARKET)).toMatchObject({
      orderId: '77',
      clientOrderId: '0x1234',
    })
    expect(mapOrder(raw(), MARKET)).not.toHaveProperty('clientOrderId')
    expect(mapOrder(raw(), MARKET)).not.toHaveProperty('explorerLink')
  })
  it.each([
    ['tp', 'A', 'Market', OrderType.TAKE_PROFIT_MARKET, TriggerCondition.ABOVE],
    ['tp', 'B', 'Market', OrderType.TAKE_PROFIT_MARKET, TriggerCondition.BELOW],
    ['sl', 'A', 'Market', OrderType.STOP_MARKET, TriggerCondition.BELOW],
    ['sl', 'B', 'Market', OrderType.STOP_MARKET, TriggerCondition.ABOVE],
    ['tp', 'A', 'Limit', OrderType.TAKE_PROFIT_LIMIT, TriggerCondition.ABOVE],
    ['tp', 'B', 'Limit', OrderType.TAKE_PROFIT_LIMIT, TriggerCondition.BELOW],
    ['sl', 'A', 'Limit', OrderType.STOP_LIMIT, TriggerCondition.BELOW],
    ['sl', 'B', 'Limit', OrderType.STOP_LIMIT, TriggerCondition.ABOVE],
  ] as const)('derives %s/%s/%s trigger direction', (tpsl, side, orderType, type, triggerCondition) => {
    const order = mapOrder(
      raw({ isTrigger: true, orderType, tpsl, side, triggerPx: '2900' }),
      MARKET
    )
    expect(order).toMatchObject({
      type,
      triggerCondition,
      triggerPrice: '2900',
    })
    if (orderType === 'Limit') {
      expect(order).toHaveProperty('limitPrice', '3000.0')
    } else {
      expect(order).not.toHaveProperty('limitPrice')
    }
  })
  it.each([
    'Stop Loss',
    'Take Profit',
    'N/A',
  ])('ignores legacy trigger prose %s', (triggerCondition) => {
    expect(
      mapOrder(
        raw({
          orderType: 'Limit',
          isTrigger: true,
          tpsl: 'sl',
          triggerPx: '2900',
          triggerCondition,
        }),
        MARKET
      )
    ).toMatchObject({
      type: OrderType.STOP_LIMIT,
      triggerCondition: TriggerCondition.ABOVE,
      limitPrice: '3000.0',
    })
  })
  it('reads trigger types from an order detail without frontend flags', () => {
    const order: HlOrderDetail = detail('triggered')
    order.order = {
      ...order.order,
      isTrigger: undefined,
      orderType: 'Take Profit Limit',
      triggerPx: '3200',
    }
    expect(mapOrder(order, MARKET)).toMatchObject({
      type: OrderType.TAKE_PROFIT_LIMIT,
      status: OrderStatus.TRIGGERED,
      triggerCondition: TriggerCondition.BELOW,
    })
  })
  it('sets PENDING only on attached children', () => {
    expect(
      mapOrder(raw({ orderType: 'Stop Market', isTrigger: true }), MARKET, '12')
    ).toMatchObject({ parentOrderId: '12', status: OrderStatus.PENDING })
    expect(mapOrder(raw({ sz: '2.0' }), MARKET)?.status).toBe(OrderStatus.OPEN)
  })
  it.each([
    ['open', OrderStatus.PENDING],
    ['canceled', OrderStatus.CANCELLED],
    ['triggered', OrderStatus.TRIGGERED],
  ])('maps a %s attached order detail to %s', (status, expected) => {
    const order: HlOrderDetail = {
      ...detail(status),
      order: raw({
        orderType: 'Take Profit Market',
        isTrigger: true,
        sz: '2.0',
      }),
    }
    expect(mapOrder(order, MARKET, '12')).toMatchObject({
      parentOrderId: '12',
      status: expected,
    })
  })
  it.each([
    ['open', OrderStatus.PARTIALLY_FILLED],
    ['filled', OrderStatus.FILLED],
    ['triggered', OrderStatus.TRIGGERED],
    ['canceled', OrderStatus.CANCELLED],
    ['siblingFilledCanceled', OrderStatus.CANCELLED],
    ['scheduledCancel', OrderStatus.CANCELLED],
    ['tickRejected', OrderStatus.REJECTED],
    ['rejected', OrderStatus.REJECTED],
  ])('maps lifecycle %s', (status, expected) => {
    const order = mapOrder(detail(status), MARKET)
    expect(order?.status).toBe(expected)
    expect(order?.updatedAt).toBe('2023-11-14T22:13:21.000Z')
    if (
      expected !== OrderStatus.CANCELLED &&
      expected !== OrderStatus.REJECTED
    ) {
      expect(order).not.toHaveProperty('statusReason')
    }
  })
  it.each([
    ['canceled', 'Cancelled.'],
    ['scheduledCancel', 'Cancelled: the scheduled cancel deadline passed.'],
    ['marginCanceled', 'Cancelled: not enough margin to fill the order.'],
    ['vaultWithdrawalCanceled', 'Cancelled: a user withdrew from the vault.'],
    [
      'openInterestCapCanceled',
      'Cancelled: the price was too aggressive at the open interest cap.',
    ],
    [
      'selfTradeCanceled',
      'Cancelled: the order would have traded with your own order.',
    ],
    [
      'reduceOnlyCanceled',
      'Cancelled: the reduce-only order would not reduce the position.',
    ],
    ['siblingFilledCanceled', 'Cancelled: the linked TP/SL order filled.'],
    ['delistedCanceled', 'Cancelled: the market was delisted.'],
    ['liquidatedCanceled', 'Cancelled: the account was liquidated.'],
    ['rejected', 'Rejected.'],
    ['tickRejected', 'Rejected: the price does not match the tick size.'],
    ['minTradeNtlRejected', 'Rejected: the order value is below the minimum.'],
    ['perpMarginRejected', 'Rejected: not enough margin for this order.'],
    [
      'reduceOnlyRejected',
      'Rejected: the reduce-only order would not reduce the position.',
    ],
    [
      'badAloPxRejected',
      'Rejected: the post-only order would have filled immediately.',
    ],
    [
      'iocCancelRejected',
      'Rejected: the immediate-or-cancel order could not fill.',
    ],
    ['badTriggerPxRejected', 'Rejected: the TP/SL trigger price is not valid.'],
    [
      'marketOrderNoLiquidityRejected',
      'Rejected: not enough liquidity for the market order.',
    ],
    [
      'positionIncreaseAtOpenInterestCapRejected',
      'Rejected: the market is at its open interest cap.',
    ],
    [
      'positionFlipAtOpenInterestCapRejected',
      'Rejected: the market is at its open interest cap.',
    ],
    [
      'tooAggressiveAtOpenInterestCapRejected',
      'Rejected: the price was too aggressive at the open interest cap.',
    ],
    [
      'openInterestIncreaseRejected',
      'Rejected: the market is at its open interest cap.',
    ],
    ['insufficientSpotBalanceRejected', 'Rejected: not enough spot balance.'],
    ['oracleRejected', 'Rejected: the price is too far from the oracle price.'],
    [
      'perpMaxPositionRejected',
      'Rejected: the position is larger than the limit for the current leverage.',
    ],
  ])('gives display text for the %s status reason', (status, statusReason) => {
    expect(mapOrder(detail(status), MARKET)?.statusReason).toBe(statusReason)
  })
  it.each([
    ['unrecognizedCanceled', OrderStatus.CANCELLED, 'Cancelled by the venue.'],
    ['unrecognizedRejected', OrderStatus.REJECTED, 'Rejected by the venue.'],
  ])('maps unknown status %s by its suffix with the generic text', (status, expected, statusReason) => {
    expect(mapOrder(detail(status), MARKET)).toMatchObject({
      status: expected,
      statusReason,
    })
  })
  it.each([
    'unrecognized',
    'unrecognizedcanceled',
    'unrecognizedCancel',
  ])('rejects unknown status %s', (status) => {
    expect(() => mapOrder(detail(status), MARKET)).toThrow(PerpsError)
  })
  it('rejects a trigger with no documented type discriminator', () => {
    expect(() => mapOrder(raw({ isTrigger: true }), MARKET)).toThrow(PerpsError)
  })
  it('rejects an unknown execution type or time-in-force', () => {
    expect(() => mapOrder(raw({ orderType: 'unexpected' }), MARKET)).toThrow(
      PerpsError
    )
    expect(() => mapOrder(raw({ tif: 'unexpected' }), MARKET)).toThrow(
      PerpsError
    )
  })
  it.each([
    ['Gtc', OrderType.LIMIT, TimeInForce.GTC],
    ['Ioc', OrderType.LIMIT, TimeInForce.IOC],
    ['Alo', OrderType.LIMIT, TimeInForce.POST_ONLY],
    ['FrontendMarket', OrderType.MARKET, TimeInForce.IOC],
    ['LiquidationMarket', OrderType.MARKET, TimeInForce.IOC],
  ] as const)('maps %s time-in-force', (tif, type, timeInForce) => {
    expect(
      mapOrder(
        raw({ tif, orderType: type === OrderType.MARKET ? 'Market' : 'Limit' }),
        MARKET
      )
    ).toMatchObject({ type, timeInForce })
  })
  it('marks the venue liquidation order and keeps its limit price', () => {
    // Venue `orderStatus` row of the isolated `xyz:MRNA` liquidation; its fill executed at 185.64.
    const liquidation: HlOrderDetail = {
      order: {
        coin: 'xyz:MRNA',
        side: 'A',
        limitPx: '148.55',
        sz: '0.0',
        oid: 587296189511,
        timestamp: 1793108252888,
        triggerCondition: 'N/A',
        isTrigger: false,
        triggerPx: '0.0',
        children: [],
        isPositionTpsl: false,
        reduceOnly: true,
        orderType: 'Market',
        origSz: '0.5',
        tif: 'LiquidationMarket',
        cloid: null,
      },
      status: 'filled',
      statusTimestamp: 1793108252888,
    }
    expect(mapOrder(liquidation, MARKET)).toMatchObject({
      orderId: '587296189511',
      type: OrderType.MARKET,
      price: '148.55',
      timeInForce: TimeInForce.IOC,
      status: OrderStatus.FILLED,
      isLiquidation: true,
    })
  })
  it.each([
    ['market', raw({ orderType: 'Market', tif: 'FrontendMarket' })],
    ['IOC limit', raw({ tif: 'Ioc' })],
    [
      'take-profit',
      raw({
        orderType: 'Take Profit Market',
        isTrigger: true,
        tpsl: 'tp',
        triggerPx: '3500',
        reduceOnly: true,
      }),
    ],
    [
      'stop-loss',
      raw({
        orderType: 'Stop Market',
        isTrigger: true,
        tpsl: 'sl',
        triggerPx: '2500',
        reduceOnly: true,
      }),
    ],
  ])('does not mark an ordinary %s order as a liquidation', (_label, order) => {
    expect(mapOrder(order, MARKET)).not.toHaveProperty('isLiquidation')
  })
  it.each([
    ['activated', OrderStatus.PARTIALLY_FILLED, undefined],
    ['finished', OrderStatus.FILLED, undefined],
    ['terminated', OrderStatus.CANCELLED, 'Cancelled.'],
    ['stopped', OrderStatus.CANCELLED, 'Cancelled.'],
    ['waitingForTrigger', OrderStatus.OPEN, undefined],
    ['error', OrderStatus.REJECTED, 'Rejected.'],
  ])('maps TWAP lifecycle %s', (status, expected, statusReason) => {
    const entry: HlTwapHistoryEntry = {
      twapId: 5,
      time: 1_700_000_002,
      state: {
        coin: 'ETH',
        side: 'B',
        sz: '2',
        executedSz: '0.5',
        executedNtl: '1500',
        minutes: 10,
        reduceOnly: false,
        timestamp: 1_700_000_000_000,
      },
      status: { status, description: 'venue reason' },
    }
    const order = mapOrder(entry, MARKET)
    expect(order).toMatchObject({
      orderId: '5',
      type: OrderType.TWAP,
      originalSize: '2',
      remainingSize: '1.5',
      filledSize: '0.5',
      averagePrice: '3000',
      durationSeconds: 600,
      side: OrderSide.BUY,
      status: expected,
      startedAt: '2023-11-14T22:13:20.000Z',
      updatedAt: '2023-11-14T22:13:22.000Z',
    })
    expect(order?.statusReason).toBe(statusReason)
  })

  it.each([
    [
      '0.041999999999999999999',
      OrderStatus.PARTIALLY_FILLED,
      '0.000000000000000000001',
    ],
    ['0.042', OrderStatus.FILLED, '0'],
    ['0.042000000000000000001', OrderStatus.FILLED, '0'],
  ])('maps activated execution %s at the target boundary', (executedSz, status, remainingSize) => {
    const entry: HlTwapHistoryEntry = {
      twapId: 5,
      time: 1_700_000_002,
      state: {
        coin: 'ETH',
        side: 'B',
        sz: '0.042',
        executedSz,
        executedNtl: '168',
        minutes: 10,
        reduceOnly: false,
        timestamp: 1_700_000_000_000,
      },
      status: { status: 'activated' },
    }

    expect(mapOrder(entry, MARKET)).toMatchObject({
      orderId: '5',
      originalSize: '0.042',
      filledSize: executedSz,
      remainingSize,
      status,
    })
  })
})
