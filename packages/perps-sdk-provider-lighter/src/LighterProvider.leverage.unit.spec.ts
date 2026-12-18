import { createPerpsClient, PerpsClient } from '@lifi/perps-sdk'
import {
  ActionRelay,
  ActionType,
  MarginMode,
  OrderSide,
  OrderType,
  PerpsErrorCode,
  PerpsSigner,
  type PlaceOrderParams,
  SigningMethod,
  type UpdateLeverageParams,
} from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIGHTER_PROVIDER_KEY, LIGHTER_RH_PROVIDER_KEY } from './constants.js'
import { lighterProvider, lighterRhProvider } from './LighterProvider.js'
import { LT_MARGIN_MODE_CROSS } from './types/index.js'

const ADDRESS = '0x1234567890123456789012345678901234567890' as const

const MARKET_ID = '1'

const setup = (initialMarginFraction: string) => {
  const fetchImpl: typeof fetch = async (input) => {
    const url = new URL(String(input))
    if (url.pathname === '/api/v1/account') {
      return Response.json({
        code: 200,
        accounts: [
          {
            index: 42,
            positions: [
              {
                market_id: Number(MARKET_ID),
                margin_mode: LT_MARGIN_MODE_CROSS,
                initial_margin_fraction: initialMarginFraction,
              },
            ],
          },
        ],
      })
    }
    throw new Error(`Unhandled URL: ${url}`)
  }
  const client = createPerpsClient({
    integrator: 'market-settings-test',
    apiKey: 'test-key',
    retry: false,
    fetch: fetchImpl,
    providers: [lighterProvider({ restUrl: 'https://lighter.test' })],
  })
  const provider = client.getProvider('lighter')
  if (provider === undefined) {
    throw new Error('Lighter provider was not registered')
  }
  return { client, provider }
}

describe('Lighter getMarketSettings leverage read-back', () => {
  // Each IMF is the account-row percent string that a save of the leverage
  // stores: `round(10000 / leverage)` basis points.
  it.each([
    ['33.33', '3'],
    ['16.67', '6'],
    ['14.29', '7'],
    ['11.11', '9'],
  ])('reads IMF %s back as the saved %sx leverage', async (imf, leverage) => {
    await expect(
      setup(imf).provider.getMarketSettings({
        address: ADDRESS,
        market: { marketId: MARKET_ID, categoryId: 'lighter' },
      })
    ).resolves.toMatchObject({ marginMode: MarginMode.CROSS, leverage })
  })

  it.each([
    ['15', '6.67', '14.99', '15', '667'],
    ['13', '7.69', '13', '13', '769'],
    ['17', '5.88', '17.01', '17', '588'],
    ['30', '3.33', '30.03', '30', '333'],
    ['32', '3.13', '31.95', '31.9', '313'],
    ['49', '2.04', '49.02', '49', '204'],
    ['14.5', '6.90', '14.49', '14.5', '690'],
    ['5', '20.00', '5', '5', '2000'],
  ])('confirms %sx from IMF %s while preserving order and display values', async (requested, imf, leverage, displayLeverage, initialMarginFractionBps) => {
    const { provider } = setup(imf)
    const settings = await provider.getMarketSettings({
      address: ADDRESS,
      market: { marketId: MARKET_ID, categoryId: 'lighter' },
    })

    expect(settings).toEqual({
      marginMode: MarginMode.CROSS,
      leverage,
      displayLeverage,
      initialMarginFractionBps,
    })
    expect(provider.isLeverageEqual(requested, settings)).toBe(true)
  })

  it.each([
    '6.66',
    '6.68',
    '10.00',
  ])('rejects a different stored IMF %s after a request for 15x', async (imf) => {
    const { provider } = setup(imf)
    const settings = await provider.getMarketSettings({
      address: ADDRESS,
      market: { marketId: MARKET_ID, categoryId: 'lighter' },
    })

    expect(provider.isLeverageEqual('15', settings)).toBe(false)
  })

  it('rejects a native IMF mismatch hidden by the rounded leverage', async () => {
    const { provider } = setup('98.50')
    const settings = await provider.getMarketSettings({
      address: ADDRESS,
      market: { marketId: MARKET_ID, categoryId: 'lighter' },
    })

    expect(settings).toMatchObject({
      leverage: '1.02',
      displayLeverage: '1',
      initialMarginFractionBps: '9850',
    })
    expect(provider.isLeverageEqual('1.02', settings)).toBe(false)
  })
})

