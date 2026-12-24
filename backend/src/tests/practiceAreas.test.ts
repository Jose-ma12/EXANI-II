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
  // A practice without a limit takes every active question of its areas (the bank grows, so it is counted)
  const cases: string[][] = [['lectora'], ['matematica'], ['redaccion'], ['calculo'], ['ingles'], ['lectora', 'calculo', 'ingles']]
  for (const slugs of cases) {
    it(`a practice of ${slugs.join(' + ')} has every active question of those areas`, async () => {
      const { getBank } = await import('../services/bank.js')
      const count = [...(await getBank()).questions.values()].filter((q) => slugs.includes(q.area_slug) && q.status === 'active').length
      expect(count).toBeGreaterThanOrEqual(24)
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

describe('subareas, question limit and unseen first (Fase 2)', () => {
  type Q = { id: string; areaId: string; passageId?: string; topic: string }
  const create = (agent: ReturnType<typeof request.agent>, body: Record<string, unknown>) => agent.post('/api/attempts').send({ mode: 'practice', ...body })

  it('only the chosen subareas of an area', async () => {
    const { agent } = await register()
    const res = await create(agent, { selectedModuleSlugs: ['calculo', 'fisica'], subareaSlugs: ['calculo/calculo-diferencial'] })
    expect(res.status).toBe(201)
    const { getBank } = await import('../services/bank.js')
    const bank = await getBank()
    const subOf = (slug: string) => bank.questionBySlug.get(slug)!.subarea_slug
    const calculo = res.body.questions.filter((q: Q) => q.areaId === 'calculo')
    expect(calculo.length).toBeGreaterThan(0)
    expect(new Set(calculo.map((q: Q) => subOf(q.id)))).toEqual(new Set(['calculo-diferencial']))
    // An area without listed subareas keeps all of them
    const fisica = [...bank.questions.values()].filter((q) => q.area_slug === 'fisica' && q.status === 'active').length
    expect(res.body.questions.filter((q: Q) => q.areaId === 'fisica')).toHaveLength(fisica)
  })

  it('a limit never splits a reading', async () => {
    const { agent } = await register()
    const { getBank } = await import('../services/bank.js')
    const bank = await getBank()
    const passageSize = new Map<string, number>()
    for (const q of bank.questions.values()) if (q.passage_id && q.status === 'active') passageSize.set(q.passage_id, (passageSize.get(q.passage_id) ?? 0) + 1)
    for (const limit of [10, 20]) {
      const res = await create(agent, { selectedModuleSlugs: ['lectora'], questionLimit: limit })
      expect(res.status).toBe(201)
      expect(res.body.questions.length).toBeLessThanOrEqual(limit)
      const counts = new Map<string, number>()
      for (const q of res.body.questions as Q[]) if (q.passageId) counts.set(q.passageId, (counts.get(q.passageId) ?? 0) + 1)
      for (const [slug, n] of counts) {
        const passage = [...bank.passages.values()].find((p) => p.slug === slug)!
        expect(n, slug).toBe(passageSize.get(passage.id))
      }
      if (res.body.questions.length < limit) expect(res.body.warnings.join(' ')).toContain('lecturas completas')
    }
    const exact = await create(agent, { selectedModuleSlugs: ['matematica'], questionLimit: 20 })
    expect(exact.body.questions).toHaveLength(20)
  })

  it('two practices in a row do not repeat questions while unseen ones remain', async () => {
    const { agent } = await register()
    const first = await create(agent, { selectedModuleSlugs: ['calculo'], questionLimit: 10 })
    const second = await create(agent, { selectedModuleSlugs: ['calculo'], questionLimit: 10 })
    const a = new Set(first.body.questions.map((q: Q) => q.id))
    expect(second.body.questions.filter((q: Q) => a.has(q.id))).toHaveLength(0)
    // 24 questions: the third one must repeat 6, and those are the oldest seen (from the first practice)
    const third = await create(agent, { selectedModuleSlugs: ['calculo'], questionLimit: 10 })
    const b = new Set(second.body.questions.map((q: Q) => q.id))
    expect(third.body.questions.filter((q: Q) => b.has(q.id))).toHaveLength(0)
  })

  it('rejects subareas of another area, narrowing a simulacro and narrowing an assignment', async () => {
    const { agent } = await register()
    expect((await create(agent, { selectedModuleSlugs: ['calculo'], subareaSlugs: ['fisica/mecanica'] })).status).toBe(400)
    expect((await create(agent, { selectedModuleSlugs: ['calculo'], subareaSlugs: ['calculo/no-existe'] })).status).toBe(400)
    expect((await create(agent, { selectedModuleSlugs: ['calculo'], questionLimit: 0 })).status).toBe(400)
    expect((await create(agent, { selectedModuleSlugs: ['calculo'], questionLimit: 201 })).status).toBe(400)
    expect((await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], questionLimit: 10 })).status).toBe(400)
    const assigned = await create(agent, { selectedModuleSlugs: ['calculo'], questionLimit: 10, config: { assignmentId: 'cualquiera' } })
    expect(assigned.status).toBe(400)
    expect(assigned.body.error).toContain('asignada')
  })
})

