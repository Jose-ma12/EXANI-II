import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { COL, col, type AttemptDoc, type OptionLabel } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { createAttemptSchema, saveAnswersBatchSchema, submitAttemptSchema } from '../schemas/examSchemas.js'
import { buildAttemptQuestions, buildRetryQuestions, validateModuleSelection, type BuiltQuestion } from '../services/examBuilder.js'
import { getBank } from '../services/bank.js'
import { scoreAttempt } from '../services/scoring.js'
import { contentResolver, getAttemptSnapshot, snapshotRef } from '../services/attemptSnapshot.js'
import { requireAuth } from '../middleware/auth.js'
import { attemptLimiter } from '../middleware/rateLimit.js'
import { invalidateUserAttempts } from '../services/attemptStats.js'
import { checkAssignmentForAttempt } from '../services/classrooms.js'
import { computeMetrics } from '../services/userStats.js'
import {
  applyEntries, expireOverdueAttempts, finalizeAttempt, isClosed, isPastDeadline, nowMs, SUBMIT_GRACE_MS,
} from '../services/attemptFinalize.js'
import { isValidDocId } from '../utils/params.js'

// Re-exported for the tests that move deadlines around it
export { SUBMIT_GRACE_MS }

export const attemptRoutes = Router()
attemptRoutes.use('/attempts', requireAuth, attemptLimiter)
// An id that is not a document id is simply not found (see isValidDocId)
attemptRoutes.param('id', (_req, res, next, id) => (isValidDocId(id) ? next() : res.status(404).json({ error: 'Intento no encontrado' })))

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
  // A closed attempt shows what the student saw (its snapshot); an open one never reads or sends it
  const snapshot = isClosed(attempt) ? await getAttemptSnapshot(attempt.id) : null
  const contentOf = contentResolver(bank, snapshot)
  const items = [...attempt.items].sort((a, b) => a.position - b.position)
    .map((item) => ({ item, c: contentOf(item) }))
    .filter((x): x is { item: AttemptDoc['items'][number]; c: NonNullable<typeof x.c> } => !!x.c)

  const questions = items.map(({ item, c }) => {
    // Only id and text: correctness and explanations never leave the server while the attempt is open
    const ordered = item.option_order.map((label) => ({ id: label, text: c.options.find((o) => o.label === label)?.text ?? '' }))
    return {
      id: c.slug,
      areaId: c.areaSlug,
      areaName: c.areaName,
      areaKind: c.areaKind,
      subject: c.areaName,
      topic: c.topic,
      passageId: c.passage?.slug ?? undefined,
      passageText: c.passage?.text ?? undefined,
      passageTitle: c.passage?.title ?? undefined,
      prompt: c.prompt,
      options: ordered,
      imageUrl: c.imageUrl,
    }
  })

  const answers: Record<string, OptionLabel | null> = {}
  const flagged: Record<string, boolean> = {}
  for (const { item, c } of items) {
    answers[c.slug] = item.selected_option ?? null
    flagged[c.slug] = !!item.is_flagged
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
    // The client measures expiresAt against this clock, not the device's (which may be wrong)
    serverNow: nowMs(),
  }

  if (options.includeReport && isClosed(attempt)) {
    response.report = scoreAttempt(attempt, bank, snapshot)
  }
  return response
}

// Questions of the last attempts come last when building a new one (unseen first, then the oldest seen)
const SEEN_WINDOW = 10

/** Questions in the user's last 10 attempts, weighted by how recently (one bounded query). */
async function recentlySeenQuestions(userId: number): Promise<Map<string, number>> {
  let docs: FirebaseFirestore.QueryDocumentSnapshot[]
  try {
    docs = (await col(COL.attempts).where('user_id', '==', userId).orderBy('started_at', 'desc').limit(SEEN_WINDOW).select('items').get()).docs
  } catch (err) {
    // Without the composite index there is no priority, rather than reading every attempt
    if (!isMissingIndex(err)) throw err
    return new Map()
  }
  const seen = new Map<string, number>()
  docs.forEach((d, i) => {
    for (const item of (d.get('items') ?? []) as { question_id: string }[]) if (!seen.has(item.question_id)) seen.set(item.question_id, SEEN_WINDOW - i)
  })
  return seen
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
    if (!isValidDocId(cursorId)) return res.status(400).json({ error: 'Cursor de historial inválido.' })
    cursor = await col(COL.attempts).doc(cursorId).get()
    if (!cursor.exists || Number(cursor.get('user_id')) !== Number(userId)) return res.status(400).json({ error: 'Cursor de historial inválido.' })
  }
  // Open attempts whose time (and grace period) ran out are closed now, before the metrics are read
  const listed = await historyPage(userId, cursor)
  const expired = await expireOverdueAttempts(listed)
  const rows = listed.map((r) => (expired.has(r.id) ? { ...r, ...expired.get(r.id)!, id: r.id } : r))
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
  let warnings: string[]
  let coverage: any[]
  let selectedModuleSlugs = input.selectedModuleSlugs
  const narrowsPractice = !!input.subareaSlugs?.length || !!input.questionLimit
  if (narrowsPractice && input.mode !== 'practice') {
    return res.status(400).json({ error: 'Las subáreas y el límite de reactivos solo aplican en práctica.' })
  }
  if (narrowsPractice && input.config?.assignmentId) {
    return res.status(400).json({ error: 'Una práctica asignada no se puede reducir por subárea ni por cantidad de reactivos.' })
  }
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
    const bank = await getBank()
    for (const key of input.subareaSlugs ?? []) {
      const [areaSlug, subSlug] = key.split('/')
      const area = selectedModuleSlugs.includes(areaSlug!) ? bank.areaBySlug.get(areaSlug!) : undefined
      if (!area?.subareas.some((s) => s.slug === subSlug)) {
        return res.status(400).json({ error: `La subárea "${key}" no pertenece a las áreas elegidas.` })
      }
    }
    const built = await buildAttemptQuestions({
      mode: input.mode, selectedModuleSlugs, includeEnglish,
      subareaSlugs: input.subareaSlugs, questionLimit: input.questionLimit, seen: await recentlySeenQuestions(user.id),
    })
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

/*
 * Discards an attempt still in progress or paused (only its owner). A finished or expired one is part of the
 * history and the stats, so it is never deleted; one whose time and grace period ran out is closed instead.
 */
attemptRoutes.delete('/attempts/:id', async (req, res) => {
  const userId = req.user!.id
  const attempt = await getAttemptRow(req.params.id)
  if (!ensureOwner(attempt, userId)) return res.status(404).json({ error: 'Intento no encontrado' })
  const checked = (await maybeExpireAttempt(attempt))!
  if (isClosed(checked)) return res.status(409).json({ error: 'Solo se pueden descartar intentos en curso o en pausa.' })
  // An open attempt has no snapshot; deleting it anyway leaves nothing behind if one was ever written
  const batch = db.batch()
  batch.delete(col(COL.attempts).doc(checked.id))
  batch.delete(snapshotRef(checked.id))
  await batch.commit()
  invalidateUserAttempts(userId)
  res.json({ ok: true, id: checked.id })
})
