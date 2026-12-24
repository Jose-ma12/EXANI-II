import { Router } from 'express'
import { z } from 'zod'
import { COL, col, commitInBatches, nowIso, type UserDoc } from '../db/collections.js'
import { env } from '../config/env.js'
import { PRIVACY_NOTICE_VERSION } from '../config/privacy.js'
import { createSessionToken, hashPassword, normalizeEmail, sha256, verifyAgainstDummy, verifyPassword } from '../utils/auth.js'
import { MIN_PASSWORD_LENGTH, weakPasswordReason } from '../utils/passwordPolicy.js'
import { attachUser, clearSessionCookieOptions, forgetSession, invalidateSessionCache, requireAuth, sessionCookieOptions } from '../middleware/auth.js'
import { accountLimiter, authLimiter, credentialLimiter, registerLimiter } from '../middleware/rateLimit.js'
import { createUser, EmailTakenError, getUserByEmail, getUserById, invalidateUserBasic } from '../services/users.js'
import { accountDeletionBlock, deleteAccountData } from '../services/accountDeletion.js'

export const authRoutes = Router()

const registerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  email: z.string().trim().email().max(200),
  password: z.string().min(8).max(128),
  targetCareer: z.string().trim().max(200).optional().default(''),
  defaultModuleSlugs: z.array(z.string().min(1)).max(2).optional().nullable(),
  // The privacy notice must be accepted explicitly: anything other than true is rejected
  acceptedPrivacy: z.literal(true),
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

function publicUser(row: UserDoc) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    folio: row.folio,
    role: row.role,
    targetCareer: row.target_career ?? '',
    defaultModuleSlugs: row.default_module_slugs ?? null,
    isActive: !!row.is_active,
    credentialChangeRequired: !!row.must_change_password,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const TEMP_PASSWORD_EXPIRED = 'La contraseña temporal caducó. Pide a un administrador que la restablezca de nuevo.'
const tempPasswordExpired = (row: UserDoc, now = Date.now()) =>
  !!row.must_change_password && (!row.temp_password_expires_at || Number(row.temp_password_expires_at) <= now)

async function issueSession(res: any, userId: number) {
  const token = createSessionToken()
  const tokenHash = sha256(token)
  const expiresAt = Date.now() + env.SESSION_TTL_DAYS * 24 * 60 * 60 * 1000
  await col(COL.sessions).doc(tokenHash).set({ user_id: userId, token_hash: tokenHash, expires_at: expiresAt, created_at: nowIso() })
  res.cookie(env.SESSION_COOKIE_NAME, token, sessionCookieOptions())
  return token
}

/** Deletes every session of the user, including the ones cached by the auth middleware. */
export async function revokeAllSessions(userId: number) {
  const snap = await col(COL.sessions).where('user_id', '==', userId).get()
  await commitInBatches(snap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref })))
  invalidateSessionCache(userId)
}

/**
 * Deletes this user's expired sessions. Single-field query (no composite index) filtered in memory: a user has
 * few sessions. Best effort, so a cleanup failure never blocks the login.
 */
export async function deleteExpiredSessions(userId: number, now = Date.now()) {
  try {
    const snap = await col(COL.sessions).where('user_id', '==', userId).select('expires_at').get()
    const expired = snap.docs.filter((d) => Number(d.get('expires_at')) <= now)
    if (expired.length) await commitInBatches(expired.map((d) => ({ type: 'delete' as const, ref: d.ref })))
    return expired.length
  } catch (err) {
    console.warn('[auth] No se pudieron borrar las sesiones vencidas:', err instanceof Error ? err.message : err)
    return 0
  }
}

authRoutes.use('/auth', authLimiter)

const PRIVACY_REQUIRED = 'Debes aceptar el aviso de privacidad para crear la cuenta.'
// A too-short new password is reported with its reason instead of the generic validation error
const tooShort = (pw: unknown) => (typeof pw === 'string' && pw.length < MIN_PASSWORD_LENGTH ? weakPasswordReason(pw) : null)

authRoutes.post('/auth/register', registerLimiter, credentialLimiter, async (req, res) => {
  // Checked first so the client gets a clear message instead of the generic validation error
  if (req.body?.acceptedPrivacy !== true) return res.status(400).json({ error: PRIVACY_REQUIRED, code: 'PRIVACY_NOT_ACCEPTED' })
  if (tooShort(req.body?.password)) return res.status(400).json({ error: tooShort(req.body.password), code: 'WEAK_PASSWORD' })
  const input = registerSchema.parse(req.body)
  const email = normalizeEmail(input.email)
  const weak = weakPasswordReason(input.password, email)
  if (weak) return res.status(400).json({ error: weak, code: 'WEAK_PASSWORD' })
  try {
    const user = await createUser({
      name: input.name.trim(),
      email,
      passwordHash: await hashPassword(input.password),
      role: 'student',
      targetCareer: input.targetCareer?.trim() || '',
      defaultModuleSlugs: input.defaultModuleSlugs ?? null,
      privacyVersion: PRIVACY_NOTICE_VERSION,
    })
    await issueSession(res, user.id)
    return res.status(201).json({ user: publicUser(user) })
  } catch (err) {
    if (err instanceof EmailTakenError) return res.status(409).json({ error: 'No se pudo completar el registro con esos datos.' })
    throw err
  }
})

