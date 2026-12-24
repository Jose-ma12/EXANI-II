import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import request from 'supertest'

// In-memory Firestore: the tests never touch a real Firebase project
process.env.FIRESTORE_IN_MEMORY = 'true'
process.env.NODE_ENV = 'test'
process.env.ADMIN_API_KEY = 'test-admin-key'
process.env.SESSION_COOKIE_NAME = 'exani_session_test'
process.env.SESSION_TTL_DAYS = '14'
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
const { env } = await import('../config/env.js')
const { SUBMIT_GRACE_MS } = await import('../routes/attemptRoutes.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore

const app = createApp()

/** Saves one answer/flag through the batched endpoint, the only one the client uses to save answers. */
function saveAnswer(agent: ReturnType<typeof request.agent>, attemptId: string, questionId: string, patch: { selectedOption?: string | null; isFlagged?: boolean }) {
  return agent.put(`/api/attempts/${attemptId}/answers/batch`).send({ answers: [{ questionId, ...patch }] })
}

async function resetData() {
  // user data only; the catalog and the question bank stay loaded
  for (const name of ['users', 'user_emails', 'sessions', 'attempts', 'question_reports', 'counters', 'user_stats']) memory.store.collections.delete(name)
  invalidateSessionCache()
  clearAttemptsCache()
  clearUserBasicCache()
  await runSeed()
  await loadCorrectLabels()
}

// Correct answers, refreshed before each test so correctLabel() can stay synchronous
const correctLabels = new Map<string, string>()
async function loadCorrectLabels() {
  correctLabels.clear()
  for (const q of (await getBank()).questions.values()) correctLabels.set(q.slug, q.options.find((o) => o.is_correct)!.label)
}

const attemptRef = (id: string) => db.collection('attempts').doc(id)

async function registerAgent(name: string, email: string, password: string) {
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/register').send({ name, email, password, acceptedPrivacy: true })
  return { agent, res }
}

async function loginAgent(email: string, password: string) {
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/login').send({ email, password })
  return { agent, res }
}

beforeAll(async () => {
  await runSeed()
  const bank = loadQuestionBank()
  expect(bank.errors).toEqual([])
  await uploadQuestionBank(bank)
})

beforeEach(async () => {
  await resetData()
})

afterAll(() => {
  memory.clear()
})

describe('catalog & health', () => {
  it('GET /api/health answers without reading Firestore', async () => {
    const before = memory.readCount
    const res = await request(app).get('/api/health')
    expect(res.status).toBe(200)
    expect(res.body.ok).toBe(true)
    expect(res.body.datastore).toBe('memory')
    expect(memory.readCount).toBe(before)
  })

  it('catalog and exam building are served from the in-memory bank', async () => {
    await request(app).get('/api/catalog')
    const before = memory.readCount
    const res = await request(app).get('/api/catalog')
    expect(memory.readCount).toBe(before)
    for (const m of [...res.body.areas, res.body.englishArea, ...res.body.modules]) {
      expect(m.availableQuestions).toBeGreaterThanOrEqual(m.questionQuota)
    }
  })

  it('GET /api/catalog returns areas, modules and availability', async () => {
    const res = await request(app).get('/api/catalog')
    expect(res.status).toBe(200)
    expect(res.body.areas.length).toBe(3)
    expect(res.body.englishArea.slug).toBe('ingles')
    expect(res.body.modules.length).toBe(18)
  })

  it('compresses large JSON responses when the client accepts gzip', async () => {
    const gzip = await request(app).get('/api/catalog').set('Accept-Encoding', 'gzip')
    expect(gzip.status).toBe(200)
    expect(gzip.headers['content-encoding']).toBe('gzip')
    expect(gzip.body.modules.length).toBe(18)
    const plain = await request(app).get('/api/catalog').set('Accept-Encoding', 'identity')
    expect(plain.headers['content-encoding']).toBeUndefined()
  })

  it('GET / returns API info', async () => {
    const res = await request(app).get('/')
    expect(res.status).toBe(200)
    expect(res.body.name).toBe('EXANI-II API')
    expect(res.body.frontendHint).toContain('5173')
  })
})

describe('auth', () => {
  it('register/login/me/logout flow', async () => {
    const { agent, res } = await registerAgent('Ana', 'ana@test.local', 'Password123!')
    expect(res.status).toBe(201)
    expect(res.body.user.email).toBe('ana@test.local')
    expect(res.body.user.role).toBe('student')
    expect(res.body.user.folio).toMatch(/^EXA-/)

    const me = await agent.get('/api/auth/me')
    expect(me.status).toBe(200)
    expect(me.body.user.email).toBe('ana@test.local')

    const logout = await agent.post('/api/auth/logout')
    expect(logout.status).toBe(200)
    const me2 = await agent.get('/api/auth/me')
    expect(me2.status).toBe(401)

    const login = await loginAgent('ana@test.local', 'Password123!')
    expect(login.res.status).toBe(200)
    const me3 = await login.agent.get('/api/auth/me')
    expect(me3.status).toBe(200)
  })

  it('rejects invalid login', async () => {
    const { agent } = await registerAgent('Bob', 'bob@test.local', 'Password123!')
    await agent.post('/api/auth/logout')
    const bad = await request(app).post('/api/auth/login').send({ email: 'bob@test.local', password: 'wrong' })
    expect(bad.status).toBe(401)
  })
})

describe('profile & password', () => {
  it('updates profile and changes password (revokes sessions)', async () => {
    const { agent } = await registerAgent('Caro', 'caro@test.local', 'Password123!')
    const upd = await agent.patch('/api/auth/profile').send({ name: 'Carolina', targetCareer: 'Medicina', defaultModuleSlugs: ['premedicina'] })
    expect(upd.status).toBe(200)
    expect(upd.body.user.name).toBe('Carolina')
    expect(upd.body.user.targetCareer).toBe('Medicina')
    expect(upd.body.user.defaultModuleSlugs).toEqual(['premedicina'])

    const pw = await agent.patch('/api/auth/password').send({ currentPassword: 'Password123!', newPassword: 'NewPassword123!' })
    expect(pw.status).toBe(200)
    // old session should be gone for a different agent? current agent got a new cookie.
    const me = await agent.get('/api/auth/me')
    expect(me.status).toBe(200)

    const oldLogin = await request(app).post('/api/auth/login').send({ email: 'caro@test.local', password: 'Password123!' })
    expect(oldLogin.status).toBe(401)
    const newLogin = await request(app).post('/api/auth/login').send({ email: 'caro@test.local', password: 'NewPassword123!' })
    expect(newLogin.status).toBe(200)
  })
})

describe('attempt isolation and auth guards', () => {
  it('requires auth for attempts and isolates users A/B', async () => {
    const noAuth = await request(app).get('/api/attempts')
    expect(noAuth.status).toBe(401)

    const { agent: a } = await registerAgent('UserA', 'a@test.local', 'Password123!')
    const { agent: b } = await registerAgent('UserB', 'b@test.local', 'Password123!')

    const create = await a.post('/api/attempts').send({ folio: 'A1', mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true })
    expect(create.status).toBe(201)
    const id = create.body.attempt.id

    const bGet = await b.get(`/api/attempts/${id}`)
    expect(bGet.status).toBe(404)
    const bList = await b.get('/api/attempts')
    expect(bList.status).toBe(200)
    expect(bList.body.attempts.find((x: any) => x.id === id)).toBeUndefined()

    const aList = await a.get('/api/attempts')
    expect(aList.body.attempts.find((x: any) => x.id === id)).toBeTruthy()
  })
})

describe('module compatibility validation', () => {
  it('rejects mixing general with specific', async () => {
    const { agent } = await registerAgent('M1', 'm1@test.local', 'Password123!')
    const res = await agent.post('/api/attempts').send({ folio: 'T1', mode: 'full', selectedModuleSlugs: ['ciencias-experimentales', 'calculo'], includeEnglish: false })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/generales no se pueden mezclar/i)
  })
  it('rejects premedicina combined with another module', async () => {
    const { agent } = await registerAgent('M2', 'm2@test.local', 'Password123!')
    const res = await agent.post('/api/attempts').send({ folio: 'T2', mode: 'full', selectedModuleSlugs: ['premedicina', 'biologia'], includeEnglish: false })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/Premedicina/i)
  })
  it('requires generals to be together', async () => {
    const { agent } = await registerAgent('M3', 'm3@test.local', 'Password123!')
    const res = await agent.post('/api/attempts').send({ folio: 'T3', mode: 'full', selectedModuleSlugs: ['ciencias-sociales'], includeEnglish: false })
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(/juntos/i)
  })
  it('accepts two specific modules', async () => {
    const { agent } = await registerAgent('M4', 'm4@test.local', 'Password123!')
    const res = await agent.post('/api/attempts').send({ folio: 'T4', mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true })
    expect(res.status).toBe(201)
    expect(res.body.attempt.status).toBe('in_progress')
  })
})

