import type { DocumentReference, Transaction, WriteBatch } from 'firebase-admin/firestore'
import { db } from './firebase.js'

/*
 * Firestore model. Field names keep the snake_case column names of the former SQL schema, so the
 * route code and the JSON contracts consumed by the frontend did not change.
 *
 *   users/{id}               numeric id (string), from counters/users
 *   user_emails/{email}      lowercase email -> { user_id }: guarantees unique emails
 *   sessions/{tokenHash}     SHA-256 of the cookie token
 *   counters/{name}          { value } for numeric ids (users, question_reports)
 *   areas/{slug}             catalog area/module with its subareas embedded
 *   passages/{id}            shared reading; id = slug at creation (stable if the slug is renamed)
 *   questions/{id}           question with its 3 options embedded; id = slug at creation
 *   attempts/{uuid}          exam attempt with its questions/answers embedded in `items`
 *   question_reports/{id}    numeric id (string), from counters/question_reports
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
  reports: 'question_reports',
} as const

export type OptionLabel = 'A' | 'B' | 'C'
export type Role = 'student' | 'editor' | 'admin'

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
export async function nextId(tx: Transaction, name: 'users' | 'question_reports') {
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
