import {
  PerpsError,
  type SignActionsContext,
  type SignActionsResult,
  signTypedData,
  signTypedDataWithSigner,
} from '@lifi/perps-sdk'
import type {
  ActionStep,
  Eip712ActionStep,
  Eip712SignedActionStep,
  EvmTxActionStep,
} from '@lifi/perps-types'
import { PerpsErrorCode, PerpsSigner, SigningMethod } from '@lifi/perps-types'
import type { Address, Hex } from 'viem'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
import { signEvmTxActions } from './signEvmTxActions.js'
import type { TxflowAgentStore } from './TxflowAgentStore.js'

/**
 * Sign a batch of TxFlow action steps. `EIP712` steps sign the typed data
 * that the backend built: `SDK` descriptors with the stored agent key, `USER`
 * descriptors with `ctx.userWallet`. `EVM_TX` steps (the Bridge2 deposit)
 * broadcast from `ctx.userWallet`.
 *
 * @throws {PerpsError} When the method is unsupported, the required agent is
 * missing, or a user-signed action has no wallet.
 * @public
 */
export async function txflowSignActions(
  agentStore: TxflowAgentStore,
  method: SigningMethod,
  steps: ActionStep[],
  address: Address,
  ctx: SignActionsContext | undefined
): Promise<SignActionsResult> {
  if (method === SigningMethod.EVM_TX) {
    return signEvmTxActions(
      TXFLOW_PROVIDER_KEY,
      steps as EvmTxActionStep[],
      ctx
    )
  }
  if (method !== SigningMethod.EIP712) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `txflowProvider.signActions: unsupported SigningMethod '${method}'. ` +
        'TxFlow signs EIP712 and EVM_TX actions only.'
    )
  }

  const sign =
    ctx?.signer === PerpsSigner.USER
      ? userWalletSigner(ctx)
      : await agentSigner(agentStore, address)

  const signed = await Promise.all(
    (steps as Eip712ActionStep[]).map(
      async (step): Promise<Eip712SignedActionStep> => ({
        action: step.action,
        typedData: step.typedData,
        signature: await sign(step),
      })
    )
  )
  return { signed, executed: [] }
}

type SignStep = (step: Eip712ActionStep) => Promise<Hex>

async function agentSigner(
  agentStore: TxflowAgentStore,
  address: Address
): Promise<SignStep> {
  const agent = await agentStore.get(address)
  return (step) => signTypedData(agent.privateKey, step.typedData)
}

function userWalletSigner(ctx: SignActionsContext): SignStep {
  const wallet = ctx.userWallet
  if (!wallet) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      'txflowProvider.signActions: a USER-signed action requires the ' +
        'end-user wallet. Pass `userWallet` to createPerpsClient or call ' +
        'setUserWallet(walletClient).'
    )
  }
  return (step) => signTypedDataWithSigner(wallet, step.typedData)
}
