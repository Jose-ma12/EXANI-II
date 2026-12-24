import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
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
const { buildAttemptSnapshot } = await import('../services/attemptSnapshot.js')
const { exportCollections } = await import('../services/backup.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore
type OptionLabel = import('../db/collections.js').OptionLabel
type AttemptDoc = import('../db/collections.js').AttemptDoc
type QuestionDoc = import('../db/collections.js').QuestionDoc
type Agent = ReturnType<typeof request.agent>

const app = createApp()
const PASSWORD = 'Password123!'
const snapshotRef = (id: string) => db.collection('attempt_snapshots').doc(id)
const LABELS: OptionLabel[] = ['A', 'B', 'C']

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
})

afterAll(() => memory.clear())

let seq = 0
async function register(role?: 'teacher') {
  seq++
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/register').send({ name: `Copia ${seq}`, email: `copia${seq}@test.local`, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  if (role) {
    const admin = await asAdmin()
    expect((await admin.patch(`/api/admin/users/${res.body.user.id}/role`).send({ role })).status).toBe(200)
  }
  return { agent, id: res.body.user.id as number }
}

async function asAdmin() {
  const agent = request.agent(app)
  expect((await agent.post('/api/auth/login').send({ email: 'admin@test.local', password: 'Test-Admin-Pass-9' })).status).toBe(200)
  return agent
}

const correctOf = async (slug: string) => (await getBank()).questionBySlug.get(slug)!.options.find((o) => o.is_correct)!.label

/** Admin edit through the real route: new prompt, explanations and correct option. */
async function editQuestion(admin: Agent, q: QuestionDoc, correct: OptionLabel) {
  const passage = q.passage_id ? (await getBank()).passages.get(q.passage_id)!.slug : null
  const res = await admin.put(`/api/admin/questions/${q.slug}`).send({
    slug: q.slug, areaSlug: q.area_slug, subareaSlug: q.subarea_slug, topic: 'Tema editado', passageSlug: passage,
    prompt: 'Enunciado editado después de entregar', imageUrl: null, difficulty: q.difficulty, status: q.status,
    options: q.options.map((o) => ({ label: o.label, text: `${o.text} (editada)`, isCorrect: o.label === correct, explanation: 'Explicación editada' })),
  })
  expect(res.status).toBe(200)
}

/** Practice on `area` with the first question right and the second wrong, submitted. */
async function finished(agent: Agent, area = 'calculo') {
  const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: [area] })
  expect(create.status).toBe(201)
  const id = create.body.attempt.id as string
  const [q1, q2] = create.body.questions as { id: string }[]
  const right = await correctOf(q1!.id)
  const q2Correct = await correctOf(q2!.id)
  const submit = await agent.post(`/api/attempts/${id}/submit`).send({
    answers: [{ questionId: q1!.id, selectedOption: right }, { questionId: q2!.id, selectedOption: LABELS.find((l) => l !== q2Correct)! }],
  })
  expect(submit.status).toBe(200)
  return { id, q1: q1!.id, q2: q2!.id, right, submit: submit.body }
}

const pick = (report: { questions: { question: { id: string } }[] }, slug: string) => report.questions.find((x) => x.question.id === slug) as any

