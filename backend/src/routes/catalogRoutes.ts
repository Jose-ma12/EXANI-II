import { Router } from 'express'
import { getBank } from '../services/bank.js'

export const catalogRoutes = Router()

// Served entirely from the in-memory bank: zero Firestore reads per request
catalogRoutes.get('/catalog', async (_req, res) => {
  const bank = await getBank()
  const countMap = bank.activeCountByArea()

  const payload = bank.areas.map((a) => ({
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
    availableQuestions: countMap.get(a.slug) ?? 0,
    breakdown: a.subareas.map((s) => ({ label: s.name, slug: s.slug, count: s.question_quota })),
  }))

  res.json({
    areas: payload.filter((a) => a.kind !== 'diagnostico' && !a.isModule),
    englishArea: payload.find((a) => a.kind === 'diagnostico') ?? null,
    modules: payload.filter((a) => a.isModule),
  })
})
