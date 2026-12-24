import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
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
const { invalidateSessionCache } = await import('../middleware/auth.js')
const { clearAttemptsCache } = await import('../services/attemptStats.js')
const { clearUserBasicCache } = await import('../services/users.js')
const { MAX_ANSWER_BATCH } = await import('../schemas/examSchemas.js')
const { SUBMIT_GRACE_MS } = await import('../routes/attemptRoutes.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore

const app = createApp()
const correct = new Map<string, string>()
const PASSWORD = 'Password123!'
const USER_COLLECTIONS = ['users', 'user_emails', 'sessions', 'attempts', 'question_reports', 'counters', 'user_stats',
  'classrooms', 'classroomCodes', 'classroomMembers', 'assignments', 'teacherNotes']

const attemptRef = (id: string) => db.collection('attempts').doc(id)
const wrong = (slug: string) => (['A', 'B', 'C'].find((l) => l !== correct.get(slug)))!

beforeAll(async () => {
  await runSeed()
  const bank = loadQuestionBank()
  expect(bank.errors).toEqual([])
  await uploadQuestionBank(bank)
  for (const q of (await getBank()).questions.values()) correct.set(q.slug, q.options.find((o) => o.is_correct)!.label)
})

beforeEach(async () => {
  for (const name of USER_COLLECTIONS) memory.store.collections.delete(name)
  invalidateSessionCache()
  clearAttemptsCache()
  clearUserBasicCache()
  await runSeed()
})

afterAll(() => memory.clear())

async function register(name: string, email: string) {
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/register').send({ name, email, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  return { agent, id: res.body.user.id as number }
}

async function practice(agent: ReturnType<typeof request.agent>, areaSlug = 'calculo') {
  const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: [areaSlug] })
  expect(create.status).toBe(201)
  return { id: create.body.attempt.id as string, questions: create.body.questions as { id: string }[] }
}

async function storedItems(attemptId: string) {
  const bank = await getBank()
  const items = (await attemptRef(attemptId).get()).get('items') as { question_id: string; selected_option: string | null; is_flagged: boolean }[]
  return new Map(items.map((i) => [bank.questions.get(i.question_id)!.slug, i]))
}

