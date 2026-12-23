import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

vi.mock('../services/examService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/examService')>()
  return { ...actual, examService: { startAttempt: vi.fn(), saveAnswersBatch: vi.fn().mockResolvedValue('ok'), getCatalog: vi.fn(() => new Promise(() => {})) } }
})

const { examService } = await import('../services/examService')
const { validateModuleSelection } = await import('../data/catalog')
const { default: SetupView } = await import('../views/SetupView.vue')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { useCatalogStore } = await import('../stores/catalogStore')
const { attempt, user } = await import('./fixtures')
const { button, flush, mountRoutes, unmountAll } = await import('./mountView')

const startAttempt = vi.mocked(examService.startAttempt)
let pinia: Pinia

const area = (id: string, name: string, kind: 'transversal' | 'diagnostico' = 'transversal') => ({ id, name, kind, description: '', officialQuestionCount: 30, breakdown: [] })
const mod = (id: string, type: 'especifico' | 'general' = 'especifico') => ({ id, name: id, type, officialQuestionCount: 24, description: '', available: true })
const MODULES = [mod('calculo'), mod('fisica'), mod('premedicina'), mod('ciencias-experimentales', 'general'), mod('ciencias-sociales', 'general')]

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user()
  const catalog = useCatalogStore(pinia)
  catalog.status = 'ready'
  catalog.transversalAreas = [area('lectora', 'Comprensión lectora'), area('redaccion', 'Redacción indirecta'), area('matematica', 'Pensamiento matemático')]
  catalog.englishArea = area('ingles', 'Inglés', 'diagnostico')
  catalog.modules = MODULES
  catalog.subareas = { lectora: [{ slug: 'estudio', label: 'Ámbito de estudio' }, { slug: 'literario', label: 'Ámbito literario' }, { slug: 'social', label: 'Ámbito social' }], calculo: [{ slug: 'diferencial', label: 'Cálculo diferencial' }, { slug: 'integral', label: 'Cálculo integral' }] }
  startAttempt.mockReset().mockResolvedValue({ attempt: attempt(), warnings: [] })
})

afterEach(() => unmountAll())

describe('selection rules by mode (Fase 1)', () => {
  it('a practice takes one or more areas without pairing rules', () => {
    for (const ids of [['lectora'], ['matematica'], ['calculo'], ['ingles'], ['lectora', 'calculo', 'ingles'], ['premedicina', 'fisica'], ['ciencias-sociales']]) {
      expect(validateModuleSelection(ids, MODULES, 'practica').ok, ids.join('+')).toBe(true)
    }
    expect(validateModuleSelection([], MODULES, 'practica').ok).toBe(false)
  })

  it('the simulacro still rejects invalid combinations', () => {
    for (const ids of [['calculo'], ['premedicina', 'fisica'], ['ciencias-sociales'], ['ciencias-sociales', 'calculo'], ['calculo', 'fisica', 'premedicina']]) {
      expect(validateModuleSelection(ids, MODULES, 'simulacro').ok, ids.join('+')).toBe(false)
    }
    expect(validateModuleSelection(['calculo', 'fisica'], MODULES).ok).toBe(true)
  })
})

describe('setup screen in practice mode (Fase 1)', () => {
  async function practice() {
    const store = useExamStore(pinia)
    store.updateSetupDraft({ mode: 'practica', moduleIds: [], includeEnglish: true })
    const view = await mountRoutes(pinia, { '/': SetupView }, '/')
    return { ...view, store }
  }
  const check = (el: HTMLElement, name: string) => {
    const box = [...el.querySelectorAll('label')].find((l) => l.textContent?.includes(name))!.querySelector('input') as HTMLInputElement
    box.click()
  }

  it('shows the transversal areas, English and every module, without profiles or the English switch', async () => {
    const { el } = await practice()
    expect(el.textContent).toContain('Configura tu práctica')
    for (const name of ['Comprensión lectora', 'Redacción indirecta', 'Pensamiento matemático', 'Inglés', 'calculo', 'premedicina']) expect(el.textContent).toContain(name)
    expect(el.textContent).not.toContain('Perfil rápido')
    expect(el.textContent).not.toContain('Incluir Inglés diagnóstico')
    expect([...el.querySelectorAll('input[type="checkbox"]')].some((i) => (i as HTMLInputElement).disabled)).toBe(false)
  })

  it('starts a practice of only Comprensión lectora, sending includeEnglish false', async () => {
    const { el, router } = await practice()
    check(el, 'Comprensión lectora')
    await flush()
    button(el, 'Iniciar práctica').click()
    await flush()
    expect(startAttempt).toHaveBeenCalledTimes(1)
    expect(startAttempt.mock.calls[0][0]).toMatchObject({ mode: 'practica', moduleIds: ['lectora'], includeEnglish: false })
    expect(router.currentRoute.value.path).toBe('/examen')
  })

  it('accepts only English, only one module or a mix', async () => {
    const { el, store } = await practice()
    for (const name of ['Inglés', 'calculo', 'Pensamiento matemático']) check(el, name)
    await flush()
    expect(store.setupDraft.moduleIds).toEqual(['ingles', 'calculo', 'matematica'])
    button(el, 'Iniciar práctica').click()
    await flush()
    expect(startAttempt).toHaveBeenCalledTimes(1)
  })

  it('switching to the simulacro drops the transversal areas and English', async () => {
    const { el, store } = await practice()
    for (const name of ['Comprensión lectora', 'Inglés', 'calculo']) check(el, name)
    await flush()
    ;[...el.querySelectorAll('button')].find((b) => b.textContent?.trim().startsWith('Simulacro'))!.click()
    await flush()
    expect(store.setupDraft.moduleIds).toEqual(['calculo'])
    expect(el.textContent).toContain('Perfil rápido')
    expect(el.textContent).toContain('Iniciar simulacro')
  })
})

