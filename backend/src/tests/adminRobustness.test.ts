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
const ADMIN = 'test-admin-key'

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
})

afterAll(() => memory.clear())

function question(overrides: Record<string, unknown> = {}) {
  return {
    slug: 'd1-nueva', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 'Límites', prompt: '¿Cuánto es $1+1$?',
    options: [
      { label: 'A', text: '$2$', isCorrect: true, explanation: 'Suma básica.' },
      { label: 'B', text: '$3$', isCorrect: false, explanation: 'Incorrecto.' },
      { label: 'C', text: '$1$', isCorrect: false, explanation: 'Incorrecto.' },
    ],
    ...overrides,
  }
}

describe('question editor with wrong data (D1)', () => {
  it('POST answers 400 with the exact reason for an unknown area, subarea or reading', async () => {
    const area = await request(app).post('/api/admin/questions').set('x-admin-key', ADMIN).send(question({ areaSlug: 'no-existe' }))
    expect(area.status).toBe(400)
    expect(area.body.error).toBe('Área no encontrada: no-existe')

    const sub = await request(app).post('/api/admin/questions').set('x-admin-key', ADMIN).send(question({ subareaSlug: 'no-existe' }))
    expect(sub.status).toBe(400)
    expect(sub.body.error).toBe('Subárea no encontrada: no-existe (área calculo)')

    const reading = await request(app).post('/api/admin/questions').set('x-admin-key', ADMIN).send(question({ passageSlug: 'lectura-fantasma' }))
    expect(reading.status).toBe(400)
    expect(reading.body.error).toBe('Lectura no encontrada: lectura-fantasma')
  })

  it('PUT answers 400 too', async () => {
    const created = await request(app).post('/api/admin/questions').set('x-admin-key', ADMIN).send(question({ slug: 'd1-editable' }))
    expect(created.status).toBe(201)
    const res = await request(app).put('/api/admin/questions/d1-editable').set('x-admin-key', ADMIN).send(question({ slug: 'd1-editable', subareaSlug: 'otra' }))
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('Subárea no encontrada: otra (área calculo)')
  })

  it('the import still reports the error per row', async () => {
    const res = await request(app).post('/api/admin/questions/import').set('x-admin-key', ADMIN)
      .send({ questions: [question({ slug: 'd1-fila-ok' }), question({ slug: 'd1-fila-mala', areaSlug: 'no-existe' })] })
    // 207: some rows failed (unchanged behavior)
    expect(res.status).toBe(207)
    expect(res.body.inserted).toBe(1)
    expect(JSON.stringify(res.body)).toContain('Área no encontrada: no-existe')
  })
})

describe('pagination parameters that are not numbers (D3)', () => {
  it('users: falls back to the defaults', async () => {
    for (const query of ['page=abc&pageSize=xyz', 'page=-3&pageSize=0', 'page=1.5&pageSize=2.5']) {
      const res = await request(app).get(`/api/admin/users?${query}`).set('x-admin-key', ADMIN)
      expect(res.status).toBe(200)
      expect(res.body.page).toBe(1)
      expect(res.body.pageSize).toBe(50)
      expect(res.body.items.length).toBeGreaterThan(0)
    }
  })

  it('questions: falls back to the defaults', async () => {
    const res = await request(app).get('/api/admin/questions?page=abc&pageSize=NaN').set('x-admin-key', ADMIN)
    expect(res.status).toBe(200)
    expect(res.body.page).toBe(1)
    expect(res.body.pageSize).toBe(20)
    expect(res.body.items.length).toBe(20)
  })

  it('valid values are still used', async () => {
    const res = await request(app).get('/api/admin/questions?page=2&pageSize=5').set('x-admin-key', ADMIN)
    expect(res.body.page).toBe(2)
    expect(res.body.pageSize).toBe(5)
  })
})

describe('ids with a slash (D4)', () => {
  async function student() {
    const agent = request.agent(app)
    const res = await agent.post('/api/auth/login').send({ email: 'student@test.local', password: 'Test-Student-Pass-9' })
    expect(res.status).toBe(200)
    return agent
  }

  it('attempt routes answer 404, never a server error', async () => {
    const agent = await student()
    for (const id of ['a%2Fb', 'a%2Fb%2Fc', '..']) {
      expect((await agent.get(`/api/attempts/${id}`)).status).toBe(404)
      expect((await agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [{ questionId: 'pm-001', selectedOption: 'A' }] })).status).toBe(404)
      expect((await agent.post(`/api/attempts/${id}/submit`).send({})).status).toBe(404)
    }
  })

  it('a history cursor with a slash answers 400', async () => {
    const agent = await student()
    const res = await agent.get('/api/attempts?cursor=a%2Fb')
    expect(res.status).toBe(400)
  })

  it('a report with such an attempt id answers 404', async () => {
    const agent = await student()
    const res = await agent.post('/api/reports').send({ questionId: 'pm-001', attemptId: 'a/b', reason: 'Error en la redacción' })
    expect(res.status).toBe(404)
  })
})
