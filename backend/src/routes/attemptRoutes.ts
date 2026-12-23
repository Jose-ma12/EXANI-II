import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { COL, col, type AttemptDoc, type AttemptSummary, type OptionLabel } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { createAttemptSchema, saveAnswersBatchSchema, submitAttemptSchema, type AnswerBatchEntry } from '../schemas/examSchemas.js'
import { buildAttemptQuestions, buildRetryQuestions, validateModuleSelection, type BuiltQuestion } from '../services/examBuilder.js'
import { getBank, type Bank } from '../services/bank.js'
import { freezeItemResults, scoreAttempt } from '../services/scoring.js'
import { requireAuth } from '../middleware/auth.js'
import { attemptLimiter } from '../middleware/rateLimit.js'
import { invalidateUserAttempts, summarizeAttempt } from '../services/attemptStats.js'
import { checkAssignmentForAttempt } from '../services/classrooms.js'

export const attemptRoutes = Router()
attemptRoutes.use('/attempts', requireAuth, attemptLimiter)

function nowMs() { return Date.now() }

const isClosed = (a: Pick<AttemptDoc, 'status'>) => a.status === 'completed' || a.status === 'expired'

/*
 * Answers still pending on the client when time runs out arrive with the final submit (or a last batched
 * save). The client stops accepting answers at the deadline, so this margin only gives a failed submit
 * time to be retried (every 15 s and on reconnect): during it no route closes the attempt without those
 * answers. After it, the attempt is closed with what the server already has.
 */
export const SUBMIT_GRACE_MS = 10 * 60_000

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

