import { isPlainObject } from './json.js'

/** Plain JSON object used across coordinators and transports. */
export type JsonRecord = Record<string, unknown>

/**
 * Canonical plain-object guard. Local `isRecord` copies in coordinators
 * should delegate to (or be replaced by) this helper.
 */
export const isRecord = isPlainObject

/** Coerce an unknown value to a record; non-objects become an empty record. */
export const asRecord = (value: unknown): JsonRecord => (isRecord(value) ? value : {})
