import {
  type PerpsClientSigner,
  PerpsError,
  type PerpsProviderPlugin,
  rethrowWithKnownResults,
  type SignActionProgress,
  type SignActionsContext,
  type SignActionsResult,
} from '@lifi/perps-sdk'
import {
  type ActionResult,
  ActionType,
  CHECK_ACCOUNT_BEFORE_RETRY_TEXT,
  type EvmTxActionStep,
  type EvmTxSignedActionStep,
  PerpsErrorCode,
  SigningMethod,
  UserActionStatus,
} from '@lifi/perps-types'
import {
  type Abi,
  type Address,
  erc20Abi,
  formatUnits,
  type Hex,
  isAddress,
  isAddressEqual,
  maxUint256,
  parseAbi,
  type ReplacementReturnType,
  WaitForTransactionReceiptTimeoutError,
} from 'viem'
import { waitForTransactionReceipt } from 'viem/actions'
import { commitBridgeQuote, readBridgeContract } from '../bridge/rhino.js'
import {
  EXTENDED_BRIDGE_CHAINS,
  EXTENDED_DEPOSIT_COLLATERAL,
  EXTENDED_VENUE_BRIDGE_CHAIN,
} from '../constants.js'
import {
  type ExtendedApiClient,
  ExtendedApiError,
  LifiApiRefusalError,
} from '../utils/apiClient.js'

const EXTENDED_DEPOSIT_ABI: Abi = parseAbi([
  'function depositWithId(address token, uint256 amount, uint256 commitmentId)',
])

const refuse = (message: string): never => {
  throw new PerpsError(PerpsErrorCode.SDKError, message)
}

const sameAddress = (value: unknown, expected: Address): boolean =>
  typeof value === 'string' &&
  isAddress(value) &&
  isAddressEqual(value, expected)

/** Check the staged deposit amounts before the deposit signer resolves the bridge. */
export const validateExtendedDepositSteps: NonNullable<
  PerpsProviderPlugin['validateActionSteps']
> = (steps, _address, request) => {
  const isDeposit = request?.action === ActionType.DEPOSIT
  if (
    !isDeposit &&
    !steps.some(
      (step) => step.action === ActionType.DEPOSIT || 'txParams' in step
    )
  ) {
    return
  }
  const reject = (): never => {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      'Extended deposit steps do not match the requested deposit.'
    )
  }
  const params = request?.params
  const { chainId, address: token } = EXTENDED_DEPOSIT_COLLATERAL
  if (
    !isDeposit ||
    request.signingMethod !== SigningMethod.EVM_TX ||
    params === undefined ||
    !('tokenAddress' in params && 'chainId' in params && 'amount' in params) ||
    params.chainId !== chainId ||
    !sameAddress(params.tokenAddress, token) ||
    typeof params.amount !== 'string' ||
    !/^[1-9]\d{0,77}$/.test(params.amount) ||
    steps.length < 1 ||
    steps.length > 2
  ) {
    return reject()
  }
  const amount = BigInt(params.amount)
  if (amount > maxUint256) {
    return reject()
  }
  for (const [index, step] of steps.entries()) {
    if (step.action !== ActionType.DEPOSIT || !('txParams' in step)) {
      return reject()
    }
    const tx = step.txParams
    if (!Array.isArray(tx?.args)) {
      return reject()
    }
    const legAmount: unknown = tx.args[1]
    const valid =
      index < steps.length - 1
        ? tx.functionName === 'approve' &&
          tx.args.length === 2 &&
          typeof legAmount === 'string' &&
          /^[1-9]\d{0,77}$/.test(legAmount) &&
          BigInt(legAmount) <= amount
        : tx.functionName === 'depositWithId' &&
          tx.args.length === 3 &&
          legAmount === params.amount
    if (!valid) {
      return reject()
    }
  }
}

/**
 * Check every leg against the bridge contract that Extended names, so the
 * wallet never approves or pays an address that the step alone supplies.
 */
function validateDepositLegs(steps: EvmTxActionStep[], bridge: Address): void {
  const token = EXTENDED_DEPOSIT_COLLATERAL.address
  for (const { txParams } of steps) {
    if (txParams.chainId !== EXTENDED_DEPOSIT_COLLATERAL.chainId) {
      refuse(`Extended deposit leg targets chain ${txParams.chainId}.`)
    }
    const valid =
      txParams.functionName === 'approve'
        ? sameAddress(txParams.to, token) &&
          sameAddress(txParams.args[0], bridge)
        : txParams.functionName === 'depositWithId' &&
          sameAddress(txParams.to, bridge) &&
          sameAddress(txParams.args[0], token)
    if (!valid) {
      refuse(
        `Extended deposit leg '${txParams.functionName}' does not match the Rhino.fi bridge ${bridge}.`
      )
    }
  }
}

/** Extended or the LI.FI API refused a bridge read before the deposit leg was sent. */
const venueRefusal = (
  error: ExtendedApiError | LifiApiRefusalError
): ActionResult => ({
  action: ActionType.DEPOSIT,
  status: UserActionStatus.Failed,
  error: error.message,
  errorCode: error.code,
})

// The leg is already broadcast: a failing callback must not keep it from the backend.
const reportProgress = (
  ctx: SignActionsContext | undefined,
  progress: SignActionProgress
): void => {
  try {
    ctx?.onProgress?.(progress)
  } catch (error) {
    console.warn('[perps-sdk] Extended deposit onProgress failed', error)
  }
}

/** The arguments as JSON carries them to the backend: integers as decimal strings. */
const toWireArgs = (args: readonly unknown[]): unknown[] =>
  args.map((arg) => (typeof arg === 'bigint' ? arg.toString() : arg))

