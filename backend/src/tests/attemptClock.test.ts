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
