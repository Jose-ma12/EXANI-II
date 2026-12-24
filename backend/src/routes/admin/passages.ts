import { Router } from 'express'
import { COL, col } from '../../db/collections.js'
import { passageInputSchema } from '../../schemas/examSchemas.js'
import { getBank, removePassage } from '../../services/bank.js'
import { WritePlan } from '../../services/questionWriter.js'
import { commitPlan } from './shared.js'

/** Shared readings. */
export const adminPassageRoutes = Router()

// Passages CRUD
adminPassageRoutes.get('/admin/passages', async (_req, res) => {
  const bank = await getBank()
  const items = [...bank.passages.values()]
    .sort((a, b) => b.slug.localeCompare(a.slug, 'es', { numeric: true }))
    .map((p) => ({
      id: p.id, slug: p.slug, title: p.title, text: p.text, areaSlug: p.area_slug, areaName: bank.areaBySlug.get(p.area_slug)?.name ?? '',
      questionCount: [...bank.questions.values()].filter((q) => q.passage_id === p.id).length,
    }))
  res.json({ items })
})

adminPassageRoutes.post('/admin/passages', async (req, res) => {
  const input = passageInputSchema.parse(req.body)
  const bank = await getBank()
  if (!bank.areaBySlug.has(input.areaSlug)) return res.status(400).json({ error: 'Área no encontrada.', issues: [{ path: 'areaSlug', message: 'Área no encontrada.' }] })
  if (bank.passageBySlug.has(input.slug)) return res.status(409).json({ error: 'Ya existe una lectura con ese slug.', issues: [{ path: 'slug', message: 'Ya existe una lectura con ese slug.' }] })
  const plan = new WritePlan(bank)
  const passage = plan.upsertPassage(input)
  await commitPlan(plan)
  res.status(201).json({ ok: true, id: passage.id })
})

adminPassageRoutes.put('/admin/passages/:slug', async (req, res) => {
  const input = passageInputSchema.parse(req.body)
  const bank = await getBank()
  const existing = bank.passageBySlug.get(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Lectura no encontrada.' })
  if (!bank.areaBySlug.has(input.areaSlug)) return res.status(400).json({ error: 'Área no encontrada.', issues: [{ path: 'areaSlug', message: 'Área no encontrada.' }] })
  const clash = input.slug !== req.params.slug ? bank.passageBySlug.get(input.slug) : null
  if (clash) return res.status(409).json({ error: 'Ya existe una lectura con ese slug.', issues: [{ path: 'slug', message: 'Ya existe una lectura con ese slug.' }] })
  const plan = new WritePlan(bank)
  plan.upsertPassage(input, existing.id)
  await commitPlan(plan)
  res.json({ ok: true })
})

adminPassageRoutes.delete('/admin/passages/:slug', async (req, res) => {
  const bank = await getBank()
  const existing = bank.passageBySlug.get(req.params.slug)
  if (!existing) return res.status(404).json({ error: 'Lectura no encontrada.' })
  const count = [...bank.questions.values()].filter((q) => q.passage_id === existing.id).length
  if (count > 0) return res.status(409).json({ error: 'No se puede eliminar: hay preguntas asociadas a esta lectura.' })
  await col(COL.passages).doc(existing.id).delete()
  await removePassage(existing.id)
  res.json({ ok: true })
})
