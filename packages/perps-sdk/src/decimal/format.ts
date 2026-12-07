import type { DecimalString } from '@lifi/perps-types'
import Big from 'big.js'
import {
  absDecimalString,
  divideDecimalStringRoundDown,
  multiplyDecimalString,
} from './arithmetic.js'
import { compareDecimalStrings } from './compare.js'
import {
  type DecimalRounding,
  numberToDecimalString,
  roundDecimalString,
} from './convert.js'
import { bigToDecimalString, decimalStringToBig } from './decimalStringToBig.js'

/**
 * Options shared by the human-facing display formatters.
 *
 * @public
 */
export interface FormatOptions {
  /** Fixed number of decimal places. Defaults are per-formatter. */
  decimals?: number
  /**
   * Rendered when the value is null, undefined, blank or a non-finite number.
   * A string that is not a decimal is shown unchanged. Defaults to `'—'`.
   */
  placeholder?: string
  /** BCP 47 locale for the digits, grouping, decimal separator and signs (e.g. `'en-US'`). */
  locale?: string
  /**
   * Rounding applied when reducing to `decimals` places. Defaults to
   * `'halfUp'`. `'floor'` truncates toward zero (matching big.js `roundDown`),
   * so the rendered magnitude never exceeds the source — use it for readouts
   * validated against a ceiling (available balance, removable margin).
   */
  rounding?: RoundingMode
}

/**
 * Options for {@link formatNumber}.
 *
 * @public
 */
export interface NumberFormatOptions extends FormatOptions {
  /** Drops trailing fraction zeros: `50.00` renders as `50`, `12.50` as `12.5`. */
  trimZeros?: boolean
}

/**
 * Options for {@link formatCompactNumber}.
 *
 * @public
 */
export interface CompactNumberOptions extends NumberFormatOptions {
  /**
   * Significant digits of the compact mantissa, with trailing zeros dropped
   * (`84.5K`, `1M`). Replaces `decimals` when set.
   */
  significantDigits?: number
  /** Magnitudes below this value render as {@link formatNumber}, with no suffix. */
  compactFrom?: DecimalString
}

/**
 * Options for {@link formatCompactUsd}.
 *
 * @public
 */
export interface CompactUsdOptions extends FormatOptions {
  /**
   * Significant digits of the compact mantissa, with trailing zeros dropped
   * (`$84.5K`, `$1M`). Replaces `decimals` when set.
   */
  significantDigits?: number
  /** Magnitudes below this value render as {@link formatUsd}, with no suffix. */
  compactFrom?: DecimalString
}

/**
 * Rounding mode for {@link FormatOptions.rounding}.
 *
 * @public
 */
export type RoundingMode = 'halfUp' | 'floor'

const DEFAULT_PLACEHOLDER = '—'

type FormatInput = number | DecimalString | string | null | undefined

/**
 * Read a display input as a `Big`. `null` means the formatter renders the
 * placeholder; a string that does not match the decimal pattern is returned
 * unchanged for display.
 */
function toBig(value: FormatInput): Big | null | string {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? new Big(value) : null
  }
  if (typeof value !== 'string' || value.trim() === '') {
    return null
  }
  try {
    return decimalStringToBig(value)
  } catch {
    return value
  }
}

interface NumberSymbols {
  /** The locale digit at the index of each ASCII digit. */
  digits: readonly string[]
  decimal: string
  minusSign: string
  plusSign: string
}

function buildNumberSymbols(locale: string | undefined): NumberSymbols {
  const formatter = new Intl.NumberFormat(locale, {
    minimumIntegerDigits: 10,
    signDisplay: 'always',
    useGrouping: false,
  })
  // Ten integer digits print `-123456789.5` as `-0123456789.5`: every digit, in order.
  const negative = formatter.formatToParts(-123_456_789.5)
  // A sign is every part before the first digit, so it keeps a bidi mark (U+061C in `ar-EG`).
  const [minusSign, plusSign] = [negative, formatter.formatToParts(1)].map(
    (parts) =>
      parts
        .slice(
          0,
          parts.findIndex((part) => part.type === 'integer')
        )
        .map((part) => part.value)
        .join('')
  )
  return {
    digits: Array.from(
      negative.find((part) => part.type === 'integer')?.value ?? ''
    ),
    decimal: negative.find((part) => part.type === 'decimal')?.value ?? '',
    minusSign,
    plusSign,
  }
}

