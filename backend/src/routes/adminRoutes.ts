import { Router } from 'express'
import { sqlite } from '../db/index.js'
import { env } from '../config/env.js'
import { importBatchSchema, type ImportQuestionInput } from '../schemas/examSchemas.js'

export const adminRoutes = Router()

function requireAdmin(req: any, res: any, next: any) {
  const key = req.header('x-admin-key')
  if (!key || key !== env.ADMIN_API_KEY) {
    return res.status(401).json({ error: 'No autorizado. Falta o es inválida la llave x-admin-key.' })
  }
  next()
}

adminRoutes.use('/admin', requireAdmin)

adminRoutes.get('/admin/questions/stats', (_req, res) => {
  const rows = sqlite.prepare(`
    SELECT a.slug as area_slug, a.name as area_name, a.question_quota as area_quota,
           s.slug as subarea_slug, s.name as subarea_name, s.question_quota as subarea_quota,
           COUNT(q.id) as available
    FROM areas a
    JOIN subareas s ON s.area_id = a.id
    LEFT JOIN questions q ON q.subarea_id = s.id AND q.status = 'active'
    GROUP BY a.id, s.id
    ORDER BY a.sort_order, s.sort_order
  `).all() as any[]

  const grouped = new Map<string, any>()
  for (const r of rows) {
    if (!grouped.has(r.area_slug)) {
      grouped.set(r.area_slug, { areaSlug: r.area_slug, areaName: r.area_name, areaQuota: r.area_quota, available: 0, missing: 0, subareas: [] })
    }
    const g = grouped.get(r.area_slug)
    const missing = Math.max(0, r.subarea_quota - r.available)
    g.subareas.push({ subareaSlug: r.subarea_slug, subareaName: r.subarea_name, quota: r.subarea_quota, available: r.available, missing })
    g.available += r.available
    g.missing += missing
  }
  res.json({ areas: [...grouped.values()] })
})

function upsertQuestion(q: ImportQuestionInput) {
  const area = sqlite.prepare(`SELECT id FROM areas WHERE slug = ?`).get(q.areaSlug) as { id: number } | undefined
  if (!area) throw new Error(`Área no encontrada: ${q.areaSlug}`)
  const sub = sqlite.prepare(`SELECT id FROM subareas WHERE area_id = ? AND slug = ?`).get(area.id, q.subareaSlug) as { id: number } | undefined
  if (!sub) throw new Error(`Subárea no encontrada: ${q.subareaSlug} (área ${q.areaSlug})`)

  let passageId: number | null = null
  if (q.passageSlug) {
    const existing = sqlite.prepare(`SELECT id FROM passages WHERE slug = ?`).get(q.passageSlug) as { id: number } | undefined
    if (existing) {
      passageId = existing.id
      if (q.passageText) {
        sqlite.prepare(`UPDATE passages SET title = ?, text = ?, area_id = ? WHERE id = ?`).run(q.passageTitle ?? null, q.passageText, area.id, passageId)
      }
    } else {
      if (!q.passageText) throw new Error(`passageSlug ${q.passageSlug} no existe y no se envió passageText`)
      const info = sqlite.prepare(`INSERT INTO passages (slug, title, text, area_id) VALUES (?, ?, ?, ?)`).run(q.passageSlug, q.passageTitle ?? null, q.passageText, area.id)
      passageId = Number(info.lastInsertRowid)
    }
  }

  sqlite.prepare(`INSERT INTO questions (slug, area_id, subarea_id, topic, passage_id, prompt, image_url, difficulty, status)
    VALUES (@slug,@areaId,@subareaId,@topic,@passageId,@prompt,@imageUrl,@difficulty,@status)
    ON CONFLICT(slug) DO UPDATE SET area_id=excluded.area_id, subarea_id=excluded.subarea_id, topic=excluded.topic, passage_id=excluded.passage_id,
      prompt=excluded.prompt, image_url=excluded.image_url, difficulty=excluded.difficulty, status=excluded.status`)
    .run({
      slug: q.slug, areaId: area.id, subareaId: sub.id, topic: q.topic ?? '', passageId,
      prompt: q.prompt, imageUrl: q.imageUrl ?? null, difficulty: q.difficulty ?? 'medium', status: q.status ?? 'active',
    })
  const row = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(q.slug) as { id: number }
  for (const opt of q.options) {
    sqlite.prepare(`INSERT INTO question_options (question_id,label,text,is_correct,explanation)
      VALUES (@questionId,@label,@text,@isCorrect,@explanation)
      ON CONFLICT(question_id,label) DO UPDATE SET text=excluded.text, is_correct=excluded.is_correct, explanation=excluded.explanation`)
      .run({ questionId: row.id, label: opt.label, text: opt.text, isCorrect: opt.isCorrect ? 1 : 0, explanation: opt.explanation })
  }
}

adminRoutes.post('/admin/questions/import', (req, res) => {
  const parsed = importBatchSchema.safeParse(req.body)
  if (!parsed.success) {
    return res.status(400).json({ error: 'Payload inválido', details: parsed.error.flatten() })
  }

  const results: { slug: string; status: 'inserted' | 'updated' | 'error'; message?: string }[] = []
  const tx = sqlite.transaction((items: ImportQuestionInput[]) => {
    for (const q of items) {
      try {
        const existing = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(q.slug) as any
        upsertQuestion(q)
        results.push({ slug: q.slug, status: existing ? 'updated' : 'inserted' })
      } catch (err: any) {
        results.push({ slug: q.slug, status: 'error', message: err?.message || String(err) })
      }
    }
  })

  tx(parsed.data.questions)
  const inserted = results.filter((r) => r.status === 'inserted').length
  const updated = results.filter((r) => r.status === 'updated').length
  const failed = results.filter((r) => r.status === 'error')
  res.status(failed.length ? 207 : 200).json({ ok: failed.length === 0, inserted, updated, failedCount: failed.length, results })
})
