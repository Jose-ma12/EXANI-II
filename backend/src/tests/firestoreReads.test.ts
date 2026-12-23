import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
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
const { computeMetrics } = await import('../services/userStats.js')
const { clearAttemptsCache, getAttemptsForUsers } = await import('../services/attemptStats.js')
const { purgeExpiredSessions } = await import('../services/sessionCleanup.js')
const { exportCollections } = await import('../services/backup.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore
type AttemptDoc = import('../db/collections.js').AttemptDoc
type UserStatsDoc = import('../db/collections.js').UserStatsDoc

const app = createApp()
const PASSWORD = 'Password123!'

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
  await getBank() // warm the bank cache so read counts only measure the code under test
})

afterAll(() => memory.clear())

let seq = 0
async function register() {
  seq++
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/register').send({ name: `Lecturas ${seq}`, email: `lecturas${seq}@test.local`, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  return { agent, userId: res.body.user.id as number }
}

/** A finished practice attempt with a few answers, so the subarea tallies differ between attempts. */
async function finishPractice(agent: ReturnType<typeof request.agent>, modules = ['calculo'], answered = 3) {
  const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: modules })
  expect(create.status).toBe(201)
  const id = create.body.attempt.id as string
  const questions = create.body.questions as { id: string }[]
  const answers = questions.slice(0, answered).map((q, i) => ({ questionId: q.id, selectedOption: (['A', 'B', 'C'] as const)[i % 3] }))
  const submit = await agent.post(`/api/attempts/${id}/submit`).send({ answers })
  expect(submit.status).toBe(200)
  return id
}

async function readsDuring<T>(fn: () => Promise<T>) {
  const before = memory.readCount
  const value = await fn()
  return { value, reads: memory.readCount - before }
}

const stats = (userId: number) => db.collection('user_stats').doc(String(userId))

describe('user_stats', () => {
  it('returns the same metrics as a full rebuild, with 1 read instead of one per attempt', async () => {
    const { agent, userId } = await register()
    await finishPractice(agent, ['calculo'], 2)
    // First visit: the stats do not exist yet and are built from every attempt
    expect((await agent.get('/api/attempts')).status).toBe(200)
    expect((await stats(userId).get()).exists).toBe(true)
    // Later attempts are added by finalizeAttempt itself
    await finishPractice(agent, ['calculo'], 5)
    await finishPractice(agent, ['calculo', 'fisica'], 4)
    const incremental = await readsDuring(() => computeMetrics(userId))
    expect(incremental.reads).toBe(1)

    await stats(userId).delete()
    const rebuilt = await readsDuring(() => computeMetrics(userId))
    // Stats read outside and again inside the rebuild transaction + 1 per attempt (light fields only)
    expect(rebuilt.reads).toBe(2 + 3)
    expect(incremental.value).toEqual(rebuilt.value)
    expect(rebuilt.value.totalCompleted).toBe(3)
    expect(rebuilt.value.accuracyByArea.map((r) => r.areaSlug).sort()).toEqual(['calculo', 'fisica'])
  })

  it('never counts an attempt twice', async () => {
    const { agent, userId } = await register()
    await agent.get('/api/attempts')
    const id = await finishPractice(agent)
    const after = (await stats(userId).get()).data() as UserStatsDoc
    expect(after.completed).toBe(1)
    // Repeated submit, the attempt read again and another batch save after closing
    expect((await agent.post(`/api/attempts/${id}/submit`).send({})).status).toBe(200)
    expect((await agent.get(`/api/attempts/${id}`)).status).toBe(200)
    expect((await agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [] })).status).not.toBe(200)
    expect((await stats(userId).get()).data()).toEqual(after)
  })

  it('saves the summary of an old attempt while rebuilding, so it is not read whole again', async () => {
    const { agent, userId } = await register()
    const id = await finishPractice(agent)
    const copy = (await db.collection('attempts').doc(id).get()).data() as AttemptDoc
    await db.collection('attempts').doc('legacy-stats').set({ ...copy, id: 'legacy-stats', summary: null })
    await stats(userId).delete()

    const first = await readsDuring(() => computeMetrics(userId))
    expect(first.reads).toBe(2 + 2 + 1) // stats twice + 2 light rows + the old attempt read whole
    expect((await db.collection('attempts').doc('legacy-stats').get()).get('summary')).toEqual(copy.summary)

    await stats(userId).delete()
    const second = await readsDuring(() => computeMetrics(userId))
    expect(second.reads).toBe(2 + 2)
    expect(second.value).toEqual(first.value)
  })

  it('is deleted with the account', async () => {
    const { agent, userId } = await register()
    await finishPractice(agent)
    await agent.get('/api/attempts')
    expect((await stats(userId).get()).exists).toBe(true)
    expect((await agent.delete('/api/auth/account').send({ password: PASSWORD })).status).toBe(200)
    expect((await stats(userId).get()).exists).toBe(false)
  })
})

