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
const { clearUserBasicCache } = await import('../services/users.js')
const { verifyPassword } = await import('../utils/auth.js')
const { TEMP_PASSWORD_TTL_MS } = await import('../routes/adminRoutes.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore
type Agent = ReturnType<typeof request.agent>

const app = createApp()
const PASSWORD = 'Password123!'
const USER_COLLECTIONS = ['users', 'user_emails', 'sessions', 'attempts', 'counters', 'user_stats']

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
}, 120_000)

beforeEach(async () => {
  for (const name of USER_COLLECTIONS) memory.store.collections.delete(name)
  invalidateSessionCache()
  clearUserBasicCache()
  await runSeed()
})

afterEach(() => { vi.restoreAllMocks() })
afterAll(() => memory.clear())

async function login(email: string, password: string) {
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/login').send({ email, password })
  return { agent, res }
}
const asAdmin = async () => (await login('admin@test.local', 'Test-Admin-Pass-9')).agent

async function register(name: string, email: string) {
  const agent = request.agent(app)
  const res = await agent.post('/api/auth/register').send({ name, email, password: PASSWORD, acceptedPrivacy: true })
  expect(res.status).toBe(201)
  return { agent, id: res.body.user.id as number, email }
}

async function withRole(role: 'teacher' | 'editor', email: string, admin: Agent) {
  const u = await register(role, email)
  expect((await admin.patch(`/api/admin/users/${u.id}/role`).send({ role })).status).toBe(200)
  // Role changes drop cached sessions; log in again to get a session with the new role
  return { ...u, agent: (await login(email, PASSWORD)).agent }
}

const reset = (agent: Agent, id: number) => agent.post(`/api/admin/users/${id}/reset-password`).send()

