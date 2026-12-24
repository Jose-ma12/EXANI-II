import type { Request, Response, NextFunction } from 'express'
import { ZodError } from 'zod'
import multer from 'multer'
import { zodIssues } from '../config/zodSpanish.js'

export function errorHandler(err: any, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof ZodError) {
    return res.status(400).json({ error: 'Datos inválidos.', details: err.flatten(), issues: zodIssues(err) })
  }
  if (err instanceof multer.MulterError) {
    const msg = err.code === 'LIMIT_FILE_SIZE' ? 'El archivo supera el tamaño máximo permitido (3 MB).' : err.message
    return res.status(400).json({ error: msg })
  }
  if (err?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'JSON inválido.' })
  }
  if (typeof err?.status === 'number' && err.message) {
    return res.status(err.status).json({ error: err.message, ...(Array.isArray(err.issues) ? { issues: err.issues } : {}) })
  }
  if (err?.message?.includes('CORS')) {
    return res.status(403).json({ error: err.message })
  }
  console.error(err)
  return res.status(500).json({ error: 'Error interno del servidor.' })
}
