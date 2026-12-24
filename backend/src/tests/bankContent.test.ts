import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'

// In-memory Firestore: the tests never touch a real Firebase project
process.env.FIRESTORE_IN_MEMORY = 'true'
process.env.NODE_ENV = 'test'
process.env.ADMIN_API_KEY = 'test-admin-key'
process.env.SESSION_COOKIE_NAME = 'exani_session_test'
process.env.SEED_ADMIN_EMAIL = 'admin@test.local'
process.env.SEED_ADMIN_PASSWORD = 'Test-Admin-Pass-9'
process.env.SEED_STUDENT_EMAIL = 'student@test.local'
process.env.SEED_STUDENT_PASSWORD = 'Test-Student-Pass-9'

const { createApp } = await import('../app.js')
const { db } = await import('../db/firebase.js')
const { runSeed } = await import('../db/seed.js')
const { loadQuestionBank } = await import('../db/questionBank.js')
const { OFFICIAL_AREAS } = await import('../db/catalog.js')
const { uploadQuestionBank } = await import('../services/bankSeeder.js')
const { getBank } = await import('../services/bank.js')
const { selectFullAreaQuestions } = await import('../services/examBuilder.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore

const loaded = loadQuestionBank()
const bySlug = new Map(loaded.questions.map((q) => [q.slug, q]))
const range = (prefix: string, from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => `${prefix}-${String(from + i).padStart(3, '0')}`)

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loaded)
})

afterAll(() => memory.clear())

describe('question bank content (fases 5 a 10)', () => {
  it('loads without errors', () => {
    expect(loaded.errors).toEqual([])
  })

  it('the retired questions are drafts and keep their slug', () => {
    const retired = [
      ...['mf-002', 'mf-003', 'mf-004', 'mf-005', 'mf-008', 'mf-009', 'mf-010', 'mf-011', 'mf-013', 'mf-014'],
      ...range('hi', 15, 20), ...range('fs', 13, 17), 'de-021', 'de-023', 'de-024', ...range('ri', 1, 30),
    ]
    for (const slug of retired) expect(bySlug.get(slug)?.status, slug).toBe('draft')
  })

  it('the moved questions are in their new subarea', () => {
    const moved: Record<string, string> = {
      'pm-014': 'matematizacion', 'pm-015': 'matematizacion',
      'pm-019': 'comprension-matematica', 'pm-020': 'comprension-matematica', 'pm-026': 'comprension-matematica',
      'pm-027': 'comprension-matematica', 'pm-029': 'comprension-matematica',
      'ps-007': 'aportaciones-psicologia', 'pr-038': 'bioquimica-biologia-molecular',
      'mf-006': 'interes-simple', 'mf-007': 'interes-simple', 'mf-012': 'interes-simple',
    }
    for (const [slug, sub] of Object.entries(moved)) {
      expect(bySlug.get(slug)?.subareaSlug, slug).toBe(sub)
      expect(bySlug.get(slug)?.status, slug).toBe('active')
    }
  })

  it('every subarea has at least its quota of active questions', () => {
    for (const area of OFFICIAL_AREAS) {
      for (const sub of area.subareas ?? []) {
        const active = loaded.questions.filter((q) => q.areaSlug === area.slug && q.subareaSlug === sub.slug && q.status === 'active').length
        expect(active, `${area.slug}/${sub.slug}`).toBeGreaterThanOrEqual(sub.questionQuota)
      }
    }
  })

  it('readings always add up to the exact quota of each subarea in a simulacro', async () => {
    const bank = await getBank()
    for (const area of bank.areas) {
      const rows = [...bank.questions.values()].filter((q) => q.area_slug === area.slug && q.status === 'active')
      for (let seed = 1; seed <= 20; seed++) {
        let s = seed
        const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647 }
        const { picked, warnings } = selectFullAreaQuestions(area, rows, random)
        expect(warnings, `${area.slug} seed ${seed}`).toEqual([])
        for (const sub of area.subareas) {
          expect(picked.filter((q) => q.subarea_slug === sub.slug), `${area.slug}/${sub.slug}`).toHaveLength(sub.question_quota)
        }
        // A reading enters whole
        const perPassage = new Map<string, number>()
        for (const q of picked) if (q.passage_id) perPassage.set(q.passage_id, (perPassage.get(q.passage_id) ?? 0) + 1)
        for (const [passage, n] of perPassage) expect(n, passage).toBe(rows.filter((q) => q.passage_id === passage).length)
      }
    }
  })

  it('every explanation agrees with the key and never names an option letter (options are shuffled)', () => {
    const letter = /(?:[Oo]pci[oó]n|[Ii]nciso|[Rr]espuesta|[Oo]ption|[Aa]nswer)\s+[«"(]?[ABC](?![\p{L}])|\(\s*[ABC]\s*\)|(?:^|\s)[ABC]\)\s|(?:^|\s)(?:la|el|las|los)\s+[ABC](?![\p{L}\d])/u
    for (const q of loaded.questions.filter((x) => x.status === 'active')) {
      for (const o of q.options) {
        const e = o.explanation.trim()
        expect(o.isCorrect ? /^(Correcta|Correct)\b/.test(e) : /^(Incorrecta|Incorrect)\b/.test(e), `${q.slug} ${o.label}`).toBe(true)
        expect(letter.test(e.replace(/\$[^$]*\$/g, '')), `${q.slug} ${o.label}: ${e}`).toBe(false)
      }
    }
  })

  it('an old attempt with retired questions can still be opened and reviewed', async () => {
    const agent = request.agent(createApp())
    const login = await agent.post('/api/auth/login').send({ email: 'student@test.local', password: 'Test-Student-Pass-9' })
    expect(login.status).toBe(200)
    const bank = await getBank()
    const retired = ['ri-001', 'hi-015', 'mf-002'].map((slug) => bank.questionBySlug.get(slug)!)
    const id = 'old-with-drafts'
    await db.collection('attempts').doc(id).set({
      id, user_id: login.body.user.id, folio: 'F', mode: 'practice', selected_module_slugs: ['redaccion'], include_english: false,
      status: 'in_progress', duration_seconds: null, started_at: Date.now() - 60_000, expires_at: null, submitted_at: null,
      raw_score: null, max_evaluable_score: null, estimated_index: null, english_score: null, english_total: null, english_level: null,
      config_json: null,
      items: retired.map((q, i) => ({ question_id: q.id, position: i + 1, option_order: ['A', 'B', 'C'], selected_option: 'A', is_flagged: false, updated_at: Date.now() })),
    })
    const open = await agent.get(`/api/attempts/${id}`)
    expect(open.status).toBe(200)
    expect(open.body.questions.map((q: { id: string }) => q.id)).toEqual(['ri-001', 'hi-015', 'mf-002'])
    const submit = await agent.post(`/api/attempts/${id}/submit`).send({})
    expect(submit.status).toBe(200)
    expect(submit.body.report.questions).toHaveLength(3)
  })
})
