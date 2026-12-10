import { createMemoryStorage, PerpsClient } from '@lifi/perps-sdk'
import {
  ActionRelay,
  ActionType,
  type Eip712ActionStep,
  type ExecuteActionRequest,
  OrderSide,
  OrderType,
  PerpsErrorCode,
  PerpsSigner,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import { createWalletClient, custom } from 'viem'
import { mainnet } from 'viem/chains'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { hyperliquidProvider } from '../HyperliquidProvider.js'
import {
  HL_PRIMARY_TYPE_APPROVE_BUILDER_FEE,
  HL_PRIMARY_TYPE_SEND_ASSET,
  HL_PRIMARY_TYPE_WITHDRAW,
} from '../types/action.js'

const address = '0x1111111111111111111111111111111111111111'
const destination = '0x2222222222222222222222222222222222222222'
const asset = {
  index: 7,
  name: 'TEST',
  tokenId: `0x${'33'.repeat(16)}`,
  szDecimals: 8,
}
const token = `${asset.name}:${asset.tokenId}`
const apiUrl = 'https://perps.fixture.invalid'
const venueUrl = 'https://venue.fixture.invalid'
const domain = { name: 'HyperliquidSignTransaction', chainId: mainnet.id }
const commonFields = [
  { name: 'hyperliquidChain', type: 'string' },
  { name: 'destination', type: 'string' },
]
const amountField = { name: 'amount', type: 'string' }

const withdrawStep = (
  message: Record<string, unknown> = {}
): Eip712ActionStep => ({
  action: ActionType.WITHDRAWAL,
  typedData: {
    domain,
    primaryType: HL_PRIMARY_TYPE_WITHDRAW,
    types: {
      [HL_PRIMARY_TYPE_WITHDRAW]: [
        ...commonFields,
        amountField,
        { name: 'time', type: 'uint64' },
      ],
    },
    message: {
      hyperliquidChain: 'Mainnet',
      destination,
      amount: '10.00',
      time: 1,
      ...message,
    },
  },
})

const sendStep = (
  action: ActionType.SEND_ASSET | ActionType.WITHDRAWAL,
  message: Record<string, unknown> = {}
): Eip712ActionStep => ({
  action,
  typedData: {
    domain,
    primaryType: HL_PRIMARY_TYPE_SEND_ASSET,
    types: {
      [HL_PRIMARY_TYPE_SEND_ASSET]: [
        ...commonFields,
        { name: 'sourceDex', type: 'string' },
        { name: 'destinationDex', type: 'string' },
        { name: 'token', type: 'string' },
        amountField,
        { name: 'fromSubAccount', type: 'string' },
        { name: 'nonce', type: 'uint64' },
      ],
    },
    message: {
      hyperliquidChain: 'Mainnet',
      destination: action === ActionType.WITHDRAWAL ? destination : address,
      sourceDex: '',
      destinationDex: 'spot',
      token,
      amount: '10.00',
      fromSubAccount: '',
      nonce: 1,
      ...message,
    },
  },
})

function fixture(steps: Eip712ActionStep[]) {
  const provider = hyperliquidProvider({
    apiUrl: venueUrl,
    storage: createMemoryStorage(),
  })
  const submitted: ActionType[][] = []
  const fetch = vi.fn(async (input: string, init?: RequestInit) => {
    switch (input) {
      case `${apiUrl}/providers`:
        return Response.json({
          providers: [
            {
              key: provider.type,
              setup: [],
              actions: [
                ActionType.WITHDRAWAL,
                ActionType.SEND_ASSET,
                ActionType.APPROVE_BUILDER_FEE,
                ActionType.PLACE_ORDER,
              ].map((type) => ({
                type,
                signer:
                  type === ActionType.PLACE_ORDER
                    ? PerpsSigner.SDK
                    : PerpsSigner.USER,
                signingMethod: SigningMethod.EIP712,
                relay: ActionRelay.API,
              })),
            },
          ],
        })
      case `${apiUrl}/createAction`:
        return Response.json({ actions: steps })
      case `${apiUrl}/executeAction`: {
        const body: ExecuteActionRequest = JSON.parse(String(init?.body))
        submitted.push(body.actions.map((step) => step.action))
        return Response.json({
          results: body.actions.map(({ action }) => ({
            action,
            status: UserActionStatus.Submitted,
          })),
        })
      }
      case `${venueUrl}/info`:
        return Response.json({ tokens: [asset], universe: [] })
      default:
        throw new Error(`Unexpected request: ${input}`)
    }
  })
  vi.stubGlobal('fetch', fetch)
  const wallet = createWalletClient({
    account: address,
    chain: mainnet,
    transport: custom({
      async request() {
        throw new Error('Unexpected wallet RPC')
      },
    }),
  })
  const sign = vi.spyOn(wallet, 'signTypedData').mockResolvedValue('0x1234')
  const client = new PerpsClient({ apiUrl, providers: [provider] })
  client.setUserWallet(wallet)
  return { client, provider, sign, submitted }
}

const withdrawal = {
  provider: 'hyperliquid',
  address,
  withdrawal: { destination, amount: '10' },
} as const
const send = {
  provider: 'hyperliquid',
  address,
  sourceDex: 'hyperliquid',
  destinationDex: 'spot',
  collateral: '7',
  amount: '10',
} as const

afterEach(() => vi.unstubAllGlobals())

describe('Hyperliquid transfer execution', () => {
  it.each([
    [withdrawStep(), '0'],
    [sendStep(ActionType.WITHDRAWAL), '7'],
  ] as const)('signs the matching withdrawal amount and asset', async (step, assetId) => {
    const { client, sign, submitted } = fixture([step])
    await client.withdraw({
      ...withdrawal,
      withdrawal: {
        ...withdrawal.withdrawal,
        source: { categoryId: 'hyperliquid', asset: { id: assetId } },
      },
    })
    expect(sign).toHaveBeenCalledOnce()
    expect(submitted).toEqual([[ActionType.WITHDRAWAL]])
  })

  it.each([
    withdrawStep({ amount: '10.0000000000000001' }),
    withdrawStep({ destination: address }),
    sendStep(ActionType.WITHDRAWAL, { amount: '10.01' }),
    sendStep(ActionType.WITHDRAWAL, { destination: address }),
  ])('refuses a withdrawal that differs from the request', async (step) => {
    const { client, sign, submitted } = fixture([step])
    await expect(client.withdraw(withdrawal)).rejects.toMatchObject({
      code: PerpsErrorCode.ValidationError,
    })
    expect(sign).not.toHaveBeenCalled()
    expect(submitted).toEqual([])
  })

  it('refuses a withdrawal when the specified asset does not match', async () => {
    const { client, sign } = fixture([withdrawStep()])
    await expect(
      client.withdraw({
        ...withdrawal,
        withdrawal: {
          ...withdrawal.withdrawal,
          source: { categoryId: 'hyperliquid', asset: { id: '7' } },
        },
      })
    ).rejects.toMatchObject({ code: PerpsErrorCode.ValidationError })
    expect(sign).not.toHaveBeenCalled()
  })

  it('signs an asset send addressed to the caller with the requested token', async () => {
    const { client, sign, submitted } = fixture([
      sendStep(ActionType.SEND_ASSET),
    ])
    await client.sendAsset(send)
    expect(sign).toHaveBeenCalledOnce()
    expect(submitted).toEqual([[ActionType.SEND_ASSET]])
  })

  it.each([
    { token: 'OTHER' },
    { destination },
    { amount: '9.99' },
    { destinationDex: 'other' },
  ])('refuses an asset send that differs from the request', async (message) => {
    const { client, sign, submitted } = fixture([
      sendStep(ActionType.SEND_ASSET, message),
    ])
    await expect(client.sendAsset(send)).rejects.toMatchObject({
      code: PerpsErrorCode.ValidationError,
    })
    expect(sign).not.toHaveBeenCalled()
    expect(submitted).toEqual([])
  })

  it('signs a builder-fee approval followed by an order', async () => {
    const steps: Eip712ActionStep[] = [
      {
        action: ActionType.APPROVE_BUILDER_FEE,
        typedData: {
          domain,
          primaryType: HL_PRIMARY_TYPE_APPROVE_BUILDER_FEE,
          types: {
            [HL_PRIMARY_TYPE_APPROVE_BUILDER_FEE]: [
              { name: 'maxFeeRate', type: 'string' },
            ],
          },
          message: { maxFeeRate: '0.1%' },
        },
      },
      {
        action: ActionType.PLACE_ORDER,
        typedData: {
          domain,
          primaryType: 'Agent',
          types: { Agent: [{ name: 'source', type: 'string' }] },
          message: { source: 'a' },
        },
      },
    ]
    const { client, provider, sign, submitted } = fixture(steps)
    await provider.importAgent(address, `0x${'44'.repeat(32)}`)
    await client.placeOrder({
      provider: provider.type,
      address,
      market: { marketId: 'test', categoryId: 'hyperliquid' },
      side: OrderSide.BUY,
      type: OrderType.MARKET,
      price: '1',
      size: '1',
    })
    expect(sign).toHaveBeenCalledOnce()
    expect(submitted).toEqual([
      [ActionType.APPROVE_BUILDER_FEE, ActionType.PLACE_ORDER],
    ])
  })
})