/**
 * Run Extended's deposit legs from the user's wallet: `approve` USDC to the
 * Rhino.fi bridge, then `depositWithId`. Right before the deposit leg, the
 * SDK gets and commits a bridge quote with the stored API key and writes its
 * id as the commitment id, because a quote expires in about two minutes.
 * Each confirmed leg is a signed step with its `txHash` for `executeAction`,
 * where the backend records it. A reverted, unconfirmed, cancelled or replaced
 * leg stops the legs and stays a local result. A repriced leg counts under its
 * replacement's hash.
 *
 * @internal
 */
export async function executeDeposit(
  client: ExtendedApiClient,
  apiKey: string,
  steps: EvmTxActionStep[],
  ctx: SignActionsContext | undefined
): Promise<SignActionsResult> {
  let wallet: PerpsClientSigner =
    ctx?.userWallet ??
    refuse(
      'Extended deposits require the user wallet. Pass `userWallet` when creating the perps client.'
    )
  const chainIn =
    EXTENDED_BRIDGE_CHAINS[EXTENDED_DEPOSIT_COLLATERAL.chainId] ??
    refuse('Extended has no bridge chain for the deposit chain.')
  let bridge: Address
  try {
    bridge = await readBridgeContract(client, apiKey, chainIn)
  } catch (error) {
    if (
      error instanceof ExtendedApiError ||
      error instanceof LifiApiRefusalError
    ) {
      return { signed: [], executed: [venueRefusal(error)] }
    }
    throw error
  }
  validateDepositLegs(steps, bridge)

  const signed: EvmTxSignedActionStep[] = []
  const confirmed = (): ActionResult[] =>
    signed.map((leg) => ({
      action: leg.action,
      status:
        leg.txParams.functionName === 'depositWithId'
          ? UserActionStatus.Submitted
          : UserActionStatus.Accepted,
      txHash: leg.txHash,
    }))
  for (const [index, step] of steps.entries()) {
    const { txParams } = step
    let args = txParams.args
    let txHash: Hex
    try {
      if (wallet.chain?.id !== txParams.chainId && ctx?.switchToChain) {
        wallet = await ctx.switchToChain(txParams.chainId)
      }
      if (wallet.chain?.id !== txParams.chainId) {
        refuse(
          `Extended deposit runs on chain ${txParams.chainId}, but the wallet is on chain ${wallet.chain?.id ?? 'unknown'}.`
        )
      }
      if (txParams.functionName === 'depositWithId') {
        const amount = BigInt(String(args[1]))
        let quoteId: string
        try {
          quoteId = await commitBridgeQuote(client, apiKey, {
            chainIn,
            chainOut: EXTENDED_VENUE_BRIDGE_CHAIN,
            amount: formatUnits(amount, EXTENDED_DEPOSIT_COLLATERAL.decimals),
          })
        } catch (error) {
          if (
            error instanceof ExtendedApiError ||
            error instanceof LifiApiRefusalError
          ) {
            return {
              signed: [],
              executed: [...confirmed(), venueRefusal(error)],
            }
          }
          throw error
        }
        args = [args[0], amount, BigInt(`0x${quoteId}`)]
      }
      txHash = await wallet.writeContract<Abi, string, readonly unknown[]>({
        address: txParams.to,
        abi:
          txParams.functionName === 'approve' ? erc20Abi : EXTENDED_DEPOSIT_ABI,
        functionName: txParams.functionName,
        args,
        chain: wallet.chain,
        account: wallet.account,
      })
    } catch (error) {
      return rethrowWithKnownResults(confirmed(), error)
    }
    reportProgress(ctx, {
      index,
      total: steps.length,
      action: step.action,
      functionName: txParams.functionName,
      chainId: txParams.chainId,
      status: 'submitted',
      txHash,
    })

    let reverted: boolean
    let replacement: ReplacementReturnType | undefined
    try {
      const receipt = await waitForTransactionReceipt(wallet, {
        hash: txHash,
        onReplaced: (replaced) => {
          replacement = replaced
        },
      })
      reverted = receipt.status === 'reverted'
    } catch (error) {
      return {
        signed: [],
        executed: [
          ...confirmed(),
          {
            action: step.action,
            status: UserActionStatus.Indeterminate,
            txHash,
            error: `The Extended deposit transaction ${txHash} was sent, but its receipt did not arrive. ${CHECK_ACCOUNT_BEFORE_RETRY_TEXT}`,
            errorCode:
              error instanceof WaitForTransactionReceiptTimeoutError
                ? PerpsErrorCode.TimeoutError
                : PerpsErrorCode.ServerError,
          },
        ],
      }
    }
    if (replacement !== undefined && replacement.reason !== 'repriced') {
      return {
        signed: [],
        executed: [
          ...confirmed(),
          {
            action: step.action,
            status: UserActionStatus.Failed,
            txHash,
            error: `The Extended deposit transaction ${txHash} was ${replacement.reason} by ${replacement.transaction.hash}.`,
            errorCode: PerpsErrorCode.ExchangeRejected,
          },
        ],
      }
    }
    if (replacement !== undefined) {
      txHash = replacement.transaction.hash
    }
    if (reverted) {
      return {
        signed: [],
        executed: [
          ...confirmed(),
          {
            action: step.action,
            status: UserActionStatus.Failed,
            txHash,
            error: `The Extended deposit transaction ${txHash} reverted.`,
            errorCode: PerpsErrorCode.ExchangeRejected,
          },
        ],
      }
    }
    signed.push({
      action: step.action,
      txParams: { ...txParams, args: toWireArgs(args) },
      txHash,
    })
    reportProgress(ctx, {
      index,
      total: steps.length,
      action: step.action,
      functionName: txParams.functionName,
      chainId: txParams.chainId,
      status: 'confirmed',
      txHash,
    })
  }
  return { signed, executed: [] }
}
