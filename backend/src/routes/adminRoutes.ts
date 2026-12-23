import { Router } from 'express'
import { z } from 'zod'
import multer from 'multer'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { COL, col, commitInBatches, nowIso, type QuestionDoc, type ReportDoc, type UserDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { importBatchSchema, passageInputSchema } from '../schemas/examSchemas.js'
import { invalidateSessionCache, requireAdminOnly, requireAuthOrAdminKey, requireSessionAdmin } from '../middleware/auth.js'
import { generateTemporaryPassword, hashPassword } from '../utils/auth.js'
import { revokeAllSessions } from './authRoutes.js'
import { uploadLimiter } from '../middleware/rateLimit.js'
import { env, uploadsDir } from '../config/env.js'
import { applyPassage, applyQuestion, getBank, invalidateBank, removePassage, type Bank } from '../services/bank.js'
import { WritePlan } from '../services/questionWriter.js'
import { invalidateUserBasic } from '../services/users.js'
import { roleSchema } from '../schemas/teacherSchemas.js'

export const adminRoutes = Router()

adminRoutes.use('/admin', requireAuthOrAdminKey)

const questionStatusSchema = z.enum(['draft', 'active', 'pilot', 'archived'])
const optionSchema = z.object({
  label: z.enum(['A','B','C']),
  text: z.string().min(1),
  isCorrect: z.boolean(),
  explanation: z.string().min(1),
})
const questionUpsertSchema = z.object({
  slug: z.string().min(1),
  areaSlug: z.string().min(1),
  subareaSlug: z.string().min(1),
  topic: z.string().optional().default(''),
  passageSlug: z.string().optional().nullable(),
  prompt: z.string().min(1),
  // URL absoluta http(s) o ruta local subida en /uploads/<uuid>.<ext>
  imageUrl: z.union([z.string().url().regex(/^https?:\/\//i), z.string().regex(/^\/uploads\/[\w-]+\.(png|jpe?g|webp)$/i), z.literal('')]).optional().nullable(),
  difficulty: z.enum(['easy','medium','hard']).default('medium'),
  status: questionStatusSchema.default('active'),
  options: z.array(optionSchema).length(3),
}).superRefine((q, ctx) => {
  const labels = q.options.map((o) => o.label).sort().join(',')
  if (labels !== 'A,B,C') ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Las opciones deben ser exactamente A, B y C.' })
  const correctCount = q.options.filter((o) => o.isCorrect).length
  if (correctCount !== 1) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Debe haber exactamente una opción correcta.' })
})

const reportPatchSchema = z.object({
  status: z.enum(['open','resolved','dismissed']),
  resolutionNotes: z.string().max(4000).optional().nullable(),
})

const userPatchSchema = z.object({
  role: roleSchema.optional(),
  isActive: z.boolean().optional(),
}).refine((v) => v.role !== undefined || v.isActive !== undefined, { message: 'Debes enviar role o isActive.' })

// Route ids must be integers; anything else is a 404
function parseId(value: string) {
  return /^\d{1,9}$/.test(value) ? Number(value) : null
}

async function commitPlan(plan: WritePlan) {
  await commitInBatches(plan.ops)
  for (const p of plan.passages.values()) await applyPassage(p)
  for (const q of plan.questions.values()) await applyQuestion(q)
}

function shapeQuestion(bank: Bank, q: QuestionDoc) {
  const area = bank.areaBySlug.get(q.area_slug)
  const sub = area?.subareas.find((s) => s.slug === q.subarea_slug)
  return {
    id: q.id, slug: q.slug, prompt: q.prompt, topic: q.topic, imageUrl: q.image_url, difficulty: q.difficulty, status: q.status,
    areaSlug: q.area_slug, areaName: area?.name ?? '', subareaSlug: q.subarea_slug, subareaName: sub?.name ?? '',
    passageId: q.passage_id, passageSlug: q.passage_id ? bank.passages.get(q.passage_id)?.slug ?? null : null,
    options: q.options.map((o) => ({ label: o.label, text: o.text, isCorrect: !!o.is_correct, explanation: o.explanation })),
  }
}

// Coverage computed from the in-memory bank (zero Firestore reads)
function coverage(bank: Bank) {
  return bank.areas.map((a) => {
    const subareas = a.subareas.map((s) => {
      const available = [...bank.questions.values()].filter((q) => q.area_slug === a.slug && q.subarea_slug === s.slug && q.status === 'active').length
      return { subareaSlug: s.slug, subareaName: s.name, quota: s.question_quota, available, missing: Math.max(0, s.question_quota - available) }
    })
    return {
      areaSlug: a.slug, areaName: a.name, areaQuota: a.question_quota,
      available: subareas.reduce((n, s) => n + s.available, 0),
      missing: subareas.reduce((n, s) => n + s.missing, 0),
      subareas,
    }
  })
}

// Coverage / stats
adminRoutes.get('/admin/stats', async (_req, res) => {
  const bank = await getBank()
  const byStatus = (status: QuestionDoc['status']) => [...bank.questions.values()].filter((q) => q.status === status).length
  // count() aggregations cost one read each
  const [openReports, users] = await Promise.all([
    col(COL.reports).where('status', '==', 'open').count().get(),
    col(COL.users).count().get(),
  ])
  res.json({
    areas: coverage(bank),
    totals: {
      activeQuestions: byStatus('active'),
      draftQuestions: byStatus('draft'),
      archivedQuestions: byStatus('archived'),
      openReports: openReports.data().count,
      users: users.data().count,
    },
  })
})

adminRoutes.get('/admin/questions/stats', async (_req, res) => {
  res.json({ areas: coverage(await getBank()) })
})

// Questions CRUD
adminRoutes.get('/admin/questions', async (req, res) => {
  const bank = await getBank()
  const page = Math.max(1, Number(req.query.page || 1))
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 20)))
  const search = String(req.query.search || '').trim().toLowerCase()
  const areaSlug = String(req.query.areaSlug || '').trim()
  const status = String(req.query.status || '').trim()
  const rows = [...bank.questions.values()]
    .filter((q) => !search || [q.slug, q.prompt, q.topic].some((v) => v.toLowerCase().includes(search)))
    .filter((q) => !areaSlug || q.area_slug === areaSlug)
    .filter((q) => !status || q.status === status)
    // newest first, like the former ORDER BY id DESC
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.slug.localeCompare(a.slug, 'es', { numeric: true }))
  const total = rows.length
  const items = rows.slice((page - 1) * pageSize, page * pageSize).map((q) => shapeQuestion(bank, q))
  res.json({ items, page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) })
})