/**
 * Reduce `value` to `decimals` places then split into the locale sign and the
 * locale-formatted absolute body. The sign is derived from the reduced value
 * so magnitudes that collapse to zero render without a spurious minus or plus.
 * `signed` emits the plus sign for positives; `rounding` selects half-up or
 * truncation.
 */
function signAndBody(
  value: Big,
  decimals: number,
  locale: string | undefined,
  grouping: boolean,
  rounding: RoundingMode,
  signed: boolean,
  trimZeros = false
): { sign: string; body: string } {
  const symbols = buildNumberSymbols(locale)
  const reduced = value.round(
    decimals,
    rounding === 'floor' ? Big.roundDown : Big.roundHalfUp
  )
  const sign = reduced.lt(0)
    ? symbols.minusSign
    : signed && reduced.gt(0)
      ? symbols.plusSign
      : ''
  const [integerPart = '0', paddedFraction] = reduced
    .abs()
    .toFixed(decimals)
    .split('.')
  const fractionPart = trimZeros
    ? paddedFraction?.replace(/0+$/, '') || undefined
    : paddedFraction
  // `useGrouping: true` means 'always'; the locale default leaves a four-digit `es` or `pl` integer ungrouped.
  const integerBody = BigInt(integerPart).toLocaleString(
    locale,
    grouping ? undefined : { useGrouping: false }
  )
  const body =
    fractionPart === undefined
      ? integerBody
      : `${integerBody}${symbols.decimal}${fractionPart.replace(/\d/g, (digit) => symbols.digits[Number(digit)])}`
  return { sign, body }
}

/**
 * Auto-detect a sensible number of decimal places from a value's magnitude:
 * `>=1` → 2, `>=0.1` → 4, `>=0.01` → 5, otherwise 6.
 */
function autoDecimals(abs: Big): number {
  if (abs.gte(1)) {
    return 2
  }
  if (abs.gte('0.1')) {
    return 4
  }
  if (abs.gte('0.01')) {
    return 5
  }
  return 6
}

/**
 * Format a bare number, unsigned, with no currency symbol: `1,234.50`,
 * `-1,500.00`, `0.00`. The core the `$`/`%` formatters wrap; use it for
 * balance labels and symbol-suffixed amounts (`12.5 LIT`).
 *
 * Two decimal places with locale digit grouping by default. Negatives keep a
 * leading `-`. `rounding: 'floor'` truncates toward zero so the rendered
 * magnitude never exceeds the source (`99.999` at 2dp → `99.99`, `-99.999` →
 * `-99.99`). Null/undefined/non-finite input renders the placeholder.
 *
 * @public
 */
export function formatNumber(
  value: FormatInput,
  options: NumberFormatOptions = {}
): string {
  const {
    decimals = 2,
    placeholder = DEFAULT_PLACEHOLDER,
    locale,
    rounding = 'halfUp',
    trimZeros,
  } = options
  const n = toBig(value)
  if (n === null) {
    return placeholder
  }
  if (typeof n === 'string') {
    return n
  }
  const { sign, body } = signAndBody(
    n,
    decimals,
    locale,
    true,
    rounding,
    false,
    trimZeros
  )
  return `${sign}${body}`
}

/**
 * Format a USD value, unsigned: `$1,234.50`, `-$1,500.00`, `$0.00`.
 *
 * Two decimal places with locale digit grouping. Negatives place the `-`
 * before the `$`. Null/undefined/non-finite input renders the placeholder.
 *
 * @public
 */
