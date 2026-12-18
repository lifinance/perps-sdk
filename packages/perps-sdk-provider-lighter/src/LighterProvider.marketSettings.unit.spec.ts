import { PerpsClient, PerpsError } from '@lifi/perps-sdk'
import { MarginMode, PerpsErrorCode } from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ACCOUNT_PAYLOAD,
  ADDRESS,
  APIKEYS_EMPTY,
  ASSETS_RESPONSE,
  fetchMock,
  MARKETS_CONTEXT_RESPONSE,
  MARKETS_RESPONSE,
  PROVIDERS_RESPONSE,
  recorded,
  respond,
  STUB_CLIENT,
} from '../test/LighterProviderFixtures.js'
import { LIGHTER_PROVIDER_KEY } from './constants.js'
import {
  type LighterPerpsProvider,
  lighterProvider,
  lighterRhProvider,
} from './LighterProvider.js'
import {
  LT_MARGIN_MODE_CROSS,
  LT_MARGIN_MODE_ISOLATED,
  type LtAccountPosition,
} from './types/index.js'
import { mapPosition } from './utils/mapPosition.js'

describe('LighterProvider — order formatting and liquidation surface', () => {
  const btcMarket = {
    ...MARKETS_RESPONSE.markets[0],
    priceDecimals: 1,
    maintenanceMarginRate: '0.012',
  }

  it('snaps prices and sizes against the Lighter decimal budgets', () => {
    const provider = lighterProvider()
    expect(provider.snapOrderPrice(btcMarket, '50000.25')).toBe('50000.3')
    expect(provider.snapOrderSize(btcMarket, '0.123456')).toBe('0.1234')
  })

  it('estimates liquidation from the market maintenanceMarginRate', () => {
    const provider = lighterProvider()
    // entry * (1 - 1/leverage) / (1 - mmr) = 50000 * 0.9 / 0.988
    const liq = provider.estimateLiquidationPrice(btcMarket, {
      entryPrice: '50000',
      leverage: '10',
      isLong: true,
      marginMode: MarginMode.ISOLATED,
    })
    expect(liq).toBe('45546.5587044534412955465587044534412955465587')
  })

  describe('with an open position', () => {
    const row = (overrides: Partial<LtAccountPosition>): LtAccountPosition => ({
      market_id: 1,
      symbol: 'BTC',
      initial_margin_fraction: '10.00',
      open_order_count: 0,
      pending_order_count: 0,
      position_tied_order_count: 0,
      sign: 1,
      position: '1.00000',
      avg_entry_price: '90000.0',
      position_value: '100000.000000',
      unrealized_pnl: '10000.000000',
      realized_pnl: '0.000000',
      liquidation_price: '81970.0',
      total_funding_paid_out: '0',
      margin_mode: LT_MARGIN_MODE_ISOLATED,
      allocated_margin: '9000.000000',
      total_discount: '0',
      ...overrides,
    })
    const estimate = (position: LtAccountPosition, isLong = true) =>
      lighterProvider().estimateLiquidationPrice(btcMarket, {
        entryPrice: '100000',
        leverage: '10',
        isLong,
        marginMode: MarginMode.ISOLATED,
        size: '1',
        position: mapPosition(position, btcMarket),
      })

    it('blends an isolated add with allocated_margin as the collateral', () => {
      // allocated_margin excludes the unrealized PnL
      // equity at 100000 = 9000 + 1 × (100000 − 90000) + 100000 ÷ 10 = 29000
      // margin available = 29000 − 0.012 × 2 × 100000 = 26600, per unit 13300
      // liq = 100000 − 13300 / 0.988
      expect(estimate(row({}))).toBe(
        '86538.4615384615384615384615384615384615384615'
      )
    })
  })
})

