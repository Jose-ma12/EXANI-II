import pg from 'pg'
import { drizzle, type NodePgDatabase } from 'drizzle-orm/node-postgres'
import { env } from '../config/env.js'
import * as schema from './schema.js'

type Row = Record<string, any>
type Executor = (text: string, params?: unknown[]) => Promise<{ rows: Row[]; affectedRows: number }>

export interface Query {
  /** All rows. Placeholders use `?` (converted to $1, $2, ...). */
  all<T = Row>(text: string, params?: unknown[]): Promise<T[]>
  /** First row or undefined. */
  get<T = Row>(text: string, params?: unknown[]): Promise<T | undefined>
  /** Executes a statement and returns the affected row count. */
  run(text: string, params?: unknown[]): Promise<number>
}

// `?` placeholders keep the SQL readable; no query in this codebase uses the jsonb `?` operator.
function toPositional(text: string) {
  let i = 0
  return text.replace(/\?/g, () => `$${++i}`)
}

function makeQuery(exec: Executor): Query {
  return {
    async all(text, params = []) { return (await exec(toPositional(text), params)).rows as any[] },
    async get(text, params = []) { return (await exec(toPositional(text), params)).rows[0] as any },
    async run(text, params = []) { return (await exec(toPositional(text), params)).affectedRows },
  }
}

// bigint (COUNT, SUM, epoch ms) -> number; timestamptz -> ISO-8601 string (same JSON contract as before)
function parseTimestamp(value: string) {
  const iso = value.replace(' ', 'T').replace(/([+-]\d\d)$/, '$1:00')
  return new Date(iso).toISOString()
}
const INT8 = 20
const NUMERIC = 1700
const TIMESTAMP = 1114
const TIMESTAMPTZ = 1184
pg.types.setTypeParser(INT8, (v) => Number(v))
pg.types.setTypeParser(NUMERIC, (v) => Number(v))
pg.types.setTypeParser(TIMESTAMPTZ, parseTimestamp)
pg.types.setTypeParser(TIMESTAMP, (v) => parseTimestamp(`${v}+00`))

function isLocalHost(host: string) {
  return ['localhost', '127.0.0.1', '::1', '[::1]'].includes(host)
}

// SSL for any remote database (Supabase, Render, Railway...). `sslmode` is stripped from the URL and
// handled here because pg treats `sslmode=require` as full certificate verification.
export function resolvePgConfig(databaseUrl: string): pg.PoolConfig {
  const url = new URL(databaseUrl)
  const sslmode = url.searchParams.get('sslmode')
  url.searchParams.delete('sslmode')
  let ssl: pg.PoolConfig['ssl'] = false
  if (env.DATABASE_SSL === 'true') ssl = { rejectUnauthorized: false }
  else if (env.DATABASE_SSL === 'false' || sslmode === 'disable') ssl = false
  else if (!isLocalHost(url.hostname)) ssl = { rejectUnauthorized: false }
  return {
    connectionString: url.toString(),
    ssl,
    max: env.DB_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 10_000,
  }
}

let rootExec: Executor
let runTransaction: <T>(fn: (tx: Query) => Promise<T>) => Promise<T>
let closeFn: () => Promise<void>
let execScript: (text: string) => Promise<void>
export let db: NodePgDatabase<typeof schema>

if (env.DATABASE_URL.startsWith('pglite:')) {
  // In-memory Postgres (WASM) for automated tests when no real server is available
  const { PGlite } = await import('@electric-sql/pglite')
  const { drizzle: drizzlePglite } = await import('drizzle-orm/pglite')
  const lite = new PGlite({
    parsers: { [INT8]: (v: string) => Number(v), [NUMERIC]: (v: string) => Number(v), [TIMESTAMPTZ]: parseTimestamp },
  })
  rootExec = async (text, params) => {
    const r = await lite.query<Row>(text, params as any[])
    return { rows: r.rows, affectedRows: r.affectedRows ?? 0 }
  }
  runTransaction = (fn) => lite.transaction(async (tx) => fn(makeQuery(async (text, params) => {
    const r = await tx.query<Row>(text, params as any[])
    return { rows: r.rows, affectedRows: r.affectedRows ?? 0 }
  })))
  execScript = async (text) => { await lite.exec(text) }
  closeFn = () => lite.close()
  db = drizzlePglite(lite, { schema }) as unknown as NodePgDatabase<typeof schema>
} else {
  const pool = new pg.Pool(resolvePgConfig(env.DATABASE_URL))
  pool.on('error', (err) => console.error('PostgreSQL: error en conexión inactiva del pool', err))
  rootExec = async (text, params) => {
    const r = await pool.query(text, params)
    return { rows: r.rows, affectedRows: r.rowCount ?? 0 }
  }
  runTransaction = async (fn) => {
    const client = await pool.connect()
    try {
      await client.query('BEGIN')
      const result = await fn(makeQuery(async (text, params) => {
        const r = await client.query(text, params)
        return { rows: r.rows, affectedRows: r.rowCount ?? 0 }
      }))
      await client.query('COMMIT')
      return result
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {})
      throw err
    } finally {
      client.release()
    }
  }
  execScript = async (text) => { await pool.query(text) }
  closeFn = () => pool.end()
  db = drizzle(pool, { schema })
}

