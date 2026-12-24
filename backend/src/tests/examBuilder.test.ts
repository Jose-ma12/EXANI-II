import { describe, expect, it } from 'vitest'

// examBuilder loads the bank module; keep any Firestore access in memory
process.env.FIRESTORE_IN_MEMORY = 'true'
process.env.NODE_ENV = 'test'

const { buildAttemptQuestions, rankBySeen, selectFullAreaQuestions } = await import('../services/examBuilder.js')
const { seedCatalog } = await import('../db/seed.js')
const { loadQuestionBank } = await import('../db/questionBank.js')
const { uploadQuestionBank } = await import('../services/bankSeeder.js')
const { getBank } = await import('../services/bank.js')
type AreaDoc = import('../db/collections.js').AreaDoc
type QuestionDoc = import('../db/collections.js').QuestionDoc

const area: AreaDoc = {
  slug: 'lectora', name: 'Comprensión lectora', kind: 'transversal', is_module: false, is_general: false,
  is_standalone: false, is_diagnostic: false, question_quota: 30, description: '', sort_order: 1,
  subareas: [
    { slug: 'estudio', name: 'Estudio', question_quota: 12, sort_order: 1 },
    { slug: 'literario', name: 'Literario', question_quota: 12, sort_order: 2 },
    { slug: 'social', name: 'Social', question_quota: 6, sort_order: 3 },
  ],
}

let seq = 0
function q(subarea: string, passage: string | null): QuestionDoc {
  seq++
  return {
    id: `id-${seq}`, slug: `q-${String(seq).padStart(3, '0')}`, area_slug: 'lectora', subarea_slug: subarea, topic: '',
    passage_id: passage, prompt: `p${seq}`, image_url: null, difficulty: 'medium', status: 'active', created_at: '',
    options: [],
  }
}
const reading = (subarea: string, passage: string, n: number) => Array.from({ length: n }, () => q(subarea, passage))

// More questions than the quota in every subarea: 6 readings of 4 in estudio (24 vs 12),
// readings of 4 plus loose questions in literario, and readings of 3 in social
const bank: QuestionDoc[] = [
  ...['e1', 'e2', 'e3', 'e4', 'e5', 'e6'].flatMap((p) => reading('estudio', p, 4)),
  ...['l1', 'l2', 'l3'].flatMap((p) => reading('literario', p, 4)),
  ...Array.from({ length: 7 }, () => q('literario', null)),
  ...['s1', 's2', 's3', 's4'].flatMap((p) => reading('social', p, 3)),
]
// Interleave the bank so a reading's questions are not adjacent in the input
const shuffledInput = [...bank].sort((a, b) => (a.id.length - b.id.length) || b.id.localeCompare(a.id))

