import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import fs from 'node:fs'
import { allowedOrigins, uploadsDir } from './config/env.js'
import { healthRoutes } from './routes/healthRoutes.js'
import { catalogRoutes } from './routes/catalogRoutes.js'
import { attemptRoutes } from './routes/attemptRoutes.js'
import { adminRoutes } from './routes/adminRoutes.js'
import { reportRoutes } from './routes/reportRoutes.js'
import { authRoutes } from './routes/authRoutes.js'
import { attachUser } from './middleware/auth.js'
import { errorHandler } from './middleware/errorHandler.js'

export function createApp() {
  const app = express()
  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }))
  app.use(cors({
    origin(origin, cb) {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true)
      return cb(new Error(`Origen no permitido por CORS: ${origin}`))
    },
    credentials: true,
  }))
  app.use(express.json({ limit: '1mb' }))
  app.use(cookieParser())
  app.use(attachUser)

  if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true })
  app.use('/uploads', express.static(uploadsDir, {
    dotfiles: 'deny',
    index: false,
    setHeaders(res) {
      res.setHeader('X-Content-Type-Options', 'nosniff')
    },
  }))

  app.get('/', (_req, res) => {
    res.json({
      name: 'EXANI-II API',
      status: 'ok',
      frontendHint: 'http://localhost:5173',
      endpoints: ['/api/health', '/api/catalog', '/api/auth/*', '/api/attempts', '/api/reports', '/api/admin/*'],
    })
  })

  app.use('/api', healthRoutes)
  app.use('/api', catalogRoutes)
  app.use('/api', authRoutes)
  app.use('/api', attemptRoutes)
  app.use('/api', adminRoutes)
  app.use('/api', reportRoutes)

  app.use(errorHandler)
  return app
}
