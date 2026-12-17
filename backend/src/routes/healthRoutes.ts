import { Router } from 'express'
import { query } from '../db/index.js'

export const healthRoutes = Router()

healthRoutes.get('/health', async (_req, res) => {
  const row = (await query.get<{ count: number }>(`SELECT COUNT(*) as count FROM questions WHERE status = 'active'`))!
  const areas = (await query.get<{ count: number }>(`SELECT COUNT(*) as count FROM areas`))!
  res.json({ ok: true, service: 'exani-backend', questionsLoaded: row.count, areasLoaded: areas.count })
})
