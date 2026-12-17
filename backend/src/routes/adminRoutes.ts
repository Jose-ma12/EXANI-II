import { Router } from 'express'
import { z } from 'zod'
import multer from 'multer'
import fs from 'node:fs'
import { randomUUID } from 'node:crypto'
import { sqlite } from '../db/index.js'
import { importBatchSchema, type ImportQuestionInput } from '../schemas/examSchemas.js'
import { requireAdminOnly, requireAuthOrAdminKey } from '../middleware/auth.js'
import { uploadLimiter } from '../middleware/rateLimit.js'
import { uploadsDir } from '../config/env.js'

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

const passageSchema = z.object({
  slug: z.string().min(1),
  title: z.string().optional().nullable(),
  text: z.string().min(1),
  areaSlug: z.string().min(1),
})

const reportPatchSchema = z.object({
  status: z.enum(['open','resolved','dismissed']),
  resolutionNotes: z.string().max(4000).optional().nullable(),
})

const userPatchSchema = z.object({
  role: z.enum(['student','editor','admin']).optional(),
  isActive: z.boolean().optional(),
}).refine((v) => v.role !== undefined || v.isActive !== undefined, { message: 'Debes enviar role o isActive.' })

function getAreaBySlug(slug: string) { return sqlite.prepare(`SELECT * FROM areas WHERE slug = ?`).get(slug) as any }
function getSubarea(areaId: number, slug: string) { return sqlite.prepare(`SELECT * FROM subareas WHERE area_id = ? AND slug = ?`).get(areaId, slug) as any }
function getPassageBySlug(slug: string) { return sqlite.prepare(`SELECT * FROM passages WHERE slug = ?`).get(slug) as any }

function upsertQuestion(q: ImportQuestionInput | z.infer<typeof questionUpsertSchema>) {
  const area = getAreaBySlug(q.areaSlug)
  if (!area) throw new Error(`Área no encontrada: ${q.areaSlug}`)
  const sub = getSubarea(area.id, q.subareaSlug)
  if (!sub) throw new Error(`Subárea no encontrada: ${q.subareaSlug} (área ${q.areaSlug})`)
  let passageId: number | null = null
  const passageSlug = (q as any).passageSlug
  if (passageSlug) {
    const passageText = (q as any).passageText as string | undefined
    const p = getPassageBySlug(passageSlug)
    if (p) {
      passageId = p.id
      if (passageText) sqlite.prepare(`UPDATE passages SET title = ?, text = ?, area_id = ? WHERE id = ?`).run((q as any).passageTitle ?? p.title, passageText, area.id, p.id)
    } else if (passageText) {
      const info = sqlite.prepare(`INSERT INTO passages (slug,title,text,area_id) VALUES (?,?,?,?)`).run(passageSlug, (q as any).passageTitle ?? null, passageText, area.id)
      passageId = Number(info.lastInsertRowid)
    } else {
      throw new Error(`Lectura no encontrada: ${passageSlug}`)
    }
  }
  const imageUrl = (q as any).imageUrl || null
  sqlite.prepare(`INSERT INTO questions (slug, area_id, subarea_id, topic, passage_id, prompt, image_url, difficulty, status)
    VALUES (@slug,@areaId,@subareaId,@topic,@passageId,@prompt,@imageUrl,@difficulty,@status)
    ON CONFLICT(slug) DO UPDATE SET area_id=excluded.area_id, subarea_id=excluded.subarea_id, topic=excluded.topic, passage_id=excluded.passage_id,
      prompt=excluded.prompt, image_url=excluded.image_url, difficulty=excluded.difficulty, status=excluded.status`)
    .run({ slug: q.slug, areaId: area.id, subareaId: sub.id, topic: q.topic ?? '', passageId, prompt: q.prompt, imageUrl, difficulty: (q as any).difficulty ?? 'medium', status: (q as any).status ?? 'active' })
  const row = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(q.slug) as { id: number }
  for (const opt of q.options) {
    sqlite.prepare(`INSERT INTO question_options (question_id,label,text,is_correct,explanation)
      VALUES (@questionId,@label,@text,@isCorrect,@explanation)
      ON CONFLICT(question_id,label) DO UPDATE SET text=excluded.text, is_correct=excluded.is_correct, explanation=excluded.explanation`)
      .run({ questionId: row.id, label: opt.label, text: opt.text, isCorrect: opt.isCorrect ? 1 : 0, explanation: opt.explanation })
  }
  return row.id
}