describe('attempt lifecycle & security (anti-fuga)', () => {
  it('does not leak correct answers during in_progress and releases on submit', async () => {
    const { agent } = await registerAgent('S1', 's1@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ folio: 'T5', mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true })
    expect(create.status).toBe(201)
    const q = create.body.questions[0]
    expect(q.options[0]).not.toHaveProperty('isCorrect')
    expect(q.options[0]).not.toHaveProperty('explanation')

    const get = await agent.get(`/api/attempts/${create.body.attempt.id}`)
    expect(get.body.questions[0].options[0]).not.toHaveProperty('isCorrect')
    expect(get.body.report).toBeUndefined()

    const patch = await saveAnswer(agent, create.body.attempt.id, q.id, { selectedOption: 'A', isFlagged: true })
    expect(patch.status).toBe(200)
    expect(patch.body).toMatchObject({ ok: true, changed: 1, ignored: [] })
    const saved = ((await attemptRef(create.body.attempt.id).get()).get('items') as { selected_option: string | null; is_flagged: boolean }[])
      .find((i) => i.selected_option === 'A')
    expect(saved?.is_flagged).toBe(true)

    const submit = await agent.post(`/api/attempts/${create.body.attempt.id}/submit`).send()
    expect(submit.status).toBe(200)
    expect(submit.body.report).toBeDefined()
    const rq = submit.body.report.questions[0]
    expect(['A', 'B', 'C']).toContain(rq.correctOption)
    expect(rq.explanations.A).toBeTruthy()
    expect(submit.body.report.estimatedIndex).toBeGreaterThanOrEqual(700)
    expect(submit.body.report.estimatedIndex).toBeLessThanOrEqual(1300)
  })

  it('rejects answer save after submit (409)', async () => {
    const { agent } = await registerAgent('S2', 's2@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ folio: 'T6', mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false })
    const q = create.body.questions[0]
    await agent.post(`/api/attempts/${create.body.attempt.id}/submit`).send()
    const patch = await saveAnswer(agent, create.body.attempt.id, q.id, { selectedOption: 'B' })
    expect(patch.status).toBe(409)
  })

  it('auto-expires attempt when time and the grace period passed', async () => {
    const { agent } = await registerAgent('S3', 's3@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ folio: 'T7', mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: false })
    const id = create.body.attempt.id
    await attemptRef(id).update({ expires_at: Date.now() - SUBMIT_GRACE_MS - 1000 })
    const get = await agent.get(`/api/attempts/${id}`)
    expect(get.status).toBe(200)
    expect(['expired', 'completed']).toContain(get.body.attempt.status)
    expect(get.body.report).toBeDefined()
  })
})

describe('scoring rules', () => {
  it('scores without penalty and separates english from global', async () => {
    const { agent } = await registerAgent('S4', 's4@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ folio: 'T8', mode: 'practice', selectedModuleSlugs: ['matematica'], includeEnglish: true })
    const submit = await agent.post(`/api/attempts/${create.body.attempt.id}/submit`).send()
    const report = submit.body.report
    expect(report.totalCorrect).toBe(0)
    expect(report.globalPercent).toBe(0)
    expect(report.estimatedIndex).toBe(700)
    expect(report.englishDiagnostic).toBeTruthy()
    expect(report.englishDiagnostic.kind).toBe('diagnostico')
    expect(report.totalEvaluable).toBe(report.totalQuestions - report.englishDiagnostic.total)
    expect(['Satisfactorio', 'Aún no satisfactorio']).toContain(report.englishLevel)
  })
})

describe('reports & admin', () => {
  it('creates report and admin resolves it; upload rejects invalid type', async () => {
    const { agent } = await registerAgent('R1', 'r1@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ folio: 'T9', mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false })
    const qid = create.body.questions[0].id
    const rep = await agent.post('/api/reports').send({ questionId: qid, attemptId: create.body.attempt.id, reason: 'Error en reactivo', notes: 'detalle' })
    expect(rep.status).toBe(201)

    const admin = await loginAgent('admin@test.local', 'Test-Admin-Pass-9')
    expect(admin.res.status).toBe(200)
    const list = await admin.agent.get('/api/admin/reports?status=open')
    expect(list.status).toBe(200)
    expect(list.body.items.length).toBeGreaterThan(0)
    const reportId = list.body.items[0].id
    const patch = await admin.agent.patch(`/api/admin/reports/${reportId}`).send({ status: 'resolved', resolutionNotes: 'Corregido' })
    expect(patch.status).toBe(200)
    expect(patch.body.report.status).toBe('resolved')

    // invalid upload (wrong mime)
    const up = await admin.agent.post('/api/admin/uploads').attach('image', Buffer.from('not-an-image'), { filename: 'bad.txt', contentType: 'text/plain' })
    expect(up.status).toBe(400)
  })

  it('admin key works for admin endpoint and role guard blocks student', async () => {
    const stats = await request(app).get('/api/admin/stats').set('x-admin-key', 'test-admin-key')
    expect(stats.status).toBe(200)

    const { agent } = await registerAgent('NoAdmin', 'noadmin@test.local', 'Password123!')
    const forbidden = await agent.get('/api/admin/stats')
    expect([401,403]).toContain(forbidden.status)
  })

  it('import rejects invalid and accepts valid batch', async () => {
    const bad = await request(app)
      .post('/api/admin/questions/import')
      .set('x-admin-key', 'test-admin-key')
      .send({ questions: [{ slug: 'bad-1', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 't', prompt: 'p', options: [{ label: 'A', text: 'a', isCorrect: true, explanation: 'e' }, { label: 'B', text: 'b', isCorrect: true, explanation: 'e' }] }] })
    expect(bad.status).toBe(400)

    const good = await request(app)
      .post('/api/admin/questions/import')
      .set('x-admin-key', 'test-admin-key')
      .send({ questions: [{ slug: 'new-1', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 'Límites', prompt: '¿Cuánto es $1+1$?', options: [{ label: 'A', text: '$2$', isCorrect: true, explanation: 'Suma básica.' }, { label: 'B', text: '$3$', isCorrect: false, explanation: 'Incorrecto.' }, { label: 'C', text: '$1$', isCorrect: false, explanation: 'Incorrecto.' }] }] })
    expect(good.status).toBe(200)
    expect(good.body.inserted).toBe(1)
  })
})

// ---------------------------------------------------------------------------
// Additional coverage: roles, session revocation, ownership on writes,
// retry_wrong, full-payload leak checks, perfect scoring and uploads.
// ---------------------------------------------------------------------------

const PNG_1X1 = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')
const LEAK_KEYS = /"(correctOption|isCorrect|explanation|explanations|is_correct)"/

function correctLabel(slug: string) {
  return correctLabels.get(slug)!
}
function wrongLabel(slug: string) {
  return ['A', 'B', 'C'].find((l) => l !== correctLabel(slug))!
}
async function makeEditor(email: string) {
  const { agent, res } = await registerAgent('Editor', email, 'Password123!')
  await db.collection('users').doc(String(res.body.user.id)).update({ role: 'editor' })
  invalidateSessionCache(res.body.user.id)
  return agent
}

describe('auth hardening', () => {
  it('returns 401 on /me without session and never exposes passwordHash', async () => {
    const anon = await request(app).get('/api/auth/me')
    expect(anon.status).toBe(401)
    const { agent, res } = await registerAgent('Dana', 'Dana@Test.local', 'Password123!')
    expect(res.body.user.email).toBe('dana@test.local')
    const me = await agent.get('/api/auth/me')
    expect(JSON.stringify(me.body)).not.toMatch(/password/i)
  })

  it('sets an HttpOnly SameSite=Lax cookie that is not Secure outside production', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Cookie', email: 'cookie@test.local', password: 'Password123!', acceptedPrivacy: true })
    const cookie = String(res.headers['set-cookie'])
    expect(cookie).toMatch(/exani_session_test=/)
    expect(cookie).toMatch(/HttpOnly/i)
    expect(cookie).toMatch(/SameSite=Lax/i)
    expect(cookie).not.toMatch(/Secure/i)
  })

  it('concurrent registrations with the same email create a single account', async () => {
    const results = await Promise.all([1, 2, 3].map((n) => request(app).post('/api/auth/register').send({ name: `Twin ${n}`, email: 'Twin@Test.local', password: 'Password123!', acceptedPrivacy: true })))
    expect(results.map((r) => r.status).sort()).toEqual([201, 409, 409])
    const users = await db.collection('users').where('email', '==', 'twin@test.local').get()
    expect(users.size).toBe(1)
  })

  it('register ignores role escalation and rejects duplicated emails', async () => {
    const res = await request(app).post('/api/auth/register').send({ name: 'Eve', email: 'eve@test.local', password: 'Password123!', acceptedPrivacy: true, role: 'admin' })
    expect(res.status).toBe(201)
    expect(res.body.user.role).toBe('student')
    const dup = await request(app).post('/api/auth/register').send({ name: 'Eve 2', email: 'EVE@test.local', password: 'Password123!', acceptedPrivacy: true })
    expect(dup.status).toBe(409)
  })

  it('profile update cannot change role', async () => {
    const { agent } = await registerAgent('Fer', 'fer@test.local', 'Password123!')
    const upd = await agent.patch('/api/auth/profile').send({ name: 'Fernanda', role: 'admin' })
    expect(upd.status).toBe(200)
    expect(upd.body.user.role).toBe('student')
  })

  it('inactive users get a generic login error and lose their sessions', async () => {
    const { agent, res } = await registerAgent('Gus', 'gus@test.local', 'Password123!')
    await db.collection('users').doc(String(res.body.user.id)).update({ is_active: false })
    invalidateSessionCache(res.body.user.id)
    expect((await agent.get('/api/auth/me')).status).toBe(401)
    const login = await request(app).post('/api/auth/login').send({ email: 'gus@test.local', password: 'Password123!' })
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nobody@test.local', password: 'Password123!' })
    expect(login.status).toBe(401)
    expect(login.body.error).toBe(unknown.body.error)
  })

  it('password change requires the current password and revokes other sessions', async () => {
    const { agent: a1 } = await registerAgent('Hugo', 'hugo@test.local', 'Password123!')
    const { agent: a2 } = await loginAgent('hugo@test.local', 'Password123!')
    const wrong = await a1.patch('/api/auth/password').send({ currentPassword: 'nope-nope', newPassword: 'NewPassword123!' })
    expect(wrong.status).toBe(400)
    const ok = await a1.patch('/api/auth/password').send({ currentPassword: 'Password123!', newPassword: 'NewPassword123!' })
    expect(ok.status).toBe(200)
    expect((await a2.get('/api/auth/me')).status).toBe(401)
    expect((await a1.get('/api/auth/me')).status).toBe(200)
  })
})

describe('role guards', () => {
  it('student gets 403 on admin routes, editor is allowed except users', async () => {
    const { agent: student } = await registerAgent('Stu', 'stu@test.local', 'Password123!')
    expect((await student.get('/api/admin/stats')).status).toBe(403)
    expect((await request(app).get('/api/admin/stats')).status).toBe(401)

    const editor = await makeEditor('ed@test.local')
    expect((await editor.get('/api/admin/stats')).status).toBe(200)
    expect((await editor.get('/api/admin/questions?page=1&pageSize=5')).body.items.length).toBeLessThanOrEqual(5)
    expect((await editor.get('/api/admin/users')).status).toBe(403)
  })

  it('admin cannot demote or deactivate themselves but can manage others', async () => {
    const admin = await loginAgent('admin@test.local', 'Test-Admin-Pass-9')
    const adminId = admin.res.body.user.id
    expect((await admin.agent.patch(`/api/admin/users/${adminId}`).send({ role: 'student' })).status).toBe(400)
    expect((await admin.agent.patch(`/api/admin/users/${adminId}`).send({ isActive: false })).status).toBe(400)

    const { res } = await registerAgent('Target', 'target@test.local', 'Password123!')
    const promote = await admin.agent.patch(`/api/admin/users/${res.body.user.id}`).send({ role: 'editor' })
    expect(promote.status).toBe(200)
    expect(promote.body.user.role).toBe('editor')
  })

  it('admin key is not accepted as a user session for /api/auth/me', async () => {
    const res = await request(app).get('/api/auth/me').set('x-admin-key', 'test-admin-key')
    expect(res.status).toBe(401)
  })
})

describe('attempt ownership on writes', () => {
  it('user B cannot answer, submit or report on user A attempt', async () => {
    const { agent: a } = await registerAgent('OwnerA', 'owner-a@test.local', 'Password123!')
    const { agent: b } = await registerAgent('OwnerB', 'owner-b@test.local', 'Password123!')
    const create = await a.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false })
    const id = create.body.attempt.id
    const qid = create.body.questions[0].id
    expect((await saveAnswer(b, id, qid, { selectedOption: 'A' })).status).toBe(404)
    expect((await b.post(`/api/attempts/${id}/submit`).send()).status).toBe(404)
    expect((await b.post('/api/reports').send({ questionId: qid, attemptId: id, reason: 'Otro' })).status).toBe(404)
    expect((await request(app).post('/api/reports').send({ questionId: qid, reason: 'Otro' })).status).toBe(401)
  })
})

describe('EXANI-II module rules (extra)', () => {
  it('accepts premedicina alone and the two generals together; rejects 3 specifics', async () => {
    const { agent } = await registerAgent('Rules', 'rules@test.local', 'Password123!')
    expect((await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['premedicina'] })).status).toBe(201)
    expect((await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['ciencias-sociales', 'ciencias-experimentales'] })).status).toBe(201)
    const three = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica', 'quimica'] })
    expect(three.status).toBe(400)
    const transversal = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['lectora', 'calculo'] })
    expect(transversal.status).toBe(400)
  })

  it('full attempts include transversal areas and use the 270-minute limit', async () => {
    const { agent } = await registerAgent('Full', 'full@test.local', 'Password123!')
    const res = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true })
    const areas = new Set(res.body.questions.map((q: any) => q.areaId))
    for (const slug of ['lectora', 'redaccion', 'matematica', 'ingles']) expect(areas.has(slug)).toBe(true)
    expect(res.body.attempt.expiresAt - res.body.attempt.startedAt).toBe(270 * 60 * 1000)
  })
})

