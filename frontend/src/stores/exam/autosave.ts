import type { AnswerBatchEntry, PendingAnswer } from '../../services/examService'
import type { PendingSaves } from './persistence'

// Answers are queued and sent together instead of one Firestore write per click (Spark daily quota)
export const AUTOSAVE_INTERVAL_MS = 25_000

let flushTimer: number | null = null
let inflightSave: Promise<void> | null = null
// Changes taken from the queue and not yet confirmed by the server (one batch or one submit)
let inflightChanges: PendingSaves | null = null

export function trackInflight(attemptId: string, items: Record<string, PendingAnswer>) {
  inflightChanges = Object.keys(items).length ? { attemptId, items } : null
}
export function clearInflight() { inflightChanges = null }
export function getInflight() { return inflightChanges }

export function toEntries(items: Record<string, PendingAnswer>): AnswerBatchEntry[] {
  return Object.entries(items).map(([questionId, patch]) => ({ questionId, ...patch }))
}

/** Adds a change to the queue of `attemptId` (a queue of another attempt is replaced). */
export function queueChange(pending: PendingSaves | null, attemptId: string, questionId: string, patch: PendingAnswer): PendingSaves {
  const next = pending?.attemptId === attemptId ? pending : { attemptId, items: {} }
  next.items[questionId] = { ...next.items[questionId], ...patch }
  return next
}

/** Changes that could not be delivered, put back without overwriting newer ones queued meanwhile. */
export function mergeUndelivered(pending: PendingSaves | null, attemptId: string, items: Record<string, PendingAnswer>): PendingSaves | null {
  if (!Object.keys(items).length) return pending
  const current = pending?.attemptId === attemptId ? pending.items : {}
  const merged: Record<string, PendingAnswer> = { ...items }
  for (const [id, patch] of Object.entries(current)) merged[id] = { ...merged[id], ...patch }
  return { attemptId, items: merged }
}

/** Runs `flush` once after the autosave interval; a timer already scheduled is kept. */
export function scheduleFlush(flush: () => void) {
  if (flushTimer !== null) return
  flushTimer = window.setTimeout(() => {
    flushTimer = null
    flush()
  }, AUTOSAVE_INTERVAL_MS)
}

export function cancelFlush() {
  if (flushTimer !== null) window.clearTimeout(flushTimer)
  flushTimer = null
}

/** Waits until no batch is in flight, so later requests (submit) never race an earlier save. */
export async function settleSaves() {
  while (inflightSave) await inflightSave
}

/** Runs one save as the batch in flight. */
export async function runSave(save: () => Promise<void>) {
  inflightSave = save()
  try {
    await inflightSave
  } finally {
    inflightSave = null
  }
}
