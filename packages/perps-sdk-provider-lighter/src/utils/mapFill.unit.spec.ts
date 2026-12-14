import { isDecimalString } from '@lifi/perps-sdk'
import type { Fill, MarketDisplay } from '@lifi/perps-types'
import {
  FillClassification,
  LiquidationMethod,
  LiquidityRole,
  OrderSide,
} from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import type { LtTrade } from '../types/index.js'
import { mapFill } from './mapFill.js'

const mapValidFill = (...args: Parameters<typeof mapFill>): Fill => {
  const fill = mapFill(...args)
  if (fill === undefined) {
    throw new Error('mapFill skipped a valid row')
  }
  return fill
}

const ACCOUNT_INDEX = 42
// Lighter's Premium base fee schedule on the 1e6 tick scale: 0.0040% maker and
// 0.0280% taker. Charged fee = NOTIONAL * tick / 1_000_000.
const MAKER_TICK = 40
const TAKER_TICK = 280
const NOTIONAL = '2000'
const MAKER_AMOUNT = '0.08'
const TAKER_AMOUNT = '0.56'
const SYMBOL = 'ETH'
const MARKET: MarketDisplay = {
  providerId: 'lighter',
  id: '1',
  categoryId: 'lighter',
  baseAsset: {
    providerId: 'lighter',
    id: '1',
    displaySymbol: SYMBOL,
    logoURI: '',
  },
  quoteAsset: {
    providerId: 'lighter',
    id: 'USDC',
    displaySymbol: 'USDC',
    logoURI: '',
  },
}

// Live `/api/v1/recentTrades` rows, verbatim: a trade that settled no
// transaction carries a 40-byte hash whose trailing 24 bytes are zero.
const PLACEHOLDER_TX_HASH =
  '0000001d6266414e000001a0c3361302000000000000000000000000000000000000000000000000'
const SETTLED_TX_HASH =
  '3981a9639035409777f73feb18bb96c6c07fa55127863e58f2319691924a59b0e448ab560c1b135d'

// A market 33 order index above 2^53: `JSON.parse` rounds the numeric twin to
// ...276, so only the `_str` twin carries the exact id.
const UNSAFE_ORDER_ID = '9570149379440277'
const UNSAFE_ORDER_ID_PARSED = 9570149379440276

const baseTrade = (overrides: Partial<LtTrade> = {}): LtTrade => ({
  trade_id: 7,
  trade_id_str: '7',
  tx_hash: '0xabc',
  type: 'trade',
  market_id: 1,
  size: '1',
  price: '2000',
  usd_amount: NOTIONAL,
  ask_id: 100,
  bid_id: 200,
  ask_id_str: '100',
  bid_id_str: '200',
  ask_client_id_str: '0',
  bid_client_id_str: '0',
  ask_account_id: 0,
  bid_account_id: ACCOUNT_INDEX,
  is_maker_ask: false,
  block_height: 1,
  timestamp: 1_700_000_000_000,
  taker_fee: TAKER_TICK,
  maker_fee: MAKER_TICK,
  // Microseconds, not milliseconds: `timestamp` is ms (13 digits) and
  // `transaction_time` is µs (16 digits). A live /api/v1/recentTrades row put
  // the µs field 34_471 µs after the ms field, so this fixture keeps the same
  // offset from `timestamp` above.
  transaction_time: 1_700_000_000_034_471,
  // Default both counterparties flat — overrides set the side under test.
  taker_position_size_before: '0',
  maker_position_size_before: '0',
  ...overrides,
})

