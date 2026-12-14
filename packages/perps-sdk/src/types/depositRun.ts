import type { RouteExtended } from '@lifi/sdk'
import type { DepositPlanReady } from './deposit.js'
import type { SignActionProgress } from './provider.js'

/**
 * The phase of a deposit run. `sent` means the last step completed, not
 * that the venue credited the deposit. A run can return `sent` when the
 * provider cannot report credit.
 *
 * @public
 */
export type DepositRunPhase = 'sending' | 'sent' | 'credited' | 'failed'

/**
 * The status of one step in a deposit run. `sent` means that the step's own
 * completion signal fired: the transaction receipt, or LI.FI `DONE`.
 *
 * @public
 */
export type DepositStepStatus = 'pending' | 'sending' | 'sent' | 'failed'

/**
 * The run state of one deposit step, with the data a resume needs to
 * continue it without a second broadcast.
 *
 * @public
 */
export interface DepositStepState {
  status: DepositStepStatus
  /** The source-chain transaction of the step, once it is broadcast. */
  txHash?: string
  /** A LI.FI step's route with its execution, as LI.FI last reported it. */
  route?: RouteExtended
  /** The on-chain legs of a `venueDeposit` step, as the venue reported them. */
  legs?: SignActionProgress[]
  error?: string
  userRejected?: true
}

/**
 * Plain serializable state of a deposit run. `steps` holds one entry per
 * `plan.steps` entry, in the same order.
 *
 * @public
 */
export interface DepositRunState {
  plan: DepositPlanReady
  steps: DepositStepState[]
  phase: DepositRunPhase
  /** `true` once the venue reports the account that the plan creates. */
  accountCreated?: boolean
  error?: string
  userRejected?: true
  /** Unix epoch milliseconds of the first step's start. */
  startedAt: number
}
