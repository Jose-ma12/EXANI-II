import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { COL, col, type AttemptDoc, type OptionLabel } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { createAttemptSchema, saveAnswerSchema, saveAnswersBatchSchema, submitAttemptSchema, type AnswerBatchEntry } from '../schemas/examSchemas.js'
import { buildAttemptQuestions, buildRetryQuestions, validateModuleSelection, type BuiltQuestion } from '../services/examBuilder.js'
import { getBank, type Bank } from '../services/bank.js'
import { scoreAttempt, scoreItem } from '../services/scoring.js'
import { requireAuth } from '../middleware/auth.js'
import { attemptLimiter } from '../middleware/rateLimit.js'
import { invalidateUserAttempts, summarizeAttempt } from '../services/attemptStats.js'

export const attemptRoutes = Router()
attemptRoutes.use('/attempts', requireAuth, attemptLimiter)

function nowMs() { return Date.now() }

const isClosed = (a: AttemptDoc) => a.status === 'completed' || a.status === 'expired'

// Answers still pending on the client when time runs out arrive with the final submit; this margin covers
// network latency and small clock drift without extending the exam in any meaningful way.
const SUBMIT_GRACE_MS = 60_000

const isPastDeadline = (a: AttemptDoc, graceMs = 0) => !!a.expires_at && nowMs() >= Number(a.expires_at) + graceMs

/**
 * Applies answer/flag changes in order (the last entry for a question wins) and returns how many items
 * actually changed, so an unchanged batch costs no write. Unknown questions are reported, not fatal.
 */
function applyEntries(attempt: AttemptDoc, entries: AnswerBatchEntry[], bank: Bank) {
  const items = new Map(attempt.items.map((i) => [i.question_id, i]))
  const ignored: string[] = []
  const changedIds = new Set<string>()
  const now = nowMs()
  for (const entry of entries) {
    const q = bank.questionBySlug.get(entry.questionId)
    const item = q ? items.get(q.id) : undefined
    if (!item) { ignored.push(entry.questionId); continue }
    const selected = entry.selectedOption !== undefined ? (entry.selectedOption ?? null) : (item.selected_option ?? null)
    const flagged = entry.isFlagged !== undefined ? entry.isFlagged : !!item.is_flagged
    if (selected === (item.selected_option ?? null) && flagged === !!item.is_flagged) continue
    item.selected_option = selected
    item.is_flagged = flagged
    item.updated_at = now
    changedIds.add(item.question_id)
  }
  return { changed: changedIds.size, ignored }
}

async function getAttemptRow(id: string) {
  const snap = await col(COL.attempts).doc(id).get()
  return snap.exists ? (snap.data() as AttemptDoc) : undefined
}

function ensureOwner(attempt: AttemptDoc | undefined, userId: number): attempt is AttemptDoc {
  return !!attempt && Number(attempt.user_id) === Number(userId)
}

async function maybeExpireAttempt(attempt: AttemptDoc | undefined) {
  if (!attempt) return attempt
  if ((attempt.status === 'in_progress' || attempt.status === 'paused') && isPastDeadline(attempt)) {
    return finalizeAttempt(attempt.id, 'expired')
  }
  return attempt
}

