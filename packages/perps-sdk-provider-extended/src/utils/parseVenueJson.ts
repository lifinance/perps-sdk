import { parse } from 'json-custom-numbers'

const PADDED_DECIMAL = /^-?\d+\.\d+$/

// Extended pads decimal strings to 16 places ("0.0066100000000000").
const trimPaddedDecimal = (value: string): string => {
  if (!PADDED_DECIMAL.test(value)) {
    return value
  }
  const trimmed = value.replace(/\.?0+$/, '')
  return trimmed === '-0' ? '0' : trimmed
}

/**
 * Parse an Extended JSON body, reading each integer above 2^53 as its exact
 * decimal string. Extended order ids exceed 2^53 and `JSON.parse` silently
 * rounds them; Extended's own frontend uses the same library for this.
 * Decimal strings lose their trailing zeros, so `"46653.0000000000000000"`
 * reads as `"46653"`.
 *
 * @internal
 */
export function parseVenueJson(text: string): unknown {
  return parse(
    text,
    (_key, value) =>
      typeof value === 'string' ? trimPaddedDecimal(value) : value,
    (_key, source) => {
      const value = Number(source)
      return Number.isInteger(value) &&
        !Number.isSafeInteger(value) &&
        /^-?\d+$/.test(source)
        ? source
        : value
    }
  )
}
