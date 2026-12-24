import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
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
const { clearAttemptsCache } = await import('../services/attemptStats.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore
type OptionLabel = import('../db/collections.js').OptionLabel
type AttemptItem = import('../db/collections.js').AttemptItem

const app = createApp()
const PASSWORD = 'Password123!'
const attemptRef = (id: string) => db.collection('attempts').doc(id)

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
})

afterAll(() => memory.clear())

// The tests edit the in-memory bank cache; every edit is undone after each test
const restores: (() => void)[] = []
afterEach(() => { while (restores.length) restores.pop()!() })

/** Moves the correct answer of `slug` to `label` in the bank cache, as an admin edit would. */
async function setCorrect(slug: string, label: OptionLabel) {
  const q = (await getBank()).questionBySlug.get(slug)!
  const before = q.options.map((o) => o.is_correct)
  q.options.forEach((o) => { o.is_correct = o.label === label })
  restores.push(() => q.options.forEach((o, i) => { o.is_correct = before[i]! }))
}

async function correctOf(slug: string) {
  return (await getBank()).questionBySlug.get(slug)!.options.find((o) => o.is_correct)!.label
}
const other = (label: OptionLabel, not: OptionLabel[] = []) => (['A', 'B', 'C'] as OptionLabel[]).find((l) => l !== label && !not.includes(l))!

let userSeq = 0
/** Finishes a practice attempt with q1 right, q2 wrong and the rest unanswered. */
async function finishedAttempt() {
  const agent = request.agent(app)
  userSeq++
  const reg = await agent.post('/api/auth/register').send({ name: `Congelado ${userSeq}`, email: `congelado${userSeq}@test.local`, password: PASSWORD, acceptedPrivacy: true })
  expect(reg.status).toBe(201)
  const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
  expect(create.status).toBe(201)
  const id = create.body.attempt.id as string
  const [q1, q2] = create.body.questions as { id: string }[]
  const right = await correctOf(q1!.id)
  const wrong = other(await correctOf(q2!.id))
  const submit = await agent.post(`/api/attempts/${id}/submit`).send({
    answers: [{ questionId: q1!.id, selectedOption: right }, { questionId: q2!.id, selectedOption: wrong }],
  })
  expect(submit.status).toBe(200)
  return { agent, id, q1: q1!.id, q2: q2!.id, right, wrong, report: submit.body.report }
}

const resultOf = (report: { questions: { question: { id: string }; isCorrect: boolean; correctOption: string }[] }, slug: string) =>
  report.questions.find((x) => x.question.id === slug)!

describe('frozen results', () => {
  it('stores correct_option and is_correct on every item when the attempt is finalized', async () => {
    const { id, q1, q2, right } = await finishedAttempt()
    const bank = await getBank()
    const items = (await attemptRef(id).get()).get('items') as AttemptItem[]
    expect(items.every((i) => typeof i.correct_option === 'string' && typeof i.is_correct === 'boolean')).toBe(true)
    const bySlug = new Map(items.map((i) => [bank.questions.get(i.question_id)!.slug, i]))
    expect(bySlug.get(q1)).toMatchObject({ correct_option: right, is_correct: true })
    expect(bySlug.get(q2)).toMatchObject({ is_correct: false })
  })

  it('keeps report, summary, metrics and "repeat failed" unchanged after the correct answer is edited', async () => {
    const { agent, id, q1, q2, wrong, report } = await finishedAttempt()
    const listBefore = await agent.get('/api/attempts')
    const summaryBefore = (await attemptRef(id).get()).get('summary')

    // q1 stops being right and q2's wrong answer becomes the "correct" one in the current bank
    await setCorrect(q1, other(await correctOf(q1)))
    await setCorrect(q2, wrong)
    clearAttemptsCache()

    const detail = await agent.get(`/api/attempts/${id}`)
    expect(detail.status).toBe(200)
    expect(detail.body.report.totalCorrect).toBe(report.totalCorrect)
    expect(detail.body.report.areaScores).toEqual(report.areaScores)
    expect(resultOf(detail.body.report, q1)).toMatchObject({ isCorrect: true, correctOption: resultOf(report, q1).correctOption })
    expect(resultOf(detail.body.report, q2)).toMatchObject({ isCorrect: false, correctOption: resultOf(report, q2).correctOption })

    const listAfter = await agent.get('/api/attempts')
    expect(listAfter.body.metrics).toEqual(listBefore.body.metrics)
    expect((await attemptRef(id).get()).get('summary')).toEqual(summaryBefore)

    const retry = await agent.post('/api/attempts').send({ mode: 'retry_wrong', sourceAttemptId: id })
    expect(retry.status).toBe(201)
    const retried = (retry.body.questions as { id: string }[]).map((x) => x.id)
    expect(retried).toContain(q2)
    expect(retried).not.toContain(q1)
  })

  it('breaks each area down by official subarea, matching the teacher summary', async () => {
    const { id, report } = await finishedAttempt()
    const bank = await getBank()
    const area = bank.areaBySlug.get('calculo')!
    const scored = report.areaScores.find((a: { areaId: string }) => a.areaId === 'calculo')
    // Catalog subareas, in catalog order, labelled with their official names (not the free-text topic)
    expect(scored.breakdown.map((b: { slug: string; label: string }) => [b.slug, b.label]))
      .toEqual(area.subareas.map((s) => [s.slug, s.name]))
    expect(scored.breakdown.reduce((n: number, b: { total: number }) => n + b.total, 0)).toBe(scored.total)

    const summary = (await attemptRef(id).get()).get('summary') as { bySubarea: { areaSlug: string; subareaSlug: string; subareaName: string; correct: number; total: number }[] }
    const teacher = summary.bySubarea.filter((s) => s.areaSlug === 'calculo')
    expect(scored.breakdown.map((b: { slug: string; label: string; correct: number; total: number }) => ({ subareaSlug: b.slug, subareaName: b.label, correct: b.correct, total: b.total })))
      .toEqual(area.subareas.map((s) => {
        const t = teacher.find((x) => x.subareaSlug === s.slug)!
        return { subareaSlug: t.subareaSlug, subareaName: t.subareaName, correct: t.correct, total: t.total }
      }))
  })

  it('still scores older attempts without frozen fields against the current bank', async () => {
    const { agent, id, q1 } = await finishedAttempt()
    // Simulate an attempt finalized before this change: no frozen fields, no summary, no snapshot
    await db.collection('attempt_snapshots').doc(id).delete()
    const items = ((await attemptRef(id).get()).get('items') as AttemptItem[])
      .map(({ correct_option: _c, is_correct: _i, ...rest }) => rest)
    await attemptRef(id).update({ items, summary: null })

    await setCorrect(q1, other(await correctOf(q1)))
    clearAttemptsCache()
    const detail = await agent.get(`/api/attempts/${id}`)
    expect(resultOf(detail.body.report, q1).isCorrect).toBe(false)
  })
})