function shapeQuestion(row: any) {
  const options = sqlite.prepare(`SELECT label, text, is_correct as isCorrect, explanation FROM question_options WHERE question_id = ? ORDER BY label`).all(row.id) as any[]
  return {
    id: row.id, slug: row.slug, prompt: row.prompt, topic: row.topic, imageUrl: row.image_url, difficulty: row.difficulty, status: row.status,
    areaSlug: row.area_slug, areaName: row.area_name, subareaSlug: row.subarea_slug, subareaName: row.subarea_name,
    passageId: row.passage_id, passageSlug: row.passage_slug,
    options: options.map(o => ({ label: o.label, text: o.text, isCorrect: !!o.isCorrect, explanation: o.explanation })),
  }
}

// Coverage / stats
adminRoutes.get('/admin/stats', (_req, res) => {
  const rows = sqlite.prepare(`
    SELECT a.slug as area_slug, a.name as area_name, a.question_quota as area_quota,
           s.slug as subarea_slug, s.name as subarea_name, s.question_quota as subarea_quota,
           SUM(CASE WHEN q.status = 'active' THEN 1 ELSE 0 END) as available
    FROM areas a
    JOIN subareas s ON s.area_id = a.id
    LEFT JOIN questions q ON q.subarea_id = s.id
    GROUP BY a.id, s.id
    ORDER BY a.sort_order, s.sort_order
  `).all() as any[]

  const grouped = new Map<string, any>()
  for (const r of rows) {
    if (!grouped.has(r.area_slug)) {
      grouped.set(r.area_slug, { areaSlug: r.area_slug, areaName: r.area_name, areaQuota: r.area_quota, available: 0, missing: 0, subareas: [] })
    }
    const g = grouped.get(r.area_slug)
    const available = Number(r.available || 0)
    const missing = Math.max(0, r.subarea_quota - available)
    g.subareas.push({ subareaSlug: r.subarea_slug, subareaName: r.subarea_name, quota: r.subarea_quota, available, missing })
    g.available += available
    g.missing += missing
  }
  const totals = sqlite.prepare(`SELECT
    (SELECT COUNT(*) FROM questions WHERE status='active') as activeQuestions,
    (SELECT COUNT(*) FROM questions WHERE status='draft') as draftQuestions,
    (SELECT COUNT(*) FROM questions WHERE status='archived') as archivedQuestions,
    (SELECT COUNT(*) FROM question_reports WHERE status='open') as openReports,
    (SELECT COUNT(*) FROM users) as users
  `).get() as any
  res.json({ areas: [...grouped.values()], totals })
})

adminRoutes.get('/admin/questions/stats', (_req, res) => {
  const rows = sqlite.prepare(`
    SELECT a.slug as area_slug, a.name as area_name, a.question_quota as area_quota,
           s.slug as subarea_slug, s.name as subarea_name, s.question_quota as subarea_quota,
           SUM(CASE WHEN q.status = 'active' THEN 1 ELSE 0 END) as available
    FROM areas a
    JOIN subareas s ON s.area_id = a.id
    LEFT JOIN questions q ON q.subarea_id = s.id
    GROUP BY a.id, s.id
    ORDER BY a.sort_order, s.sort_order
  `).all() as any[]
  const grouped = new Map<string, any>()
  for (const r of rows) {
    if (!grouped.has(r.area_slug)) {
      grouped.set(r.area_slug, { areaSlug: r.area_slug, areaName: r.area_name, areaQuota: r.area_quota, available: 0, missing: 0, subareas: [] })
    }
    const g = grouped.get(r.area_slug)
    const available = Number(r.available || 0)
    const missing = Math.max(0, r.subarea_quota - available)
    g.subareas.push({ subareaSlug: r.subarea_slug, subareaName: r.subarea_name, quota: r.subarea_quota, available, missing })
    g.available += available
    g.missing += missing
  }
  res.json({ areas: [...grouped.values()] })
})

