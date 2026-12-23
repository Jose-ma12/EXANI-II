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
  const res = await agent.post('/api/auth/register').send({ name: `Práctica ${seq}`, email: `practica${seq}@test.local`, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  return { agent, userId: res.body.user.id as number }
}

describe('practice by area (Fase 1)', () => {
  const cases: [string[], number][] = [[['lectora'], 30], [['matematica'], 30], [['redaccion'], 30], [['calculo'], 24], [['ingles'], 30], [['lectora', 'calculo', 'ingles'], 84]]
  for (const [slugs, count] of cases) {
    it(`a practice of ${slugs.join(' + ')} has ${count} questions`, async () => {
      const { agent } = await register()
      const res = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: slugs, includeEnglish: false })
      expect(res.status).toBe(201)
      expect(res.body.questions).toHaveLength(count)
      expect(new Set(res.body.questions.map((q: { areaId: string }) => q.areaId))).toEqual(new Set(slugs))
    })
  }

  it('the simulacro still rejects invalid combinations', async () => {
    const { agent } = await register()
    for (const slugs of [['lectora'], ['calculo'], ['premedicina', 'fisica'], ['ciencias-sociales'], ['ciencias-sociales', 'calculo']]) {
      const res = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: slugs })
      expect(res.status, slugs.join('+')).toBe(400)
    }
  })
})
