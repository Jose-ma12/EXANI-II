import 'dotenv/config'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1).default('./data/exani.db'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  // Optional: without it, CLI access through the x-admin-key header is disabled
  ADMIN_API_KEY: z.string().min(1).optional(),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SESSION_COOKIE_NAME: z.string().min(1).default('exani_session'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),
  SEED_ADMIN_EMAIL: z.string().email().default('admin@exani.local'),
  SEED_ADMIN_PASSWORD: z.string().min(8).optional(),
  SEED_STUDENT_EMAIL: z.string().email().default('student@exani.local'),
  SEED_STUDENT_PASSWORD: z.string().min(8).optional(),
})

export const env = envSchema.parse(process.env)

// backend/uploads, válido tanto desde src/ (tsx) como desde dist/ (build)
export const uploadsDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../uploads')

export const allowedOrigins = [
  env.FRONTEND_ORIGIN,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
].filter((v, i, arr) => arr.indexOf(v) === i)
