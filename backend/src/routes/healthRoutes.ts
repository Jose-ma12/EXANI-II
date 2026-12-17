import { Router } from 'express'
import { sqlite } from '../db/index.js'

export const healthRoutes = Router()

healthRoutes.get('/health', (_req, res) => {
  const row = sqlite.prepare(`SELECT COUNT(*) as count FROM questions WHERE status = 'active'`).get() as { count: number }
  const areas = sqlite.prepare(`SELECT COUNT(*) as count FROM areas`).get() as { count: number }
  res.json({ ok: true, service: 'exani-backend', questionsLoaded: row.count, areasLoaded: areas.count })
})
