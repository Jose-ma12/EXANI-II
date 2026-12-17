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

export function initDb() {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS areas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      kind TEXT NOT NULL,
      is_module INTEGER NOT NULL DEFAULT 0,
      is_general INTEGER NOT NULL DEFAULT 0,
      is_standalone INTEGER NOT NULL DEFAULT 0,
      is_diagnostic INTEGER NOT NULL DEFAULT 0,
      question_quota INTEGER NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 0
    );
    CREATE TABLE IF NOT EXISTS subareas (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
      slug TEXT NOT NULL,
      name TEXT NOT NULL,
      question_quota INTEGER NOT NULL,
      sort_order INTEGER NOT NULL DEFAULT 0,
      UNIQUE(area_id, slug)
    );
    CREATE TABLE IF NOT EXISTS passages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT,
      text TEXT NOT NULL,
      area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE
    );
    CREATE TABLE IF NOT EXISTS questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      area_id INTEGER NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
      subarea_id INTEGER NOT NULL REFERENCES subareas(id) ON DELETE RESTRICT,
      topic TEXT NOT NULL DEFAULT '',
      passage_id INTEGER REFERENCES passages(id) ON DELETE SET NULL,
      prompt TEXT NOT NULL,
      image_url TEXT,
      difficulty TEXT NOT NULL DEFAULT 'medium',
      status TEXT NOT NULL DEFAULT 'active',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS question_options (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      label TEXT NOT NULL,
      text TEXT NOT NULL,
      is_correct INTEGER NOT NULL DEFAULT 0,
      explanation TEXT NOT NULL DEFAULT '',
      UNIQUE(question_id, label)
    );
    CREATE TABLE IF NOT EXISTS exam_attempts (
      id TEXT PRIMARY KEY,
      folio TEXT NOT NULL,
      mode TEXT NOT NULL,
      selected_module_slugs TEXT NOT NULL DEFAULT '[]',
      include_english INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'in_progress',
      duration_seconds INTEGER,
      started_at INTEGER NOT NULL,
      expires_at INTEGER,
      submitted_at INTEGER,
      raw_score INTEGER,
      max_evaluable_score INTEGER,
      estimated_index INTEGER,
      english_score INTEGER,
      english_total INTEGER,
      english_level TEXT,
      config_json TEXT
    );
    CREATE TABLE IF NOT EXISTS attempt_questions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      attempt_id TEXT NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
      question_id INTEGER NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
      position INTEGER NOT NULL,
      option_order TEXT NOT NULL,
      selected_option TEXT,
      is_flagged INTEGER NOT NULL DEFAULT 0,
      updated_at INTEGER NOT NULL,
      UNIQUE(attempt_id, question_id)
    );
    CREATE TABLE IF NOT EXISTS question_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      question_slug TEXT NOT NULL,
      attempt_id TEXT,
      reason TEXT NOT NULL,
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS questions_area_idx ON questions(area_id);
    CREATE INDEX IF NOT EXISTS questions_subarea_idx ON questions(subarea_id);
    CREATE INDEX IF NOT EXISTS questions_status_idx ON questions(status);
    CREATE INDEX IF NOT EXISTS attempts_status_idx ON exam_attempts(status);
    CREATE INDEX IF NOT EXISTS attempts_started_idx ON exam_attempts(started_at);
    CREATE INDEX IF NOT EXISTS attempt_questions_attempt_idx ON attempt_questions(attempt_id);
  `)
  return db
}
