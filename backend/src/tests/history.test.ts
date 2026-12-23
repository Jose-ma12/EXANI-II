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
const { uploadQuestionBank } = await import('../services/bankSeeder.js')
const { getBank } = await import('../services/bank.js')
const { HISTORY_PAGE_SIZE } = await import('../routes/attemptRoutes.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore
type AttemptDoc = import('../db/collections.js').AttemptDoc
type AttemptSummary = import('../db/collections.js').AttemptSummary

const app = createApp()
const PASSWORD = 'Password123!'

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
})

afterAll(() => memory.clear())

let seq = 0
async function register() {
  seq++
  const agent = request.agent(app)
  const email = `historial${seq}@test.local`
  const res = await agent.post('/api/auth/register').send({ name: `Historial ${seq}`, email, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  return { agent, email, userId: res.body.user.id as number }
}

/** A real finished practice attempt: two answers sent, the rest blank. */
async function finishPractice(agent: ReturnType<typeof request.agent>) {
  const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
  expect(create.status).toBe(201)
  const id = create.body.attempt.id as string
  const [q1, q2] = create.body.questions as { id: string }[]
  const submit = await agent.post(`/api/attempts/${id}/submit`).send({
    answers: [{ questionId: q1!.id, selectedOption: 'A' }, { questionId: q2!.id, selectedOption: 'B' }],
  })
  expect(submit.status).toBe(200)
  return id
}

/** Open attempts inserted directly, with distinct start times (they do not affect the metrics). */
async function insertOpenAttempts(userId: number, n: number, startAt: number) {
  const ids: string[] = []
  for (let i = 0; i < n; i++) {
    const id = `open-${userId}-${i}`
    ids.push(id)
    await db.collection('attempts').doc(id).set({
      id, user_id: userId, folio: 'F', mode: 'practice', selected_module_slugs: ['calculo'], include_english: false,
      status: 'in_progress', duration_seconds: null, started_at: startAt + i, expires_at: null, submitted_at: null,
      raw_score: null, max_evaluable_score: null, estimated_index: null, english_score: null, english_total: null,
      english_level: null, config_json: null, items: [],
    })
  }
  return ids
}

describe('GET /attempts pagination', () => {
  it('returns 20 per page, newest first, with a cursor until the last page', async () => {
    const { agent, userId } = await register()
    await insertOpenAttempts(userId, 45, 1_000)
    // Two attempts share a start time: the cursor still neither repeats nor skips them
    await insertOpenAttempts(userId, 1, 1_000).then(() => db.collection('attempts').doc(`open-${userId}-0`).update({ started_at: 1_001 }))

    const seen: { id: string; startedAt: number }[] = []
    let cursor: string | null = null
    let pages = 0
    do {
      const res = await agent.get('/api/attempts').query(cursor ? { cursor } : {})
      expect(res.status).toBe(200)
      expect(res.body.attempts.length).toBeLessThanOrEqual(HISTORY_PAGE_SIZE)
      // Metrics only come with the first page
      expect('metrics' in res.body).toBe(pages === 0)
      seen.push(...res.body.attempts)
      cursor = res.body.nextCursor
      pages++
    } while (cursor && pages < 10)

    expect(pages).toBe(3)
    expect(seen.map((a) => a.id).length).toBe(45)
    expect(new Set(seen.map((a) => a.id)).size).toBe(45)
    const starts = seen.map((a) => a.startedAt)
    expect(starts).toEqual([...starts].sort((a, b) => b - a))
    // List rows never carry the per-question items
    expect(seen.every((a) => !('items' in a))).toBe(true)
  })

  it('rejects a cursor that belongs to another user', async () => {
    const a = await register()
    const b = await register()
    const [foreign] = await insertOpenAttempts(b.userId, 1, 5_000)
    const res = await a.agent.get('/api/attempts').query({ cursor: foreign })
    expect(res.status).toBe(400)
  })

  it('computes metrics over every attempt, including old ones without a stored summary', async () => {
    const { agent, userId } = await register()
    const ids = [await finishPractice(agent), await finishPractice(agent)]
    // An older finalized attempt without summary (pre teacher panel): a copy of the first one
    const legacy = (await db.collection('attempts').doc(ids[0]!).get()).data() as AttemptDoc
    await db.collection('attempts').doc('legacy-1').set({ ...legacy, id: 'legacy-1', started_at: 10, summary: null })
    // Enough open attempts on top that the finished ones are not on the first page
    await insertOpenAttempts(userId, 25, Date.now() + 60_000)

    const res = await agent.get('/api/attempts')
    expect(res.body.attempts.every((a: { status: string }) => a.status === 'in_progress')).toBe(true)
    const m = res.body.metrics
    expect(m.totalCompleted).toBe(3)

    const summaries = await Promise.all(ids.map(async (id) => (await db.collection('attempts').doc(id).get()).get('summary') as AttemptSummary))
    const expected = [...summaries, summaries[0]!]
    const bank = await getBank()
    for (const sub of bank.areaBySlug.get('calculo')!.subareas) {
      const row = m.accuracyBySubarea.find((r: { areaSlug: string; subareaName: string }) => r.areaSlug === 'calculo' && r.subareaName === sub.name)
      const tally = (k: 'correct' | 'total') => expected.reduce((n, s) => n + (s.bySubarea.find((x) => x.subareaSlug === sub.slug)?.[k] ?? 0), 0)
      expect(row).toMatchObject({ correct: tally('correct'), total: tally('total') })
    }
    const area = m.accuracyByArea.find((r: { areaSlug: string }) => r.areaSlug === 'calculo')
    expect(area.total).toBe(expected.reduce((n, s) => n + s.evaluable.total, 0))
  })
})

describe('login session cleanup', () => {
  it('deletes the expired sessions of that user and keeps the valid ones', async () => {
    const { email, userId } = await register()
    const other = await register()
    const sessions = db.collection('sessions')
    const past = Date.now() - 1_000
    await sessions.doc('expired-1').set({ user_id: userId, token_hash: 'expired-1', expires_at: past, created_at: '' })
    await sessions.doc('expired-2').set({ user_id: userId, token_hash: 'expired-2', expires_at: past - 10_000, created_at: '' })
    await sessions.doc('valid-1').set({ user_id: userId, token_hash: 'valid-1', expires_at: Date.now() + 3_600_000, created_at: '' })
    await sessions.doc('other-expired').set({ user_id: other.userId, token_hash: 'other-expired', expires_at: past, created_at: '' })

    const login = await request(app).post('/api/auth/login').send({ email, password: PASSWORD })
    expect(login.status).toBe(200)

    expect((await sessions.doc('expired-1').get()).exists).toBe(false)
    expect((await sessions.doc('expired-2').get()).exists).toBe(false)
    expect((await sessions.doc('valid-1').get()).exists).toBe(true)
    // Other users' sessions are untouched
    expect((await sessions.doc('other-expired').get()).exists).toBe(true)
  })
})
