import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'

vi.mock('../services/examService', () => ({
  examService: {
    saveAnswersBatch: vi.fn(),
    submitAttempt: vi.fn(),
    getAttempt: vi.fn(),
    startAttempt: vi.fn(),
    startRetryAttempt: vi.fn(),
  },
}))

const { examService } = await import('../services/examService')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { attempt, httpError, result, user } = await import('./fixtures')

const save = vi.mocked(examService.saveAnswersBatch)
const submit = vi.mocked(examService.submitAttempt)

const STATE_KEY = 'exani-simulador-v1:u:7'
const QUESTIONS_KEY = `${STATE_KEY}:questions`

function setup(overrides: Parameters<typeof attempt>[0] = {}) {
  const store = useExamStore()
  store.attempt = attempt(overrides)
  return store
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  setActivePinia(createPinia())
  useAuthStore().user = user()
  save.mockReset().mockResolvedValue('ok')
  submit.mockReset().mockResolvedValue(result)
})

afterEach(() => {
  // Leave no autosave or retry timer behind for the next test
  useExamStore().abandonAttempt()
  vi.useRealTimers()
})

describe('autosave', () => {
  it('groups the changes and sends them once after 25 s', async () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    store.selectAnswer('q1', 'B')
    store.toggleFlag('q2')
    expect(save).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(25_000)
    expect(save).toHaveBeenCalledTimes(1)
    expect(save).toHaveBeenCalledWith('att-1', [
      { questionId: 'q1', selectedOption: 'B' },
      { questionId: 'q2', isFlagged: true },
    ], {})
    expect(store.pendingSaves).toBeNull()
  })

  it('saves right away when moving to another area', async () => {
    const store = setup()
    store.selectAnswer('q1', 'C')
    store.goToQuestion(1) // same area: still queued
    expect(save).not.toHaveBeenCalled()
    store.goToQuestion(2) // q3 belongs to another area
    await vi.waitFor(() => expect(save).toHaveBeenCalledTimes(1))
  })

  it('keeps the changes after a network failure and merges newer ones', async () => {
    const store = setup()
    save.mockResolvedValueOnce('failed')
    store.selectAnswer('q1', 'A')
    expect(await store.flushAnswers()).toBe(false)
    expect(store.pendingSaves?.items).toEqual({ q1: { selectedOption: 'A' } })

    store.selectAnswer('q2', 'B')
    await vi.advanceTimersByTimeAsync(25_000)
    expect(save).toHaveBeenLastCalledWith('att-1', [
      { questionId: 'q1', selectedOption: 'A' },
      { questionId: 'q2', selectedOption: 'B' },
    ], {})
    expect(store.pendingSaves).toBeNull()
  })

  it('passes keepalive through when the tab is being hidden', async () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    await store.flushAnswers({ keepalive: true })
    expect(save).toHaveBeenCalledWith('att-1', [{ questionId: 'q1', selectedOption: 'A' }], { keepalive: true })
  })
})

describe('submit', () => {
  it('sends the queued answers inside the submit and finishes the attempt', async () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    await store.finishAttempt()
    expect(save).not.toHaveBeenCalled()
    expect(submit).toHaveBeenCalledWith(expect.objectContaining({ id: 'att-1' }), [{ questionId: 'q1', selectedOption: 'A' }])
    expect(store.attempt?.status).toBe('finished')
    expect(store.lastResult).toEqual(result)
    expect(store.submitStatus).toBe('idle')
    expect(store.pendingSaves).toBeNull()
  })

  it('retries every 15 s after a network failure, with the answers frozen meanwhile', async () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    submit.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    await store.finishAttempt(true)
    expect(store.submitStatus).toBe('retrying')
    expect(store.submitFailure?.message).toBe('No hay conexión con el servidor.')

    store.selectAnswer('q2', 'C')
    expect(store.attempt?.answers.q2).toBeNull()

    await vi.advanceTimersByTimeAsync(15_000)
    expect(submit).toHaveBeenCalledTimes(2)
    expect(submit).toHaveBeenLastCalledWith(expect.anything(), [{ questionId: 'q1', selectedOption: 'A' }])
    expect(store.attempt?.status).toBe('finished')
    expect(store.submitStatus).toBe('idle')
  })

  it('also retries when the browser comes back online', async () => {
    const store = setup()
    submit.mockRejectedValueOnce(httpError(503))
    await store.finishAttempt(true)
    expect(store.submitStatus).toBe('retrying')
    window.dispatchEvent(new Event('online'))
    await vi.waitFor(() => expect(store.attempt?.status).toBe('finished'))
  })

  it('stops after a rejection and keeps the reason', async () => {
    const store = setup()
    submit.mockRejectedValueOnce(httpError(409, 'El intento ya está cerrado o expirado.'))
    await expect(store.finishAttempt()).rejects.toThrow()
    expect(store.submitStatus).toBe('rejected')
    expect(store.submitFailure).toEqual({ status: 409, message: 'El servidor rechazó el envío: El intento ya está cerrado o expirado.' })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(submit).toHaveBeenCalledTimes(1)
  })

  it('submits by itself when the time runs out', async () => {
    const store = setup({ expiresAt: Date.now() + 1_000 })
    store.tick(Date.now() + 1_000)
    await vi.waitFor(() => expect(store.attempt?.status).toBe('finished'))
    expect(submit).toHaveBeenCalledTimes(1)
  })
})

