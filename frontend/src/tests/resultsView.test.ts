import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import type { AttemptQuestion, AttemptResult } from '../types/exam'

vi.mock('../services/examService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/examService')>()
  return {
    ...actual,
    examService: { getAttempt: vi.fn(), saveAnswersBatch: vi.fn().mockResolvedValue('ok'), startRetryAttempt: vi.fn(), startAttempt: vi.fn() },
  }
})

const { examService } = await import('../services/examService')
const { default: ResultsView } = await import('../views/ResultsView.vue')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { useToastStore } = await import('../stores/toastStore')
const { attempt, httpError, question, user } = await import('./fixtures')
const { button, flush, mountRoutes, unmountAll } = await import('./mountView')

const retry = vi.mocked(examService.startRetryAttempt)
let pinia: Pinia

function scored(q: AttemptQuestion, selected: 'A' | 'B' | 'C' | null) {
  return { question: q, selected, correctOption: 'A' as const, isCorrect: selected === 'A', explanations: { A: '', B: '', C: '' } }
}

function report(id: string, items: ReturnType<typeof scored>[]): AttemptResult {
  return {
    attemptId: id, finishedAt: Date.now(), mode: 'practica', totalCorrect: 0, totalQuestions: items.length, totalEvaluable: items.length,
    globalPercent: 0, estimatedScore: 700, areaScores: [], englishDiagnostic: null, englishLevel: null, questions: items,
  }
}

/** A finished attempt whose questions were answered as `selected` (the last one is English diagnostic). */
function finished(selected: ('A' | 'B' | null)[]) {
  const qs = selected.map((_, i) => question(`q${i + 1}`))
  const english = { ...question('en1', 'ingles'), areaKind: 'diagnostico' as const }
  const store = useExamStore(pinia)
  store.attempt = attempt({ status: 'finished', questions: [...qs, english] })
  store.lastResult = report('att-1', [...qs.map((q, i) => scored(q, selected[i])), scored(english, 'B')])
  return store
}

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user()
  retry.mockReset().mockResolvedValue({ attempt: attempt({ id: 'retry-1' }), warnings: [] })
})

afterEach(() => {
  unmountAll()
  useExamStore(pinia).abandonAttempt()
})

describe('retry failed questions (B3)', () => {
  it('is disabled, with the reason, when nothing was failed or left blank (English does not count)', async () => {
    finished(['A', 'A'])
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    const btn = button(el, 'Repetir solo falladas')
    expect(btn.disabled).toBe(true)
    expect(el.textContent).toContain('No hay reactivos fallados ni sin responder para repetir')
    btn.click()
    await flush()
    expect(retry).not.toHaveBeenCalled()
  })

  it('shows a message when the server refuses it', async () => {
    finished(['A', null])
    retry.mockRejectedValueOnce(httpError(400, 'No hay reactivos disponibles para la configuración seleccionada.'))
    const { el, router } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    button(el, 'Repetir solo falladas').click()
    await flush()
    expect(useToastStore(pinia).items.map((t) => t.message)).toContain('No hay reactivos disponibles para la configuración seleccionada.')
    expect(router.currentRoute.value.path).toBe('/resultados')
  })

  it('starts only once on a double click', async () => {
    finished(['B', 'A'])
    let finish!: () => void
    retry.mockImplementationOnce(() => new Promise((resolve) => { finish = () => resolve({ attempt: attempt({ id: 'retry-1' }), warnings: [] }) }))
    const { el, router } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    const btn = button(el, 'Repetir solo falladas')
    btn.click()
    await flush()
    btn.click()
    finish()
    await flush()
    expect(retry).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/examen')
  })
})
