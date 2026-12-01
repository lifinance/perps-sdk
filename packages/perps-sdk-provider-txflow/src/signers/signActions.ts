import {
  PerpsError,
  type SignActionsContext,
  type SignActionsResult,
  signEip712ActionSteps,
  signEvmTxActions,
} from '@lifi/perps-sdk'
import type {
  ActionStep,
  Eip712ActionStep,
  EvmTxActionStep,
} from '@lifi/perps-types'
import { PerpsErrorCode, SigningMethod } from '@lifi/perps-types'
import type { Address } from 'viem'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'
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

  const signed = await signEip712ActionSteps(
    'txflowProvider.signActions',
    agentStore,
    steps as Eip712ActionStep[],
    address,
    ctx
  )
  return { signed, executed: [] }
}
