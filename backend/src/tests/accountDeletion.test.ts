import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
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
const { invalidateSessionCache } = await import('../middleware/auth.js')
const { clearAttemptsCache } = await import('../services/attemptStats.js')
const { clearUserBasicCache } = await import('../services/users.js')
const { PRIVACY_NOTICE_VERSION } = await import('../config/privacy.js')
const { MemoryFirestore } = await import('../db/memoryFirestore.js')
const memory = db as unknown as InstanceType<typeof MemoryFirestore>
type Agent = ReturnType<typeof request.agent>

const app = createApp()
const PASSWORD = 'Password123!'
const USER_COLLECTIONS = ['users', 'user_emails', 'sessions', 'attempts', 'question_reports', 'counters', 'user_stats',
  'classrooms', 'classroomCodes', 'classroomMembers', 'assignments', 'teacherNotes']

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
}, 120_000)

beforeEach(async () => {
  for (const name of USER_COLLECTIONS) memory.store.collections.delete(name)
  invalidateSessionCache()
  clearAttemptsCache()
  clearUserBasicCache()
  await runSeed()
})

afterEach(() => { vi.restoreAllMocks() })
afterAll(() => memory.clear())

async function register(name: string, email: string) {
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/register').send({ name, email, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  return { agent, id: res.body.user.id as number, email }
}
async function login(email: string, password: string) {
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/login').send({ email, password })
  return { agent, res }
}
const asAdmin = async () => (await login('admin@test.local', 'Test-Admin-Pass-9')).agent
async function withRole(role: 'teacher' | 'admin', name: string, email: string) {
  const u = await register(name, email)
  expect((await (await asAdmin()).patch(`/api/admin/users/${u.id}/role`).send({ role })).status).toBe(200)
  return { ...u, agent: (await login(email, PASSWORD)).agent }
}
const deleteAccount = (agent: Agent, password: string) => agent.delete('/api/auth/account').send({ password })
const count = async (name: string, field: string, value: unknown) => (await db.collection(name).where(field, '==', value).get()).size

/** A student with an attempt, a group membership, a teacher note and a question report. */
async function studentWithData() {
  const teacher = await withRole('teacher', 'Docente', 'docente@test.local')
  const classroom = (await teacher.agent.post('/api/teacher/classrooms').send({ name: 'Grupo 6A', description: '' })).body.classroom
  const student = await register('Alumna', 'alumna@test.local')
  const classmate = await register('Compañero', 'companero@test.local')
  for (const s of [student, classmate]) expect((await s.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })).status).toBe(201)

  const create = await student.agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
  const attemptId = create.body.attempt.id as string
  const questionId = create.body.questions[0].id as string
  expect((await student.agent.post(`/api/attempts/${attemptId}/submit`).send()).status).toBe(200)
  expect((await student.agent.post('/api/reports').send({ questionId, attemptId, reason: 'Error en opciones', notes: 'La opción B está repetida' })).status).toBe(201)
  expect((await teacher.agent.post(`/api/teacher/classrooms/${classroom.id}/students/${student.id}/notes`).send({ content: 'Buen avance', visibleToStudent: true })).status).toBe(201)
  return { teacher, classroom, student, classmate, attemptId }
}
const studentCount = async (id: string) => Number((await db.collection('classrooms').doc(id).get()).get('studentCount'))