describe('batched autosave', () => {
  it('saves many answers in one request: 1 read and 1 write, last entry for a question wins', async () => {
    const { agent } = await register('Lote', 'lote@test.local')
    const { id, questions } = await practice(agent)
    const [q1, q2, q3] = questions

    const reads = memory.readCount
    const writes = memory.writeCount
    const res = await agent.put(`/api/attempts/${id}/answers/batch`).send({
      answers: [
        { questionId: q1.id, selectedOption: 'A' },
        { questionId: q2.id, selectedOption: 'B', isFlagged: true },
        { questionId: q1.id, selectedOption: 'C' },
        { questionId: q3.id, isFlagged: true },
      ],
    })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ ok: true, saved: 4, changed: 3, ignored: [] })
    expect(memory.readCount - reads).toBe(1)
    expect(memory.writeCount - writes).toBe(1)

    const items = await storedItems(id)
    expect(items.get(q1.id)).toMatchObject({ selected_option: 'C', is_flagged: false })
    expect(items.get(q2.id)).toMatchObject({ selected_option: 'B', is_flagged: true })
    expect(items.get(q3.id)).toMatchObject({ selected_option: null, is_flagged: true })
  })

  it('is idempotent: resending the same batch writes nothing', async () => {
    const { agent } = await register('Idem', 'idem@test.local')
    const { id, questions } = await practice(agent)
    const payload = { answers: [{ questionId: questions[0].id, selectedOption: 'B' }, { questionId: questions[1].id, isFlagged: true }] }
    expect((await agent.put(`/api/attempts/${id}/answers/batch`).send(payload)).body.changed).toBe(2)

    const writes = memory.writeCount
    const again = await agent.put(`/api/attempts/${id}/answers/batch`).send(payload)
    expect(again.status).toBe(200)
    expect(again.body.changed).toBe(0)
    expect(memory.writeCount).toBe(writes)
    // Clearing an answer (practice) is also a valid change
    const cleared = await agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [{ questionId: questions[0].id, selectedOption: null }] })
    expect(cleared.body.changed).toBe(1)
    expect((await storedItems(id)).get(questions[0].id)?.selected_option).toBeNull()
  })

  it('reports questions that are not part of the attempt without failing the batch', async () => {
    const { agent } = await register('Ajena', 'ajena@test.local')
    const { id, questions } = await practice(agent, 'calculo')
    const other = [...(await getBank()).questions.values()].find((q) => q.area_slug !== 'calculo')!
    const res = await agent.put(`/api/attempts/${id}/answers/batch`).send({
      answers: [{ questionId: questions[0].id, selectedOption: 'A' }, { questionId: other.slug, selectedOption: 'A' }, { questionId: 'no-existe', isFlagged: true }],
    })
    expect(res.status).toBe(200)
    expect(res.body.saved).toBe(1)
    expect(res.body.ignored).toEqual([other.slug, 'no-existe'])
  })

  it('rejects attempts of another user (404), closed attempts (409) and oversized or invalid batches (400)', async () => {
    const a = await register('Dueña', 'duena@test.local')
    const b = await register('Intrusa', 'intrusa@test.local')
    const { id, questions } = await practice(a.agent)
    const entry = { questionId: questions[0].id, selectedOption: 'A' }

    expect((await b.agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [entry] })).status).toBe(404)
    expect((await request(app).put(`/api/attempts/${id}/answers/batch`).send({ answers: [entry] })).status).toBe(401)

    const tooMany = Array.from({ length: MAX_ANSWER_BATCH + 1 }, () => entry)
    expect((await a.agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: tooMany })).status).toBe(400)
    expect((await a.agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [] })).status).toBe(400)
    expect((await a.agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [{ questionId: questions[0].id }] })).status).toBe(400)
    expect((await a.agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [{ questionId: questions[0].id, selectedOption: 'D' }] })).status).toBe(400)

    expect((await a.agent.post(`/api/attempts/${id}/submit`).send()).status).toBe(200)
    expect((await a.agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [entry] })).status).toBe(409)
  })

  it('expires an attempt once time and the grace period ran out instead of saving late answers', async () => {
    const { agent } = await register('Tarde', 'tarde@test.local')
    const { id, questions } = await practice(agent)
    await attemptRef(id).update({ expires_at: Date.now() - SUBMIT_GRACE_MS - 60_000, duration_seconds: 60 })
    const res = await agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [{ questionId: questions[0].id, selectedOption: 'A' }] })
    expect(res.status).toBe(409)
    expect((await attemptRef(id).get()).get('status')).toBe('expired')
  })

  describe('grace period after the deadline (10 min)', () => {
    const MIN = 60_000

    it('is 10 minutes', () => {
      expect(SUBMIT_GRACE_MS).toBe(10 * MIN)
    })

    it('a submit 5 minutes after the deadline applies the pending answers', async () => {
      const { agent } = await register('Cinco', 'cinco@test.local')
      const { id, questions } = await practice(agent)
      await attemptRef(id).update({ expires_at: Date.now() - 5 * MIN, duration_seconds: 60 })
      const answers = questions.map((q) => ({ questionId: q.id, selectedOption: correct.get(q.id) }))

      const submit = await agent.post(`/api/attempts/${id}/submit`).send({ answers })
      expect(submit.status).toBe(200)
      expect(submit.body.report.totalCorrect).toBe(questions.length)
      // Past the deadline it is closed as expired, but with every pending answer
      expect((await attemptRef(id).get()).get('status')).toBe('expired')
    })

    it('a submit 11 minutes after the deadline closes the attempt without the pending answers', async () => {
      const { agent } = await register('Once', 'once@test.local')
      const { id, questions } = await practice(agent)
      // One answer was saved before the deadline; the rest only arrive with the late submit
      const [first, ...rest] = questions
      await agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [{ questionId: first!.id, selectedOption: correct.get(first!.id) }] })
      await attemptRef(id).update({ expires_at: Date.now() - 11 * MIN, duration_seconds: 60 })

      const submit = await agent.post(`/api/attempts/${id}/submit`).send({ answers: rest.map((q) => ({ questionId: q.id, selectedOption: correct.get(q.id) })) })
      expect(submit.status).toBe(200)
      expect(submit.body.report.totalCorrect).toBe(1)
      expect((await attemptRef(id).get()).get('status')).toBe('expired')
    })

    it('opening the attempt or a batched save within the grace period keeps it open and keeps the answers', async () => {
      const { agent } = await register('Margen', 'margen@test.local')
      const { id, questions } = await practice(agent)
      const [q1, q2] = questions
      await attemptRef(id).update({ expires_at: Date.now() - 5 * MIN, duration_seconds: 60 })

      // Reloading the page (GET) does not close it
      const get = await agent.get(`/api/attempts/${id}`)
      expect(get.status).toBe(200)
      expect(get.body.attempt.status).toBe('in_progress')
      expect(get.body.report).toBeUndefined()

      // A last batched save (tab hidden after the deadline) is kept instead of closing the attempt
      const batch = await agent.put(`/api/attempts/${id}/answers/batch`).send({ answers: [{ questionId: q1!.id, selectedOption: correct.get(q1!.id) }] })
      expect(batch.status).toBe(200)
      expect(batch.body.changed).toBe(1)
      // "Repeat failed" on it is refused without closing it
      expect((await agent.post('/api/attempts').send({ mode: 'retry_wrong', sourceAttemptId: id })).status).toBe(409)
      expect((await attemptRef(id).get()).get('status')).toBe('in_progress')

      const submit = await agent.post(`/api/attempts/${id}/submit`).send({ answers: [{ questionId: q2!.id, selectedOption: correct.get(q2!.id) }] })
      expect(submit.body.report.totalCorrect).toBe(2)
    })
  })

  it('submit applies the answers still pending on the client in the same write that scores', async () => {
    const { agent } = await register('Final', 'final@test.local')
    const { id, questions } = await practice(agent)
    const answers = questions.map((q) => ({ questionId: q.id, selectedOption: correct.get(q.id) }))

    const writes = memory.writeCount
    const submit = await agent.post(`/api/attempts/${id}/submit`).send({ answers })
    expect(submit.status).toBe(200)
    // The attempt and its snapshot (attempt_snapshots), in the same transaction
    expect(memory.writeCount - writes).toBe(2)
    expect(submit.body.report.totalCorrect).toBe(questions.length)

    const stored = (await attemptRef(id).get()).data()!
    expect(stored.status).toBe('completed')
    expect(stored.summary.evaluable).toEqual({ correct: questions.length, total: questions.length })
    // Once closed, late answers sent with a repeated submit are ignored
    const again = await agent.post(`/api/attempts/${id}/submit`).send({ answers: answers.map((a) => ({ ...a, selectedOption: wrong(a.questionId) })) })
    expect(again.body.report.totalCorrect).toBe(questions.length)
    expect((await agent.post(`/api/attempts/${id}/submit`).send({ answers: 'x' })).status).toBe(400)
  })
})

