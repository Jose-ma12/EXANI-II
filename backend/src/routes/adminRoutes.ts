import { Router } from 'express'
import { z } from 'zod'
import multer from 'multer'
import { randomUUID } from 'node:crypto'
import { query, transaction, type Query } from '../db/index.js'
import { importBatchSchema, type ImportQuestionInput } from '../schemas/examSchemas.js'
import { requireAdminOnly, requireAuthOrAdminKey } from '../middleware/auth.js'
import { uploadLimiter } from '../middleware/rateLimit.js'
import { saveImage } from '../services/imageStorage.js'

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

function getAreaBySlug(slug: string, db: Query = query) { return db.get(`SELECT * FROM areas WHERE slug = ?`, [slug]) }
function getSubarea(areaId: number, slug: string, db: Query = query) { return db.get(`SELECT * FROM subareas WHERE area_id = ? AND slug = ?`, [areaId, slug]) }
function getPassageBySlug(slug: string, db: Query = query) { return db.get(`SELECT * FROM passages WHERE slug = ?`, [slug]) }

// Route ids must be integers; anything else is a 404 instead of a PostgreSQL cast error
function parseId(value: string) {
  return /^\d{1,9}$/.test(value) ? Number(value) : null
}

async function upsertQuestion(q: ImportQuestionInput | z.infer<typeof questionUpsertSchema>, tx: Query) {
  const area = await getAreaBySlug(q.areaSlug, tx)
  if (!area) throw new Error(`Área no encontrada: ${q.areaSlug}`)
  const sub = await getSubarea(area.id, q.subareaSlug, tx)
  if (!sub) throw new Error(`Subárea no encontrada: ${q.subareaSlug} (área ${q.areaSlug})`)
  let passageId: number | null = null
  const passageSlug = (q as any).passageSlug
  if (passageSlug) {
    const passageText = (q as any).passageText as string | undefined
    const p = await getPassageBySlug(passageSlug, tx)
    if (p) {
      passageId = p.id
      if (passageText) await tx.run(`UPDATE passages SET title = ?, text = ?, area_id = ? WHERE id = ?`, [(q as any).passageTitle ?? p.title, passageText, area.id, p.id])
    } else if (passageText) {
      const inserted = await tx.get(`INSERT INTO passages (slug,title,text,area_id) VALUES (?,?,?,?) RETURNING id`, [passageSlug, (q as any).passageTitle ?? null, passageText, area.id])
      passageId = inserted!.id
    } else {
      throw new Error(`Lectura no encontrada: ${passageSlug}`)
    }
  }
  const imageUrl = (q as any).imageUrl || null
  const row = (await tx.get<{ id: number }>(`INSERT INTO questions (slug, area_id, subarea_id, topic, passage_id, prompt, image_url, difficulty, status)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(slug) DO UPDATE SET area_id=excluded.area_id, subarea_id=excluded.subarea_id, topic=excluded.topic, passage_id=excluded.passage_id,
      prompt=excluded.prompt, image_url=excluded.image_url, difficulty=excluded.difficulty, status=excluded.status
    RETURNING id`,
    [q.slug, area.id, sub.id, q.topic ?? '', passageId, q.prompt, imageUrl, (q as any).difficulty ?? 'medium', (q as any).status ?? 'active']))!
  for (const opt of q.options) {
    await tx.run(`INSERT INTO question_options (question_id,label,text,is_correct,explanation)
      VALUES (?,?,?,?,?)
      ON CONFLICT(question_id,label) DO UPDATE SET text=excluded.text, is_correct=excluded.is_correct, explanation=excluded.explanation`,
      [row.id, opt.label, opt.text, opt.isCorrect, opt.explanation])
  }
  return row.id
}

async function shapeQuestions(rows: any[]) {
  const options = rows.length
    ? await query.all(`SELECT question_id, label, text, is_correct as "isCorrect", explanation FROM question_options WHERE question_id = ANY(?::int[]) ORDER BY label`, [rows.map((r) => r.id)])
    : []
  return rows.map((row) => shapeQuestion(row, options.filter((o) => o.question_id === row.id)))
}

function shapeQuestion(row: any, options: any[]) {
  return {
    id: row.id, slug: row.slug, prompt: row.prompt, topic: row.topic, imageUrl: row.image_url, difficulty: row.difficulty, status: row.status,
    areaSlug: row.area_slug, areaName: row.area_name, subareaSlug: row.subarea_slug, subareaName: row.subarea_name,
    passageId: row.passage_id, passageSlug: row.passage_slug,
    options: options.map(o => ({ label: o.label, text: o.text, isCorrect: !!o.isCorrect, explanation: o.explanation })),
  }
}