describe('Lighter leverage comparison validation', () => {
  it.each([
    ['1.001', '9990', '1', true],
    ['3.125', '3200', '3.13', true],
    ['9.7752', '1023', '9.78', true],
    ['15.0001', '667', '14.99', true],
    ['3.125', '3195', '3.13', false],
    ['15.0001', '666', '15.02', false],
  ])('compares requested leverage %s with integer IMF %s', (requested, initialMarginFractionBps, reported, expected) => {
    const { provider } = setup('6.67')
    expect(
      provider.isLeverageEqual(requested, {
        marginMode: MarginMode.CROSS,
        leverage: reported,
        initialMarginFractionBps,
      })
    ).toBe(expected)
  })

  it('ignores order and display representations when the native IMF matches', () => {
    const { provider } = setup('6.67')
    expect(
      provider.isLeverageEqual('15', {
        marginMode: MarginMode.CROSS,
        leverage: '0',
        displayLeverage: 'invalid',
        initialMarginFractionBps: '667',
      })
    ).toBe(true)
  })

  it.each([
    ['20000.01', '15', '667'],
    ['15', '20000.01', '0'],
    ['1000000', '50000', '0'],
  ])('rejects a zero IMF for %sx compared with %sx', (requested, reported, initialMarginFractionBps) => {
    const { provider } = setup('6.67')
    const error = expect.objectContaining({
      code: PerpsErrorCode.ValidationError,
      message: expect.stringMatching(/IMF|initialMarginFractionBps/),
    })
    expect(() =>
      provider.isLeverageEqual(requested, {
        marginMode: MarginMode.CROSS,
        leverage: reported,
        initialMarginFractionBps,
      })
    ).toThrow(error)
  })

  it('identifies requested leverage when its IMF rounds to zero', () => {
    const { provider } = setup('6.67')
    expect(() =>
      provider.isLeverageEqual('30000', {
        marginMode: MarginMode.CROSS,
        leverage: '15',
        initialMarginFractionBps: '667',
      })
    ).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
        message: expect.stringMatching(/requested leverage.*30000/),
      })
    )
  })

  it('accepts trailing zeros within the requested precision', () => {
    const { provider } = setup('6.67')
    expect(
      provider.isLeverageEqual('15.000', {
        marginMode: MarginMode.CROSS,
        leverage: '14.99',
        initialMarginFractionBps: '667',
      })
    ).toBe(true)
  })

  it('rounds a half-basis-point IMF up to one rather than zero', () => {
    const { provider } = setup('0.01')
    expect(
      provider.isLeverageEqual('20000', {
        marginMode: MarginMode.CROSS,
        leverage: '10000',
        initialMarginFractionBps: '1',
      })
    ).toBe(true)
  })

  it('rejects confirmation without a native source instead of trusting display leverage', () => {
    const { provider } = setup('6.67')
    expect(() =>
      provider.isLeverageEqual('15', {
        marginMode: MarginMode.CROSS,
        leverage: '15',
        displayLeverage: '15',
      })
    ).toThrow(
      expect.objectContaining({
        code: PerpsErrorCode.ValidationError,
      })
    )
  })

  it.each([
    '0',
    '-1',
    '',
    'NaN',
    '1e1',
  ])('rejects invalid requested leverage %j', (value) => {
    const { provider } = setup('6.67')
    const error = expect.objectContaining({
      code: PerpsErrorCode.ValidationError,
    })
    expect(() =>
      provider.isLeverageEqual(value, {
        marginMode: MarginMode.CROSS,
        leverage: '14.99',
        initialMarginFractionBps: '667',
      })
    ).toThrow(error)
  })

  it.each([
    '-1',
    '6.67',
    '',
    'NaN',
    '1e1',
    'invalid',
  ])('rejects an unusable native IMF %j', (initialMarginFractionBps) => {
    const { provider } = setup('6.67')
    expect(() =>
      provider.isLeverageEqual('15', {
        marginMode: MarginMode.CROSS,
        leverage: '14.99',
        initialMarginFractionBps,
      })
    ).toThrow(expect.objectContaining({ code: PerpsErrorCode.ValidationError }))
  })
})

