import type { ActionType, DecimalString } from '@lifi/perps-types'
import type { Route } from '@lifi/sdk'
import type { Address } from 'viem'

/**
 * A token the SDK declares as part of a deposit flow, by full on-chain
 * identity. Matched by `chainId` + `address`: a symbol is not identity — the
 * Hyperliquid venue chain lists two `USDC` contracts with different decimals.
 *
 * @public
 */
export interface DeclaredDepositAsset {
  /** EVM chain id on which the asset is held or broadcast. */
  chainId: number
  /** EIP-55 checksummed address; the zero address denotes native gas. */
  address: Address
  /** Decimal places used by the token; native gas assets use 18. */
  decimals: number
}

/**
 * Fund the account by swapping whatever the user holds into `destination`
 * through the LI.FI surface. The source token is picked inside that surface, so
 * it is not part of the flow; LI.FI routing owns whether that resolves to a
 * same-chain swap or a bridge.
 *
 * @public
 */
export interface DepositFlowLifiSwap {
  kind: 'lifiSwap'
  /** Destination collateral token and its full chain identity. */
  destination: DeclaredDepositAsset
  /**
   * Credited address when it is not the user's own — a venue-provisioned
   * deposit address. Absent means the user's address receives the deposit.
   */
  toAddress?: Address
}

/**
 * Gas units the two venue-deposit transactions spend on the pipeline chain.
 *
 * @public
 */
export interface VenueDepositGasUnits {
  /** `gasUsed` of the collateral approval. */
  approve: number
  /**
   * Gas limit a wallet sets on the venue deposit. A wallet checks the balance
   * against `gasLimit × maxFeePerGas`, not against `gasUsed`.
   */
  deposit: number
}

/**
 * Fund an address that has no venue account yet, or an existing account on a
 * venue whose collateral no LI.FI route credits directly. Collateral and the
 * native gas to broadcast with are both needed on `chainId`, where the venue's
 * {@link ActionType.DEPOSIT} action stages the on-chain legs that credit the
 * account and open it when none exists.
 *
 * @public
 */
export interface DepositFlowVenueDepositPipeline {
  kind: 'venueDepositPipeline'
  /** Chain on which the deposit legs broadcast; the wallet must be switched here. */
  chainId: number
  /** Native gas asset needed to broadcast the deposit legs. */
  gasAsset: DeclaredDepositAsset
  /** Collateral asset the venue deposit credits. */
  collateral: DeclaredDepositAsset
  /** Action type used to stage the deposit pipeline. */
  bridgeAction: ActionType.DEPOSIT
  /** Gas units for approval and deposit. If absent, only the LI.FI suggestion applies. */
  gasUnits?: VenueDepositGasUnits
}

/**
 * The venue cannot name a deposit destination until the listed setup actions
 * are satisfied — Ondo provisions its deposit address behind a signed-in
 * session.
 *
 * @public
 */
export interface DepositFlowSetupRequired {
  kind: 'setupRequired'
  /** Setup action types that must be completed, in execution order. */
  setup: ActionType[]
}

/**
 * The single deposit flow a venue offers one address, resolved from the venue's
 * account and setup state.
 *
 * @public
 */
export type DepositFlow =
  | DepositFlowLifiSwap
  | DepositFlowVenueDepositPipeline
  | DepositFlowSetupRequired

/**
 * The asset a deposit spends, by chain, token, and base-unit amount.
 *
 * @public
 */
export interface DepositSource {
  chainId: number
  /** ERC-20 address, or the zero address for the native token. */
  tokenAddress: Address
  /** Amount in base units of the token. */
  amount: DecimalString
}

/**
 * A LI.FI route that buys the native gas the venue deposit or the raw transfer
 * needs on its chain. The route spends source tokens in addition to
 * {@link DepositSource.amount}.
 *
 * @public
 */
export interface DepositStepRefuel {
  kind: 'refuel'
  route: Route
}

/**
 * A LI.FI route that swaps the source into the pipeline collateral on the
 * pipeline chain, ahead of the venue deposit.
 *
 * @public
 */
export interface DepositStepFundingSwap {
  kind: 'fundingSwap'
  route: Route
}

/**
 * A LI.FI route that credits the venue destination directly.
 *
 * @public
 */
export interface DepositStepLifiSwap {
  kind: 'lifiSwap'
  route: Route
}

/**
 * A plain ERC-20 `transfer` of the destination token to a venue-provisioned
 * deposit address.
 *
 * @public
 */
export interface DepositStepRawTransfer {
  kind: 'rawTransfer'
  chainId: number
  tokenAddress: Address
  /** Amount in base units of the token. */
  amount: DecimalString
  toAddress: Address
}

/**
 * The venue {@link ActionType.DEPOSIT} action, with the params it takes.
 *
 * @public
 */
export interface DepositStepVenueDeposit {
  kind: 'venueDeposit'
  chainId: number
  tokenAddress: Address
  /**
   * Amount in base units of the token: the source amount, or the
   * `toAmountMin` of the funding swap that precedes this step.
   */
  amount: DecimalString
}

/**
 * One step of a {@link DepositPlan}, with the data a runner needs to execute it.
 *
 * @public
 */
export type DepositStep =
  | DepositStepRefuel
  | DepositStepFundingSwap
  | DepositStepLifiSwap
  | DepositStepRawTransfer
  | DepositStepVenueDeposit

/**
 * The venue setup that must complete before a deposit can be planned.
 *
 * @public
 */
export interface DepositPlanSetupRequired {
  kind: 'setupRequired'
  /** Setup action types that must be completed, in execution order. */
  setup: ActionType[]
}

/**
 * The ordered steps that fund the venue account from the source asset.
 *
 * @public
 */
export interface DepositPlanReady {
  kind: 'ready'
  provider: string
  /** The address that the deposit funds. */
  address: Address
  flow: DepositFlowLifiSwap | DepositFlowVenueDepositPipeline
  /** The provider reported no account for the address before the deposit. */
  createsAccount: boolean
  steps: DepositStep[]
}

/**
 * Plain serializable data that a runner executes and can save.
 *
 * @public
 */
export type DepositPlan = DepositPlanSetupRequired | DepositPlanReady
