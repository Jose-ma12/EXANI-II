import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'
import ExcelJS from 'exceljs'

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
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore

const app = createApp()

/** Saves one answer/flag through the batched endpoint, the only one the client uses to save answers. */
function saveAnswer(agent: ReturnType<typeof request.agent>, attemptId: string, questionId: string, patch: { selectedOption?: string | null; isFlagged?: boolean }) {
  return agent.put(`/api/attempts/${attemptId}/answers/batch`).send({ answers: [{ questionId, ...patch }] })
}
const correct = new Map<string, string>()
const PASSWORD = 'Password123!'
const USER_COLLECTIONS = ['users', 'user_emails', 'sessions', 'attempts', 'question_reports', 'counters', 'user_stats',
  'classrooms', 'classroomCodes', 'classroomMembers', 'assignments', 'teacherNotes']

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
  return { agent, id: res.body.user.id as number, res }
}

async function login(email: string, password: string) {
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/login').send({ email, password })
  expect(res.status).toBe(200)
  return { agent, id: res.body.user.id as number }
}

const asAdmin = () => login('admin@test.local', 'Test-Admin-Pass-9')

async function makeTeacher(name: string, email: string) {
  const t = await register(name, email)
  const admin = await asAdmin()
  const promote = await admin.agent.patch(`/api/admin/users/${t.id}/role`).send({ role: 'teacher' })
  expect(promote.status).toBe(200)
  expect(promote.body.user.role).toBe('teacher')
  return t
}

async function newClassroom(teacher: Awaited<ReturnType<typeof register>>, name = 'Grupo 6A') {
  const res = await teacher.agent.post('/api/teacher/classrooms').send({ name, description: 'Preparación EXANI-II' })
  expect(res.status).toBe(201)
  return res.body.classroom as { id: string; joinCode: string }
}

/** Practice attempt on `areaSlug`, answering every question correctly, then submitted. */
async function finishPractice(student: Awaited<ReturnType<typeof register>>, areaSlug: string, config: Record<string, unknown> = {}) {
  const create = await student.agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: [areaSlug], config })
  expect(create.status).toBe(201)
  const id = create.body.attempt.id as string
  for (const q of create.body.questions) await saveAnswer(student.agent, id, q.id, { selectedOption: correct.get(q.id) })
  expect((await student.agent.post(`/api/attempts/${id}/submit`).send()).status).toBe(200)
  return id
}

function collectBuffer(r: any, cb: (err: Error | null, value?: Buffer) => void) {
  const chunks: Buffer[] = []
  r.on('data', (c: Buffer) => chunks.push(c))
  r.on('end', () => cb(null, Buffer.concat(chunks)))
}

function workbookValues(workbook: ExcelJS.Workbook) {
  const values: unknown[] = []
  workbook.eachSheet((sheet) => sheet.eachRow((row) => row.eachCell((cell) => values.push(cell.value))))
  return JSON.stringify(values)
}

describe('roles', () => {
  it('public registration always creates students, even if a privileged role is sent', async () => {
    for (const role of ['teacher', 'admin']) {
      const res = await request(app).post('/api/auth/register').send({ name: 'Colado', email: `colado-${role}@test.local`, password: PASSWORD, acceptedPrivacy: true, role })
      expect(res.status).toBe(201)
      expect(res.body.user.role).toBe('student')
    }
  })

  it('only an admin can promote to teacher and an admin cannot drop their own admin role', async () => {
    const target = await register('Futura Docente', 'futura@test.local')
    const other = await register('Otro Alumno', 'otro@test.local')
    expect((await other.agent.patch(`/api/admin/users/${target.id}/role`).send({ role: 'teacher' })).status).toBe(403)

    const teacher = await makeTeacher('Docente Uno', 'docente1@test.local')
    expect((await teacher.agent.patch(`/api/admin/users/${target.id}/role`).send({ role: 'teacher' })).status).toBe(403)
    expect((await teacher.agent.get('/api/admin/users')).status).toBe(403)
    expect((await teacher.agent.get('/api/admin/stats')).status).toBe(403)

    const admin = await asAdmin()
    const self = await admin.agent.patch(`/api/admin/users/${admin.id}/role`).send({ role: 'teacher' })
    expect(self.status).toBe(400)
    expect((await admin.agent.patch(`/api/admin/users/${target.id}/role`).send({ role: 'owner' })).status).toBe(400)

    const list = await admin.agent.get('/api/admin/users?q=docente&pageSize=10')
    expect(list.status).toBe(200)
    expect(list.body.items.map((u: any) => u.email)).toContain('docente1@test.local')
    expect(JSON.stringify(list.body)).not.toMatch(/password/i)
  })

  it('keeps the last active admin even when the change comes from the admin API key', async () => {
    const admin = await asAdmin()
    const byKey = await request(app).patch(`/api/admin/users/${admin.id}/role`)
      .set('x-admin-key', 'test-admin-key').send({ role: 'teacher' })
    expect(byKey.status).toBe(400)
    expect(byKey.body.error).toMatch(/administrador activo/i)
  })
})

