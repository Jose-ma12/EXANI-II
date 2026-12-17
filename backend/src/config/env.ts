import 'dotenv/config'
import { z } from 'zod'

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3000),
  DATABASE_URL: z.string().min(1).default('./data/exani.db'),
  FRONTEND_ORIGIN: z.string().default('http://localhost:5173'),
  ADMIN_API_KEY: z.string().min(1).default('dev-admin-key'),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
})

export const env = envSchema.parse(process.env)

export const allowedOrigins = [
  env.FRONTEND_ORIGIN,
  'http://localhost:5173',
  'http://127.0.0.1:5173',
].filter((v, i, arr) => arr.indexOf(v) === i)