describe('precomputed summaries in the teacher panel', () => {
  it('overview and exports read the stored summary, not the question items, and repeat loads hit the cache', async () => {
    const teacher = await register('Docente', 'docente@test.local')
    const admin = request.agent(app)
    await admin.post('/api/auth/login').send({ email: 'admin@test.local', password: 'Test-Admin-Pass-9' })
    expect((await admin.patch(`/api/admin/users/${teacher.id}/role`).send({ role: 'teacher' })).status).toBe(200)
    const classroom = (await teacher.agent.post('/api/teacher/classrooms').send({ name: 'Grupo', description: '' })).body.classroom

    const students = []
    for (let i = 0; i < 3; i++) {
      const s = await register(`Alumno ${i}`, `alumno${i}@test.local`)
      expect((await s.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })).status).toBe(201)
      const { id, questions } = await practice(s.agent)
      const answers = questions.map((q, n) => ({ questionId: q.id, selectedOption: n % 2 === 0 ? correct.get(q.id) : wrong(q.id) }))
      expect((await s.agent.post(`/api/attempts/${id}/submit`).send({ answers })).status).toBe(200)
      students.push({ ...s, attemptId: id, expected: answers.filter((_, n) => n % 2 === 0).length, total: answers.length })
    }

    // Tamper with the stored items: if the panel re-scored items instead of using `summary`, numbers would change
    for (const s of students) {
      const doc = (await attemptRef(s.attemptId).get()).data()!
      expect(doc.summary.evaluable).toEqual({ correct: s.expected, total: s.total })
      await attemptRef(s.attemptId).update({ items: doc.items.map((it: any) => ({ ...it, selected_option: null })) })
    }
    clearAttemptsCache()

    const overview = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/overview`)
    expect(overview.status).toBe(200)
    expect(overview.body.kpis.completedAttempts).toBe(3)
    for (const s of students) {
      const row = overview.body.students.find((r: any) => r.id === s.id)
      expect(row.lastScore).toBe(s.expected)
    }

    // Second load inside the TTL: only the classroom, members, assignments and notes are read again
    const reads = memory.readCount
    await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/overview`)
    const secondLoad = memory.readCount - reads
    expect(secondLoad).toBeLessThanOrEqual(1 + students.length + 1 + 1)
    expect(memory.store.col('attempts').size).toBe(3)

    const csv = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/export.csv`)
    expect(csv.status).toBe(200)
    // Same reads as the overview, plus at most the teacher's name
    expect(memory.readCount - reads - secondLoad).toBeLessThanOrEqual(secondLoad + 1)
  })
})
