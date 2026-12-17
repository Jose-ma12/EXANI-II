import { sql } from 'drizzle-orm'
import { integer, sqliteTable, text, uniqueIndex, index } from 'drizzle-orm/sqlite-core'

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  name: text('name').notNull(),
  email: text('email').notNull(),
  folio: text('folio').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['student', 'editor', 'admin'] }).notNull().default('student'),
  targetCareer: text('target_career').notNull().default(''),
  defaultModuleSlugs: text('default_module_slugs', { mode: 'json' }).$type<string[] | null>(),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
  updatedAt: text('updated_at').notNull().default(sql`(datetime('now'))`),
}, (t) => [
  // Explicit unique indexes (instead of column .unique()) keep drizzle-kit push from
  // emitting duplicated CREATE INDEX statements when it has to rebuild a table.
  uniqueIndex('users_email_unique').on(t.email),
  uniqueIndex('users_folio_unique').on(t.folio),
])

export const sessions = sqliteTable('sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: integer('expires_at', { mode: 'number' }).notNull(),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => [
  uniqueIndex('sessions_token_hash_unique').on(t.tokenHash),
  index('sessions_user_idx').on(t.userId),
  index('sessions_expires_idx').on(t.expiresAt),
])

export const areas = sqliteTable('areas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['transversal', 'modulo', 'diagnostico'] }).notNull(),
  isModule: integer('is_module', { mode: 'boolean' }).notNull().default(false),
  isGeneral: integer('is_general', { mode: 'boolean' }).notNull().default(false),
  isStandalone: integer('is_standalone', { mode: 'boolean' }).notNull().default(false),
  isDiagnostic: integer('is_diagnostic', { mode: 'boolean' }).notNull().default(false),
  questionQuota: integer('question_quota').notNull(),
  description: text('description').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
}, (t) => [
  uniqueIndex('areas_slug_unique').on(t.slug),
])

export const subareas = sqliteTable('subareas', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  areaId: integer('area_id').notNull().references(() => areas.id, { onDelete: 'cascade' }),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  questionQuota: integer('question_quota').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
}, (t) => [
  uniqueIndex('subareas_area_slug_uq').on(t.areaId, t.slug),
])

export const passages = sqliteTable('passages', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull(),
  title: text('title'),
  text: text('text').notNull(),
  areaId: integer('area_id').notNull().references(() => areas.id, { onDelete: 'cascade' }),
}, (t) => [
  uniqueIndex('passages_slug_unique').on(t.slug),
])

export const questions = sqliteTable('questions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  slug: text('slug').notNull(),
  areaId: integer('area_id').notNull().references(() => areas.id, { onDelete: 'cascade' }),
  subareaId: integer('subarea_id').notNull().references(() => subareas.id, { onDelete: 'restrict' }),
  topic: text('topic').notNull().default(''),
  passageId: integer('passage_id').references(() => passages.id, { onDelete: 'set null' }),
  prompt: text('prompt').notNull(),
  imageUrl: text('image_url'),
  difficulty: text('difficulty', { enum: ['easy', 'medium', 'hard'] }).notNull().default('medium'),
  status: text('status', { enum: ['draft', 'active', 'pilot', 'archived'] }).notNull().default('active'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => [
  uniqueIndex('questions_slug_unique').on(t.slug),
  index('questions_area_idx').on(t.areaId),
  index('questions_subarea_idx').on(t.subareaId),
  index('questions_status_idx').on(t.status),
])

export const questionOptions = sqliteTable('question_options', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  questionId: integer('question_id').notNull().references(() => questions.id, { onDelete: 'cascade' }),
  label: text('label', { enum: ['A', 'B', 'C'] }).notNull(),
  text: text('text').notNull(),
  isCorrect: integer('is_correct', { mode: 'boolean' }).notNull().default(false),
  explanation: text('explanation').notNull().default(''),
}, (t) => [
  uniqueIndex('question_options_question_label_uq').on(t.questionId, t.label),
])

export const examAttempts = sqliteTable('exam_attempts', {
  id: text('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  folio: text('folio').notNull(),
  mode: text('mode', { enum: ['full', 'practice', 'retry_wrong'] }).notNull(),
  selectedModuleSlugs: text('selected_module_slugs', { mode: 'json' }).$type<string[]>().notNull().default(sql`'[]'`),
  includeEnglish: integer('include_english', { mode: 'boolean' }).notNull().default(false),
  status: text('status', { enum: ['in_progress', 'completed', 'expired', 'paused'] }).notNull().default('in_progress'),
  durationSeconds: integer('duration_seconds'),
  startedAt: integer('started_at', { mode: 'number' }).notNull(),
  expiresAt: integer('expires_at', { mode: 'number' }),
  submittedAt: integer('submitted_at', { mode: 'number' }),
  rawScore: integer('raw_score'),
  maxEvaluableScore: integer('max_evaluable_score'),
  estimatedIndex: integer('estimated_index'),
  englishScore: integer('english_score'),
  englishTotal: integer('english_total'),
  englishLevel: text('english_level', { enum: ['Satisfactorio', 'Aún no satisfactorio'] }),
  configJson: text('config_json', { mode: 'json' }).$type<Record<string, unknown>>(),
}, (t) => [
  index('attempts_status_idx').on(t.status),
  index('attempts_started_idx').on(t.startedAt),
  index('attempts_user_idx').on(t.userId),
])

export const attemptQuestions = sqliteTable('attempt_questions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  attemptId: text('attempt_id').notNull().references(() => examAttempts.id, { onDelete: 'cascade' }),
  questionId: integer('question_id').notNull().references(() => questions.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  optionOrder: text('option_order', { mode: 'json' }).$type<('A' | 'B' | 'C')[]>().notNull(),
  selectedOption: text('selected_option', { enum: ['A', 'B', 'C'] }),
  isFlagged: integer('is_flagged', { mode: 'boolean' }).notNull().default(false),
  updatedAt: integer('updated_at', { mode: 'number' }).notNull(),
}, (t) => [
  uniqueIndex('attempt_questions_uq').on(t.attemptId, t.questionId),
  index('attempt_questions_attempt_idx').on(t.attemptId),
])

export const questionReports = sqliteTable('question_reports', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  questionSlug: text('question_slug').notNull(),
  attemptId: text('attempt_id'),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  reason: text('reason').notNull(),
  notes: text('notes').notNull().default(''),
  status: text('status', { enum: ['open', 'resolved', 'dismissed'] }).notNull().default('open'),
  resolutionNotes: text('resolution_notes'),
  resolvedBy: integer('resolved_by').references(() => users.id, { onDelete: 'set null' }),
  resolvedAt: text('resolved_at'),
  createdAt: text('created_at').notNull().default(sql`(datetime('now'))`),
}, (t) => [
  index('reports_status_idx').on(t.status),
  index('reports_question_idx').on(t.questionSlug),
  index('reports_user_idx').on(t.userId),
])

export type UserRow = typeof users.$inferSelect
export type SessionRow = typeof sessions.$inferSelect
export type AreaRow = typeof areas.$inferSelect
export type QuestionRow = typeof questions.$inferSelect
export type AttemptRow = typeof examAttempts.$inferSelect
export type AttemptQuestionRow = typeof attemptQuestions.$inferSelect
export type QuestionReportRow = typeof questionReports.$inferSelect
