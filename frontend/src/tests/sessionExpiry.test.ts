import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type Router } from 'vue-router'
import { defineComponent } from 'vue'
import { setUnauthorizedHandler } from '../services/apiClient'
import { handleExpiredSession } from '../services/sessionExpiry'
import { useExamStore } from '../stores/examStore'
import { useAuthStore } from '../stores/authStore'
import { attempt, user } from './fixtures'

const USER_KEY = 'exani-simulador-v1:u:7'
const ANON_KEY = 'exani-simulador-v1:u:anon'

let pinia: Pinia
let router: Router
const fetchMock = vi.fn()

function respond(status: number, body: unknown = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Body of every answers batch sent so far. */
function batches() {
  return fetchMock.mock.calls
    .filter(([url]) => String(url).includes('/answers/batch'))
    .map(([, init]) => JSON.parse(init.body).answers)
}

beforeEach(async () => {
  vi.useFakeTimers()
  localStorage.clear()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  pinia = createPinia()
  setActivePinia(pinia)
  const empty = defineComponent({ render: () => null })
  router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: empty },
      { path: '/examen', name: 'exam', component: empty, meta: { requiresAuth: true } },
    ],
  })
  await router.push('/examen')
  setUnauthorizedHandler(() => handleExpiredSession(pinia, router))
  useAuthStore(pinia).user = user()
})

afterEach(() => {
  setUnauthorizedHandler(null)
  useExamStore(pinia).abandonAttempt()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

/** Answers q1, starts the autosave, answers q2 while it is in flight and then lets the server answer 401. */
async function expireDuringAutosave() {
  const store = useExamStore(pinia)
  store.attempt = attempt()
  store.selectAnswer('q1', 'A')
  let answer!: (r: Response) => void
  fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => { answer = resolve }))
  await vi.advanceTimersByTimeAsync(25_000)
  expect(fetchMock).toHaveBeenCalledTimes(1)
  store.selectAnswer('q2', 'B')
  answer(respond(401, { error: 'Sesión expirada' }))
  await vi.advanceTimersByTimeAsync(0)
  return store
}

describe('expired session during the exam (A5)', () => {
  it('keeps the exam and every pending answer for the same account', async () => {
    const store = await expireDuringAutosave()
    expect(useAuthStore(pinia).user).toBeNull()
    expect(store.attempt).toBeNull()
    expect(router.currentRoute.value.name).toBe('login')
    expect(router.currentRoute.value.query.redirect).toBe('/examen')

    const saved = JSON.parse(localStorage.getItem(USER_KEY)!)
    expect(saved.attempt.id).toBe('att-1')
    expect(saved.pendingSaves.items).toEqual({ q1: { selectedOption: 'A' }, q2: { selectedOption: 'B' } })
    // Nothing is written under the anonymous key after the 401
    expect(JSON.parse(localStorage.getItem(ANON_KEY) ?? '{}').pendingSaves ?? null).toBeNull()

    // Logging in again with the same account restores the exam and sends the answers
    fetchMock.mockResolvedValue(respond(200, { ok: true }))
    useAuthStore(pinia).user = user()
    store.hydrateForCurrentUser()
    expect(store.attempt?.id).toBe('att-1')
    expect(store.attempt?.answers).toMatchObject({ q1: 'A', q2: 'B' })
    await vi.advanceTimersByTimeAsync(25_000)
    expect(batches().at(-1)).toEqual([
      { questionId: 'q1', selectedOption: 'A' },
      { questionId: 'q2', selectedOption: 'B' },
    ])
    expect(store.pendingSaves).toBeNull()
  })

  it('does not show that exam to another account on the same device', async () => {
    const store = await expireDuringAutosave()
    useAuthStore(pinia).user = user({ id: 8, email: 'otra@test.local' })
    store.hydrateForCurrentUser()
    expect(store.attempt).toBeNull()
    expect(store.pendingSaves).toBeNull()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(batches()).toHaveLength(1)
    // The first account still has it
    expect(JSON.parse(localStorage.getItem(USER_KEY)!).attempt.id).toBe('att-1')
  })

  it('keeps the answers of a submit interrupted by the expired session', async () => {
    const store = useExamStore(pinia)
    store.attempt = attempt()
    store.selectAnswer('q1', 'C')
    fetchMock.mockResolvedValueOnce(respond(401, { error: 'Sesión expirada' }))
    await expect(store.finishAttempt(false)).rejects.toThrow()
    await vi.advanceTimersByTimeAsync(0)
    const saved = JSON.parse(localStorage.getItem(USER_KEY)!)
    expect(saved.attempt.status).toBe('active')
    expect(saved.pendingSaves.items).toEqual({ q1: { selectedOption: 'C' } })
    expect(router.currentRoute.value.name).toBe('login')
  })

  it('without an exam on this device it still clears everything', async () => {
    localStorage.setItem('exani-simulador-v1:u:9', '{}')
    fetchMock.mockResolvedValueOnce(respond(401, {}))
    await expect(import('../services/apiClient').then((m) => m.apiFetch('/api/attempts'))).rejects.toThrow()
    expect(useAuthStore(pinia).user).toBeNull()
    expect(localStorage.getItem('exani-simulador-v1:u:9')).toBeNull()
  })
})
