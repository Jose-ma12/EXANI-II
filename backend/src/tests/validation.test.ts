import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import bcrypt from 'bcryptjs'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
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
const { createUser } = await import('../services/users.js')
const { weakPasswordReason } = await import('../utils/passwordPolicy.js')
const memory = db as unknown as import('../db/memoryFirestore.js').MemoryFirestore

const app = createApp()
const PASSWORD = 'Password123!'

beforeAll(async () => {
  await runSeed()
  await uploadQuestionBank(loadQuestionBank())
})

afterAll(() => memory.clear())

const register = (email: string, password: string) =>
  request(app).post('/api/auth/register').send({ name: 'Alumno Prueba', email, password, acceptedPrivacy: true })

async function asAdmin() {
  const agent = request.agent(app)
  expect((await agent.post('/api/auth/login').send({ email: 'admin@test.local', password: 'Test-Admin-Pass-9' })).status).toBe(200)
  return agent
}

describe('weak passwords', () => {
  it.each([
    ['aaaaaaaa', /un solo carácter repetido/],
    ['12345678', /demasiado común/],
    ['password', /demasiado común/],
    ['Contraseña', /demasiado común/],
    ['qwertyui', /demasiado común/],
    ['abc', /al menos 8 caracteres/],
  ])('registration rejects %s with its reason in error', async (pw, reason) => {
    const res = await register(`debil-${Math.random().toString(36).slice(2)}@test.local`, pw)
    expect(res.status).toBe(400)
    expect(res.body.error).toMatch(reason)
  })

  it('rejects a password equal to the email', async () => {
    const res = await register('Igualito@Test.local', 'igualito@test.local')
    expect(res.status).toBe(400)
    expect(res.body.error).toBe('La contraseña no puede ser igual a tu correo.')
    expect(weakPasswordReason('Buena-Clave-77', 'alumno@test.local')).toBeNull()
  })

  it('password change applies the same rules', async () => {
    const agent = request.agent(app)
    expect((await agent.post('/api/auth/register').send({ name: 'Cambio', email: 'cambio@test.local', password: PASSWORD, acceptedPrivacy: true })).status).toBe(201)
    for (const [pw, reason] of [['bbbbbbbb', /repetido/], ['cambio@test.local', /correo/], ['corta', /8 caracteres/]] as const) {
      const res = await agent.patch('/api/auth/password').send({ currentPassword: PASSWORD, newPassword: pw })
      expect(res.status).toBe(400)
      expect(res.body.error).toMatch(reason)
    }
    expect((await agent.patch('/api/auth/password').send({ currentPassword: PASSWORD, newPassword: 'Otra-Clave-2027' })).status).toBe(200)
  })

  it('existing accounts with a weak password can still log in', async () => {
    await createUser({ name: 'Antigua', email: 'antigua@test.local', passwordHash: await bcrypt.hash('12345678', 4), role: 'student' })
    expect((await request(app).post('/api/auth/login').send({ email: 'antigua@test.local', password: '12345678' })).status).toBe(200)
  })
})

describe('login timing', () => {
  it('compares against a dummy hash when the email does not exist, with the same response', async () => {
    const spy = vi.spyOn(bcrypt, 'compare')
    const unknown = await request(app).post('/api/auth/login').send({ email: 'nadie@test.local', password: 'Cualquiera-1' })
    expect(spy).toHaveBeenCalledTimes(1)
    const hash = (await spy.mock.calls[0]![1]) as string
    expect(bcrypt.getRounds(hash)).toBe(12)
    const wrong = await request(app).post('/api/auth/login').send({ email: 'student@test.local', password: 'Cualquiera-1' })
    spy.mockRestore()
    expect(unknown.status).toBe(401)
    expect(unknown.body).toEqual(wrong.body)
  })
})

