import { PerpsExecutionError, type SignActionProgress } from '@lifi/perps-sdk'
import {
  ActionType,
  type EvmTxActionStep,
  type EvmTxSignedActionStep,
  PerpsErrorCode,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import { type Chain, createWalletClient, custom } from 'viem'
import { privateKeyToAccount } from 'viem/accounts'
import { arbitrum, base, mainnet } from 'viem/chains'
import { describe, expect, it, vi } from 'vitest'
import { ADDRESS, makeDeps } from '../../test/signActionsFixtures.js'
import {
  type LighterSignActionsDeps,
  lighterSignActions,
} from './signActions.js'

function deps_(): LighterSignActionsDeps {
  return makeDeps().deps
}

describe('lighterSignActions', () => {
  describe('EVM_TX — sequential broadcast with receipt confirmation', () => {
    const ACCOUNT = privateKeyToAccount(`0x${'11'.repeat(32)}`)

    /**
     * A wallet client backed by a `custom` transport that records the order of
     * `eth_sendRawTransaction` (broadcast) vs `eth_getTransactionReceipt`
     * (confirmation) calls, assigns each broadcast leg a distinct hash, and
     * returns the per-leg receipt status the test prescribes.
     */
    function makeRecordingWallet(
      legStatuses: ('0x1' | '0x0')[],
      chain: Chain = arbitrum
    ) {
      const order: string[] = []
      const broadcastHashes: string[] = []
      let broadcastIndex = 0

      async function request({ method }: { method: string }): Promise<unknown> {
        switch (method) {
          case 'eth_chainId':
            return `0x${chain.id.toString(16)}`
          case 'eth_getTransactionCount':
            return `0x${broadcastIndex.toString(16)}`
          case 'eth_estimateGas':
            return '0x5208'
          case 'eth_maxPriorityFeePerGas':
            return '0x1'
          case 'eth_getBlockByNumber':
            return {
              baseFeePerGas: '0x1',
              number: '0x1',
              timestamp: '0x1',
              gasLimit: '0x1',
              hash: `0x${'00'.repeat(32)}`,
            }
          case 'eth_sendRawTransaction': {
            const hash = `0x${(broadcastIndex + 1)
              .toString(16)
              .padStart(64, '0')}`
            order.push(`broadcast:${broadcastIndex}`)
            broadcastHashes.push(hash)
            broadcastIndex += 1
            return hash
          }
          case 'eth_getTransactionReceipt': {
            const leg = broadcastHashes.length - 1
            order.push(`receipt:${leg}`)
            return {
              transactionHash: broadcastHashes[leg],
              blockNumber: '0x10',
              blockHash: `0x${'bb'.repeat(32)}`,
              status: legStatuses[leg],
              from: ACCOUNT.address,
              to: `0x${'22'.repeat(20)}`,
              cumulativeGasUsed: '0x1',
              gasUsed: '0x1',
              effectiveGasPrice: '0x1',
              logs: [],
              logsBloom: `0x${'00'.repeat(256)}`,
              contractAddress: null,
              transactionIndex: '0x0',
              type: '0x2',
            }
          }
          default:
            return null
        }
      }

      const wallet = createWalletClient({
        account: ACCOUNT,
        chain,
        transport: custom({ request }),
      })
      return { wallet, order, broadcastHashes, request }
    }

    function makeStep(functionName: string): EvmTxActionStep {
      return {
        action: ActionType.DEPOSIT,
        txParams: {
          chainId: arbitrum.id,
          to: `0x${'22'.repeat(20)}`,
          functionName,
          args:
            functionName === 'deposit'
              ? [`0x${'33'.repeat(20)}`, 3, 0, 100n]
              : [`0x${'33'.repeat(20)}`, 100n],
          abi: [
            'function approve(address spender, uint256 amount) returns (bool)',
            'function deposit(address to, uint16 assetIndex, uint8 routeType, uint256 amount) payable',
          ],
        },
      }
    }

    it('awaits each leg receipt before broadcasting the next (strict order)', async () => {
      const { wallet, order, broadcastHashes } = makeRecordingWallet([
        '0x1',
        '0x1',
      ])
      const steps = [makeStep('approve'), makeStep('deposit')]

      const result = (
        await lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          steps,
          ADDRESS,
          { userWallet: wallet }
        )
      ).signed as EvmTxSignedActionStep[]

      expect(order).toEqual([
        'broadcast:0',
        'receipt:0',
        'broadcast:1',
        'receipt:1',
      ])
      expect(result).toHaveLength(2)
      expect(result.map((r) => r.txHash)).toEqual(broadcastHashes)
    })

    it('emits submitted then confirmed progress for each leg', async () => {
      const { wallet, broadcastHashes } = makeRecordingWallet(['0x1', '0x1'])
      const steps = [makeStep('approve'), makeStep('deposit')]
      const progress: SignActionProgress[] = []

      await lighterSignActions(deps_(), SigningMethod.EVM_TX, steps, ADDRESS, {
        userWallet: wallet,
        onProgress: (event) => progress.push(event),
      })

      expect(progress.map((p) => [p.index, p.functionName, p.status])).toEqual([
        [0, 'approve', 'submitted'],
        [0, 'approve', 'confirmed'],
        [1, 'deposit', 'submitted'],
        [1, 'deposit', 'confirmed'],
      ])
      expect(progress.every((p) => p.total === 2)).toBe(true)
      expect(progress[0]?.txHash).toBe(broadcastHashes[0])
      expect(progress[3]?.txHash).toBe(broadcastHashes[1])
    })

    it.each([
      { phase: 'submitted', status: UserActionStatus.Submitted, index: 0 },
      { phase: 'confirmed', status: UserActionStatus.Accepted, index: 0 },
      { phase: 'submitted', status: UserActionStatus.Submitted, index: 1 },
      { phase: 'confirmed', status: UserActionStatus.Accepted, index: 1 },
    ])('retains leg $index as $status when its $phase callback throws', async ({
      phase,
      status,
      index,
    }) => {
      const { wallet, order, broadcastHashes } = makeRecordingWallet([
        '0x1',
        '0x1',
        '0x1',
      ])
      const callbackError = new Error('progress callback failed')
      const error = await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        [makeStep('approve'), makeStep('deposit'), makeStep('deposit')],
        ADDRESS,
        {
          userWallet: wallet,
          onProgress: (event) => {
            if (event.index === index && event.status === phase) {
              throw callbackError
            }
          },
        }
      ).catch((cause: unknown) => cause)

      expect(error).toBeInstanceOf(PerpsExecutionError)
      if (!(error instanceof PerpsExecutionError)) {
        throw new Error('Expected the callback failure to retain execution')
      }
      expect(error.cause).toBe(callbackError)
      expect(error.response.results).toEqual([
        ...(index === 1
          ? [
              {
                action: ActionType.DEPOSIT,
                status: UserActionStatus.Accepted,
                txHash: broadcastHashes[0],
              },
            ]
          : []),
        {
          action: ActionType.DEPOSIT,
          status,
          txHash: broadcastHashes[index],
        },
      ])
      expect(broadcastHashes).toHaveLength(index + 1)
      expect(order).toEqual([
        ...(index === 1 ? ['broadcast:0', 'receipt:0'] : []),
        `broadcast:${index}`,
        ...(phase === 'confirmed' ? [`receipt:${index}`] : []),
      ])
    })

    it('does not emit a confirmed progress for a reverted leg', async () => {
      const { wallet } = makeRecordingWallet(['0x0', '0x1'])
      const steps = [makeStep('approve'), makeStep('deposit')]
      const progress: SignActionProgress[] = []

      await lighterSignActions(deps_(), SigningMethod.EVM_TX, steps, ADDRESS, {
        userWallet: wallet,
        onProgress: (event) => progress.push(event),
      })

      // Leg 0 broadcast, then reverted: submitted only, no confirmed, no leg 1.
      expect(progress.map((p) => [p.index, p.status])).toEqual([
        [0, 'submitted'],
      ])
    })

    it('aborts the sequence when leg 1 reverts and never broadcasts leg 2', async () => {
      const { wallet, order, broadcastHashes } = makeRecordingWallet([
        '0x0',
        '0x1',
      ])
      const steps = [makeStep('approve'), makeStep('deposit')]

      const result = await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        steps,
        ADDRESS,
        { userWallet: wallet }
      )

      expect(order).toEqual(['broadcast:0', 'receipt:0'])
      expect(result).toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.DEPOSIT,
            status: UserActionStatus.Failed,
            txHash: broadcastHashes[0],
            errorCode: PerpsErrorCode.SDKError,
            error: expect.stringMatching(/revert/i),
          },
        ],
      })
    })

    it('reports the confirmed legs and the reverted leg, and sends nothing to the backend', async () => {
      const { wallet, order, broadcastHashes } = makeRecordingWallet([
        '0x1',
        '0x0',
        '0x1',
      ])
      const steps = [
        makeStep('approve'),
        makeStep('deposit'),
        makeStep('deposit'),
      ]

      const result = await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        steps,
        ADDRESS,
        { userWallet: wallet }
      )

      expect(order).toEqual([
        'broadcast:0',
        'receipt:0',
        'broadcast:1',
        'receipt:1',
      ])
      expect(result.signed).toEqual([])
      expect(result.executed).toEqual([
        {
          action: ActionType.DEPOSIT,
          status: UserActionStatus.Accepted,
          txHash: broadcastHashes[0],
        },
        expect.objectContaining({
          status: UserActionStatus.Failed,
          txHash: broadcastHashes[1],
          errorCode: PerpsErrorCode.SDKError,
        }),
      ])
    })

    it('reports an Indeterminate leg when every receipt read fails until the timeout', async () => {
      const { request, broadcastHashes } = makeRecordingWallet(['0x1'])
      const failingWallet = createWalletClient({
        account: ACCOUNT,
        chain: arbitrum,
        transport: custom({
          async request(args) {
            if (args.method === 'eth_getTransactionReceipt') {
              throw new Error('receipt node unreachable')
            }
            return request(args)
          },
        }),
      })

      vi.useFakeTimers()
      let result: Awaited<ReturnType<typeof lighterSignActions>>
      try {
        const pending = lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStep('approve')],
          ADDRESS,
          { userWallet: failingWallet }
        )
        await vi.advanceTimersByTimeAsync(200_000)
        result = await pending
      } finally {
        vi.useRealTimers()
      }

      expect(result).toEqual({
        signed: [],
        executed: [
          {
            action: ActionType.DEPOSIT,
            status: UserActionStatus.Indeterminate,
            txHash: broadcastHashes[0],
            errorCode: PerpsErrorCode.TimeoutError,
            error: expect.stringContaining('could not confirm it was accepted'),
          },
        ],
      })
    })

    it('reports an Indeterminate leg with TimeoutError when the receipt never arrives', async () => {
      vi.useFakeTimers()
      try {
        const { request, broadcastHashes } = makeRecordingWallet(['0x1'])
        const pendingWallet = createWalletClient({
          account: ACCOUNT,
          chain: arbitrum,
          transport: custom({
            async request(args) {
              if (args.method === 'eth_getTransactionReceipt') {
                return null
              }
              if (args.method === 'eth_blockNumber') {
                return '0x10'
              }
              return request(args)
            },
          }),
        })

        const pending = lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStep('approve')],
          ADDRESS,
          { userWallet: pendingWallet }
        )
        await vi.advanceTimersByTimeAsync(181_000)
        const result = await pending

        expect(result.signed).toEqual([])
        expect(result.executed).toEqual([
          expect.objectContaining({
            status: UserActionStatus.Indeterminate,
            txHash: broadcastHashes[0],
            errorCode: PerpsErrorCode.TimeoutError,
          }),
        ])
      } finally {
        vi.useRealTimers()
      }
    })

    it('throws PerpsExecutionError with the confirmed legs when a later leg fails before broadcast', async () => {
      const { wallet, broadcastHashes } = makeRecordingWallet(['0x1'])
      const steps = [
        makeStepOn(arbitrum.id, 'approve'),
        makeStepOn(base.id, 'deposit'),
      ]

      const error = await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        steps,
        ADDRESS,
        { userWallet: wallet }
      ).catch((e: unknown) => e)

      expect(error).toBeInstanceOf(PerpsExecutionError)
      const executionError = error as PerpsExecutionError
      expect(executionError.response.results).toEqual([
        {
          action: ActionType.DEPOSIT,
          status: UserActionStatus.Accepted,
          txHash: broadcastHashes[0],
        },
      ])
      expect(executionError.cause).toMatchObject({
        code: PerpsErrorCode.SDKError,
        message: expect.stringMatching(/chain/i),
      })
    })

    it('throws a clear error when no end-user wallet is supplied', async () => {
      await expect(
        lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStep('approve')],
          ADDRESS
        )
      ).rejects.toThrow(/end-user wallet/i)
    })

    it('refuses to broadcast when the wallet chain differs from txParams.chainId', async () => {
      // Wallet on mainnet; the step targets arbitrum. Broadcasting here would
      // sign on the wrong chain (the reported bug), so it must throw first.
      const { wallet, order } = makeRecordingWallet(['0x1'], mainnet)

      await expect(
        lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStep('approve')],
          ADDRESS,
          {
            userWallet: wallet,
          }
        )
      ).rejects.toThrow(/chain/i)

      expect(order).toEqual([])
    })

    function makeStepOn(
      chainId: number,
      functionName: string
    ): EvmTxActionStep {
      const step = makeStep(functionName)
      return { ...step, txParams: { ...step.txParams, chainId } }
    }

    const chainById: Record<number, Chain> = {
      [arbitrum.id]: arbitrum,
      [base.id]: base,
    }

    it('switches to each leg target chain, once per leg, when legs target different chains', async () => {
      const switched: number[] = []
      const switchToChain = vi.fn(async (chainId: number) => {
        switched.push(chainId)
        return makeRecordingWallet(['0x1'], chainById[chainId]).wallet
      })
      // Wallet starts on mainnet; both legs target other chains.
      const { wallet } = makeRecordingWallet([], mainnet)
      const steps = [
        makeStepOn(arbitrum.id, 'approve'),
        makeStepOn(base.id, 'deposit'),
      ]

      const result = (
        await lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          steps,
          ADDRESS,
          { userWallet: wallet, switchToChain }
        )
      ).signed as EvmTxSignedActionStep[]

      expect(switchToChain).toHaveBeenCalledTimes(2)
      expect(switched).toEqual([arbitrum.id, base.id])
      expect(result).toHaveLength(2)
    })

    it('does not call the switcher for a leg already on the wallet chain', async () => {
      const switchToChain = vi.fn(
        async (chainId: number) =>
          makeRecordingWallet(['0x1'], chainById[chainId]).wallet
      )
      const { wallet } = makeRecordingWallet(['0x1'], arbitrum)

      await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        [makeStepOn(arbitrum.id, 'approve')],
        ADDRESS,
        { userWallet: wallet, switchToChain }
      )

      expect(switchToChain).not.toHaveBeenCalled()
    })

    it('throws on a wrong-chain leg when no switch capability is supplied (local signer)', async () => {
      const { wallet, order } = makeRecordingWallet([], mainnet)

      await expect(
        lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStepOn(arbitrum.id, 'approve')],
          ADDRESS,
          { userWallet: wallet }
        )
      ).rejects.toThrow(/chain/i)

      expect(order).toEqual([])
    })

    it('throws SDKError when the switcher returns a client still on the wrong chain', async () => {
      const switchToChain = vi.fn(
        async () => makeRecordingWallet([], mainnet).wallet
      )
      const { wallet, order } = makeRecordingWallet([], mainnet)

      await expect(
        lighterSignActions(
          deps_(),
          SigningMethod.EVM_TX,
          [makeStepOn(arbitrum.id, 'approve')],
          ADDRESS,
          { userWallet: wallet, switchToChain }
        )
      ).rejects.toThrow(/chain/i)

      expect(switchToChain).toHaveBeenCalledTimes(1)
      expect(order).toEqual([])
    })

    it('does not mutate ctx.userWallet across the switch (transient injection)', async () => {
      const { wallet } = makeRecordingWallet([], mainnet)
      const ctx = {
        userWallet: wallet,
        switchToChain: vi.fn(
          async (chainId: number) =>
            makeRecordingWallet(['0x1'], chainById[chainId]).wallet
        ),
      }

      await lighterSignActions(
        deps_(),
        SigningMethod.EVM_TX,
        [makeStepOn(arbitrum.id, 'approve')],
        ADDRESS,
        ctx
      )

      expect(ctx.userWallet).toBe(wallet)
    })
  })
})