// Coverage / stats
adminRoutes.get('/admin/stats', async (_req, res) => {
  const rows = await query.all(`
    SELECT a.slug as area_slug, a.name as area_name, a.question_quota as area_quota,
           s.slug as subarea_slug, s.name as subarea_name, s.question_quota as subarea_quota,
           SUM(CASE WHEN q.status = 'active' THEN 1 ELSE 0 END) as available
    FROM areas a
    JOIN subareas s ON s.area_id = a.id
    LEFT JOIN questions q ON q.subarea_id = s.id
    GROUP BY a.id, s.id
    ORDER BY a.sort_order, s.sort_order
  `)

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
  const totals = await query.get(`SELECT
    (SELECT COUNT(*) FROM questions WHERE status='active') as "activeQuestions",
    (SELECT COUNT(*) FROM questions WHERE status='draft') as "draftQuestions",
    (SELECT COUNT(*) FROM questions WHERE status='archived') as "archivedQuestions",
    (SELECT COUNT(*) FROM question_reports WHERE status='open') as "openReports",
    (SELECT COUNT(*) FROM users) as users
  `)
  res.json({ areas: [...grouped.values()], totals })
})

adminRoutes.get('/admin/questions/stats', async (_req, res) => {
  const rows = await query.all(`
    SELECT a.slug as area_slug, a.name as area_name, a.question_quota as area_quota,
           s.slug as subarea_slug, s.name as subarea_name, s.question_quota as subarea_quota,
           SUM(CASE WHEN q.status = 'active' THEN 1 ELSE 0 END) as available
    FROM areas a
    JOIN subareas s ON s.area_id = a.id
    LEFT JOIN questions q ON q.subarea_id = s.id
    GROUP BY a.id, s.id
    ORDER BY a.sort_order, s.sort_order
  `)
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
adminRoutes.get('/admin/questions', async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1))
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 20)))
  const search = String(req.query.search || '').trim()
  const areaSlug = String(req.query.areaSlug || '').trim()
  const status = String(req.query.status || '').trim()
  const where: string[] = []
  const params: any[] = []
  // ILIKE keeps SQLite's case-insensitive LIKE behavior
  if (search) { where.push(`(q.slug ILIKE ? OR q.prompt ILIKE ? OR q.topic ILIKE ?)`); params.push(`%${search}%`, `%${search}%`, `%${search}%`) }
  if (areaSlug) { where.push(`a.slug = ?`); params.push(areaSlug) }
  if (status) { where.push(`q.status = ?`); params.push(status) }
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : ''
  const total = (await query.get<{ c: number }>(`SELECT COUNT(*) as c FROM questions q JOIN areas a ON a.id=q.area_id JOIN subareas s ON s.id=q.subarea_id ${whereSql}`, params))!.c
  const rows = await query.all(`
    SELECT q.*, a.slug as area_slug, a.name as area_name, s.slug as subarea_slug, s.name as subarea_name, p.slug as passage_slug
    FROM questions q
    JOIN areas a ON a.id = q.area_id
    JOIN subareas s ON s.id = q.subarea_id
    LEFT JOIN passages p ON p.id = q.passage_id
    ${whereSql}
    ORDER BY q.id DESC LIMIT ? OFFSET ?
  `, [...params, pageSize, (page - 1) * pageSize])
  res.json({ items: await shapeQuestions(rows), page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) })
})

adminRoutes.get('/admin/questions/:slug', async (req, res) => {
  const row = await query.get(`
    SELECT q.*, a.slug as area_slug, a.name as area_name, s.slug as subarea_slug, s.name as subarea_name, p.slug as passage_slug
    FROM questions q JOIN areas a ON a.id=q.area_id JOIN subareas s ON s.id=q.subarea_id LEFT JOIN passages p ON p.id=q.passage_id
    WHERE q.slug = ?
  `, [req.params.slug])
  if (!row) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  const [question] = await shapeQuestions([row])
  res.json({ question })
})

adminRoutes.post('/admin/questions', async (req, res) => {
  const input = questionUpsertSchema.parse(req.body)
  const existing = await query.get(`SELECT id FROM questions WHERE slug = ?`, [input.slug])
  if (existing) return res.status(409).json({ error: 'Ya existe una pregunta con ese slug.' })
  const id = await transaction((tx) => upsertQuestion(input as any, tx))
  res.status(201).json({ ok: true, id, slug: input.slug })
})

