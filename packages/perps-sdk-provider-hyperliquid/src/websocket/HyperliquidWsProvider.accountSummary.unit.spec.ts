import {
  createPerpsClient,
  WS_CHANNEL_TEARDOWN_LINGER_MS,
} from '@lifi/perps-sdk'
import type { Balance, Market } from '@lifi/perps-types'
import { describe, expect, it, vi } from 'vitest'
import {
  HL_CLEARINGHOUSE_STATE,
  HL_MARKETS,
  HL_SPOT_MARKET,
  HL_USER_FEES,
  USDC_ASSET,
} from '../../test/fixtures.js'
import {
  abstractionFetchMock,
  assetPositionOf,
  assetsFetchMock,
  createEnrichingProvider,
  createProvider,
  encodeCompressed,
  flushMicrotasks,
  freshClient,
  getMockRwsInstance,
  marketsFailureResponse,
  marketsFetchMock,
  providerKey,
  seedFast,
  waitForMarketsContext,
  XYZ_BRENTOIL_MARKET,
} from '../../test/HyperliquidWsProviderFixtures.js'
import { installInfoFetchMock } from '../../test/mockFetch.js'
import { getAccountSummary } from '../accountSummary.js'
import { DEFAULT_HYPERLIQUID_API_URL } from '../constants.js'
import { getAccount } from '../services/getAccount.js'
import type { HlSpotBalance } from '../types/index.js'
import { HyperliquidWsProvider } from './HyperliquidWsProvider.js'