describe('DELETE /api/auth/account', () => {
  it('requires a session and the current password', async () => {
    expect((await request(app).delete('/api/auth/account').send({ password: PASSWORD })).status).toBe(401)
    const { student } = await studentWithData()
    expect((await deleteAccount(student.agent, 'otra-cosa')).status).toBe(400)
    expect((await student.agent.delete('/api/auth/account').send({})).status).toBe(400)
    // Nothing was deleted
    expect((await db.collection('users').doc(String(student.id)).get()).exists).toBe(true)
    expect(await count('attempts', 'user_id', student.id)).toBe(1)
  }, 60_000)

  it("deletes the student's data, adjusts the group and anonymizes their reports", async () => {
    const { classroom, student, classmate } = await studentWithData()
    const otherDevice = (await login(student.email, PASSWORD)).agent
    expect(await studentCount(classroom.id)).toBe(2)

    const res = await deleteAccount(student.agent, PASSWORD)
    expect(res.status).toBe(200)
    expect(res.headers['set-cookie']?.join(';')).toMatch(/exani_session_test=;/)

    expect((await db.collection('users').doc(String(student.id)).get()).exists).toBe(false)
    expect((await db.collection('user_emails').doc(student.email).get()).exists).toBe(false)
    expect(await count('sessions', 'user_id', student.id)).toBe(0)
    expect(await count('attempts', 'user_id', student.id)).toBe(0)
    expect(await count('classroomMembers', 'studentId', student.id)).toBe(0)
    expect(await count('teacherNotes', 'studentId', student.id)).toBe(0)
    expect(await studentCount(classroom.id)).toBe(1)

    const reports = (await db.collection('question_reports').get()).docs.map((d) => d.data())
    expect(reports).toHaveLength(1)
    // Only the reason is kept: the free text the student wrote is removed too
    expect(reports[0]).toMatchObject({ user_id: null, attempt_id: null, notes: '', reason: 'Error en opciones' })

    // Every session stops working, cached or not; the classmate is untouched
    expect((await student.agent.get('/api/auth/me')).status).toBe(401)
    expect((await otherDevice.get('/api/auth/me')).status).toBe(401)
    expect((await classmate.agent.get('/api/auth/me')).status).toBe(200)
    expect(await count('classroomMembers', 'studentId', classmate.id)).toBe(1)
    // The email can be registered again
    expect((await request(app).post('/api/auth/register').send({ name: 'Nueva', email: student.email, password: PASSWORD, acceptedPrivacy: true })).status).toBe(201)
  }, 60_000)

  it('can be repeated after a failure halfway, without counting a membership twice', async () => {
    const { classroom, student } = await studentWithData()
    // The membership step fails once: attempts and notes are already gone, the user is not
    vi.spyOn(MemoryFirestore.prototype, 'runTransaction').mockRejectedValueOnce(new Error('fallo simulado'))
    const failed = await deleteAccount(student.agent, PASSWORD)
    expect(failed.status).toBe(500)
    expect(await count('attempts', 'user_id', student.id)).toBe(0)
    expect((await db.collection('users').doc(String(student.id)).get()).exists).toBe(true)
    expect(await studentCount(classroom.id)).toBe(2)

    // The user can still log in and repeat it
    const again = (await login(student.email, PASSWORD)).agent
    expect((await deleteAccount(again, PASSWORD)).status).toBe(200)
    expect(await studentCount(classroom.id)).toBe(1)
    expect((await db.collection('users').doc(String(student.id)).get()).exists).toBe(false)
    expect(await count('classroomMembers', 'studentId', student.id)).toBe(0)
  }, 60_000)

  it('does not delete the last active admin', async () => {
    const admin = await asAdmin()
    const blocked = await deleteAccount(admin, 'Test-Admin-Pass-9')
    expect(blocked.status).toBe(409)
    expect(blocked.body.error).toMatch(/único administrador/)

    // With another active admin it is allowed
    await withRole('admin', 'Otra admin', 'admin2@test.local')
    expect((await deleteAccount(admin, 'Test-Admin-Pass-9')).status).toBe(200)
  }, 60_000)

  it('does not delete a teacher who still has groups, archived ones included', async () => {
    const teacher = await withRole('teacher', 'Docente', 'docente@test.local')
    const classroom = (await teacher.agent.post('/api/teacher/classrooms').send({ name: 'Grupo', description: '' })).body.classroom
    expect((await teacher.agent.patch(`/api/teacher/classrooms/${classroom.id}`).send({ isActive: false })).status).toBe(200)
    const blocked = await deleteAccount(teacher.agent, PASSWORD)
    expect(blocked.status).toBe(409)
    expect(blocked.body.error).toMatch(/grupo/)
    expect((await db.collection('users').doc(String(teacher.id)).get()).exists).toBe(true)

    const free = await withRole('teacher', 'Sin grupos', 'singrupos@test.local')
    expect((await deleteAccount(free.agent, PASSWORD)).status).toBe(200)
  }, 60_000)
})

