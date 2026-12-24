import { Router } from 'express'
import { COL, col, nextId, nowIso, type AttemptDoc, type ReportDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { reportSchema } from '../schemas/examSchemas.js'
import { requireAuth } from '../middleware/auth.js'
import { reportLimiter } from '../middleware/rateLimit.js'
import { getBank } from '../services/bank.js'
import { isValidDocId } from '../utils/params.js'

export const reportRoutes = Router()

reportRoutes.post('/reports', requireAuth, reportLimiter, async (req, res) => {
  const parsed = reportSchema.safeParse(req.body)
  if (!parsed.success) return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  const { questionId, attemptId, reason, notes } = parsed.data

  // Ensure question exists
  if (!(await getBank()).questionBySlug.has(questionId)) return res.status(404).json({ error: 'Pregunta no encontrada.' })

  // Ensure attempt belongs to user if provided
  if (attemptId) {
    if (!isValidDocId(attemptId)) return res.status(404).json({ error: 'Intento no encontrado.' })
    const a = await col(COL.attempts).doc(attemptId).get()
    if (!a.exists || Number((a.data() as AttemptDoc).user_id) !== req.user!.id) return res.status(404).json({ error: 'Intento no encontrado.' })
  }

  const reportId = await db.runTransaction(async (tx) => {
    const id = await nextId(tx, 'question_reports')
    const report: ReportDoc = {
      id: id.value, question_slug: questionId, attempt_id: attemptId ?? null, user_id: req.user!.id, reason, notes: notes ?? '',
      status: 'open', resolution_notes: null, resolved_by: null, resolved_at: null, created_at: nowIso(),
    }
    id.commit()
    tx.set(col(COL.reports).doc(String(report.id)), report)
    return report.id
  })
  res.status(201).json({ ok: true, reportId })
})
