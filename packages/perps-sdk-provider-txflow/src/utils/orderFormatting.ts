/**
 * TxFlow order size and price snapping. TxFlow's grids are `priceTick` and
 * `10^-szDecimals`. The tick need not be a power of ten. The helpers
 * snap onto `priceIncrement` / `sizeIncrement` when the market carries them,
 * else onto the power-of-ten grid of `priceDecimals` / `szDecimals`. Prices
 * round half-up; sizes truncate toward zero.
 */

import {
  PerpsError,
  roundDecimalString,
  roundDecimalStringToIncrement,
} from '@lifi/perps-sdk'
import {
  type DecimalString,
  type Market,
  PerpsErrorCode,
} from '@lifi/perps-types'

/**
 * Snap a price onto a TxFlow market's tick grid: half-up to the nearest
 * `priceIncrement` (or the grid implied by `priceDecimals`), trailing zeros
 * stripped.
 *
 * @throws {PerpsError} `ValidationError` when the market carries neither
 *   `priceIncrement` nor `priceDecimals` — without the venue's tick grid no
 *   correct price can be produced.
 * @public
 */
export function snapOrderPrice(
  market: Market,
  price: DecimalString
): DecimalString {
  if (market.priceIncrement !== undefined) {
    return roundDecimalStringToIncrement(price, market.priceIncrement, 'round')
  }
  if (market.priceDecimals !== undefined) {
    return roundDecimalString(price, market.priceDecimals, 'round')
  }
  throw new PerpsError(
    PerpsErrorCode.ValidationError,
    `Market '${market.id}' carries no price grid; TxFlow order prices cannot ` +
      `be snapped without the market's tick increment.`
  )
}

/**
 * Snap a size onto a TxFlow market's lot grid: truncated toward zero (never
 * rounded up, so the size cannot exceed the user's balance) to the market's
 * `sizeIncrement` (or the grid implied by `szDecimals`), trailing zeros
 * stripped.
 *
 * @param size - Size in base-asset units as a non-negative magnitude.
 * @public
 */
export function snapOrderSize(
  market: Market,
  size: DecimalString
): DecimalString {
  return market.sizeIncrement !== undefined
    ? roundDecimalStringToIncrement(size, market.sizeIncrement, 'truncate')
    : roundDecimalString(size, market.szDecimals, 'truncate')
}
