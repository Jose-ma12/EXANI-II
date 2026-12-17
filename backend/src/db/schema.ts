import { sql } from 'drizzle-orm'
import { bigint, boolean, index, integer, jsonb, pgTable, serial, text, timestamp, uniqueIndex } from 'drizzle-orm/pg-core'

// Epoch values in milliseconds exceed int4, so they are bigint (read back as JS numbers).
const epochMs = (name: string) => bigint(name, { mode: 'number' })
// Human-readable dates; the driver serializes them as ISO-8601 strings (see db/index.ts).
const createdAt = () => timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow()

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  folio: text('folio').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['student', 'editor', 'admin'] }).notNull().default('student'),
  targetCareer: text('target_career').notNull().default(''),
  defaultModuleSlugs: jsonb('default_module_slugs').$type<string[] | null>(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: timestamp('updated_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
}, (t) => [
  uniqueIndex('users_email_unique').on(t.email),
  uniqueIndex('users_folio_unique').on(t.folio),
])

export const sessions = pgTable('sessions', {
  id: serial('id').primaryKey(),
  userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull(),
  expiresAt: epochMs('expires_at').notNull(),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('sessions_token_hash_unique').on(t.tokenHash),
  index('sessions_user_idx').on(t.userId),
  index('sessions_expires_idx').on(t.expiresAt),
])

export const areas = pgTable('areas', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['transversal', 'modulo', 'diagnostico'] }).notNull(),
  isModule: boolean('is_module').notNull().default(false),
  isGeneral: boolean('is_general').notNull().default(false),
  isStandalone: boolean('is_standalone').notNull().default(false),
  isDiagnostic: boolean('is_diagnostic').notNull().default(false),
  questionQuota: integer('question_quota').notNull(),
  description: text('description').notNull().default(''),
  sortOrder: integer('sort_order').notNull().default(0),
}, (t) => [
  uniqueIndex('areas_slug_unique').on(t.slug),
])

export const subareas = pgTable('subareas', {
  id: serial('id').primaryKey(),
  areaId: integer('area_id').notNull().references(() => areas.id, { onDelete: 'cascade' }),
  slug: text('slug').notNull(),
  name: text('name').notNull(),
  questionQuota: integer('question_quota').notNull(),
  sortOrder: integer('sort_order').notNull().default(0),
}, (t) => [
  uniqueIndex('subareas_area_slug_uq').on(t.areaId, t.slug),
])

export const passages = pgTable('passages', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull(),
  title: text('title'),
  text: text('text').notNull(),
  areaId: integer('area_id').notNull().references(() => areas.id, { onDelete: 'cascade' }),
}, (t) => [
  uniqueIndex('passages_slug_unique').on(t.slug),
])

export const questions = pgTable('questions', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull(),
  areaId: integer('area_id').notNull().references(() => areas.id, { onDelete: 'cascade' }),
  subareaId: integer('subarea_id').notNull().references(() => subareas.id, { onDelete: 'restrict' }),
  topic: text('topic').notNull().default(''),
  passageId: integer('passage_id').references(() => passages.id, { onDelete: 'set null' }),
  prompt: text('prompt').notNull(),
  imageUrl: text('image_url'),
  difficulty: text('difficulty', { enum: ['easy', 'medium', 'hard'] }).notNull().default('medium'),
  status: text('status', { enum: ['draft', 'active', 'pilot', 'archived'] }).notNull().default('active'),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('questions_slug_unique').on(t.slug),
  index('questions_area_idx').on(t.areaId),
  index('questions_subarea_idx').on(t.subareaId),
  index('questions_status_idx').on(t.status),
])

export const questionOptions = pgTable('question_options', {
  id: serial('id').primaryKey(),
  questionId: integer('question_id').notNull().references(() => questions.id, { onDelete: 'cascade' }),
  label: text('label', { enum: ['A', 'B', 'C'] }).notNull(),
  text: text('text').notNull(),
  isCorrect: boolean('is_correct').notNull().default(false),
  explanation: text('explanation').notNull().default(''),
}, (t) => [
  uniqueIndex('question_options_question_label_uq').on(t.questionId, t.label),
])

export const examAttempts = pgTable('exam_attempts', {
  id: text('id').primaryKey(),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  folio: text('folio').notNull(),
  mode: text('mode', { enum: ['full', 'practice', 'retry_wrong'] }).notNull(),
  selectedModuleSlugs: jsonb('selected_module_slugs').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  includeEnglish: boolean('include_english').notNull().default(false),
  status: text('status', { enum: ['in_progress', 'completed', 'expired', 'paused'] }).notNull().default('in_progress'),
  durationSeconds: integer('duration_seconds'),
  startedAt: epochMs('started_at').notNull(),
  expiresAt: epochMs('expires_at'),
  submittedAt: epochMs('submitted_at'),
  rawScore: integer('raw_score'),
  maxEvaluableScore: integer('max_evaluable_score'),
  estimatedIndex: integer('estimated_index'),
  englishScore: integer('english_score'),
  englishTotal: integer('english_total'),
  englishLevel: text('english_level', { enum: ['Satisfactorio', 'Aún no satisfactorio'] }),
  configJson: jsonb('config_json').$type<Record<string, unknown>>(),
}, (t) => [
  index('attempts_status_idx').on(t.status),
  index('attempts_started_idx').on(t.startedAt),
  index('attempts_user_idx').on(t.userId),
])

export const attemptQuestions = pgTable('attempt_questions', {
  id: serial('id').primaryKey(),
  attemptId: text('attempt_id').notNull().references(() => examAttempts.id, { onDelete: 'cascade' }),
  questionId: integer('question_id').notNull().references(() => questions.id, { onDelete: 'cascade' }),
  position: integer('position').notNull(),
  optionOrder: jsonb('option_order').$type<('A' | 'B' | 'C')[]>().notNull(),
  selectedOption: text('selected_option', { enum: ['A', 'B', 'C'] }),
  isFlagged: boolean('is_flagged').notNull().default(false),
  updatedAt: epochMs('updated_at').notNull(),
}, (t) => [
  uniqueIndex('attempt_questions_uq').on(t.attemptId, t.questionId),
  index('attempt_questions_attempt_idx').on(t.attemptId),
])

export const questionReports = pgTable('question_reports', {
  id: serial('id').primaryKey(),
  questionSlug: text('question_slug').notNull(),
  attemptId: text('attempt_id'),
  userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
  reason: text('reason').notNull(),
  notes: text('notes').notNull().default(''),
  status: text('status', { enum: ['open', 'resolved', 'dismissed'] }).notNull().default('open'),
  resolutionNotes: text('resolution_notes'),
  resolvedBy: integer('resolved_by').references(() => users.id, { onDelete: 'set null' }),
  resolvedAt: timestamp('resolved_at', { withTimezone: true, mode: 'string' }),
  createdAt: createdAt(),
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