async function buildAttemptResponse(attempt: AttemptDoc, options: { includeReport?: boolean }) {
  const bank = await getBank()
  const items = [...attempt.items].sort((a, b) => a.position - b.position).filter((i) => bank.questions.has(i.question_id))

  const questions = items.map((item) => {
    const q = bank.questions.get(item.question_id)!
    const area = bank.areaBySlug.get(q.area_slug)!
    const sub = area.subareas.find((s) => s.slug === q.subarea_slug)
    const passage = q.passage_id ? bank.passages.get(q.passage_id) : undefined
    // Only id and text: correctness and explanations never leave the server while the attempt is open
    const ordered = item.option_order.map((label) => ({ id: label, text: q.options.find((o) => o.label === label)?.text ?? '' }))
    return {
      id: q.slug,
      areaId: area.slug,
      areaName: area.name,
      areaKind: area.kind,
      subject: area.name,
      topic: q.topic || sub?.name || '',
      passageId: passage?.slug ?? undefined,
      passageText: passage?.text ?? undefined,
      passageTitle: passage?.title ?? undefined,
      prompt: q.prompt,
      options: ordered,
      imageUrl: q.image_url ?? undefined,
    }
  })

  const answers: Record<string, OptionLabel | null> = {}
  const flagged: Record<string, boolean> = {}
  for (const item of items) {
    const slug = bank.questions.get(item.question_id)!.slug
    answers[slug] = item.selected_option ?? null
    flagged[slug] = !!item.is_flagged
  }

  const response: any = {
    attempt: {
      id: attempt.id,
      userId: attempt.user_id,
      folio: attempt.folio,
      mode: attempt.mode,
      status: attempt.status,
      selectedModuleSlugs: attempt.selected_module_slugs ?? [],
      includeEnglish: !!attempt.include_english,
      durationSeconds: attempt.duration_seconds,
      startedAt: attempt.started_at,
      expiresAt: attempt.expires_at,
      submittedAt: attempt.submitted_at,
      rawScore: attempt.raw_score,
      maxEvaluableScore: attempt.max_evaluable_score,
      estimatedIndex: attempt.estimated_index,
      englishScore: attempt.english_score,
      englishTotal: attempt.english_total,
      englishLevel: attempt.english_level,
    },
    questions,
    answers,
    flagged,
  }

  if (options.includeReport && isClosed(attempt)) {
    response.report = scoreAttempt(attempt, bank)
  }
  return response
}

// Transaction so two concurrent submits/expirations of the same attempt score it only once.
// `pending` are the client's last unsaved answers: applied before scoring, in the same single write.
async function finalizeAttempt(attemptId: string, status: 'completed' | 'expired', pending?: AnswerBatchEntry[]) {
  const bank = await getBank()
  return db.runTransaction(async (tx) => {
    const ref = col(COL.attempts).doc(attemptId)
    const snap = await tx.get(ref)
    if (!snap.exists) throw new Error('Intento no encontrado')
    const attempt = snap.data() as AttemptDoc
    if (isClosed(attempt)) return attempt
    if (pending?.length && !isPastDeadline(attempt, SUBMIT_GRACE_MS)) applyEntries(attempt, pending, bank)
    const result = scoreAttempt(attempt, bank)
    const patch = {
      status,
      submitted_at: nowMs(),
      raw_score: result.totalCorrect,
      max_evaluable_score: result.totalEvaluable,
      estimated_index: result.estimatedIndex,
      english_score: result.englishDiagnostic?.correct ?? null,
      english_total: result.englishDiagnostic?.total ?? null,
      english_level: result.englishLevel,
    }
    // Light summary for teacher dashboards, so they never need to re-score attempts
    const summary = summarizeAttempt({ ...attempt, ...patch } as AttemptDoc, bank)
    tx.update(ref, { ...patch, items: attempt.items, summary })
    return { ...attempt, ...patch, summary } as AttemptDoc
  }).then((closed) => {
    if (closed.user_id !== null) invalidateUserAttempts(closed.user_id)
    return closed
  })
}

async function computeMetrics(attempts: AttemptDoc[]) {
  const bank = await getBank()
  const completed = attempts.filter(isClosed)
  const totalCompleted = completed.length
  const scored = completed.filter((a) => typeof a.estimated_index === 'number')
  const averageIndex = scored.length ? Math.round(scored.reduce((s, a) => s + Number(a.estimated_index), 0) / scored.length) : null
  const bestIndex = scored.length ? Math.max(...scored.map((a) => Number(a.estimated_index))) : null

  // accuracy by area/subarea across completed attempts (diagnostic English excluded)
  const groups = new Map<string, { area_slug: string; area_name: string; area_kind: string; subarea_name: string; correct: number; total: number }>()
  for (const a of completed) {
    for (const item of a.items) {
      const q = bank.questions.get(item.question_id)
      const area = q ? bank.areaBySlug.get(q.area_slug) : undefined
      if (!q || !area || area.is_diagnostic) continue
      const subName = area.subareas.find((s) => s.slug === q.subarea_slug)?.name ?? ''
      const key = `${area.slug}|${subName}`
      const g = groups.get(key) ?? { area_slug: area.slug, area_name: area.name, area_kind: area.kind, subarea_name: subName, correct: 0, total: 0 }
      g.total += 1
      if (scoreItem(q, item.selected_option).isCorrect) g.correct += 1
      groups.set(key, g)
    }
  }

  const byAreaMap = new Map<string, any>()
  const accuracyBySubarea: any[] = []
  for (const r of groups.values()) {
    const percent = r.total ? (r.correct / r.total) * 100 : 0
    accuracyBySubarea.push({ areaSlug: r.area_slug, areaName: r.area_name, subareaName: r.subarea_name, correct: r.correct, total: r.total, percent })
    const prev = byAreaMap.get(r.area_slug) || { areaSlug: r.area_slug, areaName: r.area_name, kind: r.area_kind, correct: 0, total: 0 }
    prev.correct += r.correct; prev.total += r.total; byAreaMap.set(r.area_slug, prev)
  }
  const accuracyByArea = [...byAreaMap.values()].map((a) => ({ ...a, percent: a.total ? (a.correct / a.total) * 100 : 0 }))

  return { totalCompleted, averageIndex, bestIndex, accuracyByArea, accuracyBySubarea }
}

