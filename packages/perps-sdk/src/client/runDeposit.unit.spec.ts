import type {
  ActionResult,
  CreateActionResponse,
  ProvidersResponse,
} from '@lifi/perps-types'
import {
  ActionRelay,
  ActionType,
  DepositStatus,
  PerpsErrorCode,
  PerpsSigner,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import type * as LifiSdk from '@lifi/sdk'
import type {
  ExecutionAction,
  LiFiStep,
  Route,
  RouteExtended,
  SDKClient,
} from '@lifi/sdk'
import {
  createClient,
  executeRoute,
  LiFiErrorCode,
  resumeRoute,
  SDKError,
  stopRouteExecution,
  TransactionError,
} from '@lifi/sdk'
import { isEthereumProvider } from '@lifi/sdk-provider-ethereum'
import { HttpResponse, http } from 'msw'
import {
  type Address,
  createWalletClient,
  custom,
  type Hex,
  UserRejectedRequestError,
  zeroAddress,
} from 'viem'
import { arbitrum, mainnet } from 'viem/chains'
import { afterEach, describe, expect, it, type Mock, vi } from 'vitest'
import { createTestAgentProvider } from '../../test/agentProvider.js'
import { mockProviders, server } from '../../test/handlers.js'
import { createMemoryStorage } from '../storage/storage.js'
import type { StorageAdapter } from '../storage/types.js'
import type { PerpsClientSigner } from '../types/config.js'
import type { DepositPlanReady, DepositStep } from '../types/deposit.js'
import type { DepositRunState } from '../types/depositRun.js'
import type {
  SignActionProgress,
  SignActionsContext,
} from '../types/provider.js'
import {
  ETHEREUM_USDC,
  HYPERLIQUID_USDC,
  LIGHTER_USDC,
} from '../utils/depositAssets.js'
import { DEFAULT_API_URL } from './createPerpsClient.js'
import {
  buildDepositRunStorageKey,
  DEPOSIT_RUN_MAX_AGE_MS,
} from './depositRunRecord.js'
import { PerpsClient } from './PerpsClient.js'
import { DEPOSIT_POLL_INTERVAL_MS } from './runDeposit.js'

vi.mock('@lifi/sdk', async (importOriginal) => {
  const original = await importOriginal<typeof LifiSdk>()
  return {
    ...original,
    createClient: vi.fn(original.createClient),
    executeRoute: vi.fn(),
    resumeRoute: vi.fn(),
    stopRouteExecution: vi.fn(),
  }
})

const address: Address = '0x1234567890123456789012345678901234567890'
const ondoDepositAddress: Address = '0x00000000000000000000000000000000000000aa'
const ARBITRUM_USDC: Address = '0xaf88d065e77c8cC2239327C5EDb3A432268e5831'
const STORAGE_KEY = buildDepositRunStorageKey('venue', address)

const hash = (n: number): Hex => `0x${n.toString(16).padStart(64, '0')}`

const token = (chainId: number, tokenAddress: string) => ({
  chainId,
  address: tokenAddress,
  symbol: 'USDC',
  decimals: 6,
  name: 'USD Coin',
  priceUSD: '1',
})

const lifiStep = (
  from: { chainId: number; tokenAddress: string; amount: string },
  to: { chainId: number; address: string }
): LiFiStep => ({
  id: 'step-1',
  type: 'lifi',
  tool: 'stargate',
  toolDetails: { key: 'stargate', name: 'Stargate', logoURI: '' },
  action: {
    fromChainId: from.chainId,
    fromAmount: from.amount,
    fromToken: token(from.chainId, from.tokenAddress),
    fromAddress: address,
    toChainId: to.chainId,
    toToken: token(to.chainId, to.address),
    toAddress: address,
    slippage: 0.005,
  },
  estimate: {
    tool: 'stargate',
    fromAmount: from.amount,
    toAmount: '99500000',
    toAmountMin: '99000000',
    approvalAddress: zeroAddress,
    executionDuration: 60,
  },
  includedSteps: [],
})

const route = (
  from: { chainId: number; tokenAddress: string; amount: string },
  to: { chainId: number; address: string }
): Route => ({
  id: `route-${from.chainId}-${to.chainId}`,
  insurance: { state: 'NOT_INSURABLE', feeAmountUsd: '0' },
  fromChainId: from.chainId,
  fromAmountUSD: '100',
  fromAmount: from.amount,
  fromToken: token(from.chainId, from.tokenAddress),
  fromAddress: address,
  toChainId: to.chainId,
  toAmountUSD: '99',
  toAmount: '99500000',
  toAmountMin: '99000000',
  toToken: token(to.chainId, to.address),
  toAddress: address,
  gasCostUSD: '0.5',
  steps: [lifiStep(from, to)],
})

const arbitrumUsdc = {
  chainId: 42161,
  tokenAddress: ARBITRUM_USDC,
  amount: '100000000',
}

/** `route` as LI.FI reports it with one `CROSS_CHAIN` action in `status`. */
const executedRoute = (
  base: Route,
  action: Partial<ExecutionAction> & { status: ExecutionAction['status'] }
): RouteExtended => ({
  ...base,
  steps: base.steps.map((step) => ({
    ...step,
    execution: {
      startedAt: 1,
      status: action.status === 'DONE' ? 'DONE' : 'PENDING',
      actions: [{ type: 'CROSS_CHAIN', ...action }],
    },
  })),
})

const plan = (
  steps: DepositStep[],
  overrides: Partial<DepositPlanReady> = {}
): DepositPlanReady => ({
  kind: 'ready',
  provider: 'venue',
  address,
  flow: { kind: 'lifiSwap', destination: HYPERLIQUID_USDC },
  createsAccount: false,
  steps,
  ...overrides,
})

const rawTransfer: DepositStep = {
  kind: 'rawTransfer',
  chainId: ETHEREUM_USDC.chainId,
  tokenAddress: ETHEREUM_USDC.address,
  amount: '100000000',
  toAddress: ondoDepositAddress,
}

const venueDeposit: DepositStep = {
  kind: 'venueDeposit',
  chainId: ETHEREUM_USDC.chainId,
  tokenAddress: ETHEREUM_USDC.address,
  amount: '100000000',
}

interface Wallet {
  wallet: PerpsClientSigner
  /** The `eth_sendTransaction` params, in order. */
  sent: { to?: string; data?: string }[]
  /** The receipt status of a hash, or absent while the receipt is not mined. */
  receipts: Map<string, '0x0' | '0x1'>
  /** The number of `eth_getTransactionReceipt` reads so far. */
  receiptReads: () => number
}

/**
 * A JSON-RPC wallet on `chainId` whose transport answers from memory. With
 * `sendError`, `eth_sendTransaction` rejects with it instead of a broadcast.
 */
function createWallet(
  chainId: number,
  options: { account?: Address; sendError?: Error } = {}
): Wallet {
  const sent: Wallet['sent'] = []
  const receipts: Wallet['receipts'] = new Map()
  let nextHash = 1
  let receiptReads = 0
  const request = async ({
    method,
    params,
  }: {
    method: string
    params?: unknown[]
  }) => {
    switch (method) {
      case 'eth_chainId':
        return `0x${chainId.toString(16)}`
      case 'eth_sendTransaction':
        if (options.sendError !== undefined) {
          throw options.sendError
        }
        sent.push(params?.[0] as Wallet['sent'][number])
        return hash(nextHash++)
      case 'eth_getTransactionReceipt': {
        receiptReads++
        const txHash = params?.[0] as string
        const status = receipts.get(txHash)
        return status === undefined
          ? null
          : { transactionHash: txHash, status, blockNumber: '0x1' }
      }
      default:
        throw new Error(`Unexpected RPC method ${method}`)
    }
  }
  const wallet = createWalletClient({
    account: options.account ?? address,
    chain: chainId === mainnet.id ? mainnet : arbitrum,
    transport: custom({ request }),
  })
  return { wallet, sent, receipts, receiptReads: () => receiptReads }
}

interface Venue {
  client: PerpsClient
  storage: StorageAdapter
  accountExists: Mock
  getDepositStatus: Mock
  signActions: Mock
  updates: DepositRunState[]
  onUpdate: (state: DepositRunState) => void
}

function createVenue(
  options: {
    wallet?: PerpsClientSigner
    switchChain?: (chainId: number) => Promise<PerpsClientSigner | undefined>
    storage?: StorageAdapter
    accountExists?: boolean
    hasDepositStatus?: boolean
    depositStatus?: DepositStatus
  } = {}
): Venue {
  const accountExists = vi.fn(async () => options.accountExists ?? true)
  const getDepositStatus = vi.fn(async () => options.depositStatus)
  const plugin = createTestAgentProvider({
    type: 'venue',
    accountExists,
    ...(options.hasDepositStatus === false ? {} : { getDepositStatus }),
  })
  // `bindProvider` spreads the plugin into the runtime provider, so the spy
  // has to be installed before the client is constructed.
  const signActions = vi.spyOn(plugin, 'signActions')
  const storage = options.storage ?? createMemoryStorage()
  const client = new PerpsClient({
    integrator: 'test-app',
    apiKey: 'test-key',
    providers: [plugin],
    storage,
    switchChain: options.switchChain,
  })
  client.setUserWallet(options.wallet ?? createWallet(mainnet.id).wallet)
  const updates: DepositRunState[] = []
  return {
    client,
    storage,
    accountExists,
    getDepositStatus,
    signActions,
    updates,
    onUpdate: (state) => {
      updates.push(state)
    },
  }
}

/** The venue `DEPOSIT` action: an approve leg, then a deposit leg. */
function mockVenueDeposit(collateral = ETHEREUM_USDC): void {
  const providers: ProvidersResponse = {
    providers: [
      {
        ...mockProviders.providers[0],
        key: 'venue',
        setup: [],
        actions: [
          {
            type: ActionType.DEPOSIT,
            signer: PerpsSigner.USER,
            signingMethod: SigningMethod.EVM_TX,
            relay: ActionRelay.API,
          },
        ],
      },
    ],
  }
  const staged: CreateActionResponse = {
    actions: ['approve', 'deposit'].map((functionName) => ({
      action: ActionType.DEPOSIT,
      txParams: {
        chainId: collateral.chainId,
        to: collateral.address,
        functionName,
        args: [],
        abi: [],
      },
    })),
  }
  server.use(
    http.get(`${DEFAULT_API_URL}/providers`, () =>
      HttpResponse.json(providers)
    ),
    http.post(`${DEFAULT_API_URL}/createAction`, () =>
      HttpResponse.json(staged)
    )
  )
}

/** Sign the two venue legs: report each leg, then the given results. */
function signVenueLegs(
  venue: Venue,
  results: (txHashes: Hex[]) => ActionResult[],
  chainId = ETHEREUM_USDC.chainId
): Hex[] {
  const txHashes = [hash(11), hash(12)]
  venue.signActions.mockImplementation(
    async (
      _method: SigningMethod,
      _steps: unknown[],
      _address: Address,
      ctx?: SignActionsContext
    ) => {
      for (const [index, functionName] of ['approve', 'deposit'].entries()) {
        for (const status of ['submitted', 'confirmed'] as const) {
          ctx?.onProgress?.({
            index,
            total: 2,
            action: ActionType.DEPOSIT,
            functionName,
            chainId,
            status,
            txHash: txHashes[index],
          })
        }
      }
      return { signed: [], executed: results(txHashes) }
    }
  )
  return txHashes
}

const accepted = (txHashes: Hex[]): ActionResult[] =>
  txHashes.map((txHash) => ({
    action: ActionType.DEPOSIT,
    status: UserActionStatus.Accepted,
    txHash,
  }))

/** Run `work` under fake timers. */
async function withFakeTimers<T>(work: () => Promise<T>): Promise<T> {
  vi.useFakeTimers()
  try {
    return await work()
  } finally {
    vi.useRealTimers()
  }
}

/** Advance the clock through one poll interval after the `times`th `mock` call. */
async function afterPoll(mock: Mock, times: number): Promise<void> {
  await vi.waitFor(() => expect(mock).toHaveBeenCalledTimes(times))
  await vi.advanceTimersByTimeAsync(DEPOSIT_POLL_INTERVAL_MS)
}

const phases = (updates: DepositRunState[]) =>
  updates.map((state) => state.phase)

const stepStatuses = (updates: DepositRunState[], index = 0) =>
  updates.map((state) => state.steps[index].status)

afterEach(() => {
  vi.mocked(executeRoute).mockReset()
  vi.mocked(resumeRoute).mockReset()
  vi.mocked(stopRouteExecution).mockReset()
})

describe('PerpsClient.executeDeposit', () => {
  describe('lifiSwap step', () => {
    const hyperliquidRoute = route(arbitrumUsdc, HYPERLIQUID_USDC)
    const lifiPlan = plan([{ kind: 'lifiSwap', route: hyperliquidRoute }])

    it('runs the route with executeRoute on the configured wallet and credits it on DONE', async () => {
      const { wallet } = createWallet(arbitrum.id)
      const venue = createVenue({ wallet })
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r, options) => {
        options?.updateRouteHook?.(
          executedRoute(r, { status: 'PENDING', txHash: hash(1) })
        )
        return executedRoute(r, { status: 'DONE', txHash: hash(1) })
      })

      const state = await venue.client.executeDeposit(lifiPlan, {
        onUpdate: venue.onUpdate,
      })

      expect(state).toMatchObject({
        phase: 'credited',
        steps: [{ status: 'sent', txHash: hash(1) }],
      })
      expect(state.steps[0].route?.steps[0].execution?.status).toBe('PENDING')
      expect(stepStatuses(venue.updates)).toEqual([
        'sending',
        'sending',
        'sent',
        'sent',
        'sent',
      ])
      expect(phases(venue.updates)).toEqual([
        'sending',
        'sending',
        'sending',
        'sent',
        'credited',
      ])
      expect(venue.getDepositStatus).not.toHaveBeenCalled()
      expect(venue.accountExists).not.toHaveBeenCalled()
      await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()

      const [lifi, executedRouteArg] = vi.mocked(executeRoute).mock.calls[0]
      expect(executedRouteArg).toEqual(hyperliquidRoute)
      const provider = lifi.providers.find(isEthereumProvider)
      await expect(provider?.getWalletClient?.()).resolves.toBe(wallet)
    })

    it('switches the LI.FI wallet through the switchChain hook', async () => {
      const arbitrumWallet = createWallet(arbitrum.id).wallet
      const switchChain = vi.fn(async () => arbitrumWallet)
      const venue = createVenue({ switchChain })
      let lifi: SDKClient | undefined
      vi.mocked(executeRoute).mockImplementation(async (client, r) => {
        lifi = client
        return executedRoute(r, { status: 'DONE', txHash: hash(1) })
      })

      await venue.client.executeDeposit(lifiPlan)

      const provider = lifi?.providers.find(isEthereumProvider)
      await expect(provider?.options.switchChain?.(arbitrum.id)).resolves.toBe(
        arbitrumWallet
      )
      expect(switchChain).toHaveBeenCalledWith(arbitrum.id)
    })

    it('serializes every reported state', async () => {
      const venue = createVenue()
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r, options) => {
        options?.updateRouteHook?.(
          executedRoute(r, { status: 'PENDING', txHash: hash(1) })
        )
        return executedRoute(r, { status: 'DONE', txHash: hash(1) })
      })

      await venue.client.executeDeposit(lifiPlan, { onUpdate: venue.onUpdate })

      for (const state of venue.updates) {
        expect(JSON.parse(JSON.stringify(state))).toEqual(state)
      }
    })

    it.each([
      false,
      true,
    ])('marks a LI.FI call-bundle rejection (wrapped: %s)', async (wrapped) => {
      const venue = createVenue()
      const message =
        'The wallet has no record of the call bundle. The SDK treats it as never sent.'
      const rejection = new SDKError(
        new TransactionError(LiFiErrorCode.SignatureRejected, message)
      )
      const error = wrapped
        ? new Error(message, {
            cause: new Error(message, { cause: rejection }),
          })
        : rejection
      vi.mocked(executeRoute).mockRejectedValue(error)

      const state = await venue.client.executeDeposit(lifiPlan, {
        onUpdate: venue.onUpdate,
      })

      expect(state).toMatchObject({
        phase: 'failed',
        error: error.message,
        userRejected: true,
        steps: [{ status: 'failed', error: error.message, userRejected: true }],
      })
      expect(venue.updates.at(-1)).toEqual(state)
    })

    it('keeps the error text without a marker when the error has no rejection code', async () => {
      const venue = createVenue()
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r, options) => {
        options?.updateRouteHook?.(executedRoute(r, { status: 'FAILED' }))
        throw new Error('User rejected the request.')
      })

      const state = await venue.client.executeDeposit(lifiPlan, {
        onUpdate: venue.onUpdate,
      })

      expect(state).toMatchObject({
        phase: 'failed',
        error: 'User rejected the request.',
        steps: [{ status: 'failed', error: 'User rejected the request.' }],
      })
      expect(state).not.toHaveProperty('userRejected')
      expect(state.steps[0]).not.toHaveProperty('userRejected')
      await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()
    })

    it('keeps the saved state when the route throws after a broadcast', async () => {
      const venue = createVenue()
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r, options) => {
        options?.updateRouteHook?.(
          executedRoute(r, { status: 'PENDING', txHash: hash(1) })
        )
        throw new Error('RPC unavailable')
      })

      await expect(
        venue.client.executeDeposit(lifiPlan, { onUpdate: venue.onUpdate })
      ).rejects.toThrow('RPC unavailable')

      const saved = await venue.storage.get(STORAGE_KEY)
      expect(JSON.parse(saved ?? 'null')).toMatchObject({
        phase: 'sending',
        steps: [{ status: 'sending', txHash: hash(1) }],
      })
    })

    it('fails when the only broadcast transaction is final-failed', async () => {
      const venue = createVenue()
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r, options) => {
        options?.updateRouteHook?.(
          executedRoute(r, { status: 'FAILED', txHash: hash(1), txFinal: true })
        )
        throw new Error('Transaction reverted')
      })

      const state = await venue.client.executeDeposit(lifiPlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error: 'Transaction reverted',
      })
      await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()
    })

    it('throws when no user wallet is configured', async () => {
      const venue = createVenue()
      venue.client.setUserWallet(undefined)
      vi.mocked(executeRoute).mockImplementation(async (lifi) => {
        await lifi.providers[0].getStepExecutor({ routeId: 'r' })
        throw new Error('unreachable')
      })

      const state = await venue.client.executeDeposit(lifiPlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error:
          'No user wallet configured; call setUserWallet() before a deposit.',
      })
    })

    it('waits for the account when the plan creates it', async () => {
      const venue = createVenue({ accountExists: false })
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r) =>
        executedRoute(r, { status: 'DONE', txHash: hash(1) })
      )
      venue.accountExists
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true)

      const state = await withFakeTimers(async () => {
        const run = venue.client.executeDeposit(
          plan(lifiPlan.steps, { createsAccount: true }),
          { onUpdate: venue.onUpdate }
        )
        await afterPoll(venue.accountExists, 1)
        return run
      })

      expect(state).toMatchObject({ phase: 'credited', accountCreated: true })
      expect(venue.accountExists).toHaveBeenCalledTimes(2)
      expect(
        venue.updates.map((update) => [update.phase, update.accountCreated])
      ).toEqual([
        ['sending', undefined],
        ['sending', undefined],
        ['sent', undefined],
        ['sent', true],
        ['credited', true],
      ])
    })

    it('fails when LI.FI stops the route before a broadcast', async () => {
      const venue = createVenue()
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r) =>
        executedRoute(r, { status: 'PENDING' })
      )

      const state = await venue.client.executeDeposit(lifiPlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error: 'LI.FI stopped the route before it was done.',
        steps: [{ status: 'failed' }],
      })
      await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()
    })

    it('keeps the saved state when LI.FI stops the route after a broadcast', async () => {
      const venue = createVenue()
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r, options) => {
        const pending = executedRoute(r, { status: 'PENDING', txHash: hash(1) })
        options?.updateRouteHook?.(pending)
        return pending
      })

      await expect(venue.client.executeDeposit(lifiPlan)).rejects.toThrow(
        'LI.FI stopped the route before it was done.'
      )

      const saved = await venue.storage.get(STORAGE_KEY)
      expect(JSON.parse(saved ?? 'null')).toMatchObject({
        phase: 'sending',
        steps: [{ status: 'sending', txHash: hash(1) }],
      })
    })
  })

  describe('rawTransfer step', () => {
    const transferPlan = plan([rawTransfer], {
      flow: {
        kind: 'lifiSwap',
        destination: ETHEREUM_USDC,
        toAddress: ondoDepositAddress,
      },
    })

    it('sends an ERC-20 transfer, completes at the receipt, and credits by getDepositStatus', async () => {
      const wallet = createWallet(mainnet.id)
      wallet.receipts.set(hash(1), '0x1')
      const venue = createVenue({ wallet: wallet.wallet })
      venue.getDepositStatus
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(DepositStatus.PENDING)
        .mockResolvedValueOnce(DepositStatus.CREDITED)

      const state = await withFakeTimers(async () => {
        const run = venue.client.executeDeposit(transferPlan, {
          onUpdate: venue.onUpdate,
        })
        await afterPoll(venue.getDepositStatus, 1)
        await afterPoll(venue.getDepositStatus, 2)
        return run
      })

      expect(state).toMatchObject({
        phase: 'credited',
        steps: [{ status: 'sent', txHash: hash(1) }],
      })
      expect(wallet.sent).toEqual([
        expect.objectContaining({
          to: ETHEREUM_USDC.address,
          data: expect.stringMatching(/^0xa9059cbb/),
        }),
      ])
      expect(venue.getDepositStatus).toHaveBeenCalledWith(
        {
          address,
          chainId: ETHEREUM_USDC.chainId,
          txHash: hash(1),
        },
        expect.anything()
      )
      expect(venue.accountExists).not.toHaveBeenCalled()
      expect(phases(venue.updates)).toEqual([
        'sending',
        'sending',
        'sending',
        'sent',
        'credited',
      ])
    })

    it('fails when the transfer reverts', async () => {
      const wallet = createWallet(mainnet.id)
      wallet.receipts.set(hash(1), '0x0')
      const venue = createVenue({ wallet: wallet.wallet })

      const state = await venue.client.executeDeposit(transferPlan)

      expect(state).toMatchObject({
        phase: 'failed',
        steps: [{ status: 'failed', txHash: hash(1) }],
        error: `The transfer transaction ${hash(1)} reverted.`,
      })
      await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()
    })

    it('fails when the venue reports a failure after an unknown deposit status', async () => {
      const wallet = createWallet(mainnet.id)
      wallet.receipts.set(hash(1), '0x1')
      const venue = createVenue({ wallet: wallet.wallet })
      venue.getDepositStatus
        .mockResolvedValueOnce(undefined)
        .mockResolvedValueOnce(DepositStatus.FAILED)

      const state = await withFakeTimers(async () => {
        const run = venue.client.executeDeposit(transferPlan, {
          onUpdate: venue.onUpdate,
        })
        await afterPoll(venue.getDepositStatus, 1)
        return run
      })

      expect(state).toMatchObject({
        phase: 'failed',
        error: 'The venue reports that the deposit failed.',
        steps: [{ status: 'sent' }],
      })
      expect(phases(venue.updates)).toEqual([
        'sending',
        'sending',
        'sending',
        'sent',
        'failed',
      ])
    })

    it('refuses to broadcast on another chain without a switchChain hook', async () => {
      const venue = createVenue({ wallet: createWallet(arbitrum.id).wallet })

      const state = await venue.client.executeDeposit(transferPlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error: expect.stringContaining(
          'Wallet is on chain 42161 but chain 1 is required to broadcast.'
        ),
      })
    })

    it('broadcasts through the wallet that the switchChain hook gives', async () => {
      const ethereumWallet = createWallet(mainnet.id)
      ethereumWallet.receipts.set(hash(1), '0x1')
      const venue = createVenue({
        wallet: createWallet(arbitrum.id).wallet,
        switchChain: vi.fn(async () => ethereumWallet.wallet),
        depositStatus: DepositStatus.CREDITED,
      })

      const state = await venue.client.executeDeposit(transferPlan)

      expect(state.phase).toBe('credited')
      expect(ethereumWallet.sent).toHaveLength(1)
    })

    it('fails before a broadcast when the wallet rejects the transfer', async () => {
      const wallet = createWallet(mainnet.id, {
        sendError: Object.assign(new Error('User rejected the request.'), {
          code: UserRejectedRequestError.code,
        }),
      })
      const venue = createVenue({ wallet: wallet.wallet })

      const state = await venue.client.executeDeposit(transferPlan)

      expect(state).toMatchObject({
        phase: 'failed',
        userRejected: true,
        error: expect.stringContaining('User rejected the request.'),
        steps: [{ status: 'failed', userRejected: true }],
      })
      expect(wallet.sent).toEqual([])
      await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()
    })

    it('refuses to broadcast from another account than the plan address', async () => {
      const wallet = createWallet(mainnet.id, { account: ondoDepositAddress })
      const venue = createVenue({ wallet: wallet.wallet })

      const state = await venue.client.executeDeposit(transferPlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error:
          `Wallet account ${ondoDepositAddress} is not the plan address ${address}. ` +
          'Connect that account before the deposit.',
      })
      expect(wallet.sent).toEqual([])
    })
  })

  describe('venueDeposit step', () => {
    const pipelinePlan = plan([venueDeposit], {
      flow: {
        kind: 'venueDepositPipeline',
        chainId: ETHEREUM_USDC.chainId,
        gasAsset: { ...ETHEREUM_USDC, address: zeroAddress, decimals: 18 },
        collateral: ETHEREUM_USDC,
        bridgeAction: ActionType.DEPOSIT,
      },
    })

    it('runs the DEPOSIT action, reports its legs, and credits by getDepositStatus', async () => {
      mockVenueDeposit()
      const venue = createVenue({ depositStatus: DepositStatus.CREDITED })
      const txHashes = signVenueLegs(venue, accepted)

      const state = await venue.client.executeDeposit(pipelinePlan, {
        onUpdate: venue.onUpdate,
      })

      expect(state).toMatchObject({
        phase: 'credited',
        steps: [
          {
            status: 'sent',
            txHash: txHashes[1],
            legs: [
              { index: 0, status: 'confirmed', txHash: txHashes[0] },
              { index: 1, status: 'confirmed', txHash: txHashes[1] },
            ],
          },
        ],
      })
      expect(venue.signActions).toHaveBeenCalledWith(
        SigningMethod.EVM_TX,
        expect.arrayContaining([
          expect.objectContaining({ action: ActionType.DEPOSIT }),
        ]),
        address,
        expect.objectContaining({ signer: PerpsSigner.USER })
      )
      expect(venue.getDepositStatus).toHaveBeenCalledWith(
        { address, chainId: ETHEREUM_USDC.chainId, txHash: txHashes[1] },
        expect.anything()
      )
      expect(
        venue.updates.map((update) => update.steps[0].legs?.length ?? 0)
      ).toEqual([0, 1, 1, 2, 2, 2, 2, 2])
    })

    it('returns and resumes a confirmed repeat deposit without a venue status read', async () => {
      const collateral = {
        ...ETHEREUM_USDC,
        chainId: arbitrum.id,
        address: ARBITRUM_USDC,
      }
      mockVenueDeposit(collateral)
      const venue = createVenue({
        wallet: createWallet(arbitrum.id).wallet,
        hasDepositStatus: false,
      })
      const [, txHash] = signVenueLegs(venue, accepted, arbitrum.id)
      const repeatPlan = plan(
        [
          {
            kind: 'venueDeposit',
            chainId: arbitrum.id,
            tokenAddress: ARBITRUM_USDC,
            amount: '1000000',
          },
        ],
        {
          flow: {
            kind: 'venueDepositPipeline',
            chainId: arbitrum.id,
            gasAsset: { ...collateral, address: zeroAddress, decimals: 18 },
            collateral,
            bridgeAction: ActionType.DEPOSIT,
          },
        }
      )

      await withFakeTimers(async () => {
        const run = venue.client
          .executeDeposit(repeatPlan)
          .then(async (state) => {
            expect(state).toMatchObject({
              phase: 'sent',
              steps: [{ status: 'sent', txHash }],
            })
            const params = { provider: repeatPlan.provider, address }
            const pending = await venue.client.getPendingDeposit(params)
            expect(pending).toEqual(state)
            if (pending === undefined) {
              throw new Error('The run left no pending deposit.')
            }
            vi.setSystemTime(state.startedAt + DEPOSIT_RUN_MAX_AGE_MS + 1)
            await expect(
              venue.client.getPendingDeposit(params)
            ).resolves.toEqual(state)
            await expect(venue.client.resumeDeposit(pending)).resolves.toEqual(
              state
            )
            await expect(
              venue.client.getPendingDeposit(params)
            ).resolves.toEqual(state)
          })
        const settled = vi.fn()
        void run.then(settled, settled)
        await vi.waitFor(() => expect(settled).toHaveBeenCalledOnce())
        await run
      })
      expect(venue.signActions).toHaveBeenCalledOnce()
    })

    it('marks a viem rejection when the wallet refuses the venue deposit', async () => {
      mockVenueDeposit()
      const venue = createVenue()
      const rejection = new UserRejectedRequestError(new Error('Denied'))
      venue.signActions.mockRejectedValue(rejection)

      const state = await venue.client.executeDeposit(pipelinePlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error: rejection.message,
        userRejected: true,
        steps: [
          { status: 'failed', error: rejection.message, userRejected: true },
        ],
      })
    })

    it('fails when the venue refuses the deposit', async () => {
      mockVenueDeposit()
      const venue = createVenue()
      signVenueLegs(venue, (txHashes) => [
        {
          action: ActionType.DEPOSIT,
          status: UserActionStatus.Accepted,
          txHash: txHashes[0],
        },
        {
          action: ActionType.DEPOSIT,
          status: UserActionStatus.Failed,
          txHash: txHashes[1],
          error: 'The deposit transaction reverted.',
        },
      ])

      const state = await venue.client.executeDeposit(pipelinePlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error: 'The deposit transaction reverted.',
        steps: [{ status: 'failed' }],
      })
      expect(state).not.toHaveProperty('userRejected')
      expect(state.steps[0]).not.toHaveProperty('userRejected')
      expect(venue.getDepositStatus).not.toHaveBeenCalled()
    })

    it('keeps the saved state on an indeterminate result', async () => {
      mockVenueDeposit()
      const venue = createVenue()
      signVenueLegs(venue, (txHashes) => [
        {
          action: ActionType.DEPOSIT,
          status: UserActionStatus.Indeterminate,
          txHash: txHashes[0],
          error: 'The approve could not be confirmed.',
          errorCode: PerpsErrorCode.TimeoutError,
        },
      ])

      await expect(
        venue.client.executeDeposit(pipelinePlan)
      ).rejects.toMatchObject({
        code: PerpsErrorCode.TimeoutError,
        message: 'The approve could not be confirmed.',
      })

      const saved = await venue.storage.get(STORAGE_KEY)
      expect(JSON.parse(saved ?? 'null')).toMatchObject({
        phase: 'sending',
        steps: [{ status: 'sending' }],
      })
    })

    it.each([
      true,
      false,
    ])('credits an account-creating deposit when the account exists (status read: %s)', async (hasDepositStatus) => {
      mockVenueDeposit()
      const venue = createVenue({ accountExists: false, hasDepositStatus })
      signVenueLegs(venue, accepted)
      venue.accountExists
        .mockResolvedValueOnce(false)
        .mockResolvedValueOnce(true)

      const state = await withFakeTimers(async () => {
        const run = venue.client.executeDeposit(
          plan(pipelinePlan.steps, { createsAccount: true }),
          { onUpdate: venue.onUpdate }
        )
        await afterPoll(venue.accountExists, 1)
        return run
      })

      expect(state).toMatchObject({ phase: 'credited', accountCreated: true })
      expect(venue.getDepositStatus).not.toHaveBeenCalled()
      expect(phases(venue.updates).slice(-3)).toEqual([
        'sent',
        'sent',
        'credited',
      ])
    })

    it('fails when the venue stages no step', async () => {
      mockVenueDeposit()
      const venue = createVenue()
      venue.signActions.mockResolvedValue({ signed: [], executed: [] })

      const state = await venue.client.executeDeposit(pipelinePlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error: 'The venue deposit staged no step.',
        steps: [{ status: 'failed' }],
      })
      await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()
    })

    it('fails when the venue reports no transaction hash', async () => {
      mockVenueDeposit()
      const venue = createVenue()
      venue.signActions.mockResolvedValue({
        signed: [],
        executed: [
          { action: ActionType.DEPOSIT, status: UserActionStatus.Accepted },
        ],
      })

      const state = await venue.client.executeDeposit(pipelinePlan)

      expect(state).toMatchObject({
        phase: 'failed',
        error: "Provider 'venue' reported no transaction hash for the deposit.",
      })
      expect(venue.getDepositStatus).not.toHaveBeenCalled()
    })
  })

  describe('step order', () => {
    it('runs a refuel, a fundingSwap, and the venue deposit in order', async () => {
      mockVenueDeposit()
      const venue = createVenue({ depositStatus: DepositStatus.CREDITED })
      signVenueLegs(venue, accepted)
      const refuelRoute = route(arbitrumUsdc, {
        chainId: 1,
        address: zeroAddress,
      })
      const fundingRoute = route(arbitrumUsdc, ETHEREUM_USDC)
      const executed: string[] = []
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r) => {
        executed.push(r.id)
        return executedRoute(r, {
          status: 'DONE',
          txHash: hash(executed.length),
        })
      })

      const state = await venue.client.executeDeposit(
        plan([
          { kind: 'refuel', route: refuelRoute },
          { kind: 'fundingSwap', route: fundingRoute },
          venueDeposit,
        ]),
        { onUpdate: venue.onUpdate }
      )

      expect(executed).toEqual([refuelRoute.id, fundingRoute.id])
      expect(state.steps.map((step) => step.status)).toEqual([
        'sent',
        'sent',
        'sent',
      ])
      expect(state.phase).toBe('credited')
      const firstSending = venue.updates.findIndex(
        (update) => update.steps[2].status === 'sending'
      )
      expect(
        venue.updates[firstSending].steps.map((step) => step.status)
      ).toEqual(['sent', 'sent', 'sending'])
    })

    it('records a later wallet rejection and resumes without repeating the sent step', async () => {
      const message = 'User rejected the request.'
      const wallet = createWallet(mainnet.id, {
        sendError: Object.assign(new Error(message), {
          code: UserRejectedRequestError.code,
        }),
      })
      const venue = createVenue({
        wallet: wallet.wallet,
        depositStatus: DepositStatus.CREDITED,
      })
      const fundingRoute = route(arbitrumUsdc, ETHEREUM_USDC)
      const transferPlan = plan([
        { kind: 'fundingSwap', route: fundingRoute },
        rawTransfer,
      ])
      vi.mocked(executeRoute).mockResolvedValueOnce(
        executedRoute(fundingRoute, { status: 'DONE', txHash: hash(10) })
      )

      await expect(
        venue.client.executeDeposit(transferPlan, { onUpdate: venue.onUpdate })
      ).rejects.toThrow(message)

      const pending = await venue.client.getPendingDeposit({
        provider: 'venue',
        address,
      })
      expect(pending).toEqual(venue.updates.at(-1))
      expect(pending).toMatchObject({
        phase: 'sending',
        error: expect.stringContaining(message),
        userRejected: true,
        steps: [
          { status: 'sent', txHash: hash(10) },
          {
            status: 'failed',
            error: expect.stringContaining(message),
            userRejected: true,
          },
        ],
      })
      if (pending === undefined) {
        throw new Error('The run left no pending deposit.')
      }

      const retryWallet = createWallet(mainnet.id)
      retryWallet.receipts.set(hash(1), '0x1')
      venue.client.setUserWallet(retryWallet.wallet)
      const state = await venue.client.resumeDeposit(pending)

      expect(state.phase).toBe('credited')
      expect(state).not.toHaveProperty('userRejected')
      expect(state).not.toHaveProperty('error')
      expect(state.steps).toEqual([
        { status: 'sent', txHash: hash(10) },
        { status: 'sent', txHash: hash(1) },
      ])
      expect(executeRoute).toHaveBeenCalledTimes(1)
      expect(retryWallet.sent).toHaveLength(1)
      await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()
    })
  })

  describe('abort', () => {
    it('stops the credit poll and keeps the saved state', async () => {
      const wallet = createWallet(mainnet.id)
      wallet.receipts.set(hash(1), '0x1')
      const venue = createVenue({
        wallet: wallet.wallet,
        depositStatus: DepositStatus.PENDING,
      })
      const controller = new AbortController()
      const transferPlan = plan([rawTransfer])

      await withFakeTimers(async () => {
        const run = venue.client.executeDeposit(transferPlan, {
          signal: controller.signal,
        })
        const rejection = expect(run).rejects.toMatchObject({
          name: 'AbortError',
        })
        await afterPoll(venue.getDepositStatus, 1)
        await vi.waitFor(() =>
          expect(venue.getDepositStatus).toHaveBeenCalledTimes(2)
        )
        controller.abort()
        await rejection
      })

      expect(venue.getDepositStatus).toHaveBeenCalledTimes(2)
      const saved = await venue.storage.get(STORAGE_KEY)
      expect(JSON.parse(saved ?? 'null')).toMatchObject({
        phase: 'sent',
        steps: [{ status: 'sent', txHash: hash(1) }],
      })
    })

    it('stops the LI.FI route and keeps the saved state', async () => {
      const venue = createVenue()
      const controller = new AbortController()
      const lifiRoute = route(arbitrumUsdc, HYPERLIQUID_USDC)
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r, options) => {
        const pending = executedRoute(r, { status: 'PENDING', txHash: hash(1) })
        options?.updateRouteHook?.(pending)
        controller.abort()
        return pending
      })

      await expect(
        venue.client.executeDeposit(
          plan([{ kind: 'lifiSwap', route: lifiRoute }]),
          {
            signal: controller.signal,
          }
        )
      ).rejects.toMatchObject({ name: 'AbortError' })

      expect(stopRouteExecution).toHaveBeenCalledWith(lifiRoute)
      const saved = await venue.storage.get(STORAGE_KEY)
      expect(JSON.parse(saved ?? 'null')).toMatchObject({
        phase: 'sending',
        steps: [{ status: 'sending', txHash: hash(1) }],
      })
    })

    it('stops the receipt wait, and a resume waits for the receipt without a second broadcast', async () => {
      const wallet = createWallet(mainnet.id)
      const venue = createVenue({
        wallet: wallet.wallet,
        depositStatus: DepositStatus.CREDITED,
      })
      const controller = new AbortController()

      await withFakeTimers(async () => {
        const run = venue.client.executeDeposit(plan([rawTransfer]), {
          signal: controller.signal,
        })
        const rejection = expect(run).rejects.toMatchObject({
          name: 'AbortError',
        })
        await vi.waitFor(() => expect(wallet.receiptReads()).toBe(1))
        controller.abort()
        await rejection
      })

      const pending = await venue.client.getPendingDeposit({
        provider: 'venue',
        address,
      })
      if (pending === undefined) {
        throw new Error('The aborted run left no pending deposit.')
      }
      expect(pending).toMatchObject({
        phase: 'sending',
        steps: [{ status: 'sending', txHash: hash(1) }],
      })
      wallet.receipts.set(hash(1), '0x1')

      const state = await venue.client.resumeDeposit(pending)

      expect(state).toMatchObject({
        phase: 'credited',
        steps: [{ status: 'sent', txHash: hash(1) }],
      })
      expect(wallet.sent).toHaveLength(1)
    })
  })

  describe('one run per provider and address', () => {
    it('rejects a second run while the first runs, and takes one after it', async () => {
      const wallet = createWallet(mainnet.id)
      const venue = createVenue({
        wallet: wallet.wallet,
        depositStatus: DepositStatus.CREDITED,
      })
      const transferPlan = plan([rawTransfer])

      const first = await withFakeTimers(async () => {
        const run = venue.client.executeDeposit(transferPlan)
        await vi.waitFor(() => expect(wallet.sent).toHaveLength(1))
        await expect(
          venue.client.executeDeposit(transferPlan)
        ).rejects.toMatchObject({
          code: PerpsErrorCode.SDKError,
          message: `A deposit run for venue ${address} is already active on this client.`,
        })
        wallet.receipts.set(hash(1), '0x1')
        await vi.advanceTimersByTimeAsync(DEPOSIT_POLL_INTERVAL_MS)
        return run
      })

      expect(first.phase).toBe('credited')
      expect(wallet.sent).toHaveLength(1)
      wallet.receipts.set(hash(2), '0x1')

      const second = await venue.client.executeDeposit(transferPlan)

      expect(second.phase).toBe('credited')
      expect(wallet.sent).toHaveLength(2)
    })
  })

  describe('storage', () => {
    it('logs a failed write and completes the run', async () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
      const storage = createMemoryStorage()
      vi.spyOn(storage, 'set').mockRejectedValueOnce(
        new Error('The quota is exceeded.')
      )
      const wallet = createWallet(mainnet.id)
      wallet.receipts.set(hash(1), '0x1')
      const venue = createVenue({
        wallet: wallet.wallet,
        storage,
        depositStatus: DepositStatus.CREDITED,
      })

      const state = await venue.client.executeDeposit(plan([rawTransfer]))

      expect(state.phase).toBe('credited')
      expect(warn).toHaveBeenCalledTimes(1)
      expect(warn).toHaveBeenCalledWith(
        '[perps-sdk] Saving the deposit run failed.',
        expect.any(Error)
      )
      await expect(storage.get(STORAGE_KEY)).resolves.toBeNull()
      warn.mockRestore()
    })
  })

  describe('LI.FI client', () => {
    it('loads the client again after a failed load', async () => {
      const venue = createVenue()
      vi.mocked(createClient).mockImplementationOnce(() => {
        throw new Error('The chunk did not load.')
      })
      vi.mocked(executeRoute).mockImplementation(async (_lifi, r) =>
        executedRoute(r, { status: 'DONE', txHash: hash(1) })
      )
      const lifiPlan = plan([
        { kind: 'lifiSwap', route: route(arbitrumUsdc, HYPERLIQUID_USDC) },
      ])

      await expect(venue.client.executeDeposit(lifiPlan)).rejects.toThrow(
        'The chunk did not load.'
      )
      await expect(
        venue.client.executeDeposit(lifiPlan)
      ).resolves.toMatchObject({ phase: 'credited' })
    })
  })
})

