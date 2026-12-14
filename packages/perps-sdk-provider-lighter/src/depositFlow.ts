import {
  type ActionValidationRequest,
  type DeclaredDepositAsset,
  type DepositFlow,
  ETHEREUM_NATIVE_GAS,
  ETHEREUM_USDC,
  LIGHTER_USDC,
  PerpsError,
  ROBINHOOD_NATIVE_GAS,
  ROBINHOOD_USDG,
  type VenueDepositGasUnits,
} from '@lifi/perps-sdk'
import {
  type ActionStep,
  ActionType,
  type LighterProviderKey,
  PerpsErrorCode,
  SigningMethod,
} from '@lifi/perps-types'
import { type Address, isAddress, isAddressEqual, maxUint256 } from 'viem'
import {
  LIGHTER_COLLATERAL_ASSETS,
  LIGHTER_PROVIDER_KEY,
  LIGHTER_RH_PROVIDER_KEY,
} from './constants.js'
import { LT_ROUTE_PERP } from './types/action.js'

interface LighterDepositAssets {
  /**
   * Collateral token on the venue chain that a LI.FI route credits to an
   * account that exists. Absent when only the venue deposit credits an account.
   */
  venueCollateral?: DeclaredDepositAsset
  /** Collateral the venue deposit is made in, on the chain that deposit runs on. */
  venueDepositCollateral: DeclaredDepositAsset
  venueDepositContract: Address
  venueDepositGas: DeclaredDepositAsset
  /** Measured on mainnet first deposits of this instance. */
  venueDepositGasUnits: VenueDepositGasUnits
}

const DEPOSIT_ASSETS: Record<LighterProviderKey, LighterDepositAssets> = {
  [LIGHTER_PROVIDER_KEY]: {
    venueCollateral: LIGHTER_USDC,
    venueDepositCollateral: ETHEREUM_USDC,
    venueDepositContract: '0x3B4D794a66304F130a4Db8F2551B0070dfCf5ca7',
    venueDepositGas: ETHEREUM_NATIVE_GAS,
    venueDepositGasUnits: { approve: 55_546, deposit: 288_649 },
  },
  [LIGHTER_RH_PROVIDER_KEY]: {
    venueDepositCollateral: ROBINHOOD_USDG,
    venueDepositContract: '0x94bAB9693Ba2f6358507eFfcbd372b0660AFfF9d',
    venueDepositGas: ROBINHOOD_NATIVE_GAS,
    venueDepositGasUnits: { approve: 58_356, deposit: 294_026 },
  },
}

const isSameAddress = (value: unknown, expected: Address): boolean =>
  typeof value === 'string' &&
  isAddress(value, { strict: false }) &&
  isAddressEqual(value, expected)

/** Check the direct deposit against the collateral and contract of its deployment. */
export const validateLighterDepositSteps = (
  providerKey: LighterProviderKey,
  steps: readonly ActionStep[],
  address: Address,
  request?: ActionValidationRequest
): void => {
  const isDeposit = request?.action === ActionType.DEPOSIT
  if (
    !isDeposit &&
    !steps.some(
      (step) => step.action === ActionType.DEPOSIT || 'txParams' in step
    )
  ) {
    return
  }
  function refuse(): never {
    throw new PerpsError(
      PerpsErrorCode.ValidationError,
      'Lighter deposit steps do not match the requested deposit.'
    )
  }
  const { venueDepositCollateral, venueDepositContract } =
    DEPOSIT_ASSETS[providerKey]
  const { chainId, address: token } = venueDepositCollateral
  const params = request?.params
  if (
    !isDeposit ||
    request.signingMethod !== SigningMethod.EVM_TX ||
    params === undefined ||
    !('tokenAddress' in params && 'chainId' in params && 'amount' in params) ||
    params.chainId !== chainId ||
    !isSameAddress(params.tokenAddress, token) ||
    typeof params.amount !== 'string' ||
    !/^[1-9]\d{0,77}$/.test(params.amount) ||
    BigInt(params.amount) > maxUint256 ||
    steps.length < 1 ||
    steps.length > 2
  ) {
    refuse()
  }
  const { assetIndex } = LIGHTER_COLLATERAL_ASSETS[providerKey]
  for (const [index, step] of steps.entries()) {
    if (step.action !== ActionType.DEPOSIT || !('txParams' in step)) {
      refuse()
    }
    const tx = step.txParams
    if (tx?.chainId !== chainId || !Array.isArray(tx.args)) {
      refuse()
    }
    const valid =
      index < steps.length - 1
        ? tx.functionName === 'approve' &&
          isSameAddress(tx.to, token) &&
          tx.args.length === 2 &&
          isSameAddress(tx.args[0], venueDepositContract) &&
          tx.args[1] === params.amount
        : tx.functionName === 'deposit' &&
          isSameAddress(tx.to, venueDepositContract) &&
          tx.args.length === 4 &&
          isSameAddress(tx.args[0], address) &&
          tx.args[1] === assetIndex &&
          tx.args[2] === LT_ROUTE_PERP &&
          tx.args[3] === params.amount
    if (!valid) {
      refuse()
    }
  }
}

/**
 * Resolve one Lighter instance's deposit flow from whether the account already
 * exists: an existing account takes a swap into the instance's venue collateral
 * when a LI.FI route credits it there. Every other case runs the venue deposit
 * on the chain that instance's collateral is deposited from.
 *
 * @public
 */
export function lighterDepositFlow(
  providerKey: LighterProviderKey,
  accountExists: boolean
): DepositFlow {
  const assets = DEPOSIT_ASSETS[providerKey]

  if (accountExists && assets.venueCollateral) {
    return { kind: 'lifiSwap', destination: assets.venueCollateral }
  }

  return {
    kind: 'venueDepositPipeline',
    chainId: assets.venueDepositCollateral.chainId,
    gasAsset: assets.venueDepositGas,
    collateral: assets.venueDepositCollateral,
    bridgeAction: ActionType.DEPOSIT,
    gasUnits: assets.venueDepositGasUnits,
  }
}
