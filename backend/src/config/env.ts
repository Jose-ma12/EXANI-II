import dotenv from 'dotenv'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'

const here = path.dirname(fileURLToPath(import.meta.url))
// backend/.env by absolute path, so `npm start` from the repo root also loads it.
// Variables already set (hosting dashboard) take precedence.
dotenv.config({ path: path.resolve(here, '../../.env'), quiet: true })

const optionalString = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(1).optional())
const optionalPassword = z.preprocess((v) => (v === '' ? undefined : v), z.string().min(8).optional())

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  // Firebase service account: the full JSON in one variable, or its three fields separately
  FIREBASE_SERVICE_ACCOUNT_JSON: optionalString,
  FIREBASE_PROJECT_ID: optionalString,
  FIREBASE_CLIENT_EMAIL: optionalString,
  FIREBASE_PRIVATE_KEY: optionalString,
  // 'true' uses an in-memory Firestore (automated tests). Never in production.
  FIRESTORE_IN_MEMORY: z.enum(['true', 'false']).optional(),
  // host:port of the local Firestore emulator (npm run test:emulator). Never in production.
  FIRESTORE_EMULATOR_HOST: optionalString,
  // Optional: without it, CLI access through the x-admin-key header is disabled
  ADMIN_API_KEY: optionalString,
  SESSION_COOKIE_NAME: z.string().min(1).default('exani_session'),
  SESSION_TTL_DAYS: z.coerce.number().int().positive().default(14),
  SEED_ADMIN_EMAIL: z.string().email().default('admin@exani.local'),
  SEED_ADMIN_PASSWORD: optionalPassword,
  SEED_STUDENT_EMAIL: z.string().email().default('student@exani.local'),
  SEED_STUDENT_PASSWORD: optionalPassword,
  // Optional teacher seed account: created only when both are set
  SEED_TEACHER_EMAIL: z.preprocess((v) => (v === '' ? undefined : v), z.string().email().optional()),
  SEED_TEACHER_PASSWORD: optionalPassword,
}).refine((v) => !(v.NODE_ENV === 'production' && v.FIRESTORE_IN_MEMORY === 'true'), {
  message: 'FIRESTORE_IN_MEMORY=true no está permitido en producción.',
  path: ['FIRESTORE_IN_MEMORY'],
}).refine((v) => !(v.NODE_ENV === 'production' && v.FIRESTORE_EMULATOR_HOST), {
  message: 'FIRESTORE_EMULATOR_HOST no está permitido en producción.',
  path: ['FIRESTORE_EMULATOR_HOST'],
})

export const env = envSchema.parse(process.env)

// backend/uploads, válido tanto desde src/ (tsx) como desde dist/ (build). Solo se escribe fuera de producción.
export const uploadsDir = path.resolve(here, '../../uploads')
// frontend/dist, servido por Express en producción (mismo dominio que la API)
export const frontendDistDir = path.resolve(here, '../../../frontend/dist')

export const allowedOrigins = [
  env.FRONTEND_ORIGIN,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
].filter((v, i, arr) => arr.indexOf(v) === i)
