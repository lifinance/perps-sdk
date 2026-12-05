import {
  type DecimalString,
  type Market,
  PerpsErrorCode,
} from '@lifi/perps-types'
import {
  roundDecimalString,
  roundDecimalStringToIncrement,
} from '../decimal/convert.js'
import { PerpsError } from '../errors/PerpsError.js'

/**
 * Snap a price half-up onto the market's `priceIncrement`, else onto the
 * power-of-ten grid of `priceDecimals`, trailing zeros stripped.
 *
 * @param venue - Venue name for the error message.
 * @throws {PerpsError} `ValidationError` when the market carries neither
 *   `priceIncrement` nor `priceDecimals`.
 * @public
 */
export function snapPriceToMarketGrid(
  market: Market,
  price: DecimalString,
  venue: string
): DecimalString {
  if (market.priceIncrement !== undefined) {
    return roundDecimalStringToIncrement(price, market.priceIncrement, 'round')
  }
  if (market.priceDecimals !== undefined) {
    return roundDecimalString(price, market.priceDecimals, 'round')
  }
  throw new PerpsError(
    PerpsErrorCode.ValidationError,
    `Market '${market.id}' carries no price grid; ${venue} order prices cannot ` +
      `be snapped without the market's tick increment.`
  )
}

/**
 * Snap a size toward zero onto the market's `sizeIncrement`, else onto the
 * power-of-ten grid of `szDecimals`, trailing zeros stripped. It never rounds
 * up, so the size cannot exceed the balance.
 *
 * @public
 */
export function snapSizeToMarketGrid(
  market: Market,
  size: DecimalString
): DecimalString {
  return market.sizeIncrement !== undefined
    ? roundDecimalStringToIncrement(size, market.sizeIncrement, 'truncate')
    : roundDecimalString(size, market.szDecimals, 'truncate')
}