adminRoutes.put('/admin/questions/:slug', async (req, res) => {
  const input = questionUpsertSchema.parse(req.body)
  const existing = await query.get(`SELECT id FROM questions WHERE slug = ?`, [req.params.slug])
  if (!existing) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  // allow slug change by updating row if different
  await transaction(async (tx) => {
    if (input.slug !== req.params.slug) {
      const clash = await tx.get(`SELECT id FROM questions WHERE slug = ?`, [input.slug])
      if (clash) throw Object.assign(new Error('Ya existe una pregunta con ese slug.'), { status: 409 })
    }
    const newId = await upsertQuestion(input as any, tx)
    if (input.slug !== req.params.slug) {
      // upsert inserted a new row; move refs then delete old
      await tx.run(`UPDATE attempt_questions SET question_id = ? WHERE question_id = ?`, [newId, existing.id])
      await tx.run(`UPDATE question_reports SET question_slug = ? WHERE question_slug = ?`, [input.slug, req.params.slug])
      await tx.run(`DELETE FROM question_options WHERE question_id = ?`, [existing.id])
      await tx.run(`DELETE FROM questions WHERE id = ?`, [existing.id])
    }
  })
  res.json({ ok: true, slug: input.slug })
})

adminRoutes.delete('/admin/questions/:slug', async (req, res) => {
  const existing = await query.get(`SELECT id FROM questions WHERE slug = ?`, [req.params.slug])
  if (!existing) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  await query.run(`UPDATE questions SET status = 'archived' WHERE id = ?`, [existing.id])
  res.json({ ok: true, slug: req.params.slug, status: 'archived' })
})

// Passages CRUD
adminRoutes.get('/admin/passages', async (_req, res) => {
  const rows = await query.all(`SELECT p.*, a.slug as area_slug, a.name as area_name, (SELECT COUNT(*) FROM questions q WHERE q.passage_id=p.id) as question_count
    FROM passages p JOIN areas a ON a.id=p.area_id ORDER BY p.id DESC`)
  res.json({ items: rows.map((p) => ({ id: p.id, slug: p.slug, title: p.title, text: p.text, areaSlug: p.area_slug, areaName: p.area_name, questionCount: p.question_count })) })
})

adminRoutes.post('/admin/passages', async (req, res) => {
  const input = passageSchema.parse(req.body)
  const area = await getAreaBySlug(input.areaSlug)
  if (!area) return res.status(400).json({ error: 'Área no encontrada.' })
  const existing = await getPassageBySlug(input.slug)
  if (existing) return res.status(409).json({ error: 'Ya existe una lectura con ese slug.' })
  const inserted = await query.get(`INSERT INTO passages (slug,title,text,area_id) VALUES (?,?,?,?) RETURNING id`, [input.slug, input.title ?? null, input.text, area.id])
  res.status(201).json({ ok: true, id: inserted!.id })
})

