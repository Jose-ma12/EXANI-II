import type { DocumentReference, Transaction, WriteBatch } from 'firebase-admin/firestore'
import { db } from './firebase.js'

/*
 * Firestore model. Field names keep the snake_case column names of the former SQL schema, so the
 * route code and the JSON contracts consumed by the frontend did not change.
 *
 *   users/{id}               numeric id (string): random for new accounts, sequential from counters/users before
 *   user_emails/{email}      lowercase email -> { user_id }: guarantees unique emails
 *   sessions/{tokenHash}     SHA-256 of the cookie token
 *   counters/{name}          { value } for numeric ids (question_reports; users only for older accounts)
 *   areas/{slug}             catalog area/module with its subareas embedded
 *   passages/{id}            shared reading; id = slug at creation (stable if the slug is renamed)
 *   questions/{id}           question with its 3 options embedded; id = slug at creation
 *   attempts/{uuid}          exam attempt with its questions/answers embedded in `items`
 *   attempt_snapshots/{uuid} what the student saw in a closed attempt (see services/attemptSnapshot.ts)
 *   question_reports/{id}    numeric id (string), from counters/question_reports
 *   user_stats/{userId}      history metrics, updated when an attempt is finalized (see services/userStats.ts)
 *
 * Teacher panel (camelCase fields; every query filters a single field, so no composite indexes):
 *   classrooms/{uuid}                    teacher's group with a unique joinCode and a denormalized studentCount
 *   classroomCodes/{joinCode}            { classroomId }: guarantees unique join codes inside transactions
 *   classroomMembers/{classroomId_studentId}  membership (deterministic id: joining is idempotent)
 *   assignments/{uuid}                   practice assigned to a classroom (config compatible with examBuilder)
 *   teacherNotes/{uuid}                  feedback about a student or one of their attempts
 */
export const COL = {
  users: 'users',
  userEmails: 'user_emails',
  sessions: 'sessions',
  counters: 'counters',
  areas: 'areas',
  passages: 'passages',
  questions: 'questions',
  attempts: 'attempts',
  attemptSnapshots: 'attempt_snapshots',
  reports: 'question_reports',
  userStats: 'user_stats',
  classrooms: 'classrooms',
  classroomCodes: 'classroomCodes',
  classroomMembers: 'classroomMembers',
  assignments: 'assignments',
  teacherNotes: 'teacherNotes',
} as const

export type OptionLabel = 'A' | 'B' | 'C'
// 'editor' is kept for existing accounts; 'teacher' manages classrooms
export type Role = 'student' | 'editor' | 'teacher' | 'admin'

export interface UserDoc {
  id: number
  name: string
  email: string
  folio: string
  password_hash: string
  role: Role
  target_career: string
  default_module_slugs: string[] | null
  is_active: boolean
  created_at: string
  updated_at: string
  /** Set by an admin password reset: until it is changed, only the session, password change and logout are allowed. */
  must_change_password?: boolean
  /** Expiry (epoch ms) of the temporary password set by that reset. */
  temp_password_expires_at?: number | null
  /** When and which version of the privacy notice was accepted at registration (absent on older accounts). */
  privacy_accepted_at?: string
  privacy_version?: string
}

export interface SessionDoc { user_id: number; token_hash: string; expires_at: number; created_at: string }

export interface SubareaDoc { slug: string; name: string; question_quota: number; sort_order: number }
export interface AreaDoc {
  slug: string
  name: string
  kind: 'transversal' | 'modulo' | 'diagnostico'
  is_module: boolean
  is_general: boolean
  is_standalone: boolean
  is_diagnostic: boolean
  question_quota: number
  description: string
  sort_order: number
  subareas: SubareaDoc[]
}

export interface PassageDoc { id: string; slug: string; title: string | null; text: string; area_slug: string }

export interface OptionDoc { label: OptionLabel; text: string; is_correct: boolean; explanation: string }
export interface QuestionDoc {
  id: string
  slug: string
  area_slug: string
  subarea_slug: string
  topic: string
  passage_id: string | null
  prompt: string
  image_url: string | null
  difficulty: 'easy' | 'medium' | 'hard'
  status: 'draft' | 'active' | 'pilot' | 'archived'
  created_at: string
  options: OptionDoc[]
}

export interface AttemptItem {
  question_id: string
  position: number
  option_order: OptionLabel[]
  selected_option: OptionLabel | null
  is_flagged: boolean
  updated_at: number
  /** Frozen when the attempt is finalized, so later bank edits never change its result (absent on older attempts). */
  correct_option?: OptionLabel
  is_correct?: boolean
}

