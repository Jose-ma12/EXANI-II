import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import type { AttemptResult } from '../types/exam'

vi.mock('../services/examService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/examService')>()
  return {
    ...actual,
    examService: {
      startAttempt: vi.fn(), startRetryAttempt: vi.fn(), getAttempt: vi.fn(), saveAnswersBatch: vi.fn().mockResolvedValue('ok'),
      getCatalog: vi.fn(() => new Promise(() => {})),
      listHistory: vi.fn(),
    },
  }
})
vi.mock('../services/classService', () => ({
  classService: { classrooms: vi.fn(), assignments: vi.fn(), feedback: vi.fn() },
}))

const { examService } = await import('../services/examService')
const { classService } = await import('../services/classService')
const { default: SetupView } = await import('../views/SetupView.vue')
const { default: MyClassView } = await import('../views/MyClassView.vue')
const { default: ResultsView } = await import('../views/ResultsView.vue')
const { default: HistoryView } = await import('../views/HistoryView.vue')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { useCatalogStore } = await import('../stores/catalogStore')
const { attempt, question, user } = await import('./fixtures')
const { button, flush, mountRoutes, unmountAll } = await import('./mountView')

const startAttempt = vi.mocked(examService.startAttempt)
const startRetry = vi.mocked(examService.startRetryAttempt)
const getAttempt = vi.mocked(examService.getAttempt)
let pinia: Pinia
let confirmSpy: ReturnType<typeof vi.spyOn>

const pastResult = {
  attemptId: 'old-1', finishedAt: 1, mode: 'practica', totalCorrect: 0, totalQuestions: 1, totalEvaluable: 1, globalPercent: 0,
  estimatedScore: 700, areaScores: [], englishDiagnostic: null, englishLevel: null,
  questions: [{ question: question('q1'), selected: 'B', correctOption: 'A', isCorrect: false, explanations: { A: '', B: '', C: '' } }],
} as AttemptResult

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user()
  const catalog = useCatalogStore(pinia)
  catalog.status = 'ready'
  catalog.modules = [
    { id: 'calculo', name: 'Cálculo', type: 'especifico', officialQuestionCount: 24, description: '', available: true },
    { id: 'fisica', name: 'Física', type: 'especifico', officialQuestionCount: 24, description: '', available: true },
  ]
  startAttempt.mockReset().mockResolvedValue({ attempt: attempt({ id: 'new-1' }), warnings: [] })
  startRetry.mockReset().mockResolvedValue({ attempt: attempt({ id: 'retry-1' }), warnings: [] })
  getAttempt.mockReset().mockResolvedValue({ attempt: attempt({ id: 'old-1', status: 'finished' }), report: pastResult })
  vi.mocked(examService.listHistory).mockResolvedValue({
    attempts: [{ id: 'old-1', folio: 'F', mode: 'practice', status: 'completed', selectedModuleSlugs: [], includeEnglish: false, startedAt: 1, expiresAt: null, submittedAt: 2, rawScore: 0, maxEvaluableScore: 1, estimatedIndex: 700, englishScore: null, englishTotal: null, englishLevel: null }],
    nextCursor: null,
  } as never)
  vi.mocked(classService.classrooms).mockResolvedValue({ items: [] })
  vi.mocked(classService.feedback).mockResolvedValue({ items: [] })
  vi.mocked(classService.assignments).mockResolvedValue({
    items: [{ id: 'as-1', title: 'Tarea', description: '', dueDate: null, classroomName: 'Grupo', status: 'pendiente', config: { mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false } }],
  } as never)
  confirmSpy = vi.spyOn(window, 'confirm')
})

afterEach(() => {
  unmountAll()
  confirmSpy.mockRestore()
  useExamStore(pinia).abandonAttempt()
})

/** An exam in progress on this device, at question 2. */
function activeExam() {
  const store = useExamStore(pinia)
  store.attempt = attempt({ id: 'act-1', currentIndex: 1 })
  return store
}

const cases: { name: string; open: () => Promise<{ el: HTMLElement }>; act: (el: HTMLElement) => void; api: () => ReturnType<typeof vi.fn> }[] = [
  {
    name: 'Comenzar (configuración)',
    open: () => mountRoutes(pinia, { '/': SetupView }, '/'),
    act: (el) => button(el, 'Iniciar simulacro').click(),
    api: () => startAttempt,
  },
  {
    name: 'Iniciar práctica (mi clase)',
    open: () => mountRoutes(pinia, { '/mi-clase': MyClassView }, '/mi-clase', ['/mi-clase']),
    act: (el) => button(el, 'Iniciar práctica').click(),
    api: () => startAttempt,
  },
  {
    name: 'Repetir falladas (resultados)',
    open: () => mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados/old-1'),
    act: (el) => button(el, 'Repetir solo falladas').click(),
    api: () => startRetry,
  },
  {
    name: 'Reintentar incorrectas (historial)',
    open: () => mountRoutes(pinia, { '/historial': HistoryView }, '/historial'),
    act: (el) => [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Reintentar incorrectas')!.click(),
    api: () => startRetry,
  },
]

describe('confirm before replacing the exam in progress (B5)', () => {
  for (const c of cases) {
    it(`${c.name}: cancelling keeps the exam and calls no API`, async () => {
      const store = activeExam()
      const draft = JSON.stringify(store.setupDraft)
      confirmSpy.mockReturnValue(false)
      const { el } = await c.open()
      await flush()
      c.act(el)
      await flush()
      expect(confirmSpy).toHaveBeenCalledTimes(1)
      expect(c.api()).not.toHaveBeenCalled()
      expect(store.attempt?.id).toBe('act-1')
      expect(store.attempt?.currentIndex).toBe(1)
      expect(JSON.stringify(store.setupDraft)).toBe(draft)
    })

    it(`${c.name}: accepting starts the new one`, async () => {
      activeExam()
      confirmSpy.mockReturnValue(true)
      const { el } = await c.open()
      await flush()
      c.act(el)
      await flush()
      expect(c.api()).toHaveBeenCalledTimes(1)
    })

    it(`${c.name}: without an exam in progress it does not ask`, async () => {
      const { el } = await c.open()
      await flush()
      c.act(el)
      await flush()
      expect(confirmSpy).not.toHaveBeenCalled()
      expect(c.api()).toHaveBeenCalledTimes(1)
    })
  }

  it('with simulated access it asks on the setup screen, before going to /acceso', async () => {
    const store = activeExam()
    store.updateSetupDraft({ simulateAccess: true })
    confirmSpy.mockReturnValue(false)
    const { el, router } = await mountRoutes(pinia, { '/': SetupView }, '/')
    button(el, 'Iniciar simulacro').click()
    await flush()
    expect(confirmSpy).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/')
  })
})
