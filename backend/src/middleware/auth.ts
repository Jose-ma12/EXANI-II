import type { Request, Response, NextFunction, CookieOptions } from 'express'
import { env } from '../config/env.js'
import { COL, col, type SessionDoc } from '../db/collections.js'
import { getUserById } from '../services/users.js'
import { timingSafeEqual } from 'node:crypto'
import { sha256 } from '../utils/auth.js'

export type AuthRole = 'student' | 'editor' | 'teacher' | 'admin'
export interface AuthUser { id: number; email: string; name: string; folio: string; role: AuthRole; isActive: boolean; mustChangePassword: boolean }

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser
      sessionToken?: string
    }
  }
}

export function sessionCookieOptions(): CookieOptions {
  const isProd = env.NODE_ENV === 'production'
  return {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProd,
    path: '/',
    maxAge: env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000,
  }
}

export function clearSessionCookieOptions(): CookieOptions {
  const { maxAge: _m, ...rest } = sessionCookieOptions()
  return rest
}

// Short-lived cache of session -> user. Without it every API request costs 2 Firestore reads
// (session + user), which would exhaust the Spark daily quota during exams.
const SESSION_CACHE_MS = 60_000
const sessionCache = new Map<string, { user: AuthUser; sessionExpiresAt: number; cachedUntil: number }>()

/** Drops cached sessions of one user (role/activation/password changes) or of everyone. */
export function invalidateSessionCache(userId?: number) {
  if (userId === undefined) return sessionCache.clear()
  for (const [hash, entry] of sessionCache) if (entry.user.id === userId) sessionCache.delete(hash)
}

export function forgetSession(tokenHash: string) {
  sessionCache.delete(tokenHash)
}

async function getUserBySessionToken(token: string): Promise<AuthUser | undefined> {
  const tokenHash = sha256(token)
  const now = Date.now()
  const cached = sessionCache.get(tokenHash)
  if (cached && cached.cachedUntil > now && cached.sessionExpiresAt > now) return cached.user

  sessionCache.delete(tokenHash)
  const ref = col(COL.sessions).doc(tokenHash)
  const snap = await ref.get()
  if (!snap.exists) return undefined
  const session = snap.data() as SessionDoc
  if (Number(session.expires_at) <= now) {
    await ref.delete()
    return undefined
  }
  const row = await getUserById(session.user_id)
  if (!row || !row.is_active) return undefined
  const user: AuthUser = {
    id: row.id, email: row.email, name: row.name, folio: row.folio, role: row.role, isActive: !!row.is_active,
    mustChangePassword: !!row.must_change_password,
  }
  sessionCache.set(tokenHash, { user, sessionExpiresAt: Number(session.expires_at), cachedUntil: now + SESSION_CACHE_MS })
  return user
}

export async function attachUser(req: Request, _res: Response, next: NextFunction) {
  const token = req.cookies?.[env.SESSION_COOKIE_NAME]
  if (typeof token === 'string' && token.length > 10) {
    const user = await getUserBySessionToken(token)
    if (user) { req.user = user; req.sessionToken = token }
  }
  next()
}

// The only requests a session may make while its account must change the password (paths relative to /api)
const ALLOWED_DURING_PASSWORD_CHANGE = new Set(['GET /auth/me', 'PATCH /auth/password', 'POST /auth/logout'])

/** After an admin reset, blocks every API request of that session except reading it, changing the password and logging out. */
export function enforcePasswordChange(req: Request, res: Response, next: NextFunction) {
  if (!req.user?.mustChangePassword) return next()
  const route = `${req.method} ${req.path.replace(/\/+$/, '')}`
  if (ALLOWED_DURING_PASSWORD_CHANGE.has(route)) return next()
  return res.status(403).json({ error: 'Debes cambiar tu contraseña antes de continuar.', code: 'PASSWORD_CHANGE_REQUIRED' })
}

export function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!req.user) return res.status(401).json({ error: 'No autenticado.' })
  next()
}

export function optionalAuth(_req: Request, _res: Response, next: NextFunction) { next() }

export function requireRole(...roles: AuthRole[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.user) return res.status(401).json({ error: 'No autenticado.' })
    if (!roles.includes(req.user.role)) return res.status(403).json({ error: 'No autorizado para esta acción.' })
    next()
  }
}

export function getAdminKeyUser(req: Request): AuthUser | undefined {
  const key = req.header('x-admin-key')
  if (!key || !env.ADMIN_API_KEY) return undefined
  const a = Buffer.from(sha256(key))
  const b = Buffer.from(sha256(env.ADMIN_API_KEY))
  if (!timingSafeEqual(a, b)) return undefined
  // synthetic admin identity for CLI usage
  return { id: 0, email: 'cli@local', name: 'CLI Admin', folio: 'CLI', role: 'admin', isActive: true, mustChangePassword: false }
}

export function requireAuthOrAdminKey(req: Request, res: Response, next: NextFunction) {
  if (req.user && (req.user.role === 'admin' || req.user.role === 'editor')) return next()
  const cli = getAdminKeyUser(req)
  if (cli) { req.user = cli; return next() }
  if (!req.user) return res.status(401).json({ error: 'No autenticado.' })
  return res.status(403).json({ error: 'No autorizado para esta acción.' })
}

/** Admin with a real session: never the x-admin-key CLI identity, editors or teachers. */
export function requireSessionAdmin(req: Request, res: Response, next: NextFunction) {
  if (req.sessionToken && req.user?.role === 'admin') return next()
  if (!req.user) return res.status(401).json({ error: 'No autenticado.' })
  return res.status(403).json({ error: 'Solo un administrador con sesión iniciada puede realizar esta acción.' })
}

export function requireAdminOnly(req: Request, res: Response, next: NextFunction) {
  if (req.user?.role === 'admin') return next()
  const cli = getAdminKeyUser(req)
  if (cli) { req.user = cli; return next() }
  if (!req.user) return res.status(401).json({ error: 'No autenticado.' })
  return res.status(403).json({ error: 'Solo un administrador puede realizar esta acción.' })
}
