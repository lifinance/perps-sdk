import {
  ActionType,
  type DepositParams,
  DepositStatus,
  type ExecuteActionResponse,
  PerpsErrorCode,
  UserActionStatus,
} from '@lifi/perps-types'
import {
  type ExecutionOptions,
  executeRoute,
  LiFiErrorCode,
  type Route,
  type RouteExtended,
  resumeRoute,
  type SDKClient,
  SDKError,
  stopRouteExecution,
} from '@lifi/sdk'
import {
  type Address,
  erc20Abi,
  type Hex,
  isAddressEqual,
  TransactionReceiptNotFoundError,
  UserRejectedRequestError,
} from 'viem'
import { getChainId, getTransactionReceipt, writeContract } from 'viem/actions'
import { PerpsError } from '../errors/PerpsError.js'
import type { StorageAdapter } from '../storage/types.js'
import { isAbortRejection } from '../transport/fetchWithRetry.js'
import type {
  ExecuteDepositOptions,
  GetDepositStatusParams,
} from '../types/api.js'
import type {
  PerpsClientSigner,
  SDKRequestOptions,
  SwitchChainHook,
} from '../types/config.js'
import type {
  DepositStepRawTransfer,
  DepositStepVenueDeposit,
} from '../types/deposit.js'
import type { DepositRunState, DepositStepState } from '../types/depositRun.js'
import type { SignActionProgress } from '../types/provider.js'
import { isSubmittedOrAccepted } from '../utils/actionResult.js'
import { sleep } from '../utils/sleep.js'
import { switchSigningChain } from '../utils/switchChain.js'
import { buildDepositRunStorageKey, isRunInFlight } from './depositRunRecord.js'

/** Interval between two reads of a receipt, a deposit status, or an account. */
export const DEPOSIT_POLL_INTERVAL_MS = 5_000

type StepOutcome = 'sent' | 'failed'

/** The client reads and writes that a deposit run makes. */
export interface DepositRunClient {
  execute(params: {
    provider: string
    address: Address
    action: ActionType.DEPOSIT
    params: DepositParams
    onProgress?: (progress: SignActionProgress) => void
  }): Promise<ExecuteActionResponse>
  getDepositStatus(
    params: GetDepositStatusParams,
    options?: SDKRequestOptions
  ): Promise<DepositStatus | undefined>
  accountExists(
    provider: string,
    address: Address,
    options?: SDKRequestOptions
  ): Promise<boolean>
}

/** What a deposit run needs from the client that owns it. */
export interface DepositRunContext {
  client: DepositRunClient
  /** A LI.FI client with an EVM execution provider. */
  lifi: SDKClient
  storage: StorageAdapter
  /** @throws {PerpsError} `SDKError` when no user wallet is configured. */
  userWallet: () => PerpsClientSigner
  switchChain: SwitchChainHook | undefined
  hasDepositStatus: (provider: string) => boolean
}

function isWalletRejection(error: unknown): boolean {
  let seen: Set<object> | undefined
  while (typeof error === 'object' && error !== null) {
    if (
      ('code' in error && error.code === UserRejectedRequestError.code) ||
      (error instanceof SDKError &&
        error.code === LiFiErrorCode.SignatureRejected)
    ) {
      return true
    }
    if (!('cause' in error) || seen?.has(error)) {
      return false
    }
    seen ??= new Set()
    seen.add(error)
    error = error.cause
  }
  return false
}

/** The source-chain transaction of the route's last swap or bridge action. */
function findLifiSourceTxHash(route: RouteExtended): string | undefined {
  for (let s = route.steps.length - 1; s >= 0; s--) {
    const actions = route.steps[s].execution?.actions ?? []
    for (let a = actions.length - 1; a >= 0; a--) {
      const action = actions[a]
      if (
        (action.type === 'SWAP' || action.type === 'CROSS_CHAIN') &&
        action.txHash !== undefined
      ) {
        return action.txHash
      }
    }
  }
  return undefined
}

/**
 * The user wallet on `chainId`. Without a `switchChain` hook, a wallet on
 * another chain throws instead of broadcasting there.
 */
