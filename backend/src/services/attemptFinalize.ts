import { COL, col, type AttemptDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import type { AnswerBatchEntry } from '../schemas/examSchemas.js'
import { getBank, type Bank } from './bank.js'
import { freezeItemResults, scoreAttempt } from './scoring.js'
import { buildAttemptSnapshot, writeAttemptSnapshot } from './attemptSnapshot.js'
import { invalidateUserAttempts, summarizeAttempt } from './attemptStats.js'
import { readStatsForFinalize } from './userStats.js'

export function nowMs() { return Date.now() }

export const isClosed = (a: Pick<AttemptDoc, 'status'>) => a.status === 'completed' || a.status === 'expired'

/*
 * Answers still pending on the client when time runs out arrive with the final submit (or a last batched
 * save). The client stops accepting answers at the deadline, so this margin only gives a failed submit
 * time to be retried (every 15 s and on reconnect): during it no route closes the attempt without those
 * answers. After it, the attempt is closed with what the server already has.
 */
export const SUBMIT_GRACE_MS = 10 * 60_000

export const isPastDeadline = (a: Pick<AttemptDoc, 'expires_at'>, graceMs = 0) => !!a.expires_at && nowMs() >= Number(a.expires_at) + graceMs

/**
 * Applies answer/flag changes in order (the last entry for a question wins) and returns how many items
 * actually changed, so an unchanged batch costs no write. Unknown questions are reported, not fatal.
 */
export function applyEntries(attempt: AttemptDoc, entries: AnswerBatchEntry[], bank: Bank) {
  const items = new Map(attempt.items.map((i) => [i.question_id, i]))
  const ignored: string[] = []
  const changedIds = new Set<string>()
  const now = nowMs()
  for (const entry of entries) {
    const q = bank.questionBySlug.get(entry.questionId)
    const item = q ? items.get(q.id) : undefined
    if (!item) { ignored.push(entry.questionId); continue }
    const selected = entry.selectedOption !== undefined ? (entry.selectedOption ?? null) : (item.selected_option ?? null)
    const flagged = entry.isFlagged !== undefined ? entry.isFlagged : !!item.is_flagged
    if (selected === (item.selected_option ?? null) && flagged === !!item.is_flagged) continue
    item.selected_option = selected
    item.is_flagged = flagged
    item.updated_at = now
    changedIds.add(item.question_id)
  }
  return { changed: changedIds.size, ignored }
}

// Transaction so two concurrent submits/expirations of the same attempt score it only once.
// `pending` are the client's last unsaved answers: applied before scoring, in the same single write.
export async function finalizeAttempt(attemptId: string, status: 'completed' | 'expired', pending?: AnswerBatchEntry[]) {
  const bank = await getBank()
  return db.runTransaction(async (tx) => {
    const ref = col(COL.attempts).doc(attemptId)
    const snap = await tx.get(ref)
    if (!snap.exists) throw new Error('Intento no encontrado')
    const attempt = snap.data() as AttemptDoc
    if (isClosed(attempt)) return attempt
    // Read before any write; only an attempt closing now is added, so it is never counted twice
    const addToStats = attempt.user_id !== null ? await readStatsForFinalize(tx, attempt.user_id) : null
    if (pending?.length && !isPastDeadline(attempt, SUBMIT_GRACE_MS)) applyEntries(attempt, pending, bank)
    // Correct option and result are stored per item, so later bank edits never change this attempt
    freezeItemResults(attempt, bank)
    // What the student saw (prompts, options, explanations, readings), so the review never follows bank edits
    const snapshot = buildAttemptSnapshot(attempt, bank)
    const result = scoreAttempt(attempt, bank, snapshot)
    const patch = {
      status,
      submitted_at: nowMs(),
      raw_score: result.totalCorrect,
      max_evaluable_score: result.totalEvaluable,
      estimated_index: result.estimatedIndex,
      english_score: result.englishDiagnostic?.correct ?? null,
      english_total: result.englishDiagnostic?.total ?? null,
      english_level: result.englishLevel,
    }
    // Light summary for teacher dashboards, so they never need to re-score attempts
    const summary = summarizeAttempt({ ...attempt, ...patch } as AttemptDoc, bank)
    tx.update(ref, { ...patch, items: attempt.items, summary })
    writeAttemptSnapshot(tx, snapshot)
    const closed = { ...attempt, ...patch, summary } as AttemptDoc
    addToStats?.(closed)
    return closed
  }).then((closed) => {
    if (closed.user_id !== null) invalidateUserAttempts(closed.user_id)
    return closed
  })
}

// Each one is a transaction (1 read + 1 write + stats): a long-abandoned account is closed over a few requests
export const MAX_EXPIRED_PER_REQUEST = 20

/**
 * Closes as 'expired' the open attempts among `rows` whose deadline plus the grace period has passed
 * (at most MAX_EXPIRED_PER_REQUEST per call). Returns the closed documents by id; the transaction in
 * finalizeAttempt guarantees an attempt is counted in user_stats only once.
 */
export async function expireOverdueAttempts(rows: Pick<AttemptDoc, 'id' | 'status' | 'expires_at'>[]) {
  const overdue = rows
    .filter((a) => (a.status === 'in_progress' || a.status === 'paused') && isPastDeadline(a, SUBMIT_GRACE_MS))
    .slice(0, MAX_EXPIRED_PER_REQUEST)
  const closed = new Map<string, AttemptDoc>()
  for (const a of overdue) closed.set(a.id, await finalizeAttempt(a.id, 'expired'))
  return closed
}