describe('admin password reset', () => {
  it('only an admin with a session can reset: not guests, students, teachers, editors or x-admin-key', async () => {
    const admin = await asAdmin()
    const target = await register('Objetivo', 'objetivo@test.local')
    const teacher = await withRole('teacher', 'docente@test.local', admin)
    const editor = await withRole('editor', 'editor@test.local', admin)
    const student = await register('Alumno', 'alumno@test.local')

    expect((await request(app).post(`/api/admin/users/${target.id}/reset-password`).send()).status).toBe(401)
    expect((await reset(student.agent, target.id)).status).toBe(403)
    expect((await reset(teacher.agent, target.id)).status).toBe(403)
    expect((await reset(editor.agent, target.id)).status).toBe(403)
    const byKey = await request(app).post(`/api/admin/users/${target.id}/reset-password`).set('x-admin-key', 'test-admin-key').send()
    expect(byKey.status).toBe(403)
    // None of them changed anything
    expect((await db.collection('users').doc(String(target.id)).get()).get('must_change_password')).toBeFalsy()

    expect((await reset(admin, 999_999)).status).toBe(404)
    const adminId = (await admin.get('/api/auth/me')).body.user.id as number
    expect((await reset(admin, adminId)).status).toBe(400)
    expect((await reset(admin, target.id)).status).toBe(200)
  }, 60_000)

  it('returns the temporary password once, stores only its hash and never logs it', async () => {
    const logs: string[] = []
    for (const level of ['log', 'info', 'warn', 'error', 'debug'] as const) {
      vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { logs.push(args.map(String).join(' ')) })
    }
    const admin = await asAdmin()
    const target = await register('Objetivo', 'objetivo@test.local')
    const before = Date.now()
    const res = await reset(admin, target.id)
    expect(res.status).toBe(200)
    expect(res.headers['cache-control']).toBe('no-store')
    const temp = res.body.temporaryPassword as string
    expect(temp).toMatch(/^[A-Za-z0-9]{4}(-[A-Za-z0-9]{4}){3}$/)
    expect(res.body.user).toMatchObject({ id: target.id, credentialChangeRequired: true })
    expect(res.body.expiresAt).toBeGreaterThanOrEqual(before + TEMP_PASSWORD_TTL_MS)
    expect(res.body.expiresAt).toBeLessThanOrEqual(Date.now() + TEMP_PASSWORD_TTL_MS)
    expect(TEMP_PASSWORD_TTL_MS).toBe(24 * 60 * 60 * 1000)

    // Two resets never produce the same password
    const second = await reset(admin, target.id)
    expect(second.body.temporaryPassword).not.toBe(temp)

    const stored = (await db.collection('users').doc(String(target.id)).get()).data()!
    expect(JSON.stringify(stored)).not.toContain(second.body.temporaryPassword)
    expect(await verifyPassword(second.body.temporaryPassword, stored.password_hash)).toBe(true)
    expect(stored).toMatchObject({ must_change_password: true })
    // Not readable afterwards: the user list never includes it
    const list = await admin.get('/api/admin/users').query({ q: 'objetivo' })
    expect(JSON.stringify(list.body)).not.toContain(second.body.temporaryPassword)
    expect(logs.join('\n')).not.toContain(temp)
    expect(logs.join('\n')).not.toContain(second.body.temporaryPassword)
  }, 60_000)

  it('closes every session of the user, including cached ones', async () => {
    const admin = await asAdmin()
    const target = await register('Objetivo', 'objetivo@test.local')
    const otherDevice = (await login(target.email, PASSWORD)).agent
    // Both sessions are now cached by the auth middleware
    expect((await target.agent.get('/api/auth/me')).status).toBe(200)
    expect((await otherDevice.get('/api/attempts')).status).toBe(200)

    expect((await reset(admin, target.id)).status).toBe(200)
    expect((await target.agent.get('/api/auth/me')).status).toBe(401)
    expect((await otherDevice.get('/api/attempts')).status).toBe(401)
    const sessions = await db.collection('sessions').where('user_id', '==', target.id).get()
    expect(sessions.size).toBe(0)
    // The old password no longer works
    expect((await login(target.email, PASSWORD)).res.status).toBe(401)
  }, 60_000)

  it('rejects an expired temporary password', async () => {
    const admin = await asAdmin()
    const target = await register('Objetivo', 'objetivo@test.local')
    const temp = (await reset(admin, target.id)).body.temporaryPassword as string

    // A session opened in time cannot use it after it expires either
    const early = (await login(target.email, temp)).agent
    await db.collection('users').doc(String(target.id)).update({ temp_password_expires_at: Date.now() - 1000 })

    const late = await login(target.email, temp)
    expect(late.res.status).toBe(401)
    expect(late.res.body.code).toBe('TEMP_PASSWORD_EXPIRED')
    // A wrong password keeps the generic message
    const wrong = await login(target.email, 'nope-nope-nope')
    expect(wrong.res.status).toBe(401)
    expect(wrong.res.body.code).toBeUndefined()

    const change = await early.patch('/api/auth/password').send({ currentPassword: temp, newPassword: 'NuevaClave2026!' })
    expect(change.status).toBe(400)
    expect(change.body.code).toBe('TEMP_PASSWORD_EXPIRED')
  }, 60_000)

  it('requires a password change before anything else, then works normally', async () => {
    const admin = await asAdmin()
    const target = await register('Objetivo', 'objetivo@test.local')
    const temp = (await reset(admin, target.id)).body.temporaryPassword as string

    const { agent, res } = await login(target.email, temp)
    expect(res.status).toBe(200)
    expect(res.body.user.credentialChangeRequired).toBe(true)

    // Only the session, the password change and logout are allowed
    expect((await agent.get('/api/auth/me')).body.user.credentialChangeRequired).toBe(true)
    for (const blocked of [
      agent.get('/api/attempts'),
      agent.get('/api/catalog'),
      agent.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'] }),
      agent.patch('/api/auth/profile').send({ name: 'Otro nombre' }),
      agent.get('/api/student/classrooms'),
    ]) {
      const r = await blocked
      expect(r.status).toBe(403)
      expect(r.body.code).toBe('PASSWORD_CHANGE_REQUIRED')
    }

    // The temporary password cannot be kept as the new one
    expect((await agent.patch('/api/auth/password').send({ currentPassword: temp, newPassword: temp })).status).toBe(400)
    const change = await agent.patch('/api/auth/password').send({ currentPassword: temp, newPassword: 'NuevaClave2026!' })
    expect(change.status).toBe(200)
    expect(change.body.user.credentialChangeRequired).toBe(false)

    expect((await agent.get('/api/attempts')).status).toBe(200)
    expect((await agent.get('/api/auth/me')).body.user.credentialChangeRequired).toBe(false)
    expect((await login(target.email, temp)).res.status).toBe(401)
    expect((await login(target.email, 'NuevaClave2026!')).res.status).toBe(200)
  }, 60_000)

  it('lets a flagged account log out', async () => {
    const admin = await asAdmin()
    const target = await register('Objetivo', 'objetivo@test.local')
    const temp = (await reset(admin, target.id)).body.temporaryPassword as string
    const { agent } = await login(target.email, temp)
    expect((await agent.post('/api/auth/logout').send()).status).toBe(200)
    expect((await agent.get('/api/auth/me')).status).toBe(401)
  }, 60_000)
})