describe('teacher dashboard attempts', () => {
  it('reads only the light fields and backfills missing summaries once', async () => {
    const { agent, userId } = await register()
    const ids = [await finishPractice(agent), await finishPractice(agent)]
    const full = (await db.collection('attempts').doc(ids[0]!).get()).data() as AttemptDoc
    await db.collection('attempts').doc(ids[0]!).update({ summary: null })

    clearAttemptsCache()
    const first = await readsDuring(() => getAttemptsForUsers([userId]))
    expect(first.reads).toBe(2 + 1) // the 2 light rows + the attempt without summary read whole
    const lite = first.value.get(userId)!
    expect(lite).toHaveLength(2)
    expect(lite.every((a) => a.summary !== null && !('items' in a))).toBe(true)
    expect((await db.collection('attempts').doc(ids[0]!).get()).get('summary')).toEqual(full.summary)

    clearAttemptsCache()
    const second = await readsDuring(() => getAttemptsForUsers([userId]))
    expect(second.reads).toBe(2)
    expect(second.value.get(userId)).toEqual(lite)
  })
})

describe('expired session sweep', () => {
  it('deletes every expired session in batches and keeps the valid ones', async () => {
    const sessions = db.collection('sessions')
    const past = Date.now() - 1_000
    for (let i = 0; i < 450; i++) await sessions.doc(`sweep-expired-${i}`).set({ user_id: 1, token_hash: `x${i}`, expires_at: past - i, created_at: '' })
    await sessions.doc('sweep-valid').set({ user_id: 1, token_hash: 'valid', expires_at: Date.now() + 3_600_000, created_at: '' })

    expect(await purgeExpiredSessions()).toBeGreaterThanOrEqual(450)
    expect((await sessions.where('expires_at', '<=', Date.now()).get()).empty).toBe(true)
    expect((await sessions.doc('sweep-valid').get()).exists).toBe(true)
    expect(await purgeExpiredSessions()).toBe(0)
  })
})

describe('user ids', () => {
  it('assigns random 9-digit ids without the counters/users document', async () => {
    const counter = (await db.collection('counters').doc('users').get()).data()
    const a = await register()
    const b = await register()
    for (const id of [a.userId, b.userId]) {
      expect(Number.isSafeInteger(id)).toBe(true)
      expect(id).toBeGreaterThanOrEqual(100_000_000)
      expect(id).toBeLessThan(1_000_000_000)
    }
    expect(a.userId).not.toBe(b.userId)
    expect((await db.collection('counters').doc('users').get()).data()).toEqual(counter)
  })
})

describe('db:backup export', () => {
  it('writes every collection to JSON without sessions or password hashes', async () => {
    const { agent } = await register()
    await finishPractice(agent)
    const dir = mkdtempSync(path.join(tmpdir(), 'exani-backup-'))
    try {
      const counts = await exportCollections(dir)
      const files = readdirSync(dir)
      expect(files).toContain('users.json')
      expect(files).toContain('attempts.json')
      expect(files).toContain('manifest.json')
      expect(files).not.toContain('sessions.json')
      expect('sessions' in counts).toBe(false)
      const users = readFileSync(path.join(dir, 'users.json'), 'utf8')
      expect(users).not.toContain('password_hash')
      expect(JSON.parse(users).length).toBe(counts.users)
      expect(counts.users).toBeGreaterThan(0)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('creating an attempt (Fase 2)', () => {
  it('reads at most the last 10 attempts to put unseen questions first', async () => {
    const { agent } = await register()
    for (let i = 0; i < 12; i++) await finishPractice(agent, ['calculo'], 1)
    const { value: res, reads } = await readsDuring(() => agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'], questionLimit: 5 }))
    expect(res.status).toBe(201)
    // 10 attempts for the seen questions; the session and the bank come from their caches
    expect(reads).toBeLessThanOrEqual(10)
    expect(reads).toBeGreaterThanOrEqual(10)
  })
})