describe('anti-leak on the full payload', () => {
  it('create, get and answer responses never contain answer keys while open', async () => {
    const { agent } = await registerAgent('Leak', 'leak@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ mode: 'full', selectedModuleSlugs: ['calculo', 'fisica'], includeEnglish: true })
    expect(JSON.stringify(create.body)).not.toMatch(LEAK_KEYS)
    const id = create.body.attempt.id
    const qid = create.body.questions[0].id
    const patch = await saveAnswer(agent, id, qid, { selectedOption: 'B' })
    expect(JSON.stringify(patch.body)).not.toMatch(LEAK_KEYS)

    await attemptRef(id).update({ status: 'paused' })
    const pausedGet = await agent.get(`/api/attempts/${id}`)
    expect(pausedGet.body.attempt.status).toBe('paused')
    expect(JSON.stringify(pausedGet.body)).not.toMatch(LEAK_KEYS)
    const list = await agent.get('/api/attempts')
    expect(JSON.stringify(list.body.attempts)).not.toMatch(LEAK_KEYS)
  })

  it('answer upsert is idempotent', async () => {
    const { agent } = await registerAgent('Idem', 'idem@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    const id = create.body.attempt.id
    const qid = create.body.questions[0].id
    await saveAnswer(agent, id, qid, { selectedOption: 'C' })
    await saveAnswer(agent, id, qid, { selectedOption: 'C' })
    const repeat = await saveAnswer(agent, id, qid, { selectedOption: 'C' })
    expect(repeat.body.changed).toBe(0)
    const flag = await saveAnswer(agent, id, qid, { isFlagged: true })
    expect(flag.body.changed).toBe(1)
    const items = (await attemptRef(id).get()).get('items') as { selected_option: string | null; is_flagged: boolean }[]
    expect(items.length).toBe(create.body.questions.length)
    // Flagging keeps the previous answer
    expect(items.filter((i) => i.selected_option === 'C' && i.is_flagged)).toHaveLength(1)
  })
})

describe('scoring (extra)', () => {
  it('perfect answers give index 1300 and English is evaluated separately', async () => {
    const { agent } = await registerAgent('Ace', 'ace@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['matematica'], includeEnglish: true })
    const id = create.body.attempt.id
    for (const q of create.body.questions) {
      const option = q.areaId === 'ingles' ? wrongLabel(q.id) : correctLabel(q.id)
      await saveAnswer(agent, id, q.id, { selectedOption: option })
    }
    const report = (await agent.post(`/api/attempts/${id}/submit`).send()).body.report
    expect(report.totalCorrect).toBe(report.totalEvaluable)
    expect(report.globalPercent).toBe(100)
    expect(report.estimatedIndex).toBe(1300)
    expect(report.englishDiagnostic.correct).toBe(0)
    expect(report.englishLevel).toBe('Aún no satisfactorio')
  })

  it('English >= 60 % is Satisfactorio and wrong answers do not subtract', async () => {
    const { agent } = await registerAgent('Eng', 'eng@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['ingles'], includeEnglish: true })
    const id = create.body.attempt.id
    for (const q of create.body.questions) await saveAnswer(agent, id, q.id, { selectedOption: correctLabel(q.id) })
    const report = (await agent.post(`/api/attempts/${id}/submit`).send()).body.report
    expect(report.englishLevel).toBe('Satisfactorio')
    expect(report.totalEvaluable).toBe(0)
    expect(report.estimatedIndex).toBe(700)

    const { agent: other } = await registerAgent('Mix', 'mix@test.local', 'Password123!')
    const c2 = await other.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    const [first, ...rest] = c2.body.questions
    await saveAnswer(other, c2.body.attempt.id, first.id, { selectedOption: correctLabel(first.id) })
    for (const q of rest) await saveAnswer(other, c2.body.attempt.id, q.id, { selectedOption: wrongLabel(q.id) })
    const r2 = (await other.post(`/api/attempts/${c2.body.attempt.id}/submit`).send()).body.report
    expect(r2.totalCorrect).toBe(1)
  })

  it('history metrics reflect completed attempts', async () => {
    const { agent } = await registerAgent('Hist', 'hist@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    for (const q of create.body.questions) await saveAnswer(agent, create.body.attempt.id, q.id, { selectedOption: correctLabel(q.id) })
    await agent.post(`/api/attempts/${create.body.attempt.id}/submit`).send()
    const { metrics } = (await agent.get('/api/attempts')).body
    expect(metrics.totalCompleted).toBe(1)
    // A practice has no 700–1,300 index, so it is not part of the average or the best (Fase 4);
    // practiceAreas.test.ts checks both with a simulacro
    expect(metrics.bestIndex).toBeNull()
    expect(metrics.averageIndex).toBeNull()
    expect(metrics.accuracyByArea[0].areaSlug).toBe('calculo')
    expect(metrics.accuracyBySubarea.length).toBeGreaterThan(0)
  })
})

describe('retry_wrong', () => {
  it('validates the source attempt and only includes failed questions', async () => {
    const { agent: a } = await registerAgent('Retry', 'retry@test.local', 'Password123!')
    const { agent: b } = await registerAgent('Intruder', 'intruder@test.local', 'Password123!')
    const create = await a.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    const id = create.body.attempt.id
    const qs = create.body.questions
    expect((await a.post('/api/attempts').send({ mode: 'retry_wrong', sourceAttemptId: id })).status).toBe(409)
    expect((await a.post('/api/attempts').send({ mode: 'retry_wrong' })).status).toBe(400)

    await saveAnswer(a, id, qs[0].id, { selectedOption: correctLabel(qs[0].id) })
    await a.post(`/api/attempts/${id}/submit`).send()
    expect((await b.post('/api/attempts').send({ mode: 'retry_wrong', sourceAttemptId: id })).status).toBe(404)

    const retry = await a.post('/api/attempts').send({ mode: 'retry_wrong', sourceAttemptId: id })
    expect(retry.status).toBe(201)
    expect(retry.body.attempt.mode).toBe('retry_wrong')
    const ids = retry.body.questions.map((q: any) => q.id)
    expect(ids).not.toContain(qs[0].id)
    expect(ids.length).toBe(qs.length - 1)
  })
})

describe('reports & uploads (extra)', () => {
  it('admin resolution stores resolver and notes', async () => {
    const { agent } = await registerAgent('Rep', 'rep@test.local', 'Password123!')
    const create = await agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] })
    await agent.post('/api/reports').send({ questionId: create.body.questions[0].id, reason: 'Otro', notes: 'n' })
    const admin = await loginAgent('admin@test.local', 'Test-Admin-Pass-9')
    const [report] = (await admin.agent.get('/api/admin/reports?status=open')).body.items
    expect(report.reporterEmail).toBe('rep@test.local')
    const patch = await admin.agent.patch(`/api/admin/reports/${report.id}`).send({ status: 'dismissed', resolutionNotes: 'Duplicado' })
    expect(patch.body.report.resolved_by).toBe(admin.res.body.user.id)
    expect(patch.body.report.resolution_notes).toBe('Duplicado')
    expect((await admin.agent.get('/api/admin/reports?status=open')).body.items.length).toBe(0)
  })

  it('accepts a real PNG, rejects spoofed content and blocks students', async () => {
    const fs = await import('node:fs')
    const path = await import('node:path')
    const { uploadsDir } = await import('../config/env.js')
    const editor = await makeEditor('uploader@test.local')

    const ok = await editor.post('/api/admin/uploads').attach('image', PNG_1X1, { filename: 'x.html', contentType: 'image/png' })
    expect(ok.status).toBe(201)
    expect(ok.body.url).toMatch(/^\/uploads\/[0-9a-f-]{36}\.png$/)
    const stored = path.join(uploadsDir, ok.body.filename)
    expect(fs.existsSync(stored)).toBe(true)
    const served = await request(app).get(ok.body.url)
    expect(served.status).toBe(200)
    expect(served.headers['x-content-type-options']).toBe('nosniff')
    fs.unlinkSync(stored)

    const before = fs.readdirSync(uploadsDir).length
    const spoof = await editor.post('/api/admin/uploads').attach('image', Buffer.from('<script>alert(1)</script>'), { filename: 'evil.png', contentType: 'image/png' })
    expect(spoof.status).toBe(400)
    expect(fs.readdirSync(uploadsDir).length).toBe(before)

    const big = await editor.post('/api/admin/uploads').attach('image', Buffer.concat([PNG_1X1, Buffer.alloc(3 * 1024 * 1024)]), { filename: 'big.png', contentType: 'image/png' })
    expect(big.status).toBe(400)

    const { agent: student } = await registerAgent('NoUp', 'noup@test.local', 'Password123!')
    expect((await student.post('/api/admin/uploads').attach('image', PNG_1X1, { filename: 'a.png', contentType: 'image/png' })).status).toBe(403)
  })

  it('question CRUD accepts local upload URLs, soft-deletes, and import creates passages', async () => {
    const editor = await makeEditor('crud@test.local')
    const base = {
      slug: 'crud-1', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 'Derivadas', prompt: 'Deriva $x^2$',
      imageUrl: '/uploads/123e4567-e89b-12d3-a456-426614174000.png', difficulty: 'easy', status: 'active',
      options: [{ label: 'A', text: '$2x$', isCorrect: true, explanation: 'Regla de potencia.' }, { label: 'B', text: '$x$', isCorrect: false, explanation: 'No.' }, { label: 'C', text: '$2$', isCorrect: false, explanation: 'No.' }],
    }
    expect((await editor.post('/api/admin/questions').send(base)).status).toBe(201)
    expect((await editor.post('/api/admin/questions').send({ ...base, slug: 'crud-x', imageUrl: 'javascript:alert(1)' })).status).toBe(400)
    const renamed = await editor.put('/api/admin/questions/crud-1').send({ ...base, slug: 'crud-1b' })
    expect(renamed.status).toBe(200)
    expect((await editor.get('/api/admin/questions/crud-1')).status).toBe(404)
    expect((await editor.delete('/api/admin/questions/crud-1b')).body.status).toBe('archived')
    expect((await editor.get('/api/admin/questions/crud-1b')).body.question.status).toBe('archived')

    const { imageUrl: _drop, ...noImage } = base
    const imp = await editor.post('/api/admin/questions/import').send({ questions: [{ ...noImage, slug: 'imp-p1', areaSlug: 'lectora', subareaSlug: 'ambito-estudio', passageSlug: 'p-nueva', passageTitle: 'Nueva', passageText: 'Texto de la lectura.' }] })
    expect(imp.status).toBe(200)
    expect(imp.body.inserted).toBe(1)
    const passages = (await editor.get('/api/admin/passages')).body.items
    expect(passages.find((p: any) => p.slug === 'p-nueva')?.questionCount).toBe(1)
  })
})

describe('production uploads', () => {
  it('disables file uploads in production with a clear JSON message', async () => {
    const editor = await makeEditor('produp@test.local')
    const original = env.NODE_ENV
    ;(env as { NODE_ENV: string }).NODE_ENV = 'production'
    try {
      const status = await editor.get('/api/admin/uploads/status')
      expect(status.body.enabled).toBe(false)
      const up = await editor.post('/api/admin/uploads').attach('image', PNG_1X1, { filename: 'a.png', contentType: 'image/png' })
      expect(up.status).toBe(501)
      expect(up.body.error).toMatch(/LaTeX/)
    } finally {
      ;(env as { NODE_ENV: string }).NODE_ENV = original
    }
    expect((await editor.get('/api/admin/uploads/status')).body.enabled).toBe(true)
  })
})