describe('Lighter leverage comparison with a requested native source', () => {
  it.each([
    // A settings-preserving write sends the reported IMF with the two-decimal
    // leverage; the encoded leverage would read 1499 and reject a correct write.
    ['6.67', '1500', '1500', true],
    ['14.29', '700', '700', true],
    ['15', '667', '667', true],
    ['15', '700', '667', false],
    ['15', '666', '667', false],
  ])('compares requested %s with native %s against reported IMF %s', (requested, requestedImf, reportedImf, expected) => {
    const { provider } = setup('6.67')
    expect(
      provider.isLeverageEqual(
        requested,
        {
          marginMode: MarginMode.CROSS,
          leverage: requested,
          initialMarginFractionBps: reportedImf,
        },
        requestedImf
      )
    ).toBe(expected)
  })

  it('keeps two IMFs with the same display label apart', () => {
    const { provider } = setup('6.67')
    expect(
      provider.isLeverageEqual(
        '15',
        {
          marginMode: MarginMode.CROSS,
          leverage: '15.02',
          displayLeverage: '15',
          initialMarginFractionBps: '666',
        },
        '667'
      )
    ).toBe(false)
  })

  it('does not read the requested leverage when the native source is present', () => {
    const { provider } = setup('6.67')
    expect(
      provider.isLeverageEqual(
        '0',
        {
          marginMode: MarginMode.CROSS,
          leverage: '14.29',
          initialMarginFractionBps: '700',
        },
        '700'
      )
    ).toBe(true)
  })

  it.each([
    '0',
    '-1',
    '6.67',
    '',
    'NaN',
    '1e1',
    'invalid',
  ])('rejects an unusable requested native IMF %j', (requestedImf) => {
    const { provider } = setup('6.67')
    expect(() =>
      provider.isLeverageEqual(
        '15',
        {
          marginMode: MarginMode.CROSS,
          leverage: '14.99',
          initialMarginFractionBps: '667',
        },
        requestedImf
      )
    ).toThrow(expect.objectContaining({ code: PerpsErrorCode.ValidationError }))
  })
})

