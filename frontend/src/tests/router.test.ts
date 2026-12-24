import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { defineComponent } from 'vue'

// Views are replaced by an empty component: these tests only exercise the navigation guards
vi.mock('../views/SetupView.vue', () => ({ default: defineComponent({ render: () => null }) }))
for (const view of ['Login', 'Register', 'Privacy', 'Profile', 'History', 'Admin', 'Teacher', 'MyClass', 'Access', 'Exam', 'Results', 'NotFound']) {
  vi.doMock(`../views/${view}View.vue`, () => ({ default: defineComponent({ render: () => null }) }))
}

const { default: router } = await import('../router')
const { useAuthStore } = await import('../stores/authStore')
const { useExamStore } = await import('../stores/examStore')
const { useToastStore } = await import('../stores/toastStore')
const { attempt, result, user } = await import('./fixtures')

function signIn(overrides: Parameters<typeof user>[0] = {}) {
  const auth = useAuthStore()
  auth.user = user(overrides)
  auth.hydrated = true
}

async function go(path: string) {
  // Start from a neutral page, so pushing the same path again still runs the guards
  if (router.currentRoute.value.fullPath === path) await router.push('/privacidad')
  await router.push(path)
  return router.currentRoute.value
}

beforeAll(async () => {
  // The first navigation hydrates the session; mark it as already done so no request is made
  setActivePinia(createPinia())
  useAuthStore().hydrated = true
  await go('/privacidad')
})

beforeEach(async () => {
  localStorage.clear()
  setActivePinia(createPinia())
  useAuthStore().hydrated = true
  await go('/privacidad')
})

describe('router guards', () => {
  it('sends a visitor to login, keeping where they wanted to go', async () => {
    const to = await go('/historial')
    expect(to.name).toBe('login')
    expect(to.query.redirect).toBe('/historial')
    expect((await go('/')).query.redirect).toBeUndefined()
  })

  it('lets a visitor open public pages', async () => {
    expect((await go('/privacidad')).name).toBe('privacy')
    expect((await go('/no-existe')).name).toBe('not-found')
  })

  it('sends a signed-in user away from login and registration', async () => {
    signIn()
    expect((await go('/login')).name).toBe('setup')
    expect((await go('/registro')).name).toBe('setup')
  })

  it('checks the role of restricted pages', async () => {
    signIn({ role: 'student' })
    expect((await go('/admin')).name).toBe('setup')
    expect((await go('/docente')).name).toBe('setup')
    expect(useToastStore().items.map((t) => t.message)).toContain('El panel docente es solo para cuentas de docente.')

    signIn({ role: 'teacher' })
    expect((await go('/docente')).name).toBe('teacher')
    expect((await go('/admin')).name).toBe('setup')
    signIn({ role: 'admin' })
    expect((await go('/admin')).name).toBe('admin')
  })

  it('keeps an account with a reset password on the profile page', async () => {
    signIn({ credentialChangeRequired: true })
    expect((await go('/historial')).name).toBe('profile')
    expect((await go('/examen')).name).toBe('profile')
  })

  it('opens the exam only with an attempt in progress', async () => {
    signIn()
    const store = useExamStore()
    expect((await go('/examen')).name).toBe('setup')

    store.attempt = attempt()
    expect((await go('/examen')).name).toBe('exam')

    store.attempt = attempt({ status: 'finished' })
    store.lastResult = result
    expect((await go('/examen')).name).toBe('results')
  })

  it('opens results without an id only when there is something to show', async () => {
    signIn()
    expect((await go('/resultados')).name).toBe('setup')
    expect((await go('/resultados/abc')).name).toBe('results')
  })
})

describe('access screen (A4)', () => {
  it('opens without an attempt in progress, since the attempt is created there', async () => {
    signIn()
    expect(useExamStore().attempt).toBeNull()
    expect((await go('/acceso')).name).toBe('access')
  })
})

describe('past results during an exam (B4)', () => {
  it('opens a past result and still lets the student go back to the exam', async () => {
    signIn()
    const store = useExamStore()
    store.attempt = attempt({ currentIndex: 2, answers: { q1: 'A', q2: null, q3: null } })
    expect((await go('/resultados/old-1')).name).toBe('results')
    expect(store.attempt?.id).toBe('att-1')
    expect((await go('/examen')).name).toBe('exam')
    expect(store.attempt?.currentIndex).toBe(2)
    expect(store.attempt?.answers.q1).toBe('A')
  })
})