describe('mapFill (Lighter)', () => {
  it('reads Fill.id from trade_id_str, not the rounded trade_id', () => {
    expect(
      mapValidFill(
        baseTrade({
          trade_id: UNSAFE_ORDER_ID_PARSED,
          trade_id_str: UNSAFE_ORDER_ID,
        }),
        ACCOUNT_INDEX,
        MARKET
      ).id
    ).toBe(UNSAFE_ORDER_ID)
  })

  it('carries the resolved market identity onto the fill verbatim', () => {
    expect(mapValidFill(baseTrade(), ACCOUNT_INDEX, MARKET).market).toEqual(
      MARKET
    )
  })

  // A trade row names no originating order type, and a resting maker order can
  // be a limit or a triggered limit order.
  it.each([
    ['trade', LiquidityRole.MAKER, false],
    ['trade', LiquidityRole.TAKER, true],
    ['liquidation', LiquidityRole.MAKER, false],
    ['liquidation', LiquidityRole.TAKER, true],
  ] as const)('reports no order type or lifecycle status on a %s %s fill', (type, liquidity, isMakerAsk) => {
    const fill = mapValidFill(
      baseTrade({ type, is_maker_ask: isMakerAsk }),
      ACCOUNT_INDEX,
      MARKET
    )
    expect(fill.liquidity).toBe(liquidity)
    expect(fill).not.toHaveProperty('type')
    expect(fill).not.toHaveProperty('status')
  })

  it('serialises timestamp as ISO string', () => {
    const fill = mapValidFill(
      baseTrade({ timestamp: 1_700_000_000_000 }),
      ACCOUNT_INDEX,
      MARKET
    )
    expect(fill.createdAt).toBe(new Date(1_700_000_000_000).toISOString())
  })

  // is_maker_ask × isBuyer: viewer is maker if and only if they are on the resting side
  // of the trade (bid_account_id === accountIndex XOR is_maker_ask).
  describe('side + maker/taker truth table', () => {
    it('viewer on bid + is_maker_ask=true → BUY taker → taker fee', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          taker_fee: TAKER_TICK,
          maker_fee: MAKER_TICK,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.side).toBe(OrderSide.BUY)
      expect(fill.fee).toEqual({ amount: TAKER_AMOUNT, asset: 'USDC' })
    })

    it('viewer on bid + is_maker_ask=false → BUY maker → maker fee', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: false,
          taker_fee: TAKER_TICK,
          maker_fee: MAKER_TICK,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.side).toBe(OrderSide.BUY)
      expect(fill.fee).toEqual({ amount: MAKER_AMOUNT, asset: 'USDC' })
    })

    it('viewer on ask + is_maker_ask=true → SELL maker → maker fee', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: true,
          taker_fee: TAKER_TICK,
          maker_fee: MAKER_TICK,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.side).toBe(OrderSide.SELL)
      expect(fill.fee).toEqual({ amount: MAKER_AMOUNT, asset: 'USDC' })
    })

    it('viewer on ask + is_maker_ask=false → SELL taker → taker fee', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          taker_fee: TAKER_TICK,
          maker_fee: MAKER_TICK,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.side).toBe(OrderSide.SELL)
      expect(fill.fee).toEqual({ amount: TAKER_AMOUNT, asset: 'USDC' })
    })
  })

  describe('classification', () => {
    it('opens a long when a flat viewer buys', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true, // viewer is taker (the bidder)
          size: '1',
          taker_position_size_before: '0',
          maker_position_size_before: '5', // counterparty — irrelevant here
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.OPENED_LONG)
    })

    it('opens a short when a flat viewer sells', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false, // viewer is taker (the asker)
          size: '1',
          taker_position_size_before: '0',
          maker_position_size_before: '-5',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.OPENED_SHORT)
    })

    it('closes a long when a viewer sells the exact long size', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false, // viewer is taker (the asker)
          size: '1',
          taker_position_size_before: '1', // long before, fully unwinding
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.CLOSED_LONG)
    })

    it('closes a short when a viewer buys the exact short size', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true, // viewer is taker (the bidder)
          size: '1',
          taker_position_size_before: '-1', // short before, fully unwinding
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.CLOSED_SHORT)
    })

    it('reduces a long on a partial sell', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          taker_position_size_before: '2', // long before, only half sold
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.REDUCED_LONG)
    })

    it('reduces a short on a partial buy', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          size: '1',
          taker_position_size_before: '-2', // short before, only half bought back
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.REDUCED_SHORT)
    })

    it('increases a long when an already-long viewer buys more', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          size: '1',
          taker_position_size_before: '1',
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.INCREASED_LONG)
    })

    it('increases a short when an already-short viewer sells more', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          taker_position_size_before: '-1',
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.INCREASED_SHORT)
    })

    it('switches long → short when a long viewer over-sells', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '2',
          taker_position_size_before: '1', // long 1, sell 2 → short 1
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.SWITCHED_SHORT)
    })

    it('switches short → long when a short viewer over-buys', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          size: '2',
          taker_position_size_before: '-1', // short 1, buy 2 → long 1
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.SWITCHED_LONG)
    })

    // The viewer's maker/taker role on the fill selects which
    // `*_position_size_before` to read; the counterparty's snapshot can be in
    // a different position state.
    it('reads taker_position_size_before when the viewer is the taker', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true, // viewer (bidder) is taker
          size: '1',
          taker_position_size_before: '1', // viewer is already long
          maker_position_size_before: '0', // counterparty was flat
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.INCREASED_LONG)
    })

    it('reads maker_position_size_before when the viewer is the maker', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: false, // viewer (bidder) is maker
          size: '1',
          taker_position_size_before: '0', // counterparty was flat
          maker_position_size_before: '-2', // viewer was short 2
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.classification).toBe(FillClassification.REDUCED_SHORT)
    })

    it('classifies the closing fill in an OPEN→CLOSE sequence as CLOSED_LONG', () => {
      // Fill 1: viewer buys 1 from flat → OPENED_LONG
      const open = mapValidFill(
        baseTrade({
          trade_id: 1,
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true, // viewer (bidder) is taker
          size: '1',
          taker_position_size_before: '0',
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(open.classification).toBe(FillClassification.OPENED_LONG)

      // Fill 2: viewer sells 1, now long 1 → CLOSED_LONG (not OPENED_SHORT)
      const close = mapValidFill(
        baseTrade({
          trade_id: 2,
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false, // viewer (asker) is taker
          size: '1',
          taker_position_size_before: '1',
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(close.classification).toBe(FillClassification.CLOSED_LONG)
    })

    it('classifies the second fill in an OPEN→OVERSELL sequence as SWITCHED_SHORT', () => {
      const switchSell = mapValidFill(
        baseTrade({
          trade_id: 2,
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '2', // sells 2 while long 1
          taker_position_size_before: '1',
          maker_position_size_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(switchSell.classification).toBe(FillClassification.SWITCHED_SHORT)
    })
  })

  describe('liquidity role from derived isMaker', () => {
    it.each([
      // viewer on bid + is_maker_ask=false → viewer is maker
      [false, LiquidityRole.MAKER],
      // viewer on bid + is_maker_ask=true → viewer is taker
      [true, LiquidityRole.TAKER],
    ])('viewer on bid with is_maker_ask: %s → liquidity: %s', (is_maker_ask, expected) => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.liquidity).toBe(expected)
    })
  })

  describe('orderId selects bid_id_str / ask_id_str by viewer side', () => {
    it('buyer path: viewer on bid → orderId from bid_id_str', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          bid_id: UNSAFE_ORDER_ID_PARSED,
          bid_id_str: UNSAFE_ORDER_ID,
          ask_id_str: '99',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.orderId).toBe(UNSAFE_ORDER_ID)
    })

    it('seller path: viewer on ask → orderId from ask_id_str', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          ask_id: UNSAFE_ORDER_ID_PARSED,
          ask_id_str: UNSAFE_ORDER_ID,
          bid_id_str: '42',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.orderId).toBe(UNSAFE_ORDER_ID)
    })
  })

  describe('explorerLink', () => {
    it('links the L2 tx hash to the Lighter explorer', () => {
      const fill = mapValidFill(
        baseTrade({ tx_hash: '0000abcd' }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.explorerLink).toBe(
        'https://app.lighter.xyz/explorer/logs/0000abcd'
      )
    })

    it('omits the link when the tx hash is empty', () => {
      const fill = mapValidFill(
        baseTrade({ tx_hash: '' }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.explorerLink).toBeUndefined()
    })

    it('omits the link when Lighter reports a placeholder tx hash', () => {
      const fill = mapValidFill(
        baseTrade({ tx_hash: PLACEHOLDER_TX_HASH }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.explorerLink).toBeUndefined()
    })

    it('links a settled 40-byte tx hash to the Lighter explorer', () => {
      const fill = mapValidFill(
        baseTrade({ tx_hash: SETTLED_TX_HASH }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.explorerLink).toBe(
        `https://app.lighter.xyz/explorer/logs/${SETTLED_TX_HASH}`
      )
    })
  })

  describe('optional fee fields', () => {
    it('returns undefined fee when the taker tick is absent on a taker fill', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true, // viewer is taker
          taker_fee: undefined,
          maker_fee: MAKER_TICK,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toBeUndefined()
    })

    it('returns undefined fee when the maker tick is absent on a maker fill', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: false, // viewer is maker
          maker_fee: undefined,
          taker_fee: TAKER_TICK,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.liquidity).toBe(LiquidityRole.MAKER)
      expect(fill.fee).toBeUndefined()
    })

    it("reads the fee asset from the market's quote asset", () => {
      const fill = mapValidFill(baseTrade(), ACCOUNT_INDEX, {
        ...MARKET,
        quoteAsset: { ...MARKET.quoteAsset, displaySymbol: 'USDT' },
      })
      expect(fill.fee).toEqual({ amount: MAKER_AMOUNT, asset: 'USDT' })
    })
  })

  // Live /api/v1/recentTrades rows put the pre-trade initial margin fraction on
  // both counterparties as an integer percent times 100: 500 = 5.00% = 20x,
  // 200 = 2.00% = 50x, matching the market's own
  // default/min_initial_margin_fraction integers.
  describe('leverage from the pre-trade initial margin fraction', () => {
    it("reads the maker fraction on a maker fill and ignores the taker's", () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: false, // viewer is maker
          maker_initial_margin_fraction_before: 500,
          taker_initial_margin_fraction_before: 200,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.liquidity).toBe(LiquidityRole.MAKER)
      expect(fill.leverage).toBe('20')
    })

    it("reads the taker fraction on a taker fill and ignores the maker's", () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true, // viewer is taker
          maker_initial_margin_fraction_before: 500,
          taker_initial_margin_fraction_before: 200,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.liquidity).toBe(LiquidityRole.TAKER)
      expect(fill.leverage).toBe('50')
    })

    it('reports a fractional multiple when the reciprocal does not divide', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: false,
          maker_initial_margin_fraction_before: 300,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.leverage).toBe('33.33')
    })

    it('leaves leverage unset on older rows missing the fraction', () => {
      expect(
        mapValidFill(baseTrade(), ACCOUNT_INDEX, MARKET).leverage
      ).toBeUndefined()
    })

    it.each([
      0, -100,
    ])('leaves leverage unset when the venue reports the fraction %i', (fraction) => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: false,
          maker_initial_margin_fraction_before: fraction,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.leverage).toBeUndefined()
    })
  })

  describe('fee amount derived from the fee-rate tick', () => {
    // The tick is a rate, not an amount: the same tick on twice the notional
    // charges twice the fee.
    it('doubles the fee when the notional doubles at a fixed tick', () => {
      const fill = mapValidFill(
        baseTrade({ usd_amount: '4000' }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toEqual({ amount: '0.16', asset: 'USDC' })
    })

    // Verbatim row from /api/v1/recentTrades, market 1 (BTC): a 100.071936
    // USDC notional carrying a 28-tick maker rate and a 50-tick taker rate.
    const liveRow = {
      market_id: 1,
      size: '0.00127',
      price: '78796.8',
      usd_amount: '100.071936',
      maker_fee: 28,
      taker_fee: 50,
    } satisfies Partial<LtTrade>

    it('scales the maker tick by the notional on a live trade row', () => {
      const fill = mapValidFill(
        baseTrade({ ...liveRow, is_maker_ask: false }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.liquidity).toBe(LiquidityRole.MAKER)
      expect(fill.fee).toEqual({ amount: '0.002802014208', asset: 'USDC' })
    })

    it('scales the taker tick by the notional on a live trade row', () => {
      const fill = mapValidFill(
        baseTrade({ ...liveRow, is_maker_ask: true }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.liquidity).toBe(LiquidityRole.TAKER)
      expect(fill.fee).toEqual({ amount: '0.0050035968', asset: 'USDC' })
    })

    it('reports a zero fee for a zero tick on a maker fill', () => {
      const fill = mapValidFill(
        baseTrade({ maker_fee: 0 }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toEqual({ amount: '0', asset: 'USDC' })
    })

    it('reports a zero fee for a zero tick on a taker fill', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true, // viewer is taker
          taker_fee: 0,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.liquidity).toBe(LiquidityRole.TAKER)
      expect(fill.fee).toEqual({ amount: '0', asset: 'USDC' })
    })

    // A rate charges nothing on nothing. The mapper reports the arithmetic
    // product rather than dropping the fee, so a consumer never has to tell a
    // zero-notional row apart from a row that carries no tick at all.
    it('reports a zero fee for a zero notional at a non-zero tick', () => {
      const fill = mapValidFill(
        baseTrade({ usd_amount: '0', maker_fee: MAKER_TICK }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toEqual({ amount: '0', asset: 'USDC' })
    })

    // The product keeps the tick's sign, so a rebate tick reports a credit
    // instead of a charge. `Fee.amount` is a signed decimal string and the Ondo
    // mapper already emits a negative amount when a rebate exceeds the fee.
    it('reports a negative fee for a rebate tick', () => {
      const fill = mapValidFill(
        baseTrade({ maker_fee: -MAKER_TICK }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toEqual({ amount: `-${MAKER_AMOUNT}`, asset: 'USDC' })
    })
  })

  describe('a side that carries a second fee tick', () => {
    // Verbatim row from /api/v1/recentTrades, market 0 (ETH): a 24.593800 USDC
    // notional carrying a 40-tick maker rate and a 100-tick integrator maker
    // rate.
    const liveMakerRow = {
      market_id: 0,
      size: '0.0100',
      price: '2459.38',
      usd_amount: '24.593800',
      maker_fee: 40,
      integrator_maker_fee: 100,
      taker_fee: undefined,
      integrator_taker_fee: undefined,
      is_maker_ask: false,
    } satisfies Partial<LtTrade>

    // Verbatim row from /api/v1/recentTrades, market 1 (BTC): a 100.227384 USDC
    // notional carrying a 50-tick taker rate and a 150-tick integrator taker
    // rate.
    const liveTakerRow = {
      market_id: 1,
      size: '0.00127',
      price: '78919.2',
      usd_amount: '100.227384',
      taker_fee: 50,
      integrator_taker_fee: 150,
      maker_fee: undefined,
      integrator_maker_fee: undefined,
      is_maker_ask: true,
    } satisfies Partial<LtTrade>

    it('sums the maker tick and the integrator maker tick on a live trade row', () => {
      const fill = mapValidFill(baseTrade(liveMakerRow), ACCOUNT_INDEX, MARKET)
      expect(fill.liquidity).toBe(LiquidityRole.MAKER)
      expect(fill.fee).toEqual({ amount: '0.003443132', asset: 'USDC' })
      expect(fill.builderFee).toEqual({ amount: '0.00245938', asset: 'USDC' })
    })

    it('sums the taker tick and the integrator taker tick on a live trade row', () => {
      const fill = mapValidFill(baseTrade(liveTakerRow), ACCOUNT_INDEX, MARKET)
      expect(fill.liquidity).toBe(LiquidityRole.TAKER)
      expect(fill.fee).toEqual({ amount: '0.0200454768', asset: 'USDC' })
      expect(fill.builderFee).toEqual({ amount: '0.0150341076', asset: 'USDC' })
    })

    it('reports the side tick alone when the row carries no integrator tick', () => {
      const fill = mapValidFill(
        baseTrade({ ...liveMakerRow, integrator_maker_fee: undefined }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toEqual({ amount: '0.000983752', asset: 'USDC' })
      expect(fill.builderFee).toBeUndefined()
    })

    it('ignores the integrator tick of the other side', () => {
      const fill = mapValidFill(
        baseTrade({ ...liveMakerRow, integrator_taker_fee: 900 }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toEqual({ amount: '0.003443132', asset: 'USDC' })
      expect(fill.builderFee).toEqual({ amount: '0.00245938', asset: 'USDC' })
    })

    // An explicit zero side tick is present, so the fee guard passes and the
    // integrator tick alone sets the amount. Contrast the absent-tick case
    // below, which reports no fee at all.
    it('sums an explicit zero side tick with the integrator tick', () => {
      const fill = mapValidFill(
        baseTrade({ maker_fee: 0, integrator_maker_fee: 100 }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toEqual({ amount: '0.2', asset: 'USDC' })
      expect(fill.builderFee).toEqual({ amount: '0.2', asset: 'USDC' })
    })

    it('reports the builder fee, but not the total, when the venue tick is missing', () => {
      const fill = mapValidFill(
        baseTrade({ ...liveMakerRow, maker_fee: undefined }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.fee).toBeUndefined()
      expect(fill.builderFee).toEqual({ amount: '0.00245938', asset: 'USDC' })
    })
  })

  describe('realizedPnl derivation', () => {
    it('derives PnL when a long is closed (entry 40000, exit 50000)', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false, // viewer (asker) is taker
          size: '1',
          price: '50000',
          taker_position_size_before: '1',
          taker_entry_quote_before: '40000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe('10000')
    })

    it.each([
      ['a sub-micro', '1.0000001', '0.0000001'],
      ['a 1e21', '1000000000000000000001', '1000000000000000000000'],
    ])('spells %s realized PnL without an exponent', (_label, price, pnl) => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          price,
          taker_position_size_before: '1',
          taker_entry_quote_before: '1',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe(pnl)
      expect(isDecimalString(fill.realizedPnl)).toBe(true)
    })

    it('derives PnL when a short is closed (entry 50000, exit 40000)', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true, // viewer (bidder) is taker
          size: '1',
          price: '40000',
          taker_position_size_before: '-1',
          taker_entry_quote_before: '50000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe('10000')
    })

    it('realizes only the closed portion when a sell flips a long short', () => {
      // Long 1 @ 40000, sell 2 @ 50000 → only the 1 closed unit realizes PnL.
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '2',
          price: '50000',
          taker_position_size_before: '1',
          taker_entry_quote_before: '40000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe('10000')
    })

    it('partially reduces a long, scaling avg entry by the closed size', () => {
      // Long 2 with entry quote 80000 (avg 40000), sell 1 @ 50000 → 10000.
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          price: '50000',
          taker_position_size_before: '2',
          taker_entry_quote_before: '80000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe('10000')
    })

    it('reads the maker entry quote when the viewer is the maker', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: true, // viewer (asker) is maker
          size: '1',
          price: '50000',
          maker_position_size_before: '1',
          maker_entry_quote_before: '40000',
          taker_position_size_before: '0',
          taker_entry_quote_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe('10000')
    })

    it('leaves realizedPnl unset when opening a position', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          size: '1',
          price: '50000',
          taker_position_size_before: '0',
          taker_entry_quote_before: '0',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBeUndefined()
    })

    it('leaves realizedPnl unset when increasing an existing long', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          size: '1',
          price: '50000',
          taker_position_size_before: '1',
          taker_entry_quote_before: '40000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBeUndefined()
    })

    it('leaves realizedPnl unset on older rows missing the entry quote', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          price: '50000',
          taker_position_size_before: '1',
          // taker_entry_quote_before intentionally absent
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBeUndefined()
    })

    it('reports null (not a value) when a close realizes exactly zero', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          price: '40000',
          taker_position_size_before: '1',
          taker_entry_quote_before: '40000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBeNull()
    })
  })

  describe('venue realized PnL', () => {
    // The viewer sells as the taker out of a long 1 @ 40000 at 50000.
    const closingAsk = {
      ask_account_id: ACCOUNT_INDEX,
      bid_account_id: 0,
      is_maker_ask: false,
      size: '1',
      price: '50000',
      taker_position_size_before: '1',
      taker_entry_quote_before: '40000',
    } satisfies Partial<LtTrade>

    it('uses ask_account_pnl for the ask side instead of the derived PnL', () => {
      const fill = mapValidFill(
        baseTrade({ ...closingAsk, ask_account_pnl: '9990.5' }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe('9990.5')
    })

    it('uses bid_account_pnl for the bid side', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          size: '1',
          price: '40000',
          taker_position_size_before: '-1',
          taker_entry_quote_before: '50000',
          bid_account_pnl: '9990.5',
          ask_account_pnl: '-1',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe('9990.5')
    })

    it('derives the PnL when the row carries only the other side', () => {
      const fill = mapValidFill(
        baseTrade({ ...closingAsk, bid_account_pnl: '123' }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBe('10000')
    })

    it('maps a zero venue PnL to null', () => {
      const fill = mapValidFill(
        baseTrade({ ...closingAsk, ask_account_pnl: '0.000000' }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.realizedPnl).toBeNull()
    })
  })

  describe('closed size, entry price and return on equity', () => {
    it('calculates the fields of a full close of a long at the fill leverage', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          price: '50000',
          taker_position_size_before: '1',
          taker_entry_quote_before: '40000',
          taker_initial_margin_fraction_before: 500,
          ask_account_pnl: '9990',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill).toMatchObject({
        leverage: '20',
        realizedPnl: '9990',
        closedSize: '1',
        entryPrice: '40000',
        returnOnEquity: '499.5',
      })
    })

    it('calculates the fields of a partial close of a short', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          size: '1',
          price: '40000',
          taker_position_size_before: '-2',
          taker_entry_quote_before: '-100000',
          taker_initial_margin_fraction_before: 1000,
          bid_account_pnl: '10000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill).toMatchObject({
        closedSize: '1',
        entryPrice: '50000',
        returnOnEquity: '200',
      })
    })

    it('uses only the closed part of a flip', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '2',
          price: '50000',
          taker_position_size_before: '1',
          taker_entry_quote_before: '40000',
          taker_initial_margin_fraction_before: 500,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill).toMatchObject({
        realizedPnl: '10000',
        closedSize: '1',
        entryPrice: '40000',
        returnOnEquity: '500',
      })
    })

    it('calculates the entry price from the venue PnL when the row has no entry quote', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          price: '50000',
          taker_position_size_before: '1',
          taker_initial_margin_fraction_before: 500,
          ask_account_pnl: '10000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill).toMatchObject({
        entryPrice: '40000',
        returnOnEquity: '500',
      })
    })

    it('gives no ROE when the row has no initial margin fraction', () => {
      const fill = mapValidFill(
        baseTrade({
          ask_account_id: ACCOUNT_INDEX,
          bid_account_id: 0,
          is_maker_ask: false,
          size: '1',
          price: '50000',
          taker_position_size_before: '1',
          taker_entry_quote_before: '40000',
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill).toMatchObject({ closedSize: '1', entryPrice: '40000' })
      expect(fill).not.toHaveProperty('returnOnEquity')
    })

    it('gives none of the fields for an opening fill', () => {
      const fill = mapValidFill(
        baseTrade({
          bid_account_id: ACCOUNT_INDEX,
          ask_account_id: 0,
          is_maker_ask: true,
          taker_position_size_before: '0',
          taker_entry_quote_before: '0',
          taker_initial_margin_fraction_before: 500,
        }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill).not.toHaveProperty('closedSize')
      expect(fill).not.toHaveProperty('entryPrice')
      expect(fill).not.toHaveProperty('returnOnEquity')
    })
  })

  // Lighter marks both `*_position_size_before` keys `omitempty` on the Trade
  // object, so the counterparty that was flat before the trade drops its key.
  // The base fixture puts the viewer on the maker side; `is_maker_ask` flips it.
  describe('omitted position-size-before snapshot', () => {
    it.each([
      ['maker_position_size_before' as const, false, LiquidityRole.MAKER],
      ['taker_position_size_before' as const, true, LiquidityRole.TAKER],
    ])('reads %s as flat when the row omits it', (key, isMakerAsk, role) => {
      const { [key]: _absent, ...trade } = baseTrade({
        is_maker_ask: isMakerAsk,
      })

      const fill = mapValidFill(trade, ACCOUNT_INDEX, MARKET)

      expect(fill.liquidity).toBe(role)
      expect(fill.startPosition).toBe('0')
      expect(fill.classification).toBe(FillClassification.OPENED_LONG)
    })

    // The viewer's own snapshot decides; the counterparty's absent key must not
    // leak into the classification.
    it('ignores the counterparty key when only that key is absent', () => {
      const { taker_position_size_before, ...trade } = baseTrade({
        is_maker_ask: false,
        maker_position_size_before: '2',
      })

      const fill = mapValidFill(trade, ACCOUNT_INDEX, MARKET)

      expect(fill.startPosition).toBe('2')
      expect(fill.classification).toBe(FillClassification.INCREASED_LONG)
    })
  })

  it.each([
    ['size', { size: '10oops' }, '10oops'],
    ['price', { price: 'NaN' }, 'NaN'],
  ] satisfies [
    'size' | 'price',
    Partial<LtTrade>,
    string,
  ][])('keeps a trade with an invalid %s and shows the venue string', (field, overrides, venueValue) => {
    const fill = mapValidFill(baseTrade(overrides), ACCOUNT_INDEX, MARKET)
    expect(fill[field]).toBe(venueValue)
  })

  it('skips a trade with an invalid timestamp and warns once', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    expect(
      mapFill(baseTrade({ timestamp: Number.NaN }), ACCOUNT_INDEX, MARKET)
    ).toBeUndefined()
    expect(warn).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("skipping fill row on market '1': `timestamp`")
    )
    warn.mockRestore()
  })

  // The viewer is the maker buyer in the base fixture, so a short snapshot makes
  // the fill reducing and every input reaches the realized PnL math.
  describe('malformed decimal inputs', () => {
    const reducingFill: Partial<LtTrade> = {
      maker_position_size_before: '-2',
      maker_entry_quote_before: '80000',
    }

    it.each([
      [
        'maker_position_size_before',
        { maker_position_size_before: '10oops', maker_entry_quote_before: '1' },
      ],
      [
        'taker_position_size_before',
        {
          is_maker_ask: true,
          taker_position_size_before: '10oops',
          taker_entry_quote_before: '1',
        },
      ],
      [
        'maker_entry_quote_before',
        { ...reducingFill, maker_entry_quote_before: 'abc' },
      ],
    ] satisfies [
      string,
      Partial<LtTrade>,
    ][])('maps the trade without realizedPnl when %s is malformed', (_field, overrides) => {
      const fill = mapValidFill(baseTrade(overrides), ACCOUNT_INDEX, MARKET)
      expect(fill.id).toBe(baseTrade().trade_id.toString())
      expect(fill.realizedPnl).toBeUndefined()
    })

    it('maps the trade without a fee when usd_amount is malformed', () => {
      const fill = mapValidFill(
        baseTrade({ usd_amount: '2,000' }),
        ACCOUNT_INDEX,
        MARKET
      )
      expect(fill.id).toBe(baseTrade().trade_id.toString())
      expect(fill.fee).toBeUndefined()
    })

    it('derives realized PnL when every input is a decimal string', () => {
      expect(
        mapValidFill(baseTrade(reducingFill), ACCOUNT_INDEX, MARKET).realizedPnl
      ).toBeDefined()
    })
  })
})

