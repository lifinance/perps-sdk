import { PerpsError } from '@lifi/perps-sdk'
import type { PerpsErrorCode } from '@lifi/perps-types'
import { TXFLOW_PROVIDER_KEY } from '../constants.js'

/** Build a {@link PerpsError} tagged with the TxFlow provider key. @internal */
export const buildTxflowError = (
  code: PerpsErrorCode,
  message: string
): PerpsError => {
  const error = new PerpsError(code, message)
  error.tool = TXFLOW_PROVIDER_KEY
  return error
}
