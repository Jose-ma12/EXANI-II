import { Router } from 'express'
import { z } from 'zod'
import { sqlite } from '../db/index.js'
import { reportSchema } from '../schemas/examSchemas.js'
import { requireAuth } from '../middleware/auth.js'

export const reportRoutes = Router()

reportRoutes.post('/reports', requireAuth, (req, res) => {
  const parsed = reportSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const { questionId, attemptId, reason, notes } = parsed.data

  // Ensure question exists
  const q = sqlite.prepare(`SELECT slug FROM questions WHERE slug = ?`).get(questionId) as any
  if (!q) return res.status(404).json({ error: 'Pregunta no encontrada.' })

  // Ensure attempt belongs to user if provided
  if (attemptId) {
    const a = sqlite.prepare(`SELECT id FROM exam_attempts WHERE id = ? AND user_id = ?`).get(attemptId, req.user!.id) as any
    if (!a) return res.status(404).json({ error: 'Intento no encontrado.' })
  }

  const info = sqlite.prepare(`INSERT INTO question_reports (question_slug, attempt_id, user_id, reason, notes, status) VALUES (?, ?, ?, ?, ?, 'open')`)
    .run(questionId, attemptId ?? null, req.user!.id, reason, notes ?? '')
  res.status(201).json({ ok: true, reportId: Number(info.lastInsertRowid) })
})