export interface AttemptDoc {
  id: string
  user_id: number | null
  folio: string
  mode: 'full' | 'practice' | 'retry_wrong'
  selected_module_slugs: string[]
  include_english: boolean
  status: 'in_progress' | 'completed' | 'expired' | 'paused'
  duration_seconds: number | null
  started_at: number
  expires_at: number | null
  submitted_at: number | null
  raw_score: number | null
  max_evaluable_score: number | null
  estimated_index: number | null
  english_score: number | null
  english_total: number | null
  english_level: 'Satisfactorio' | 'Aún no satisfactorio' | null
  config_json: Record<string, unknown> | null
  items: AttemptItem[]
  /** Stored when the attempt is finalized (absent on attempts closed before the teacher panel existed). */
  summary?: AttemptSummary | null
}

export interface ScoreTally { correct: number; total: number }
export interface AttemptSummary {
  evaluable: ScoreTally
  english: ScoreTally | null
  durationSeconds: number | null
  byArea: ({ areaSlug: string; areaName: string; kind: AreaDoc['kind'] } & ScoreTally)[]
  // answered: questions with an option chosen (absent in summaries saved before it existed)
  bySubarea: ({ areaSlug: string; areaName: string; subareaSlug: string; subareaName: string; answered?: number } & ScoreTally)[]
}

/** Running totals behind the history metrics; per-subarea tallies keep the names stored in the summaries. */
export interface UserStatsDoc {
  user_id: number
  completed: number
  index_sum: number
  index_count: number
  best_index: number | null
  last_english_level: AttemptDoc['english_level']
  /** submitted_at (or started_at) of the attempt that set last_english_level. */
  last_english_at: number | null
  subareas: ({ areaSlug: string; areaName: string; subareaSlug: string; subareaName: string; answered?: number } & ScoreTally)[]
  updated_at: string
  /** How the document was computed (absent: 1, when practices still counted in the index). */
  version?: number
}

export interface ClassroomDoc {
  id: string
  name: string
  description: string
  teacherId: number
  joinCode: string
  isActive: boolean
  archivedAt: string | null
  studentCount: number
  createdAt: string
  updatedAt: string
}

export interface ClassroomMemberDoc {
  id: string
  classroomId: string
  studentId: number
  teacherId: number
  joinedAt: string
  status: 'active' | 'removed'
  removedAt: string | null
}

export interface AssignmentConfig { mode: 'practice' | 'full'; selectedModuleSlugs: string[]; includeEnglish: boolean }
export interface AssignmentDoc {
  id: string
  classroomId: string
  teacherId: number
  title: string
  description: string
  config: AssignmentConfig
  dueDate: string | null
  isActive: boolean
  createdAt: string
  updatedAt: string
}

export interface TeacherNoteDoc {
  id: string
  classroomId: string
  teacherId: number
  studentId: number
  attemptId: string | null
  content: string
  visibleToStudent: boolean
  createdAt: string
  updatedAt: string
}

export interface ReportDoc {
  id: number
  question_slug: string
  attempt_id: string | null
  user_id: number | null
  reason: string
  notes: string
  status: 'open' | 'resolved' | 'dismissed'
  resolution_notes: string | null
  resolved_by: number | null
  resolved_at: string | null
  created_at: string
}

export const col = (name: (typeof COL)[keyof typeof COL]) => db.collection(name)

export function nowIso() {
  return new Date().toISOString()
}

// Firestore ids cannot contain "/"; slugs are otherwise used verbatim so ids stay deterministic
export function docIdFromSlug(slug: string) {
  return slug.trim().replace(/\//g, '_')
}

/** Reserves the next numeric id of `name` inside a transaction (call before any tx write). */
export async function nextId(tx: Transaction, name: 'question_reports') {
  const ref = col(COL.counters).doc(name)
  const snap = await tx.get(ref)
  const value = Number(snap.exists ? snap.get('value') : 0) + 1
  return { value, commit: () => tx.set(ref, { value }) }
}

export type WriteOp =
  | { type: 'set'; ref: DocumentReference; data: Record<string, unknown>; merge?: boolean }
  | { type: 'update'; ref: DocumentReference; data: Record<string, unknown> }
  | { type: 'delete'; ref: DocumentReference }

/** Commits writes with WriteBatch in chunks (Firestore allows 500 per batch; 400 leaves headroom). */
export async function commitInBatches(ops: WriteOp[], chunkSize = 400) {
  for (let i = 0; i < ops.length; i += chunkSize) {
    const batch: WriteBatch = db.batch()
    for (const op of ops.slice(i, i + chunkSize)) {
      if (op.type === 'set') batch.set(op.ref, op.data, { merge: op.merge ?? false })
      else if (op.type === 'update') batch.update(op.ref, op.data)
      else batch.delete(op.ref)
    }
    await batch.commit()
  }
  return ops.length
}