const LLP_ACCOUNT_INDEX = 281474976710654

// Live mainnet `/api/v1/trades` rows. The liquidation engine trades as the
// taker for the liquidated account.
const MAINNET_LIQUIDATION: LtTrade = {
  trade_id: 36914789863,
  trade_id_str: '36914789863',
  tx_hash:
    '00000020b50552fb000001a183ae3a40000000000000000000000000000000000000000000000000',
  type: 'liquidation',
  market_id: 90,
  size: '0.003',
  price: '1297.829',
  usd_amount: '3.893487',
  ask_id: 25614223700955116,
  // `JSON.parse` rounds the venue 25895697045416278; the `_str` twin is exact.
  bid_id: 25895697045416280,
  ask_id_str: '25614223700955116',
  bid_id_str: '25895697045416278',
  ask_client_id_str: '74791190471254',
  bid_client_id_str: '0',
  ask_account_id: 281474976499586,
  bid_account_id: 281474976587073,
  is_maker_ask: true,
  block_height: 367947777,
  timestamp: 1793210595904,
  taker_fee: 10000,
  maker_fee: 28,
  transaction_time: 1793210595916152,
  taker_position_size_before: '-0.003',
  maker_position_size_before: '2.315',
  taker_entry_quote_before: '3.818055',
  maker_entry_quote_before: '2987.553574',
  taker_initial_margin_fraction_before: 500,
  maker_initial_margin_fraction_before: 500,
  ask_order_version: 0,
  bid_order_version: 0,
}