adminRoutes.get('/admin/questions/:slug', async (req, res) => {
  const bank = await getBank()
  const q = bank.questionBySlug.get(req.params.slug)
  if (!q) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  res.json({ question: shapeQuestion(bank, q) })
})

adminRoutes.post('/admin/questions', async (req, res) => {
  const input = questionUpsertSchema.parse(req.body)
  const bank = await getBank()
  if (bank.questionBySlug.has(input.slug)) return res.status(409).json({ error: 'Ya existe una pregunta con ese slug.' })
  const plan = new WritePlan(bank)
  const { id } = plan.upsertQuestion(input)
  await commitPlan(plan)
  res.status(201).json({ ok: true, id, slug: input.slug })
})

adminRoutes.put('/admin/questions/:slug', async (req, res) => {
  const input = questionUpsertSchema.parse(req.body)
  const bank = await getBank()
  const existing = bank.questionBySlug.get(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  const clash = bank.questionBySlug.get(input.slug)
  if (clash && clash.id !== existing.id) return res.status(409).json({ error: 'Ya existe una pregunta con ese slug.' })
  // The document keeps its id, so attempts that reference it stay valid after a slug change
  const plan = new WritePlan(bank)
  plan.upsertQuestion(input, existing.id)
  if (input.slug !== req.params.slug) {
    const reports = await col(COL.reports).where('question_slug', '==', req.params.slug).get()
    for (const r of reports.docs) plan.ops.push({ type: 'update', ref: r.ref, data: { question_slug: input.slug } })
  }
  await commitPlan(plan)
  res.json({ ok: true, slug: input.slug })
})

adminRoutes.delete('/admin/questions/:slug', async (req, res) => {
  const existing = (await getBank()).questionBySlug.get(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  await col(COL.questions).doc(existing.id).update({ status: 'archived' })
  await applyQuestion({ ...existing, status: 'archived' })
  res.json({ ok: true, slug: req.params.slug, status: 'archived' })
})

// Passages CRUD
adminRoutes.get('/admin/passages', async (_req, res) => {
  const bank = await getBank()
  const items = [...bank.passages.values()]
    .sort((a, b) => b.slug.localeCompare(a.slug, 'es', { numeric: true }))
    .map((p) => ({
      id: p.id, slug: p.slug, title: p.title, text: p.text, areaSlug: p.area_slug, areaName: bank.areaBySlug.get(p.area_slug)?.name ?? '',
      questionCount: [...bank.questions.values()].filter((q) => q.passage_id === p.id).length,
    }))
  res.json({ items })
})

adminRoutes.post('/admin/passages', async (req, res) => {
  const input = passageInputSchema.parse(req.body)
  const bank = await getBank()
  if (!bank.areaBySlug.has(input.areaSlug)) return res.status(400).json({ error: 'Área no encontrada.' })
  if (bank.passageBySlug.has(input.slug)) return res.status(409).json({ error: 'Ya existe una lectura con ese slug.' })
  const plan = new WritePlan(bank)
  const passage = plan.upsertPassage(input)
  await commitPlan(plan)
  res.status(201).json({ ok: true, id: passage.id })
})

adminRoutes.put('/admin/passages/:slug', async (req, res) => {
  const input = passageInputSchema.parse(req.body)
  const bank = await getBank()
  const existing = bank.passageBySlug.get(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Lectura no encontrada.' })
  if (!bank.areaBySlug.has(input.areaSlug)) return res.status(400).json({ error: 'Área no encontrada.' })
  const clash = input.slug !== req.params.slug ? bank.passageBySlug.get(input.slug) : null
  if (clash) return res.status(409).json({ error: 'Ya existe una lectura con ese slug.' })
  const plan = new WritePlan(bank)
  plan.upsertPassage(input, existing.id)
  await commitPlan(plan)
  res.json({ ok: true })
})

adminRoutes.delete('/admin/passages/:slug', async (req, res) => {
  const bank = await getBank()
  const existing = bank.passageBySlug.get(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Lectura no encontrada.' })
  const count = [...bank.questions.values()].filter((q) => q.passage_id === existing.id).length
  if (count > 0) return res.status(409).json({ error: 'No se puede eliminar: hay preguntas asociadas a esta lectura.' })
  await col(COL.passages).doc(existing.id).delete()
  await removePassage(existing.id)
  res.json({ ok: true })
})

// Import: every question is validated against the bank first; valid ones are written in batches of 400
adminRoutes.post('/admin/questions/import', async (req, res) => {
  const parsed = importBatchSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const plan = new WritePlan(await getBank())
  const results: { slug: string; status: 'inserted' | 'updated' | 'error'; message?: string }[] = []
  for (const q of parsed.data.questions) {
    try {
      results.push({ slug: q.slug, status: plan.upsertQuestion(q).status })
    } catch (err: any) {
      results.push({ slug: q.slug, status: 'error', message: err?.message || String(err) })
    }
  }
  await commitPlan(plan)
  const inserted = results.filter((r) => r.status === 'inserted').length
  const updated = results.filter((r) => r.status === 'updated').length
  const failed = results.filter((r) => r.status === 'error')
  res.status(failed.length ? 207 : 200).json({ ok: failed.length === 0, inserted, updated, failedCount: failed.length, results })
})

// Reloads the bank from Firestore (e.g. after running `npm run seed:questions` against production)
adminRoutes.post('/admin/cache/reload', requireAdminOnly, async (_req, res) => {
  invalidateBank()
  const bank = await getBank()
  res.json({ ok: true, areas: bank.areas.length, questions: bank.questions.size, passages: bank.passages.size })
})

// Reports
adminRoutes.get('/admin/reports', async (req, res) => {
  const status = String(req.query.status || '').trim()
  const snap = status
    ? await col(COL.reports).where('status', '==', status).get()
    : await col(COL.reports).orderBy('created_at', 'desc').limit(500).get()
  const rows = snap.docs.map((d) => d.data() as ReportDoc)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    .slice(0, 500)
  const userIds = [...new Set(rows.flatMap((r) => [r.user_id, r.resolved_by]).filter((v): v is number => typeof v === 'number'))]
  const users = new Map<number, UserDoc>()
  if (userIds.length) {
    const snaps = await db.getAll(...userIds.map((id) => col(COL.users).doc(String(id))))
    for (const s of snaps) if (s.exists) users.set(Number(s.id), s.data() as UserDoc)
  }
  res.json({ items: rows.map((r) => ({
    id: r.id, questionSlug: r.question_slug, attemptId: r.attempt_id, reason: r.reason, notes: r.notes,
    status: r.status, resolutionNotes: r.resolution_notes, resolvedBy: r.resolved_by,
    resolverEmail: r.resolved_by !== null ? users.get(r.resolved_by)?.email ?? null : null,
    resolvedAt: r.resolved_at, createdAt: r.created_at,
    reporterEmail: r.user_id !== null ? users.get(r.user_id)?.email ?? null : null,
    reporterName: r.user_id !== null ? users.get(r.user_id)?.name ?? null : null,
  })) })
})

adminRoutes.patch('/admin/reports/:id', async (req, res) => {
  const input = reportPatchSchema.parse(req.body)
  const id = parseId(String(req.params.id))
  const ref = col(COL.reports).doc(String(id))
  const snap = id === null ? null : await ref.get()
  if (!snap?.exists) return res.status(404).json({ error: 'Reporte no encontrado.' })
  const patch = {
    status: input.status,
    resolution_notes: input.resolutionNotes ?? null,
    resolved_by: input.status === 'open' ? null : (req.user?.id && req.user.id > 0 ? req.user.id : null),
    resolved_at: input.status === 'open' ? null : nowIso(),
  }
  await ref.update(patch)
  res.json({ ok: true, report: { ...(snap.data() as ReportDoc), ...patch } })
})

// Users (admin only)
function shapeUser(u: UserDoc) {
  return {
    id: u.id, name: u.name, email: u.email, folio: u.folio, role: u.role, targetCareer: u.target_career || '',
    defaultModuleSlugs: u.default_module_slugs ?? null,
    isActive: !!u.is_active, credentialChangeRequired: !!u.must_change_password, createdAt: u.created_at, updatedAt: u.updated_at,
  }
}

adminRoutes.get('/admin/users', requireAdminOnly, async (req, res) => {
  const q = String(req.query.q ?? req.query.search ?? '').trim().toLowerCase()
  const role = String(req.query.role ?? '').trim()
  const page = Math.max(1, Number(req.query.page || 1))
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 50)))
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

adminRoutes.patch('/admin/users/:id', requireAdminOnly, async (req, res) => {
  await updateUser(req, res, userPatchSchema.parse(req.body))
})

adminRoutes.patch('/admin/users/:id/role', requireAdminOnly, async (req, res) => {
  const { role } = z.object({ role: roleSchema }).parse(req.body)
  await updateUser(req, res, { role })
})

export const TEMP_PASSWORD_TTL_MS = 24 * 60 * 60 * 1000

/*
 * Password reset by an admin with a session (never the x-admin-key CLI). Only the bcrypt hash of the
 * temporary password is stored; the password itself is returned once, in this response, and never logged.
 * Every session of the user is closed and the account must change the password before doing anything else.
 */
adminRoutes.post('/admin/users/:id/reset-password', requireSessionAdmin, async (req, res) => {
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

// Uploads. Production (Render) has an ephemeral disk and no external storage: questions use text,
// LaTeX, clean HTML tables, inline SVG or an optional external HTTPS image URL instead.
const UPLOADS_DISABLED_MESSAGE = 'La subida de imágenes está deshabilitada en producción. Crea el reactivo con texto, fórmulas LaTeX ($...$), '
  + 'tablas HTML limpias (<table>), SVG inline sencillo o una URL HTTPS externa opcional en el campo de imagen.'
const uploadsEnabled = () => env.NODE_ENV !== 'production'

adminRoutes.get('/admin/uploads/status', (_req, res) => {
  res.json({ enabled: uploadsEnabled(), message: uploadsEnabled() ? null : UPLOADS_DISABLED_MESSAGE })
})

// La extensión se deriva del MIME validado, nunca del nombre original (evita subir .html/.svg)
const MIME_EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!MIME_EXT[file.mimetype]) return cb(Object.assign(new Error('Tipo de archivo no permitido. Usa PNG, JPG o WEBP.'), { status: 400 }))
    cb(null, true)
  },
})

function hasImageSignature(buf: Buffer, mime: string) {
  if (buf.length < 12) return false
  if (mime === 'image/png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  if (mime === 'image/webp') return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'
  return false
}

adminRoutes.post('/admin/uploads', (req, res, next) => {
  if (!uploadsEnabled()) return res.status(501).json({ error: UPLOADS_DISABLED_MESSAGE, uploadsEnabled: false })
  next()
}, uploadLimiter, upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo.' })
  if (!hasImageSignature(req.file.buffer, req.file.mimetype)) {
    return res.status(400).json({ error: 'El contenido del archivo no corresponde a una imagen válida.' })
  }
  const filename = `${randomUUID()}${MIME_EXT[req.file.mimetype]}`
  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true })
  await fs.promises.writeFile(path.join(uploadsDir, filename), req.file.buffer)
  res.status(201).json({ ok: true, url: `/uploads/${filename}`, filename, mimeType: req.file.mimetype, size: req.file.size })
})

