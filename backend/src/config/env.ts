import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const here = path.dirname(fileURLToPath(import.meta.url))
// backend/.env by absolute path, so `npm start` from the repo root also loads it.
// Variables already set (hosting dashboard) take precedence.
dotenv.config({ path: path.resolve(here, '../../.env'), quiet: true })

const optionalString = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional())

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  // postgres://user:pass@host:5432/db (Supabase, Render, Railway or local). `pglite://memory` is only for tests.
  DATABASE_URL: z.string().min(1).default('postgres://postgres:postgres@localhost:5432/exani')
    .refine((v) => /^(postgres(ql)?:\/\/|pglite:)/.test(v), {
      message: 'DATABASE_URL debe ser una URL de PostgreSQL (postgres://...). La ruta SQLite ./data/exani.db ya no se usa.',
    }),
  // Optional override: 'true' forces SSL, 'false' disables it. By default SSL is used for any non-localhost host.
  DATABASE_SSL: z.enum(['true', 'false']).optional(),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  // Optional: without it, CLI access through the x-admin-key header is disabled
  ADMIN_API_KEY: optionalString,
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  SESSION_COOKIE_NAME: z.string().min(1).default('exani_session'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),
  SEED_ADMIN_EMAIL: z.string().email().default('admin@exani.local'),
  SEED_ADMIN_PASSWORD: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(8).optional()),
  SEED_STUDENT_EMAIL: z.string().email().default('student@exani.local'),
  SEED_STUDENT_PASSWORD: z.preprocess((v) => (v === '' ? undefined : v), z.string().min(8).optional()),
  // Optional image storage in Supabase Storage (public bucket). Without them, images go to backend/uploads.
  SUPABASE_URL: optionalString,
  SUPABASE_SERVICE_ROLE_KEY: optionalString,
  SUPABASE_STORAGE_BUCKET: optionalString,
})

export const env = envSchema.parse(process.env)

// backend/uploads, válido tanto desde src/ (tsx) como desde dist/ (build)
export const uploadsDir = path.resolve(here, '../../uploads')
// frontend/dist, servido por Express en producción (mismo dominio que la API)
export const frontendDistDir = path.resolve(here, '../../../frontend/dist')

export const supabaseStorage = env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY && env.SUPABASE_STORAGE_BUCKET
  ? { url: env.SUPABASE_URL.replace(/\/+$/, ''), key: env.SUPABASE_SERVICE_ROLE_KEY, bucket: env.SUPABASE_STORAGE_BUCKET }
  : null

export const allowedOrigins = [
  env.FRONTEND_ORIGIN,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
].filter((v, i, arr) => arr.indexOf(v) === i)
