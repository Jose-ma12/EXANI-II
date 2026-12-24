import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import request from 'supertest'

// Same setup as the API tests, but with rate limits enabled. Every supertest request comes from the same
// loopback address, which is exactly a classroom behind one school Wi-Fi.
process.env.FIRESTORE_IN_MEMORY = 'true'
process.env.NODE_ENV = 'test'
process.env.RATE_LIMIT_IN_TESTS = 'true'
process.env.SESSION_COOKIE_NAME = 'exani_session_test'
process.env.SEED_ADMIN_EMAIL = 'admin@test.local'
process.env.SEED_ADMIN_PASSWORD = 'Test-Admin-Pass-9'
process.env.SEED_STUDENT_EMAIL = 'student@test.local'
process.env.SEED_STUDENT_PASSWORD = 'Test-Student-Pass-9'

const { createApp } = await import('../app.js')
const { db } = await import('../db/firebase.js')
const { runSeed } = await import('../db/seed.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore

const app = createApp()
const PASSWORD = 'Password123!'
const CLASS_SIZE = 30

beforeAll(async () => {
  await runSeed()
})

afterAll(() => memory.clear())

describe('rate limits behind one shared IP', () => {
  it('a whole classroom can register and log in from the same network', async () => {
    for (let i = 0; i < CLASS_SIZE; i++) {
      const reg = await request(app).post('/api/auth/register').send({ name: `Alumno ${i}`, email: `salon${i}@test.local`, password: PASSWORD, acceptedPrivacy: true })
      expect(reg.status).toBe(201)
    }
    for (let i = 0; i < CLASS_SIZE; i++) {
      // A typo first: a few failures per student must not lock out the rest of the group
      expect((await request(app).post('/api/auth/login').send({ email: `salon${i}@test.local`, password: 'Incorrecta-1' })).status).toBe(401)
      expect((await request(app).post('/api/auth/login').send({ email: `SALON${i}@test.local`, password: PASSWORD })).status).toBe(200)
    }
  }, 180_000) // ~90 real bcrypt operations

  it('brute force against one account is still blocked, without blocking classmates', async () => {
    await request(app).post('/api/auth/register').send({ name: 'Víctima', email: 'victima@test.local', password: PASSWORD, acceptedPrivacy: true })
    const statuses: number[] = []
    for (let i = 0; i < 12; i++) {
      statuses.push((await request(app).post('/api/auth/login').send({ email: 'victima@test.local', password: `mala-${i}` })).status)
    }
    expect(statuses.slice(0, 10).every((s) => s === 401)).toBe(true)
    expect(statuses.slice(10)).toEqual([429, 429])
    // Same email with different casing shares the counter
    expect((await request(app).post('/api/auth/login').send({ email: 'VICTIMA@test.local', password: PASSWORD })).status).toBe(429)
    // A classmate on the same IP logs in normally
    expect((await request(app).post('/api/auth/login').send({ email: 'salon0@test.local', password: PASSWORD })).status).toBe(200)
  }, 60_000)

  it('attempt requests are budgeted per account, not per IP', async () => {
    const agents = []
    for (let i = 0; i < 3; i++) {
      const agent = request.agent(app)
      expect((await agent.post('/api/auth/login').send({ email: `salon${i}@test.local`, password: PASSWORD })).status).toBe(200)
      agents.push(agent)
    }
    // 3 x 50 = 150 requests from one IP: above the old per-IP budget of 120, fine per account
    for (const agent of agents) {
      for (let n = 0; n < 50; n++) expect((await agent.get('/api/attempts')).status).toBe(200)
    }
    const heavy = agents[0]
    let limited = false
    for (let n = 0; n < 80 && !limited; n++) limited = (await heavy.get('/api/attempts')).status === 429
    expect(limited).toBe(true)
    expect((await agents[1].get('/api/attempts')).status).toBe(200)
  })

  it('question reports are limited to 10 per account every 15 minutes', async () => {
    const { loadQuestionBank } = await import('../db/questionBank.js')
    const { uploadQuestionBank } = await import('../services/bankSeeder.js')
    await uploadQuestionBank(loadQuestionBank())
    const slug = loadQuestionBank().questions.find((q) => q.status === 'active')!.slug
    const reporter = request.agent(app)
    expect((await reporter.post('/api/auth/login').send({ email: 'salon5@test.local', password: PASSWORD })).status).toBe(200)
    for (let n = 0; n < 10; n++) {
      expect((await reporter.post('/api/reports').send({ questionId: slug, reason: 'typo', notes: '' })).status).toBe(201)
    }
    const blocked = await reporter.post('/api/reports').send({ questionId: slug, reason: 'typo', notes: '' })
    expect(blocked.status).toBe(429)
    expect(blocked.body.error).toMatch(/10 reportes en los últimos 15 minutos/)
    // A classmate on the same network still can
    const classmate = request.agent(app)
    expect((await classmate.post('/api/auth/login').send({ email: 'salon6@test.local', password: PASSWORD })).status).toBe(200)
    expect((await classmate.post('/api/reports').send({ questionId: slug, reason: 'typo', notes: '' })).status).toBe(201)
  })
})
