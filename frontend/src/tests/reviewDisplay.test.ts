import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, type App, type Component } from 'vue'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

vi.mock('../services/examService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/examService')>()
  return { ...actual, examService: { getAttempt: vi.fn(), saveAnswersBatch: vi.fn().mockResolvedValue('ok'), startRetryAttempt: vi.fn() } }
})

const { default: FloatingStimulusModal } = await import('../components/exam/FloatingStimulusModal.vue')
const { default: AttemptReviewModal } = await import('../components/teacher/AttemptReviewModal.vue')
const { default: ResultsView } = await import('../views/ResultsView.vue')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { attempt, question, user } = await import('./fixtures')
const { mountRoutes, unmountAll } = await import('./mountView')

const READING = { ...question('q1', 'comprension-lectora'), passageId: 'p1', passageTitle: 'El faro', passageText: 'Había una vez un faro **solitario**.', imageUrl: '/uploads/faro.png' }

function scored(q: typeof READING, selected: 'A' | 'B' | 'C' | null = 'B') {
  return { question: q, selected, correctOption: 'A' as const, isCorrect: selected === 'A', explanations: { A: 'Porque sí.', B: 'No.', C: 'Tampoco.' } }
}

function report(questions: ReturnType<typeof scored>[]) {
  return {
    attemptId: 'att-1', finishedAt: Date.now(), mode: 'practica' as const, totalCorrect: 0, totalQuestions: questions.length,
    totalEvaluable: questions.length, globalPercent: 0, estimatedScore: 700, areaScores: [], englishDiagnostic: null, englishLevel: null, questions,
  }
}

let app: App | null = null
let pinia: Pinia

function mount(component: Component, props: Record<string, unknown>) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  app = createApp({ render: () => h(component, props) })
  app.use(pinia)
  app.mount(el)
  return el
}

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user()
})

afterEach(() => {
  app?.unmount()
  app = null
  unmountAll()
})

describe('reading and image in the reviews (B1)', () => {
  it('the enlarged exam view shows the image with the question', async () => {
    const el = mount(FloatingStimulusModal, { open: true, question: READING, selected: null, allowSelect: true, mode: 'stimulus' })
    await nextTick()
    expect(el.querySelector('img')?.getAttribute('src')).toBe('/uploads/faro.png')
    expect(el.textContent).toContain('Había una vez un faro')
  })

  it('the enlarged view of the options alone does not show the image', async () => {
    const el = mount(FloatingStimulusModal, { open: true, question: READING, selected: null, allowSelect: true, mode: 'options' })
    await nextTick()
    expect(el.querySelector('img')).toBeNull()
  })

  it('the teacher review shows the full reading and the image', async () => {
    const el = mount(AttemptReviewModal, { studentName: 'Ana', attempt: { mode: 'practice', submittedAt: null }, report: report([scored(READING)]) })
    await nextTick()
    const details = el.querySelector('details')!
    expect(details.querySelector('summary')?.textContent).toContain('El faro')
    expect(details.textContent).toContain('Había una vez un faro')
    expect(details.querySelector('strong')?.textContent).toBe('solitario')
    expect(el.querySelector('img')?.getAttribute('src')).toBe('/uploads/faro.png')
  })

  it('the results page shows the full reading and the image', async () => {
    const store = useExamStore(pinia)
    store.attempt = attempt({ status: 'finished', questions: [READING] })
    store.lastResult = report([scored(READING)])
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    // The review is folded by area (Fase 4): open it first
    ;(el.querySelector('section h3 button[aria-expanded]') as HTMLButtonElement).click()
    await nextTick()
    const details = el.querySelector('details')!
    expect(details.querySelector('summary')?.textContent).toContain('El faro')
    expect(details.textContent).toContain('Había una vez un faro')
    expect(el.querySelector('article img')?.getAttribute('src')).toBe('/uploads/faro.png')
  })
})

describe('numbering with filters (B2)', () => {
  const qs = [question('q1'), question('q2'), question('q3')] as unknown as typeof READING[]

  it('the results page keeps the original number of each question', async () => {
    const store = useExamStore(pinia)
    store.attempt = attempt({ status: 'finished' })
    store.lastResult = report([scored(qs[0], 'A'), scored(qs[1], 'A'), scored(qs[2], 'B')])
    const { el } = await mountRoutes(pinia, { '/resultados/:id?': ResultsView }, '/resultados')
    ;[...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Incorrectas')!.click()
    await nextTick()
    const titles = [...el.querySelectorAll('article')].map((a) => a.textContent)
    expect(titles).toHaveLength(1)
    expect(titles[0]).toContain('Reactivo 3')
  })

  it('the teacher review keeps the original number of each question', async () => {
    const el = mount(AttemptReviewModal, { studentName: 'Ana', attempt: { mode: 'practice', submittedAt: null }, report: report([scored(qs[0], 'A'), scored(qs[1], 'A'), scored(qs[2], 'B')]) })
    await nextTick()
    const toggle = el.querySelector('input[type="checkbox"]') as HTMLInputElement
    toggle.checked = true
    toggle.dispatchEvent(new Event('change'))
    await nextTick()
    const items = [...el.querySelectorAll('ol > li')]
    expect(items).toHaveLength(1)
    expect(items[0].textContent).toContain('#3')
  })
})