describe('LighterProvider — getAvailableToTrade', () => {
  const SPOT_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: '2048',
    categoryId: 'spot',
    positionMarginAdjustment: undefined,
  }
  const BTC_POSITION_ROW = {
    market_id: 0,
    symbol: 'BTC',
    initial_margin_fraction: '10.00',
    open_order_count: 0,
    pending_order_count: 0,
    position_tied_order_count: 0,
    sign: 1,
    position: '0.02',
    avg_entry_price: '50000',
    position_value: '1000',
    unrealized_pnl: '0',
    realized_pnl: '0',
    liquidation_price: '0',
    total_funding_paid_out: '0',
    margin_mode: LT_MARGIN_MODE_ISOLATED,
    allocated_margin: '100',
    total_discount: '0',
  }
  const accountWith = (
    crossFreeCollateral: string,
    position: Partial<typeof BTC_POSITION_ROW>
  ) => ({
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        cross_asset_value: crossFreeCollateral,
        cross_initial_margin_requirement: '0',
        positions: [{ ...BTC_POSITION_ROW, ...position }],
      },
    ],
  })

  let accountPayload: unknown

  beforeEach(() => {
    accountPayload = accountWith('5', {})
    fetchMock.mockImplementation(
      async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u.includes('backend.test/v1/perps/marketsContext')) {
          return respond(MARKETS_CONTEXT_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond({
            markets: [
              ...MARKETS_RESPONSE.markets,
              {
                ...MARKETS_RESPONSE.markets[0],
                id: '1',
                baseAsset: {
                  ...MARKETS_RESPONSE.markets[0].baseAsset,
                  id: '1',
                  displaySymbol: 'ETH',
                },
              },
              SPOT_MARKET,
            ],
          })
        }
        if (u.includes('backend.test/v1/perps/assets')) {
          return respond(ASSETS_RESPONSE)
        }
        if (u.includes('backend.test/v1/perps/providers')) {
          return respond(PROVIDERS_RESPONSE)
        }
        recorded.push({ url: u, init })
        if (u.includes('/api/v1/account?')) {
          return respond(accountPayload)
        }
        if (u.includes('/api/v1/apikeys')) {
          return respond(APIKEYS_EMPTY)
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      }
    )
  })

  const availableToTradeOn = (
    marketId: string,
    provider: LighterPerpsProvider = lighterProvider()
  ) => {
    provider.bind(STUB_CLIENT)
    return provider.getAvailableToTrade?.({ address: ADDRESS, marketId })
  }

  it('adds the released margin and IMR to the side that closes the position', async () => {
    await expect(availableToTradeOn('0')).resolves.toEqual({
      providerId: 'lighter',
      marketId: '0',
      asset: MARKETS_RESPONSE.markets[0].quoteAsset,
      buy: '5',
      sell: '205',
    })
  })

  it('releases only the equity of an isolated position below its IMR', async () => {
    accountPayload = accountWith('5', { unrealized_pnl: '-20' })
    await expect(availableToTradeOn('0')).resolves.toMatchObject({
      buy: '5',
      sell: '185',
    })
  })

  it('adds the cross margin and IMR to the buy side of a cross short', async () => {
    accountPayload = accountWith('40', {
      sign: -1,
      margin_mode: LT_MARGIN_MODE_CROSS,
      allocated_margin: '0',
      position_value: '2000',
      initial_margin_fraction: '5.00',
      unrealized_pnl: '-30',
    })
    await expect(availableToTradeOn('0')).resolves.toMatchObject({
      buy: '240',
      sell: '40',
    })
  })

  it.each([
    { equity: '50', buy: '0', sell: '100', availableMargin: '0' },
    { equity: '200', buy: '0', sell: '200', availableMargin: '0' },
    { equity: '240', buy: '40', sell: '240', availableMargin: '40' },
  ])('preserves signed cross free collateral for equity $equity while keeping summary nonnegative', async ({
    equity,
    buy,
    sell,
    availableMargin,
  }) => {
    const crossPosition = {
      ...BTC_POSITION_ROW,
      margin_mode: LT_MARGIN_MODE_CROSS,
      allocated_margin: '0',
    }
    accountPayload = {
      ...ACCOUNT_PAYLOAD,
      accounts: [
        {
          ...ACCOUNT_PAYLOAD.accounts[0],
          collateral: equity,
          total_asset_value: equity,
          cross_asset_value: equity,
          cross_initial_margin_requirement: '200',
          positions: [
            crossPosition,
            {
              ...crossPosition,
              market_id: 1,
              symbol: 'ETH',
              position: '0.5',
              avg_entry_price: '2000',
            },
          ],
        },
      ],
    }
    const provider = lighterProvider()

    await expect(availableToTradeOn('0', provider)).resolves.toMatchObject({
      buy,
      sell,
    })
    const account = await provider.getAccount({ address: ADDRESS })
    expect(
      provider.getAccountSummary(account, account.positions)
    ).toMatchObject({ availableMargin })
  })

  it('answers on the Robinhood-chain deployment', async () => {
    await expect(
      availableToTradeOn('0', lighterRhProvider())
    ).resolves.toMatchObject({ buy: '5', sell: '205' })
  })

  it('answers PerpsClient.getAvailableToTrade instead of the account fallback', async () => {
    const client = new PerpsClient({
      integrator: 'test-app',
      apiKey: 'test-key',
      apiUrl: STUB_CLIENT.config.apiUrl,
      providers: [lighterProvider()],
    })

    await expect(
      client.getAvailableToTrade({
        provider: LIGHTER_PROVIDER_KEY,
        address: ADDRESS,
        marketId: '0',
      })
    ).resolves.toMatchObject({ buy: '5', sell: '205' })
  })

  it('resolves undefined for a spot market without reading the account', async () => {
    await expect(availableToTradeOn('2048')).resolves.toBeUndefined()
    expect(recorded).toHaveLength(0)
  })

  it('throws MarketNotFound for an unknown market without reading the account', async () => {
    await expect(availableToTradeOn('999')).rejects.toMatchObject({
      code: PerpsErrorCode.MarketNotFound,
    })
    expect(recorded).toHaveLength(0)
  })
})

