-- 001_initial_schema.sql
CREATE TABLE IF NOT EXISTS schema_migrations (
  id SERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  full_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','student')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS areas (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('transversal','modulo','diagnostico')),
  is_module BOOLEAN NOT NULL DEFAULT FALSE,
  is_general BOOLEAN NOT NULL DEFAULT FALSE,
  is_standalone BOOLEAN NOT NULL DEFAULT FALSE,
  is_diagnostic BOOLEAN NOT NULL DEFAULT FALSE,
  question_quota INT NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS subareas (
  id SERIAL PRIMARY KEY,
  area_id INT NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  slug TEXT NOT NULL,
  name TEXT NOT NULL,
  question_quota INT NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  UNIQUE(area_id, slug)
);

CREATE TABLE IF NOT EXISTS passages (
  id SERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT,
  text TEXT NOT NULL,
  area_id INT NOT NULL REFERENCES areas(id) ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS questions (
  id SERIAL PRIMARY KEY,
  external_code TEXT NOT NULL UNIQUE,
  area_id INT NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
  subarea_id INT NOT NULL REFERENCES subareas(id) ON DELETE RESTRICT,
  topic TEXT NOT NULL DEFAULT '',
  passage_id INT REFERENCES passages(id) ON DELETE SET NULL,
  prompt TEXT NOT NULL,
  image_url TEXT,
  difficulty TEXT NOT NULL DEFAULT 'medium' CHECK (difficulty IN ('easy','medium','hard')),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','archived')),
  created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_questions_area ON questions(area_id);
CREATE INDEX IF NOT EXISTS idx_questions_subarea ON questions(subarea_id);
CREATE INDEX IF NOT EXISTS idx_questions_status ON questions(status);

CREATE TABLE IF NOT EXISTS question_options (
  id SERIAL PRIMARY KEY,
  question_id INT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (label IN ('A','B','C')),
  text TEXT NOT NULL,
  is_correct BOOLEAN NOT NULL DEFAULT FALSE,
  explanation TEXT NOT NULL DEFAULT '',
  UNIQUE(question_id, label)
);

CREATE TABLE IF NOT EXISTS exam_attempts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  folio TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('full','practice','retry_wrong')),
  selected_module_slugs JSONB NOT NULL DEFAULT '[]'::jsonb,
  include_english BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'in_progress' CHECK (status IN ('in_progress','paused','completed','expired')),
  duration_seconds INT,
  started_at TIMESTAMPTZ NOT NULL,
  expires_at TIMESTAMPTZ,
  paused_at TIMESTAMPTZ,
  paused_remaining_seconds INT,
  submitted_at TIMESTAMPTZ,
  raw_score INT,
  max_evaluable_score INT,
  estimated_index INT,
  english_score INT,
  english_total INT,
  english_level TEXT CHECK (english_level IN ('Satisfactorio','Aún no satisfactorio')),
  config_json JSONB NOT NULL DEFAULT '{}'::jsonb
);
CREATE INDEX IF NOT EXISTS idx_attempts_user ON exam_attempts(user_id);
CREATE INDEX IF NOT EXISTS idx_attempts_status ON exam_attempts(status);
CREATE INDEX IF NOT EXISTS idx_attempts_started ON exam_attempts(started_at DESC);

CREATE TABLE IF NOT EXISTS attempt_questions (
  id SERIAL PRIMARY KEY,
  attempt_id UUID NOT NULL REFERENCES exam_attempts(id) ON DELETE CASCADE,
  question_id INT NOT NULL REFERENCES questions(id) ON DELETE CASCADE,
  position INT NOT NULL,
  option_order JSONB NOT NULL,
  selected_option TEXT CHECK (selected_option IN ('A','B','C')),
  is_flagged BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE(attempt_id, question_id)
);
CREATE INDEX IF NOT EXISTS idx_attempt_questions_attempt ON attempt_questions(attempt_id);

CREATE TABLE IF NOT EXISTS question_reports (
  id SERIAL PRIMARY KEY,
  question_id INT REFERENCES questions(id) ON DELETE SET NULL,
  question_external_code TEXT,
  attempt_id UUID REFERENCES exam_attempts(id) ON DELETE SET NULL,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  reason TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
