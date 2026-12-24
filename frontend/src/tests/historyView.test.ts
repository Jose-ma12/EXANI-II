import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import type { HistoryAttempt } from '../types/api'

vi.mock('../services/examService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/examService')>()
  return {
    ...actual,
    examService: {
      listHistory: vi.fn(), discardAttempt: vi.fn(), startAttempt: vi.fn(), saveAnswersBatch: vi.fn().mockResolvedValue('ok'),
      getCatalog: vi.fn(() => new Promise(() => {})),
    },
  }
})

const { examService } = await import('../services/examService')
const { default: HistoryView } = await import('../views/HistoryView.vue')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { useCatalogStore } = await import('../stores/catalogStore')
const { attempt, user } = await import('./fixtures')
const { flush, mountRoutes, unmountAll } = await import('./mountView')

let pinia: Pinia
let confirmSpy: ReturnType<typeof vi.spyOn>

function row(id: string, overrides: Partial<HistoryAttempt> = {}): HistoryAttempt {
  return {
    id, folio: 'F', mode: 'practice', status: 'completed', selectedModuleSlugs: ['calculo'], includeEnglish: false, startedAt: 1, expiresAt: null,
    submittedAt: 2, rawScore: 6, maxEvaluableScore: 24, estimatedIndex: 850, englishScore: null, englishTotal: null, englishLevel: null, ...overrides,
  }
}
const sub = (subareaSlug: string, percent: number, answered: number) => ({ areaSlug: 'calculo', areaName: 'Cálculo', subareaSlug, subareaName: `Sub ${subareaSlug}`, correct: 1, total: 10, answered, percent })

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user()
  const catalog = useCatalogStore(pinia)
  catalog.status = 'ready'
  catalog.modules = [{ id: 'calculo', name: 'Cálculo diferencial', type: 'especifico', officialQuestionCount: 24, description: '', available: true }]
  catalog.transversalAreas = [{ id: 'lectora', name: 'Comprensión lectora', kind: 'transversal', description: '', officialQuestionCount: 30, breakdown: [] }]
  vi.mocked(examService.listHistory).mockReset().mockResolvedValue({
    attempts: [
      row('open-1', { status: 'in_progress', submittedAt: null, rawScore: null, maxEvaluableScore: null, estimatedIndex: null }),
      row('full-1', { mode: 'full', selectedModuleSlugs: ['calculo'], estimatedIndex: 1040, submittedAt: 5, startedAt: 4 }),
      row('prac-1', { selectedModuleSlugs: ['lectora', 'calculo'], submittedAt: 3, startedAt: 2 }),
    ],
    nextCursor: null,
    metrics: {
      totalCompleted: 2, averageIndex: 1040, bestIndex: 1040, lastEnglishLevel: null, accuracyByArea: [],
      accuracyBySubarea: [sub('a', 10, 4), sub('b', 20, 5), sub('c', 30, 9), sub('d', 40, 6), sub('e', 5, 2)],
    },
  })
  vi.mocked(examService.discardAttempt).mockReset().mockResolvedValue({ ok: true, id: 'open-1' })
  vi.mocked(examService.startAttempt).mockReset().mockResolvedValue({ attempt: attempt({ id: 'new-1' }), warnings: [] })
  confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
})

afterEach(() => {
  unmountAll()
  confirmSpy.mockRestore()
  useExamStore(pinia).abandonAttempt()
})

const open = async () => { const v = await mountRoutes(pinia, { '/historial': HistoryView }, '/historial'); await flush(); return v }
const rowsText = (el: HTMLElement) => [...el.querySelectorAll('tbody tr')].map((r) => r.textContent?.replace(/\s+/g, ' ').trim() ?? '')

describe('history (Fase 4)', () => {
  it('shows the areas or modules of each attempt and a percent instead of the index for practices', async () => {
    const { el } = await open()
    const rows = rowsText(el)
    expect(rows[2]).toContain('Comprensión lectora, Cálculo diferencial')
    expect(rows[2]).toContain('25 %')
    expect(rows[2]).not.toContain('850')
    expect(rows[1]).toContain('1040')
    // Mobile cards carry the same column
    expect(el.querySelector('ul.md\\:hidden')?.textContent).toContain('Comprensión lectora, Cálculo diferencial')
  })

  it('discards an attempt in progress after confirming, also on this device', async () => {
    useExamStore(pinia).attempt = attempt({ id: 'open-1' })
    const { el } = await open()
    ;[...el.querySelectorAll('tbody button')].find((b) => b.textContent?.trim() === 'Descartar')!.dispatchEvent(new MouseEvent('click'))
    await flush()
    expect(confirmSpy).toHaveBeenCalled()
    expect(examService.discardAttempt).toHaveBeenCalledWith('open-1')
    expect(rowsText(el).some((r) => r.includes('En curso'))).toBe(false)
    expect(useExamStore(pinia).attempt).toBeNull()
  })

  it('does nothing when the discard is not confirmed', async () => {
    confirmSpy.mockReturnValue(false)
    const { el } = await open()
    ;[...el.querySelectorAll('tbody button')].find((b) => b.textContent?.trim() === 'Descartar')!.dispatchEvent(new MouseEvent('click'))
    await flush()
    expect(examService.discardAttempt).not.toHaveBeenCalled()
  })

  it('recommends the 3 weakest subareas with at least 5 answered and starts a practice of one', async () => {
    const { el, router } = await open()
    const items = [...el.querySelectorAll('[aria-labelledby="recomendado"] li')]
    expect(items.map((li) => li.querySelector('p')?.textContent)).toEqual(['Sub b', 'Sub c', 'Sub d'])
    ;(items[0]!.querySelector('button') as HTMLButtonElement).click()
    await flush()
    expect(vi.mocked(examService.startAttempt).mock.calls[0]![0]).toMatchObject({ mode: 'practica', moduleIds: ['calculo'], subareaSlugs: ['calculo/b'] })
    expect(router.currentRoute.value.path).toBe('/examen')
  })

  it('draws the progress chart in SVG with a text alternative', async () => {
    const { el } = await open()
    const svg = el.querySelector('[aria-labelledby="avance"] svg')!
    expect(svg.getAttribute('role')).toBe('img')
    expect(svg.getAttribute('aria-label')).toBe('Porcentaje de aciertos en 2 intentos terminados: del 25 % al 25 %.')
    expect(svg.querySelectorAll('circle')).toHaveLength(2)
  })
})