attemptRoutes.get('/attempts', async (req, res) => {
  const userId = req.user!.id
  // Single-field query (no composite index needed); sorted in memory
  const snap = await col(COL.attempts).where('user_id', '==', userId).get()
  const all = snap.docs.map((d) => d.data() as AttemptDoc).sort((a, b) => b.started_at - a.started_at)
  const attempts = all.slice(0, 200).map((a) => ({
    id: a.id, folio: a.folio, mode: a.mode, status: a.status,
    selectedModuleSlugs: a.selected_module_slugs ?? [],
    includeEnglish: !!a.include_english,
    startedAt: a.started_at, expiresAt: a.expires_at, submittedAt: a.submitted_at,
    rawScore: a.raw_score, maxEvaluableScore: a.max_evaluable_score, estimatedIndex: a.estimated_index,
    englishScore: a.english_score, englishTotal: a.english_total, englishLevel: a.english_level,
  }))
  res.json({ attempts, metrics: await computeMetrics(all) })
})

attemptRoutes.post('/attempts', async (req, res) => {
  const parsed = createAttemptSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const input = parsed.data
  const user = req.user!

  let questions: BuiltQuestion[]
  let warnings: string[] = []
  let coverage: any[] = []
  let selectedModuleSlugs = input.selectedModuleSlugs
  let includeEnglish = input.includeEnglish
  const mode = input.mode

  if (input.mode === 'retry_wrong') {
    if (!input.sourceAttemptId) return res.status(400).json({ error: 'sourceAttemptId es requerido para retry_wrong' })
    const source = await getAttemptRow(input.sourceAttemptId)
    if (!ensureOwner(source, user.id)) return res.status(404).json({ error: 'Intento origen no encontrado' })
    const checkedSource = (await maybeExpireAttempt(source))!
    if (!isClosed(checkedSource)) {
      return res.status(409).json({ error: 'Solo puedes reintentar las incorrectas de un intento finalizado.' })
    }
    const built = await buildRetryQuestions(checkedSource)
    questions = built.questions
    warnings = built.warnings
    coverage = built.coverage
    selectedModuleSlugs = built.sourceModules
    includeEnglish = built.includeEnglish
  } else {
    const validation = await validateModuleSelection(input.mode, selectedModuleSlugs)
    if (!validation.ok) return res.status(400).json({ error: validation.message })
    selectedModuleSlugs = validation.normalized
    const built = await buildAttemptQuestions({ mode: input.mode, selectedModuleSlugs, includeEnglish })
    questions = built.questions
    warnings = built.warnings
    coverage = built.coverage
  }

  if (!questions || questions.length === 0) {
    return res.status(400).json({ error: 'No hay reactivos disponibles para la configuración seleccionada.', warnings, coverage })
  }

  const id = randomUUID()
  const startedAt = nowMs()
  const durationSeconds = input.mode === 'full' ? 270 * 60 : (input.durationSeconds ?? null)
  const expiresAt = durationSeconds ? startedAt + durationSeconds * 1000 : null
  // The session already carries the user's folio (no extra read)
  const folio = user.folio || input.folio || 'EXA-LOCAL'

  const attempt: AttemptDoc = {
    id, user_id: user.id, folio, mode, selected_module_slugs: selectedModuleSlugs, include_english: includeEnglish,
    status: 'in_progress', duration_seconds: durationSeconds, started_at: startedAt, expires_at: expiresAt, submitted_at: null,
    raw_score: null, max_evaluable_score: null, estimated_index: null, english_score: null, english_total: null, english_level: null,
    config_json: input.config ?? {},
    items: questions.map((q, idx) => ({
      question_id: q.questionId, position: idx + 1, option_order: q.optionOrder, selected_option: null, is_flagged: false, updated_at: startedAt,
    })),
  }
  await col(COL.attempts).doc(id).set(attempt)
  invalidateUserAttempts(user.id)

  const response = await buildAttemptResponse(attempt, { includeReport: false })
  res.status(201).json({ ...response, warnings, coverage })
})

