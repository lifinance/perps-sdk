import type {
  ActionResult,
  ActionType,
  EvmTxActionStep,
  EvmTxSignedActionStep,
} from '@lifi/perps-types'
import {
  CHECK_ACCOUNT_BEFORE_RETRY_TEXT,
  PerpsErrorCode,
  UserActionStatus,
} from '@lifi/perps-types'
import type { Hex } from 'viem'
import { parseAbi, WaitForTransactionReceiptTimeoutError } from 'viem'
import { waitForTransactionReceipt } from 'viem/actions'
import { PerpsError } from '../errors/PerpsError.js'
import { rethrowWithKnownResults } from '../errors/PerpsExecutionError.js'
import type {
  SignActionsContext,
  SignActionsResult,
} from '../types/provider.js'

/** Error text of an `EVM_TX` leg whose receipt did not arrive. @public */
export const unconfirmedIndeterminateErrorText = (
  action: ActionType,
  providerKey: string
): string =>
  `${action} was submitted to ${providerKey} but we could not confirm it was accepted. ${CHECK_ACCOUNT_BEFORE_RETRY_TEXT}`

const revertedFailedErrorText = (action: ActionType, txHash: string): string =>
  `EVM_TX leg '${action}' reverted (tx ${txHash}); aborted the remaining legs.`

/**
 * Sign and broadcast a sequence of `EVM_TX` actions via the user's wallet
 * client. Each leg is broadcast then confirmed to a successful receipt before
 * the next is broadcast, so a later step (e.g. deposit) can rely on an earlier
 * step (e.g. approve) having mined. Each step's `txParams` carries chainId,
 * target, function name, args, and a human-readable abi from the backend.
 *
 * When every leg confirms, the legs are `signed` for `/executeAction`. A leg
 * that reverts, or whose receipt does not arrive, aborts the remaining legs:
 * the batch then returns no `signed` step and reports each confirmed leg as
 * `Accepted`, then the reverted leg as a `Failed` result or the
 * unconfirmed leg as `Indeterminate`. A leg that throws before its broadcast
 * throws a `PerpsExecutionError` when an earlier leg confirmed.
 *
 * Before broadcasting a leg the SDK switches the wallet to the leg's
 * `txParams.chainId` via `ctx.switchToChain`, re-reading the returned client so
 * the broadcast lands on the right chain even when legs target different chains.
 * When no switch capability is supplied (local/private-key signer, or no
 * `switchChain` hook configured) a leg whose target chain differs from the
 * wallet's active chain throws before broadcasting, so a token approve/deposit
 * can never land on an unintended chain.
 * @public
 */
export async function signEvmTxActions(
  providerKey: string,
  steps: EvmTxActionStep[],
  ctx: SignActionsContext | undefined
): Promise<SignActionsResult> {
  const walletSigner = ctx?.userWallet
  if (!walletSigner) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      'EVM_TX signing requires the end-user wallet. Pass `userWallet` to ' +
        'createPerpsClient or call setUserWallet(walletClient).'
    )
  }

  const switchToChain = ctx?.switchToChain
  const onProgress = ctx?.onProgress
  const signed: EvmTxSignedActionStep[] = []
  const confirmed = (): ActionResult[] =>
    signed.map((leg) => ({
      action: leg.action,
      status: UserActionStatus.Accepted,
      txHash: leg.txHash,
    }))
  let legSigner = walletSigner
  for (const [index, step] of steps.entries()) {
    const params = step.txParams

    let txHash: Hex
    try {
      if (legSigner.chain?.id !== params.chainId && switchToChain) {
        legSigner = await switchToChain(params.chainId)
      }
      if (legSigner.chain?.id !== params.chainId) {
        throw new PerpsError(
          PerpsErrorCode.SDKError,
          `EVM_TX leg '${step.action}' targets chain ${params.chainId}, but the ` +
            `connected wallet is on chain ${legSigner.chain?.id ?? 'unknown'} and ` +
            'no chain switch was performed. Configure a switchChain hook via ' +
            `setSwitchChain, or connect the wallet to chain ${params.chainId} ` +
            'before signing.'
        )
      }

      txHash = await legSigner.writeContract({
        address: params.to,
        abi: parseAbi(params.abi),
        functionName: params.functionName,
        args: params.args,
        chain: legSigner.chain,
        account: legSigner.account,
      })
    } catch (error) {
      rethrowWithKnownResults(confirmed(), error)
    }
    try {
      onProgress?.({
        index,
        total: steps.length,
        action: step.action,
        functionName: params.functionName,
        chainId: params.chainId,
        status: 'submitted',
        txHash,
      })
    } catch (error) {
      rethrowWithKnownResults(
        [
          ...confirmed(),
          {
            action: step.action,
            status: UserActionStatus.Submitted,
            txHash,
          },
        ],
        error
      )
    }

    let receipt: Awaited<ReturnType<typeof waitForTransactionReceipt>>
    try {
      receipt = await waitForTransactionReceipt(legSigner, {
        hash: txHash,
      })
    } catch (error) {
      return {
        signed: [],
        executed: [
          ...confirmed(),
          {
            action: step.action,
            status: UserActionStatus.Indeterminate,
            txHash,
            error: unconfirmedIndeterminateErrorText(step.action, providerKey),
            errorCode:
              error instanceof WaitForTransactionReceiptTimeoutError
                ? PerpsErrorCode.TimeoutError
                : PerpsErrorCode.ServerError,
          },
        ],
      }
    }
    if (receipt.status === 'reverted') {
      return {
        signed: [],
        executed: [
          ...confirmed(),
          {
            action: step.action,
            status: UserActionStatus.Failed,
            txHash,
            error: revertedFailedErrorText(step.action, txHash),
            errorCode: PerpsErrorCode.SDKError,
          },
        ],
      }
    }
    signed.push({
      action: step.action,
      txParams: step.txParams,
      txHash,
    })
    try {
      onProgress?.({
        index,
        total: steps.length,
        action: step.action,
        functionName: params.functionName,
        chainId: params.chainId,
        status: 'confirmed',
        txHash,
      })
    } catch (error) {
      rethrowWithKnownResults(confirmed(), error)
    }
  }

  return { signed, executed: [] }
}
