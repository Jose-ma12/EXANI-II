import { Router } from 'express'
import { z } from 'zod'
import { COL, col, nowIso, type ReportDoc, type UserDoc } from '../../db/collections.js'
import { db } from '../../db/firebase.js'
import { parseId } from './shared.js'

/** Question reports sent by students. */
export const adminReportRoutes = Router()

const reportPatchSchema = z.object({
  status: z.enum(['open','resolved','dismissed']),
  resolutionNotes: z.string().max(4000).optional().nullable(),
})

// Reports
adminReportRoutes.get('/admin/reports', async (req, res) => {
  const status = String(req.query.status || '').trim()
  const snap = status
    ? await col(COL.reports).where('status', '==', status).get()
    : await col(COL.reports).orderBy('created_at', 'desc').limit(500).get()
  const rows = snap.docs.map((d) => d.data() as ReportDoc)
    .sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id - a.id)
    .slice(0, 500)
  const userIds = [...new Set(rows.flatMap((r) => [r.user_id, r.resolved_by]).filter((v): v is number => typeof v === 'number'))]
  const users = new Map<number, UserDoc>()
  if (userIds.length) {
    const snaps = await db.getAll(...userIds.map((id) => col(COL.users).doc(String(id))))
    for (const s of snaps) if (s.exists) users.set(Number(s.id), s.data() as UserDoc)
  }
  res.json({ items: rows.map((r) => ({
    id: r.id, questionSlug: r.question_slug, attemptId: r.attempt_id, reason: r.reason, notes: r.notes,
    status: r.status, resolutionNotes: r.resolution_notes, resolvedBy: r.resolved_by,
    resolverEmail: r.resolved_by !== null ? users.get(r.resolved_by)?.email ?? null : null,
    resolvedAt: r.resolved_at, createdAt: r.created_at,
    reporterEmail: r.user_id !== null ? users.get(r.user_id)?.email ?? null : null,
    reporterName: r.user_id !== null ? users.get(r.user_id)?.name ?? null : null,
  })) })
})

adminReportRoutes.patch('/admin/reports/:id', async (req, res) => {
  const input = reportPatchSchema.parse(req.body)
  const id = parseId(String(req.params.id))
  const ref = col(COL.reports).doc(String(id))
  const snap = id === null ? null : await ref.get()
  if (!snap?.exists) return res.status(404).json({ error: 'Reporte no encontrado.' })
  const patch = {
    status: input.status,
    resolution_notes: input.resolutionNotes ?? null,
    resolved_by: input.status === 'open' ? null : (req.user?.id && req.user.id > 0 ? req.user.id : null),
    resolved_at: input.status === 'open' ? null : nowIso(),
  }
  await ref.update(patch)
  res.json({ ok: true, report: { ...(snap.data() as ReportDoc), ...patch } })
})
