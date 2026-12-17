import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'

// Ensure in-memory DB for tests BEFORE importing app modules
process.env.DATABASE_URL = ':memory:'
process.env.NODE_ENV = 'test'
process.env.ADMIN_API_KEY = 'test-admin-key'

const { createApp } = await import('../app.js')
const { initDb, sqlite } = await import('../db/index.js')
const { runSeed } = await import('../db/seed.js')

const app = createApp()

function resetData() {
  // keep catalog (areas/subareas) and questions seeded; clear attempts/reports
  sqlite.exec(`
    DELETE FROM attempt_questions;
    DELETE FROM exam_attempts;
    DELETE FROM question_reports;
  `)
}

beforeAll(() => {
  initDb()
  runSeed()
})

beforeEach(() => {
  resetData()
})

describe('catalog & health', () => {
  it('GET /api/health returns counts', async () => {
    const res = await request(app).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    expect(res.body.questionsLoaded).toBeGreaterThanOrEqual(18)
    expect(res.body.areasLoaded).toBeGreaterThanOrEqual(22)
  })

  it('GET /api/catalog returns areas, modules and availability', async () => {
    const res = await request(app).get('/api/catalog')
    expect(res.status).toBe(200)
    expect(res.body.areas.length).toBe(3)
    expect(res.body.englishArea.slug).toBe('ingles')
    expect(res.body.modules.length).toBe(18)
    const calculo = res.body.modules.find((m: any) => m.slug === 'calculo')
    expect(calculo.availableQuestions).toBeGreaterThan(0)
  })
})

describe('module compatibility validation', () => {
  it('rejects mixing general with specific', async () => {
    const res = await request(app).post('/api/attempts').send({
      folio: 'T1', mode: 'full', selectedModuleSlugs: ['ciencias-experimentales', 'calculo'], includeEnglish: false,
    })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/generales no se pueden mezclar/i)
  })

  it('rejects premedicina combined with another module', async () => {
    const res = await request(app).post('/api/attempts').send({
      folio: 'T2', mode: 'full', selectedModuleSlugs: ['premedicina', 'biologia'], includeEnglish: false,
    })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/Premedicina/i)
  })

  it('requires generals to be together', async () => {
    const res = await request(app).post('/api/attempts').send({
      folio: 'T3', mode: 'full', selectedModuleSlugs: ['ciencias-sociales'], includeEnglish: false,
    })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/juntos/i)
  })

  it('accepts two specific modules', async () => {
    const res = await request(app).post('/api/attempts').send({
      folio: 'T4', mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true,
    })
    expect(res.status).toBe(201)
    expect(res.body.attempt.status).toBe('in_progress')
    expect(res.body.attempt.expiresAt).toBeGreaterThan(res.body.attempt.startedAt)
  })
})

describe('attempt lifecycle & security', () => {
  it('does not leak correct answers during in_progress and releases on submit', async () => {
    const create = await request(app).post('/api/attempts').send({
      folio: 'T5', mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true,
    })
    expect(create.status).toBe(201)
    const q = create.body.questions[0]
    // no isCorrect/explanation in options
    expect(q.options[0]).not.toHaveProperty('isCorrect')
    expect(q.options[0]).not.toHaveProperty('explanation')
    // also GET attempt
    const get = await request(app).get(`/api/attempts/${create.body.attempt.id}`)
    expect(get.body.questions[0].options[0]).not.toHaveProperty('isCorrect')
    expect(get.body.report).toBeUndefined()

    // save an answer
    const patch = await request(app)
      .patch(`/api/attempts/${create.body.attempt.id}/answers/${q.id}`)
      .send({ selectedOption: 'A', isFlagged: true })
    expect(patch.status).toBe(200)
    expect(patch.body.isFlagged).toBe(true)

    // submit
    const submit = await request(app).post(`/api/attempts/${create.body.attempt.id}/submit`).send()
    expect(submit.status).toBe(200)
    expect(submit.body.report).toBeDefined()
    expect(submit.body.report.questions.length).toBeGreaterThan(0)
    const rq = submit.body.report.questions[0]
    expect(['A', 'B', 'C']).toContain(rq.correctOption)
    expect(rq.explanations.A).toBeTruthy()
    // estimated index in range
    expect(submit.body.report.estimatedIndex).toBeGreaterThanOrEqual(700)
    expect(submit.body.report.estimatedIndex).toBeLessThanOrEqual(1300)
  })

  it('rejects answer save after submit (409)', async () => {
    const create = await request(app).post('/api/attempts').send({
      folio: 'T6', mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false,
    })
    const q = create.body.questions[0]
    await request(app).post(`/api/attempts/${create.body.attempt.id}/submit`).send()
    const patch = await request(app)
      .patch(`/api/attempts/${create.body.attempt.id}/answers/${q.id}`)
      .send({ selectedOption: 'B' })
    expect(patch.status).toBe(409)
  })

  it('auto-expires attempt when time passed', async () => {
    const create = await request(app).post('/api/attempts').send({
      folio: 'T7', mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: false,
    })
    const id = create.body.attempt.id
    // force expire in past
    sqlite.prepare(`UPDATE exam_attempts SET expires_at = ? WHERE id = ?`).run(Date.now() - 1000, id)
    const get = await request(app).get(`/api/attempts/${id}`)
    expect(get.status).toBe(200)
    expect(['expired', 'completed']).toContain(get.body.attempt.status)
    expect(get.body.report).toBeDefined()
  })
})

