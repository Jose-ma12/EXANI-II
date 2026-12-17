import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { drizzle } from 'drizzle-orm/better-sqlite3'
import { env } from '../config/env.js'
import * as schema from './schema.js'

function resolveDbPath(url: string) {
  if (url.startsWith('file:')) return url.replace(/^file:/, '')
  return url
}

const dbPath = resolveDbPath(env.DATABASE_URL)
if (dbPath !== ':memory:') {
  const dir = path.dirname(path.resolve(dbPath))
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true })
}

export const sqlite = new Database(dbPath)
sqlite.pragma('journal_mode = WAL')
sqlite.pragma('foreign_keys = ON')

export const db = drizzle(sqlite, { schema })

// DDL generated from schema.ts with `drizzle-kit generate` (IF NOT EXISTS added), so a database
// created here is identical to one created by `npm run db:push`. Regenerate it after schema changes.
export function initDb() {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS "users" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "name" text NOT NULL,
      "email" text NOT NULL,
      "folio" text NOT NULL,
      "password_hash" text NOT NULL,
      "role" text DEFAULT 'student' NOT NULL,
      "target_career" text DEFAULT '' NOT NULL,
      "default_module_slugs" text,
      "is_active" integer DEFAULT true NOT NULL,
      "created_at" text DEFAULT (datetime('now')) NOT NULL,
      "updated_at" text DEFAULT (datetime('now')) NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "sessions" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "user_id" integer NOT NULL,
      "token_hash" text NOT NULL,
      "expires_at" integer NOT NULL,
      "created_at" text DEFAULT (datetime('now')) NOT NULL,
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON UPDATE no action ON DELETE cascade
    );

    CREATE TABLE IF NOT EXISTS "areas" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "slug" text NOT NULL,
      "name" text NOT NULL,
      "kind" text NOT NULL,
      "is_module" integer DEFAULT false NOT NULL,
      "is_general" integer DEFAULT false NOT NULL,
      "is_standalone" integer DEFAULT false NOT NULL,
      "is_diagnostic" integer DEFAULT false NOT NULL,
      "question_quota" integer NOT NULL,
      "description" text DEFAULT '' NOT NULL,
      "sort_order" integer DEFAULT 0 NOT NULL
    );

    CREATE TABLE IF NOT EXISTS "subareas" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "area_id" integer NOT NULL,
      "slug" text NOT NULL,
      "name" text NOT NULL,
      "question_quota" integer NOT NULL,
      "sort_order" integer DEFAULT 0 NOT NULL,
      FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON UPDATE no action ON DELETE cascade
    );

    CREATE TABLE IF NOT EXISTS "passages" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "slug" text NOT NULL,
      "title" text,
      "text" text NOT NULL,
      "area_id" integer NOT NULL,
      FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON UPDATE no action ON DELETE cascade
    );

    CREATE TABLE IF NOT EXISTS "questions" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "slug" text NOT NULL,
      "area_id" integer NOT NULL,
      "subarea_id" integer NOT NULL,
      "topic" text DEFAULT '' NOT NULL,
      "passage_id" integer,
      "prompt" text NOT NULL,
      "image_url" text,
      "difficulty" text DEFAULT 'medium' NOT NULL,
      "status" text DEFAULT 'active' NOT NULL,
      "created_at" text DEFAULT (datetime('now')) NOT NULL,
      FOREIGN KEY ("area_id") REFERENCES "areas"("id") ON UPDATE no action ON DELETE cascade,
      FOREIGN KEY ("subarea_id") REFERENCES "subareas"("id") ON UPDATE no action ON DELETE restrict,
      FOREIGN KEY ("passage_id") REFERENCES "passages"("id") ON UPDATE no action ON DELETE set null
    );

    CREATE TABLE IF NOT EXISTS "question_options" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "question_id" integer NOT NULL,
      "label" text NOT NULL,
      "text" text NOT NULL,
      "is_correct" integer DEFAULT false NOT NULL,
      "explanation" text DEFAULT '' NOT NULL,
      FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON UPDATE no action ON DELETE cascade
    );

    CREATE TABLE IF NOT EXISTS "exam_attempts" (
      "id" text PRIMARY KEY NOT NULL,
      "user_id" integer,
      "folio" text NOT NULL,
      "mode" text NOT NULL,
      "selected_module_slugs" text DEFAULT '[]' NOT NULL,
      "include_english" integer DEFAULT false NOT NULL,
      "status" text DEFAULT 'in_progress' NOT NULL,
      "duration_seconds" integer,
      "started_at" integer NOT NULL,
      "expires_at" integer,
      "submitted_at" integer,
      "raw_score" integer,
      "max_evaluable_score" integer,
      "estimated_index" integer,
      "english_score" integer,
      "english_total" integer,
      "english_level" text,
      "config_json" text,
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON UPDATE no action ON DELETE set null
    );

    CREATE TABLE IF NOT EXISTS "attempt_questions" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "attempt_id" text NOT NULL,
      "question_id" integer NOT NULL,
      "position" integer NOT NULL,
      "option_order" text NOT NULL,
      "selected_option" text,
      "is_flagged" integer DEFAULT false NOT NULL,
      "updated_at" integer NOT NULL,
      FOREIGN KEY ("attempt_id") REFERENCES "exam_attempts"("id") ON UPDATE no action ON DELETE cascade,
      FOREIGN KEY ("question_id") REFERENCES "questions"("id") ON UPDATE no action ON DELETE cascade
    );

    CREATE TABLE IF NOT EXISTS "question_reports" (
      "id" integer PRIMARY KEY AUTOINCREMENT NOT NULL,
      "question_slug" text NOT NULL,
      "attempt_id" text,
      "user_id" integer,
      "reason" text NOT NULL,
      "notes" text DEFAULT '' NOT NULL,
      "status" text DEFAULT 'open' NOT NULL,
      "resolution_notes" text,
      "resolved_by" integer,
      "resolved_at" text,
      "created_at" text DEFAULT (datetime('now')) NOT NULL,
      FOREIGN KEY ("user_id") REFERENCES "users"("id") ON UPDATE no action ON DELETE set null,
      FOREIGN KEY ("resolved_by") REFERENCES "users"("id") ON UPDATE no action ON DELETE set null
    );
  `)

  // Safe migrations for databases created before auth existed (must run before indexing new columns)
  const addColumn = (sql: string) => { try { sqlite.exec(sql) } catch { /* exists */ } }
  addColumn(`ALTER TABLE exam_attempts ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`)
  addColumn(`ALTER TABLE question_reports ADD COLUMN user_id INTEGER REFERENCES users(id) ON DELETE SET NULL`)
  addColumn(`ALTER TABLE question_reports ADD COLUMN status TEXT NOT NULL DEFAULT 'open'`)
  addColumn(`ALTER TABLE question_reports ADD COLUMN resolution_notes TEXT`)
  addColumn(`ALTER TABLE question_reports ADD COLUMN resolved_by INTEGER REFERENCES users(id) ON DELETE SET NULL`)
  addColumn(`ALTER TABLE question_reports ADD COLUMN resolved_at TEXT`)

  sqlite.exec(`
    CREATE UNIQUE INDEX IF NOT EXISTS "areas_slug_unique" ON "areas" ("slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "attempt_questions_uq" ON "attempt_questions" ("attempt_id","question_id");
    CREATE INDEX IF NOT EXISTS "attempt_questions_attempt_idx" ON "attempt_questions" ("attempt_id");
    CREATE INDEX IF NOT EXISTS "attempts_status_idx" ON "exam_attempts" ("status");
    CREATE INDEX IF NOT EXISTS "attempts_started_idx" ON "exam_attempts" ("started_at");
    CREATE INDEX IF NOT EXISTS "attempts_user_idx" ON "exam_attempts" ("user_id");
    CREATE UNIQUE INDEX IF NOT EXISTS "passages_slug_unique" ON "passages" ("slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "question_options_question_label_uq" ON "question_options" ("question_id","label");
    CREATE INDEX IF NOT EXISTS "reports_status_idx" ON "question_reports" ("status");
    CREATE INDEX IF NOT EXISTS "reports_question_idx" ON "question_reports" ("question_slug");
    CREATE INDEX IF NOT EXISTS "reports_user_idx" ON "question_reports" ("user_id");
    CREATE UNIQUE INDEX IF NOT EXISTS "questions_slug_unique" ON "questions" ("slug");
    CREATE INDEX IF NOT EXISTS "questions_area_idx" ON "questions" ("area_id");
    CREATE INDEX IF NOT EXISTS "questions_subarea_idx" ON "questions" ("subarea_id");
    CREATE INDEX IF NOT EXISTS "questions_status_idx" ON "questions" ("status");
    CREATE UNIQUE INDEX IF NOT EXISTS "sessions_token_hash_unique" ON "sessions" ("token_hash");
    CREATE INDEX IF NOT EXISTS "sessions_user_idx" ON "sessions" ("user_id");
    CREATE INDEX IF NOT EXISTS "sessions_expires_idx" ON "sessions" ("expires_at");
    CREATE UNIQUE INDEX IF NOT EXISTS "subareas_area_slug_uq" ON "subareas" ("area_id","slug");
    CREATE UNIQUE INDEX IF NOT EXISTS "users_email_unique" ON "users" ("email");
    CREATE UNIQUE INDEX IF NOT EXISTS "users_folio_unique" ON "users" ("folio");
  `)
  return db
}
