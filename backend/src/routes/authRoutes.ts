import { Router } from 'express'
import { z } from 'zod'
import { sqlite } from '../db/index.js'
import { env } from '../config/env.js'
import { createSessionToken, generateFolio, hashPassword, normalizeEmail, sha256, verifyPassword } from '../utils/auth.js'
import { attachUser, clearSessionCookieOptions, requireAuth, sessionCookieOptions } from '../middleware/auth.js'
import { authLimiter } from '../middleware/rateLimit.js'

export const authRoutes = Router()

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(128),
  targetCareer: z.string().trim().max(200).optional().default(''),
  defaultModuleSlugs: z.array(z.string().min(1)).max(2).optional().nullable(),
})

const loginSchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
})

const profileSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  targetCareer: z.string().trim().max(200).optional(),
  defaultModuleSlugs: z.array(z.string().min(1)).max(2).optional().nullable(),
}).refine((v) => v.name !== undefined || v.targetCareer !== undefined || v.defaultModuleSlugs !== undefined, {
  message: 'Debes enviar al menos un campo a actualizar.',
})

const passwordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
})

function publicUser(row: any) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    folio: row.folio,
    role: row.role,
    targetCareer: row.target_career ?? '',
    defaultModuleSlugs: row.default_module_slugs ? JSON.parse(row.default_module_slugs) : null,
    isActive: !!row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function issueSession(res: any, userId: number) {
  const token = createSessionToken()
  const tokenHash = sha256(token)
  const expiresAt = Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  sqlite.prepare(`INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)`).run(userId, tokenHash, expiresAt)
  res.cookie(env.SESSION_COOKIE_NAME, token, sessionCookieOptions())
  return token
}

function getUserById(id: number) {
  return sqlite.prepare(`SELECT * FROM users WHERE id = ?`).get(id) as any
}
function getUserByEmail(email: string) {
  return sqlite.prepare(`SELECT * FROM users WHERE email = ?`).get(email) as any
}

authRoutes.use('/auth', authLimiter)

authRoutes.post('/auth/register', async (req, res) => {
  const input = registerSchema.parse(req.body)
  const email = normalizeEmail(input.email)
  const existing = getUserByEmail(email)
  if (existing) return res.status(409).json({ error: 'No se pudo completar el registro con esos datos.' })
  const passwordHash = await hashPassword(input.password)
  const folio = generateFolio()
  const now = new Date().toISOString()
  const info = sqlite.prepare(`
    INSERT INTO users (name,email,folio,password_hash,role,target_career,default_module_slugs,is_active,created_at,updated_at)
    VALUES (?, ?, ?, ?, 'student', ?, ?, 1, ?, ?)
  `).run(input.name.trim(), email, folio, passwordHash, input.targetCareer?.trim() || '', input.defaultModuleSlugs ? JSON.stringify(input.defaultModuleSlugs) : null, now, now)
  const user = getUserById(Number(info.lastInsertRowid))
  issueSession(res, user.id)
  return res.status(201).json({ user: publicUser(user) })
})

authRoutes.post('/auth/login', async (req, res) => {
  const input = loginSchema.parse(req.body)
  const email = normalizeEmail(input.email)
  const user = getUserByEmail(email)
  const ok = user ? await verifyPassword(input.password, user.password_hash) : false
  if (!user || !ok || !user.is_active) {
    return res.status(401).json({ error: 'Credenciales inválidas.' })
  }
  issueSession(res, user.id)
  return res.json({ user: publicUser(user) })
})

authRoutes.post('/auth/logout', (req, res) => {
  const token = req.cookies?.[env.SESSION_COOKIE_NAME]
  if (typeof token === 'string' && token) {
    sqlite.prepare(`DELETE FROM sessions WHERE token_hash = ?`).run(sha256(token))
  }
  res.clearCookie(env.SESSION_COOKIE_NAME, clearSessionCookieOptions())
  return res.json({ ok: true })
})

authRoutes.get('/auth/me', attachUser, (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'No autenticado.' })
  const user = getUserById(req.user.id)
  if (!user || !user.is_active) return res.status(401).json({ error: 'No autenticado.' })
  return res.json({ user: publicUser(user) })
})

authRoutes.patch('/auth/profile', attachUser, requireAuth, (req, res) => {
  const input = profileSchema.parse(req.body)
  const user = getUserById(req.user!.id)
  if (!user) return res.status(401).json({ error: 'No autenticado.' })
  const name = input.name?.trim() ?? user.name
  const targetCareer = input.targetCareer?.trim() ?? (user.target_career ?? '')
  const defaultModuleSlugs = input.defaultModuleSlugs === undefined
    ? user.default_module_slugs
    : (input.defaultModuleSlugs ? JSON.stringify(input.defaultModuleSlugs) : null)
  const now = new Date().toISOString()
  sqlite.prepare(`UPDATE users SET name = ?, target_career = ?, default_module_slugs = ?, updated_at = ? WHERE id = ?`)
    .run(name, targetCareer, defaultModuleSlugs, now, user.id)
  return res.json({ user: publicUser(getUserById(user.id)) })
})

authRoutes.patch('/auth/password', attachUser, requireAuth, async (req, res) => {
  const input = passwordSchema.parse(req.body)
  const user = getUserById(req.user!.id)
  if (!user) return res.status(401).json({ error: 'No autenticado.' })
  const ok = await verifyPassword(input.currentPassword, user.password_hash)
  if (!ok) return res.status(400).json({ error: 'La contraseña actual no es correcta.' })
  const passwordHash = await hashPassword(input.newPassword)
  const now = new Date().toISOString()
  const tx = sqlite.transaction(() => {
    sqlite.prepare(`UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?`).run(passwordHash, now, user.id)
    // revoke all previous sessions, keep/regenerate current
    sqlite.prepare(`DELETE FROM sessions WHERE user_id = ?`).run(user.id)
  })
  tx()
  issueSession(res, user.id)
  return res.json({ ok: true, user: publicUser(getUserById(user.id)) })
})