authRoutes.post('/auth/login', credentialLimiter, accountLimiter, async (req, res) => {
  const input = loginSchema.parse(req.body)
  const user = await getUserByEmail(input.email)
  // An unknown email still runs a bcrypt comparison, so the response time does not reveal which emails exist
  const ok = user ? await verifyPassword(input.password, user.password_hash) : await verifyAgainstDummy(input.password)
  if (!user || !ok || !user.is_active) {
    return res.status(401).json({ error: 'Credenciales inválidas.' })
  }
  // Only reported after a correct password, so it reveals nothing to someone guessing
  if (tempPasswordExpired(user)) return res.status(401).json({ error: TEMP_PASSWORD_EXPIRED, code: 'TEMP_PASSWORD_EXPIRED' })
  await deleteExpiredSessions(user.id)
  await issueSession(res, user.id)
  return res.json({ user: publicUser(user) })
})

authRoutes.post('/auth/logout', async (req, res) => {
  const token = req.cookies?.[env.SESSION_COOKIE_NAME]
  if (typeof token === 'string' && token) {
    const tokenHash = sha256(token)
    forgetSession(tokenHash)
    await col(COL.sessions).doc(tokenHash).delete()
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
  const updated: UserDoc = {
    ...user,
    name: input.name?.trim() ?? user.name,
    target_career: input.targetCareer?.trim() ?? (user.target_career ?? ''),
    default_module_slugs: input.defaultModuleSlugs === undefined ? user.default_module_slugs : (input.defaultModuleSlugs ?? null),
    updated_at: nowIso(),
  }
  await col(COL.users).doc(String(user.id)).update({
    name: updated.name, target_career: updated.target_career, default_module_slugs: updated.default_module_slugs, updated_at: updated.updated_at,
  })
  invalidateSessionCache(user.id)
  invalidateUserBasic(user.id)
  return res.json({ user: publicUser(updated) })
})

authRoutes.patch('/auth/password', attachUser, requireAuth, credentialLimiter, async (req, res) => {
  if (tooShort(req.body?.newPassword)) return res.status(400).json({ error: tooShort(req.body.newPassword), code: 'WEAK_PASSWORD' })
  const input = passwordSchema.parse(req.body)
  const user = await getUserById(req.user!.id)
  if (!user) return res.status(401).json({ error: 'No autenticado.' })
  const ok = await verifyPassword(input.currentPassword, user.password_hash)
  if (!ok) return res.status(400).json({ error: 'La contraseña actual no es correcta.' })
  if (user.must_change_password) {
    if (tempPasswordExpired(user)) return res.status(400).json({ error: TEMP_PASSWORD_EXPIRED, code: 'TEMP_PASSWORD_EXPIRED' })
    if (input.newPassword === input.currentPassword) return res.status(400).json({ error: 'La nueva contraseña debe ser distinta de la temporal.' })
  }
  const weak = weakPasswordReason(input.newPassword, user.email)
  if (weak) return res.status(400).json({ error: weak, code: 'WEAK_PASSWORD' })
  // Changing the password also clears a pending admin reset
  const updated: UserDoc = { ...user, password_hash: await hashPassword(input.newPassword), must_change_password: false, temp_password_expires_at: null, updated_at: nowIso() }
  await col(COL.users).doc(String(user.id)).update({
    password_hash: updated.password_hash, must_change_password: false, temp_password_expires_at: null, updated_at: updated.updated_at,
  })
  // revoke all previous sessions, keep/regenerate current
  await revokeAllSessions(user.id)
  await issueSession(res, user.id)
  return res.json({ ok: true, user: publicUser(updated) })
})

const deleteAccountSchema = z.object({ password: z.string().min(1).max(128) })

/*
 * Deletes the account and the student's data (attempts, memberships, teacher notes, sessions); question
 * reports are kept without the user's identity. Requires the current password. Safe to repeat after a failure.
 */
authRoutes.delete('/auth/account', attachUser, requireAuth, credentialLimiter, async (req, res) => {
  const input = deleteAccountSchema.parse(req.body ?? {})
  const user = await getUserById(req.user!.id)
  if (!user) return res.status(401).json({ error: 'No autenticado.' })
  if (!(await verifyPassword(input.password, user.password_hash))) return res.status(400).json({ error: 'La contraseña no es correcta.' })
  const block = await accountDeletionBlock(user)
  if (block.blocked) return res.status(409).json({ error: block.message })
  await deleteAccountData(user)
  res.clearCookie(env.SESSION_COOKIE_NAME, clearSessionCookieOptions())
  return res.json({ ok: true })
})
