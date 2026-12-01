import { DepositStatus } from '@lifi/perps-types'

/**
 * Parse the `status` of a Lighter `/api/v1/deposit/history` row. `claimable`
 * maps to `FAILED`: the venue did not credit the deposit, and its funds wait in
 * the L1 pending balance for a claim. `undefined` for a value Lighter does not
 * document.
 */
export const parseDepositStatus = (
  status: string
): DepositStatus | undefined => {
  switch (status) {
    case 'pending':
      return DepositStatus.PENDING
    case 'completed':
      return DepositStatus.CREDITED
    case 'failed':
    case 'claimable':
      return DepositStatus.FAILED
    default:
      return undefined
  }
}
