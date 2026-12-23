import type { ApiError } from '../../services/apiClient'

// A submit that failed for a transient reason (network, 5xx, 429) is retried on this cadence and on "online"
export const SUBMIT_RETRY_MS = 15_000

/**
 * idle: nothing in flight. sending: one submit request in flight. retrying: waiting for the next automatic
 * retry. rejected: the server refused it, so there is no automatic retry.
 */
export type SubmitStatus = 'idle' | 'sending' | 'retrying' | 'rejected'
export interface SubmitFailure { status: number | null; message: string }

let submitRetryTimer: number | null = null
let onlineHandler: (() => void) | null = null

export function describeSubmitError(err: unknown): SubmitFailure & { retryable: boolean } {
  const raw = (err as ApiError | null)?.status
  const status = typeof raw === 'number' ? raw : null
  const serverMessage = err instanceof Error ? err.message : ''
  if ((err as ApiError | null)?.timeout) return { status, retryable: true, message: 'El servidor tardó demasiado en responder.' }
  if (status === null) return { status, retryable: true, message: 'No hay conexión con el servidor.' }
  if (status >= 500 || status === 429) return { status, retryable: true, message: `El servidor no pudo procesar el envío (HTTP ${status}).` }
  if (status === 401) return { status, retryable: false, message: 'Tu sesión expiró. Inicia sesión de nuevo para enviar el examen.' }
  if (status === 404) return { status, retryable: false, message: 'El servidor no encontró este intento: pudo eliminarse o pertenecer a otra cuenta.' }
  if (status === 409) return { status, retryable: false, message: `El servidor rechazó el envío: ${serverMessage || 'el intento ya está cerrado.'}` }
  return { status, retryable: false, message: `El servidor rechazó el envío (HTTP ${status})${serverMessage ? `: ${serverMessage}` : '.'}` }
}

/** Calls `retry` after SUBMIT_RETRY_MS (restarting that wait) and whenever the browser comes back online. */
export function scheduleSubmitRetry(retry: () => void) {
  if (submitRetryTimer !== null) window.clearTimeout(submitRetryTimer)
  submitRetryTimer = window.setTimeout(() => {
    submitRetryTimer = null
    retry()
  }, SUBMIT_RETRY_MS)
  if (!onlineHandler) {
    onlineHandler = () => retry()
    window.addEventListener('online', onlineHandler)
  }
}

export function cancelSubmitRetry() {
  if (submitRetryTimer !== null) window.clearTimeout(submitRetryTimer)
  submitRetryTimer = null
  if (onlineHandler) window.removeEventListener('online', onlineHandler)
  onlineHandler = null
}
