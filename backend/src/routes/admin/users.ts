import { Router } from 'express'
import { z } from 'zod'
import { COL, col, nowIso, type UserDoc } from '../../db/collections.js'
import { invalidateSessionCache, requireAdminOnly, requireSessionAdmin } from '../../middleware/auth.js'
import { generateTemporaryPassword, hashPassword } from '../../utils/auth.js'
import { revokeAllSessions } from '../authRoutes.js'
import { invalidateUserBasic } from '../../services/users.js'
import { roleSchema } from '../../schemas/teacherSchemas.js'
import { parseId } from './shared.js'
import { positiveInt } from '../../utils/params.js'

/** User accounts (admin only). */
export const adminUserRoutes = Router()

const userPatchSchema = z.object({
  role: roleSchema.optional(),
  isActive: z.boolean().optional(),
}).refine((v) => v.role !== undefined || v.isActive !== undefined, { message: 'Debes enviar role o isActive.' })

// Users (admin only)
function shapeUser(u: UserDoc) {
  return {
    id: u.id, name: u.name, email: u.email, folio: u.folio, role: u.role, targetCareer: u.target_career || '',
    defaultModuleSlugs: u.default_module_slugs ?? null,
    isActive: !!u.is_active, credentialChangeRequired: !!u.must_change_password, createdAt: u.created_at, updatedAt: u.updated_at,
  }
}

adminUserRoutes.get('/admin/users', requireAdminOnly, async (req, res) => {
  const q = String(req.query.q ?? req.query.search ?? '').trim().toLowerCase()
  const role = String(req.query.role ?? '').trim()
  const page = positiveInt(req.query.page, 1)
  const pageSize = Math.min(100, positiveInt(req.query.pageSize, 50))
  const snap = await col(COL.users).get()
  const rows = snap.docs.map((d) => d.data() as UserDoc)
    .filter((u) => !q || u.email.toLowerCase().includes(q) || u.name.toLowerCase().includes(q))
    .filter((u) => !role || u.role === role)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
  const total = rows.length
  // shapeUser never includes password_hash
  res.json({
    items: rows.slice((page - 1) * pageSize, page * pageSize).map(shapeUser),
    page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)),
  })
})

/** Rejects changes that would leave the platform without an active administrator. Returns an error message or null. */
async function adminGuard(actorId: number | undefined, target: UserDoc, nextRole: UserDoc['role'], nextActive: boolean) {
  const losesAdmin = target.role === 'admin' && (nextRole !== 'admin' || !nextActive)
  if (!losesAdmin) return null
  if (actorId !== undefined && Number(actorId) === target.id) {
    return nextRole !== 'admin' ? 'No puedes quitarte tu propio rol de administrador.' : 'No puedes desactivar tu propia cuenta.'
  }
  const admins = await col(COL.users).where('role', '==', 'admin').get()
  const otherActiveAdmins = admins.docs.map((d) => d.data() as UserDoc).filter((u) => u.id !== target.id && u.is_active)
  return otherActiveAdmins.length === 0 ? 'Debe quedar al menos un administrador activo.' : null
}

async function updateUser(req: any, res: any, input: { role?: UserDoc['role']; isActive?: boolean }) {
  const id = parseId(String(req.params.id))
  const ref = col(COL.users).doc(String(id))
  const snap = id === null ? null : await ref.get()
  if (!snap?.exists) return res.status(404).json({ error: 'Usuario no encontrado.' })
  const target = snap.data() as UserDoc
  const actorId = req.user?.id
  if (actorId !== undefined && Number(actorId) === id && input.isActive === false) return res.status(400).json({ error: 'No puedes desactivar tu propia cuenta.' })
  const nextRole = input.role ?? target.role
  const nextActive = input.isActive ?? !!target.is_active
  const blocked = await adminGuard(actorId, target, nextRole, nextActive)
  if (blocked) return res.status(400).json({ error: blocked })
  const patch = { role: nextRole, is_active: nextActive, updated_at: nowIso() }
  await ref.update(patch)
  // Role/activation changes must apply to cached sessions immediately
  invalidateSessionCache(target.id)
  invalidateUserBasic(target.id)
  res.json({ ok: true, user: shapeUser({ ...target, ...patch }) })
}

adminUserRoutes.patch('/admin/users/:id', requireAdminOnly, async (req, res) => {
  await updateUser(req, res, userPatchSchema.parse(req.body))
})

adminUserRoutes.patch('/admin/users/:id/role', requireAdminOnly, async (req, res) => {
  const { role } = z.object({ role: roleSchema }).parse(req.body)
  await updateUser(req, res, { role })
})

export const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000

/*
 * Password reset by an admin with a session (never the x-admin-key CLI). Only the bcrypt hash of the
 * temporary password is stored; the password itself is returned once, in this response, and never logged.
 * Every session of the user is closed and the account must change the password before doing anything else.
 */
adminUserRoutes.post('/admin/users/:id/reset-password', requireSessionAdmin, async (req, res) => {
  const id = parseId(String(req.params.id))
  const ref = col(COL.users).doc(String(id))
  const snap = id === null ? null : await ref.get()
  if (!snap?.exists) return res.status(404).json({ error: 'Usuario no encontrado.' })
  const target = snap.data() as UserDoc
  if (target.id === req.user!.id) return res.status(400).json({ error: 'Para tu propia cuenta usa "Cambiar contraseña" en tu perfil.' })

  const temporaryPassword = generateTemporaryPassword()
  const expiresAt = Date.now() + TEMP_PASSWORD_TTL_MS
  const patch = { password_hash: await hashPassword(temporaryPassword), must_change_password: true, temp_password_expires_at: expiresAt, updated_at: nowIso() }
  await ref.update(patch)
  await revokeAllSessions(target.id)

  res.set('Cache-Control', 'no-store')
  res.json({ ok: true, temporaryPassword, expiresAt, user: shapeUser({ ...target, ...patch }) })
})