// Live `/api/v1/trades?type=deleverage` rows. Lighter reports a zero `price`
// on a deleverage row; `usd_amount` carries the execution notional.
const MAINNET_DELEVERAGE: LtTrade = {
  trade_id: 36907412776,
  trade_id_str: '36907412776',
  tx_hash:
    '00000020b3ee1c24000001a18376f25a000000000000000000000000000000000000000000000000',
  type: 'deleverage',
  market_id: 182,
  size: '445.00',
  price: '0.0000',
  usd_amount: '1315.774894',
  ask_id: 0,
  bid_id: 0,
  ask_id_str: '0',
  bid_id_str: '0',
  ask_client_id_str: '0',
  bid_client_id_str: '0',
  ask_account_id: LLP_ACCOUNT_INDEX,
  bid_account_id: 742436,
  is_maker_ask: true,
  block_height: 367909102,
  timestamp: 1793206973018,
  transaction_time: 1793206973026121,
  taker_position_size_before: '-445.00',
  maker_position_size_before: '1670.81',
  taker_entry_quote_before: '1315.776612',
  maker_entry_quote_before: '5385.265222',
  taker_initial_margin_fraction_before: 1000,
  maker_initial_margin_fraction_before: 1000,
  ask_order_version: 0,
  bid_order_version: 0,
}