describe('practice duration', () => {
  it('rejects more than 6 hours and accepts up to 6', async () => {
    const agent = request.agent(app)
    await agent.post('/api/auth/register').send({ name: 'Duración', email: 'duracion@test.local', password: PASSWORD, acceptedPrivacy: true })
    const base = { mode: 'practice', selectedModuleSlugs: ['calculo'] }
    expect((await agent.post('/api/attempts').send({ ...base, durationSeconds: 10 ** 15 })).status).toBe(400)
    expect((await agent.post('/api/attempts').send({ ...base, durationSeconds: 6 * 3600 + 1 })).status).toBe(400)
    expect((await agent.post('/api/attempts').send({ ...base, durationSeconds: 6 * 3600 })).status).toBe(201)
  })
})

describe('repeated options', () => {
  const question = (texts: [string, string, string], slug = 'opciones-repetidas') => ({
    slug, areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: '', prompt: `Enunciado único de ${slug}`,
    difficulty: 'medium', status: 'draft',
    options: texts.map((text, i) => ({ label: 'ABC'[i], text, isCorrect: i === 0, explanation: 'Porque sí.' })),
  })

  it('the editor rejects two options with the same text ignoring spaces, pointing at the option', async () => {
    const admin = await asAdmin()
    const res = await admin.post('/api/admin/questions').send(question(['Uno', 'Dos', '  Uno ']))
    expect(res.status).toBe(400)
    expect(res.body.details.fieldErrors.options ?? res.body.details).toBeTruthy()
    expect(JSON.stringify(res.body)).toContain('La opción C tiene el mismo texto que la opción A.')
    // Capitals count: a capitalization question has options that differ only in them
    expect((await admin.post('/api/admin/questions').send(question(['Uno', 'uno', 'UNO'], 'solo-mayusculas'))).status).toBe(201)
  })

  it('the importer rejects them', async () => {
    const admin = await asAdmin()
    const res = await admin.post('/api/admin/questions/import').send({ questions: [question(['A  b', 'A b', 'C'], 'importada-repetida')] })
    expect(res.status).toBe(400)
    expect(JSON.stringify(res.body)).toContain('mismo texto')
  })

  it('the seed loader rejects them, and the current bank (ri-007 included) loads without errors', () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'exani-dup-'))
    try {
      const { areaSlug: _a, ...q } = question(['Igual', 'Igual', 'Otra'], 'seed-repetida')
      writeFileSync(path.join(dir, 'calculo.json'), JSON.stringify({ areaSlug: 'calculo', questions: [q] }))
      const loaded = loadQuestionBank(dir)
      expect(loaded.errors.join('\n')).toContain('La opción B tiene el mismo texto que la opción A.')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
    const bank = loadQuestionBank()
    expect(bank.errors).toEqual([])
    expect(bank.questions.some((q) => q.slug === 'ri-007')).toBe(true)
  })
})

describe('admin validation messages', () => {
  it('reports each invalid field with its path, in Spanish', async () => {
    const admin = await asAdmin()
    const res = await admin.post('/api/admin/questions').send({
      slug: '', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', prompt: '', imageUrl: 'ftp://x', status: 'draft',
      options: ['A', 'B', 'C'].map((label) => ({ label, text: label === 'B' ? '' : `Opción ${label}`, isCorrect: false, explanation: 'x' })),
    })
    expect(res.status).toBe(400)
    const byPath = Object.fromEntries((res.body.issues as { path: string; message: string }[]).map((i) => [i.path, i.message]))
    expect(byPath).toMatchObject({
      slug: 'Este campo es obligatorio.',
      prompt: 'Este campo es obligatorio.',
      'options.1.text': 'Este campo es obligatorio.',
      imageUrl: 'Usa una URL que empiece con http(s):// o sube la imagen.',
    })
    expect(JSON.stringify(res.body)).not.toMatch(/Too small|Required|Invalid input|expected/)
    // Cross-field rules run once the fields themselves are valid
    const noCorrect = await admin.post('/api/admin/questions').send({
      slug: 'sin-correcta', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', prompt: 'Sin correcta', status: 'draft',
      options: ['A', 'B', 'C'].map((label) => ({ label, text: `Opción ${label}`, isCorrect: false, explanation: 'x' })),
    })
    expect(noCorrect.body.issues).toEqual([{ path: 'options', message: 'Elige cuál de las tres opciones es la correcta.' }])
  })

  it('points bank errors (unknown subarea, taken slug) at their field', async () => {
    const admin = await asAdmin()
    const base = { slug: 'campo-subarea', areaSlug: 'calculo', subareaSlug: 'no-existe', prompt: 'Enunciado de subárea', status: 'draft',
      options: ['A', 'B', 'C'].map((label) => ({ label, text: `Opción ${label}`, isCorrect: label === 'A', explanation: 'x' })) }
    const res = await admin.post('/api/admin/questions').send(base)
    expect(res.status).toBe(400)
    expect(res.body.issues).toEqual([{ path: 'subareaSlug', message: expect.stringContaining('Subárea no encontrada') }])
    const slug = loadQuestionBank().questions[0]!.slug
    const taken = await admin.post('/api/admin/questions').send({ ...base, slug, subareaSlug: 'calculo-diferencial' })
    expect(taken.status).toBe(409)
    expect(taken.body.issues[0].path).toBe('slug')
  })
})