// Questions CRUD
adminRoutes.get('/admin/questions', (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1))
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 20)))
  const search = String(req.query.search || '').trim()
  const areaSlug = String(req.query.areaSlug || '').trim()
  const status = String(req.query.status || '').trim()
  const where: string[] = []
  const params: any[] = []
  if (search) { where.push(`(q.slug LIKE ? OR q.prompt LIKE ? OR q.topic LIKE ?)`); params.push(`%${search}%`, `%${search}%`, `%${search}%`) }
  if (areaSlug) { where.push(`a.slug = ?`); params.push(areaSlug) }
  if (status) { where.push(`q.status = ?`); params.push(status) }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (sqlite.prepare(`SELECT COUNT(*) as c FROM questions q JOIN areas a ON a.id=q.area_id JOIN subareas s ON s.id=q.subarea_id ${whereSql}`).get(...params) as any).c as number
  const rows = sqlite.prepare(`
    SELECT q.*, a.slug as area_slug, a.name as area_name, s.slug as subarea_slug, s.name as subarea_name, p.slug as passage_slug
    FROM questions q
    JOIN areas a ON a.id = q.area_id
    JOIN subareas s ON s.id = q.subarea_id
    LEFT JOIN passages p ON p.id = q.passage_id
    ${whereSql}
    ORDER BY q.id DESC LIMIT ? OFFSET ?
  `).all(...params, pageSize, (page - 1) * pageSize) as any[]
  res.json({ items: rows.map(shapeQuestion), page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) })
})

adminRoutes.get('/admin/questions/:slug', (req, res) => {
  const row = sqlite.prepare(`
    SELECT q.*, a.slug as area_slug, a.name as area_name, s.slug as subarea_slug, s.name as subarea_name, p.slug as passage_slug
    FROM questions q JOIN areas a ON a.id=q.area_id JOIN subareas s ON s.id=q.subarea_id LEFT JOIN passages p ON p.id=q.passage_id
    WHERE q.slug = ?
  `).get(req.params.slug) as any
  if (!row) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  res.json({ question: shapeQuestion(row) })
})

adminRoutes.post('/admin/questions', (req, res) => {
  const input = questionUpsertSchema.parse(req.body)
  const existing = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(input.slug) as any
  if (existing) return res.status(409).json({ error: 'Ya existe una pregunta con ese slug.' })
  const id = upsertQuestion(input as any)
  res.status(201).json({ ok: true, id, slug: input.slug })
})

adminRoutes.put('/admin/questions/:slug', (req, res) => {
  const input = questionUpsertSchema.parse(req.body)
  const existing = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(req.params.slug) as any
  if (!existing) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  // allow slug change by updating row if different
  const tx = sqlite.transaction(() => {
    if (input.slug !== req.params.slug) {
      const clash = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(input.slug) as any
      if (clash) throw Object.assign(new Error('Ya existe una pregunta con ese slug.'), { status: 409 })
    }
    upsertQuestion(input as any)
    if (input.slug !== req.params.slug) {
      // clean old slug row duplicate? upsert inserted new; move refs then delete old
      const newRow = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(input.slug) as any
      sqlite.prepare(`UPDATE attempt_questions SET question_id = ? WHERE question_id = ?`).run(newRow.id, existing.id)
      sqlite.prepare(`UPDATE question_reports SET question_slug = ? WHERE question_slug = ?`).run(input.slug, req.params.slug)
      sqlite.prepare(`DELETE FROM question_options WHERE question_id = ?`).run(existing.id)
      sqlite.prepare(`DELETE FROM questions WHERE id = ?`).run(existing.id)
    }
  })
  tx()
  res.json({ ok: true, slug: input.slug })
})

adminRoutes.delete('/admin/questions/:slug', (req, res) => {
  const existing = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(req.params.slug) as any
  if (!existing) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  sqlite.prepare(`UPDATE questions SET status = 'archived' WHERE id = ?`).run(existing.id)
  res.json({ ok: true, slug: req.params.slug, status: 'archived' })
})

// Passages CRUD
adminRoutes.get('/admin/passages', (_req, res) => {
  const rows = sqlite.prepare(`SELECT p.*, a.slug as area_slug, a.name as area_name, (SELECT COUNT(*) FROM questions q WHERE q.passage_id=p.id) as question_count
    FROM passages p JOIN areas a ON a.id=p.area_id ORDER BY p.id DESC`).all() as any[]
  res.json({ items: rows.map((p) => ({ id: p.id, slug: p.slug, title: p.title, text: p.text, areaSlug: p.area_slug, areaName: p.area_name, questionCount: p.question_count })) })
})