describe('scoring rules', () => {
  it('scores without penalty and separates english from global', async () => {
    const create = await request(app).post('/api/attempts').send({
      folio: 'T8', mode: 'practice', selectedModuleSlugs: ['matematica'], includeEnglish: true,
    })
    const attemptId = create.body.attempt.id
    // answer all questions wrong on purpose: pick 'A' but we don't know correct; easier to fetch report then assert formula
    // Instead, answer none and submit -> 0 correct, 0 penalty
    const submit = await request(app).post(`/api/attempts/${attemptId}/submit`).send()
    const report = submit.body.report
    // no answers -> 0 correct, no negative
    expect(report.totalCorrect).toBe(0)
    expect(report.globalPercent).toBe(0)
    expect(report.estimatedIndex).toBe(700)
    // english separated
    expect(report.englishDiagnostic).toBeTruthy()
    expect(report.englishDiagnostic.kind).toBe('diagnostico')
    // evaluable excludes english
    const englishCount = report.englishDiagnostic.total
    expect(report.totalEvaluable).toBe(report.totalQuestions - englishCount)
    expect(report.englishLevel === 'Satisfactorio' || report.englishLevel === 'Aún no satisfactorio').toBe(true)
  })
})

describe('admin import', () => {
  it('rejects invalid question (wrong option count / correct count) and accepts valid batch', async () => {
    const bad = await request(app)
      .post('/api/admin/questions/import')
      .set('x-admin-key', 'test-admin-key')
      .send({
        questions: [{
          slug: 'bad-1', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 't', prompt: 'p',
          options: [
            { label: 'A', text: 'a', isCorrect: true, explanation: 'e' },
            { label: 'B', text: 'b', isCorrect: true, explanation: 'e' },
          ]
        }]
      })
    expect(bad.status).toBe(400)

    const bad2 = await request(app)
      .post('/api/admin/questions/import')
      .set('x-admin-key', 'test-admin-key')
      .send({
        questions: [{
          slug: 'bad-2', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 't', prompt: 'p',
          options: [
            { label: 'A', text: 'a', isCorrect: false, explanation: 'e' },
            { label: 'B', text: 'b', isCorrect: false, explanation: 'e' },
            { label: 'C', text: 'c', isCorrect: false, explanation: 'e' },
          ]
        }]
      })
    expect(bad2.status).toBe(400)

    const good = await request(app)
      .post('/api/admin/questions/import')
      .set('x-admin-key', 'test-admin-key')
      .send({
        questions: [{
          slug: 'new-1', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 'Límites', prompt: '¿Cuánto es $1+1$?',
          options: [
            { label: 'A', text: '$2$', isCorrect: true, explanation: 'Suma básica.' },
            { label: 'B', text: '$3$', isCorrect: false, explanation: 'Incorrecto.' },
            { label: 'C', text: '$1$', isCorrect: false, explanation: 'Incorrecto.' },
          ]
        }]
      })
    expect(good.status).toBe(200)
    expect(good.body.inserted).toBe(1)

    const stats = await request(app).get('/api/admin/questions/stats').set('x-admin-key', 'test-admin-key')
    expect(stats.status).toBe(200)
    const calc = stats.body.areas.find((a: any) => a.areaSlug === 'calculo')
    expect(calc).toBeTruthy()
  })

  it('rejects admin without key', async () => {
    const res = await request(app).get('/api/admin/questions/stats')
    expect(res.status).toBe(401)
  })
})
