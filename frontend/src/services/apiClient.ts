export type ApiError = Error & { status?: number; details?: unknown; issues?: { path: string; message: string }[]; timeout?: boolean }

/*
 * Every request gives up after this long, with a clear message instead of a spinner that never ends.
 * It is generous because a sleeping Render instance can take close to a minute to answer the first request.
 */
export const DEFAULT_TIMEOUT_MS = 60_000
export const TIMEOUT_MESSAGE = 'El servidor tardó demasiado en responder. Revisa tu conexión e inténtalo de nuevo.'

/** `timeoutMs`: per-request limit (0 disables it). Requests with `keepalive` are never aborted. */
export type ApiFetchInit = RequestInit & { timeoutMs?: number }

type UnauthorizedHandler = (path: string) => void
let onUnauthorized: UnauthorizedHandler | null = null

// Rutas donde un 401 es una respuesta esperada y no implica sesión caducada
const AUTH_PROBE_PATHS = ['/api/auth/me', '/api/auth/login', '/api/auth/register', '/api/auth/password']

export function setUnauthorizedHandler(handler: UnauthorizedHandler | null) {
  onUnauthorized = handler
}

async function parseBody(res: Response) {
  const text = await res.text()
  if (!text) return null
  try { return JSON.parse(text) } catch { return text }
}

export async function apiFetch<T>(path: string, options: ApiFetchInit = {}): Promise<T> {
  const { timeoutMs = DEFAULT_TIMEOUT_MS, ...init } = options
  const headers = new Headers(init.headers || {})
  const hasBody = init.body !== undefined && init.body !== null
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData
  if (hasBody && !isForm && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')

  // A keepalive save runs while the tab is hidden or closing: aborting it could lose the last answers
  const controller = init.keepalive || timeoutMs <= 0 ? null : new AbortController()
  let timedOut = false
  const timer = controller ? setTimeout(() => { timedOut = true; controller.abort() }, timeoutMs) : null
  if (controller && init.signal) {
    if (init.signal.aborted) controller.abort()
    else init.signal.addEventListener('abort', () => controller.abort(), { once: true })
  }
  let res: Response
  let data: unknown
  try {
    res = await fetch(path, { credentials: 'include', ...init, headers, signal: controller?.signal ?? init.signal })
    data = await parseBody(res)
  } catch (cause) {
    if (!timedOut) throw cause
    const err: ApiError = new Error(TIMEOUT_MESSAGE)
    err.timeout = true
    throw err
  } finally {
    if (timer) clearTimeout(timer)
  }
  if (!res.ok) {
    const err: ApiError = new Error((data as any)?.error || (data as any)?.message || `Error HTTP ${res.status}`)
    err.status = res.status
    err.details = (data as any)?.details
    // Field-by-field validation problems (path + message in Spanish), when the server sends them
    if (Array.isArray((data as any)?.issues)) err.issues = (data as any).issues
    if (res.status === 401 && onUnauthorized && !AUTH_PROBE_PATHS.some((p) => path.startsWith(p))) onUnauthorized(path)
    throw err
  }
  return data as T
}

export function clearClientSession() {
  // remove exam state keys of every user; auth cookie is HttpOnly (server clears)
  try {
    for (const k of Object.keys(localStorage)) {
      if (k.startsWith('exani-simulador-v1:u:')) localStorage.removeItem(k)
    }
  } catch { /* storage unavailable */ }
}