describe('DELETE /api/attempts/:id (Fase 4)', () => {
  it('the owner discards an attempt in progress', async () => {
    const { agent } = await register()
    const created = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    const res = await agent.delete(`/api/attempts/${created.body.attempt.id}`)
    expect(res.status).toBe(200)
    expect((await agent.get(`/api/attempts/${created.body.attempt.id}`)).status).toBe(404)
    expect((await agent.get('/api/attempts')).body.attempts.map((a: { id: string }) => a.id)).not.toContain(created.body.attempt.id)
  })

  it('another user gets 404 and the attempt stays', async () => {
    const owner = await register()
    const other = await register()
    const created = await owner.agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    expect((await other.agent.delete(`/api/attempts/${created.body.attempt.id}`)).status).toBe(404)
    expect((await owner.agent.get(`/api/attempts/${created.body.attempt.id}`)).status).toBe(200)
  })

  it('a finished attempt cannot be discarded', async () => {
    const { agent } = await register()
    const created = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    await agent.post(`/api/attempts/${created.body.attempt.id}/submit`).send({})
    const res = await agent.delete(`/api/attempts/${created.body.attempt.id}`)
    expect(res.status).toBe(409)
    expect((await agent.get(`/api/attempts/${created.body.attempt.id}`)).status).toBe(200)
  })
})

describe('history metrics without practices in the index (Fase 4)', () => {
  it('average and best index only count simulacros; an old stats document is rebuilt once', async () => {
    const { agent, userId } = await register()
    const practice = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    await agent.post(`/api/attempts/${practice.body.attempt.id}/submit`).send({})
    let metrics = (await agent.get('/api/attempts')).body.metrics
    expect(metrics.totalCompleted).toBe(1)
    expect(metrics.averageIndex).toBeNull()
    expect(metrics.bestIndex).toBeNull()

    const full = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'] })
    const submitted = await agent.post(`/api/attempts/${full.body.attempt.id}/submit`).send({})
    metrics = (await agent.get('/api/attempts')).body.metrics
    expect(metrics.totalCompleted).toBe(2)
    expect(metrics.averageIndex).toBe(submitted.body.attempt.estimatedIndex)

    // A version-1 document (practices counted in the index) is rebuilt with the same totals
    const ref = db.collection('user_stats').doc(String(userId))
    await ref.update({ version: 1, index_sum: 99999, index_count: 2, best_index: 1300 })
    metrics = (await agent.get('/api/attempts')).body.metrics
    expect(metrics.totalCompleted).toBe(2)
    expect(metrics.bestIndex).toBe(submitted.body.attempt.estimatedIndex)
    expect((await ref.get()).get('version')).toBe(2)
  })

  it('subareas carry their slug and how many questions were answered', async () => {
    const { agent } = await register()
    const created = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    const [q1] = created.body.questions as { id: string }[]
    await agent.post(`/api/attempts/${created.body.attempt.id}/submit`).send({ answers: [{ questionId: q1!.id, selectedOption: 'A' }] })
    const rows = (await agent.get('/api/attempts')).body.metrics.accuracyBySubarea as { subareaSlug: string; answered: number; total: number }[]
    expect(rows.every((r) => typeof r.subareaSlug === 'string')).toBe(true)
    expect(rows.reduce((n, r) => n + r.answered, 0)).toBe(1)
    expect(rows.reduce((n, r) => n + r.total, 0)).toBe(24)
  })
})
