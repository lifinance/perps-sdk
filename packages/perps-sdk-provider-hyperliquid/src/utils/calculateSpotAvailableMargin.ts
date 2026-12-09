import {
  addDecimalString,
  createSafeFunction,
  subtractDecimalString,
  unknownToDecimalString,
} from '@lifi/perps-sdk'
import type { DecimalString } from '@lifi/perps-types'
import { PROVIDER_KEY } from '../constants.js'
import type { HlSpotBalance } from '../types/index.js'
import { assetIsOutcome } from './assetId.js'

export const calculateSpotAvailableMargin = (
  balances: readonly HlSpotBalance[],
  quoteAssetIds: ReadonlySet<string>
): DecimalString => {
  let available: DecimalString = '0'
  for (const { coin, token, total, hold } of balances) {
    if (assetIsOutcome(coin) || !quoteAssetIds.has(String(token))) {
      continue
    }
    const free = subtractDecimalString(
      unknownToDecimalString(
        total,
        'spotClearinghouseState.total',
        PROVIDER_KEY
      ),
      unknownToDecimalString(hold, 'spotClearinghouseState.hold', PROVIDER_KEY)
    )
    available = addDecimalString(available, free)
  }
  return available
}

export const safeCalculateSpotAvailableMargin = createSafeFunction(
  'calculateSpotAvailableMargin',
  calculateSpotAvailableMargin
)