// Live Robinhood chain `/api/v1/trades` rows.
const RH_LIQUIDATION: LtTrade = {
  trade_id: 2171400880,
  trade_id_str: '2171400880',
  tx_hash:
    '00000001ddf55957000001a183b9b830000000000000000000000000000000000000000000000000',
  type: 'liquidation',
  market_id: 18,
  size: '26.6954',
  price: '143.62',
  usd_amount: '3833.993348',
  ask_id: 5348024626235326,
  bid_id: 5629499459459710,
  ask_id_str: '5348024626235326',
  bid_id_str: '5629499459459710',
  ask_client_id_str: '0',
  bid_client_id_str: '921',
  ask_account_id: 31476,
  bid_account_id: 6611,
  is_maker_ask: false,
  block_height: 47634479,
  timestamp: 1793211349040,
  taker_fee: 10000,
  maker_fee: 84,
  transaction_time: 1793211349044435,
  taker_position_size_before: '26.6954',
  maker_position_size_before: '20.5673',
  taker_entry_quote_before: '4158.904707',
  maker_entry_quote_before: '2956.473917',
  taker_initial_margin_fraction_before: 500,
  maker_initial_margin_fraction_before: 500,
  ask_order_version: 0,
  bid_order_version: 0,
}
const RH_DELEVERAGE: LtTrade = {
  trade_id: 2016301647,
  trade_id_str: '2016301647',
  tx_hash:
    '00000001c165cfdb000001a16afaeeb8000000000000000000000000000000000000000000000000',
  type: 'deleverage',
  market_id: 45,
  size: '3935.5',
  price: '0.00000',
  usd_amount: '214.494313',
  ask_id: 0,
  bid_id: 0,
  ask_id_str: '0',
  bid_id_str: '0',
  ask_client_id_str: '0',
  bid_client_id_str: '0',
  ask_account_id: 3366,
  bid_account_id: LLP_ACCOUNT_INDEX,
  is_maker_ask: false,
  block_height: 45012294,
  timestamp: 1792796192440,
  transaction_time: 1792796192448617,
  taker_position_size_before: '3935.5',
  maker_position_size_before: '-430775.7',
  taker_entry_quote_before: '427.700017',
  maker_entry_quote_before: '34081.349005',
  taker_initial_margin_fraction_before: 5000,
  maker_initial_margin_fraction_before: 5000,
  ask_order_version: 0,
  bid_order_version: 0,
}

