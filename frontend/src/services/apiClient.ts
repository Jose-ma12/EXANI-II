export type ApiError = Error & { status?: number; details?: unknown }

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

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {})
  const hasBody = init.body !== undefined && init.body !== null
  const isForm = typeof FormData !== 'undefined' && init.body instanceof FormData
  if (hasBody && !isForm && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json')
  const res = await fetch(path, { credentials: 'include', ...init, headers })
  const data = await parseBody(res)
  if (!res.ok) {
    const err: ApiError = new Error((data as any)?.error || (data as any)?.message || `Error HTTP ${res.status}`)
    err.status = res.status
    err.details = (data as any)?.details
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