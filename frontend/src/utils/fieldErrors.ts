import type { ApiError } from '../services/apiClient'

/**
 * Validation problems of a failed save, keyed by field path ("prompt", "options.2.text"). Only the first
 * message of each field is kept, so the form shows one clear reason next to it.
 */
export function fieldErrorsFrom(err: unknown): Record<string, string> {
  const issues = (err as ApiError | null)?.issues
  const out: Record<string, string> = {}
  if (!Array.isArray(issues)) return out
  for (const i of issues) {
    const path = typeof i?.path === 'string' ? i.path : ''
    if (typeof i?.message === 'string' && !(path in out)) out[path] = i.message
  }
  return out
}
