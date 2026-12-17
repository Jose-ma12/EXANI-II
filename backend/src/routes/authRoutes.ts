import { Router } from 'express'
import { z } from 'zod'
import { query, transaction } from '../db/index.js'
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
    defaultModuleSlugs: row.default_module_slugs ?? null,
    isActive: !!row.is_active,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

async function issueSession(res: any, userId: number) {
  const token = createSessionToken()
  const tokenHash = sha256(token)
  const expiresAt = Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  await query.run(`INSERT INTO sessions (user_id, token_hash, expires_at) VALUES (?, ?, ?)`, [userId, tokenHash, expiresAt])
  res.cookie(env.SESSION_COOKIE_NAME, token, sessionCookieOptions())
  return token
}

function getUserById(id: number) {
  return query.get(`SELECT * FROM users WHERE id = ?`, [id])
}
function getUserByEmail(email: string) {
  return query.get(`SELECT * FROM users WHERE email = ?`, [email])
}

authRoutes.use('/auth', authLimiter)

authRoutes.post('/auth/register', async (req, res) => {
  const input = registerSchema.parse(req.body)
  const email = normalizeEmail(input.email)
  const existing = await getUserByEmail(email)
  if (existing) return res.status(409).json({ error: 'No se pudo completar el registro con esos datos.' })
  const passwordHash = await hashPassword(input.password)
  const folio = generateFolio()
  // ON CONFLICT covers two simultaneous registrations with the same email
  const user = await query.get(`
    INSERT INTO users (name,email,folio,password_hash,role,target_career,default_module_slugs,is_active)
    VALUES (?, ?, ?, ?, 'student', ?, ?, true)
    ON CONFLICT DO NOTHING
    RETURNING *
  `, [input.name.trim(), email, folio, passwordHash, input.targetCareer?.trim() || '', input.defaultModuleSlugs ? JSON.stringify(input.defaultModuleSlugs) : null])
  if (!user) return res.status(409).json({ error: 'No se pudo completar el registro con esos datos.' })
  await issueSession(res, user.id)
  return res.status(201).json({ user: publicUser(user) })
})

authRoutes.post('/auth/login', async (req, res) => {
  const input = loginSchema.parse(req.body)
  const email = normalizeEmail(input.email)
  const user = await getUserByEmail(email)
  const ok = user ? await verifyPassword(input.password, user.password_hash) : false
  if (!user || !ok || !user.is_active) {
    return res.status(401).json({ error: 'Credenciales inválidas.' })
  }
  await issueSession(res, user.id)
  return res.json({ user: publicUser(user) })
})

authRoutes.post('/auth/logout', async (req, res) => {
  const token = req.cookies?.[env.SESSION_COOKIE_NAME]
  if (typeof token === 'string' && token) {
    await query.run(`DELETE FROM sessions WHERE token_hash = ?`, [sha256(token)])
  }
  res.clearCookie(env.SESSION_COOKIE_NAME, clearSessionCookieOptions())
  return res.json({ ok: true })
})

authRoutes.get('/auth/me', attachUser, async (req, res) => {
  if (!req.user) return res.status(401).json({ error: 'No autenticado.' })
  const user = await getUserById(req.user.id)
  if (!user || !user.is_active) return res.status(401).json({ error: 'No autenticado.' })
  return res.json({ user: publicUser(user) })
})

authRoutes.patch('/auth/profile', attachUser, requireAuth, async (req, res) => {
  const input = profileSchema.parse(req.body)
  const user = await getUserById(req.user!.id)
  if (!user) return res.status(401).json({ error: 'No autenticado.' })
  const name = input.name?.trim() ?? user.name
  const targetCareer = input.targetCareer?.trim() ?? (user.target_career ?? '')
  const defaultModuleSlugs = input.defaultModuleSlugs === undefined
    ? user.default_module_slugs
    : input.defaultModuleSlugs
  const updated = await query.get(`UPDATE users SET name = ?, target_career = ?, default_module_slugs = ?, updated_at = now() WHERE id = ? RETURNING *`,
    [name, targetCareer, defaultModuleSlugs ? JSON.stringify(defaultModuleSlugs) : null, user.id])
  return res.json({ user: publicUser(updated) })
})

authRoutes.patch('/auth/password', attachUser, requireAuth, async (req, res) => {
  const input = passwordSchema.parse(req.body)
  const user = await getUserById(req.user!.id)
  if (!user) return res.status(401).json({ error: 'No autenticado.' })
  const ok = await verifyPassword(input.currentPassword, user.password_hash)
  if (!ok) return res.status(400).json({ error: 'La contraseña actual no es correcta.' })
  const passwordHash = await hashPassword(input.newPassword)
  await transaction(async (tx) => {
    await tx.run(`UPDATE users SET password_hash = ?, updated_at = now() WHERE id = ?`, [passwordHash, user.id])
    // revoke all previous sessions, keep/regenerate current
    await tx.run(`DELETE FROM sessions WHERE user_id = ?`, [user.id])
  })
  await issueSession(res, user.id)
  return res.json({ ok: true, user: publicUser(await getUserById(user.id)) })
})