attemptRoutes.get('/attempts/:id', async (req, res) => {
  const attempt = await maybeExpireAttempt(await getAttemptRow(req.params.id))
  if (!ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  res.json(await buildAttemptResponse(attempt, { includeReport: isClosed(attempt) }))
})

attemptRoutes.patch('/attempts/:id/answers/:questionId', async (req, res) => {
  const attempt = await maybeExpireAttempt(await getAttemptRow(req.params.id))
  if (!ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  if (isClosed(attempt)) {
    return res.status(409).json({ error: 'El intento ya está cerrado o expirado.' })
  }
  const parsed = saveAnswerSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })

  const q = (await getBank()).questionBySlug.get(req.params.questionId)
  if (!q) return res.status(404).json({ error: 'Pregunta no encontrada' })

  // Idempotent update inside a transaction: re-reads the attempt so a concurrent submit is never overwritten
  const result = await db.runTransaction(async (tx) => {
    const ref = col(COL.attempts).doc(attempt.id)
    const snap = await tx.get(ref)
    const current = snap.data() as AttemptDoc | undefined
    if (!current || isClosed(current)) return { closed: true as const }
    const item = current.items.find((i) => i.question_id === q.id)
    if (!item) return { missing: true as const }
    item.selected_option = parsed.data.selectedOption !== undefined ? (parsed.data.selectedOption ?? null) : item.selected_option
    item.is_flagged = parsed.data.isFlagged !== undefined ? parsed.data.isFlagged : !!item.is_flagged
    item.updated_at = nowMs()
    tx.update(ref, { items: current.items })
    return { item }
  })
  if ('closed' in result) return res.status(409).json({ error: 'El intento ya está cerrado o expirado.' })
  if ('missing' in result) return res.status(404).json({ error: 'La pregunta no pertenece a este intento' })

  res.json({ ok: true, questionId: req.params.questionId, selectedOption: result.item.selected_option, isFlagged: !!result.item.is_flagged })
})

/*
 * Batched autosave: the client queues answer/flag changes and sends them together (every ~25 s, on section
 * changes, before finishing, when the tab is hidden). One transaction = 1 read + at most 1 write, instead of
 * 2 reads + 1 write per click with the single-answer endpoint above (kept for compatibility).
 */
attemptRoutes.put('/attempts/:id/answers/batch', async (req, res) => {
  const parsed = saveAnswersBatchSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const bank = await getBank()
  const userId = req.user!.id
  const result = await db.runTransaction(async (tx) => {
    const ref = col(COL.attempts).doc(req.params.id)
    const snap = await tx.get(ref)
    const current = snap.exists ? (snap.data() as AttemptDoc) : undefined
    if (!ensureOwner(current, userId)) return { notFound: true as const }
    if (isClosed(current)) return { closed: true as const }
    if (isPastDeadline(current)) return { expired: true as const }
    const applied = applyEntries(current, parsed.data.answers, bank)
    if (applied.changed > 0) tx.update(ref, { items: current.items })
    return applied
  })
  if ('notFound' in result) return res.status(404).json({ error: 'Intento no encontrado' })
  if ('expired' in result) await finalizeAttempt(req.params.id, 'expired')
  if ('closed' in result || 'expired' in result) return res.status(409).json({ error: 'El intento ya está cerrado o expirado.' })
  res.json({ ok: true, saved: parsed.data.answers.length - result.ignored.length, changed: result.changed, ignored: result.ignored })
})

attemptRoutes.post('/attempts/:id/submit', async (req, res) => {
  const parsed = submitAttemptSchema.safeParse(req.body ?? {})
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const attempt = await getAttemptRow(req.params.id)
  if (!ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  const closed = isClosed(attempt)
    ? attempt
    : await finalizeAttempt(attempt.id, isPastDeadline(attempt) ? 'expired' : 'completed', parsed.data.answers)
  const response = await buildAttemptResponse(closed, { includeReport: true })
  res.json({ ok: true, ...response })
})