describe('deleting an archived classroom', () => {
  /** Archived classroom with a member, an assignment, a note and a finished attempt of that student. */
  async function archivedClassroom() {
    const { teacher, classroom, student, attemptId } = await studentWithData()
    const assignment = await teacher.agent.post(`/api/teacher/classrooms/${classroom.id}/assignments`)
      .send({ title: 'Repaso', config: { mode: 'practice', selectedModuleSlugs: ['calculo'] } })
    expect(assignment.status).toBe(201)
    return { teacher, classroom, student, attemptId }
  }
  const remaining = async (classroomId: string) => ({
    members: await count('classroomMembers', 'classroomId', classroomId),
    assignments: await count('assignments', 'classroomId', classroomId),
    notes: await count('teacherNotes', 'classroomId', classroomId),
    codes: await count('classroomCodes', 'classroomId', classroomId),
  })

  it('only deletes archived classrooms, for their teacher or an admin', async () => {
    const { teacher, classroom, student } = await archivedClassroom()
    const base = `/api/teacher/classrooms/${classroom.id}`
    // An active classroom must be archived first
    const active = await teacher.agent.delete(base)
    expect(active.status).toBe(409)
    expect(active.body.error).toMatch(/Archiva/)
    expect((await teacher.agent.patch(base).send({ isActive: false })).status).toBe(200)

    const otherTeacher = await withRole('teacher', 'Otra docente', 'otra@test.local')
    expect((await otherTeacher.agent.delete(base)).status).toBe(404)
    expect((await student.agent.delete(base)).status).toBe(403)
    expect((await db.collection('classrooms').doc(classroom.id).get()).exists).toBe(true)

    // An admin may delete it as well
    expect((await (await asAdmin()).delete(base)).status).toBe(200)
    expect((await db.collection('classrooms').doc(classroom.id).get()).exists).toBe(false)
  }, 60_000)

  it('deletes memberships, assignments, notes and the join code, but no student account or attempt', async () => {
    const { teacher, classroom, student, attemptId } = await archivedClassroom()
    const base = `/api/teacher/classrooms/${classroom.id}`
    expect(await remaining(classroom.id)).toEqual({ members: 2, assignments: 1, notes: 1, codes: 1 })
    expect((await teacher.agent.patch(base).send({ isActive: false })).status).toBe(200)

    expect((await teacher.agent.delete(base)).status).toBe(200)
    expect(await remaining(classroom.id)).toEqual({ members: 0, assignments: 0, notes: 0, codes: 0 })
    expect((await db.collection('classrooms').doc(classroom.id).get()).exists).toBe(false)
    expect((await db.collection('classroomCodes').doc(classroom.joinCode).get()).exists).toBe(false)

    expect((await student.agent.get('/api/auth/me')).status).toBe(200)
    expect((await db.collection('attempts').doc(attemptId).get()).exists).toBe(true)
    expect((await student.agent.get('/api/student/classrooms')).body.items).toHaveLength(0)
    // Deleting it again is harmless
    expect((await teacher.agent.delete(base)).status).toBe(404)

    // Without groups left, the teacher can now delete the account
    expect((await deleteAccount(teacher.agent, PASSWORD)).status).toBe(200)
  }, 60_000)
})

describe('privacy notice acceptance at registration', () => {
  it('is required by the server and stored with its date and version', async () => {
    const body = { name: 'Nueva', email: 'nueva@test.local', password: PASSWORD }
    for (const acceptedPrivacy of [undefined, false, 'true', 1]) {
      const res = await request(app).post('/api/auth/register').send({ ...body, acceptedPrivacy })
      expect(res.status).toBe(400)
      expect(res.body.code).toBe('PRIVACY_NOT_ACCEPTED')
    }
    expect((await db.collection('user_emails').doc('nueva@test.local').get()).exists).toBe(false)

    const before = Date.now()
    const ok = await request(app).post('/api/auth/register').send({ ...body, acceptedPrivacy: true })
    expect(ok.status).toBe(201)
    const stored = (await db.collection('users').doc(String(ok.body.user.id)).get()).data()!
    expect(stored.privacy_version).toBe(PRIVACY_NOTICE_VERSION)
    expect(Date.parse(stored.privacy_accepted_at)).toBeGreaterThanOrEqual(before - 1000)
  }, 60_000)
})
