import { Router } from 'express'
import { z } from 'zod'
import multer from 'multer'
import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { COL, col, type QuestionDoc } from '../../db/collections.js'
import { addDuplicateOptionIssues, importBatchSchema } from '../../schemas/examSchemas.js'
import { requireAdminOnly } from '../../middleware/auth.js'
import { uploadLimiter } from '../../middleware/rateLimit.js'
import { env, uploadsDir } from '../../config/env.js'
import { applyQuestion, getBank, invalidateBank, type Bank } from '../../services/bank.js'
import { WritePlan } from '../../services/questionWriter.js'
import { commitPlan } from './shared.js'
import { zodIssues } from '../../config/zodSpanish.js'
import { positiveInt } from '../../utils/params.js'

/** Questions, coverage, import, bank cache and image uploads. */
export const adminQuestionRoutes = Router()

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
  imageUrl: z.union([z.string().url().regex(/^https?:\/\//i), z.string().regex(/^\/uploads\/[\w-]+\.(png|jpe?g|webp)$/i), z.literal('')], { error: 'Usa una URL que empiece con http(s):// o sube la imagen.' }).optional().nullable(),
  difficulty: z.enum(['easy','medium','hard']).default('medium'),
  status: questionStatusSchema.default('active'),
  options: z.array(optionSchema).length(3),
}).superRefine((q, ctx) => {
  const labels = q.options.map((o) => o.label).sort().join(',')
  if (labels !== 'A,B,C') ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Las opciones deben ser exactamente A, B y C.' })
  const correctCount = q.options.filter((o) => o.isCorrect).length
  if (correctCount !== 1) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Elige cuál de las tres opciones es la correcta.' })
  addDuplicateOptionIssues(q.options, ctx)
})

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
adminQuestionRoutes.get('/admin/stats', async (_req, res) => {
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

adminQuestionRoutes.get('/admin/questions/stats', async (_req, res) => {
  res.json({ areas: coverage(await getBank()) })
})

// Questions CRUD
adminQuestionRoutes.get('/admin/questions', async (req, res) => {
  const bank = await getBank()
  const page = positiveInt(req.query.page, 1)
  const pageSize = Math.min(100, positiveInt(req.query.pageSize, 20))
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

adminQuestionRoutes.get('/admin/questions/:slug', async (req, res) => {
  const bank = await getBank()
  const q = bank.questionBySlug.get(req.params.slug)
  if (!q) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  res.json({ question: shapeQuestion(bank, q) })
})

adminQuestionRoutes.post('/admin/questions', async (req, res) => {
  const input = questionUpsertSchema.parse(req.body)
  const bank = await getBank()
  if (bank.questionBySlug.has(input.slug)) return res.status(409).json({ error: 'Ya existe una pregunta con ese slug.', issues: [{ path: 'slug', message: 'Ya existe una pregunta con ese slug.' }] })
  const plan = new WritePlan(bank)
  const { id } = plan.upsertQuestion(input)
  await commitPlan(plan)
  res.status(201).json({ ok: true, id, slug: input.slug })
})

adminQuestionRoutes.put('/admin/questions/:slug', async (req, res) => {
  const input = questionUpsertSchema.parse(req.body)
  const bank = await getBank()
  const existing = bank.questionBySlug.get(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  const clash = bank.questionBySlug.get(input.slug)
  if (clash && clash.id !== existing.id) return res.status(409).json({ error: 'Ya existe una pregunta con ese slug.', issues: [{ path: 'slug', message: 'Ya existe una pregunta con ese slug.' }] })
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

adminQuestionRoutes.delete('/admin/questions/:slug', async (req, res) => {
  const existing = (await getBank()).questionBySlug.get(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Pregunta no encontrada.' })
  await col(COL.questions).doc(existing.id).update({ status: 'archived' })
  await applyQuestion({ ...existing, status: 'archived' })
  res.json({ ok: true, slug: req.params.slug, status: 'archived' })
})

// Import: every question is validated against the bank first; valid ones are written in batches of 400
adminQuestionRoutes.post('/admin/questions/import', async (req, res) => {
  const parsed = importBatchSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten(), issues: zodIssues(parsed.error) })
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
adminQuestionRoutes.post('/admin/cache/reload', requireAdminOnly, async (_req, res) => {
  invalidateBank()
  const bank = await getBank()
  res.json({ ok: true, areas: bank.areas.length, questions: bank.questions.size, passages: bank.passages.size })
})

// Uploads. Production (Render) has an ephemeral disk and no external storage: questions use text,
// LaTeX, clean HTML tables, inline SVG or an optional external HTTPS image URL instead.
const UPLOADS_DISABLED_MESSAGE = 'La subida de imágenes está deshabilitada en producción. Crea el reactivo con texto, fórmulas LaTeX ($...$), '
  + 'tablas HTML limpias (<table>), SVG inline sencillo o una URL HTTPS externa opcional en el campo de imagen.'
const uploadsEnabled = () => env.NODE_ENV !== 'production'

adminQuestionRoutes.get('/admin/uploads/status', (_req, res) => {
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

adminQuestionRoutes.post('/admin/uploads', (req, res, next) => {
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