describe('subareas and question count (Fase 2)', () => {
  async function practiceWith(ids: string[]) {
    const store = useExamStore(pinia)
    store.updateSetupDraft({ mode: 'practica', moduleIds: ids })
    const view = await mountRoutes(pinia, { '/': SetupView }, '/')
    return { ...view, store }
  }
  const box = (el: HTMLElement, name: string) => [...el.querySelectorAll('fieldset label')].find((l) => l.textContent?.trim() === name)!.querySelector('input') as HTMLInputElement

  it('every subarea is on by default; unchecking one sends only the rest of that area', async () => {
    const { el } = await practiceWith(['lectora', 'calculo'])
    expect(box(el, 'Ámbito literario').checked).toBe(true)
    box(el, 'Ámbito literario').click()
    await flush()
    button(el, 'Iniciar práctica').click()
    await flush()
    expect(startAttempt.mock.calls[0][0].subareaSlugs).toEqual(['lectora/estudio', 'lectora/social'])
  })

  it('the last subarea of an area cannot be unchecked', async () => {
    const { el, store } = await practiceWith(['calculo'])
    box(el, 'Cálculo diferencial').click()
    await flush()
    box(el, 'Cálculo integral').click()
    await flush()
    expect(box(el, 'Cálculo integral').checked).toBe(true)
    expect(store.setupDraft.subareaSlugs).toEqual(['calculo/integral'])
  })

  it('chooses 10, 20 or all the questions', async () => {
    const { el, store } = await practiceWith(['calculo'])
    button(el, '10').click()
    await flush()
    expect(store.setupDraft.questionLimit).toBe(10)
    button(el, 'Todas').click()
    await flush()
    expect(store.setupDraft.questionLimit).toBeNull()
    button(el, '20').click()
    await flush()
    button(el, 'Iniciar práctica').click()
    await flush()
    expect(startAttempt.mock.calls[0][0].questionLimit).toBe(20)
  })
})

describe('setup screen of the simulacro (Fase 3)', () => {
  const ALL = ['aritmetica', 'calculo', 'fisica', 'prob-estadistica', 'quimica', 'biologia', 'salud', 'premedicina', 'derecho', 'filosofia', 'historia', 'literatura', 'psicologia', 'administracion', 'economia', 'mate-financieras']
  async function simulacro(ids: string[]) {
    const catalog = useCatalogStore(pinia)
    catalog.modules = [...ALL.map((id) => mod(id)), mod('ciencias-experimentales', 'general'), mod('ciencias-sociales', 'general')]
    const store = useExamStore(pinia)
    store.updateSetupDraft({ mode: 'simulacro', moduleIds: ids })
    const view = await mountRoutes(pinia, { '/': SetupView }, '/')
    return { ...view, store }
  }
  const pick = async (el: HTMLElement, id: string) => {
    const label = [...el.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent?.trim() === id)!
    ;(label.querySelector('input') as HTMLInputElement).click()
    await flush()
  }
  const status = (el: HTMLElement) => el.querySelector('[role="status"]')!.textContent ?? ''

  it('groups the modules under the five headings and never disables a card', async () => {
    const { el } = await simulacro(['calculo', 'fisica'])
    for (const title of ['Exactas', 'Salud y biológicas', 'Sociales y humanidades', 'Económico-administrativas', 'Generales']) expect(el.textContent).toContain(title)
    expect([...el.querySelectorAll('input[type="checkbox"]')].some((i) => (i as HTMLInputElement).disabled)).toBe(false)
  })

  it('a third specific replaces the oldest one and says so', async () => {
    const { el, store } = await simulacro(['calculo', 'fisica'])
    await pick(el, 'quimica')
    expect(store.setupDraft.moduleIds).toEqual(['fisica', 'quimica'])
    expect(status(el)).toContain('quimica reemplazó a calculo')
  })

  it('Premedicina replaces everything; a specific then drops Premedicina', async () => {
    const { el, store } = await simulacro(['calculo', 'fisica'])
    await pick(el, 'premedicina')
    expect(store.setupDraft.moduleIds).toEqual(['premedicina'])
    expect(status(el)).toContain('Premedicina se presenta sola')
    await pick(el, 'biologia')
    expect(store.setupDraft.moduleIds).toEqual(['biologia'])
    expect(status(el)).toContain('premedicina no se combina')
  })

  it('a general marks the pair; a specific drops the pair; unchecking a general drops both', async () => {
    const { el, store } = await simulacro(['calculo'])
    await pick(el, 'ciencias-sociales')
    expect(store.setupDraft.moduleIds).toEqual(['ciencias-experimentales', 'ciencias-sociales'])
    expect(status(el)).toContain('generales van juntos')
    await pick(el, 'ciencias-experimentales')
    expect(store.setupDraft.moduleIds).toEqual([])
    await pick(el, 'ciencias-experimentales')
    await pick(el, 'derecho')
    expect(store.setupDraft.moduleIds).toEqual(['derecho'])
  })

  it('has a bottom bar with the summary and the start button for small screens', async () => {
    const { el } = await simulacro(['calculo', 'fisica'])
    const bar = [...el.querySelectorAll('.fixed')].find((d) => d.classList.contains('bottom-0') && d.classList.contains('lg:hidden'))!
    expect(bar.textContent).toContain('calculo + fisica')
    expect([...bar.querySelectorAll('button')].map((b) => b.textContent?.trim())).toContain('Iniciar simulacro')
  })
})