/** Closes an attempt left open only once the grace period is over, so pending answers can still arrive. */
async function maybeExpireAttempt(attempt: AttemptDoc | undefined) {
  if (!attempt) return attempt
  if ((attempt.status === 'in_progress' || attempt.status === 'paused') && isPastDeadline(attempt, SUBMIT_GRACE_MS)) {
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
    // Correct option and result are stored per item, so later bank edits never change this attempt
    freezeItemResults(attempt, bank)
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

// Fields read for the history metrics: never the per-question items, except for attempts without a summary
const METRIC_FIELDS = ['status', 'estimated_index', 'english_level', 'started_at', 'submitted_at', 'summary'] as const
type MetricRow = Pick<AttemptDoc, (typeof METRIC_FIELDS)[number]> & { id: string }

interface AccuracyRow { areaSlug: string; areaName: string; correct: number; total: number; percent: number }

/** Metrics over every attempt of the user (not only the current page). */
async function computeMetrics(userId: number) {
  const bank = await getBank()
  const snap = await col(COL.attempts).where('user_id', '==', userId).select(...METRIC_FIELDS).get()
  const completed = snap.docs.map((d) => ({ ...(d.data() as Omit<MetricRow, 'id'>), id: d.id })).filter(isClosed)
  const totalCompleted = completed.length
  const scored = completed.filter((a) => typeof a.estimated_index === 'number')
  const averageIndex = scored.length ? Math.round(scored.reduce((s, a) => s + Number(a.estimated_index), 0) / scored.length) : null
  const bestIndex = scored.length ? Math.max(...scored.map((a) => Number(a.estimated_index))) : null
  const lastEnglish = completed
    .filter((a) => a.english_level)
    .sort((a, b) => (Number(b.submitted_at ?? b.started_at)) - (Number(a.submitted_at ?? a.started_at)))[0]
  const lastEnglishLevel = lastEnglish?.english_level ?? null

  // Attempts finalized before summaries existed are read whole (once) and summarized from their items
  const legacy = completed.filter((a) => !a.summary)
  const legacySummaries = new Map<string, AttemptSummary>()
  for (let i = 0; i < legacy.length; i += 100) {
    const docs = await db.getAll(...legacy.slice(i, i + 100).map((a) => col(COL.attempts).doc(a.id)))
    for (const d of docs) if (d.exists) legacySummaries.set(d.id, summarizeAttempt(d.data() as AttemptDoc, bank))
  }

  // Accuracy by area/subarea across completed attempts (diagnostic English excluded)
  const groups = new Map<string, AccuracyRow & { kind: string; subareaName: string }>()
  for (const a of completed) {
    const summary = a.summary ?? legacySummaries.get(a.id)
    for (const s of summary?.bySubarea ?? []) {
      const area = bank.areaBySlug.get(s.areaSlug)
      if (area?.is_diagnostic) continue
      const subareaName = area?.subareas.find((x) => x.slug === s.subareaSlug)?.name ?? s.subareaName
      const key = `${s.areaSlug}|${subareaName}`
      const g = groups.get(key) ?? { areaSlug: s.areaSlug, areaName: area?.name ?? s.areaName, kind: area?.kind ?? 'modulo', subareaName, correct: 0, total: 0, percent: 0 }
      g.correct += s.correct
      g.total += s.total
      groups.set(key, g)
    }
  }

  const byAreaMap = new Map<string, AccuracyRow & { kind: string }>()
  const accuracyBySubarea: (AccuracyRow & { subareaName: string })[] = []
  for (const r of groups.values()) {
    const percent = r.total ? (r.correct / r.total) * 100 : 0
    accuracyBySubarea.push({ areaSlug: r.areaSlug, areaName: r.areaName, subareaName: r.subareaName, correct: r.correct, total: r.total, percent })
    const prev = byAreaMap.get(r.areaSlug) ?? { areaSlug: r.areaSlug, areaName: r.areaName, kind: r.kind, correct: 0, total: 0, percent: 0 }
    prev.correct += r.correct; prev.total += r.total; byAreaMap.set(r.areaSlug, prev)
  }
  const accuracyByArea = [...byAreaMap.values()].map((a) => ({ ...a, percent: a.total ? (a.correct / a.total) * 100 : 0 }))

  return { totalCompleted, averageIndex, bestIndex, lastEnglishLevel, accuracyByArea, accuracyBySubarea }
}

export const HISTORY_PAGE_SIZE = 20
const HISTORY_FIELDS = ['id', 'folio', 'mode', 'status', 'selected_module_slugs', 'include_english', 'started_at', 'expires_at',
  'submitted_at', 'raw_score', 'max_evaluable_score', 'estimated_index', 'english_score', 'english_total', 'english_level'] as const
type HistoryRow = Pick<AttemptDoc, (typeof HISTORY_FIELDS)[number]>

const isMissingIndex = (err: unknown) => (err as { code?: unknown } | null)?.code === 9 // FAILED_PRECONDITION

/**
 * One page of the user's attempts, newest first. Uses the (user_id, started_at desc) composite index; until
 * that index is published the page is cut from a single-field query sorted in memory, so history keeps working.
 */
async function historyPage(userId: number, cursor: FirebaseFirestore.DocumentSnapshot | null) {
  try {
    let query = col(COL.attempts).where('user_id', '==', userId).orderBy('started_at', 'desc').select(...HISTORY_FIELDS)
    if (cursor) query = query.startAfter(cursor)
    const snap = await query.limit(HISTORY_PAGE_SIZE + 1).get()
    return snap.docs.map((d) => ({ ...(d.data() as HistoryRow), id: d.id }))
  } catch (err) {
    if (!isMissingIndex(err)) throw err
    console.warn('[attempts] Falta el índice compuesto attempts(user_id, started_at desc); usando orden en memoria. Ver firestore.indexes.json.')
    const snap = await col(COL.attempts).where('user_id', '==', userId).select(...HISTORY_FIELDS).get()
    const rows = snap.docs.map((d) => ({ ...(d.data() as HistoryRow), id: d.id }))
      .sort((a, b) => (b.started_at - a.started_at) || b.id.localeCompare(a.id))
    const start = cursor ? rows.findIndex((r) => r.id === cursor.id) + 1 : 0
    return rows.slice(start, start + HISTORY_PAGE_SIZE + 1)
  }
}

attemptRoutes.get('/attempts', async (req, res) => {
  const userId = req.user!.id
  const cursorId = typeof req.query.cursor === 'string' && req.query.cursor ? req.query.cursor : null
  let cursor: FirebaseFirestore.DocumentSnapshot | null = null
  if (cursorId) {
    cursor = await col(COL.attempts).doc(cursorId).get()
    if (!cursor.exists || Number(cursor.get('user_id')) !== Number(userId)) return res.status(400).json({ error: 'Cursor de historial inválido.' })
  }
  const rows = await historyPage(userId, cursor)
  const page = rows.slice(0, HISTORY_PAGE_SIZE)
  const attempts = page.map((a) => ({
    id: a.id, folio: a.folio, mode: a.mode, status: a.status,
    selectedModuleSlugs: a.selected_module_slugs ?? [],
    includeEnglish: !!a.include_english,
    startedAt: a.started_at, expiresAt: a.expires_at, submittedAt: a.submitted_at,
    rawScore: a.raw_score, maxEvaluableScore: a.max_evaluable_score, estimatedIndex: a.estimated_index,
    englishScore: a.english_score, englishTotal: a.english_total, englishLevel: a.english_level,
  }))
  const nextCursor = rows.length > HISTORY_PAGE_SIZE ? page.at(-1)!.id : null
  // Metrics cover every attempt and only come with the first page; later pages just append rows
  res.json(cursorId ? { attempts, nextCursor } : { attempts, nextCursor, metrics: await computeMetrics(userId) })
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

  // A teacher assignment is only linked after the server checks it (membership and configuration)
  const assignmentId = input.config?.assignmentId
  if (assignmentId) {
    const check = await checkAssignmentForAttempt(assignmentId, user.id, { mode, selectedModuleSlugs, includeEnglish })
    if (!check.ok) return res.status(check.status).json({ error: check.message })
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

/*
 * Batched autosave, the only endpoint that saves answers: the client queues answer/flag changes and sends
 * them together (every ~25 s, on section changes, before finishing, when the tab is hidden).
 * One transaction = 1 read + at most 1 write.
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
    // Within the grace period these are the answers queued before the deadline: keep them for the submit
    if (isPastDeadline(current, SUBMIT_GRACE_MS)) return { expired: true as const }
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