describe('leverage requests', () => {
  const API_URL = 'https://backend.test/v1/perps'

  const MARKET = { marketId: '1', categoryId: 'lighter' }

  const descriptor = (type: ActionType) => ({
    type,
    signer: PerpsSigner.SDK,
    signingMethod: SigningMethod.WASM_BLOB,
    relay: ActionRelay.API,
    params: [],
  })

  const PROVIDERS_RESPONSE = {
    providers: [LIGHTER_PROVIDER_KEY, LIGHTER_RH_PROVIDER_KEY].map((key) => ({
      key,
      categories: [],
      setup: [],
      actions: [
        descriptor(ActionType.UPDATE_LEVERAGE),
        descriptor(ActionType.PLACE_ORDER),
      ],
    })),
  }

  /** Every body posted to `createAction`, in order. */
  let createActionBodies: Record<string, unknown>[] = []

  beforeEach(() => {
    createActionBodies = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string | URL, init?: RequestInit) => {
        const u = String(url)
        if (u === `${API_URL}/providers`) {
          return Response.json(PROVIDERS_RESPONSE)
        }
        if (u === `${API_URL}/createAction`) {
          createActionBodies.push(JSON.parse(String(init?.body)))
          return Response.json({ actions: [] })
        }
        throw new Error(`Unhandled URL in test: ${u}`)
      })
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  describe.each([
    {
      label: 'lighterProvider()',
      factory: lighterProvider,
      key: LIGHTER_PROVIDER_KEY,
    },
    {
      label: 'lighterRhProvider()',
      factory: lighterRhProvider,
      key: LIGHTER_RH_PROVIDER_KEY,
    },
  ])('$label — native IMF on the createAction request', ({ factory, key }) => {
    const client = () =>
      new PerpsClient({
        integrator: 'leverage-request-test',
        apiKey: 'test-key',
        apiUrl: API_URL,
        providers: [factory()],
      })

    const updateLeverage = (
      params: Partial<UpdateLeverageParams>
    ): Promise<unknown> =>
      client().buildAction(ActionType.UPDATE_LEVERAGE, {
        provider: key,
        address: ADDRESS,
        params: { market: MARKET, leverage: 15, ...params },
      })

    const placeOrder = (params: Partial<PlaceOrderParams>): Promise<unknown> =>
      client().buildAction(ActionType.PLACE_ORDER, {
        provider: key,
        address: ADDRESS,
        params: {
          market: MARKET,
          side: OrderSide.BUY,
          type: OrderType.MARKET,
          size: '1',
          ...params,
        },
      })

    it.each([
      [15, '667'],
      [14.9, '671'],
      [3, '3333'],
      [1, '10000'],
    ])('encodes a new leverage choice %s as IMF %s', async (leverage, imf) => {
      await updateLeverage({ leverage, marginMode: MarginMode.CROSS })

      expect(createActionBodies).toEqual([
        {
          provider: key,
          address: ADDRESS,
          action: ActionType.UPDATE_LEVERAGE,
          params: {
            market: MARKET,
            leverage,
            marginMode: MarginMode.CROSS,
            initialMarginFractionBps: imf,
          },
        },
      ])
    })

    it('forwards the reported IMF unchanged on a settings-preserving write', async () => {
      // The two-decimal 14.29x would encode to 700 here, but 6.67x encodes to
      // 1499: the native source wins so a margin-mode change keeps IMF 1500.
      await updateLeverage({
        leverage: 6.67,
        marginMode: MarginMode.ISOLATED,
        initialMarginFractionBps: '1500',
      })

      expect(createActionBodies[0]).toMatchObject({
        params: { leverage: 6.67, initialMarginFractionBps: '1500' },
      })
    })

    it('never carries an older IMF into a new leverage choice', async () => {
      await updateLeverage({ leverage: 6.67, initialMarginFractionBps: '1500' })
      await updateLeverage({ leverage: 15 })

      expect(
        createActionBodies.map(
          ({ params }) =>
            (params as Record<string, unknown>).initialMarginFractionBps
        )
      ).toEqual(['1500', '667'])
    })

    it('sends an order request with no leverage settings', async () => {
      const order = {
        market: MARKET,
        side: OrderSide.BUY,
        type: OrderType.MARKET,
        size: '1',
      }
      await expect(
        factory().resolveActionRequest!(
          ActionType.PLACE_ORDER,
          ADDRESS,
          PerpsSigner.SDK,
          order
        )
      ).resolves.toEqual({})

      await placeOrder({})

      expect(createActionBodies).toEqual([
        {
          provider: key,
          address: ADDRESS,
          action: ActionType.PLACE_ORDER,
          params: order,
        },
      ])
    })

    it('encodes no IMF from stray leverage settings on an order', async () => {
      const order = {
        market: MARKET,
        side: OrderSide.BUY,
        type: OrderType.MARKET as const,
        size: '1',
        leverage: 15,
      }
      await expect(
        factory().resolveActionRequest!(
          ActionType.PLACE_ORDER,
          ADDRESS,
          PerpsSigner.SDK,
          { ...order, initialMarginFractionBps: '1500' }
        )
      ).resolves.toEqual({})

      await client().buildAction(ActionType.PLACE_ORDER, {
        provider: key,
        address: ADDRESS,
        params: order,
      })

      expect(createActionBodies).toEqual([
        {
          provider: key,
          address: ADDRESS,
          action: ActionType.PLACE_ORDER,
          params: order,
        },
      ])
    })

    it.each([
      '0',
      '-1',
      '6.67',
      '',
      'abc',
    ])('rejects the unusable native IMF %j before any request', async (initialMarginFractionBps) => {
      await expect(
        updateLeverage({ initialMarginFractionBps })
      ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
      expect(createActionBodies).toEqual([])
    })

    it.each([
      0, -1, 30000,
    ])('rejects the leverage %s that encodes no positive IMF before any request', async (leverage) => {
      await expect(updateLeverage({ leverage })).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
      })
      expect(createActionBodies).toEqual([])
    })
  })
})
