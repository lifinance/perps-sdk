import { readFileSync } from 'node:fs'
import { createMemoryStorage, type PerpsSDKClient } from '@lifi/perps-sdk'
import {
  ActionType,
  ActivityType,
  FillClassification,
  LiquidityRole,
  MarginMode,
  OrderSide,
  OrderStatus,
  OrderType,
  PerpsErrorCode,
  PerpsSigner,
  PositionSide,
  type SetupAction,
  SigningMethod,
  TimeInForce,
  UserActionStatus,
} from '@lifi/perps-types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MARKETS_RESPONSE,
  PROVIDER_METADATA,
  RECORDED_ADDRESS,
  type RecordedRead,
  recordedBody,
  TESTNET_API_URL,
  TESTNET_DEPOSIT_TOKEN,
} from '../test/venueFixtures.js'
import { agentNameFor, txflowProvider } from './TxflowProvider.js'

const BACKEND = 'https://backend.test/v1/perps'
const STUB_CLIENT = { config: { apiUrl: BACKEND } } as PerpsSDKClient

type InfoRoute = { status?: number; body: string }

function stubFetch(info: Partial<Record<string, InfoRoute>>) {
  const infoBodies: Record<string, unknown>[] = []
  const fetchMock = vi.fn(
    async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input)
      if (url.startsWith(`${BACKEND}/markets`)) {
        return new Response(JSON.stringify(MARKETS_RESPONSE))
      }
      if (url.startsWith(`${BACKEND}/providers`)) {
        return new Response(JSON.stringify({ providers: [PROVIDER_METADATA] }))
      }
      expect(url).toBe(`${TESTNET_API_URL}/info`)
      expect(new Headers(init?.headers).get('x-api-version')).toBe('2026-08-16')
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>
      infoBodies.push(body)
      const route = info[String(body.type)]
      if (route === undefined) {
        throw new Error(`Unexpected /info read: ${String(body.type)}`)
      }
      return new Response(route.body, { status: route.status ?? 200 })
    }
  )
  vi.stubGlobal('fetch', fetchMock)
  return infoBodies
}

const recorded = (...reads: RecordedRead[]): Record<string, InfoRoute> =>
  Object.fromEntries(reads.map((read) => [read, { body: recordedBody(read) }]))

const page = (data: unknown[], hasMore = false): InfoRoute => ({
  body: JSON.stringify({ success: true, code: 0, data: { data, hasMore } }),
})

const NONE: InfoRoute = { body: '{"success":true,"code":0,"data":[]}' }
const NO_TRIGGER_ORDERS = { tpslOrders: NONE, triggerOrders: NONE }

const EMPTY_TWAP_STATES = JSON.stringify({
  channel: 'twapStates',
  data: { dex: '', user: RECORDED_ADDRESS.toLowerCase(), states: [] },
})

/** A `/ws` socket that answers the `twapStates` subscribe with `frame`, or fails. */
function stubTwapStates(frame: string | 'error' = EMPTY_TWAP_STATES) {
  const opened: string[] = []
  class FakeWebSocket {
    onopen: (() => void) | null = null
    onmessage: ((event: { data: string }) => void) | null = null
    onerror: (() => void) | null = null
    constructor(url: string) {
      opened.push(url)
      queueMicrotask(() =>
        frame === 'error' ? this.onerror?.() : this.onopen?.()
      )
    }
    send() {
      queueMicrotask(() => this.onmessage?.({ data: frame }))
    }
    close() {}
  }
  vi.stubGlobal('WebSocket', FakeWebSocket)
  return opened
}

function setup() {
  const provider = txflowProvider({ storage: createMemoryStorage() })
  provider.bind(STUB_CLIENT)
  return provider
}

