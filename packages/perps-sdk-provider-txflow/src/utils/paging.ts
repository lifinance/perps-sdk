import { isUnsignedIntegerString } from '@lifi/perps-sdk'
import { PerpsErrorCode } from '@lifi/perps-types'
import { buildTxflowError } from './txflowError.js'

/**
 * Parse an offset cursor from a previous page. No cursor is offset `0`.
 *
 * @throws {PerpsError} `ValidationError` for a cursor that is not a safe
 *   non-negative integer.
 * @internal
 */
export const parseOffsetCursor = (cursor: string | undefined): number => {
  if (cursor === undefined) {
    return 0
  }
  const offset = Number(cursor)
  if (!isUnsignedIntegerString(cursor) || !Number.isSafeInteger(offset)) {
    throw buildTxflowError(
      PerpsErrorCode.ValidationError,
      `TxFlow page cursor is not a valid offset: ${cursor}`
    )
  }
  return offset
}
