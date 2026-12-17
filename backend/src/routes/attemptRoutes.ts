import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { query, transaction } from '../db/index.js'
import { createAttemptSchema, saveAnswerSchema } from '../schemas/examSchemas.js'
import { buildAttemptQuestions, buildRetryQuestions, validateModuleSelection } from '../services/examBuilder.js'
import { scoreAttempt } from '../services/scoring.js'
import { requireAuth } from '../middleware/auth.js'
import { attemptLimiter } from '../middleware/rateLimit.js'

export const attemptRoutes = Router()
attemptRoutes.use('/attempts', requireAuth, attemptLimiter)

function nowMs() { return Date.now() }

function getAttemptRow(id: string) {
  return query.get(`SELECT * FROM exam_attempts WHERE id = ?`, [id])
}

function ensureOwner(attempt: any, userId: number) {
  return attempt && Number(attempt.user_id) === Number(userId)
}

async function maybeExpireAttempt(attempt: any) {
  if (!attempt) return attempt
  if ((attempt.status === 'in_progress' || attempt.status === 'paused') && attempt.expires_at && nowMs() >= Number(attempt.expires_at)) {
    return finalizeAttempt(attempt.id, 'expired')
  }
  return attempt
}

async function buildAttemptResponse(attempt: any, options: { includeReport?: boolean }) {
  const rows = await query.all(`
    SELECT aq.position, aq.question_id, aq.selected_option, aq.is_flagged, aq.option_order,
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
  `, [attempt.id])

  const allOpts = rows.length
    ? await query.all(`SELECT question_id, label, text FROM question_options WHERE question_id = ANY(?::int[]) ORDER BY label`, [rows.map((r) => r.question_id)])
    : []
  const questions = rows.map((r) => {
    const opts = allOpts.filter((o) => o.question_id === r.question_id)
    const order = r.option_order as ('A' | 'B' | 'C')[]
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

  if (options.includeReport && (attempt.status === 'completed' || attempt.status === 'expired')) {
    response.report = await scoreAttempt(attempt.id)
  }
  return response
}

// Row lock (FOR UPDATE) so two concurrent submits/expirations of the same attempt score it only once
function finalizeAttempt(attemptId: string, status: 'completed' | 'expired') {
  return transaction(async (tx) => {
    const attempt = await tx.get(`SELECT * FROM exam_attempts WHERE id = ? FOR UPDATE`, [attemptId])
    if (!attempt) throw new Error('Intento no encontrado')
    if (attempt.status === 'completed' || attempt.status === 'expired') return attempt
    const result = await scoreAttempt(attemptId, tx)
    return tx.get(`
      UPDATE exam_attempts
      SET status = ?, submitted_at = ?, raw_score = ?, max_evaluable_score = ?, estimated_index = ?, english_score = ?, english_total = ?, english_level = ?
      WHERE id = ?
      RETURNING *
    `, [
      status,
      nowMs(),
      result.totalCorrect,
      result.totalEvaluable,
      result.estimatedIndex,
      result.englishDiagnostic?.correct ?? null,
      result.englishDiagnostic?.total ?? null,
      result.englishLevel,
      attemptId,
    ])
  })
}

async function computeMetrics(userId: number) {
  const attempts = await query.all(`SELECT * FROM exam_attempts WHERE user_id = ? ORDER BY started_at DESC`, [userId])
  const completed = attempts.filter((a) => a.status === 'completed' || a.status === 'expired')
  const totalCompleted = completed.length
  const scored = completed.filter((a) => typeof a.estimated_index === 'number')
  const averageIndex = scored.length ? Math.round(scored.reduce((s, a) => s + Number(a.estimated_index), 0) / scored.length) : null
  const bestIndex = scored.length ? Math.max(...scored.map((a) => Number(a.estimated_index))) : null

  // accuracy by area/subarea across completed attempts
  const rows = await query.all(`
    SELECT a.slug as area_slug, a.name as area_name, a.kind as area_kind, s.name as subarea_name,
           SUM(CASE WHEN qo.is_correct = true AND aq.selected_option = qo.label THEN 1 ELSE 0 END) as correct,
           COUNT(*) as total
    FROM attempt_questions aq
    JOIN exam_attempts ea ON ea.id = aq.attempt_id
    JOIN questions q ON q.id = aq.question_id
    JOIN areas a ON a.id = q.area_id
    JOIN subareas s ON s.id = q.subarea_id
    LEFT JOIN question_options qo ON qo.question_id = q.id AND qo.is_correct = true
    WHERE ea.user_id = ? AND (ea.status = 'completed' OR ea.status = 'expired') AND a.is_diagnostic = false
    GROUP BY a.slug, a.name, a.kind, s.name
  `, [userId])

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

attemptRoutes.get('/attempts', async (req, res) => {
  const userId = req.user!.id
  const rows = await query.all(`SELECT * FROM exam_attempts WHERE user_id = ? ORDER BY started_at DESC LIMIT 200`, [userId])
  const attempts = rows.map((a) => ({
    id: a.id, folio: a.folio, mode: a.mode, status: a.status,
    selectedModuleSlugs: a.selected_module_slugs ?? [],
    includeEnglish: !!a.include_english,
    startedAt: a.started_at, expiresAt: a.expires_at, submittedAt: a.submitted_at,
    rawScore: a.raw_score, maxEvaluableScore: a.max_evaluable_score, estimatedIndex: a.estimated_index,
    englishScore: a.english_score, englishTotal: a.english_total, englishLevel: a.english_level,
  }))
  res.json({ attempts, metrics: await computeMetrics(userId) })
})

attemptRoutes.post('/attempts', async (req, res) => {
  const parsed = createAttemptSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const input = parsed.data
  const user = req.user!
  const userRow = await query.get(`SELECT folio FROM users WHERE id = ?`, [user.id])

  let questions
  let warnings: string[] = []
  let coverage: any[] = []
  let selectedModuleSlugs = input.selectedModuleSlugs
  let includeEnglish = input.includeEnglish
  let mode = input.mode

  if (input.mode === 'retry_wrong') {
    if (!input.sourceAttemptId) return res.status(400).json({ error: 'sourceAttemptId es requerido para retry_wrong' })
    const source = await getAttemptRow(input.sourceAttemptId)
    if (!source || !ensureOwner(source, user.id)) return res.status(404).json({ error: 'Intento origen no encontrado' })
    const checkedSource = await maybeExpireAttempt(source)
    if (checkedSource.status !== 'completed' && checkedSource.status !== 'expired') {
      return res.status(409).json({ error: 'Solo puedes reintentar las incorrectas de un intento finalizado.' })
    }
    try {
      const built = await buildRetryQuestions(input.sourceAttemptId)
      questions = built.questions
      warnings = built.warnings
      coverage = built.coverage
      selectedModuleSlugs = built.sourceModules
      includeEnglish = built.includeEnglish
    } catch (e: any) {
      return res.status(404).json({ error: e?.message || 'Intento origen no encontrado' })
    }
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
  const folio = userRow?.folio || input.folio || 'EXA-LOCAL'

  const attemptQuestions = questions.map((q, idx) => ({ question_id: q.questionId, position: idx + 1, option_order: q.optionOrder }))
  const attempt = await transaction(async (tx) => {
    const row = await tx.get(`
      INSERT INTO exam_attempts (id, user_id, folio, mode, selected_module_slugs, include_english, status, duration_seconds, started_at, expires_at, config_json)
      VALUES (?, ?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?)
      RETURNING *
    `, [id, user.id, folio, mode, JSON.stringify(selectedModuleSlugs), includeEnglish, durationSeconds, startedAt, expiresAt, JSON.stringify(input.config ?? {})])

    // Single multi-row insert (one round trip instead of one per question)
    await tx.run(`
      INSERT INTO attempt_questions (attempt_id, question_id, position, option_order, selected_option, is_flagged, updated_at)
      SELECT ?, q.question_id, q.position, q.option_order, NULL, false, ?
      FROM jsonb_to_recordset(?::jsonb) AS q(question_id int, position int, option_order jsonb)
    `, [id, startedAt, JSON.stringify(attemptQuestions)])
    return row
  })

  const response = await buildAttemptResponse(attempt, { includeReport: false })
  res.status(201).json({ ...response, warnings, coverage })
})

attemptRoutes.get('/attempts/:id', async (req, res) => {
  const attempt = await maybeExpireAttempt(await getAttemptRow(req.params.id))
  if (!attempt || !ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  const includeReport = attempt.status === 'completed' || attempt.status === 'expired'
  res.json(await buildAttemptResponse(attempt, { includeReport }))
})

attemptRoutes.patch('/attempts/:id/answers/:questionId', async (req, res) => {
  const attempt = await maybeExpireAttempt(await getAttemptRow(req.params.id))
  if (!attempt || !ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  if (attempt.status === 'completed' || attempt.status === 'expired') {
    return res.status(409).json({ error: 'El intento ya está cerrado o expirado.' })
  }
  const parsed = saveAnswerSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })

  const q = await query.get(`SELECT id FROM questions WHERE slug = ?`, [req.params.questionId])
  if (!q) return res.status(404).json({ error: 'Pregunta no encontrada' })
  const aq = await query.get(`SELECT * FROM attempt_questions WHERE attempt_id = ? AND question_id = ?`, [attempt.id, q.id])
  if (!aq) return res.status(404).json({ error: 'La pregunta no pertenece a este intento' })

  const nextSelected = parsed.data.selectedOption !== undefined ? parsed.data.selectedOption : aq.selected_option
  const nextFlagged = parsed.data.isFlagged !== undefined ? parsed.data.isFlagged : !!aq.is_flagged
  // Idempotent update; the status check keeps a concurrent submit from being overwritten
  const updated = await query.run(`
    UPDATE attempt_questions SET selected_option = ?, is_flagged = ?, updated_at = ?
    WHERE attempt_id = ? AND question_id = ?
      AND EXISTS (SELECT 1 FROM exam_attempts ea WHERE ea.id = ? AND ea.status IN ('in_progress', 'paused'))
  `, [nextSelected, nextFlagged, nowMs(), attempt.id, q.id, attempt.id])
  if (updated === 0) return res.status(409).json({ error: 'El intento ya está cerrado o expirado.' })

  res.json({ ok: true, questionId: req.params.questionId, selectedOption: nextSelected, isFlagged: !!nextFlagged })
})

attemptRoutes.post('/attempts/:id/submit', async (req, res) => {
  const attempt = await maybeExpireAttempt(await getAttemptRow(req.params.id))
  if (!attempt || !ensureOwner(attempt, req.user!.id)) return res.status(404).json({ error: 'Intento no encontrado' })
  const closed = attempt.status === 'completed' || attempt.status === 'expired'
    ? attempt
    : await finalizeAttempt(attempt.id, 'completed')
  const response = await buildAttemptResponse(closed, { includeReport: true })
  res.json({ ok: true, ...response })
})