adminRoutes.put('/admin/passages/:slug', async (req, res) => {
  const input = passageSchema.parse(req.body)
  const existing = await getPassageBySlug(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Lectura no encontrada.' })
  const area = await getAreaBySlug(input.areaSlug)
  if (!area) return res.status(400).json({ error: 'Área no encontrada.' })
  const clash = input.slug !== req.params.slug ? await getPassageBySlug(input.slug) : null
  if (clash) return res.status(409).json({ error: 'Ya existe una lectura con ese slug.' })
  await query.run(`UPDATE passages SET slug=?, title=?, text=?, area_id=? WHERE id=?`, [input.slug, input.title ?? null, input.text, area.id, existing.id])
  res.json({ ok: true })
})

adminRoutes.delete('/admin/passages/:slug', async (req, res) => {
  const existing = await getPassageBySlug(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Lectura no encontrada.' })
  const count = (await query.get<{ c: number }>(`SELECT COUNT(*) as c FROM questions WHERE passage_id=?`, [existing.id]))!.c
  if (count > 0) return res.status(409).json({ error: 'No se puede eliminar: hay preguntas asociadas a esta lectura.' })
  await query.run(`DELETE FROM passages WHERE id=?`, [existing.id])
  res.json({ ok: true })
})

// Import
adminRoutes.post('/admin/questions/import', async (req, res) => {
  const parsed = importBatchSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const results: { slug: string; status: 'inserted' | 'updated' | 'error'; message?: string }[] = []
  for (const q of parsed.data.questions) {
    try {
      const existing = await query.get(`SELECT id FROM questions WHERE slug = ?`, [q.slug])
      await transaction((tx) => upsertQuestion(q, tx))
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
adminRoutes.get('/admin/reports', async (req, res) => {
  const status = String(req.query.status || '').trim()
  const where = status ? `WHERE r.status = ?` : ''
  const params = status ? [status] : []
  const rows = await query.all(`
    SELECT r.*, u.email as reporter_email, u.name as reporter_name, resolver.email as resolver_email
    FROM question_reports r
    LEFT JOIN users u ON u.id = r.user_id
    LEFT JOIN users resolver ON resolver.id = r.resolved_by
    ${where}
    ORDER BY r.created_at DESC, r.id DESC LIMIT 500
  `, params)
  res.json({ items: rows.map((r) => ({
    id: r.id, questionSlug: r.question_slug, attemptId: r.attempt_id, reason: r.reason, notes: r.notes,
    status: r.status, resolutionNotes: r.resolution_notes, resolvedBy: r.resolved_by, resolverEmail: r.resolver_email,
    resolvedAt: r.resolved_at, createdAt: r.created_at, reporterEmail: r.reporter_email, reporterName: r.reporter_name,
  })) })
})

adminRoutes.patch('/admin/reports/:id', async (req, res) => {
  const input = reportPatchSchema.parse(req.body)
  const id = parseId(String(req.params.id))
  const existing = id === null ? undefined : await query.get(`SELECT * FROM question_reports WHERE id = ?`, [id])
  if (!existing) return res.status(404).json({ error: 'Reporte no encontrado.' })
  const resolvedAt = input.status === 'open' ? null : new Date().toISOString()
  const resolvedBy = input.status === 'open' ? null : (req.user?.id && req.user.id > 0 ? req.user.id : null)
  const row = await query.get(`UPDATE question_reports SET status=?, resolution_notes=?, resolved_by=?, resolved_at=? WHERE id=? RETURNING *`,
    [input.status, input.resolutionNotes ?? null, resolvedBy, resolvedAt, existing.id])
  res.json({ ok: true, report: row })
})

// Users (admin only)
adminRoutes.get('/admin/users', requireAdminOnly, async (_req, res) => {
  const rows = await query.all(`SELECT id,name,email,folio,role,target_career,default_module_slugs,is_active,created_at,updated_at FROM users ORDER BY created_at DESC, id DESC`)
  res.json({ items: rows.map((u) => ({
    id: u.id, name: u.name, email: u.email, folio: u.folio, role: u.role, targetCareer: u.target_career || '',
    defaultModuleSlugs: u.default_module_slugs ?? null,
    isActive: !!u.is_active, createdAt: u.created_at, updatedAt: u.updated_at,
  })) })
})

adminRoutes.patch('/admin/users/:id', requireAdminOnly, async (req, res) => {
  const input = userPatchSchema.parse(req.body)
  const id = parseId(String(req.params.id))
  const target = id === null ? undefined : await query.get(`SELECT * FROM users WHERE id=?`, [id])
  if (!target) return res.status(404).json({ error: 'Usuario no encontrado.' })
  const actorId = req.user?.id
  if (actorId && Number(actorId) === id) {
    if (input.role && input.role !== 'admin') return res.status(400).json({ error: 'No puedes degradar tu propio rol.' })
    if (input.isActive === false) return res.status(400).json({ error: 'No puedes desactivar tu propia cuenta.' })
  }
  const nextRole = input.role ?? target.role
  const nextActive = input.isActive ?? !!target.is_active
  const row = (await query.get(`UPDATE users SET role=?, is_active=?, updated_at=now() WHERE id=?
    RETURNING id,name,email,folio,role,target_career,default_module_slugs,is_active,created_at,updated_at`, [nextRole, nextActive, id]))!
  res.json({ ok: true, user: { id: row.id, name: row.name, email: row.email, folio: row.folio, role: row.role, targetCareer: row.target_career || '', defaultModuleSlugs: row.default_module_slugs ?? null, isActive: !!row.is_active, createdAt: row.created_at, updatedAt: row.updated_at } })
})

// Uploads: el archivo queda en memoria (máx. 3 MB) y se valida antes de guardarlo en disco o Supabase Storage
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

adminRoutes.post('/admin/uploads', uploadLimiter, upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No se recibió ningún archivo.' })
  if (!hasImageSignature(req.file.buffer, req.file.mimetype)) {
    return res.status(400).json({ error: 'El contenido del archivo no corresponde a una imagen válida.' })
  }
  const filename = `${randomUUID()}${MIME_EXT[req.file.mimetype]}`
  const url = await saveImage(filename, req.file.buffer, req.file.mimetype)
  res.status(201).json({ ok: true, url, filename, mimeType: req.file.mimetype, size: req.file.size })
})

