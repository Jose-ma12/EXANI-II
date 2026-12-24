import type { Request } from 'express'
import { ipKeyGenerator, rateLimit, type Options } from 'express-rate-limit'
import { env } from '../config/env.js'
import { normalizeEmail } from '../utils/auth.js'

// Limits are off in the API tests (many logins from one address), except in the suite that verifies them
const skipInTests = () => env.NODE_ENV === 'test' && process.env.RATE_LIMIT_IN_TESTS !== 'true'

const WINDOW_15_MIN = 15 * 60 * 1000
const common: Partial<Options> = { standardHeaders: 'draft-7', legacyHeaders: false }
const TOO_MANY_AUTH = { error: 'Demasiados intentos. Intenta más tarde.' }

// IPv6 clients are grouped by /56 subnet (helper required by express-rate-limit for custom keys)
const clientIp = (req: Request) => ipKeyGenerator(req.ip ?? '')
const bodyEmail = (req: Request) => {
  const raw = req.body?.email
  return typeof raw === 'string' && raw.trim() ? normalizeEmail(raw) : '-'
}

/*
 * A school classroom (25-30 students) usually shares one public IP, so a plain per-IP limit would lock
 * out the whole group. Brute-force protection is therefore keyed by account:
 *   - authLimiter: generous ceiling per IP for every sensitive /auth action (stops floods from one host)
 *   - credentialLimiter: strict per IP + email, only failed attempts count (one account from one place)
 *   - accountLimiter: per email across all IPs, only failed attempts count (distributed guessing)
 */
export const authLimiter = rateLimit({
  ...common,
  windowMs: WINDOW_15_MIN,
  limit: 300,
  message: TOO_MANY_AUTH,
  // GET /auth/me is requested on every navigation; only sensitive actions are limited
  skip: (req) => skipInTests() || req.method === 'GET',
})

export const credentialLimiter = rateLimit({
  ...common,
  windowMs: WINDOW_15_MIN,
  limit: 10,
  message: TOO_MANY_AUTH,
  skipSuccessfulRequests: true,
  // Password changes carry no email: the signed-in account is the key instead
  keyGenerator: (req) => `${clientIp(req)}|${req.user && !req.body?.email ? `u:${req.user.id}` : bodyEmail(req)}`,
  skip: skipInTests,
})

export const accountLimiter = rateLimit({
  ...common,
  windowMs: WINDOW_15_MIN,
  limit: 30,
  message: TOO_MANY_AUTH,
  skipSuccessfulRequests: true,
  keyGenerator: (req) => bodyEmail(req),
  skip: skipInTests,
})

// Registrations from one address: a full group signing up at once fits; scripted account creation does not
export const registerLimiter = rateLimit({
  ...common,
  windowMs: 60 * 60 * 1000,
  limit: 80,
  message: { error: 'Demasiados registros desde esta red. Intenta más tarde.' },
  skip: skipInTests,
})

// Mounted after requireAuth: keyed by account so classmates on the same network never share a budget
export const attemptLimiter = rateLimit({
  ...common,
  windowMs: 5 * 60 * 1000,
  limit: 120,
  message: { error: 'Demasiadas solicitudes de intento. Espera un momento.' },
  keyGenerator: (req) => (req.user ? `u:${req.user.id}` : `ip:${clientIp(req)}`),
  skip: skipInTests,
})

// Mounted after requireAuth: one account cannot flood the review queue, classmates keep their own budget
export const reportLimiter = rateLimit({
  ...common,
  windowMs: WINDOW_15_MIN,
  limit: 10,
  message: { error: 'Ya enviaste 10 reportes en los últimos 15 minutos. Espera unos minutos para enviar otro.' },
  keyGenerator: (req) => (req.user ? `u:${req.user.id}` : `ip:${clientIp(req)}`),
  skip: skipInTests,
})

export const uploadLimiter = rateLimit({
  ...common,
  windowMs: WINDOW_15_MIN,
  limit: 30,
  message: { error: 'Demasiadas cargas. Intenta más tarde.' },
  skip: skipInTests,
})