describe('local storage', () => {
  it('writes the questions once and only the changing state on each click', () => {
    const store = setup()
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    store.selectAnswer('q1', 'A')
    store.selectAnswer('q2', 'B')
    store.toggleFlag('q3')
    const writes = (key: string) => setItem.mock.calls.filter(([k]) => k === key).length
    expect(writes(QUESTIONS_KEY)).toBe(1)
    expect(writes(STATE_KEY)).toBe(3)
    const saved = JSON.parse(localStorage.getItem(STATE_KEY)!)
    expect(saved.attempt.questions).toBeUndefined()
    expect(saved.attempt.answers).toMatchObject({ q1: 'A', q2: 'B' })
    setItem.mockRestore()
  })

  it('restores the attempt with its questions and the queued answers after a reload', () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    setActivePinia(createPinia())
    useAuthStore().user = user()
    const reloaded = useExamStore()
    reloaded.hydrateForCurrentUser()
    expect(reloaded.attempt?.questions.map((q) => q.id)).toEqual(['q1', 'q2', 'q3'])
    expect(reloaded.attempt?.answers.q1).toBe('A')
    expect(reloaded.pendingSaves?.items).toEqual({ q1: { selectedOption: 'A' } })
  })

  it('still loads a state saved before the questions were stored apart', () => {
    localStorage.setItem(STATE_KEY, JSON.stringify({ attempt: attempt({ id: 'old-1' }), pendingSaves: null, lastResult: null }))
    const store = useExamStore()
    store.hydrateForCurrentUser()
    expect(store.attempt?.id).toBe('old-1')
    expect(store.attempt?.questions).toHaveLength(3)
  })

  it('removes both parts on logout', () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    store.clearForLogout()
    expect(localStorage.getItem(STATE_KEY)).toBeNull()
    expect(localStorage.getItem(QUESTIONS_KEY)).toBeNull()
  })
})

describe('pause (A2)', () => {
  it('does not count the paused time as elapsed', () => {
    const store = setup({ startedAt: Date.now() })
    vi.advanceTimersByTime(5_000)
    store.pauseAttempt()
    vi.advanceTimersByTime(60_000)
    expect(store.getElapsedMs()).toBe(5_000)
    store.resumeAttempt()
    vi.advanceTimersByTime(5_000)
    expect(store.getElapsedMs()).toBe(10_000)
    expect(store.attempt?.pausedTotalMs).toBe(60_000)
  })

  it('keeps the paused time after a reload', () => {
    const store = setup({ startedAt: Date.now() })
    vi.advanceTimersByTime(5_000)
    store.pauseAttempt()
    vi.advanceTimersByTime(60_000)
    store.resumeAttempt()
    setActivePinia(createPinia())
    useAuthStore().user = user()
    const reloaded = useExamStore()
    reloaded.hydrateForCurrentUser()
    vi.advanceTimersByTime(5_000)
    expect(reloaded.getElapsedMs()).toBe(10_000)
  })

  it('reads attempts saved before pausedTotalMs existed', () => {
    const store = setup({ startedAt: Date.now() - 3_000 })
    delete store.attempt!.pausedTotalMs
    expect(store.getElapsedMs()).toBe(3_000)
  })
})

describe('pause and reload from the server (A2)', () => {
  it('keeps the local paused total when the same attempt comes back from the server', async () => {
    const store = setup({ startedAt: Date.now() })
    vi.advanceTimersByTime(5_000)
    store.pauseAttempt()
    vi.advanceTimersByTime(60_000)
    store.resumeAttempt()
    vi.mocked(examService.getAttempt).mockResolvedValueOnce({ attempt: attempt({ startedAt: store.attempt!.startedAt }) })
    await store.loadAttemptFromServer('att-1')
    vi.advanceTimersByTime(5_000)
    expect(store.getElapsedMs()).toBe(10_000)
  })
})

