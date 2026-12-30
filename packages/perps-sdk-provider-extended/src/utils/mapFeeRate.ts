import { unknownToDecimalString } from '@lifi/perps-sdk'
import type { FeeTier } from '@lifi/perps-types'
import { EXTENDED_PROVIDER_KEY } from '../constants.js'
import type { ExtendedFeeRate } from '../types/wire.js'

/**
 * Map an Extended account fee row to a {@link FeeTier}. The builder fee is
 * not part of the venue rate.
 *
 * @throws {PerpsError} `SDKError` for a rate that is not a decimal.
 * @internal
 */
export const mapFeeRate = (row: ExtendedFeeRate): FeeTier => ({
  maker: unknownToDecimalString(
    row.makerFeeRate,
    'fees.makerFeeRate',
    EXTENDED_PROVIDER_KEY
  ),
  taker: unknownToDecimalString(
    row.takerFeeRate,
    'fees.takerFeeRate',
    EXTENDED_PROVIDER_KEY
  ),
})
