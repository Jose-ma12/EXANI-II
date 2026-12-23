import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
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
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore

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
  const res = await agent.post('/api/auth/register').send({ name: `Reloj ${seq}`, email: `reloj${seq}@test.local`, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  return { agent, userId: res.body.user.id as number }
}

describe('server clock in attempt responses (A6)', () => {
  it('sends serverNow when creating, opening and submitting an attempt', async () => {
    const { agent } = await register()
    const before = Date.now()
    const create = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'] })
    expect(create.status).toBe(201)
    expect(create.body.serverNow).toBeGreaterThanOrEqual(before)
    expect(create.body.serverNow).toBeLessThanOrEqual(Date.now())

    const open = await agent.get(`/api/attempts/${create.body.attempt.id}`)
    expect(typeof open.body.serverNow).toBe('number')
    const submit = await agent.post(`/api/attempts/${create.body.attempt.id}/submit`).send({})
    expect(typeof submit.body.serverNow).toBe('number')
  })
})

describe('overdue attempts are closed when listed (B7)', () => {
  const MIN = 60_000

  async function openSimulacro(agent: ReturnType<typeof request.agent>) {
    const create = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'] })
    expect(create.status).toBe(201)
    return create.body.attempt as { id: string; expiresAt: number }
  }

  async function listStatus(agent: ReturnType<typeof request.agent>, id: string) {
    const res = await agent.get('/api/attempts')
    expect(res.status).toBe(200)
    return { status: res.body.attempts.find((a: { id: string }) => a.id === id)?.status, completed: res.body.metrics.totalCompleted as number }
  }

  it('history: nothing closes within the grace period; after it, once and counted once', async () => {
    const { SUBMIT_GRACE_MS } = await import('../services/attemptFinalize.js')
    const { agent } = await register()
    const { id, expiresAt } = await openSimulacro(agent)
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      vi.setSystemTime(expiresAt + SUBMIT_GRACE_MS - MIN)
      expect(await listStatus(agent, id)).toEqual({ status: 'in_progress', completed: 0 })

      vi.setSystemTime(expiresAt + SUBMIT_GRACE_MS + MIN)
      expect(await listStatus(agent, id)).toEqual({ status: 'expired', completed: 1 })
      expect(await listStatus(agent, id)).toEqual({ status: 'expired', completed: 1 })
      // Opening it afterwards does not count it again either
      await agent.get(`/api/attempts/${id}`)
      expect((await listStatus(agent, id)).completed).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('teacher and student dashboards close it too', async () => {
    const { SUBMIT_GRACE_MS } = await import('../services/attemptFinalize.js')
    const { getAttemptsForUsers, clearAttemptsCache } = await import('../services/attemptStats.js')
    const { agent, userId } = await register()
    const { id, expiresAt } = await openSimulacro(agent)
    vi.useFakeTimers({ toFake: ['Date'] })
    try {
      clearAttemptsCache()
      vi.setSystemTime(expiresAt + SUBMIT_GRACE_MS - MIN)
      expect((await getAttemptsForUsers([userId])).get(userId)?.find((a) => a.id === id)?.status).toBe('in_progress')

      clearAttemptsCache()
      vi.setSystemTime(expiresAt + SUBMIT_GRACE_MS + MIN)
      const lite = (await getAttemptsForUsers([userId])).get(userId)?.find((a) => a.id === id)
      expect(lite?.status).toBe('expired')
      expect(lite?.summary).not.toBeNull()
      expect((await listStatus(agent, id)).completed).toBe(1)
    } finally {
      vi.useRealTimers()
    }
  })

  it('closes at most 20 per request', async () => {
    const { MAX_EXPIRED_PER_REQUEST } = await import('../services/attemptFinalize.js')
    const { getAttemptsForUsers } = await import('../services/attemptStats.js')
    const { agent, userId } = await register()
    for (let i = 0; i < 22; i++) {
      await db.collection('attempts').doc(`late-${userId}-${i}`).set({
        id: `late-${userId}-${i}`, user_id: userId, folio: 'F', mode: 'practice', selected_module_slugs: ['calculo'], include_english: false,
        status: 'in_progress', duration_seconds: 60, started_at: 1_000 + i, expires_at: 61_000 + i, submitted_at: null,
        raw_score: null, max_evaluable_score: null, estimated_index: null, english_score: null, english_total: null,
        english_level: null, config_json: null, items: [],
      })
    }
    expect(MAX_EXPIRED_PER_REQUEST).toBe(20)
    const expiredCount = async () => (await db.collection('attempts').where('user_id', '==', userId).get()).docs
      .filter((d) => d.data().status === 'expired').length
    await agent.get('/api/attempts')
    expect(await expiredCount()).toBe(20)
    // The history reads 21 rows per request (one page plus the look-ahead); the oldest waits for the dashboards
    await getAttemptsForUsers([userId])
    expect(await expiredCount()).toBe(22)
  })
})
