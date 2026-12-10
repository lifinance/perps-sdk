import {
  createMemoryStorage,
  ETHEREUM_NATIVE_GAS,
  ETHEREUM_USDC,
  LIGHTER_USDC,
  PerpsClient,
  ROBINHOOD_NATIVE_GAS,
  ROBINHOOD_USDG,
} from '@lifi/perps-sdk'
import {
  ActionRelay,
  ActionType,
  type EvmCall,
  type EvmTxActionStep,
  type ExecuteActionRequest,
  PerpsErrorCode,
  PerpsSigner,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import {
  createWalletClient,
  custom,
  encodeFunctionData,
  erc20Abi,
  parseAbi,
} from 'viem'
import { mainnet, robinhood } from 'viem/chains'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { LIGHTER_PROVIDER_KEY, LIGHTER_RH_PROVIDER_KEY } from './constants.js'
import { lighterDepositFlow } from './depositFlow.js'
import { lighterProvider, lighterRhProvider } from './LighterProvider.js'

describe('lighterDepositFlow', () => {
  it('swaps into venue USDC when the mainnet account exists', () => {
    expect(lighterDepositFlow(LIGHTER_PROVIDER_KEY, true)).toEqual({
      kind: 'lifiSwap',
      destination: LIGHTER_USDC,
    })
  })

  it('opens a mainnet account with an Ethereum USDC pipeline', () => {
    expect(lighterDepositFlow(LIGHTER_PROVIDER_KEY, false)).toEqual({
      kind: 'venueDepositPipeline',
      chainId: ETHEREUM_USDC.chainId,
      gasAsset: ETHEREUM_NATIVE_GAS,
      collateral: ETHEREUM_USDC,
      bridgeAction: ActionType.DEPOSIT,
      gasUnits: { approve: 55_546, deposit: 288_649 },
    })
  })

  it.each([
    ['exists', true],
    ['does not exist', false],
  ])('deposits Robinhood USDG through the venue when the account %s', (_, accountExists) => {
    expect(lighterDepositFlow(LIGHTER_RH_PROVIDER_KEY, accountExists)).toEqual({
      kind: 'venueDepositPipeline',
      chainId: ROBINHOOD_USDG.chainId,
      gasAsset: ROBINHOOD_NATIVE_GAS,
      collateral: ROBINHOOD_USDG,
      bridgeAction: ActionType.DEPOSIT,
      gasUnits: { approve: 58_356, deposit: 294_026 },
    })
  })
})

describe('Lighter deposit execution', () => {
  const address = '0x1111111111111111111111111111111111111111'
  const other = '0x2222222222222222222222222222222222222222'
  const hash = `0x${'33'.repeat(32)}` as const
  const amount = '20000000'
  const apiUrl = 'https://perps.fixture.invalid'

  afterEach(() => vi.unstubAllGlobals())

  function fixture(
    provider: typeof lighterProvider,
    chain: typeof mainnet | typeof robinhood,
    tokenAddress: EvmCall['to'],
    contract: EvmCall['to'],
    includeApproval: boolean,
    signingMethod = SigningMethod.EVM_TX
  ) {
    const plugin = provider({ storage: createMemoryStorage() })
    const steps: EvmTxActionStep[] = []
    if (includeApproval) {
      steps.push({
        action: ActionType.DEPOSIT,
        txParams: {
          chainId: chain.id,
          to: tokenAddress,
          functionName: 'approve',
          args: [contract, amount],
          abi: parseAbi(['function approve(address spender, uint128 amount)']),
        },
      })
    }
    steps.push({
      action: ActionType.DEPOSIT,
      txParams: {
        chainId: chain.id,
        to: contract,
        functionName: 'deposit',
        args: [address, 3, 0, amount],
        abi: parseAbi(['function deposit(address,uint16,uint8,uint128)']),
      },
    })
    const params = { amount, chainId: chain.id, tokenAddress }
    const submit = vi.fn<(request: ExecuteActionRequest) => void>()
    vi.stubGlobal('fetch', async (input: string, init?: RequestInit) => {
      switch (input) {
        case `${apiUrl}/providers`:
          return Response.json({
            providers: [
              {
                key: plugin.type,
                setup: [],
                actions: [
                  {
                    type: ActionType.DEPOSIT,
                    signer: PerpsSigner.USER,
                    signingMethod,
                    relay: ActionRelay.API,
                  },
                ],
              },
            ],
          })
        case `${apiUrl}/createAction`:
          return Response.json({ actions: steps })
        case `${apiUrl}/executeAction`: {
          const request: ExecuteActionRequest = JSON.parse(String(init?.body))
          submit(request)
          return Response.json({
            results: request.actions.map((step) => ({
              action: step.action,
              status: UserActionStatus.Submitted,
            })),
          })
        }
        default:
          throw new Error(`Unexpected request: ${input}`)
      }
    })
    const rpc = vi.fn(async ({ method }: { method: string }) => {
      if (method === 'eth_getTransactionReceipt') {
        return { transactionHash: hash, status: '0x1', blockNumber: '0x1' }
      }
      throw new Error(`Unexpected wallet request: ${method}`)
    })
    const wallet = createWalletClient({
      account: address,
      chain,
      transport: custom({ request: rpc }),
    })
    const write = vi.spyOn(wallet, 'writeContract').mockResolvedValue(hash)
    const client = new PerpsClient({ apiUrl, providers: [plugin] })
    client.setUserWallet(wallet)
    return {
      steps,
      submit,
      write,
      rpc,
      run: () =>
        client.execute({
          provider: plugin.type,
          address,
          action: ActionType.DEPOSIT,
          params,
        }),
    }
  }

  describe.each([
    [
      lighterProvider,
      mainnet,
      ETHEREUM_USDC.address,
      '0x3B4D794a66304F130a4Db8F2551B0070dfCf5ca7',
    ],
    [
      lighterRhProvider,
      robinhood,
      ROBINHOOD_USDG.address,
      '0x94bAB9693Ba2f6358507eFfcbd372b0660AFfF9d',
    ],
  ] as const)('on $1.name', (provider, chain, token, contract) => {
    it.each([
      true,
      false,
    ])('uses the SDK ABI for a valid deposit (approval: %s)', async (includeApproval) => {
      const { write, submit, run } = fixture(
        provider,
        chain,
        token,
        contract,
        includeApproval
      )
      const result = await run()
      const calls = write.mock.calls.map(([call]) => ({
        address: call.address,
        functionName: call.functionName,
        data: encodeFunctionData(call),
      }))
      const depositData = encodeFunctionData({
        abi: parseAbi([
          'function deposit(address,uint16,uint8,uint256) payable',
        ]),
        functionName: 'deposit',
        args: [address, 3, 0, BigInt(amount)],
      })
      expect(calls.map((call) => [call.address, call.functionName])).toEqual([
        ...(includeApproval ? [[token, 'approve']] : []),
        [contract, 'deposit'],
      ])
      if (includeApproval) {
        expect(calls[0].data).toBe(
          encodeFunctionData({
            abi: erc20Abi,
            functionName: 'approve',
            args: [contract, BigInt(amount)],
          })
        )
      }
      expect(calls.at(-1)?.data).toBe(depositData)
      expect(result.results).toHaveLength(includeApproval ? 2 : 1)
      expect(submit).toHaveBeenCalledOnce()
    })

    it.each<[string, number, (tx: EvmCall) => Partial<EvmCall>]>([
      ['chain', 1, () => ({ chainId: 99 })],
      ['token', 0, () => ({ to: other })],
      ['contract', 1, () => ({ to: other })],
      ['approval spender', 0, () => ({ args: [other, amount] })],
      ['approval amount', 0, (tx) => ({ args: [tx.args[0], '20000001'] })],
      ['recipient', 1, (tx) => ({ args: [other, ...tx.args.slice(1)] })],
      ['asset index', 1, () => ({ args: [address, 4, 0, amount] })],
      ['route', 1, () => ({ args: [address, 3, 1, amount] })],
      ['deposit amount', 1, () => ({ args: [address, 3, 0, '19999999'] })],
      ['operation', 1, () => ({ functionName: 'unknown' })],
    ])('refuses a different %s before the first wallet call', async (_label, index, change) => {
      const { steps, submit, write, rpc, run } = fixture(
        provider,
        chain,
        token,
        contract,
        true
      )
      const tx = steps[index].txParams
      Object.assign(tx, change(tx))
      await expect(run()).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
      })
      expect(write).not.toHaveBeenCalled()
      expect(rpc).not.toHaveBeenCalled()
      expect(submit).not.toHaveBeenCalled()
    })

    it('refuses a batch with a different action before the first wallet call', async () => {
      const { steps, write, rpc, run } = fixture(
        provider,
        chain,
        token,
        contract,
        true
      )
      steps[1].action = ActionType.PLACE_ORDER
      await expect(run()).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
      })
      expect(write).not.toHaveBeenCalled()
      expect(rpc).not.toHaveBeenCalled()
    })

    it('refuses a deposit that declares a different signing method', async () => {
      const { write, rpc, run } = fixture(
        provider,
        chain,
        token,
        contract,
        true,
        SigningMethod.EIP712
      )
      await expect(run()).rejects.toMatchObject({
        code: PerpsErrorCode.ValidationError,
      })
      expect(write).not.toHaveBeenCalled()
      expect(rpc).not.toHaveBeenCalled()
    })
  })
})