describe('classrooms and joining', () => {
  it('teacher creates a group with a dictation-friendly code; students join idempotently', async () => {
    const teacher = await makeTeacher('Docente', 'doc@test.local')
    const classroom = await newClassroom(teacher)
    expect(classroom.joinCode).toMatch(/^[A-HJKMNP-Z2-9]{8}$/)

    const student = await register('Alumna', 'alumna@test.local')
    const spaced = `${classroom.joinCode.slice(0, 4).toLowerCase()} ${classroom.joinCode.slice(4).toLowerCase()}`
    const join = await student.agent.post('/api/student/classrooms/join').send({ joinCode: spaced })
    expect(join.status).toBe(201)
    expect(join.body.classroom.teacherName).toBe('Docente')
    const again = await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })
    expect(again.status).toBe(200)
    expect(again.body.alreadyMember).toBe(true)
    expect((await student.agent.post('/api/student/classrooms/join').send({ joinCode: 'ZZZZ2222' })).status).toBe(404)

    const mine = await student.agent.get('/api/student/classrooms')
    expect(mine.body.items).toHaveLength(1)
    const list = await teacher.agent.get('/api/teacher/classrooms')
    expect(list.body.items[0].studentCount).toBe(1)

    // Regenerating invalidates the old code; archiving closes the group to new students
    const regen = await teacher.agent.patch(`/api/teacher/classrooms/${classroom.id}`).send({ regenerateCode: true })
    expect(regen.body.classroom.joinCode).not.toBe(classroom.joinCode)
    const late = await register('Tardío', 'tardio@test.local')
    expect((await late.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })).status).toBe(404)
    await teacher.agent.patch(`/api/teacher/classrooms/${classroom.id}`).send({ isActive: false })
    expect((await late.agent.post('/api/student/classrooms/join').send({ joinCode: regen.body.classroom.joinCode })).status).toBe(409)
  })

  it('leaving or being removed keeps the account and its attempts', async () => {
    const teacher = await makeTeacher('Docente', 'doc@test.local')
    const classroom = await newClassroom(teacher)
    const student = await register('Alumno', 'alumno@test.local')
    await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })
    await finishPractice(student, 'calculo')

    expect((await teacher.agent.delete(`/api/teacher/classrooms/${classroom.id}/members/${student.id}`)).status).toBe(200)
    expect((await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/students/${student.id}`)).status).toBe(404)
    expect((await student.agent.get('/api/student/classrooms')).body.items).toHaveLength(0)
    expect((await student.agent.get('/api/auth/me')).status).toBe(200)
    expect((await student.agent.get('/api/attempts')).body.attempts).toHaveLength(1)

    await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })
    expect((await student.agent.delete(`/api/student/classrooms/${classroom.id}/leave`)).status).toBe(200)
    expect((await student.agent.delete(`/api/student/classrooms/${classroom.id}/leave`)).status).toBe(404)
  })
})

describe('teacher dashboard and isolation', () => {
  it('teacher sees overview, weak areas, student record and finished-attempt review; other teachers get 404', async () => {
    const teacher = await makeTeacher('Docente A', 'doca@test.local')
    const classroom = await newClassroom(teacher)
    const student = await register('Alumna', 'alumna@test.local')
    await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })
    const attemptId = await finishPractice(student, 'calculo')
    const open = await student.agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['fisica'] })

    const overview = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/overview`)
    expect(overview.status).toBe(200)
    expect(overview.body.kpis.activeStudents).toBe(1)
    expect(overview.body.kpis.completedAttempts).toBe(1)
    expect(overview.body.kpis.avgEvaluablePercent).toBe(100)
    expect(overview.body.areas[0].areaSlug).toBe('calculo')
    expect(overview.body.subareas.length).toBeGreaterThan(0)
    expect(overview.body.students[0]).toMatchObject({ id: student.id, completedAttempts: 1, avgPercent: 100, alert: false })

    const record = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/students/${student.id}`)
    expect(record.status).toBe(200)
    expect(record.body.attempts).toHaveLength(2)
    expect(record.body.evolution).toHaveLength(1)

    const review = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/students/${student.id}/attempts/${attemptId}`)
    expect(review.status).toBe(200)
    expect(review.body.report.questions[0]).toHaveProperty('correctOption')
    expect(review.body.report.questions[0].explanations.A).toBeTruthy()
    expect((await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/students/${student.id}/attempts/${open.body.attempt.id}`)).status).toBe(409)

    // A second teacher cannot reach any of it
    const intruder = await makeTeacher('Docente B', 'docb@test.local')
    const base = `/api/teacher/classrooms/${classroom.id}`
    for (const path of ['/overview', `/students/${student.id}`, `/students/${student.id}/attempts/${attemptId}`, '/assignments', '/export.csv', '/export.xlsx', `/students/${student.id}/export.csv`, `/students/${student.id}/export.xlsx`]) {
      expect((await intruder.agent.get(base + path)).status).toBe(404)
    }
    expect((await intruder.agent.patch(base).send({ name: 'Robado' })).status).toBe(404)
    expect((await intruder.agent.delete(`${base}/members/${student.id}`)).status).toBe(404)
    expect((await intruder.agent.post(`${base}/students/${student.id}/notes`).send({ content: 'x' })).status).toBe(404)
    expect((await intruder.agent.get('/api/teacher/classrooms')).body.items).toHaveLength(0)

    // Students outside the group are invisible even to the group's own teacher
    const stranger = await register('Ajeno', 'ajeno@test.local')
    expect((await teacher.agent.get(`${base}/students/${stranger.id}`)).status).toBe(404)

    // Admins can supervise every group
    const admin = await asAdmin()
    const all = await admin.agent.get('/api/teacher/classrooms')
    expect(all.body.items[0].teacherName).toBe('Docente A')
    expect((await admin.agent.get(`${base}/overview`)).status).toBe(200)
  })

  it('students cannot use teacher or admin APIs and only see notes marked visible', async () => {
    const teacher = await makeTeacher('Docente', 'doc@test.local')
    const classroom = await newClassroom(teacher)
    const student = await register('Alumno', 'alumno@test.local')
    await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })

    expect((await student.agent.get('/api/teacher/classrooms')).status).toBe(403)
    expect((await student.agent.get(`/api/teacher/classrooms/${classroom.id}/overview`)).status).toBe(403)
    expect((await student.agent.get('/api/admin/users')).status).toBe(403)
    expect((await request(app).get('/api/student/feedback')).status).toBe(401)
    for (const path of [`/api/teacher/classrooms/${classroom.id}/export.csv`, `/api/teacher/classrooms/${classroom.id}/export.xlsx`, `/api/teacher/classrooms/${classroom.id}/students/${student.id}/export.csv`, `/api/teacher/classrooms/${classroom.id}/students/${student.id}/export.xlsx`]) {
      expect((await student.agent.get(path)).status).toBe(403)
    }

    const base = `/api/teacher/classrooms/${classroom.id}/students/${student.id}/notes`
    const priv = await teacher.agent.post(base).send({ content: 'NOTA PRIVADA: revisar hábitos', visibleToStudent: false })
    const pub = await teacher.agent.post(base).send({ content: 'Buen avance en cálculo', visibleToStudent: true })
    expect(priv.status).toBe(201)
    expect(pub.status).toBe(201)

    const feedback = await student.agent.get('/api/student/feedback')
    expect(feedback.body.items).toHaveLength(1)
    expect(feedback.body.items[0].content).toBe('Buen avance en cálculo')
    expect(JSON.stringify(feedback.body)).not.toMatch(/NOTA PRIVADA/)
    expect((await student.agent.patch(`/api/teacher/notes/${priv.body.note.id}`).send({ visibleToStudent: true })).status).toBe(403)

    // The teacher can publish it later
    await teacher.agent.patch(`/api/teacher/notes/${priv.body.note.id}`).send({ visibleToStudent: true })
    expect((await student.agent.get('/api/student/feedback')).body.items).toHaveLength(2)
    const other = await makeTeacher('Otra Docente', 'otra@test.local')
    expect((await other.agent.delete(`/api/teacher/notes/${pub.body.note.id}`)).status).toBe(404)
    expect((await teacher.agent.delete(`/api/teacher/notes/${pub.body.note.id}`)).status).toBe(200)
  })
})

describe('report exports', () => {
  it('returns an enriched UTF-8 CSV with BOM and neutralizes formula cells', async () => {
    const teacher = await makeTeacher('Docente', 'doc@test.local')
    const classroom = await newClassroom(teacher, 'Grupo Ñandú')
    let jose: Awaited<ReturnType<typeof register>> | undefined
    for (const [name, email] of [['=SUMA(1,2)', 'f1@test.local'], ['+cmd', 'f2@test.local'], ['-resta', 'f3@test.local'], ['@arroba', 'f4@test.local'], ['José Pérez', 'jose@test.local']]) {
      const s = await register(name!, email!)
      await s.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })
      if (email === 'jose@test.local') jose = s
    }
    await finishPractice(jose!, 'calculo')

    const res = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/export.csv`).buffer(true).parse(collectBuffer)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/^text\/csv/)
    expect(res.headers['content-disposition']).toMatch(/attachment/)
    const body = res.body as Buffer
    expect([...body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf])
    const text = body.toString('utf8')
    expect(text).toContain('"Grupo Ñandú"')
    expect(text).toContain('"José Pérez"')
    for (const header of ['"Código"', '"Estado"', '"Intentos en progreso"', '"Último puntaje evaluable"', '"Promedio inglés diagnóstico %"', '"% cumplimiento asignaciones"']) expect(text).toContain(header)
    expect(text).toMatch(/"% [^"]+"/)
    for (const cell of ["'=SUMA(1,2)", "'+cmd", "'-resta", "'@arroba"]) expect(text).toContain(`"${cell}"`)
    expect(text).not.toMatch(/(^|,)"=SUMA/m)
    expect(text).not.toMatch(/passwordHash|password_hash|token/i)
  })

  it('builds a five-sheet XLSX with exact scores and assignment metadata', async () => {
    const teacher = await makeTeacher('Docente Excel', 'excel-doc@test.local')
    const classroom = await newClassroom(teacher, 'Grupo Excel')
    const student = await register('Alumna Excel', 'excel-alumna@test.local')
    await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })
    const created = await teacher.agent.post(`/api/teacher/classrooms/${classroom.id}/assignments`)
      .send({ title: 'Repaso de cálculo', config: { mode: 'practice', selectedModuleSlugs: ['calculo'] } })
    expect(created.status).toBe(201)
    const assignmentId = created.body.assignment.id as string
    await finishPractice(student, 'calculo', { assignmentId })
    const note = await teacher.agent.post(`/api/teacher/classrooms/${classroom.id}/students/${student.id}/notes`)
      .send({ content: 'Avance sobresaliente', visibleToStudent: false })
    expect(note.status).toBe(201)

    const res = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/export.xlsx`).buffer(true).parse(collectBuffer)
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toMatch(/spreadsheetml/)
    expect(res.headers['content-disposition']).toMatch(/filename\*=UTF-8''/)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(res.body as Buffer)
    expect(workbook.worksheets.map((s) => s.name)).toEqual(['Resumen del grupo', 'Alumnos', 'Historial de intentos', 'Áreas y subáreas', 'Asignaciones'])

    const studentsSheet = workbook.getWorksheet('Alumnos')!
    const headers = (studentsSheet.getRow(1).values as unknown[]).slice(1) as string[]
    const row = studentsSheet.getRow(2)
    const value = (name: string) => row.getCell(headers.indexOf(name) + 1).value
    expect(value('Alumno')).toBe('Alumna Excel')
    expect(value('Último puntaje evaluable')).toBeGreaterThan(0)
    expect(value('Último % evaluable')).toBe(100)
    expect(value('Mejor puntaje evaluable')).toBeGreaterThan(0)
    expect(value('Promedio % evaluable')).toBe(100)
    expect(studentsSheet.views[0]?.state).toBe('frozen')

    const history = workbook.getWorksheet('Historial de intentos')!
    expect(history.rowCount).toBe(2)
    const historyHeaders = (history.getRow(1).values as unknown[]).slice(1) as string[]
    const historyRow = history.getRow(2)
    expect(historyRow.getCell(historyHeaders.indexOf('Asignación') + 1).value).toBe('Repaso de cálculo')
    expect(historyRow.getCell(historyHeaders.indexOf('% evaluable') + 1).value).toBe(100)
    expect(workbook.getWorksheet('Asignaciones')!.rowCount).toBe(2)
    expect(workbookValues(workbook)).not.toMatch(/passwordHash|password_hash|token/i)
  })

  it('exports an individual workbook only for the owning teacher and rejects intruders and students', async () => {
    const teacher = await makeTeacher('Docente Individual', 'individual-doc@test.local')
    const classroom = await newClassroom(teacher, 'Grupo Individual')
    const student = await register('Alumno Individual', 'individual-alumno@test.local')
    await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })
    await finishPractice(student, 'calculo')

    const path = `/api/teacher/classrooms/${classroom.id}/students/${student.id}/export.xlsx`
    const intruder = await makeTeacher('Intruso', 'individual-intruder@test.local')
    expect((await intruder.agent.get(path)).status).toBe(404)
    expect((await student.agent.get(path)).status).toBe(403)

    const res = await teacher.agent.get(path).buffer(true).parse(collectBuffer)
    expect(res.status).toBe(200)
    const workbook = new ExcelJS.Workbook()
    await workbook.xlsx.load(res.body as Buffer)
    expect(workbook.worksheets.map((s) => s.name)).toEqual(['Resumen del alumno', 'Historial de intentos', 'Áreas y subáreas', 'Asignaciones', 'Observaciones del docente'])
    expect(workbook.getWorksheet('Historial de intentos')!.rowCount).toBe(2)
    expect(workbookValues(workbook)).not.toMatch(/passwordHash|password_hash|token|NOTA PRIVADA/i)

    const csv = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/students/${student.id}/export.csv`).buffer(true).parse(collectBuffer)
    expect(csv.status).toBe(200)
    expect((csv.body as Buffer).toString('utf8')).toContain('"Alumno Individual"')
    const query = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/students/${student.id}/export?format=csv`).buffer(true).parse(collectBuffer)
    expect(query.status).toBe(200)
    expect(query.headers['content-type']).toMatch(/^text\/csv/)
  })
})

describe('assignments', () => {
  it('assigned practice appears for the student and becomes completada after a matching attempt', async () => {
    const teacher = await makeTeacher('Docente', 'doc@test.local')
    const classroom = await newClassroom(teacher)
    const student = await register('Alumna', 'alumna@test.local')
    await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })

    const bad = await teacher.agent.post(`/api/teacher/classrooms/${classroom.id}/assignments`).send({ title: 'Mala', config: { mode: 'full', selectedModuleSlugs: ['calculo'] } })
    expect(bad.status).toBe(400)
    const created = await teacher.agent.post(`/api/teacher/classrooms/${classroom.id}/assignments`)
      .send({ title: 'Repaso de cálculo', description: 'Antes del viernes', config: { mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false }, dueDate: '2030-01-31' })
    expect(created.status).toBe(201)
    const assignmentId = created.body.assignment.id

    const pending = await student.agent.get('/api/student/assignments')
    expect(pending.body.items).toHaveLength(1)
    expect(pending.body.items[0]).toMatchObject({ id: assignmentId, status: 'pendiente', classroomName: 'Grupo 6A' })

    await finishPractice(student, 'calculo', { assignmentId })
    const done = await student.agent.get('/api/student/assignments')
    expect(done.body.items[0]).toMatchObject({ status: 'completada', completed: true, bestPercent: 100 })

    const teacherView = await teacher.agent.get(`/api/teacher/classrooms/${classroom.id}/assignments`)
    expect(teacherView.body.items[0]).toMatchObject({ completedCount: 1, totalStudents: 1 })
    expect(teacherView.body.items[0].students[0]).toMatchObject({ studentId: student.id, completed: true })

    // Deactivated assignments disappear for students; deleting never touches attempts
    await teacher.agent.patch(`/api/teacher/classrooms/${classroom.id}/assignments/${assignmentId}`).send({ isActive: false })
    expect((await student.agent.get('/api/student/assignments')).body.items).toHaveLength(0)
    expect((await teacher.agent.delete(`/api/teacher/classrooms/${classroom.id}/assignments/${assignmentId}`)).status).toBe(200)
    expect((await student.agent.get('/api/attempts')).body.attempts).toHaveLength(1)
  })

  describe('an assignmentId sent by the client is not trusted', () => {
    /** Classroom with one member and a practice-on-calculo assignment. */
    async function setup() {
      const teacher = await makeTeacher('Docente Tareas', 'doc-tareas@test.local')
      const classroom = await newClassroom(teacher)
      const student = await register('Alumna Tareas', 'alumna-tareas@test.local')
      await student.agent.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })
      const created = await teacher.agent.post(`/api/teacher/classrooms/${classroom.id}/assignments`)
        .send({ title: 'Repaso de cálculo', config: { mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: true } })
      expect(created.status).toBe(201)
      return { teacher, classroom, student, assignmentId: created.body.assignment.id as string }
    }
    const statusOf = async (student: Awaited<ReturnType<typeof register>>) => (await student.agent.get('/api/student/assignments')).body.items[0].status

    it('rejects an attempt whose mode, modules or English differ from the assignment', async () => {
      const { student, assignmentId } = await setup()
      const config = { assignmentId }
      // A short practice on another area must not complete the assignment
      expect((await student.agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['aritmetica'], includeEnglish: true, config })).status).toBe(400)
      expect((await student.agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true, config })).status).toBe(400)
      expect((await student.agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false, config })).status).toBe(400)
      expect(await statusOf(student)).toBe('pendiente')
      // The matching configuration is accepted
      expect((await student.agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: true, config })).status).toBe(201)
    })

    it('rejects unknown assignments and students who are not active members of its group', async () => {
      const { teacher, classroom, student, assignmentId } = await setup()
      const body = { mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: true }
      expect((await student.agent.post('/api/attempts').send({ ...body, config: { assignmentId: 'no-existe' } })).status).toBe(404)

      const outsider = await register('Ajena', 'ajena@test.local')
      expect((await outsider.agent.post('/api/attempts').send({ ...body, config: { assignmentId } })).status).toBe(403)

      // A removed member can no longer start it either
      expect((await teacher.agent.delete(`/api/teacher/classrooms/${classroom.id}/members/${student.id}`)).status).toBe(200)
      expect((await student.agent.post('/api/attempts').send({ ...body, config: { assignmentId } })).status).toBe(403)
    })

    it('does not count an already stored attempt with the assignmentId but another configuration', async () => {
      const { student, assignmentId } = await setup()
      // Saved before this validation existed: a practice on another area tagged with the assignment
      const id = await finishPractice(student, 'aritmetica')
      await db.collection('attempts').doc(id).update({ config_json: { assignmentId } })
      clearAttemptsCache()
      expect(await statusOf(student)).toBe('pendiente')
    })

    it('stores only the known config keys', async () => {
      const { student, assignmentId } = await setup()
      const create = await student.agent.post('/api/attempts').send({
        mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: true,
        config: { assignmentId, nombre: 'Alumna', sede: 'En línea', role: 'admin', score: 100, isCorrect: true },
      })
      expect(create.status).toBe(201)
      const stored = (await db.collection('attempts').doc(create.body.attempt.id).get()).get('config_json')
      expect(stored).toEqual({ assignmentId, nombre: 'Alumna', sede: 'En línea' })
    })
  })
})
