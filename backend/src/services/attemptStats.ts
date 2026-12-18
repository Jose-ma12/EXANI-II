import { COL, col, type AttemptDoc, type AttemptSummary, type ScoreTally } from '../db/collections.js'
import { getBank, type Bank } from './bank.js'
import { scoreItem } from './scoring.js'

export const isClosedAttempt = (a: Pick<AttemptDoc, 'status'>) => a.status === 'completed' || a.status === 'expired'

/** Light summary of a finalized attempt: what dashboards need, without the per-question items. */
export function summarizeAttempt(attempt: AttemptDoc, bank: Bank): AttemptSummary {
  const evaluable: ScoreTally = { correct: 0, total: 0 }
  let english: ScoreTally | null = null
  const byArea = new Map<string, AttemptSummary['byArea'][number]>()
  const bySub = new Map<string, AttemptSummary['bySubarea'][number]>()

  for (const item of attempt.items) {
    const q = bank.questions.get(item.question_id)
    const area = q ? bank.areaBySlug.get(q.area_slug) : undefined
    if (!q || !area) continue
    const ok = scoreItem(q, item.selected_option).isCorrect ? 1 : 0
    if (area.is_diagnostic) {
      english ??= { correct: 0, total: 0 }
      english.correct += ok
      english.total += 1
    } else {
      evaluable.correct += ok
      evaluable.total += 1
    }
    const a = byArea.get(area.slug) ?? { areaSlug: area.slug, areaName: area.name, kind: area.kind, correct: 0, total: 0 }
    a.correct += ok; a.total += 1; byArea.set(area.slug, a)
    const sub = area.subareas.find((s) => s.slug === q.subarea_slug)
    const key = `${area.slug}|${q.subarea_slug}`
    const s = bySub.get(key) ?? { areaSlug: area.slug, areaName: area.name, subareaSlug: q.subarea_slug, subareaName: sub?.name ?? q.subarea_slug, correct: 0, total: 0 }
    s.correct += ok; s.total += 1; bySub.set(key, s)
  }

  const durationSeconds = attempt.submitted_at && attempt.started_at
    ? Math.max(0, Math.round((Number(attempt.submitted_at) - Number(attempt.started_at)) / 1000))
    : null
  return { evaluable, english, durationSeconds, byArea: [...byArea.values()], bySubarea: [...bySub.values()] }
}

export const percent = (t: ScoreTally | null | undefined) => (t && t.total > 0 ? Math.round((t.correct / t.total) * 1000) / 10 : null)

/** Score used for alerts and assignment results: evaluable percent, or English when nothing else was evaluated. */
export function attemptPercent(summary: AttemptSummary | null | undefined) {
  if (!summary) return null
  return percent(summary.evaluable) ?? percent(summary.english)
}

/** Attempt without its items (dashboards never need the individual answers). */
export interface AttemptLite {
  id: string
  userId: number
  mode: AttemptDoc['mode']
  status: AttemptDoc['status']
  startedAt: number
  submittedAt: number | null
  selectedModuleSlugs: string[]
  includeEnglish: boolean
  assignmentId: string | null
  estimatedIndex: number | null
  summary: AttemptSummary | null
}

function toLite(a: AttemptDoc, bank: Bank): AttemptLite {
  const closed = isClosedAttempt(a)
  const assignmentId = typeof a.config_json?.assignmentId === 'string' ? a.config_json.assignmentId : null
  return {
    id: a.id,
    userId: Number(a.user_id),
    mode: a.mode,
    status: a.status,
    startedAt: Number(a.started_at),
    submittedAt: a.submitted_at ? Number(a.submitted_at) : null,
    selectedModuleSlugs: a.selected_module_slugs ?? [],
    includeEnglish: !!a.include_english,
    assignmentId,
    estimatedIndex: a.estimated_index ?? null,
    // Older attempts have no stored summary: it is computed from the items already read (no extra reads)
    summary: closed ? (a.summary ?? summarizeAttempt(a, bank)) : null,
  }
}

/*
 * Per-student cache of attempts. Teacher dashboards reload often; without it every reload would re-read
 * every attempt of the group. Entries expire after 2 minutes and are dropped as soon as the student
 * creates or finalizes an attempt in this process.
 */
const ATTEMPTS_TTL_MS = 2 * 60_000
const attemptsCache = new Map<number, { at: number; attempts: AttemptLite[] }>()

export function invalidateUserAttempts(userId: number) {
  attemptsCache.delete(Number(userId))
}

/** Drops every cached entry (tests reset the store between cases). */
export function clearAttemptsCache() {
  attemptsCache.clear()
}

export async function getAttemptsForUsers(userIds: number[]): Promise<Map<number, AttemptLite[]>> {
  const now = Date.now()
  const result = new Map<number, AttemptLite[]>()
  const missing: number[] = []
  for (const id of new Set(userIds.map(Number))) {
    const hit = attemptsCache.get(id)
    if (hit && now - hit.at < ATTEMPTS_TTL_MS) result.set(id, hit.attempts)
    else missing.push(id)
  }
  if (missing.length) {
    const bank = await getBank()
    for (const id of missing) result.set(id, [])
    // Firestore allows up to 30 values in an 'in' filter (single-field index, no composite needed)
    for (let i = 0; i < missing.length; i += 30) {
      const chunk = missing.slice(i, i + 30)
      const snap = await col(COL.attempts).where('user_id', 'in', chunk).get()
      for (const d of snap.docs) {
        const lite = toLite(d.data() as AttemptDoc, bank)
        result.get(lite.userId)?.push(lite)
      }
    }
    for (const id of missing) {
      const list = result.get(id)!.sort((a, b) => b.startedAt - a.startedAt)
      attemptsCache.set(id, { at: now, attempts: list })
    }
  }
  return result
}

/** Aggregated accuracy by area and subarea over a set of closed attempts (diagnostic English kept apart). */
export function aggregateAccuracy(attempts: AttemptLite[]) {
  const areas = new Map<string, { areaSlug: string; areaName: string; kind: string } & ScoreTally>()
  const subareas = new Map<string, { areaSlug: string; areaName: string; subareaSlug: string; subareaName: string } & ScoreTally>()
  const english: ScoreTally = { correct: 0, total: 0 }
  for (const a of attempts) {
    if (!a.summary) continue
    if (a.summary.english) { english.correct += a.summary.english.correct; english.total += a.summary.english.total }
    for (const r of a.summary.byArea) {
      if (r.kind === 'diagnostico') continue
      const g = areas.get(r.areaSlug) ?? { areaSlug: r.areaSlug, areaName: r.areaName, kind: r.kind, correct: 0, total: 0 }
      g.correct += r.correct; g.total += r.total; areas.set(r.areaSlug, g)
    }
    const diagnostic = new Set(a.summary.byArea.filter((r) => r.kind === 'diagnostico').map((r) => r.areaSlug))
    for (const r of a.summary.bySubarea) {
      if (diagnostic.has(r.areaSlug)) continue
      const key = `${r.areaSlug}|${r.subareaSlug}`
      const g = subareas.get(key) ?? { ...r, correct: 0, total: 0 }
      g.correct += r.correct; g.total += r.total; subareas.set(key, g)
    }
  }
  // Weakest first: that is what a teacher needs to reinforce
  const byPercent = <T extends ScoreTally>(list: T[]) => list.map((x) => ({ ...x, percent: percent(x) ?? 0 })).sort((a, b) => a.percent - b.percent)
  return {
    areas: byPercent([...areas.values()]),
    subareas: byPercent([...subareas.values()]),
    english: english.total > 0 ? { ...english, percent: percent(english)! } : null,
  }
}
