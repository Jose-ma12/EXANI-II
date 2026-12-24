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

describe('past results during an exam (B4)', () => {
  const getAttempt = vi.mocked(examService.getAttempt)

  function past(id: string, score: number) {
    const q = question(`${id}-q`)
    return { attempt: attempt({ id, status: 'finished', questions: [q] }), report: { ...report(id, [scored(q, 'B')]), mode: 'simulacro' as const, estimatedScore: score } }
  }

  it('shows the past result, never the exam in progress, and leaves the exam untouched', async () => {
    const store = useExamStore(pinia)
    store.attempt = attempt({ currentIndex: 1 })
    let answer!: (v: ReturnType<typeof past>) => void
    getAttempt.mockReset().mockImplementationOnce(() => new Promise((r) => { answer = r }))
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados/old-1')
    await flush()
    expect(el.textContent).toContain('Cargando…')
    answer(past('old-1', 1111))
    await flush()
    expect(el.textContent).toContain('1111')
    expect(store.attempt?.id).toBe('att-1')
    expect(store.attempt?.status).toBe('active')
    expect(store.attempt?.currentIndex).toBe(1)
  })

  it('loads the new attempt when the id in the address changes', async () => {
    getAttempt.mockReset().mockResolvedValueOnce(past('old-1', 1111)).mockResolvedValueOnce(past('old-2', 1222))
    const { el, router } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados/old-1')
    await flush()
    expect(el.textContent).toContain('1111')
    await router.push('/resultados/old-2')
    await flush()
    expect(getAttempt).toHaveBeenLastCalledWith('old-2', expect.anything(), expect.anything())
    expect(el.textContent).toContain('1222')
    expect(el.textContent).not.toContain('1111')
  })

  it('"retry failed" starts from the attempt being reviewed', async () => {
    useExamStore(pinia).attempt = attempt()
    getAttempt.mockReset().mockResolvedValueOnce(past('old-1', 1111))
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados/old-1')
    await flush()
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    button(el, 'Repetir solo falladas').click()
    await flush()
    expect(retry.mock.calls[0][0].id).toBe('old-1')
  })
})

describe('review folded by area and practice score (Fase 4)', () => {
  function twoAreas(mode: 'practica' | 'simulacro') {
    const a = [question('a1', 'calculo'), question('a2', 'calculo')]
    const b = [question('b1', 'fisica'), question('b2', 'fisica')]
    const store = useExamStore(pinia)
    store.attempt = attempt({ status: 'finished', questions: [...a, ...b] })
    store.lastResult = { ...report('att-1', [scored(a[0]!, 'B'), scored(a[1]!, 'A'), scored(b[0]!, null), scored(b[1]!, 'C')]), mode, estimatedScore: 1111, globalPercent: 25, totalCorrect: 1, totalEvaluable: 4 }
  }
  const headers = (el: HTMLElement) => [...el.querySelectorAll('section h3 button')].map((b) => ({ text: b.textContent?.replace(/\s+/g, ' ').trim(), open: b.getAttribute('aria-expanded') }))

  it('starts closed, with the incorrect and unanswered count of each area', async () => {
    twoAreas('simulacro')
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    expect(headers(el)).toEqual([
      { text: 'calculo1 incorrecta · 0 sin responder', open: 'false' },
      { text: 'fisica1 incorrecta · 1 sin responder', open: 'false' },
    ])
    expect(el.querySelectorAll('article')).toHaveLength(0)
  })

  it('a filter opens only the areas with matches and keeps the numbers', async () => {
    twoAreas('simulacro')
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    button(el, 'Sin responder').click()
    await flush()
    expect(headers(el).map((h) => h.open)).toEqual(['true'])
    expect([...el.querySelectorAll('article')].map((a) => a.textContent?.match(/Reactivo (\d+)/)?.[1])).toEqual(['3'])
  })

  it('a practice shows hits and percent instead of the 700–1,300 index', async () => {
    twoAreas('practica')
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    expect(el.textContent).toContain('Resultado de la práctica')
    expect(el.textContent).toContain('25%')
    expect(el.textContent).toContain('1 acierto de 4')
    expect(el.textContent).not.toContain('1111')
    expect(el.textContent).not.toContain('700–1,300')
  })

  it('a simulacro keeps the index', async () => {
    twoAreas('simulacro')
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    expect(el.textContent).toContain('1111')
  })
})

describe('singular and plural in the counters', () => {
  it('says "1 acierto" and "2 incorrectas" and pluralizes the tiles', async () => {
    const a = [question('a1', 'calculo'), question('a2', 'calculo')]
    const b = [question('b1', 'fisica'), question('b2', 'fisica')]
    const store = useExamStore(pinia)
    store.attempt = attempt({ status: 'finished', questions: [...a, ...b] })
    store.lastResult = { ...report('att-1', [scored(a[0]!, 'B'), scored(a[1]!, 'A'), scored(b[0]!, null), scored(b[1]!, 'C')]), mode: 'simulacro', estimatedScore: 850, globalPercent: 25, totalCorrect: 1, totalEvaluable: 4 }
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    const text = el.textContent!.replace(/\s+/g, ' ')
    expect(text).toContain('1 acierto de 4 reactivos evaluables')
    expect(text).not.toMatch(/\b1 aciertos\b|\b1 incorrectas\b/)
    const tiles = [...el.querySelectorAll('.grid-cols-3 > div')].map((d) => [...d.querySelectorAll('p')].map((p) => p.textContent).join(' '))
    expect(tiles).toEqual(['1 Acierto', '2 Incorrectas', '1 Sin responder'])
  })

  it('countOf uses the singular only for exactly one', async () => {
    const { countOf } = await import('../utils/format')
    expect([0, 1, 2].map((n) => countOf(n, 'acierto', 'aciertos'))).toEqual(['0 aciertos', '1 acierto', '2 aciertos'])
  })
})
