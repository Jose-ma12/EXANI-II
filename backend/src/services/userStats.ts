import type { Transaction } from 'firebase-admin/firestore'
import { COL, col, nowIso, type AttemptDoc, type AttemptSummary, type UserStatsDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { isClosedAttempt, summarizeAttempt } from './attemptStats.js'
import { getBank, type Bank } from './bank.js'

/*
 * History metrics per user, kept in user_stats/{userId}. finalizeAttempt adds each attempt in the same
 * transaction that closes it (a closed attempt is never finalized again, so nothing is counted twice).
 * The document is built once from every attempt when it does not exist yet (accounts older than this
 * collection), and the metrics are rendered from it with the current catalog names, as before.
 */

export const statsRef = (userId: number) => col(COL.userStats).doc(String(userId))

// Fields read to rebuild the stats: never the per-question items, except for attempts without a summary
const METRIC_FIELDS = ['status', 'mode', 'estimated_index', 'english_level', 'started_at', 'submitted_at', 'summary'] as const
type MetricRow = Pick<AttemptDoc, (typeof METRIC_FIELDS)[number]> & { id: string }

/** Summaries saved back while rebuilding; the rest of a larger backlog is still counted, just not saved. */
const MAX_SUMMARY_WRITES = 400

/*
 * 2: the average and best index only count simulacros (a practice has no 700–1,300 index). A document of an
 * older version is rebuilt once from the attempts, so nothing is counted twice.
 */
export const STATS_VERSION = 2
const isCurrent = (stats: UserStatsDoc) => (stats.version ?? 1) >= STATS_VERSION

function emptyStats(userId: number): UserStatsDoc {
  return {
    version: STATS_VERSION,
    user_id: userId, completed: 0, index_sum: 0, index_count: 0, best_index: null,
    last_english_level: null, last_english_at: null, subareas: [], updated_at: nowIso(),
  }
}

/** Adds one closed attempt (with its summary) to the stats. */
export function addAttemptToStats(stats: UserStatsDoc, attempt: MetricRow, summary: AttemptSummary | null | undefined) {
  stats.completed += 1
  if (attempt.mode === 'full' && typeof attempt.estimated_index === 'number') {
    stats.index_sum += attempt.estimated_index
    stats.index_count += 1
    stats.best_index = stats.best_index === null ? attempt.estimated_index : Math.max(stats.best_index, attempt.estimated_index)
  }
  if (attempt.english_level) {
    const at = Number(attempt.submitted_at ?? attempt.started_at)
    if (stats.last_english_at === null || at > stats.last_english_at) {
      stats.last_english_level = attempt.english_level
      stats.last_english_at = at
    }
  }
  for (const s of summary?.bySubarea ?? []) {
    const row = stats.subareas.find((r) => r.areaSlug === s.areaSlug && r.subareaSlug === s.subareaSlug)
    // A summary saved before "answered" existed counts its total as answered
    const answered = s.answered ?? s.total
    if (row) { row.correct += s.correct; row.total += s.total; row.answered = (row.answered ?? row.total - s.total) + answered; continue }
    stats.subareas.push({ areaSlug: s.areaSlug, areaName: s.areaName, subareaSlug: s.subareaSlug, subareaName: s.subareaName, correct: s.correct, total: s.total, answered })
  }
  stats.updated_at = nowIso()
  return stats
}

/**
 * Inside finalizeAttempt's transaction: reads the stats (call before any write) and returns the write
 * that adds the attempt, or nothing when the stats do not exist yet (the first rebuild will count it).
 */
export async function readStatsForFinalize(tx: Transaction, userId: number) {
  const ref = statsRef(userId)
  const snap = await tx.get(ref)
  if (!snap.exists) return null
  const stats = snap.data() as UserStatsDoc
  // An outdated document is rebuilt from every attempt on its next read, this one included
  if (!isCurrent(stats)) return null
  return (attempt: AttemptDoc) => tx.set(ref, addAttemptToStats(stats, attempt, attempt.summary))
}

/**
 * Builds the stats from every attempt of the user, once. It runs in a transaction that also reads the
 * stats document, so an attempt finalized meanwhile is either included here or added by finalizeAttempt.
 * Attempts without a summary are read whole and their summary is saved, so they are never read again.
 */
async function rebuildStats(userId: number, bank: Bank) {
  return db.runTransaction(async (tx) => {
    const ref = statsRef(userId)
    const existing = await tx.get(ref)
    if (existing.exists && isCurrent(existing.data() as UserStatsDoc)) return existing.data() as UserStatsDoc

    const snap = await tx.get(col(COL.attempts).where('user_id', '==', userId).select(...METRIC_FIELDS))
    const closed = snap.docs.map((d) => ({ ...(d.data() as Omit<MetricRow, 'id'>), id: d.id })).filter(isClosedAttempt)
    const legacy = closed.filter((a) => !a.summary)
    const legacySummaries = new Map<string, AttemptSummary>()
    for (let i = 0; i < legacy.length; i += 100) {
      const docs = await tx.getAll(...legacy.slice(i, i + 100).map((a) => col(COL.attempts).doc(a.id)))
      for (const d of docs) if (d.exists) legacySummaries.set(d.id, summarizeAttempt(d.data() as AttemptDoc, bank))
    }

    const stats = emptyStats(userId)
    for (const a of closed) addAttemptToStats(stats, a, a.summary ?? legacySummaries.get(a.id))
    tx.set(ref, stats)
    let saved = 0
    for (const [id, summary] of legacySummaries) {
      if (saved++ >= MAX_SUMMARY_WRITES) break
      tx.update(col(COL.attempts).doc(id), { summary })
    }
    return stats
  })
}

export async function getUserStats(userId: number, bank: Bank) {
  const snap = await statsRef(userId).get()
  return snap.exists && isCurrent(snap.data() as UserStatsDoc) ? (snap.data() as UserStatsDoc) : rebuildStats(userId, bank)
}

interface AccuracyRow { areaSlug: string; areaName: string; correct: number; total: number; percent: number }

/** The metrics of GET /attempts. Names come from the current catalog; diagnostic English is left out of accuracy. */
export function renderMetrics(stats: UserStatsDoc, bank: Bank) {
  const order = (areaSlug: string, subareaSlug: string) => {
    const area = bank.areaBySlug.get(areaSlug)
    const sub = area?.subareas.find((x) => x.slug === subareaSlug)
    return [area?.sort_order ?? Number.MAX_SAFE_INTEGER, sub?.sort_order ?? Number.MAX_SAFE_INTEGER] as const
  }
  // Catalog order, so the rows no longer depend on the order the attempts were read in
  const rows = [...stats.subareas].sort((a, b) => {
    const [aa, as] = order(a.areaSlug, a.subareaSlug)
    const [ba, bs] = order(b.areaSlug, b.subareaSlug)
    return aa - ba || as - bs || a.areaSlug.localeCompare(b.areaSlug) || a.subareaSlug.localeCompare(b.subareaSlug)
  })

  const groups = new Map<string, AccuracyRow & { kind: string; subareaName: string; subareaSlug: string; answered: number }>()
  for (const s of rows) {
    const area = bank.areaBySlug.get(s.areaSlug)
    if (area?.is_diagnostic) continue
    const subareaName = area?.subareas.find((x) => x.slug === s.subareaSlug)?.name ?? s.subareaName
    const key = `${s.areaSlug}|${subareaName}`
    const g = groups.get(key) ?? { areaSlug: s.areaSlug, areaName: area?.name ?? s.areaName, kind: area?.kind ?? 'modulo', subareaName, subareaSlug: s.subareaSlug, correct: 0, total: 0, answered: 0, percent: 0 }
    g.correct += s.correct
    g.total += s.total
    g.answered += s.answered ?? s.total
    groups.set(key, g)
  }

  const byAreaMap = new Map<string, AccuracyRow & { kind: string }>()
  const accuracyBySubarea: (AccuracyRow & { subareaName: string; subareaSlug: string; answered: number })[] = []
  for (const r of groups.values()) {
    const percent = r.total ? (r.correct / r.total) * 100 : 0
    accuracyBySubarea.push({ areaSlug: r.areaSlug, areaName: r.areaName, subareaName: r.subareaName, subareaSlug: r.subareaSlug, correct: r.correct, total: r.total, answered: r.answered, percent })
    const prev = byAreaMap.get(r.areaSlug) ?? { areaSlug: r.areaSlug, areaName: r.areaName, kind: r.kind, correct: 0, total: 0, percent: 0 }
    prev.correct += r.correct; prev.total += r.total; byAreaMap.set(r.areaSlug, prev)
  }
  const accuracyByArea = [...byAreaMap.values()].map((a) => ({ ...a, percent: a.total ? (a.correct / a.total) * 100 : 0 }))

  return {
    totalCompleted: stats.completed,
    averageIndex: stats.index_count ? Math.round(stats.index_sum / stats.index_count) : null,
    bestIndex: stats.best_index,
    lastEnglishLevel: stats.last_english_level,
    accuracyByArea,
    accuracyBySubarea,
  }
}

/** Metrics over every attempt of the user (not only the current page): 1 read once the stats exist. */
export async function computeMetrics(userId: number) {
  const bank = await getBank()
  return renderMetrics(await getUserStats(userId, bank), bank)
}
