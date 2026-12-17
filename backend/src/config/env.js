import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  FRONTEND_ORIGIN: z.string().default('http://localhost:3000'),
  DATABASE_URL: z.string().min(1).optional(),
  PGHOST: z.string().default('localhost'),
  PGPORT: z.coerce.number().int().default(5432),
  PGDATABASE: z.string().default('exani_ii'),
  PGUSER: z.string().default('exani'),
  PGPASSWORD: z.string().default('exani'),
  JWT_SECRET: z.string().min(16).default('dev-jwt-secret-change-me-32-chars'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  COOKIE_SECURE: z.string().default('false'),
  ADMIN_EMAIL: z.string().email().default('admin@local.test'),
  ADMIN_PASSWORD: z.string().min(8).default('Admin12345!'),
  STUDENT_EMAIL: z.string().email().default('alumno@local.test'),
  STUDENT_PASSWORD: z.string().min(8).default('Alumno12345!'),
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  console.error('Invalid environment variables:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

const raw = parsed.data;
export const env = {
  ...raw,
  isProd: raw.NODE_ENV === 'production',
  cookieSecure: raw.COOKIE_SECURE === 'true' || (raw.NODE_ENV === 'production' && raw.COOKIE_SECURE !== 'false'),
  databaseUrl:
    raw.DATABASE_URL ||
    postgresql://:@:/,
};
