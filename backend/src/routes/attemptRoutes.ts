import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { sqlite } from '../db/index.js'
import { createAttemptSchema, saveAnswerSchema } from '../schemas/examSchemas.js'
import { buildAttemptQuestions, buildRetryQuestions, validateModuleSelection } from '../services/examBuilder.js'
import { scoreAttempt } from '../services/scoring.js'
import { requireAuth } from '../middleware/auth.js'
import { attemptLimiter } from '../middleware/rateLimit.js'

export const attemptRoutes = Router()
attemptRoutes.use('/attempts', requireAuth, attemptLimiter)

function nowMs() { return Date.now() }

function getAttemptRow(id: string) {
  return sqlite.prepare(`SELECT * FROM exam_attempts WHERE id = ?`).get(id) as any
}

function ensureOwner(attempt: any, userId: number) {
  return attempt && Number(attempt.user_id) === Number(userId)
}

function maybeExpireAttempt(attempt: any) {
  if (!attempt) return attempt
  if ((attempt.status === 'in_progress' || attempt.status === 'paused') && attempt.expires_at && nowMs() >= Number(attempt.expires_at)) {
    finalizeAttempt(attempt.id, 'expired')
    return getAttemptRow(attempt.id)
  }
  return attempt
}

function buildAttemptResponse(attempt: any, options: { includeReport?: boolean }) {
  const rows = sqlite.prepare(`
    SELECT aq.position, aq.selected_option, aq.is_flagged, aq.option_order,
           q.slug, q.topic, q.prompt, q.image_url,
           a.slug as area_slug, a.name as area_name, a.kind as area_kind,
           s.name as subarea_name,
           p.slug as passage_slug, p.title as passage_title, p.text as passage_text
    FROM attempt_questions aq
    JOIN questions q ON q.id = aq.question_id
    JOIN areas a ON a.id = q.area_id
    JOIN subareas s ON s.id = q.subarea_id
    LEFT JOIN passages p ON p.id = q.passage_id
    WHERE aq.attempt_id = ?
    ORDER BY aq.position
  `).all(attempt.id) as any[]

  const optsStmt = sqlite.prepare(`SELECT label, text FROM question_options WHERE question_id = (SELECT id FROM questions WHERE slug = ?) ORDER BY label`)
  const questions = rows.map((r) => {
    const opts = optsStmt.all(r.slug) as any[]
    const order = JSON.parse(r.option_order) as ('A' | 'B' | 'C')[]
    const ordered = order.map((label) => {
      const o = opts.find((x) => x.label === label)
      return { id: label, text: o?.text ?? '' }
    })
    return {
      id: r.slug,
      areaId: r.area_slug,
      areaName: r.area_name,
      areaKind: r.area_kind,
      subject: r.area_name,
      topic: r.topic || r.subarea_name,
      passageId: r.passage_slug ?? undefined,
      passageText: r.passage_text ?? undefined,
      passageTitle: r.passage_title ?? undefined,
      prompt: r.prompt,
      options: ordered,
      imageUrl: r.image_url ?? undefined,
    }
  })

  const answers: Record<string, 'A' | 'B' | 'C' | null> = {}
  const flagged: Record<string, boolean> = {}
  for (const r of rows) {
    answers[r.slug] = (r.selected_option ?? null) as any
    flagged[r.slug] = !!r.is_flagged
  }

  const response: any = {
    attempt: {
      id: attempt.id,
      userId: attempt.user_id,
      folio: attempt.folio,
      mode: attempt.mode,
      status: attempt.status,
      selectedModuleSlugs: JSON.parse(attempt.selected_module_slugs || '[]'),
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

  if (options.includeReport && (attempt.status === 'completed' || attempt.status === 'expired')) {
    response.report = scoreAttempt(attempt.id)
  }
  return response
}

function finalizeAttempt(attemptId: string, status: 'completed' | 'expired') {
  const attempt = getAttemptRow(attemptId)
  if (!attempt) throw new Error('Intento no encontrado')
  if (attempt.status === 'completed' || attempt.status === 'expired') return getAttemptRow(attemptId)
  const result = scoreAttempt(attemptId)
  sqlite.prepare(`
    UPDATE exam_attempts
    SET status = ?, submitted_at = ?, raw_score = ?, max_evaluable_score = ?, estimated_index = ?, english_score = ?, english_total = ?, english_level = ?
    WHERE id = ?
  `).run(
    status,
    nowMs(),
    result.totalCorrect,
    result.totalEvaluable,
    result.estimatedIndex,
    result.englishDiagnostic?.correct ?? null,
    result.englishDiagnostic?.total ?? null,
    result.englishLevel,
    attemptId,
  )
  return getAttemptRow(attemptId)
}

function computeMetrics(userId: number) {
  const attempts = sqlite.prepare(`SELECT * FROM exam_attempts WHERE user_id = ? ORDER BY started_at DESC`).all(userId) as any[]
  const completed = attempts.filter((a) => a.status === 'completed' || a.status === 'expired')
  const totalCompleted = completed.length
  const scored = completed.filter((a) => typeof a.estimated_index === 'number')
  const averageIndex = scored.length ? Math.round(scored.reduce((s, a) => s + Number(a.estimated_index), 0) / scored.length) : null
  const bestIndex = scored.length ? Math.max(...scored.map((a) => Number(a.estimated_index))) : null

  // accuracy by area/subarea across completed attempts
  const rows = sqlite.prepare(`
    SELECT a.slug as area_slug, a.name as area_name, a.kind as area_kind, s.name as subarea_name,
           SUM(CASE WHEN qo.is_correct = 1 AND aq.selected_option = qo.label THEN 1 ELSE 0 END) as correct,
           COUNT(*) as total
    FROM attempt_questions aq
    JOIN exam_attempts ea ON ea.id = aq.attempt_id
    JOIN questions q ON q.id = aq.question_id
    JOIN areas a ON a.id = q.area_id
    JOIN subareas s ON s.id = q.subarea_id
    LEFT JOIN question_options qo ON qo.question_id = q.id AND qo.is_correct = 1
    WHERE ea.user_id = ? AND (ea.status = 'completed' OR ea.status = 'expired') AND a.is_diagnostic = 0
    GROUP BY a.slug, a.name, a.kind, s.name
  `).all(userId) as any[]

  const byAreaMap = new Map<string, any>()
  const accuracyBySubarea: any[] = []
  for (const r of rows) {
    const total = Number(r.total) || 0
    const correct = Number(r.correct) || 0
    const percent = total ? (correct / total) * 100 : 0
    accuracyBySubarea.push({ areaSlug: r.area_slug, areaName: r.area_name, subareaName: r.subarea_name, correct, total, percent })
    const prev = byAreaMap.get(r.area_slug) || { areaSlug: r.area_slug, areaName: r.area_name, kind: r.area_kind, correct: 0, total: 0 }
    prev.correct += correct; prev.total += total; byAreaMap.set(r.area_slug, prev)
  }
  const accuracyByArea = [...byAreaMap.values()].map((a) => ({ ...a, percent: a.total ? (a.correct / a.total) * 100 : 0 }))

  return { totalCompleted, averageIndex, bestIndex, accuracyByArea, accuracyBySubarea }
}

attemptRoutes.get('/attempts', (req, res) => {
  const userId = req.user!.id
  const rows = sqlite.prepare(`SELECT * FROM exam_attempts WHERE user_id = ? ORDER BY started_at DESC LIMIT 200`).all(userId) as any[]
  const attempts = rows.map((a) => ({
    id: a.id, folio: a.folio, mode: a.mode, status: a.status,
    selectedModuleSlugs: JSON.parse(a.selected_module_slugs || '[]'),
    includeEnglish: !!a.include_english,
    startedAt: a.started_at, expiresAt: a.expires_at, submittedAt: a.submitted_at,
    rawScore: a.raw_score, maxEvaluableScore: a.max_evaluable_score, estimatedIndex: a.estimated_index,
    englishScore: a.english_score, englishTotal: a.english_total, englishLevel: a.english_level,
  }))
  res.json({ attempts, metrics: computeMetrics(userId) })
})

attemptRoutes.post('/attempts', (req, res) => {
  const parsed = createAttemptSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const input = parsed.data
  const user = req.user!
  const userRow = sqlite.prepare(`SELECT folio FROM users WHERE id = ?`).get(user.id) as any

  let questions
  let warnings: string[] = []
  let coverage: any[] = []
  let selectedModuleSlugs = input.selectedModuleSlugs
  let includeEnglish = input.includeEnglish
  let mode = input.mode

  if (input.mode === 'retry_wrong') {
    if (!input.sourceAttemptId) return res.status(400).json({ error: 'sourceAttemptId es requerido para retry_wrong' })
    const source = getAttemptRow(input.sourceAttemptId)
    if (!source || !ensureOwner(source, user.id)) return res.status(404).json({ error: 'Intento origen no encontrado' })
    const checkedSource = maybeExpireAttempt(source)
    if (checkedSource.status !== 'completed' && checkedSource.status !== 'expired') {
      return res.status(409).json({ error: 'Solo puedes reintentar las incorrectas de un intento finalizado.' })
    }
    try {
      const built = buildRetryQuestions(input.sourceAttemptId)
      questions = built.questions
      warnings = built.warnings
      coverage = built.coverage
      selectedModuleSlugs = built.sourceModules
      includeEnglish = built.includeEnglish
    } catch (e: any) {
      return res.status(404).json({ error: e?.message || 'Intento origen no encontrado' })
    }
  } else {
    const validation = validateModuleSelection(input.mode, selectedModuleSlugs)
    if (!validation.ok) return res.status(400).json({ error: validation.message })
    selectedModuleSlugs = validation.normalized
    const built = buildAttemptQuestions({ mode: input.mode, selectedModuleSlugs, includeEnglish })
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
  const folio = userRow?.folio || input.folio || 'EXA-LOCAL'

  const tx = sqlite.transaction(() => {
    sqlite.prepare(`
      INSERT INTO exam_attempts (id, user_id, folio, mode, selected_module_slugs, include_english, status, duration_seconds, started_at, expires_at, config_json)
      VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?)
    `).run(id, user.id, folio, mode, JSON.stringify(selectedModuleSlugs), includeEnglish ? 1 : 0, durationSeconds, startedAt, expiresAt, JSON.stringify(input.config ?? {}))

    const insertAQ = sqlite.prepare(`INSERT INTO attempt_questions (attempt_id, question_id, position, option_order, selected_option, is_flagged, updated_at) VALUES (?, ?, ?, ?, NULL, 0, ?)`)
    questions.forEach((q, idx) => {
      insertAQ.run(id, q.questionId, idx + 1, JSON.stringify(q.optionOrder), startedAt)
    })
  })
  tx()

  const attempt = getAttemptRow(id)
  const response = buildAttemptResponse(attempt, { includeReport: false })
  res.status(201).json({ ...response, warnings, coverage })
})

attemptRoutes.get('/attempts/:id', (req, res) => {
  const attempt = maybeExpireAttempt(getAttemptRow(req.params.id))
  if (!attempt || !ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  const includeReport = attempt.status === 'completed' || attempt.status === 'expired'
  res.json(buildAttemptResponse(attempt, { includeReport }))
})

attemptRoutes.patch('/attempts/:id/answers/:questionId', (req, res) => {
  const attempt = maybeExpireAttempt(getAttemptRow(req.params.id))
  if (!attempt || !ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  if (attempt.status === 'completed' || attempt.status === 'expired') {
    return res.status(409).json({ error: 'El intento ya está cerrado o expirado.' })
  }
  const parsed = saveAnswerSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })

  const q = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(req.params.questionId) as any
  if (!q) return res.status(404).json({ error: 'Pregunta no encontrada' })
  const aq = sqlite.prepare(`SELECT * FROM attempt_questions WHERE attempt_id = ? AND question_id = ?`).get(attempt.id, q.id) as any
  if (!aq) return res.status(404).json({ error: 'La pregunta no pertenece a este intento' })

  const nextSelected = parsed.data.selectedOption !== undefined ? parsed.data.selectedOption : aq.selected_option
  const nextFlagged = parsed.data.isFlagged !== undefined ? (parsed.data.isFlagged ? 1 : 0) : aq.is_flagged
  // Idempotent UPSERT-style update
  sqlite.prepare(`UPDATE attempt_questions SET selected_option = ?, is_flagged = ?, updated_at = ? WHERE attempt_id = ? AND question_id = ?`)
    .run(nextSelected, nextFlagged, nowMs(), attempt.id, q.id)

  res.json({ ok: true, questionId: req.params.questionId, selectedOption: nextSelected, isFlagged: !!nextFlagged })
})

attemptRoutes.post('/attempts/:id/submit', (req, res) => {
  const attempt = maybeExpireAttempt(getAttemptRow(req.params.id))
  if (!attempt || !ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  const closed = attempt.status === 'completed' || attempt.status === 'expired'
    ? attempt
    : finalizeAttempt(attempt.id, 'completed')
  const response = buildAttemptResponse(closed, { includeReport: true })
  res.json({ ok: true, ...response })
})