describe('PerpsClient.resumeDeposit', () => {
  const lifiRoute = route(arbitrumUsdc, LIGHTER_USDC)

  /** Save `state` as a run would, and give the state that a resume takes. */
  async function savedState(
    venue: Venue,
    state: Omit<DepositRunState, 'startedAt'> & { startedAt?: number }
  ): Promise<DepositRunState> {
    const saved = { startedAt: Date.now(), ...state }
    await venue.storage.set(STORAGE_KEY, JSON.stringify(saved))
    return saved
  }

  /** One of the two venue legs, as `signVenueLegs` reports it. */
  const leg = (
    index: 0 | 1,
    status: SignActionProgress['status'],
    txHash: Hex
  ): SignActionProgress => ({
    index,
    total: 2,
    action: ActionType.DEPOSIT,
    functionName: index === 0 ? 'approve' : 'deposit',
    chainId: 1,
    status,
    txHash,
  })

  it('resumes a sending LI.FI step with resumeRoute, not a second executeRoute', async () => {
    const venue = createVenue()
    const pending = executedRoute(lifiRoute, {
      status: 'PENDING',
      txHash: hash(1),
    })
    const saved = await savedState(venue, {
      plan: plan([{ kind: 'lifiSwap', route: lifiRoute }]),
      steps: [{ status: 'sending', txHash: hash(1), route: pending }],
      phase: 'sending',
    })
    vi.mocked(resumeRoute).mockImplementation(async (_lifi, r) =>
      executedRoute(r, { status: 'DONE', txHash: hash(1) })
    )

    const pendingDeposit = await venue.client.getPendingDeposit({
      provider: 'venue',
      address,
    })
    expect(pendingDeposit).toEqual(saved)
    const state = await venue.client.resumeDeposit(saved, {
      onUpdate: venue.onUpdate,
    })

    expect(state.phase).toBe('credited')
    expect(resumeRoute).toHaveBeenCalledWith(
      expect.anything(),
      pending,
      expect.anything()
    )
    expect(executeRoute).not.toHaveBeenCalled()
    expect(phases(venue.updates)).toEqual([
      'sending',
      'sending',
      'sent',
      'credited',
    ])
  })

  it('credits a saved sent LI.FI deposit without a venue status read', async () => {
    const venue = createVenue({ hasDepositStatus: false })
    const txHash = hash(1)
    const saved = await savedState(venue, {
      plan: plan([{ kind: 'lifiSwap', route: lifiRoute }]),
      steps: [
        {
          status: 'sent',
          txHash,
          route: executedRoute(lifiRoute, { status: 'DONE', txHash }),
        },
      ],
      phase: 'sent',
    })

    await expect(venue.client.resumeDeposit(saved)).resolves.toEqual({
      ...saved,
      phase: 'credited',
    })
    await expect(
      venue.client.getPendingDeposit({ provider: saved.plan.provider, address })
    ).resolves.toBeUndefined()
    expect(resumeRoute).not.toHaveBeenCalled()
    expect(executeRoute).not.toHaveBeenCalled()
  })

  it('resumes a sending raw transfer at its receipt, not a second broadcast', async () => {
    const wallet = createWallet(mainnet.id)
    wallet.receipts.set(hash(7), '0x1')
    const venue = createVenue({
      wallet: wallet.wallet,
      depositStatus: DepositStatus.CREDITED,
    })
    const saved = await savedState(venue, {
      plan: plan([rawTransfer]),
      steps: [{ status: 'sending', txHash: hash(7) }],
      phase: 'sending',
    })

    const state = await venue.client.resumeDeposit(saved)

    expect(state).toMatchObject({
      phase: 'credited',
      steps: [{ status: 'sent', txHash: hash(7) }],
    })
    expect(wallet.sent).toEqual([])
  })

  it('resumes a submitted venue deposit leg at its receipt', async () => {
    const wallet = createWallet(mainnet.id)
    wallet.receipts.set(hash(12), '0x1')
    const venue = createVenue({
      wallet: wallet.wallet,
      depositStatus: DepositStatus.CREDITED,
    })
    const saved = await savedState(venue, {
      plan: plan([venueDeposit]),
      steps: [
        {
          status: 'sending',
          legs: [
            {
              index: 0,
              total: 2,
              action: ActionType.DEPOSIT,
              functionName: 'approve',
              chainId: 1,
              status: 'confirmed',
              txHash: hash(11),
            },
            {
              index: 1,
              total: 2,
              action: ActionType.DEPOSIT,
              functionName: 'deposit',
              chainId: 1,
              status: 'submitted',
              txHash: hash(12),
            },
          ],
        },
      ],
      phase: 'sending',
    })

    const state = await venue.client.resumeDeposit(saved)

    expect(state).toMatchObject({
      phase: 'credited',
      steps: [
        {
          status: 'sent',
          txHash: hash(12),
          legs: [{ status: 'confirmed' }, { status: 'confirmed' }],
        },
      ],
    })
    expect(venue.signActions).not.toHaveBeenCalled()
  })

  it('stages the missing venue legs after a submitted approve leg confirms', async () => {
    mockVenueDeposit()
    const wallet = createWallet(mainnet.id)
    wallet.receipts.set(hash(11), '0x1')
    const venue = createVenue({
      wallet: wallet.wallet,
      depositStatus: DepositStatus.CREDITED,
    })
    const txHashes = signVenueLegs(venue, accepted)
    const saved = await savedState(venue, {
      plan: plan([venueDeposit]),
      steps: [
        {
          status: 'sending',
          legs: [
            {
              index: 0,
              total: 2,
              action: ActionType.DEPOSIT,
              functionName: 'approve',
              chainId: 1,
              status: 'submitted',
              txHash: hash(11),
            },
          ],
        },
      ],
      phase: 'sending',
    })

    const state = await venue.client.resumeDeposit(saved)

    expect(state).toMatchObject({
      phase: 'credited',
      steps: [{ status: 'sent', txHash: txHashes[1] }],
    })
    expect(venue.signActions).toHaveBeenCalledTimes(1)
  })

  it('resumes a sent run at the credit poll', async () => {
    const venue = createVenue({ depositStatus: DepositStatus.CREDITED })
    const saved = await savedState(venue, {
      plan: plan([rawTransfer]),
      steps: [{ status: 'sent', txHash: hash(1) }],
      phase: 'sent',
    })

    const state = await venue.client.resumeDeposit(saved, {
      onUpdate: venue.onUpdate,
    })

    expect(state.phase).toBe('credited')
    expect(phases(venue.updates)).toEqual(['credited'])
    expect(venue.signActions).not.toHaveBeenCalled()
    await expect(venue.storage.get(STORAGE_KEY)).resolves.toBeNull()
  })

  it('resumes a sent account-creating run with its accountCreated flag', async () => {
    const venue = createVenue({ accountExists: false })
    vi.mocked(executeRoute).mockImplementation(async (_lifi, r) =>
      executedRoute(r, { status: 'DONE', txHash: hash(1) })
    )
    const saved = await savedState(venue, {
      plan: plan([{ kind: 'lifiSwap', route: lifiRoute }], {
        createsAccount: true,
      }),
      steps: [{ status: 'sent', txHash: hash(1) }],
      phase: 'sent',
      accountCreated: true,
    })

    const state = await venue.client.resumeDeposit(saved)

    expect(state).toMatchObject({ phase: 'credited', accountCreated: true })
    expect(venue.accountExists).not.toHaveBeenCalled()
  })

  it.each([
    'credited',
    'failed',
  ] as const)('resolves a %s state unchanged', async (phase) => {
    const venue = createVenue()
    const state: DepositRunState = {
      plan: plan([rawTransfer]),
      steps: [{ status: 'sent', txHash: hash(1) }],
      phase,
      startedAt: Date.now(),
    }

    await expect(venue.client.resumeDeposit(state)).resolves.toBe(state)
    expect(venue.getDepositStatus).not.toHaveBeenCalled()
  })

  it('skips the sent steps of a multi-step run', async () => {
    mockVenueDeposit()
    const venue = createVenue({ depositStatus: DepositStatus.CREDITED })
    signVenueLegs(venue, accepted)
    const saved = await savedState(venue, {
      plan: plan([
        {
          kind: 'refuel',
          route: route(arbitrumUsdc, { chainId: 1, address: zeroAddress }),
        },
        { kind: 'fundingSwap', route: route(arbitrumUsdc, ETHEREUM_USDC) },
        venueDeposit,
      ]),
      steps: [
        { status: 'sent', txHash: hash(1) },
        { status: 'sent', txHash: hash(2) },
        { status: 'sending' },
      ],
      phase: 'sending',
    })

    const state = await venue.client.resumeDeposit(saved, {
      onUpdate: venue.onUpdate,
    })

    expect(state.phase).toBe('credited')
    expect(state.steps.map((step) => step.status)).toEqual([
      'sent',
      'sent',
      'sent',
    ])
    expect(executeRoute).not.toHaveBeenCalled()
    expect(resumeRoute).not.toHaveBeenCalled()
    expect(venue.signActions).toHaveBeenCalledTimes(1)
    for (const update of venue.updates) {
      expect(update.steps.slice(0, 2)).toEqual([
        { status: 'sent', txHash: hash(1) },
        { status: 'sent', txHash: hash(2) },
      ])
    }
  })

  it('completes a venue deposit whose final leg is confirmed without a second venue action', async () => {
    const venue = createVenue({ depositStatus: DepositStatus.CREDITED })
    const saved = await savedState(venue, {
      plan: plan([venueDeposit]),
      steps: [
        {
          status: 'sending',
          legs: [leg(0, 'confirmed', hash(11)), leg(1, 'confirmed', hash(12))],
        },
      ],
      phase: 'sending',
    })

    const state = await venue.client.resumeDeposit(saved, {
      onUpdate: venue.onUpdate,
    })

    expect(state).toMatchObject({
      phase: 'credited',
      steps: [
        {
          status: 'sent',
          txHash: hash(12),
          legs: [{ status: 'confirmed' }, { status: 'confirmed' }],
        },
      ],
    })
    expect(venue.signActions).not.toHaveBeenCalled()
    expect(phases(venue.updates)).toEqual(['sending', 'sent', 'credited'])
  })

  it('stages the missing venue legs after a confirmed approve leg', async () => {
    mockVenueDeposit()
    const venue = createVenue({ depositStatus: DepositStatus.CREDITED })
    const txHashes = signVenueLegs(venue, accepted)
    const saved = await savedState(venue, {
      plan: plan([venueDeposit]),
      steps: [{ status: 'sending', legs: [leg(0, 'confirmed', hash(11))] }],
      phase: 'sending',
    })

    const state = await venue.client.resumeDeposit(saved)

    expect(state).toMatchObject({
      phase: 'credited',
      steps: [{ status: 'sent', txHash: txHashes[1] }],
    })
    expect(venue.signActions).toHaveBeenCalledTimes(1)
  })

  it('rejects and keeps the saved state when the wallet holds another account', async () => {
    const wallet = createWallet(mainnet.id, { account: ondoDepositAddress })
    const venue = createVenue({ wallet: wallet.wallet })
    const saved = await savedState(venue, {
      plan: plan([{ kind: 'refuel', route: lifiRoute }, rawTransfer]),
      steps: [{ status: 'sent', txHash: hash(1) }, { status: 'pending' }],
      phase: 'sending',
    })

    await expect(venue.client.resumeDeposit(saved)).rejects.toMatchObject({
      code: PerpsErrorCode.SDKError,
      message: expect.stringContaining('is not the plan address'),
    })
    expect(wallet.sent).toEqual([])
    await expect(
      venue.client.getPendingDeposit({ provider: 'venue', address })
    ).resolves.toEqual(saved)
  })
})