describe('LighterProvider — getMarketSettings', () => {
  // Live capture of an isolated BTC position row: IMF 50% ⇒ 2x leverage.
  const ACCOUNT_WITH_ISOLATED_ROW = {
    ...ACCOUNT_PAYLOAD,
    accounts: [
      {
        ...ACCOUNT_PAYLOAD.accounts[0],
        positions: [
          {
            market_id: 0,
            symbol: 'BTC',
            initial_margin_fraction: '50.00',
            open_order_count: 0,
            pending_order_count: 0,
            position_tied_order_count: 0,
            sign: 1,
            position: '0.00019',
            avg_entry_price: '61856.6',
            position_value: '12.352603',
            unrealized_pnl: '-0.006954',
            realized_pnl: '0.000000',
            liquidation_price: '39131.4',
            total_funding_paid_out: '0.000000',
            margin_mode: 1,
            margin_set_flag: 1,
            allocated_margin: '10.179731',
            total_discount: '0.000000',
          },
        ],
      },
    ],
  }

  // Cross BTC row captured 2026-09-30 from live
  // `GET https://mainnet.zklighter.elliot.ai/api/v1/account?by=index&value=7684`:
  // the percent IMF string `2.00` ⇒ 50x.
  const LIVE_CROSS_BTC_ROW = {
    market_id: 1,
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

  // Live Lighter BTC default IMF is 500 basis points, so the backend market
  // carries a default leverage of 20.
  const BTC_MARKET = {
    ...MARKETS_RESPONSE.markets[0],
    id: '1',
    defaultLeverage: 20,
  }

  const withPositions = (positions: unknown[]) => ({
    ...ACCOUNT_WITH_ISOLATED_ROW,
    accounts: [{ ...ACCOUNT_WITH_ISOLATED_ROW.accounts[0], positions }],
  })

  let accountResponse: () => Response
  let backendMarkets: unknown[]
  let requestedUrls: string[]

  beforeEach(() => {
    accountResponse = () => respond(ACCOUNT_WITH_ISOLATED_ROW)
    backendMarkets = [...MARKETS_RESPONSE.markets, BTC_MARKET]
    requestedUrls = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL) => {
        const u = String(url)
        requestedUrls.push(u)
        if (u.includes('backend.test/v1/perps/markets')) {
          return respond({ markets: backendMarkets })
        }
        if (u.includes('/api/v1/account?')) {
          return accountResponse()
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const settingsFor = (marketId: string, categoryId = 'lighter') => {
    const provider = lighterProvider()
    provider.bind(STUB_CLIENT)
    return provider.getMarketSettings({
      address: ADDRESS,
      market: { marketId, categoryId },
    })
  }

  const orderBookDetailsRequests = () =>
    requestedUrls.filter((u) => u.includes('/api/v1/orderBookDetails?'))

  it("reads the market's mode and leverage from the account position row", async () => {
    await expect(settingsFor('0')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '2',
      displayLeverage: '2',
      initialMarginFractionBps: '5000',
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('reads a cross row whose IMF is a percent string', async () => {
    accountResponse = () => respond(withPositions([LIVE_CROSS_BTC_ROW]))

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '50',
      displayLeverage: '50',
      initialMarginFractionBps: '200',
    })
  })

  it('rounds fractional venue leverage to one decimal place', async () => {
    accountResponse = () =>
      respond(
        withPositions([
          {
            ...ACCOUNT_WITH_ISOLATED_ROW.accounts[0].positions[0],
            initial_margin_fraction: '60',
          },
        ])
      )

    await expect(settingsFor('0')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '1.67',
      displayLeverage: '1.7',
      initialMarginFractionBps: '6000',
    })
  })

  it('distinguishes a stored setting from an identical market default', async () => {
    accountResponse = () =>
      respond(
        withPositions([
          { ...LIVE_CROSS_BTC_ROW, initial_margin_fraction: '5.00' },
        ])
      )

    await expect(settingsFor('1')).resolves.toStrictEqual({
      marginMode: MarginMode.CROSS,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
    })
  })

  it("resolves the backend market's default leverage with cross margin for a market without a row", async () => {
    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it.each([
    '0',
    '-1',
  ])('resolves the market default with cross margin for a row IMF of %s', async (imf) => {
    accountResponse = () =>
      respond(
        withPositions([
          {
            ...LIVE_CROSS_BTC_ROW,
            margin_mode: 1,
            initial_margin_fraction: imf,
          },
        ])
      )

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('resolves the market default with isolated margin on an isolated-only market without a row', async () => {
    backendMarkets = [{ ...BTC_MARKET, onlyIsolated: true }]

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it.each([
    '0',
    '-1',
  ])('resolves the isolated-only market default for a row IMF of %s', async (imf) => {
    backendMarkets = [{ ...BTC_MARKET, onlyIsolated: true }]
    accountResponse = () =>
      respond(
        withPositions([
          {
            ...LIVE_CROSS_BTC_ROW,
            margin_mode: 1,
            initial_margin_fraction: imf,
          },
        ])
      )

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it("reports the row's cross margin on an isolated-only market when the row IMF is positive", async () => {
    backendMarkets = [{ ...BTC_MARKET, onlyIsolated: true }]
    accountResponse = () => respond(withPositions([LIVE_CROSS_BTC_ROW]))

    await expect(settingsFor('1')).resolves.toMatchObject({
      marginMode: MarginMode.CROSS,
      leverage: '50',
    })
  })

  it('resolves the market default when the address has no Lighter account', async () => {
    accountResponse = () =>
      respond({ code: 21100, message: 'account not found' }, 400)

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.CROSS,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('resolves the market default with isolated margin on an isolated-only market when the address has no Lighter account', async () => {
    backendMarkets = [{ ...BTC_MARKET, onlyIsolated: true }]
    accountResponse = () =>
      respond({ code: 21100, message: 'account not found' }, 400)

    await expect(settingsFor('1')).resolves.toEqual({
      marginMode: MarginMode.ISOLATED,
      leverage: '20',
      displayLeverage: '20',
      initialMarginFractionBps: '500',
      isDefault: true,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('throws SDKError for an unparsable row IMF', async () => {
    accountResponse = () =>
      respond(
        withPositions([
          { ...LIVE_CROSS_BTC_ROW, initial_margin_fraction: 'n/a' },
        ])
      )

    await expect(settingsFor('1')).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
    })
  })

  it('throws when the account read fails', async () => {
    accountResponse = () => respond({ code: 29500, message: 'internal' }, 403)

    await expect(settingsFor('1')).rejects.toBeInstanceOf(PerpsError)
  })

  it('throws SDKError when the backend market carries no default leverage', async () => {
    const { defaultLeverage: _, ...marketWithoutDefault } = BTC_MARKET
    backendMarkets = [marketWithoutDefault]

    await expect(settingsFor('1')).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.SDKError,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('throws SDKError when the backend market default leverage is not positive', async () => {
    backendMarkets = [{ ...BTC_MARKET, defaultLeverage: 0 }]

    await expect(settingsFor('1')).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.SDKError,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('throws SDKError when the backend lists the market id as a spot market', async () => {
    const { maxLeverage: _, ...spotShaped } = BTC_MARKET
    backendMarkets = [{ ...spotShaped, positionMarginAdjustment: undefined }]

    await expect(settingsFor('1')).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.SDKError,
    })
  })

  it('throws MarketNotFound when the backend market list does not carry the market', async () => {
    backendMarkets = [...MARKETS_RESPONSE.markets]

    await expect(settingsFor('1')).rejects.toMatchObject({
      name: 'PerpsError',
      code: PerpsErrorCode.MarketNotFound,
    })
    expect(orderBookDetailsRequests()).toHaveLength(0)
  })

  it('throws ValidationError for a spot market without a request', async () => {
    await expect(settingsFor('2048', 'spot')).rejects.toMatchObject({
      code: PerpsErrorCode.ValidationError,
    })
    expect(requestedUrls).toHaveLength(0)
  })
})