// usd_amount / size, at 40 places half-up.
const MAINNET_DELEVERAGE_PRICE = '2.9567975146067415730337078651685393258427'
const RH_DELEVERAGE_PRICE = '0.0545024299326642103925803582772201753272'

describe('mapFill (Lighter) deleverage price', () => {
  it.each([
    ['mainnet taker', MAINNET_DELEVERAGE, 742436, MAINNET_DELEVERAGE_PRICE],
    [
      'mainnet maker',
      MAINNET_DELEVERAGE,
      LLP_ACCOUNT_INDEX,
      MAINNET_DELEVERAGE_PRICE,
    ],
    ['Robinhood chain taker', RH_DELEVERAGE, 3366, RH_DELEVERAGE_PRICE],
    [
      'Robinhood chain maker',
      RH_DELEVERAGE,
      LLP_ACCOUNT_INDEX,
      RH_DELEVERAGE_PRICE,
    ],
  ] as const)('prices the %s fill at usd_amount / size', (_label, trade, accountIndex, price) => {
    expect(mapValidFill(trade, accountIndex, MARKET).price).toBe(price)
  })

  it.each([
    // Short 445 with entry quote 1315.776612, bought back for 1315.774894.
    [
      'mainnet',
      MAINNET_DELEVERAGE,
      742436,
      '0.0017180000000000000000000000000000000165',
    ],
    // Long 3935.5 with entry quote 427.700017, sold for 214.494313.
    [
      'Robinhood chain',
      RH_DELEVERAGE,
      3366,
      '-213.2057039999999999999999999999999999997841',
    ],
  ] as const)('realizes the %s taker PnL against the execution price', (_label, trade, accountIndex, pnl) => {
    expect(mapValidFill(trade, accountIndex, MARKET).realizedPnl).toBe(pnl)
  })

  it('keeps a non-zero venue price on a deleverage row', () => {
    const fill = mapValidFill(
      baseTrade({ type: 'deleverage', price: '1999.5' }),
      ACCOUNT_INDEX,
      MARKET
    )
    expect(fill.price).toBe('1999.5')
  })

  it('shows the venue price when usd_amount is malformed', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const fill = mapValidFill(
      { ...MAINNET_DELEVERAGE, usd_amount: '1,315.774894' },
      742436,
      MARKET
    )
    expect(fill.price).toBe('0.0000')
    warn.mockRestore()
  })
})