describe('reviewing a past attempt (B4)', () => {
  function pastAttempt(id = 'old-1') {
    return { attempt: attempt({ id, status: 'finished' }), report: { ...result, attemptId: id } }
  }

  it('leaves the attempt in progress, its position and its answers untouched', async () => {
    const store = setup()
    store.selectAnswer('q1', 'B')
    store.goToQuestion(1)
    vi.mocked(examService.getAttempt).mockResolvedValueOnce(pastAttempt())
    await store.loadReview('old-1')
    expect(store.attempt?.id).toBe('att-1')
    expect(store.attempt?.status).toBe('active')
    expect(store.attempt?.currentIndex).toBe(1)
    expect(store.attempt?.answers.q1).toBe('B')
    expect(store.lastResult).toBeNull()
    expect(store.review?.attempt.id).toBe('old-1')
    expect(store.review?.result.attemptId).toBe('old-1')
  })

  it('sends the pending answers before asking the server', async () => {
    const store = setup()
    store.selectAnswer('q1', 'C')
    vi.mocked(examService.getAttempt).mockResolvedValueOnce(pastAttempt())
    await store.loadReview('old-1')
    expect(save).toHaveBeenCalledWith('att-1', [{ questionId: 'q1', selectedOption: 'C' }], {})
    expect(save.mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(examService.getAttempt).mock.invocationCallOrder[0])
  })

  it('opening a closed attempt from the history does not replace the one in progress', async () => {
    const store = setup()
    vi.mocked(examService.getAttempt).mockResolvedValueOnce(pastAttempt())
    const res = await store.loadAttemptFromServer('old-1')
    expect(res?.report?.attemptId).toBe('old-1')
    expect(store.attempt?.id).toBe('att-1')
    expect(store.review?.attempt.id).toBe('old-1')
  })

  it('"retry failed" uses the reviewed attempt as its source', async () => {
    const store = setup()
    vi.mocked(examService.getAttempt).mockResolvedValueOnce(pastAttempt())
    vi.mocked(examService.startRetryAttempt).mockResolvedValueOnce({ attempt: attempt({ id: 'retry-1' }), warnings: [] })
    await store.loadReview('old-1')
    await store.startRetryFailed(store.review!.attempt)
    expect(vi.mocked(examService.startRetryAttempt).mock.calls[0][0].id).toBe('old-1')
    expect(store.attempt?.id).toBe('retry-1')
  })

  it('continuing the same attempt from the history keeps the local position', async () => {
    const store = setup()
    store.goToQuestion(2)
    vi.mocked(examService.getAttempt).mockResolvedValueOnce({ attempt: attempt() })
    await store.loadAttemptFromServer('att-1')
    expect(store.attempt?.currentIndex).toBe(2)
  })
})

describe('unsent answers survive closing the tab (Fase 4)', () => {
  const reload = () => {
    setActivePinia(createPinia())
    useAuthStore().user = user()
    const reloaded = useExamStore()
    reloaded.hydrateForCurrentUser()
    return reloaded
  }

  it('keeps the answers of a failed batch and flags the problem until a save succeeds', async () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    save.mockResolvedValueOnce('failed')
    await store.flushAnswers()
    expect(store.saveProblem).not.toBeNull()
    expect(reload().pendingSaves?.items).toEqual({ q1: { selectedOption: 'A' } })
  })

  it('stores the changes of a batch still in flight when another answer is clicked', async () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    let finish!: (v: 'failed') => void
    save.mockImplementationOnce(() => new Promise((r) => { finish = r }))
    const flushing = store.flushAnswers()
    await vi.advanceTimersByTimeAsync(0)
    // q1 is in flight; a new click persists the queue: q1 must still be in storage
    store.selectAnswer('q2', 'B')
    expect(reload().pendingSaves?.items).toEqual({ q1: { selectedOption: 'A' }, q2: { selectedOption: 'B' } })
    finish('failed')
    await flushing
  })

  it('clears the problem once the queue is delivered', async () => {
    const store = setup()
    store.selectAnswer('q1', 'A')
    save.mockResolvedValueOnce('failed')
    await store.flushAnswers()
    await store.flushAnswers()
    expect(store.saveProblem).toBeNull()
    expect(store.pendingSaves).toBeNull()
  })
})
