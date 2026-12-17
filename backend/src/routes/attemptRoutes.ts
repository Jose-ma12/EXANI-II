import { Router } from 'express'
import { randomUUID } from 'node:crypto'
import { sqlite } from '../db/index.js'
import { createAttemptSchema, saveAnswerSchema } from '../schemas/examSchemas.js'
import { buildAttemptQuestions, buildRetryQuestions, validateModuleSelection } from '../services/examBuilder.js'
import { scoreAttempt } from '../services/scoring.js'

export const attemptRoutes = Router()

function nowMs() { return Date.now() }

function getAttemptRow(id: string) {
  return sqlite.prepare(`SELECT * FROM exam_attempts WHERE id = ?`).get(id) as any
}

function maybeExpireAttempt(attempt: any) {
  if (!attempt) return attempt
  if ((attempt.status === 'in_progress' || attempt.status === 'paused') && attempt.expires_at && nowMs() >= Number(attempt.expires_at)) {
    finalizeAttempt(attempt.id, 'expired')
    return getAttemptRow(attempt.id)
  }
  return attempt
}

function buildAttemptResponse(attempt: any, options: { includeAnswers: boolean; includeReport?: boolean }) {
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

  const optsStmt = sqlite.prepare(`SELECT label, text, is_correct, explanation FROM question_options WHERE question_id = (SELECT id FROM questions WHERE slug = ?) ORDER BY label`)
  const questions = rows.map((r) => {
    const opts = optsStmt.all(r.slug) as any[]
    const order = JSON.parse(r.option_order) as ('A' | 'B' | 'C')[]
    const ordered = order.map((label) => {
      const o = opts.find((x) => x.label === label)!
      return { id: label, text: o.text }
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

attemptRoutes.get('/attempts', (_req, res) => {
  const rows = sqlite.prepare(`SELECT * FROM exam_attempts ORDER BY started_at DESC LIMIT 100`).all() as any[]
  res.json({ attempts: rows.map((a) => ({
    id: a.id, folio: a.folio, mode: a.mode, status: a.status,
    selectedModuleSlugs: JSON.parse(a.selected_module_slugs || '[]'),
    includeEnglish: !!a.include_english,
    startedAt: a.started_at, expiresAt: a.expires_at, submittedAt: a.submitted_at,
    rawScore: a.raw_score, maxEvaluableScore: a.max_evaluable_score, estimatedIndex: a.estimated_index,
    englishScore: a.english_score, englishTotal: a.english_total, englishLevel: a.english_level,
  })) })
})

attemptRoutes.post('/attempts', (req, res) => {
  const parsed = createAttemptSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const input = parsed.data

  let questions
  let warnings: string[] = []
  let coverage: any[] = []
  let selectedModuleSlugs = input.selectedModuleSlugs
  let includeEnglish = input.includeEnglish
  let mode = input.mode

  if (input.mode === 'retry_wrong') {
    if (!input.sourceAttemptId) return res.status(400).json({ error: 'sourceAttemptId es requerido para retry_wrong' })
    try {
      const built = buildRetryQuestions(input.sourceAttemptId)
      questions = built.questions
      warnings = built.warnings
      coverage = built.coverage
      selectedModuleSlugs = built.sourceModules
      includeEnglish = built.includeEnglish
      if (questions.length === 0) {
        // fallback: do nothing special, return error-like warning; client can handle
      }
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

  const tx = sqlite.transaction(() => {
    sqlite.prepare(`
      INSERT INTO exam_attempts (id, folio, mode, selected_module_slugs, include_english, status, duration_seconds, started_at, expires_at, config_json)
      VALUES (?, ?, ?, ?, ?, 'in_progress', ?, ?, ?, ?)
    `).run(id, input.folio, mode, JSON.stringify(selectedModuleSlugs), includeEnglish ? 1 : 0, durationSeconds, startedAt, expiresAt, JSON.stringify(input.config ?? {}))

    const insertAQ = sqlite.prepare(`INSERT INTO attempt_questions (attempt_id, question_id, position, option_order, selected_option, is_flagged, updated_at) VALUES (?, ?, ?, ?, NULL, 0, ?)`)
    questions.forEach((q, idx) => {
      insertAQ.run(id, q.questionId, idx + 1, JSON.stringify(q.optionOrder), startedAt)
    })
  })
  tx()

  const attempt = getAttemptRow(id)
  const response = buildAttemptResponse(attempt, { includeAnswers: false })
  res.status(201).json({ ...response, warnings, coverage })
})

attemptRoutes.get('/attempts/:id', (req, res) => {
  const attempt = maybeExpireAttempt(getAttemptRow(req.params.id))
  if (!attempt) return res.status(404).json({ error: 'Intento no encontrado' })
  const includeReport = attempt.status === 'completed' || attempt.status === 'expired'
  res.json(buildAttemptResponse(attempt, { includeAnswers: false, includeReport }))
})

attemptRoutes.patch('/attempts/:id/answers/:questionId', (req, res) => {
  const attempt = maybeExpireAttempt(getAttemptRow(req.params.id))
  if (!attempt) return res.status(404).json({ error: 'Intento no encontrado' })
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
  sqlite.prepare(`UPDATE attempt_questions SET selected_option = ?, is_flagged = ?, updated_at = ? WHERE attempt_id = ? AND question_id = ?`)
    .run(nextSelected, nextFlagged, nowMs(), attempt.id, q.id)

  res.json({ ok: true, questionId: req.params.questionId, selectedOption: nextSelected, isFlagged: !!nextFlagged })
})

attemptRoutes.post('/attempts/:id/submit', (req, res) => {
  const attempt = maybeExpireAttempt(getAttemptRow(req.params.id))
  if (!attempt) return res.status(404).json({ error: 'Intento no encontrado' })
  const closed = attempt.status === 'completed' || attempt.status === 'expired'
    ? attempt
    : finalizeAttempt(attempt.id, 'completed')
  const response = buildAttemptResponse(closed, { includeAnswers: false, includeReport: true })
  res.json({ ok: true, ...response })
})