async function resolveChainWallet(
  context: DepositRunContext,
  chainId: number
): Promise<PerpsClientSigner> {
  const wallet = await switchSigningChain(
    context.userWallet(),
    chainId,
    context.switchChain
  )
  if (context.switchChain === undefined) {
    const currentChainId = await getChainId(wallet)
    if (currentChainId !== chainId) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Wallet is on chain ${currentChainId} but chain ${chainId} is required to broadcast. ` +
          `Configure a switchChain hook via setSwitchChain, or connect the wallet to chain ${chainId}.`
      )
    }
  }
  return wallet
}

async function waitForReceipt(
  wallet: PerpsClientSigner,
  hash: Hex,
  signal: AbortSignal | undefined
) {
  for (;;) {
    signal?.throwIfAborted()
    try {
      return await getTransactionReceipt(wallet, { hash })
    } catch (error) {
      if (!(error instanceof TransactionReceiptNotFoundError)) {
        throw error
      }
    }
    await sleep(DEPOSIT_POLL_INTERVAL_MS, signal)
  }
}

class DepositRun {
  private state: DepositRunState
  private writes: Promise<void> = Promise.resolve()
  private readonly key: string

  constructor(
    private readonly context: DepositRunContext,
    state: DepositRunState,
    private readonly options: ExecuteDepositOptions
  ) {
    this.state = state
    this.key = buildDepositRunStorageKey(
      state.plan.provider,
      state.plan.address
    )
  }

  async run(): Promise<DepositRunState> {
    if (this.state.phase === 'credited' || this.state.phase === 'failed') {
      return this.state
    }
    try {
      this.options.signal?.throwIfAborted()
      if (this.state.phase === 'sending') {
        if (this.state.userRejected) {
          const {
            error: _error,
            userRejected: _userRejected,
            ...state
          } = this.state
          this.update({
            ...state,
            steps: state.steps.map((step) => {
              if (!step.userRejected) {
                return step
              }
              const {
                error: _error,
                userRejected: _userRejected,
                ...retry
              } = step
              return { ...retry, status: 'sending' }
            }),
          })
        }
        for (let index = 0; index < this.state.plan.steps.length; index++) {
          if (this.state.steps[index].status === 'sent') {
            continue
          }
          if ((await this.runStep(index)) === 'failed') {
            return this.state
          }
        }
        this.update({ ...this.state, phase: 'sent' })
      }
      await this.awaitCredit()
    } catch (error) {
      if (
        isAbortRejection(error, this.options.signal) ||
        this.state.phase === 'sent'
      ) {
        throw error
      }
      const keepPending = isRunInFlight(this.state)
      this.failStep(
        this.state.steps.findIndex((step) => step.status !== 'sent'),
        error,
        keepPending
      )
      if (keepPending) {
        throw error
      }
    } finally {
      await this.writes
    }
    return this.state
  }

  /**
   * A failed storage write is logged and does not stop the run: the run
   * continues in memory, and the next write tries again.
   */
  private update(state: DepositRunState): void {
    this.state = state
    const terminal = state.phase === 'credited' || state.phase === 'failed'
    this.writes = this.writes.then(() =>
      (terminal
        ? this.context.storage.remove(this.key)
        : this.context.storage.set(this.key, JSON.stringify(state))
      ).catch((error: unknown) => {
        console.warn('[perps-sdk] Saving the deposit run failed.', error)
      })
    )
    this.options.onUpdate?.(state)
  }

  private updateStep(index: number, patch: Partial<DepositStepState>): void {
    this.update({
      ...this.state,
      steps: this.state.steps.map((step, i) =>
        i === index ? { ...step, ...patch } : step
      ),
    })
  }

  private failStep(index: number, error: unknown, keepPending = false): void {
    const userRejected = isWalletRejection(error)
    if (keepPending && !userRejected) {
      return
    }
    const failure: Pick<DepositRunState, 'error' | 'userRejected'> = {
      error: error instanceof Error ? error.message : String(error),
    }
    if (userRejected) {
      failure.userRejected = true
    }
    this.update({
      ...this.state,
      steps: this.state.steps.map((step, i) =>
        i === index ? { ...step, status: 'failed', ...failure } : step
      ),
      phase: keepPending ? 'sending' : 'failed',
      ...failure,
    })
  }

  /** @throws {PerpsError} `SDKError` when the wallet holds another account than the plan funds. */
  private async runStep(index: number): Promise<StepOutcome> {
    const { address } = this.context.userWallet().account
    if (!isAddressEqual(address, this.state.plan.address)) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Wallet account ${address} is not the plan address ${this.state.plan.address}. ` +
          'Connect that account before the deposit.'
      )
    }
    const step = this.state.plan.steps[index]
    switch (step.kind) {
      case 'refuel':
      case 'fundingSwap':
      case 'lifiSwap':
        return this.runLifiStep(index, step.route)
      case 'rawTransfer':
        return this.runRawTransfer(index, step)
      case 'venueDeposit':
        return this.runVenueDeposit(index, step)
    }
  }

  /**
   * LI.FI polls `/status` to `DONE` for each route step before `executeRoute`
   * resolves. A saved route resumes, so a broadcast transaction is awaited,
   * never signed again.
   */
  private async runLifiStep(
    index: number,
    planRoute: Route
  ): Promise<StepOutcome> {
    const { signal } = this.options
    const saved = this.state.steps[index].route
    const route = saved ?? planRoute
    const executionOptions: ExecutionOptions = {
      updateRouteHook: (updated) => {
        const snapshot = structuredClone(updated)
        const txHash = findLifiSourceTxHash(snapshot)
        this.updateStep(index, {
          status: 'sending',
          route: snapshot,
          ...(txHash === undefined ? {} : { txHash }),
        })
      },
    }
    const stop = () => {
      stopRouteExecution(route)
    }
    signal?.addEventListener('abort', stop, { once: true })
    let executed: RouteExtended
    try {
      this.updateStep(index, { status: 'sending' })
      executed = await (saved === undefined
        ? executeRoute(this.context.lifi, planRoute, executionOptions)
        : resumeRoute(this.context.lifi, saved, executionOptions))
    } finally {
      signal?.removeEventListener('abort', stop)
    }
    signal?.throwIfAborted()
    if (!executed.steps.every((step) => step.execution?.status === 'DONE')) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        'LI.FI stopped the route before it was done.'
      )
    }
    const txHash = findLifiSourceTxHash(executed)
    this.updateStep(index, {
      status: 'sent',
      ...(txHash === undefined ? {} : { txHash }),
    })
    return 'sent'
  }

  private async runRawTransfer(
    index: number,
    step: DepositStepRawTransfer
  ): Promise<StepOutcome> {
    const { signal } = this.options
    const wallet = await resolveChainWallet(this.context, step.chainId)
    let hash = this.state.steps[index].txHash as Hex | undefined
    if (hash === undefined) {
      this.updateStep(index, { status: 'sending' })
      hash = await writeContract(wallet, {
        address: step.tokenAddress,
        abi: erc20Abi,
        functionName: 'transfer',
        args: [step.toAddress, BigInt(step.amount)],
        chain: wallet.chain,
        account: wallet.account,
      })
      this.updateStep(index, { txHash: hash })
    }
    const receipt = await waitForReceipt(wallet, hash, signal)
    if (receipt.status === 'reverted') {
      this.failStep(index, `The transfer transaction ${hash} reverted.`)
      return 'failed'
    }
    this.updateStep(index, { status: 'sent' })
    return 'sent'
  }

  /**
   * A saved leg is awaited or taken as confirmed before a resume runs the
   * venue action again, which stages only the legs that are still missing.
   * A confirmed final leg completes the step without the venue action.
   */
  private async runVenueDeposit(
    index: number,
    step: DepositStepVenueDeposit
  ): Promise<StepOutcome> {
    const { signal } = this.options
    const { provider, address } = this.state.plan
    const legs = [...(this.state.steps[index].legs ?? [])]
    const saved = legs.at(-1)
    if (saved !== undefined) {
      if (saved.status === 'submitted') {
        const wallet = await resolveChainWallet(this.context, saved.chainId)
        const receipt = await waitForReceipt(
          wallet,
          saved.txHash as Hex,
          signal
        )
        if (receipt.status === 'reverted') {
          this.failStep(
            index,
            `The ${saved.functionName} transaction ${saved.txHash} reverted.`
          )
          return 'failed'
        }
        legs[legs.length - 1] = { ...saved, status: 'confirmed' }
        this.updateStep(index, { legs: [...legs] })
      }
      if (saved.index === saved.total - 1) {
        this.updateStep(index, { status: 'sent', txHash: saved.txHash })
        return 'sent'
      }
    }
    this.updateStep(index, { status: 'sending' })
    const { results } = await this.context.client.execute({
      provider,
      address,
      action: ActionType.DEPOSIT,
      params: {
        amount: step.amount,
        tokenAddress: step.tokenAddress,
        chainId: step.chainId,
      },
      onProgress: (leg) => {
        legs[leg.index] = leg
        this.updateStep(index, { legs: [...legs] })
      },
    })
    const rejected = results.find((result) => !isSubmittedOrAccepted(result))
    if (rejected?.status === UserActionStatus.Failed) {
      this.failStep(index, rejected.error ?? 'The venue refused the deposit.')
      return 'failed'
    }
    if (rejected !== undefined) {
      throw new PerpsError(
        rejected.errorCode ?? PerpsErrorCode.SDKError,
        rejected.error ?? 'The outcome of the venue deposit is not known.'
      )
    }
    if (results.length === 0) {
      this.failStep(index, 'The venue deposit staged no step.')
      return 'failed'
    }
    let txHash = legs.at(-1)?.txHash
    for (let i = results.length - 1; txHash === undefined && i >= 0; i--) {
      txHash = results[i].txHash
    }
    if (txHash === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        `Provider '${provider}' reported no transaction hash for the deposit.`
      )
    }
    this.updateStep(index, { status: 'sent', txHash, legs: [...legs] })
    return 'sent'
  }

  /** Account creation substitutes for a credit read before credentials exist. */
  private async awaitCredit(): Promise<void> {
    const { signal } = this.options
    const { client } = this.context
    const { plan } = this.state
    const { provider, address } = plan
    const finalIndex = plan.steps.length - 1
    const finalStep = plan.steps[finalIndex]
    const needsDepositStatus =
      (finalStep.kind === 'rawTransfer' || finalStep.kind === 'venueDeposit') &&
      !plan.createsAccount
    if (needsDepositStatus && !this.context.hasDepositStatus(provider)) {
      signal?.throwIfAborted()
      return
    }
    const statusParams = needsDepositStatus
      ? this.buildStatusParams(finalStep.chainId, finalIndex)
      : undefined
    let credited = statusParams === undefined
    let accountCreated = this.state.accountCreated === true
    for (;;) {
      signal?.throwIfAborted()
      if (statusParams !== undefined && !credited) {
        const status = await client.getDepositStatus(statusParams, { signal })
        if (status === DepositStatus.FAILED) {
          this.update({
            ...this.state,
            phase: 'failed',
            error: 'The venue reports that the deposit failed.',
          })
          return
        }
        credited = status === DepositStatus.CREDITED
      }
      if (plan.createsAccount && !accountCreated) {
        accountCreated = await client.accountExists(provider, address, {
          signal,
        })
        if (accountCreated) {
          this.update({ ...this.state, accountCreated: true })
        }
      }
      if (credited && (!plan.createsAccount || accountCreated)) {
        this.update({ ...this.state, phase: 'credited' })
        return
      }
      await sleep(DEPOSIT_POLL_INTERVAL_MS, signal)
    }
  }

  private buildStatusParams(
    chainId: number,
    finalIndex: number
  ): GetDepositStatusParams {
    const { provider, address } = this.state.plan
    const { txHash } = this.state.steps[finalIndex]
    if (txHash === undefined) {
      throw new PerpsError(
        PerpsErrorCode.SDKError,
        'The final deposit step has no transaction hash to read the deposit status with.'
      )
    }
    return { provider, address, chainId, txHash }
  }
}

/**
 * Run `state` until credit, failure, or a confirmed transaction with no
 * venue status read. Keep a `sending` or `sent` state in `context.storage`.
 * Rejects with the abort reason of `options.signal`.
 * If an error leaves a completed or in-flight transaction, the run stays
 * saved for a resume and the call rejects.
 */
export function runDeposit(
  context: DepositRunContext,
  state: DepositRunState,
  options: ExecuteDepositOptions
): Promise<DepositRunState> {
  return new DepositRun(context, state, options).run()
}