describe('txflowProvider', () => {
  beforeEach(() => {
    vi.unstubAllGlobals()
    stubTwapStates()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('maps the account: balance, position, config and fee tier', async () => {
    const bodies = stubFetch(
      recorded(
        'clearinghouseState',
        'accountAccessStatus',
        'approvedAgents',
        'approvedBuilders',
        'userFees'
      )
    )
    const account = await setup().getAccount({ address: RECORDED_ADDRESS })

    expect(bodies.map((body) => body.user)).toEqual(
      bodies.map(() => RECORDED_ADDRESS.toLowerCase())
    )
    expect(bodies.find((body) => body.type === 'userFees')?.asset).toBe('1')
    expect(account.feeTier).toEqual({ maker: '0.000550', taker: '0.000600' })
    expect(account.marginUsed).toBe('2.985902')
    expect(account.unrealizedPnl).toBe('-0.006075')
    expect(account.collateralBalances).toEqual([
      expect.objectContaining({
        categoryId: 'txflow',
        units: '993.913531',
        transferable: '989.653423',
      }),
    ])
    expect(account.config).toEqual({
      provider: 'txflow',
      tradingAccess: true,
      agents: [
        {
          address: '0xA2E803A19043D4E7BF7529D52eD88D7d348a1705',
          name: 'jumper-spike-1',
        },
      ],
      builderApprovals: [
        {
          builder: '0x03Fb58A6ecBB9072E06631178a6bA8F9B736b02b',
          maxFeeRate: 100,
        },
      ],
      builderApprovalLimit: 20,
      referralCode: '',
      balance: {
        accountValue: '993.907456',
        totalMarginUsed: '2.985902',
        withdrawable: '989.653423',
        availableToTrade: '989.653423',
        crossMaintenanceMarginUsed: '0.209013',
        unrealizedPnl: '-0.006075',
      },
    })
    expect(account.positions).toEqual([
      expect.objectContaining({
        side: PositionSide.LONG,
        size: '0.0005',
        entryPrice: '59730.2',
        markPrice: '59718.0',
        leverage: '10',
        marginUsed: '2.985902',
        marginMode: MarginMode.CROSS,
      }),
    ])
    expect(account.positions[0]?.market.id).toBe('1')
  })

  it('reads the collateral asset and the venue from the backend once', async () => {
    stubFetch(
      recorded(
        'clearinghouseState',
        'accountAccessStatus',
        'approvedAgents',
        'approvedBuilders',
        'userFees'
      )
    )
    const provider = txflowProvider({ storage: createMemoryStorage() })
    provider.bind({ config: { apiUrl: BACKEND } } as PerpsSDKClient)

    await provider.getAccount({ address: RECORDED_ADDRESS })
    await provider.getAccount({ address: RECORDED_ADDRESS })

    const providerReads = vi
      .mocked(fetch)
      .mock.calls.filter(([input]) =>
        String(input).startsWith(`${BACKEND}/providers`)
      )
    expect(providerReads).toHaveLength(1)
  })

  it('summarizes the account from the venue balance', async () => {
    stubFetch(
      recorded(
        'clearinghouseState',
        'accountAccessStatus',
        'approvedAgents',
        'approvedBuilders',
        'userFees'
      )
    )
    const provider = setup()
    const account = await provider.getAccount({ address: RECORDED_ADDRESS })

    expect(provider.getAccountSummary(account, account.positions)).toEqual({
      portfolioValue: '993.907456',
      availableMargin: '989.653423',
      marginUsed: '2.985902',
      unrealizedPnl: '-0.006075',
    })
  })

  it('reports a short position for a negative size', async () => {
    const state = JSON.parse(recordedBody('clearinghouseState'))
    state.data.assetPositions[0].position.szi = '-0.0005'
    stubFetch({ clearinghouseState: { body: JSON.stringify(state) } })

    const { positions } = await setup().getPositions({
      address: RECORDED_ADDRESS,
    })

    expect(positions[0]).toMatchObject({
      side: PositionSide.SHORT,
      size: '0.0005',
    })
  })

  it('throws the envelope message when TxFlow answers success false', async () => {
    stubFetch({
      clearinghouseState: {
        body: JSON.stringify({
          success: false,
          code: 10000,
          message: 'rate limit exceeded',
        }),
      },
    })

    await expect(
      setup().getPositions({ address: RECORDED_ADDRESS })
    ).rejects.toMatchObject({
      code: PerpsErrorCode.ThirdPartyError,
      tool: 'txflow',
      message: 'TxFlow clearinghouseState read failed: rate limit exceeded',
    })
  })

  it('merges open orders and order history', async () => {
    stubFetch({
      ...recorded('frontendOpenOrders', 'historicalOrders'),
      ...NO_TRIGGER_ORDERS,
    })

    const { orders, pagination } = await setup().getOrders({
      address: RECORDED_ADDRESS,
    })

    expect(orders).toHaveLength(6)
    expect(orders[0]).toMatchObject({
      orderId: '263801512878',
      clientOrderId: 'fx-rest-1796037129878',
      type: OrderType.LIMIT,
      status: OrderStatus.OPEN,
      price: '41811.1',
      timeInForce: TimeInForce.GTC,
      originalSize: '0.0003',
      remainingSize: '0.0003',
      filledSize: '0',
    })
    expect(orders[1]).toMatchObject({
      orderId: '263801501588',
      type: OrderType.MARKET,
      status: OrderStatus.FILLED,
      originalSize: '0.0005',
      remainingSize: '0.0000',
      filledSize: '0.0005',
      averagePrice: '59730.2',
    })
    expect(orders.at(-1)).toMatchObject({
      status: OrderStatus.CANCELLED,
      statusReason: 'Cancelled.',
    })
    // The recorded history page has more rows after it.
    expect(pagination).toEqual({ limit: 100, hasMore: true, cursor: '100' })
  })

  it('reads only the open orders when asked for open statuses', async () => {
    const bodies = stubFetch({
      ...recorded('frontendOpenOrders'),
      ...NO_TRIGGER_ORDERS,
    })

    const { orders } = await setup().getOrders({
      address: RECORDED_ADDRESS,
      statuses: [OrderStatus.OPEN],
    })

    expect(orders.map((order) => order.orderId)).toEqual(['263801512878'])
    expect(bodies.map((body) => body.type)).toEqual([
      'frontendOpenOrders',
      'tpslOrders',
      'triggerOrders',
    ])
  })

  it('reads running TWAPs from the twapStates snapshot', async () => {
    const opened = stubTwapStates(
      JSON.stringify(
        (
          JSON.parse(
            readFileSync(
              new URL('../test/fixtures/ws-twapStates.json', import.meta.url),
              'utf8'
            )
          ) as unknown[]
        )[0]
      )
    )
    stubFetch({ frontendOpenOrders: NONE, ...NO_TRIGGER_ORDERS })

    const { orders } = await setup().getOrders({
      address: RECORDED_ADDRESS,
      statuses: [OrderStatus.OPEN, OrderStatus.PARTIALLY_FILLED],
    })

    expect(opened).toEqual(['wss://rpc.txflow-testnet.xyz/ws'])
    expect(orders).toEqual([
      expect.objectContaining({
        orderId: '14752008745612008547',
        type: OrderType.TWAP,
        status: OrderStatus.PARTIALLY_FILLED,
        remainingSize: '0.0009',
      }),
    ])
  })

  it('keeps the other open orders when the twapStates read fails', async () => {
    stubTwapStates('error')
    stubFetch({ ...recorded('frontendOpenOrders'), ...NO_TRIGGER_ORDERS })

    const { orders } = await setup().getOrders({
      address: RECORDED_ADDRESS,
      statuses: [OrderStatus.OPEN],
    })

    expect(orders.map((order) => order.orderId)).toEqual(['263801512878'])
  })

  it('reads attached TP/SL, position TP/SL and stop orders as open trigger orders', async () => {
    stubFetch({
      frontendOpenOrders: { body: recordedBody('frontendOpenOrdersWithTpsl') },
      ...recorded('tpslOrders', 'triggerOrders'),
    })

    const { orders } = await setup().getOrders({
      address: RECORDED_ADDRESS,
      statuses: [OrderStatus.OPEN],
    })

    const byId = new Map(orders.map((order) => [order.orderId, order]))
    expect(orders).toHaveLength(9)
    // Children of the limit order placed with `normalTpsl`.
    expect(byId.get('263819262686')).toMatchObject({
      type: OrderType.STOP_MARKET,
      status: OrderStatus.OPEN,
      side: OrderSide.SELL,
      triggerPrice: '35815.7',
      reduceOnly: true,
      clientOrderId: 'fx-sl-1796038029245',
    })
    expect(byId.get('263819262687')).toMatchObject({
      type: OrderType.TAKE_PROFIT_MARKET,
      triggerPrice: '53723.6',
    })
    // The TP/SL pair on the whole position.
    expect(byId.get('263819236635')).toMatchObject({
      type: OrderType.STOP_MARKET,
      triggerPrice: '41785.0',
      originalSize: '0.0005',
    })
    expect(byId.get('263819236636')).toMatchObject({
      type: OrderType.TAKE_PROFIT_MARKET,
      triggerPrice: '77600.8',
    })
    // Standalone stops.
    expect(byId.get('263820543038')).toMatchObject({
      type: OrderType.STOP_LIMIT,
      side: OrderSide.BUY,
      triggerPrice: '74612.5',
      limitPrice: '77597.0',
    })
    expect(byId.get('263820401028')).toMatchObject({
      type: OrderType.STOP_MARKET,
    })
  })

  it.each([
    ['1', ['1']],
    ['2', []],
  ])('filters the order history on the instrument id of market %s', async (marketId, ids) => {
    const bodies = stubFetch({
      historicalOrders: page([
        {
          order: {
            coin: 'BTC',
            instrumentId: 1,
            side: 'B',
            limitPx: '60000',
            sz: '0',
            origSz: '0.001',
            oid: 1,
            timestamp: 1720000000000,
            orderType: 'Limit',
            tif: 'Gtc',
            reduceOnly: false,
            isTrigger: false,
            triggerPx: '0',
            isPositionTpsl: false,
          },
          status: 'filled',
          statusTimestamp: 1720000000000,
        },
      ]),
    })

    const { orders } = await setup().getOrders({
      address: RECORDED_ADDRESS,
      statuses: [OrderStatus.FILLED],
      marketId,
    })

    expect(bodies[0]?.coin).toBe(marketId)
    expect(orders.map((order) => order.orderId)).toEqual(ids)
  })

  it('finds one order in the history by its venue id', async () => {
    stubFetch({
      ...recorded('frontendOpenOrders', 'historicalOrders'),
      ...NO_TRIGGER_ORDERS,
    })

    const order = await setup().getOrder({
      address: RECORDED_ADDRESS,
      id: '263776445972',
    })

    expect(order).toMatchObject({
      status: OrderStatus.CANCELLED,
      clientOrderId: 'spike-1796035826035',
    })
  })

  it.each([
    ['9007199254740991', 9007199254740991],
    ['0', 0],
  ])('reads orders from the page cursor %s', async (cursor, offset) => {
    const bodies = stubFetch({ historicalOrders: page([]) })

    await setup().getOrders({
      address: RECORDED_ADDRESS,
      statuses: [OrderStatus.FILLED],
      cursor,
    })

    expect(bodies[0]?.offset).toBe(offset)
  })

  it.each([
    '9007199254740992',
    '-1',
    '1.5',
    'abc',
  ])('refuses the page cursor %s', async (cursor) => {
    stubFetch({})

    await expect(
      setup().getFills({ address: RECORDED_ADDRESS, cursor })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('keeps a position TP/SL leg id up to 2^53 - 1 and drops a larger one', async () => {
    const leg = {
      coin: 'BTC-USDC',
      asset: '1',
      side: 'A',
      quantity: '0.0005',
      slTriggerPrice: '',
      slOrderPrice: '',
      slOrderType: 'Market',
      tpTriggerPrice: '77600.8',
      tpOrderPrice: '',
      tpOrderType: 'Market',
      reduceOnly: true,
      createTime: 1796035826035,
    }
    stubFetch({
      frontendOpenOrders: NONE,
      triggerOrders: NONE,
      tpslOrders: {
        body: JSON.stringify({
          success: true,
          code: 0,
          data: [
            { ...leg, slOid: '', tpOid: '9007199254740991' },
            { ...leg, slOid: '', tpOid: '9007199254740992' },
          ],
        }),
      },
    })

    const { orders } = await setup().getOrders({
      address: RECORDED_ADDRESS,
      statuses: [OrderStatus.OPEN],
    })

    expect(orders.map((order) => order.orderId)).toEqual(['9007199254740991'])
  })

  it('throws OrderNotFound for an unknown order id', async () => {
    stubFetch({
      ...recorded('frontendOpenOrders', 'historicalOrders'),
      ...NO_TRIGGER_ORDERS,
    })

    await expect(
      setup().getOrder({ address: RECORDED_ADDRESS, id: '1' })
    ).rejects.toMatchObject({ code: PerpsErrorCode.OrderNotFound })
  })

  it('maps fills with the builder fee apart from the venue fee', async () => {
    stubFetch(recorded('userFills'))

    const { items } = await setup().getFills({ address: RECORDED_ADDRESS })

    expect(items).toHaveLength(5)
    expect(items[0]).toMatchObject({
      id: '387765043000003',
      orderId: '263801501588',
      liquidity: LiquidityRole.TAKER,
      fee: { amount: '0.01791906', asset: 'USDC' },
      builderFee: { amount: '0.01493255', asset: 'USDC' },
      classification: FillClassification.OPENED_LONG,
    })
    expect(items[1]?.classification).toBe(FillClassification.CLOSED_LONG)
    expect(items[3]?.builderFee).toBeUndefined()
  })

  it('maps a completed withdrawal with its fee and skips other ledger rows', async () => {
    const bodies = stubFetch(recorded('userNonFundingLedgerUpdates'))

    const { items } = await setup().getActivity({
      address: RECORDED_ADDRESS,
      type: [ActivityType.DEPOSIT, ActivityType.WITHDRAWAL],
    })

    expect(bodies[0]?.deltaTypes).toEqual(['deposit', 'withdraw'])
    expect(items).toEqual([
      expect.objectContaining({
        type: ActivityType.WITHDRAWAL,
        amount: '4',
        fee: { amount: '1', asset: 'USDC' },
      }),
    ])
  })

  it('maps funding rows by the base asset name, with the percent rate as a fraction', async () => {
    stubFetch(recorded('userFundings'))

    const { items } = await setup().getActivity({
      address: RECORDED_ADDRESS,
      type: [ActivityType.FUNDING],
    })

    expect(items).toEqual([
      expect.objectContaining({
        type: ActivityType.FUNDING,
        id: 'BTC-1796040000000',
        amount: '-0.05935355',
        positionSize: '0.0005',
        fundingRate: '0.002',
      }),
    ])
  })

  it('merges funding and ledger rows newest-first in the default feed', async () => {
    const bodies = stubFetch(
      recorded('userFundings', 'userNonFundingLedgerUpdates')
    )

    const { items, pagination } = await setup().getActivity({
      address: RECORDED_ADDRESS,
    })

    expect(bodies.map((body) => body.type).sort()).toEqual([
      'userFundings',
      'userNonFundingLedgerUpdates',
    ])
    expect(items.map((item) => item.type)).toEqual([
      ActivityType.FUNDING,
      ActivityType.WITHDRAWAL,
    ])
    expect(pagination).toEqual({ limit: 100, hasMore: false })
  })

  it('pages the merged feed with one offset for each read', async () => {
    const bodies = stubFetch(
      recorded('userFundings', 'userNonFundingLedgerUpdates')
    )
    const provider = setup()

    const first = await provider.getActivity({
      address: RECORDED_ADDRESS,
      limit: 1,
    })
    await provider.getActivity({
      address: RECORDED_ADDRESS,
      limit: 1,
      cursor: first.pagination.cursor,
    })

    expect(first.items.map((item) => item.type)).toEqual([ActivityType.FUNDING])
    expect(first.pagination).toEqual({ limit: 1, hasMore: true, cursor: '1:0' })
    const secondReads = bodies.slice(2)
    expect(
      secondReads.find((body) => body.type === 'userFundings')?.offset
    ).toBe(1)
    expect(
      secondReads.find((body) => body.type === 'userNonFundingLedgerUpdates')
        ?.offset
    ).toBe(0)
  })

  it.each([
    '1',
    '1:2:3',
    'a:0',
  ])('refuses the activity cursor %s', async (cursor) => {
    stubFetch({})

    await expect(
      setup().getActivity({ address: RECORDED_ADDRESS, cursor })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
  })

  it('treats an address without ledger rows as no account', async () => {
    stubFetch({ userNonFundingLedgerUpdates: page([]) })

    await expect(
      setup().accountExists({ address: RECORDED_ADDRESS })
    ).resolves.toBe(false)
  })

  it('reads the market settings and the available margin', async () => {
    stubFetch(recorded('activeAssetData'))
    const provider = setup()

    await expect(
      provider.getMarketSettings({
        address: RECORDED_ADDRESS,
        market: { marketId: '1', categoryId: 'txflow' },
      })
    ).resolves.toEqual({ marginMode: MarginMode.CROSS, leverage: '10' })
    await expect(
      provider.getAvailableToTrade?.({
        address: RECORDED_ADDRESS,
        marketId: '1',
      })
    ).resolves.toMatchObject({ buy: '989.648968', sell: '989.648968' })
  })

  it('offers the withdrawable USDC with the fee taken from the amount', async () => {
    stubFetch(recorded('clearinghouseState'))

    await expect(
      setup().getWithdrawableBalances?.({ address: RECORDED_ADDRESS })
    ).resolves.toEqual([
      {
        assetId: 'USDC',
        categoryId: 'txflow',
        available: '989.653423',
        max: '989.653423',
        withdrawalFee: '1',
        isFeeDeducted: true,
      },
    ])
  })

  it('deposits through Bridge2 with the token that the backend publishes', async () => {
    stubFetch({})

    await expect(
      setup().getDepositFlow?.({ address: RECORDED_ADDRESS })
    ).resolves.toEqual({
      kind: 'venueDepositPipeline',
      chainId: 421614,
      collateral: {
        chainId: 421614,
        address: TESTNET_DEPOSIT_TOKEN.address,
        decimals: 6,
      },
      gasAsset: {
        chainId: 421614,
        address: '0x0000000000000000000000000000000000000000',
        decimals: 18,
      },
      bridgeAction: ActionType.DEPOSIT,
    })
  })

  it('refuses to read when the backend publishes no TxFlow host', async () => {
    const { apiUrl: _, ...metadata } = PROVIDER_METADATA
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(JSON.stringify({ providers: [metadata] })))
    )

    const provider = txflowProvider({ storage: createMemoryStorage() })
    provider.bind({ config: { apiUrl: BACKEND } } as PerpsSDKClient)

    await expect(
      provider.getAccount({ address: RECORDED_ADDRESS })
    ).rejects.toMatchObject({ code: PerpsErrorCode.SDKError })
  })

  it('gives each device agent its own label', async () => {
    const provider = setup()

    const contribution = await provider.resolveActionRequest?.(
      ActionType.APPROVE_AGENT,
      RECORDED_ADDRESS,
      PerpsSigner.USER
    )
    const agentAddress = await provider.getAgentAddress(RECORDED_ADDRESS)

    expect(contribution).toEqual({
      params: { agentAddress, agentName: agentNameFor(agentAddress) },
    })
    expect(agentNameFor(agentAddress)).toMatch(/^lifi-[0-9a-f]{8}$/)
    await expect(
      provider.resolveActionRequest?.(
        ActionType.PLACE_ORDER,
        RECORDED_ADDRESS,
        PerpsSigner.SDK
      )
    ).resolves.toEqual({ signerAddress: agentAddress })
  })

  it('sends the label of this device agent on REVOKE_AGENT, the one APPROVE_AGENT then approves', async () => {
    const provider = setup()

    const revoke = await provider.resolveActionRequest?.(
      ActionType.REVOKE_AGENT,
      RECORDED_ADDRESS,
      PerpsSigner.USER
    )
    const approve = await provider.resolveActionRequest?.(
      ActionType.APPROVE_AGENT,
      RECORDED_ADDRESS,
      PerpsSigner.USER
    )
    const agentAddress = await provider.getAgentAddress(RECORDED_ADDRESS)

    expect(revoke).toEqual({
      params: { agentName: agentNameFor(agentAddress) },
    })
    expect(approve?.params?.agentName).toBe(agentNameFor(agentAddress))
  })

  it('revokes the stored agent by its label and then removes it', async () => {
    const provider = setup()
    const agent = await provider.importAgent(
      RECORDED_ADDRESS,
      '0x59c6995e998f97a5a0044966f0945389dc9e86dae88c7a8412f4603b6b78690d'
    )

    await expect(
      provider.resolveActionRequest?.(
        ActionType.REVOKE_SESSION_AGENT,
        RECORDED_ADDRESS,
        PerpsSigner.USER
      )
    ).resolves.toEqual({
      params: {
        agentAddress: agent.address,
        agentName: agentNameFor(agent.address),
      },
    })
    await provider.onExecuteResults?.(RECORDED_ADDRESS, [
      {
        action: ActionType.REVOKE_SESSION_AGENT,
        status: UserActionStatus.Accepted,
      },
    ])
    await expect(provider.hasAgent(RECORDED_ADDRESS)).resolves.toBe(false)
  })

  it('refuses a session agent revoke without a stored agent', async () => {
    await expect(
      setup().resolveActionRequest?.(
        ActionType.REVOKE_SESSION_AGENT,
        RECORDED_ADDRESS,
        PerpsSigner.USER
      )
    ).rejects.toThrow(/Nothing to revoke/)
  })

  it('projects the setup steps without values and refuses other types', () => {
    const provider = setup()
    const step = (type: ActionType): SetupAction =>
      ({
        type,
        signer: PerpsSigner.USER,
        signingMethod: SigningMethod.EIP712,
        options: null,
      }) as unknown as SetupAction
    const config = {
      provider: 'txflow' as const,
      tradingAccess: true,
      agents: [],
      builderApprovals: [],
      builderApprovalLimit: 20,
      referralCode: '',
    }

    expect(
      provider.projectConfig(config, [
        step(ActionType.APPROVE_BUILDER_FEE),
        step(ActionType.APPROVE_AGENT),
        step(ActionType.REVOKE_AGENT),
        step(ActionType.SET_REFERRAL),
      ])
    ).toEqual([
      { type: ActionType.APPROVE_BUILDER_FEE, values: [] },
      { type: ActionType.APPROVE_AGENT, values: [] },
      { type: ActionType.REVOKE_AGENT, values: [] },
      { type: ActionType.SET_REFERRAL, values: [] },
    ])
    expect(() =>
      provider.projectConfig(config, [step(ActionType.ACCOUNT_MODE)])
    ).toThrow(/no projection/)
  })

  it('snaps prices to the tick and sizes down to the lot', () => {
    const provider = setup()
    const [market] = MARKETS_RESPONSE.markets

    expect(provider.snapOrderPrice(market, '59730.26')).toBe('59730.3')
    expect(provider.snapOrderSize(market, '0.00059')).toBe('0.0005')
  })
})