adminRoutes.post('/admin/passages', (req, res) => {
  const input = passageSchema.parse(req.body)
  const area = getAreaBySlug(input.areaSlug)
  if (!area) return res.status(400).json({ error: 'Área no encontrada.' })
  const existing = getPassageBySlug(input.slug)
  if (existing) return res.status(409).json({ error: 'Ya existe una lectura con ese slug.' })
  const info = sqlite.prepare(`INSERT INTO passages (slug,title,text,area_id) VALUES (?,?,?,?)`).run(input.slug, input.title ?? null, input.text, area.id)
  res.status(201).json({ ok: true, id: Number(info.lastInsertRowid) })
})

adminRoutes.put('/admin/passages/:slug', (req, res) => {
  const input = passageSchema.parse(req.body)
  const existing = getPassageBySlug(req.params.slug) as any
  if (!existing) return res.status(404).json({ error: 'Lectura no encontrada.' })
  const area = getAreaBySlug(input.areaSlug)
  if (!area) return res.status(400).json({ error: 'Área no encontrada.' })
  const clash = input.slug !== req.params.slug ? getPassageBySlug(input.slug) : null
  if (clash) return res.status(409).json({ error: 'Ya existe una lectura con ese slug.' })
  sqlite.prepare(`UPDATE passages SET slug=?, title=?, text=?, area_id=? WHERE id=?`).run(input.slug, input.title ?? null, input.text, area.id, existing.id)
  res.json({ ok: true })
})

adminRoutes.delete('/admin/passages/:slug', (req, res) => {
  const existing = getPassageBySlug(req.params.slug) as any
  if (!existing) return res.status(404).json({ error: 'Lectura no encontrada.' })
  const count = (sqlite.prepare(`SELECT COUNT(*) as c FROM questions WHERE passage_id=?`).get(existing.id) as any).c
  if (count > 0) return res.status(409).json({ error: 'No se puede eliminar: hay preguntas asociadas a esta lectura.' })
  sqlite.prepare(`DELETE FROM passages WHERE id=?`).run(existing.id)
  res.json({ ok: true })
})

// Import
adminRoutes.post('/admin/questions/import', (req, res) => {
  const parsed = importBatchSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const results: { slug: string; status: 'inserted' | 'updated' | 'error'; message?: string }[] = []
  for (const q of parsed.data.questions) {
    try {
      const existing = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(q.slug) as any
      const tx = sqlite.transaction(() => upsertQuestion(q))
      tx()
      results.push({ slug: q.slug, status: existing ? 'updated' : 'inserted' })
    } catch (err: any) {
      results.push({ slug: q.slug, status: 'error', message: err?.message || String(err) })
    }
  }
  const inserted = results.filter((r) => r.status === 'inserted').length
  const updated = results.filter((r) => r.status === 'updated').length
  const failed = results.filter((r) => r.status === 'error')
  res.status(failed.length ? 207 : 200).json({ ok: failed.length === 0, inserted, updated, failedCount: failed.length, results })
})

// Reports
adminRoutes.get('/admin/reports', (req, res) => {
  const status = String(req.query.status || '').trim()
  const where = status ? `WHERE r.status = ?` : ''
  const params = status ? [status] : []
  const rows = sqlite.prepare(`
    SELECT r.*, u.email as reporter_email, u.name as reporter_name, resolver.email as resolver_email
    FROM question_reports r
    LEFT JOIN users u ON u.id = r.user_id
    LEFT JOIN users resolver ON resolver.id = r.resolved_by
    ${where}
    ORDER BY r.created_at DESC LIMIT 500
  `).all(...params) as any[]
  res.json({ items: rows.map((r) => ({
    id: r.id, questionSlug: r.question_slug, attemptId: r.attempt_id, reason: r.reason, notes: r.notes,
    status: r.status, resolutionNotes: r.resolution_notes, resolvedBy: r.resolved_by, resolverEmail: r.resolver_email,
    resolvedAt: r.resolved_at, createdAt: r.created_at, reporterEmail: r.reporter_email, reporterName: r.reporter_name,
  })) })
})

