/** Small value helpers shared by the question, scope, and workflow modules. */

/**
 * Whether a caller-supplied value is absent or a blank string.
 * @param value - candidate value.
 * @returns true when the value carries no input.
 */
export function isUnset(value: unknown): boolean {
  return value === null || value === undefined || (typeof value === 'string' && value.trim() === '')
}

/**
 * Read an untyped value as a list.
 * @param value - candidate value.
 * @returns the array itself, or an empty array for anything else.
 */
export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}
