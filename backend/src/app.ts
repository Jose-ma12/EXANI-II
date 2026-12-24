import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import compression from 'compression'
import fs from 'node:fs'
import path from 'node:path'
import { allowedOrigins, env, frontendDistDir, uploadsDir } from './config/env.js'
import './config/zodSpanish.js'
import { healthRoutes } from './routes/healthRoutes.js'
import { catalogRoutes } from './routes/catalogRoutes.js'
import { attemptRoutes } from './routes/attemptRoutes.js'
import { adminRoutes } from './routes/adminRoutes.js'
import { reportRoutes } from './routes/reportRoutes.js'
import { authRoutes } from './routes/authRoutes.js'
import { teacherRoutes } from './routes/teacherRoutes.js'
import { studentRoutes } from './routes/studentRoutes.js'
import { attachUser, enforcePasswordChange } from './middleware/auth.js'
import { errorHandler } from './middleware/errorHandler.js'

const API_INFO = {
  name: 'EXANI-II API',
  status: 'ok',
  frontendHint: 'http://localhost:5173',
  endpoints: ['/api/health', '/api/catalog', '/api/auth/*', '/api/attempts', '/api/reports', '/api/admin/*', '/api/teacher/*', '/api/student/*'],
}

export function createApp() {
  const app = express()
  const isProd = env.NODE_ENV === 'production'
  // Render terminates HTTPS in a proxy: needed for Secure cookies, req.protocol and rate-limit client IPs
  if (isProd) app.set('trust proxy', 1)

  app.use(helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' },
    contentSecurityPolicy: {
      directives: {
        // KaTeX needs inline styles (allowed by helmet's default style-src) and its bundled fonts ('self').
        // Images: local files, inline data/SVG and optional external HTTPS URLs set in a question.
        'img-src': ["'self'", 'data:', 'blob:', 'https:'],
        // Only upgrade to HTTPS behind the production proxy; plain-HTTP local runs keep working
        'upgrade-insecure-requests': isProd ? [] : null,
      },
    },
  }))
  app.use(cors((req, cb) => {
    const origin = req.headers.origin
    // Same-origin requests (frontend served by this server) are always allowed
    const selfOrigin = `${(req as express.Request).protocol}://${req.headers.host}`
    if (!origin || origin === selfOrigin || allowedOrigins.includes(origin)) return cb(null, { origin: true, credentials: true })
    return cb(new Error(`Origen no permitido por CORS: ${origin}`))
  }))

  // gzip/deflate for JSON, HTML, JS and CSS above 1 KB (exams and reports are large JSON responses).
  // Already-compressed types (images, .xlsx) are skipped by the default filter.
  app.use(compression())

  // Health check first: no cookies, no session lookup, no Firestore reads
  app.use('/api', healthRoutes)

  app.use(express.json({ limit: '1mb' }))
  app.use(cookieParser())

  if (fs.existsSync(uploadsDir)) {
    app.use('/uploads', express.static(uploadsDir, {
      dotfiles: 'deny',
      index: false,
      setHeaders(res) {
        res.setHeader('X-Content-Type-Options', 'nosniff')
      },
    }))
  }

  app.get('/api', (_req, res) => { res.json(API_INFO) })

  // Session lookup only for API routes (static files and SPA pages never touch Firestore)
  app.use('/api', attachUser)
  // Accounts reset by an admin can only read their session, change the password or log out
  app.use('/api', enforcePasswordChange)
  app.use('/api', catalogRoutes)
  app.use('/api', authRoutes)
  app.use('/api', attemptRoutes)
  app.use('/api', adminRoutes)
  app.use('/api', reportRoutes)
  app.use('/api', teacherRoutes)
  app.use('/api', studentRoutes)

  const indexHtml = path.join(frontendDistDir, 'index.html')
  // Tests always exercise the bare API, even if a local frontend build exists
  const serveFrontend = env.NODE_ENV !== 'test' && fs.existsSync(indexHtml)
  if (serveFrontend) {
    app.use(express.static(frontendDistDir, {
      index: false,
      setHeaders(res, filePath) {
        // Vite fingerprints everything under assets/, so it can be cached forever
        if (filePath.includes(`${path.sep}assets${path.sep}`)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable')
        // HTML always revalidates so a new Render deploy is picked up on the next visit
        else if (filePath.endsWith('.html')) res.setHeader('Cache-Control', 'no-cache')
        // Unhashed files from public/ (background, favicon): one day, then revalidated with the ETag
        else res.setHeader('Cache-Control', 'public, max-age=86400')
      },
    }))
    // SPA fallback (Express 5: plain middleware instead of a '*' route). Only GET/HEAD navigations that are
    // not API, uploads or missing static files (paths with an extension) get index.html.
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      if (req.path === '/api' || req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) return next()
      if (path.extname(req.path)) return next()
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(indexHtml)
    })
  } else {
    if (isProd) console.warn(`AVISO: no existe ${indexHtml}; ejecuta "npm run build" en la raíz para servir el frontend.`)
    app.get('/', (_req, res) => { res.json(API_INFO) })
  }

  app.use('/api', (_req, res) => { res.status(404).json({ error: 'Ruta no encontrada.' }) })
  app.use(errorHandler)
  return app
}