adminRoutes.patch('/admin/reports/:id', (req, res) => {
  const input = reportPatchSchema.parse(req.body)
  const existing = sqlite.prepare(`SELECT * FROM question_reports WHERE id = ?`).get(req.params.id) as any
  if (!existing) return res.status(404).json({ error: 'Reporte no encontrado.' })
  const resolvedAt = input.status === 'open' ? null : new Date().toISOString()
  const resolvedBy = input.status === 'open' ? null : (req.user?.id && req.user.id > 0 ? req.user.id : null)
  sqlite.prepare(`UPDATE question_reports SET status=?, resolution_notes=?, resolved_by=?, resolved_at=? WHERE id=?`)
    .run(input.status, input.resolutionNotes ?? null, resolvedBy, resolvedAt, existing.id)
  const row = sqlite.prepare(`SELECT * FROM question_reports WHERE id=?`).get(existing.id) as any
  res.json({ ok: true, report: row })
})

// Users (admin only)
adminRoutes.get('/admin/users', requireAdminOnly, (_req, res) => {
  const rows = sqlite.prepare(`SELECT id,name,email,folio,role,target_career,default_module_slugs,is_active,created_at,updated_at FROM users ORDER BY created_at DESC`).all() as any[]
  res.json({ items: rows.map((u) => ({
    id: u.id, name: u.name, email: u.email, folio: u.folio, role: u.role, targetCareer: u.target_career || '',
    defaultModuleSlugs: u.default_module_slugs ? JSON.parse(u.default_module_slugs) : null,
    isActive: !!u.is_active, createdAt: u.created_at, updatedAt: u.updated_at,
  })) })
})

adminRoutes.patch('/admin/users/:id', requireAdminOnly, (req, res) => {
  const input = userPatchSchema.parse(req.body)
  const id = Number(req.params.id)
  const target = sqlite.prepare(`SELECT * FROM users WHERE id=?`).get(id) as any
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado.' })
  const actorId = req.user?.id
  if (actorId && Number(actorId) === id) {
    if (input.role && input.role !== 'admin') return res.status(400).json({ error: 'No puedes degradar tu propio rol.' })
    if (input.isActive === false) return res.status(400).json({ error: 'No puedes desactivar tu propia cuenta.' })
  }
  const nextRole = input.role ?? target.role
  const nextActive = input.isActive ?? !!target.is_active
  sqlite.prepare(`UPDATE users SET role=?, is_active=?, updated_at=datetime('now') WHERE id=?`).run(nextRole, nextActive ? 1 : 0, id)
  const row = sqlite.prepare(`SELECT id,name,email,folio,role,target_career,default_module_slugs,is_active,created_at,updated_at FROM users WHERE id=?`).get(id) as any
  res.json({ ok: true, user: { id: row.id, name: row.name, email: row.email, folio: row.folio, role: row.role, targetCareer: row.target_career || '', defaultModuleSlugs: row.default_module_slugs ? JSON.parse(row.default_module_slugs) : null, isActive: !!row.is_active, createdAt: row.created_at, updatedAt: row.updated_at } })
})

// Uploads
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true })
// La extensión se deriva del MIME validado, nunca del nombre original (evita subir .html/.svg)
const MIME_EXT: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }
const storage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, uploadsDir),
  filename: (_req, file, cb) => cb(null, `${randomUUID()}${MIME_EXT[file.mimetype]}`),
})
const upload = multer({
  storage,
  limits: { fileSize: 3 * 1024 * 1024, files: 1 },
  fileFilter: (_req, file, cb) => {
    if (!MIME_EXT[file.mimetype]) return cb(Object.assign(new Error('Tipo de archivo no permitido. Usa PNG, JPG o WEBP.'), { status: 400 }))
    cb(null, true)
  },
})

function hasImageSignature(filePath: string, mime: string) {
  const fd = fs.openSync(filePath, 'r')
  const buf = Buffer.alloc(12)
  fs.readSync(fd, buf, 0, 12, 0)
  fs.closeSync(fd)
  if (mime === 'image/png') return buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
  if (mime === 'image/jpeg') return buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff
  if (mime === 'image/webp') return buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP'
  return false
}

adminRoutes.post('/admin/uploads', uploadLimiter, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo.' })
  if (!hasImageSignature(req.file.path, req.file.mimetype)) {
    fs.unlinkSync(req.file.path)
    return res.status(400).json({ error: 'El contenido del archivo no corresponde a una imagen válida.' })
  }
  const url = `/uploads/${req.file.filename}`
  res.status(201).json({ ok: true, url, filename: req.file.filename, mimeType: req.file.mimetype, size: req.file.size })
})

