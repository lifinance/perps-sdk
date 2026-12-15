import { PerpsErrorCode } from '@lifi/perps-types'

/**
 * The classification of an Extended error `code`. `message` replaces the
 * venue's own text when that text does not tell the trader what to do.
 */
export interface ExtendedBodyError {
  code: PerpsErrorCode
  message?: string
}

const rejected = (message: string): ExtendedBodyError => ({
  code: PerpsErrorCode.ExchangeRejected,
  message,
})

const invalid = (message: string): ExtendedBodyError => ({
  code: PerpsErrorCode.ValidationError,
  message,
})

/**
 * Extended error codes, from the "Error responses" table of
 * https://api.docs.extended.exchange/.
 */
const EXTENDED_BODY_ERRORS: ReadonlyMap<number, ExtendedBodyError> = new Map([
  [
    1001,
    {
      code: PerpsErrorCode.MarketNotFound,
      message: 'Extended does not list this market.',
    },
  ],
  [1002, rejected('This market is disabled on Extended.')],
  [
    1010,
    rejected('Extended is in maintenance. Try again when it is back online.'),
  ],
  [1011, rejected('Extended accepts only post-only orders right now.')],
  [
    1012,
    rejected('Extended accepts only orders that reduce a position right now.'),
  ],
  [
    1014,
    rejected(
      'This market accepts only orders that reduce a position on Extended.'
    ),
  ],
  [1016, rejected('This market is paused on Extended.')],
  [1017, rejected('This market is not open for trading on Extended yet.')],
  [1049, invalid('The leverage is below the minimum for this market.')],
  [1050, invalid('The leverage is above the maximum for this market.')],
  [
    1052,
    {
      code: PerpsErrorCode.InsufficientMargin,
      message: 'The margin is too low for this leverage.',
    },
  ],
  [1120, invalid('The order size is below the minimum for this market.')],
  [
    1121,
    invalid('The order size does not match the size step of this market.'),
  ],
  [1122, invalid('The order value is above the maximum for this market.')],
  [1123, invalid('The order size has too many decimals for this market.')],
  [1124, invalid('The price does not match the price step of this market.')],
  [1125, invalid('The price has too many decimals for this market.')],
  [
    1126,
    rejected(
      'This market has too many open orders on Extended. Cancel some first.'
    ),
  ],
  [
    1127,
    rejected(
      'The position would be larger than this market allows at this leverage.'
    ),
  ],
  [
    1136,
    invalid('A reduce-only order cannot be larger than the open position.'),
  ],
  [
    1137,
    {
      code: PerpsErrorCode.PositionNotFound,
      message: 'A reduce-only order needs an open position in this market.',
    },
  ],
  [
    1138,
    invalid(
      'A reduce-only order must be on the opposite side of the position.'
    ),
  ],
  [
    1140,
    {
      code: PerpsErrorCode.InsufficientBalance,
      message: 'The order costs more than the available balance.',
    },
  ],
  [
    1141,
    invalid(
      'The limit price is too far from the mark price for Extended. Move it closer to the mark price.'
    ),
  ],
  [
    1147,
    {
      code: PerpsErrorCode.InsufficientMargin,
      message: 'The open loss of this order would exceed the account equity.',
    },
  ],
  [1156, rejected('This market is outside its trading hours on Extended.')],
  [
    2100,
    rejected(
      'Extended blocks new orders on this account. Open orders can still be cancelled.'
    ),
  ],
])

/**
 * Classifies an Extended error `code`. Returns `undefined` for every other
 * code so the status-driven layer decides.
 */
export const extendedErrorFromBody = (
  venueCode: number | undefined
): ExtendedBodyError | undefined =>
  venueCode === undefined ? undefined : EXTENDED_BODY_ERRORS.get(venueCode)