export function formatUsd(
  value: FormatInput,
  options: FormatOptions = {}
): string {
  const {
    decimals = 2,
    placeholder = DEFAULT_PLACEHOLDER,
    locale,
    rounding = 'halfUp',
  } = options
  const n = toBig(value)
  if (n === null) {
    return placeholder
  }
  if (typeof n === 'string') {
    return n
  }
  const { sign, body } = signAndBody(n, decimals, locale, true, rounding, false)
  return `${sign}$${body}`
}

/**
 * Format a USD value with an explicit sign: `+$1.43`, `-$1.43`, `$0.00`.
 *
 * The sign is derived after rounding, so sub-cent magnitudes render `$0.00`
 * (no spurious `+`/`-`). Null/undefined/non-finite input renders the
 * placeholder.
 *
 * @public
 */
export function formatSignedUsd(
  value: FormatInput,
  options: FormatOptions = {}
): string {
  const {
    decimals = 2,
    placeholder = DEFAULT_PLACEHOLDER,
    locale,
    rounding = 'halfUp',
  } = options
  const n = toBig(value)
  if (n === null) {
    return placeholder
  }
  if (typeof n === 'string') {
    return n
  }
  const { sign, body } = signAndBody(n, decimals, locale, true, rounding, true)
  return `${sign}$${body}`
}

/**
 * Format a percentage with an explicit sign and no grouping: `+1.43%`,
 * `-1.43%`, `0.00%`.
 *
 * The sign is derived after rounding, so sub-threshold magnitudes render
 * `0.00%`. Null/undefined/non-finite input renders the placeholder.
 *
 * @public
 */
export function formatSignedPercent(
  value: FormatInput,
  options: FormatOptions = {}
): string {
  const {
    decimals = 2,
    placeholder = DEFAULT_PLACEHOLDER,
    locale,
    rounding = 'halfUp',
  } = options
  const n = toBig(value)
  if (n === null) {
    return placeholder
  }
  if (typeof n === 'string') {
    return n
  }
  const { sign, body } = signAndBody(n, decimals, locale, false, rounding, true)
  return `${sign}${body}%`
}

/**
 * Format a price, unsigned, with decimals auto-detected from magnitude:
 * `$1,234.50`, `$0.1234`, `-$1,500.00`.
 *
 * Decimals follow {@link autoDecimals} unless `options.decimals` is given.
 * Grouping applies once the absolute value reaches 1000. Negatives place the
 * `-` before the `$`. Null/undefined/non-finite input renders the placeholder.
 *
 * @public
 */
export function formatPrice(
  value: FormatInput,
  options: FormatOptions = {}
): string {
  const {
    placeholder = DEFAULT_PLACEHOLDER,
    locale,
    rounding = 'halfUp',
  } = options
  const n = toBig(value)
  if (n === null) {
    return placeholder
  }
  if (typeof n === 'string') {
    return n
  }
  const abs = n.abs()
  const decimals = options.decimals ?? autoDecimals(abs)
  const { sign, body } = signAndBody(
    n,
    decimals,
    locale,
    abs.gte(1000),
    rounding,
    false
  )
  return `${sign}$${body}`
}

const COMPACT_TIER_SIZE = 1_000

const COMPACT_TIERS = [
  [1_000, 'K'],
  [1_000_000, 'M'],
] as const

const COMPACT_DECIMAL_ROUNDING: Record<RoundingMode, DecimalRounding> = {
  halfUp: 'round',
  floor: 'truncate',
}

/** Significant digits span the whole number: one digit truncates `84.559` to `80`. */
function roundToSignificantDigits(
  value: string,
  significantDigits: number,
  rounding: DecimalRounding
): string {
  const integerPart = roundDecimalString(absDecimalString(value), 0, 'truncate')
  const integerDigits = integerPart === '0' ? 0 : integerPart.length
  const decimals = significantDigits - integerDigits
  if (decimals >= 0) {
    return roundDecimalString(value, decimals, rounding)
  }
  const scale = `1${'0'.repeat(-decimals)}`
  return multiplyDecimalString(
    roundDecimalString(divideDecimalStringRoundDown(value, scale), 0, rounding),
    scale
  )
}

