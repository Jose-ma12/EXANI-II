import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { examService } from '../services/examService'
import { defaultAccess, defaultConfig } from '../stores/exam/persistence'
import { useAuthStore } from '../stores/authStore'
import { attempt, user } from './fixtures'

const fetchMock = vi.fn()

function serverAttempt(folio: string | undefined) {
  return {
    attempt: {
      id: 'srv-1', userId: 7, folio, mode: 'practice', status: 'in_progress', selectedModuleSlugs: ['calculo'], includeEnglish: false,
      durationSeconds: null, startedAt: Date.now(), expiresAt: null, submittedAt: null,
    },
    questions: attempt().questions, answers: {}, flagged: {}, warnings: [], coverage: [], serverNow: Date.now(),
  }
}

function respond(body: unknown, status = 200) {
  return Promise.resolve(new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } }))
}

beforeEach(() => {
  fetchMock.mockReset()
  vi.stubGlobal('fetch', fetchMock)
  setActivePinia(createPinia())
  useAuthStore().user = user({ folio: 'F-USUARIO' })
})

afterEach(() => vi.unstubAllGlobals())

describe('folio of the attempt (B6)', () => {
  it('uses the folio stored by the server, not the empty access draft', async () => {
    fetchMock.mockReturnValueOnce(respond(serverAttempt('F-SERVIDOR'), 201))
    const { attempt: created } = await examService.startAttempt(defaultConfig(), defaultAccess())
    expect(created.access.folio).toBe('F-SERVIDOR')

    fetchMock.mockReturnValueOnce(respond(serverAttempt('F-SERVIDOR')))
    const loaded = await examService.getAttempt('srv-1', defaultConfig(), defaultAccess())
    expect(loaded?.attempt.access.folio).toBe('F-SERVIDOR')
  })

  it("falls back to the user's folio when the server sends none", async () => {
    fetchMock.mockReturnValueOnce(respond(serverAttempt(undefined), 201))
    const { attempt: created } = await examService.startAttempt(defaultConfig(), defaultAccess())
    expect(created.access.folio).toBe('F-USUARIO')
  })
})

describe('practice narrowing in the request (Fase 2)', () => {
  const sent = () => JSON.parse(fetchMock.mock.calls.at(-1)![1].body)
  const practice = { ...defaultConfig(), mode: 'practica' as const, moduleIds: ['calculo'], subareaSlugs: ['calculo/integral', 'fisica/mecanica'], questionLimit: 10 }

  it('a free practice sends the subareas of its areas and the limit', async () => {
    fetchMock.mockReturnValueOnce(respond(serverAttempt('F'), 201))
    await examService.startAttempt(practice, defaultAccess())
    expect(sent()).toMatchObject({ subareaSlugs: ['calculo/integral'], questionLimit: 10 })
  })

  it('an assigned practice and a simulacro never send them', async () => {
    fetchMock.mockReturnValueOnce(respond(serverAttempt('F'), 201))
    await examService.startAttempt(practice, defaultAccess(), 'as-1')
    expect(sent().subareaSlugs).toBeUndefined()
    expect(sent().questionLimit).toBeUndefined()
    fetchMock.mockReturnValueOnce(respond(serverAttempt('F'), 201))
    await examService.startAttempt({ ...practice, mode: 'simulacro' }, defaultAccess())
    expect(sent().questionLimit).toBeUndefined()
  })
})