describe('accountSummary channel', () => {
  it('emits the equity summary from a clearinghouse frame', async () => {
    const provider = createEnrichingProvider()
    const listener = vi.fn()
    await provider.subscribe(
      { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
      listener
    )

    getMockRwsInstance().simulateMessage(
      JSON.stringify({
        channel: 'allDexsClearinghouseState',
        data: {
          user: '0xabc',
          clearinghouseStates: [
            [
              '',
              {
                assetPositions: [assetPositionOf('BTC')],
                marginSummary: {
                  accountValue: '1000',
                  totalMarginUsed: '940',
                },
              },
            ],
          ],
        },
      })
    )
    getMockRwsInstance().simulateMessage(spotFrame('0xabc', []))
    await flushMicrotasks()

    expect(listener).toHaveBeenCalledWith({
      channel: 'accountSummary',
      data: {
        portfolioValue: '1000',
        availableMargin: '60',
        marginUsed: '940',
        unrealizedPnl: '100',
      },
    })
  })

  it('emits the perps equity summary without a client', async () => {
    const provider = createProvider()
    const listener = vi.fn()
    await provider.subscribe(
      { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
      listener
    )

    getMockRwsInstance().simulateMessage(
      JSON.stringify({
        channel: 'allDexsClearinghouseState',
        data: {
          user: '0xabc',
          clearinghouseStates: [
            [
              '',
              {
                assetPositions: [],
                marginSummary: {
                  accountValue: '1000',
                  totalMarginUsed: '940',
                },
              },
            ],
          ],
        },
      })
    )
    await flushMicrotasks()

    expect(listener).toHaveBeenCalledWith({
      channel: 'accountSummary',
      data: {
        portfolioValue: '1000',
        availableMargin: '60',
        marginUsed: '940',
        unrealizedPnl: '0',
      },
    })
  })

  const summaryFrame = (user: string) =>
    JSON.stringify({
      channel: 'allDexsClearinghouseState',
      data: {
        user,
        clearinghouseStates: [
          [
            '',
            {
              assetPositions: [assetPositionOf('BTC')],
              marginSummary: { accountValue: '1000', totalMarginUsed: '940' },
            },
          ],
        ],
      },
    })

  const spotFrame = (
    user: string,
    balances: ReadonlyArray<{
      coin: string
      token: number
      total: string
      hold: string
    }>,
    availableAfterMaintenance?: string
  ) =>
    JSON.stringify({
      channel: 'spotState',
      data: {
        user,
        spotState: {
          balances,
          ...(availableAfterMaintenance === undefined
            ? {}
            : {
                tokenToAvailableAfterMaintenance: [
                  [0, availableAfterMaintenance],
                ],
              }),
        },
      },
    })

  it.each([
    [null],
    ['disabled'],
    ['dexAbstraction'],
  ])('streams the REST portfolio value, spot included, for %s accounts', async (mode) => {
    abstractionFetchMock.mockResolvedValue(mode)
    const provider = createEnrichingProvider()
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(
        spotFrame('0xabc', [{ coin: 'USDC', token: 0, total: '20', hold: '0' }])
      )
      await flushMicrotasks()

      const usdc = {
        providerId: 'hyperliquid',
        id: '0',
        displaySymbol: 'USDC',
        logoURI: '',
      }
      const marginSummary = {
        accountValue: '1000',
        totalNtlPos: '0',
        totalRawUsd: '1000',
        totalMarginUsed: '940',
      }
      const rest = getAccountSummary(
        {
          provider: 'hyperliquid',
          address: '0xabc',
          balances: [],
          collateralBalances: [
            {
              categoryId: 'hyperliquid',
              asset: usdc,
              units: '1000',
              valueUsd: '1000',
            },
            { categoryId: 'spot', asset: usdc, units: '20', valueUsd: '20' },
          ],
          positions: [],
          marginUsed: '940',
          unrealizedPnl: '100',
          feeTier: { maker: '0', taker: '0' },
          config: {
            provider: 'hyperliquid',
            abstractionMode: mode,
            agents: [],
            dexStates: [
              {
                dex: '',
                marginSummary,
                crossMarginSummary: marginSummary,
                crossMaintenanceMarginUsed: '0',
                withdrawable: '60',
              },
            ],
            pooledCollateral: false,
          },
        },
        []
      )
      // Every frame carries the spot balance, so the total never drops.
      expect(listener.mock.calls.map(([event]) => event.data)).toEqual([
        {
          portfolioValue: rest.portfolioValue,
          availableMargin: '60',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      ])
      expect(rest.portfolioValue).toBe('1020')
    } finally {
      provider.close()
      abstractionFetchMock.mockReset()
    }
  })

  it.each([
    ['unifiedAccount'],
    ['portfolioMargin'],
  ])('streams the spot-fed summary for %s accounts', async (mode) => {
    abstractionFetchMock.mockResolvedValue(mode)
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      // The subscribe-time mode read resolves spot-held collateral, so the
      // provider joins the spotState wire alongside the clearinghouse one.
      await flushMicrotasks()
      const spotSubs = getMockRwsInstance()
        .sent.map((raw: string) => JSON.parse(raw))
        .filter((msg: any) => msg.subscription?.type === 'spotState')
      expect(spotSubs).toEqual([
        {
          method: 'subscribe',
          subscription: { type: 'spotState', user: '0xabc' },
        },
      ])

      // Positions envelope alone: the perps-only equity frame is withheld
      // and the pipeline still lacks the collateral side.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await flushMicrotasks()
      expect(listener).not.toHaveBeenCalled()

      // Spot holdings are the portfolio value. The hold reduces available margin.
      getMockRwsInstance().simulateMessage(
        spotFrame(
          '0xabc',
          [{ coin: 'USDC', token: 0, total: '1000', hold: '840' }],
          '200'
        )
      )
      expect(listener).toHaveBeenCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '1000',
          availableMargin: '160',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })

      // Either envelope updating recomputes: spot first…
      getMockRwsInstance().simulateMessage(
        spotFrame(
          '0xabc',
          [{ coin: 'USDC', token: 0, total: '2000', hold: '840' }],
          '1200'
        )
      )
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '2000',
          availableMargin: '1160',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })
      // …then positions.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await flushMicrotasks()
      expect(listener).toHaveBeenCalledTimes(3)
    } finally {
      abstractionFetchMock.mockReset()
    }
  })

  const hypeSpot: Market = {
    ...HL_SPOT_MARKET,
    id: '@200',
    baseAsset: {
      ...HL_SPOT_MARKET.baseAsset,
      id: '150',
      displaySymbol: 'HYPE',
    },
  }
  const holdings = [
    { coin: 'USDC', token: 0, total: '1000', hold: '0' },
    { coin: 'HYPE', token: 150, total: '100', hold: '5' },
  ]
  const seedSpotPrice = async (price: string) =>
    getMockRwsInstance().simulateMessage(
      JSON.stringify({
        channel: 'sac',
        data: await encodeCompressed({
          '@200': { midPx: price, markPx: price },
        }),
      })
    )
  const priceMessages = (method: string) =>
    getMockRwsInstance()
      .sent.map((raw) => JSON.parse(raw))
      .filter(
        (message) =>
          message.method === method &&
          ['pac', 'sac', 'fastAssetCtxs'].includes(message.subscription.type)
      )

  it.each([
    'spotBalances',
    'accountSummary',
  ] as const)('rolls back a failed price acquisition for %s and releases a successful retry', async (channel) => {
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
    const provider = createEnrichingProvider()
    const releases: Array<() => void> = []
    const subscription = {
      channel,
      dex: 'hyperliquid',
      address: '0xabc',
    } as const
    const spotMessages = (method: string) =>
      getMockRwsInstance()
        .sent.map((raw) => JSON.parse(raw))
        .filter(
          (message) =>
            message.method === method &&
            message.subscription.type === 'spotState'
        )
    try {
      marketsFetchMock
        .mockResolvedValueOnce({ markets: [...HL_MARKETS, HL_SPOT_MARKET] })
        .mockResolvedValueOnce(marketsFailureResponse())
      if (channel === 'spotBalances') {
        await expect(provider.subscribe(subscription, vi.fn())).rejects.toThrow(
          'markets fetch failed'
        )
      } else {
        releases.push(await provider.subscribe(subscription, vi.fn()))
        await vi.advanceTimersByTimeAsync(0)
        expect(errors).toHaveBeenCalled()
      }
      expect(spotMessages('subscribe')).toHaveLength(1)
      expect(spotMessages('unsubscribe')).toHaveLength(1)

      await vi.advanceTimersByTimeAsync(201)
      const listener = vi.fn()
      releases.push(await provider.subscribe(subscription, listener))
      await vi.advanceTimersByTimeAsync(0)
      expect(spotMessages('subscribe')).toHaveLength(2)
      expect(priceMessages('subscribe')).toHaveLength(3)
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(
        spotFrame(
          '0xabc',
          [{ coin: 'USDC', token: 0, total: '1000', hold: '840' }],
          '200'
        )
      )
      expect(listener).toHaveBeenCalledWith({
        channel,
        data:
          channel === 'accountSummary'
            ? expect.objectContaining({
                portfolioValue: '1000',
                availableMargin: '160',
              })
            : [
                expect.objectContaining({
                  units: '1000',
                  valueUsd: '1000',
                }),
              ],
      })
      for (const release of releases) {
        release()
      }
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(spotMessages('unsubscribe')).toHaveLength(2)
      expect(priceMessages('unsubscribe')).toHaveLength(3)
      getMockRwsInstance().sent = []
      getMockRwsInstance().simulateOpen()
      await vi.advanceTimersByTimeAsync(0)
      expect(getMockRwsInstance().sent).toEqual([])
    } finally {
      provider.close()
      errors.mockRestore()
      abstractionFetchMock.mockReset()
      vi.useRealTimers()
    }
  })

  it('rolls back spot and price wires when the connection fails during price acquisition', async () => {
    const provider = createEnrichingProvider()
    try {
      marketsFetchMock
        .mockResolvedValueOnce({ markets: [...HL_MARKETS, HL_SPOT_MARKET] })
        .mockImplementationOnce(() => {
          getMockRwsInstance().simulateStatus('disconnected')
          return { markets: [...HL_MARKETS, HL_SPOT_MARKET] }
        })
      await expect(
        provider.subscribe(
          { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
          vi.fn()
        )
      ).rejects.toThrow('WebSocket max reconnect attempts reached')
      getMockRwsInstance().sent = []
      getMockRwsInstance().simulateOpen()
      await flushMicrotasks()
      expect(getMockRwsInstance().sent).toEqual([])
    } finally {
      provider.close()
    }
  })

  it('does not send rollback frames after closing a pending price acquisition', async () => {
    const provider = createEnrichingProvider()
    const socket = getMockRwsInstance()
    let rejectReady!: (error: Error) => void
    const pendingReady = new Promise<void>((_resolve, reject) => {
      rejectReady = reject
    })
    const ready = vi.spyOn(socket, 'ready').mockReturnValueOnce(pendingReady)
    try {
      const opening = provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      const rejected = expect(opening).rejects.toThrow('connection failed')
      await flushMicrotasks()
      expect(priceMessages('subscribe')).toHaveLength(3)
      provider.close()
      socket.sent = []
      rejectReady(new Error('connection failed'))
      await rejected
      expect(socket.sent).toEqual([])
    } finally {
      ready.mockRestore()
      provider.close()
    }
  })

  it.each([
    'portfolioMargin',
    'unifiedAccount',
  ])('revalues standalone %s summaries when spot prices arrive and change', async (mode) => {
    abstractionFetchMock.mockResolvedValue(mode)
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', holdings))
      expect(listener).not.toHaveBeenCalled()
      expect(priceMessages('subscribe')).toHaveLength(3)

      await seedSpotPrice('40')
      await vi.waitFor(() => {
        expect(listener).toHaveBeenLastCalledWith({
          channel: 'accountSummary',
          data: {
            portfolioValue: '5000',
            availableMargin: '1000',
            marginUsed: '940',
            unrealizedPnl: '100',
          },
        })
      })

      await seedFast({ '@200': { midPx: '45', markPx: '45' } })
      await vi.waitFor(() => {
        expect(listener.mock.calls.at(-1)?.[0].data.portfolioValue).toBe('5500')
      })
    } finally {
      provider.close()
      abstractionFetchMock.mockReset()
    }
  })

  it('revalues standalone spot balances without emitting missing-price zeroes', async () => {
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', holdings))
      expect(listener).not.toHaveBeenCalled()
      expect(priceMessages('subscribe')).toHaveLength(3)
      await seedSpotPrice('40')
      await vi.waitFor(() => {
        expect(listener.mock.calls.at(-1)?.[0].data).toEqual([
          expect.objectContaining({ units: '1000', valueUsd: '1000' }),
          expect.objectContaining({
            units: '100',
            valueUsd: '4000',
            locked: '5',
            transferable: '95',
          }),
        ])
      })
      await seedFast({ '@200': { midPx: '45' } })
      await vi.waitFor(() => {
        expect(listener.mock.calls.at(-1)?.[0].data[1].valueUsd).toBe('4500')
      })
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', []))
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'spotBalances',
        data: [],
      })
    } finally {
      provider.close()
    }
  })

  it('gives each spot balance asset the decimals of the registry asset with the same id', async () => {
    assetsFetchMock.mockResolvedValue({
      assets: [{ ...USDC_ASSET, decimals: 8 }],
    })
    const provider = createEnrichingProvider()
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      getMockRwsInstance().simulateMessage(
        spotFrame('0xabc', [
          { coin: 'USDC', token: 0, total: '1000', hold: '0' },
          { coin: 'PURR', token: 1, total: '2', hold: '0' },
        ])
      )
      expect(
        listener.mock.calls
          .at(-1)?.[0]
          .data.map((row: { asset: unknown }) => row.asset)
      ).toStrictEqual([
        {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
          decimals: 8,
        },
        {
          providerId: 'hyperliquid',
          id: '1',
          displaySymbol: 'PURR',
          logoURI: 'https://app.hyperliquid.xyz/coins/PURR_spot.svg',
        },
      ])
    } finally {
      provider.close()
      assetsFetchMock.mockReset()
    }
  })

  it('keeps registry display names on spot balance assets by token id across frames', async () => {
    assetsFetchMock.mockResolvedValue({
      assets: [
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
        { ...USDC_ASSET, displayName: 'USD Coin', decimals: 8 },
      ],
    })
    const provider = createEnrichingProvider()
    try {
      const frames: Balance[][] = []
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        (event) => {
          if (event.channel === 'spotBalances') {
            frames.push(event.data)
          }
        }
      )
      const frame = (hypeTotal: string) =>
        spotFrame('0xabc', [
          { coin: 'USDC', token: 0, total: '1000', hold: '0' },
          { coin: 'PURR', token: 1, total: '2', hold: '0' },
          { coin: 'HYPE', token: 150, total: hypeTotal, hold: '1' },
          { coin: 'UBTC', token: 197, total: '0.01', hold: '0' },
        ])
      const expectedAssets = [
        {
          providerId: 'hyperliquid',
          id: '0',
          displaySymbol: 'USDC',
          logoURI: 'https://app.hyperliquid.xyz/coins/USDC.svg',
          decimals: 8,
          displayName: 'USD Coin',
        },
        {
          providerId: 'hyperliquid',
          id: '1',
          displaySymbol: 'PURR',
          logoURI: 'https://app.hyperliquid.xyz/coins/PURR_spot.svg',
        },
        {
          providerId: 'hyperliquid',
          id: '150',
          displaySymbol: 'HYPE',
          logoURI:
            'https://static.debank.com/image/hyper_token/logo_url/hyper/0b3e288cfe418e9ce69eef4c96374583.png',
          decimals: 8,
          displayName: 'Hyperliquid',
        },
        {
          providerId: 'hyperliquid',
          id: '197',
          displaySymbol: 'UBTC',
          logoURI: 'https://app.hyperliquid.xyz/coins/UBTC_spot.svg',
          decimals: 10,
          displayName: 'Unit Bitcoin',
        },
      ]

      getMockRwsInstance().simulateMessage(frame('3'))
      expect(frames.at(-1)?.map((row) => row.asset)).toStrictEqual(
        expectedAssets
      )

      getMockRwsInstance().simulateMessage(frame('4'))
      expect(frames.at(-1)?.map((row) => row.asset)).toStrictEqual(
        expectedAssets
      )
      expect(frames.at(-1)?.[2].units).toBe('4')
    } finally {
      provider.close()
      assetsFetchMock.mockReset()
    }
  })

  it('retains early prices after external markets release until the final portfolio consumer leaves', async () => {
    // Fake timers from the start: the spot revalue rides the throttled
    // `marketsContext` delivery, so each price wait runs out the throttle gap
    // instead of racing a real 1 s timer.
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const contextListener = vi.fn()
      const releaseMarkets = await provider.subscribe(
        { channel: 'marketsContext', dex: 'hyperliquid' },
        contextListener
      )
      await seedSpotPrice('40')
      await waitForMarketsContext(() =>
        expect(
          contextListener.mock.calls.at(-1)?.[0].data['@200']
        ).toBeDefined()
      )
      const summaryListener = vi.fn()
      const spotListener = vi.fn()
      const releaseSummary = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        summaryListener
      )
      const releaseSpot = await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        spotListener
      )
      await vi.advanceTimersByTimeAsync(0)
      expect(priceMessages('subscribe')).toHaveLength(3)

      releaseMarkets()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(priceMessages('unsubscribe')).toEqual([])
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', holdings, '2160'))
      expect(summaryListener.mock.calls.at(-1)?.[0].data.portfolioValue).toBe(
        '5000'
      )
      expect(spotListener.mock.calls.at(-1)?.[0].data[1].valueUsd).toBe('4000')

      releaseSummary()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(priceMessages('unsubscribe')).toEqual([])
      await seedFast({ '@200': { midPx: '45' } })
      await waitForMarketsContext(() =>
        expect(spotListener.mock.calls.at(-1)?.[0].data[1].valueUsd).toBe(
          '4500'
        )
      )

      releaseSpot()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(priceMessages('unsubscribe')).toHaveLength(3)
    } finally {
      provider.close()
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it.each([
    'release',
    'close',
  ])('does not acquire portfolio feeds after %s during an abstraction read', async (action) => {
    vi.useFakeTimers()
    let resolveMode!: (mode: string) => void
    abstractionFetchMock.mockReturnValue(
      new Promise<string>((resolve) => {
        resolveMode = resolve
      })
    )
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const release = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await vi.advanceTimersByTimeAsync(0)
      if (action === 'close') {
        provider.close()
      } else {
        release()
        await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS)
      }
      getMockRwsInstance().sent = []
      resolveMode('unifiedAccount')
      await vi.advanceTimersByTimeAsync(0)
      expect(getMockRwsInstance().sent).toEqual([])
    } finally {
      provider.close()
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('does not reopen price feeds when the socket closes during spot acquisition', async () => {
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    const socket = getMockRwsInstance()
    const send = vi.spyOn(socket, 'send').mockImplementation((raw: string) => {
      socket.sent.push(raw)
      const message = JSON.parse(raw)
      if (
        message.method === 'subscribe' &&
        message.subscription.type === 'spotState'
      ) {
        provider.close()
      }
    })
    try {
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await flushMicrotasks()
      expect(socket.closed).toBe(true)
      expect(priceMessages('subscribe')).toEqual([])
    } finally {
      send.mockRestore()
      provider.close()
      abstractionFetchMock.mockReset()
    }
  })

  it('releases portfolio feeds while a positions consumer retains the clearinghouse wire', async () => {
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const provider = createEnrichingProvider([...HL_MARKETS, hypeSpot])
    try {
      const positions = vi.fn()
      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        positions
      )
      const release = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await vi.advanceTimersByTimeAsync(0)
      getMockRwsInstance().sent = []
      release()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS * 2)
      expect(priceMessages('unsubscribe')).toHaveLength(3)
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await vi.advanceTimersByTimeAsync(0)
      expect(positions.mock.calls.at(-1)?.[0].data[0].market.id).toBe('BTC')
      expect(priceMessages('subscribe')).toEqual([])
    } finally {
      provider.close()
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  const usdcBalance: HlSpotBalance = {
    coin: 'USDC',
    token: 0,
    total: '36.30',
    hold: '2.39',
    entryNtl: '0',
  }
  const usdtBalance: HlSpotBalance = {
    coin: 'USDT0',
    token: 268,
    total: '9.00',
    hold: '1.50',
    entryNtl: '0',
  }
  const purrBalance: HlSpotBalance = {
    coin: 'PURR',
    token: 1,
    total: '100',
    hold: '10',
    entryNtl: '0',
  }
  const multiQuoteBalances = [usdcBalance, usdtBalance, purrBalance]

  it.each([
    ['unifiedAccount', '33.91', [usdcBalance], '36.3'],
    ['unifiedAccount', '41.41', multiQuoteBalances, '45.3'],
    ['portfolioMargin', '41.41', multiQuoteBalances, '45.3'],
    ['unifiedAccount', '0', [], '0'],
  ] as const)('reports the same free spot margin on REST and WebSocket for %s (%s)', async (mode, expected, balances, portfolioValue) => {
    const address = '0x1234567890123456789012345678901234567890' as const
    const usdtMarket = {
      ...XYZ_BRENTOIL_MARKET,
      quoteAsset: { ...USDC_ASSET, id: '268', displaySymbol: 'USDT0' },
    }
    const markets = [...HL_MARKETS, HL_SPOT_MARKET, usdtMarket]
    const { restore } = installInfoFetchMock(
      {
        userAbstraction: mode,
        userFees: HL_USER_FEES,
        extraAgents: [],
        spotClearinghouseState: {
          balances,
          tokenToAvailableAfterMaintenance: [[0, '35.13']],
        },
        clearinghouseState: HL_CLEARINGHOUSE_STATE,
      },
      markets,
      [],
      [USDC_ASSET, usdtMarket.quoteAsset]
    )
    const provider = new HyperliquidWsProvider(
      'wss://api.hyperliquid.xyz/ws',
      providerKey,
      freshClient()
    )
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: providerKey, address },
        listener
      )
      await flushMicrotasks()
      getMockRwsInstance().simulateMessage(summaryFrame(address))
      getMockRwsInstance().simulateMessage(
        spotFrame(address, balances, '35.13')
      )
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue,
          availableMargin: expected,
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })

      const rest = await getAccount(
        { client: freshClient(), apiUrl: DEFAULT_HYPERLIQUID_API_URL },
        { address }
      )
      expect(getAccountSummary(rest, rest.positions).availableMargin).toBe(
        expected
      )
    } finally {
      provider.close()
      restore()
    }
  })

  it.each([
    'total',
    'hold',
  ] as const)('keeps the previous spot margin and recovers after a malformed %s', async (field) => {
    const address = '0xabc'
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    const provider = createEnrichingProvider()
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: providerKey, address },
        listener
      )
      await flushMicrotasks()
      const socket = getMockRwsInstance()
      socket.simulateMessage(summaryFrame(address))
      socket.simulateMessage(spotFrame(address, [usdcBalance]))
      expect(listener.mock.calls.at(-1)?.[0].data.availableMargin).toBe('33.91')

      socket.simulateMessage(
        spotFrame(address, [{ ...usdcBalance, [field]: 'abc' }])
      )
      listener.mockClear()
      socket.simulateMessage(summaryFrame(address))
      expect(listener.mock.calls.at(-1)?.[0].data.availableMargin).toBe('33.91')
      expect(error).toHaveBeenCalledWith(
        '[hyperliquid:ws] message handler threw',
        expect.objectContaining({
          message: expect.stringContaining(`spotClearinghouseState.${field}`),
        })
      )

      socket.simulateMessage(
        spotFrame(address, [{ ...usdcBalance, hold: '0' }])
      )
      expect(listener.mock.calls.at(-1)?.[0].data.availableMargin).toBe('36.3')
    } finally {
      provider.close()
      warn.mockRestore()
      error.mockRestore()
      abstractionFetchMock.mockReset()
    }
  })

  it('sums only the sub-dexes that carry a marginSummary', async () => {
    const provider = createEnrichingProvider()
    const listener = vi.fn()
    await provider.subscribe(
      { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
      listener
    )

    getMockRwsInstance().simulateMessage(
      JSON.stringify({
        channel: 'allDexsClearinghouseState',
        data: {
          user: '0xabc',
          clearinghouseStates: [
            [
              '',
              {
                assetPositions: [assetPositionOf('BTC')],
                marginSummary: {
                  accountValue: '1000',
                  totalMarginUsed: '940',
                },
              },
            ],
            ['xyz', { assetPositions: [] }],
          ],
        },
      })
    )
    getMockRwsInstance().simulateMessage(spotFrame('0xabc', []))
    await flushMicrotasks()

    expect(listener).toHaveBeenCalledWith({
      channel: 'accountSummary',
      data: {
        portfolioValue: '1000',
        availableMargin: '60',
        marginUsed: '940',
        unrealizedPnl: '100',
      },
    })
  })

  it('keeps the spot pipeline when a refresh resolves back to standard', async () => {
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      await vi.advanceTimersByTimeAsync(0)
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(
        spotFrame(
          '0xabc',
          [{ coin: 'USDC', token: 0, total: '1000', hold: '0' }],
          '160'
        )
      )
      expect(listener).toHaveBeenCalledTimes(1)

      // The user switches back to standard mid-session; the TTL refresh
      // lands on the next frame, which still computes under the old mode.
      abstractionFetchMock.mockResolvedValue(null)
      await vi.advanceTimersByTimeAsync(20_000)
      getMockRwsInstance().sent = []
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      expect(listener).toHaveBeenCalledTimes(2)
      await vi.advanceTimersByTimeAsync(0)

      // Refresh resolved standard: the spot wire stays open, and the summary
      // adds the perps equity to the spot value at once.
      const spotMessages = getMockRwsInstance()
        .sent.map((raw: string) => JSON.parse(raw))
        .filter((msg: any) => msg.subscription?.type === 'spotState')
      expect(spotMessages).toEqual([])
      expect(listener).toHaveBeenCalledTimes(3)
      expect(listener).toHaveBeenLastCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '2000',
          availableMargin: '60',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('shares the spot wire with the public spotBalances channel', async () => {
    vi.useFakeTimers()
    abstractionFetchMock.mockResolvedValue('unifiedAccount')
    try {
      const provider = createEnrichingProvider()
      await provider.subscribe(
        { channel: 'spotBalances', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      const unsubSummary = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await vi.advanceTimersByTimeAsync(0)

      const spotMessages = () =>
        getMockRwsInstance()
          .sent.map((raw: string) => JSON.parse(raw))
          .filter((msg: any) => msg.subscription?.type === 'spotState')
      expect(spotMessages()).toEqual([
        {
          method: 'subscribe',
          subscription: { type: 'spotState', user: '0xabc' },
        },
      ])

      // The pipeline's release must not starve the public channel's wire.
      getMockRwsInstance().sent = []
      unsubSummary()
      await vi.advanceTimersByTimeAsync(WS_CHANNEL_TEARDOWN_LINGER_MS)
      expect(spotMessages()).toEqual([])
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('re-reads the abstraction mode after the last holder unsubscribes', async () => {
    vi.useFakeTimers()
    try {
      const provider = createEnrichingProvider()
      const unsubscribe = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await vi.advanceTimersByTimeAsync(0)
      expect(abstractionFetchMock).toHaveBeenCalledTimes(1)

      unsubscribe()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)

      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await vi.advanceTimersByTimeAsync(0)
      // A mode change (e.g. switching to unified) lands on resubscribe.
      expect(abstractionFetchMock).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  const usdcSpotFrame = () =>
    spotFrame(
      '0xabc',
      [{ coin: 'USDC', token: 0, total: '1000', hold: '840' }],
      '200'
    )
  const standardSummary = {
    channel: 'accountSummary',
    data: {
      portfolioValue: '2000',
      availableMargin: '60',
      marginUsed: '940',
      unrealizedPnl: '100',
    },
  }
  const unifiedSummary = {
    channel: 'accountSummary',
    data: {
      portfolioValue: '1000',
      availableMargin: '160',
      marginUsed: '940',
      unrealizedPnl: '100',
    },
  }

  it('re-reads the mode after the TTL, flipping the formula on an account-mode switch', async () => {
    vi.useFakeTimers()
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )

      // First read: standard mode → perps equity plus spot value.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(usdcSpotFrame())
      await vi.advanceTimersByTimeAsync(0)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenLastCalledWith(standardSummary)

      // The user switches to unified mid-session (no resubscribe).
      abstractionFetchMock.mockResolvedValue('unifiedAccount')
      await vi.advanceTimersByTimeAsync(20_000)

      // First frame past the TTL kicks the background refresh; it still
      // emits under the last-known mode rather than stalling.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      expect(listener).toHaveBeenCalledTimes(2)
      expect(listener).toHaveBeenLastCalledWith(standardSummary)
      await vi.advanceTimersByTimeAsync(0)

      // Refresh resolved: unified — the summary is spot-fed from here on.
      expect(listener).toHaveBeenCalledTimes(3)
      expect(listener).toHaveBeenLastCalledWith(unifiedSummary)
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('re-reads the mode when a fresh summary listener subscribes', async () => {
    vi.useFakeTimers()
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      const unsubscribe = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(usdcSpotFrame())
      await vi.advanceTimersByTimeAsync(0)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenLastCalledWith(standardSummary)

      // The consumer observes an account-config change and resubscribes;
      // the gate re-reads immediately instead of waiting out the TTL.
      unsubscribe()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
      abstractionFetchMock.mockResolvedValue('unifiedAccount')
      const relisten = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        relisten
      )
      await vi.advanceTimersByTimeAsync(0)

      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(usdcSpotFrame())
      await vi.advanceTimersByTimeAsync(0)
      expect(relisten).toHaveBeenLastCalledWith(unifiedSummary)
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('re-reads the mode when a listener joins a live channel, coalescing bursts', async () => {
    vi.useFakeTimers()
    try {
      const provider = createEnrichingProvider()
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(usdcSpotFrame())
      await vi.advanceTimersByTimeAsync(0)
      expect(abstractionFetchMock).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(listener).toHaveBeenLastCalledWith(standardSummary)

      // A config-change resubscribe joins the still-open channel (the first
      // listener never detached, so openChannel does not re-run) — the
      // subscribe path itself must trigger the re-read.
      await vi.advanceTimersByTimeAsync(1_000)
      abstractionFetchMock.mockResolvedValue('unifiedAccount')
      const second = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        second
      )
      // A burst of hooks resubscribing in the same commit coalesces to one read.
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await vi.advanceTimersByTimeAsync(0)
      expect(abstractionFetchMock).toHaveBeenCalledTimes(2)

      // The re-read resolved unified: the summary is spot-fed from here on.
      expect(second).toHaveBeenLastCalledWith(unifiedSummary)
      expect(listener).toHaveBeenLastCalledWith(unifiedSummary)
    } finally {
      vi.useRealTimers()
      abstractionFetchMock.mockReset()
    }
  })

  it('retries the abstraction read on the next frame after a failed fetch', async () => {
    abstractionFetchMock.mockRejectedValueOnce(new Error('info unavailable'))
    try {
      marketsFetchMock.mockResolvedValue({
        markets: [...HL_MARKETS, HL_SPOT_MARKET],
      })
      const provider = new HyperliquidWsProvider(
        'wss://api.hyperliquid.xyz/ws',
        providerKey,
        // Retries disabled: the failure must surface on the first attempt so
        // the gate's own next-frame retry is what recovers.
        createPerpsClient({
          integrator: 'test-app',
          apiKey: 'test-key',
          retry: false,
        })
      )
      const listener = vi.fn()
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        listener
      )

      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      getMockRwsInstance().simulateMessage(spotFrame('0xabc', []))
      await flushMicrotasks()
      expect(listener).not.toHaveBeenCalled()

      // Next frame retries the read; the default mock now resolves null.
      getMockRwsInstance().simulateMessage(summaryFrame('0xabc'))
      await flushMicrotasks()
      expect(listener).toHaveBeenCalledWith({
        channel: 'accountSummary',
        data: {
          portfolioValue: '1000',
          availableMargin: '60',
          marginUsed: '940',
          unrealizedPnl: '100',
        },
      })
    } finally {
      abstractionFetchMock.mockReset()
    }
  })

  it('shares one clearinghouse wire subscription with positions', async () => {
    vi.useFakeTimers()
    try {
      const provider = createProvider()
      const unsubPositions = await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )

      const subscribes = getMockRwsInstance().sent.filter((raw: string) =>
        raw.includes('allDexsClearinghouseState')
      )
      expect(subscribes).toHaveLength(1)

      getMockRwsInstance().sent = []
      unsubPositions()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
      // The summary listener still holds the wire sub open.
      expect(getMockRwsInstance().sent).toHaveLength(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it('unsubscribes the clearinghouse wire once the last holder unsubscribes', async () => {
    vi.useFakeTimers()
    try {
      const provider = createProvider()
      const unsubPositions = await provider.subscribe(
        { channel: 'positions', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )
      const unsubSummary = await provider.subscribe(
        { channel: 'accountSummary', dex: 'hyperliquid', address: '0xabc' },
        vi.fn()
      )

      getMockRwsInstance().sent = []
      unsubPositions()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)
      unsubSummary()
      vi.advanceTimersByTime(WS_CHANNEL_TEARDOWN_LINGER_MS)

      const unsubscribes = getMockRwsInstance().sent.filter((raw: string) =>
        raw.includes('allDexsClearinghouseState')
      )
      expect(unsubscribes).toHaveLength(1)
      expect(JSON.parse(unsubscribes[0])).toEqual({
        method: 'unsubscribe',
        subscription: { type: 'allDexsClearinghouseState', user: '0xabc' },
      })
    } finally {
      vi.useRealTimers()
    }
  })
})