describe('attempt snapshots', () => {
  it('is written when the attempt closes, never sent while it is open', async () => {
    const { agent } = await register()
    const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    const id = create.body.attempt.id as string
    const open = await agent.get(`/api/attempts/${id}`)
    expect(open.body.report).toBeUndefined()
    expect(JSON.stringify(open.body)).not.toMatch(/explanation|correctOption|isCorrect/)
    expect((await snapshotRef(id).get()).exists).toBe(false)

    expect((await agent.post(`/api/attempts/${id}/submit`).send()).status).toBe(200)
    const snap = (await snapshotRef(id).get()).data()!
    const stored = (await db.collection('attempts').doc(id).get()).data() as AttemptDoc
    expect(snap.questions).toHaveLength(stored.items.length)
    expect(snap.questions[0]).toMatchObject({ prompt: expect.any(String), correct_option: expect.stringMatching(/^[ABC]$/), area_name: expect.any(String), subarea_name: expect.any(String) })
    expect(snap.questions[0].options.map((o: { label: string }) => o.label)).toEqual(LABELS)
  })

  it('keeps the student and teacher reviews and the grade after the question is edited', async () => {
    const teacher = await register('teacher')
    const classroom = (await teacher.agent.post('/api/teacher/classrooms').send({ name: 'Grupo copia', description: '' })).body.classroom
    const student = await register()
    expect((await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })).status).toBe(201)
    const { id, q1, q2, right, submit } = await finished(student.agent)
    const before = pick(submit.report, q1)
    const teacherUrl = `/api/teacher/classrooms/${classroom.id}/students/${student.id}/attempts/${id}`
    const teacherBefore = (await teacher.agent.get(teacherUrl)).body.report

    const admin = await asAdmin()
    const bank = await getBank()
    await editQuestion(admin, bank.questionBySlug.get(q1)!, LABELS.find((l) => l !== right)!)
    // q2's wrong answer becomes the correct one in the bank
    const q2Selected = pick(submit.report, q2).selected as OptionLabel
    await editQuestion(admin, bank.questionBySlug.get(q2)!, q2Selected)
    expect((await getBank()).questionBySlug.get(q1)!.prompt).toBe('Enunciado editado después de entregar')

    const after = await student.agent.get(`/api/attempts/${id}`)
    expect(after.status).toBe(200)
    expect(after.body.report.totalCorrect).toBe(submit.report.totalCorrect)
    expect(after.body.report.areaScores).toEqual(submit.report.areaScores)
    expect(pick(after.body.report, q1)).toEqual(before)
    expect(pick(after.body.report, q1).isCorrect).toBe(true)
    expect(pick(after.body.report, q2).isCorrect).toBe(false)
    expect(after.body.report.questions).toEqual(submit.report.questions)
    expect(after.body.questions).toEqual(submit.questions)
    expect(JSON.stringify(after.body)).not.toContain('editad')

    const teacherAfter = await teacher.agent.get(teacherUrl)
    expect(teacherAfter.status).toBe(200)
    expect(teacherAfter.body.report).toEqual(teacherBefore)
  })

  it('keeps the reading as it was', async () => {
    const { agent } = await register()
    const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['lectora'] })
    expect(create.status).toBe(201)
    const id = create.body.attempt.id as string
    const withPassage = (create.body.questions as { id: string; passageId?: string; passageText?: string }[]).find((q) => q.passageId)!
    expect((await agent.post(`/api/attempts/${id}/submit`).send()).status).toBe(200)
    const snap = (await snapshotRef(id).get()).data()!
    // Each reading once, even when several questions share it
    const ids = snap.passages.map((p: { id: string }) => p.id)
    expect(new Set(ids).size).toBe(ids.length)

    const bank = await getBank()
    const passage = bank.passageBySlug.get(withPassage.passageId!)!
    const admin = await asAdmin()
    const res = await admin.put(`/api/admin/passages/${passage.slug}`).send({ slug: passage.slug, title: 'Título editado', text: 'Texto editado de la lectura.', areaSlug: passage.area_slug })
    expect(res.status).toBe(200)
    const review = await agent.get(`/api/attempts/${id}`)
    expect(pick(review.body.report, withPassage.id).question.passageText).toBe(withPassage.passageText)
  })

  it('still opens older attempts without a snapshot, against the current bank', async () => {
    const { agent } = await register()
    const { id, q1 } = await finished(agent)
    await snapshotRef(id).delete()
    const admin = await asAdmin()
    await editQuestion(admin, (await getBank()).questionBySlug.get(q1)!, await correctOf(q1))
    const review = await agent.get(`/api/attempts/${id}`)
    expect(review.status).toBe(200)
    expect(pick(review.body.report, q1).question.prompt).toBe('Enunciado editado después de entregar')
  })

  it('is removed with the account and included in the backup', async () => {
    const { agent, id: userId } = await register()
    const { id } = await finished(agent)
    const dir = mkdtempSync(path.join(tmpdir(), 'exani-snap-'))
    try {
      await exportCollections(dir)
      const backup = JSON.parse(readFileSync(path.join(dir, 'attempt_snapshots.json'), 'utf8')) as { id: string }[]
      expect(backup.some((d) => d.id === id)).toBe(true)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    expect((await agent.delete('/api/auth/account').send({ password: PASSWORD })).status).toBe(200)
    expect((await snapshotRef(id).get()).exists).toBe(false)
    expect((await db.collection('attempt_snapshots').where('user_id', '==', userId).get()).size).toBe(0)
  })

  it('fits comfortably in a Firestore document for the largest possible exam', async () => {
    const bank = await getBank()
    // Longest active questions of each subarea, as many as its quota: an upper bound for any real exam
    const longest = (areaSlug: string) => {
      const area = bank.areaBySlug.get(areaSlug)!
      return area.subareas.flatMap((s) => [...bank.questions.values()]
        .filter((q) => q.area_slug === areaSlug && q.subarea_slug === s.slug)
        .map((q) => ({ q, size: JSON.stringify(q).length + (q.passage_id ? bank.passages.get(q.passage_id)?.text.length ?? 0 : 0) }))
        .sort((a, b) => b.size - a.size)
        .slice(0, s.question_quota)
        .map((x) => x.q))
    }
    const transversal = bank.areas.filter((a) => a.kind !== 'modulo').map((a) => a.slug)
    const modules = bank.areas.filter((a) => a.kind === 'modulo').map((a) => a.slug)
    let largest = 0
    for (let i = 0; i < modules.length; i++) {
      for (let j = i; j < modules.length; j++) {
        const slugs = [...transversal, modules[i]!, ...(j === i ? [] : [modules[j]!])]
        const questions = slugs.flatMap(longest)
        const attempt = { id: 'x', user_id: 1, items: questions.map((q, n) => ({ question_id: q.id, position: n + 1, option_order: LABELS, selected_option: null, is_flagged: false, updated_at: 0 })) } as unknown as AttemptDoc
        largest = Math.max(largest, Buffer.byteLength(JSON.stringify(buildAttemptSnapshot(attempt, bank))))
      }
    }
    // Firestore allows 1 MiB per document; the snapshot must stay well below half of it
    expect(largest).toBeGreaterThan(10_000)
    expect(largest).toBeLessThan(512 * 1024)
    console.info(`[snapshot] mayor copia posible: ${(largest / 1024).toFixed(0)} KiB`)
  })

  it('lists the areas in exam order (catalog sort_order), not alphabetically', async () => {
    const { agent } = await register()
    const create = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['quimica', 'administracion'], includeEnglish: false })
    expect(create.status).toBe(201)
    const submit = await agent.post(`/api/attempts/${create.body.attempt.id}/submit`).send()
    const order = (submit.body.report.areaScores as { areaId: string }[]).map((a) => a.areaId)
    const bank = await getBank()
    expect(order).toEqual([...order].sort((a, b) => bank.areaBySlug.get(a)!.sort_order - bank.areaBySlug.get(b)!.sort_order))
    // Alphabetically "Pensamiento matemático" would come before "Redacción indirecta"
    expect(order.slice(0, 3)).toEqual(['lectora', 'redaccion', 'matematica'])
  })
})