describe('mapFill (Lighter) liquidation', () => {
  it.each([
    [
      'mainnet partial liquidation',
      MAINNET_LIQUIDATION,
      281474976587073,
      LiquidationMethod.MARKET,
      '1297.829',
      FillClassification.CLOSED_SHORT,
    ],
    [
      'mainnet deleverage',
      MAINNET_DELEVERAGE,
      742436,
      LiquidationMethod.DELEVERAGE,
      MAINNET_DELEVERAGE_PRICE,
      FillClassification.CLOSED_SHORT,
    ],
    [
      'Robinhood chain partial liquidation',
      RH_LIQUIDATION,
      31476,
      LiquidationMethod.MARKET,
      '143.62',
      FillClassification.CLOSED_LONG,
    ],
    [
      'Robinhood chain deleverage',
      RH_DELEVERAGE,
      3366,
      LiquidationMethod.DELEVERAGE,
      RH_DELEVERAGE_PRICE,
      FillClassification.CLOSED_LONG,
    ],
  ] as const)('marks the liquidated taker of a %s', (_label, trade, accountIndex, method, price, classification) => {
    const fill = mapValidFill(trade, accountIndex, MARKET)
    expect(fill.liquidation).toEqual({ method })
    expect(fill.liquidity).toBe(LiquidityRole.TAKER)
    expect(fill.price).toBe(price)
    expect(fill.classification).toBe(classification)
  })

  it.each([
    ['mainnet partial liquidation', MAINNET_LIQUIDATION, 281474976499586],
    ['mainnet deleverage', MAINNET_DELEVERAGE, LLP_ACCOUNT_INDEX],
    ['Robinhood chain partial liquidation', RH_LIQUIDATION, 6611],
    ['Robinhood chain deleverage', RH_DELEVERAGE, LLP_ACCOUNT_INDEX],
  ] as const)('does not mark the maker counterparty of a %s', (_label, trade, accountIndex) => {
    const fill = mapValidFill(trade, accountIndex, MARKET)
    expect(fill.liquidity).toBe(LiquidityRole.MAKER)
    expect(fill).not.toHaveProperty('liquidation')
  })

  it.each([
    ['trade', LiquidityRole.TAKER, true],
    ['trade', LiquidityRole.MAKER, false],
    ['market-settlement', LiquidityRole.TAKER, true],
  ] as const)('maps an ordinary %s %s fill without a liquidation marker', (type, liquidity, isMakerAsk) => {
    const fill = mapValidFill(
      baseTrade({ type, is_maker_ask: isMakerAsk }),
      ACCOUNT_INDEX,
      MARKET
    )
    expect(fill.liquidity).toBe(liquidity)
    expect(fill).not.toHaveProperty('liquidation')
  })
})
