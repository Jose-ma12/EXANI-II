import { Router } from 'express'
import { z } from 'zod'
import { sqlite } from '../db/index.js'
import { reportSchema } from '../schemas/examSchemas.js'

export const reportRoutes = Router()

reportRoutes.post('/reports', (req, res) => {
  const parsed = reportSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const { questionId, attemptId, reason, notes } = parsed.data
  const info = sqlite.prepare(`INSERT INTO question_reports (question_slug, attempt_id, reason, notes) VALUES (?, ?, ?, ?)`)
    .run(questionId, attemptId ?? null, reason, notes ?? '')
  res.status(201).json({ ok: true, reportId: Number(info.lastInsertRowid) })
})
