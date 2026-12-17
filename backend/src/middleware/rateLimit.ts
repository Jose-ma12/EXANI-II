import { rateLimit } from 'express-rate-limit'
import { env } from '../config/env.js'

const skipInTests = () => env.NODE_ENV === 'test'

export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 40,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Intenta más tarde.' },
  // GET /auth/me se consulta en cada navegación; solo se limitan las acciones sensibles
  skip: (req) => skipInTests() || req.method === 'GET',
})

export const attemptLimiter = rateLimit({
  windowMs: 5 * 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas solicitudes de intento. Espera un momento.' },
  skip: skipInTests,
})

export const uploadLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas cargas. Intenta más tarde.' },
  skip: skipInTests,
})