/** Small deterministic PRNG so every seed gives a different but reproducible draw. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('selectFullAreaQuestions', () => {
  it('fills each subarea quota with whole, contiguous readings and no repeats', () => {
    const seenSets = new Set<string>()
    for (let seed = 1; seed <= 50; seed++) {
      const { picked, warnings } = selectFullAreaQuestions(area, shuffledInput, mulberry32(seed))
      expect(warnings).toEqual([])
      expect(picked).toHaveLength(30)
      expect(new Set(picked.map((p) => p.id)).size).toBe(30)

      const count = (s: string) => picked.filter((p) => p.subarea_slug === s).length
      expect([count('estudio'), count('literario'), count('social')]).toEqual([12, 12, 6])
      // Subareas keep the catalog order
      const order = picked.map((p) => p.subarea_slug).filter((s, i, arr) => s !== arr[i - 1])
      expect(order).toEqual(['estudio', 'literario', 'social'])

      for (const passage of new Set(picked.map((p) => p.passage_id).filter((p): p is string => !!p))) {
        const positions = picked.flatMap((p, i) => (p.passage_id === passage ? [i] : []))
        const all = bank.filter((b) => b.passage_id === passage)
        // Complete, contiguous and ordered by slug
        expect(positions).toHaveLength(all.length)
        expect(positions.at(-1)! - positions[0]!).toBe(all.length - 1)
        expect(positions.map((i) => picked[i]!.slug)).toEqual(all.map((b) => b.slug).sort())
      }
      seenSets.add(picked.map((p) => p.id).sort().join(','))
    }
    // The draw is random, not a fixed subset
    expect(seenSets.size).toBeGreaterThan(1)
  })

  it('builds a full exam from the real bank with every subarea quota and contiguous readings', async () => {
    await seedCatalog()
    await uploadQuestionBank(loadQuestionBank())
    const bank = await getBank()
    const { questions, warnings, coverage } = await buildAttemptQuestions({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true })
    expect(warnings).toEqual([])
    expect(coverage.map((c) => c.areaSlug)).toEqual(['lectora', 'redaccion', 'matematica', 'calculo', 'fisica', 'ingles'])
    expect(new Set(questions.map((x) => x.questionId)).size).toBe(questions.length)
    for (const slug of ['lectora', 'redaccion', 'matematica', 'calculo', 'fisica', 'ingles']) {
      for (const sub of bank.areaBySlug.get(slug)!.subareas) {
        const n = questions.filter((x) => x.areaSlug === slug && bank.questions.get(x.questionId)!.subarea_slug === sub.slug).length
        expect(n, `${slug}/${sub.slug}`).toBe(sub.question_quota)
      }
    }
    for (const passage of new Set(questions.map((x) => x.passageId).filter((p): p is string => !!p))) {
      const positions = questions.flatMap((x, i) => (x.passageId === passage ? [i] : []))
      const all = [...bank.questions.values()].filter((x) => x.passage_id === passage && x.status === 'active')
      expect(positions).toHaveLength(all.length)
      expect(positions.at(-1)! - positions[0]!).toBe(all.length - 1)
    }
  })

  it('uses the closest total under the quota and warns when no exact combination exists', () => {
    // Only readings of 4 in a subarea with quota 6: the best reachable total is 4
    const onlyFours: AreaDoc = { ...area, question_quota: 6, subareas: [{ slug: 'social', name: 'Social', question_quota: 6, sort_order: 1 }] }
    const rows = ['x1', 'x2'].flatMap((p) => reading('social', p, 4))
    const { picked, warnings } = selectFullAreaQuestions(onlyFours, rows, mulberry32(7))
    expect(picked).toHaveLength(4)
    expect(new Set(picked.map((p) => p.passage_id)).size).toBe(1)
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain('Social')
  })
})

describe('unseen questions first (Fase 2)', () => {
  it('two simulacros in a row do not repeat a question while unseen ones remain', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const first = selectFullAreaQuestions(area, shuffledInput, mulberry32(seed)).picked
      const seen = new Map(first.map((x) => [x.id, 10]))
      const second = selectFullAreaQuestions(area, shuffledInput, mulberry32(seed + 1000), rankBySeen(seen)).picked
      for (const sub of area.subareas) {
        const firstIds = new Set(first.filter((x) => x.subarea_slug === sub.slug).map((x) => x.id))
        const unseen = bank.filter((x) => x.subarea_slug === sub.slug && !firstIds.has(x.id))
        const secondIds = new Set(second.filter((x) => x.subarea_slug === sub.slug).map((x) => x.id))
        // Every subarea keeps its quota, and the unseen questions are all used before repeating any
        expect(secondIds.size, `${sub.slug} seed ${seed}`).toBe(sub.question_quota)
        const expectedUnseen = Math.min(unseen.length, sub.question_quota)
        expect(unseen.filter((x) => secondIds.has(x.id)).length, `${sub.slug} seed ${seed}`).toBe(expectedUnseen)
      }
    }
  })

  it('prefers the questions seen longest ago when it has to repeat', () => {
    const rows = ['a', 'b', 'c'].flatMap((p) => reading('social', p, 3))
    const social = { ...area, subareas: [area.subareas[2]!] }
    const recency = new Map<string, number>()
    rows.forEach((x) => recency.set(x.id, x.passage_id === 'a' ? 1 : x.passage_id === 'b' ? 5 : 9))
    const picked = selectFullAreaQuestions(social, rows, mulberry32(7), rankBySeen(recency)).picked
    expect(new Set(picked.map((x) => x.passage_id))).toEqual(new Set(['a', 'b']))
  })
})
