import { Router } from 'express'
import { sqlite } from '../db/index.js'

export const catalogRoutes = Router()

catalogRoutes.get('/catalog', (_req, res) => {
  const areas = sqlite.prepare(`SELECT * FROM areas ORDER BY sort_order, id`).all() as any[]
  const subareas = sqlite.prepare(`SELECT * FROM subareas ORDER BY area_id, sort_order, id`).all() as any[]
  const counts = sqlite.prepare(`SELECT area_id, COUNT(*) as available FROM questions WHERE status = 'active' GROUP BY area_id`).all() as any[]
  const countMap = new Map<number, number>(counts.map((c) => [c.area_id, c.available]))

  const payload = areas.map((a) => ({
    id: a.slug,
    slug: a.slug,
    name: a.name,
    kind: a.kind,
    isModule: !!a.is_module,
    isGeneral: !!a.is_general,
    isStandalone: !!a.is_standalone,
    isDiagnostic: !!a.is_diagnostic,
    questionQuota: a.question_quota,
    description: a.description,
    availableQuestions: countMap.get(a.id) ?? 0,
    breakdown: subareas.filter((s) => s.area_id === a.id).map((s) => ({ label: s.name, slug: s.slug, count: s.question_quota })),
  }))

  res.json({
    areas: payload.filter((a) => a.kind !== 'diagnostico' && !a.isModule),
    englishArea: payload.find((a) => a.kind === 'diagnostico') ?? null,
    modules: payload.filter((a) => a.isModule),
  })
})
