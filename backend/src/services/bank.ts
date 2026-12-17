import { COL, col, type AreaDoc, type PassageDoc, type QuestionDoc } from '../db/collections.js'

/*
 * In-memory cache of the catalog, shared readings and question bank. Loading it costs one read per
 * document; afterwards building exams, scoring, the catalog and coverage stats cost zero Firestore reads.
 * Admin writes update the cache in place (write-through), so it never needs a full reload while the
 * process runs. `invalidateBank()` forces a reload (e.g. after `npm run seed:questions` from another machine).
 */
export interface Bank {
  areas: AreaDoc[]
  areaBySlug: Map<string, AreaDoc>
  questions: Map<string, QuestionDoc>
  questionBySlug: Map<string, QuestionDoc>
  passages: Map<string, PassageDoc>
  passageBySlug: Map<string, PassageDoc>
  /** Active questions per area slug. */
  activeCountByArea(): Map<string, number>
}

let loading: Promise<Bank> | null = null
let countsMemo: Map<string, number> | null = null

function buildBank(areas: AreaDoc[], questions: QuestionDoc[], passages: PassageDoc[]): Bank {
  areas.sort((a, b) => a.sort_order - b.sort_order || a.slug.localeCompare(b.slug))
  for (const a of areas) a.subareas.sort((x, y) => x.sort_order - y.sort_order)
  return {
    areas,
    areaBySlug: new Map(areas.map((a) => [a.slug, a])),
    questions: new Map(questions.map((q) => [q.id, q])),
    questionBySlug: new Map(questions.map((q) => [q.slug, q])),
    passages: new Map(passages.map((p) => [p.id, p])),
    passageBySlug: new Map(passages.map((p) => [p.slug, p])),
    activeCountByArea() {
      if (!countsMemo) {
        countsMemo = new Map()
        for (const q of this.questions.values()) {
          if (q.status === 'active') countsMemo.set(q.area_slug, (countsMemo.get(q.area_slug) ?? 0) + 1)
        }
      }
      return countsMemo
    },
  }
}

async function loadBank(): Promise<Bank> {
  const [areas, questions, passages] = await Promise.all([
    col(COL.areas).get(),
    col(COL.questions).get(),
    col(COL.passages).get(),
  ])
  countsMemo = null
  return buildBank(
    areas.docs.map((d) => d.data() as AreaDoc),
    questions.docs.map((d) => ({ ...(d.data() as QuestionDoc), id: d.id })),
    passages.docs.map((d) => ({ ...(d.data() as PassageDoc), id: d.id })),
  )
}

export function getBank(): Promise<Bank> {
  if (!loading) loading = loadBank().catch((err) => { loading = null; throw err })
  return loading
}

export function invalidateBank() {
  loading = null
  countsMemo = null
}

/** Write-through after a committed question write. */
export async function applyQuestion(q: QuestionDoc) {
  const bank = await getBank()
  const prev = bank.questions.get(q.id)
  if (prev && prev.slug !== q.slug) bank.questionBySlug.delete(prev.slug)
  bank.questions.set(q.id, q)
  bank.questionBySlug.set(q.slug, q)
  countsMemo = null
}

/** Write-through after a committed passage write. */
export async function applyPassage(p: PassageDoc) {
  const bank = await getBank()
  const prev = bank.passages.get(p.id)
  if (prev && prev.slug !== p.slug) bank.passageBySlug.delete(prev.slug)
  bank.passages.set(p.id, p)
  bank.passageBySlug.set(p.slug, p)
}

export async function removePassage(id: string) {
  const bank = await getBank()
  const prev = bank.passages.get(id)
  if (!prev) return
  bank.passages.delete(id)
  bank.passageBySlug.delete(prev.slug)
}

/** Write-through after the catalog seed. */
export async function applyAreas(areas: AreaDoc[]) {
  if (!loading) return // not loaded yet: the next getBank() reads the fresh catalog
  const bank = await getBank()
  for (const a of areas) bank.areaBySlug.set(a.slug, a)
  bank.areas.splice(0, bank.areas.length, ...[...bank.areaBySlug.values()].sort((a, b) => a.sort_order - b.sort_order || a.slug.localeCompare(b.slug)))
}
