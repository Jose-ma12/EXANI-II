/** A query value as a positive integer, or `fallback` when it is missing, not a number, fractional or below 1. */
export function positiveInt(value: unknown, fallback: number) {
  const n = Number(value)
  return Number.isInteger(n) && n > 0 ? n : fallback
}

/*
 * Ids that reach .doc(): a "/" would point to another collection or document (and Firestore throws on an odd
 * number of segments, which would be a 500). Every id this app creates matches this pattern.
 */
export const isValidDocId = (id: unknown): id is string => typeof id === 'string' && /^[A-Za-z0-9_-]+$/.test(id)
