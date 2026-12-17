import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import { allowedOrigins } from './config/env.js'
import { healthRoutes } from './routes/healthRoutes.js'
import { catalogRoutes } from './routes/catalogRoutes.js'
import { attemptRoutes } from './routes/attemptRoutes.js'
import { adminRoutes } from './routes/adminRoutes.js'
import { reportRoutes } from './routes/reportRoutes.js'

export function createApp() {
  const app = express()
  app.use(helmet())
  app.use(cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true)
      return cb(new Error(`Origen no permitido por CORS: ${origin}`))
    },
  }))
  app.use(express.json({ limit: '1mb' }))

  app.use('/api', healthRoutes)
  app.use('/api', catalogRoutes)
  app.use('/api', attemptRoutes)
  app.use('/api', adminRoutes)
  app.use('/api', reportRoutes)

  app.use((err: any, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error(err)
    res.status(500).json({ error: 'Error interno del servidor', message: err?.message || String(err) })
  })

  return app
}
