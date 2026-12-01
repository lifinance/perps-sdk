import type {
  Eip712ActionStep,
  Eip712SignedActionStep,
} from '@lifi/perps-types'
import { PerpsErrorCode, PerpsSigner } from '@lifi/perps-types'
import type { Address, Hex } from 'viem'
import { PerpsError } from '../errors/PerpsError.js'
import type { AgentKeyStore } from '../storage/AgentKeyStore.js'
import type { SignActionsContext } from '../types/provider.js'
import { signTypedData, signTypedDataWithSigner } from './signTypedData.js'

type SignStep = (step: Eip712ActionStep) => Promise<Hex>

/**
 * Sign EIP-712 action steps. A `USER` batch (`ctx.signer`) signs with
 * `ctx.userWallet`; any other batch signs with the stored agent key of
 * `address`. `source` names the caller in error messages, for example
 * `hyperliquidProvider.signActions`.
 *
 * @throws {PerpsError} When the agent is missing, or a `USER` batch has no
 *   wallet.
 * @public
 */
export async function signEip712ActionSteps(
  source: string,
  agentStore: AgentKeyStore,
  steps: Eip712ActionStep[],
  address: Address,
  ctx: SignActionsContext | undefined
): Promise<Eip712SignedActionStep[]> {
  const sign =
    ctx?.signer === PerpsSigner.USER
      ? userWalletSigner(source, ctx)
      : await agentSigner(agentStore, address)

  return Promise.all(
    steps.map(
      async (step): Promise<Eip712SignedActionStep> => ({
        action: step.action,
        typedData: step.typedData,
        signature: await sign(step),
      })
    )
  )
}

async function agentSigner(
  agentStore: AgentKeyStore,
  address: Address
): Promise<SignStep> {
  const agent = await agentStore.get(address)
  return (step) => signTypedData(agent.privateKey, step.typedData)
}

function userWalletSigner(source: string, ctx: SignActionsContext): SignStep {
  const wallet = ctx.userWallet
  if (!wallet) {
    throw new PerpsError(
      PerpsErrorCode.SDKError,
      `${source}: a USER-signed action requires the ` +
        'end-user wallet. Pass `userWallet` to createPerpsClient or call ' +
        'setUserWallet(walletClient).'
    )
  }
  return (step) => signTypedDataWithSigner(wallet, step.typedData)
}
