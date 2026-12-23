import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { useExamStore } from '../stores/examStore'
import { useAuthStore } from '../stores/authStore'
import { attempt, user } from './fixtures'

const HOUR = 3_600_000
const LIMIT = 270 * 60_000
const fetchMock = vi.fn()

function respond(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
}

/** Server answer for a new simulacro, with the server's clock `deviceSkew` behind this device's. */
function createdResponse(deviceSkew: number) {
  const serverNow = Date.now() - deviceSkew
  return {
    attempt: {
      id: 'srv-1', userId: 7, folio: 'F-1', mode: 'full', status: 'in_progress', selectedModuleSlugs: ['calculo', 'fisica'],
      includeEnglish: false, durationSeconds: LIMIT / 1000, startedAt: serverNow, expiresAt: serverNow + LIMIT, submittedAt: null,
    },
    questions: attempt().questions,
    answers: {},
    flagged: {},
    warnings: [],
    coverage: [],
    serverNow,
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  setActivePinia(createPinia())
  useAuthStore().user = user()
})

afterEach(() => {
  useExamStore().abandonAttempt()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('device clock out of sync (A6)', () => {
  for (const [label, skew] of [['5 hours ahead', 5 * HOUR], ['5 hours behind', -5 * HOUR]] as const) {
    it(`keeps the full time with the device clock ${label}`, async () => {
      const store = useExamStore()
      fetchMock.mockResolvedValueOnce(respond(createdResponse(skew), 201))
      await store.startNewAttempt()
      expect(store.attempt?.remainingMs).toBe(LIMIT)
      expect(store.getRemainingMs()).toBe(LIMIT)

      await vi.advanceTimersByTimeAsync(60_000)
      store.tick()
      expect(store.getRemainingMs()).toBe(LIMIT - 60_000)
      expect(store.attempt?.status).toBe('active')
      // No premature submit
      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/submit'))).toHaveLength(0)
    })

    it(`does not submit on reload with the device clock ${label}`, () => {
      const store = useExamStore()
      const serverNow = Date.now() - skew
      store.attempt = attempt({ startedAt: serverNow, expiresAt: serverNow + LIMIT, clockOffsetMs: -skew })
      store._persist()
      setActivePinia(createPinia())
      useAuthStore().user = user()
      const reloaded = useExamStore()
      reloaded.hydrateForCurrentUser()
      expect(reloaded.attempt?.status).toBe('active')
      expect(reloaded.getRemainingMs()).toBe(LIMIT)
      expect(fetchMock).not.toHaveBeenCalled()
    })
  }

  it('pauses and resumes a timed practice on the server clock', () => {
    const store = useExamStore()
    const skew = 5 * HOUR
    const serverNow = Date.now() - skew
    store.attempt = attempt({ startedAt: serverNow, expiresAt: serverNow + 600_000, clockOffsetMs: -skew })
    vi.advanceTimersByTime(60_000)
    store.pauseAttempt()
    expect(store.attempt?.remainingMs).toBe(540_000)
    vi.advanceTimersByTime(30_000)
    store.resumeAttempt()
    expect(store.getRemainingMs()).toBe(540_000)
    expect(store.getElapsedMs()).toBe(60_000)
  })

  it('treats attempts without serverNow as in sync', async () => {
    const store = useExamStore()
    const { serverNow: _omit, ...withoutClock } = createdResponse(0)
    fetchMock.mockResolvedValueOnce(respond(withoutClock, 201))
    await store.startNewAttempt()
    expect(store.attempt?.clockOffsetMs ?? 0).toBe(0)
    expect(store.getRemainingMs()).toBe(LIMIT)
  })
})