export const query = makeQuery(rootExec)

/** Runs `fn` inside BEGIN/COMMIT on a single connection; rolls back if it throws. */
export function transaction<T>(fn: (tx: Query) => Promise<T>) {
  return runTransaction(fn)
}

/** Executes a multi-statement SQL script without parameters. */
export function exec(text: string) {
  return execScript(text)
}

export function closeDb() {
  return closeFn()
}

// DDL generated from schema.ts with `drizzle-kit generate` (IF NOT EXISTS added and FKs inlined with the
// same constraint names), so a database created here matches one created by `npm run db:push`.
// Regenerate it after schema changes.
const DDL = `
  CREATE TABLE IF NOT EXISTS "users" (
    "id" serial PRIMARY KEY NOT NULL,
    "name" text NOT NULL,
    "email" text NOT NULL,
    "folio" text NOT NULL,
    "password_hash" text NOT NULL,
    "role" text DEFAULT 'student' NOT NULL,
    "target_career" text DEFAULT '' NOT NULL,
    "default_module_slugs" jsonb,
    "is_active" boolean DEFAULT true NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL
  );

  CREATE TABLE IF NOT EXISTS "sessions" (
    "id" serial PRIMARY KEY NOT NULL,
    "user_id" integer NOT NULL,
    "token_hash" text NOT NULL,
    "expires_at" bigint NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action
  );

  CREATE TABLE IF NOT EXISTS "areas" (
    "id" serial PRIMARY KEY NOT NULL,
    "slug" text NOT NULL,
    "name" text NOT NULL,
    "kind" text NOT NULL,
    "is_module" boolean DEFAULT false NOT NULL,
    "is_general" boolean DEFAULT false NOT NULL,
    "is_standalone" boolean DEFAULT false NOT NULL,
    "is_diagnostic" boolean DEFAULT false NOT NULL,
    "question_quota" integer NOT NULL,
    "description" text DEFAULT '' NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL
  );

  CREATE TABLE IF NOT EXISTS "subareas" (
    "id" serial PRIMARY KEY NOT NULL,
    "area_id" integer NOT NULL,
    "slug" text NOT NULL,
    "name" text NOT NULL,
    "question_quota" integer NOT NULL,
    "sort_order" integer DEFAULT 0 NOT NULL,
    CONSTRAINT "subareas_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE cascade ON UPDATE no action
  );

  CREATE TABLE IF NOT EXISTS "passages" (
    "id" serial PRIMARY KEY NOT NULL,
    "slug" text NOT NULL,
    "title" text,
    "text" text NOT NULL,
    "area_id" integer NOT NULL,
    CONSTRAINT "passages_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE cascade ON UPDATE no action
  );

  CREATE TABLE IF NOT EXISTS "questions" (
    "id" serial PRIMARY KEY NOT NULL,
    "slug" text NOT NULL,
    "area_id" integer NOT NULL,
    "subarea_id" integer NOT NULL,
    "topic" text DEFAULT '' NOT NULL,
    "passage_id" integer,
    "prompt" text NOT NULL,
    "image_url" text,
    "difficulty" text DEFAULT 'medium' NOT NULL,
    "status" text DEFAULT 'active' NOT NULL,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "questions_area_id_areas_id_fk" FOREIGN KEY ("area_id") REFERENCES "public"."areas"("id") ON DELETE cascade ON UPDATE no action,
    CONSTRAINT "questions_subarea_id_subareas_id_fk" FOREIGN KEY ("subarea_id") REFERENCES "public"."subareas"("id") ON DELETE restrict ON UPDATE no action,
    CONSTRAINT "questions_passage_id_passages_id_fk" FOREIGN KEY ("passage_id") REFERENCES "public"."passages"("id") ON DELETE set null ON UPDATE no action
  );

  CREATE TABLE IF NOT EXISTS "question_options" (
    "id" serial PRIMARY KEY NOT NULL,
    "question_id" integer NOT NULL,
    "label" text NOT NULL,
    "text" text NOT NULL,
    "is_correct" boolean DEFAULT false NOT NULL,
    "explanation" text DEFAULT '' NOT NULL,
    CONSTRAINT "question_options_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action
  );

  CREATE TABLE IF NOT EXISTS "exam_attempts" (
    "id" text PRIMARY KEY NOT NULL,
    "user_id" integer,
    "folio" text NOT NULL,
    "mode" text NOT NULL,
    "selected_module_slugs" jsonb DEFAULT '[]'::jsonb NOT NULL,
    "include_english" boolean DEFAULT false NOT NULL,
    "status" text DEFAULT 'in_progress' NOT NULL,
    "duration_seconds" integer,
    "started_at" bigint NOT NULL,
    "expires_at" bigint,
    "submitted_at" bigint,
    "raw_score" integer,
    "max_evaluable_score" integer,
    "estimated_index" integer,
    "english_score" integer,
    "english_total" integer,
    "english_level" text,
    "config_json" jsonb,
    CONSTRAINT "exam_attempts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action
  );

  CREATE TABLE IF NOT EXISTS "attempt_questions" (
    "id" serial PRIMARY KEY NOT NULL,
    "attempt_id" text NOT NULL,
    "question_id" integer NOT NULL,
    "position" integer NOT NULL,
    "option_order" jsonb NOT NULL,
    "selected_option" text,
    "is_flagged" boolean DEFAULT false NOT NULL,
    "updated_at" bigint NOT NULL,
    CONSTRAINT "attempt_questions_attempt_id_exam_attempts_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."exam_attempts"("id") ON DELETE cascade ON UPDATE no action,
    CONSTRAINT "attempt_questions_question_id_questions_id_fk" FOREIGN KEY ("question_id") REFERENCES "public"."questions"("id") ON DELETE cascade ON UPDATE no action
  );

  CREATE TABLE IF NOT EXISTS "question_reports" (
    "id" serial PRIMARY KEY NOT NULL,
    "question_slug" text NOT NULL,
    "attempt_id" text,
    "user_id" integer,
    "reason" text NOT NULL,
    "notes" text DEFAULT '' NOT NULL,
    "status" text DEFAULT 'open' NOT NULL,
    "resolution_notes" text,
    "resolved_by" integer,
    "resolved_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT "question_reports_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action,
    CONSTRAINT "question_reports_resolved_by_users_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action
  );

  CREATE UNIQUE INDEX IF NOT EXISTS "areas_slug_unique" ON "areas" USING btree ("slug");
  CREATE UNIQUE INDEX IF NOT EXISTS "attempt_questions_uq" ON "attempt_questions" USING btree ("attempt_id","question_id");
  CREATE INDEX IF NOT EXISTS "attempt_questions_attempt_idx" ON "attempt_questions" USING btree ("attempt_id");
  CREATE INDEX IF NOT EXISTS "attempts_status_idx" ON "exam_attempts" USING btree ("status");
  CREATE INDEX IF NOT EXISTS "attempts_started_idx" ON "exam_attempts" USING btree ("started_at");
  CREATE INDEX IF NOT EXISTS "attempts_user_idx" ON "exam_attempts" USING btree ("user_id");
  CREATE UNIQUE INDEX IF NOT EXISTS "passages_slug_unique" ON "passages" USING btree ("slug");
  CREATE UNIQUE INDEX IF NOT EXISTS "question_options_question_label_uq" ON "question_options" USING btree ("question_id","label");
  CREATE INDEX IF NOT EXISTS "reports_status_idx" ON "question_reports" USING btree ("status");
  CREATE INDEX IF NOT EXISTS "reports_question_idx" ON "question_reports" USING btree ("question_slug");
  CREATE INDEX IF NOT EXISTS "reports_user_idx" ON "question_reports" USING btree ("user_id");
  CREATE UNIQUE INDEX IF NOT EXISTS "questions_slug_unique" ON "questions" USING btree ("slug");
  CREATE INDEX IF NOT EXISTS "questions_area_idx" ON "questions" USING btree ("area_id");
  CREATE INDEX IF NOT EXISTS "questions_subarea_idx" ON "questions" USING btree ("subarea_id");
  CREATE INDEX IF NOT EXISTS "questions_status_idx" ON "questions" USING btree ("status");
  CREATE UNIQUE INDEX IF NOT EXISTS "sessions_token_hash_unique" ON "sessions" USING btree ("token_hash");
  CREATE INDEX IF NOT EXISTS "sessions_user_idx" ON "sessions" USING btree ("user_id");
  CREATE INDEX IF NOT EXISTS "sessions_expires_idx" ON "sessions" USING btree ("expires_at");
  CREATE UNIQUE INDEX IF NOT EXISTS "subareas_area_slug_uq" ON "subareas" USING btree ("area_id","slug");
  CREATE UNIQUE INDEX IF NOT EXISTS "users_email_unique" ON "users" USING btree ("email");
  CREATE UNIQUE INDEX IF NOT EXISTS "users_folio_unique" ON "users" USING btree ("folio");
`

// Idempotent. The advisory lock serializes concurrent startups (several instances booting at once).
export async function initDb() {
  await transaction(async (tx) => {
    await tx.run(`SELECT pg_advisory_xact_lock(hashtext('exani_init_db'))`)
    for (const stmt of DDL.split(';').map((s) => s.trim()).filter(Boolean)) {
      await tx.run(stmt)
    }
  })
  return db
}
