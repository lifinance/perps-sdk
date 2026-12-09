import { PerpsError } from '@lifi/perps-sdk'
import {
  type ActivityItem,
  ActivityType,
  PerpsErrorCode,
} from '@lifi/perps-types'

/** @internal */
export const ACTIVITY_SOURCES = [
  'operations',
  'funding',
  'liquidations',
  'deleverages',
] as const

/** @internal */
export type ExtendedActivitySource = (typeof ACTIVITY_SOURCES)[number]

/**
 * `getActivity` cursor, in the format of the Ondo provider: base64url JSON
 * with one venue cursor per source that has more rows, and the merged rows
 * that did not fit on the previous page. An absent source is exhausted.
 *
 * @internal
 */
export interface ExtendedActivityCursor {
  sources: Partial<Record<ExtendedActivitySource, string>>
  overflow: ActivityItem[]
}

const invalid = (detail: string): PerpsError =>
  new PerpsError(
    PerpsErrorCode.ValidationError,
    `Invalid Extended activity cursor: ${detail}`
  )

/** Encode a cursor, or `undefined` when no source has more rows and no overflow remains. @internal */
export const encodeActivityCursor = (
  cursor: ExtendedActivityCursor
): string | undefined => {
  const compact: Record<string, unknown> = {}
  for (const source of ACTIVITY_SOURCES) {
    if (cursor.sources[source] !== undefined) {
      compact[source] = cursor.sources[source]
    }
  }
  if (cursor.overflow.length > 0) {
    compact.overflow = cursor.overflow
  }
  if (Object.keys(compact).length === 0) {
    return undefined
  }
  return toBase64Url(JSON.stringify({ version: 2, ...compact }))
}

/** Decode a cursor; a malformed one throws `ValidationError` rather than restart from page one. @internal */
export const decodeActivityCursor = (
  cursor: string | undefined
): ExtendedActivityCursor | undefined => {
  if (cursor === undefined) {
    return undefined
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(fromBase64Url(cursor))
  } catch {
    throw invalid('not base64url-encoded JSON')
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw invalid('expected a JSON object')
  }
  const record = parsed as Record<string, unknown>
  const sources: ExtendedActivityCursor['sources'] = {}
  for (const source of ACTIVITY_SOURCES) {
    const value = record[source]
    if (value === undefined) {
      continue
    }
    if (typeof value !== 'string' || value.length === 0) {
      throw invalid(`${source} must be a non-empty string`)
    }
    sources[source] = value
  }
  const overflow = record.overflow ?? []
  if (!Array.isArray(overflow)) {
    throw invalid('overflow must be an array')
  }
  return { sources, overflow: overflow.map(toOverflowItem) }
}

const ACTIVITY_TYPES: readonly string[] = Object.values(ActivityType)

const toOverflowItem = (row: unknown, index: number): ActivityItem => {
  if (row === null || typeof row !== 'object' || Array.isArray(row)) {
    throw invalid(`overflow[${index}] must be an object`)
  }
  const item = row as Record<string, unknown>
  for (const field of ['id', 'provider', 'timestamp'] as const) {
    if (typeof item[field] !== 'string') {
      throw invalid(`overflow[${index}] ${field} must be a string`)
    }
  }
  if (typeof item.type !== 'string' || !ACTIVITY_TYPES.includes(item.type)) {
    throw invalid(`overflow[${index}] carries an unknown activity type`)
  }
  return row as ActivityItem
}

const toBase64Url = (text: string): string => {
  let binary = ''
  for (const byte of new TextEncoder().encode(text)) {
    binary += String.fromCharCode(byte)
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

const fromBase64Url = (text: string): string => {
  const base64 = text.replace(/-/g, '+').replace(/_/g, '/')
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4)
  return new TextDecoder().decode(
    Uint8Array.from(atob(padded), (char) => char.charCodeAt(0))
  )
}