describe('assignment due dates (Mexico City)', () => {
  it('a due day ends at midnight in Mexico City, not UTC', async () => {
    const { isPastDue } = await import('../utils/mexicoDate.js')
    // 23:30 of Dec 24 in Mexico City is already Dec 25 in UTC
    expect(isPastDue('2026-12-24', new Date('2026-12-25T05:30:00Z'))).toBe(false)
    expect(isPastDue('2026-12-24', new Date('2026-12-25T06:30:00Z'))).toBe(true)
  })

  it('rejects a past date on creation, allows today, keeps an old date on edit and labels it overdue', async () => {
    const { mexicoDay } = await import('../utils/mexicoDate.js')
    const today = mexicoDay()
    const yesterday = mexicoDay(new Date(Date.now() - 86_400_000))
    const lastWeek = mexicoDay(new Date(Date.now() - 7 * 86_400_000))
    const admin = await asAdmin()
    const teacher = request.agent(app)
    const reg = await teacher.post('/api/auth/register').send({ name: 'Docente Fechas', email: 'fechas@test.local', password: PASSWORD, acceptedPrivacy: true })
    expect((await admin.patch(`/api/admin/users/${reg.body.user.id}/role`).send({ role: 'teacher' })).status).toBe(200)
    const classroom = (await teacher.post('/api/teacher/classrooms').send({ name: 'Grupo fechas', description: '' })).body.classroom
    const url = `/api/teacher/classrooms/${classroom.id}/assignments`
    const body = (dueDate: string | null) => ({ title: 'Práctica', description: '', config: { mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false }, dueDate })

    const past = await teacher.post(url).send(body(yesterday))
    expect(past.status).toBe(400)
    expect(past.body.error).toMatch(/anterior a hoy/)
    const created = await teacher.post(url).send(body(today))
    expect(created.status).toBe(201)
    expect(created.body.assignment.isOverdue).toBe(false)

    // The date passes: simulate it by moving the stored date back
    const id = created.body.assignment.id as string
    await db.collection('assignments').doc(id).update({ dueDate: lastWeek })
    expect((await teacher.patch(`${url}/${id}`).send({ dueDate: lastWeek, title: 'Práctica editada' })).status).toBe(200)
    expect((await teacher.patch(`${url}/${id}`).send({ dueDate: yesterday })).status).toBe(400)
    const listed = (await teacher.get(url)).body.items.find((a: { id: string }) => a.id === id)
    expect(listed.isOverdue).toBe(true)

    // The student sees it as overdue and can still complete it
    const student = request.agent(app)
    await student.post('/api/auth/register').send({ name: 'Alumno Fechas', email: 'alumno-fechas@test.local', password: PASSWORD, acceptedPrivacy: true })
    expect((await student.post('/api/student/classrooms/join').send({ joinCode: classroom.joinCode })).status).toBe(201)
    const mine = (await student.get('/api/student/assignments')).body.items.find((a: { id: string }) => a.id === id)
    expect(mine.isOverdue).toBe(true)
    const attempt = await student.post('/api/attempts').send({ mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false, config: { assignmentId: id } })
    expect(attempt.status).toBe(201)
  })
})
