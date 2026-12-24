import { beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'

/*
 * Transactions and queries against the official Firestore emulator (npm run test:emulator), to check what
 * the in-memory store can only imitate: real transaction contention, select() projections, 'in' filters,
 * cursors and transactional queries. They refuse to run without the emulator, so no real project is touched.
 */
if (!process.env.FIRESTORE_EMULATOR_HOST) {
  throw new Error('Estas pruebas necesitan el emulador de Firestore: ejecútalas con "npm run test:emulator".')
}
process.env.FIRESTORE_IN_MEMORY = 'false'
process.env.NODE_ENV = 'test'
process.env.ADMIN_API_KEY = 'test-admin-key'
process.env.SESSION_COOKIE_NAME = 'exani_session_test'
process.env.SEED_ADMIN_EMAIL = 'admin@test.local'
process.env.SEED_ADMIN_PASSWORD = 'Test-Admin-Pass-9'
process.env.SEED_STUDENT_EMAIL = 'student@test.local'
process.env.SEED_STUDENT_PASSWORD = 'Test-Student-Pass-9'

const { db, firestoreMode, EMULATOR_PROJECT_ID } = await import('../../db/firebase.js')
if (firestoreMode !== 'emulator') throw new Error(`Modo de datos inesperado: ${firestoreMode}. Se esperaba el emulador.`)

const { createApp } = await import('../../app.js')
const { runSeed } = await import('../../db/seed.js')
const { loadQuestionBank } = await import('../../db/questionBank.js')
const { uploadQuestionBank } = await import('../../services/bankSeeder.js')
const { invalidateBank } = await import('../../services/bank.js')
const { clearAttemptsCache, getAttemptsForUsers } = await import('../../services/attemptStats.js')
const { purgeExpiredSessions } = await import('../../services/sessionCleanup.js')
const { HISTORY_PAGE_SIZE } = await import('../../routes/attemptRoutes.js')
type UserStatsDoc = import('../../db/collections.js').UserStatsDoc

const app = createApp()
const PASSWORD = 'Password123!'

async function clearEmulator() {
  const url = `http://${process.env.FIRESTORE_EMULATOR_HOST}/emulator/v1/projects/${EMULATOR_PROJECT_ID}/databases/(default)/documents`
  const res = await fetch(url, { method: 'DELETE' })
  if (!res.ok) throw new Error(`No se pudo vaciar el emulador (HTTP ${res.status}).`)
}

beforeAll(async () => {
  await clearEmulator()
  invalidateBank()
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
}, 120_000)

let seq = 0
async function register() {
  seq++
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/register').send({ name: `Emulador ${seq}`, email: `emulador${seq}@test.local`, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  return { agent, userId: res.body.user.id as number }
}

async function startPractice(agent: ReturnType<typeof request.agent>) {
  const res = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
  expect(res.status).toBe(201)
  return { id: res.body.attempt.id as string, questions: res.body.questions as { id: string }[] }
}

describe('transactions', () => {
  it('scores concurrent submits of the same attempt once and counts it once in user_stats', async () => {
    const { agent, userId } = await register()
    await agent.get('/api/attempts') // creates user_stats
    const { id, questions } = await startPractice(agent)
    const answers = [{ questionId: questions[0]!.id, selectedOption: 'A' }]
    const results = await Promise.all(Array.from({ length: 5 }, () => agent.post(`/api/attempts/${id}/submit`).send({ answers })))
    expect(results.every((r) => r.status === 200)).toBe(true)
    expect(new Set(results.map((r) => r.body.attempt.submittedAt)).size).toBe(1)
    const stats = (await db.collection('user_stats').doc(String(userId)).get()).data() as UserStatsDoc
    expect(stats.completed).toBe(1)
  })

  it('lets only one of several concurrent registrations with the same email succeed', async () => {
    const payload = { name: 'Duplicado', email: 'duplicado@test.local', password: PASSWORD, acceptedPrivacy: true }
    const results = await Promise.all(Array.from({ length: 5 }, () => request(app).post('/api/auth/register').send(payload)))
    expect(results.filter((r) => r.status === 201)).toHaveLength(1)
    expect(results.filter((r) => r.status === 409)).toHaveLength(4)
    const users = await db.collection('users').where('email', '==', 'duplicado@test.local').get()
    expect(users.size).toBe(1)
    expect(users.docs[0]!.id).toBe(String(results.find((r) => r.status === 201)!.body.user.id))
  })

  it('rebuilds user_stats with a transactional query and saves missing summaries', async () => {
    const { agent, userId } = await register()
    const { id } = await startPractice(agent)
    expect((await agent.post(`/api/attempts/${id}/submit`).send({})).status).toBe(200)
    await db.collection('attempts').doc(id).update({ summary: null })

    const res = await agent.get('/api/attempts')
    expect(res.body.metrics.totalCompleted).toBe(1)
    expect((await db.collection('user_stats').doc(String(userId)).get()).exists).toBe(true)
    expect((await db.collection('attempts').doc(id).get()).get('summary')).toBeTruthy()
  })
})

describe('queries', () => {
  it('pages the history with orderBy, startAfter and select()', async () => {
    const { agent, userId } = await register()
    const batch = db.batch()
    for (let i = 0; i < HISTORY_PAGE_SIZE + 5; i++) {
      const id = `emu-open-${userId}-${i}`
      batch.set(db.collection('attempts').doc(id), {
        id, user_id: userId, folio: 'F', mode: 'practice', selected_module_slugs: ['calculo'], include_english: false,
        status: 'in_progress', duration_seconds: null, started_at: 1_000 + i, expires_at: null, submitted_at: null,
        raw_score: null, max_evaluable_score: null, estimated_index: null, english_score: null, english_total: null,
        english_level: null, config_json: null, items: [],
      })
    }
    await batch.commit()

    const first = await agent.get('/api/attempts')
    expect(first.body.attempts).toHaveLength(HISTORY_PAGE_SIZE)
    const second = await agent.get('/api/attempts').query({ cursor: first.body.nextCursor })
    expect(second.body.attempts).toHaveLength(5)
    expect(second.body.nextCursor).toBeNull()
    const starts = [...first.body.attempts, ...second.body.attempts].map((a: { startedAt: number }) => a.startedAt)
    expect(starts).toEqual([...starts].sort((a, b) => b - a))
    expect(first.body.attempts.every((a: object) => !('items' in a))).toBe(true)
  })

  it("reads the dashboard attempts with an 'in' filter and select(), without items", async () => {
    const a = await register()
    const b = await register()
    for (const { agent } of [a, b]) {
      const { id } = await startPractice(agent)
      expect((await agent.post(`/api/attempts/${id}/submit`).send({})).status).toBe(200)
    }
    clearAttemptsCache()
    const result = await getAttemptsForUsers([a.userId, b.userId])
    for (const id of [a.userId, b.userId]) {
      const list = result.get(id)!
      expect(list).toHaveLength(1)
      expect(list[0]!.summary).not.toBeNull()
      expect('items' in list[0]!).toBe(false)
    }
  })

  it('sweeps expired sessions with a range filter, select() and limit()', async () => {
    const sessions = db.collection('sessions')
    const past = Date.now() - 1_000
    const batch = db.batch()
    for (let i = 0; i < 5; i++) batch.set(sessions.doc(`emu-expired-${i}`), { user_id: 1, token_hash: `x${i}`, expires_at: past - i, created_at: '' })
    batch.set(sessions.doc('emu-valid'), { user_id: 1, token_hash: 'valid', expires_at: Date.now() + 3_600_000, created_at: '' })
    await batch.commit()

    expect(await purgeExpiredSessions()).toBeGreaterThanOrEqual(5)
    expect((await sessions.where('expires_at', '<=', Date.now()).get()).empty).toBe(true)
    expect((await sessions.doc('emu-valid').get()).exists).toBe(true)
  })
})