function compactMantissa(
  value: string,
  divisor: number,
  decimals: number,
  significantDigits: number | undefined,
  rounding: DecimalRounding
): string {
  const scaled = divideDecimalStringRoundDown(
    value,
    numberToDecimalString(divisor)
  )
  return significantDigits === undefined
    ? roundDecimalString(scaled, decimals, rounding)
    : roundToSignificantDigits(scaled, significantDigits, rounding)
}

/** The compact core: `plain` renders the value below the tiers and each mantissa. */
function formatCompact(
  value: FormatInput,
  options: CompactNumberOptions,
  plain: typeof formatNumber
): string {
  const {
    decimals = 2,
    placeholder = DEFAULT_PLACEHOLDER,
    locale,
    rounding = 'halfUp',
    significantDigits,
    compactFrom,
    trimZeros,
  } = options
  const n = toBig(value)
  if (n === null) {
    return placeholder
  }
  if (typeof n === 'string') {
    return n
  }
  const decimal = bigToDecimalString(n)
  const abs = absDecimalString(decimal)
  if (
    compareDecimalStrings(abs, numberToDecimalString(COMPACT_TIER_SIZE)) < 0 ||
    (compactFrom !== undefined && compareDecimalStrings(abs, compactFrom) < 0)
  ) {
    return plain(value, options)
  }
  const decimalRounding = COMPACT_DECIMAL_ROUNDING[rounding]
  const render = (mantissa: string, suffix: string): string => {
    const mantissaDecimals =
      significantDigits === undefined
        ? decimals
        : (mantissa.split('.')[1]?.length ?? 0)
    return `${plain(mantissa, { locale, decimals: mantissaDecimals, trimZeros })}${suffix}`
  }
  // The tier is picked after rounding, so 999,999.99 promotes to M, not 1000K.
  for (const [divisor, suffix] of COMPACT_TIERS) {
    const mantissa = compactMantissa(
      decimal,
      divisor,
      decimals,
      significantDigits,
      decimalRounding
    )
    if (
      compareDecimalStrings(
        absDecimalString(mantissa),
        numberToDecimalString(COMPACT_TIER_SIZE)
      ) < 0
    ) {
      return render(mantissa, suffix)
    }
  }
  return render(
    compactMantissa(
      decimal,
      1_000_000_000,
      decimals,
      significantDigits,
      decimalRounding
    ),
    'B'
  )
}

/**
 * Format a number compactly with a `B`/`M`/`K` suffix and no currency symbol:
 * `1.23B`, `45.60M`, `789.00K`, `12.34`.
 *
 * Values below 1000 (or `compactFrom`) render as {@link formatNumber}.
 * `rounding: 'floor'` truncates toward zero, so a compact balance is never
 * overstated. Null/undefined/non-finite input renders the placeholder.
 *
 * @public
 */
export function formatCompactNumber(
  value: FormatInput,
  options: CompactNumberOptions = {}
): string {
  return formatCompact(value, options, formatNumber)
}

/**
 * Format a USD value compactly with a `B`/`M`/`K` suffix: `$1.23B`, `$45.6M`,
 * `$789.0K`, `$12.34`.
 *
 * Values below 1000 (or `compactFrom`) render as {@link formatUsd}. Negatives
 * place the `-` before the `$`. `rounding: 'floor'` truncates toward zero, so
 * a compact balance is never overstated. Null/undefined/non-finite input
 * renders the placeholder.
 *
 * @public
 */
export function formatCompactUsd(
  value: FormatInput,
  options: CompactUsdOptions = {}
): string {
  return formatCompact(value, options, formatUsd)
}
