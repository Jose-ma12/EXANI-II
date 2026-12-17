import { Router } from 'express'
import { firestoreMode } from '../db/firebase.js'

export const healthRoutes = Router()

// Render pings this endpoint constantly: it reports process state only and never reads Firestore
healthRoutes.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'exani-backend', uptimeSeconds: Math.round(process.uptime()), datastore: firestoreMode })
})
