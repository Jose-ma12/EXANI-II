import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

vi.mock('../services/examService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/examService')>()
  return {
    ...actual,
    examService: { startAttempt: vi.fn(), saveAnswersBatch: vi.fn().mockResolvedValue('ok'), getCatalog: vi.fn(() => new Promise(() => {})) },
  }
})

const { examService } = await import('../services/examService')
const { default: SetupView } = await import('../views/SetupView.vue')
const { default: AccessView } = await import('../views/AccessView.vue')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { useCatalogStore } = await import('../stores/catalogStore')
const { attempt, httpError, user } = await import('./fixtures')
const { button, flush, input, mountRoutes, unmountAll } = await import('./mountView')

const startAttempt = vi.mocked(examService.startAttempt)
let pinia: Pinia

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
  startAttempt.mockReset().mockResolvedValue({ attempt: attempt({ config: { ...attempt().config, mode: 'simulacro' } }), warnings: ['Aviso de prueba'] })
})

afterEach(() => {
  unmountAll()
  useExamStore(pinia).abandonAttempt()
})

/** Goes through the access screens up to the instructions dialog. */
async function reachInstructions(el: HTMLElement) {
  input(el, 'input[autocomplete="username"]', 'EXA-1')
  input(el, 'input[type="password"]', 'secreto')
  button(el, 'Continuar').click()
  await flush()
  const accept = el.querySelector('input[type="checkbox"]') as HTMLInputElement
  accept.checked = true
  accept.dispatchEvent(new Event('change'))
  button(el, 'Confirmar datos').click()
  await flush()
  button(el, 'Iniciar sesión').click()
  await flush()
  button(el, 'Entendido, continuar').click()
  await flush()
}

describe('simulated access (A4)', () => {
  it('does not create the attempt when leaving the setup screen', async () => {
    useExamStore(pinia).updateSetupDraft({ simulateAccess: true })
    const { el, router } = await mountRoutes(pinia, { '/': SetupView }, '/')
    button(el, 'Iniciar simulacro').click()
    await flush()
    expect(router.currentRoute.value.path).toBe('/acceso')
    expect(startAttempt).not.toHaveBeenCalled()
  })

  it('creates the attempt once, when the instructions are closed', async () => {
    useExamStore(pinia).updateSetupDraft({ simulateAccess: true })
    const { el, router } = await mountRoutes(pinia, { '/acceso': AccessView }, '/acceso')
    await reachInstructions(el)
    expect(startAttempt).not.toHaveBeenCalled()

    const begin = button(el, 'Comenzar examen')
    begin.click()
    begin.click()
    await flush()
    expect(startAttempt).toHaveBeenCalledTimes(1)
    expect(startAttempt.mock.calls[0][1]).toMatchObject({ folio: 'EXA-1' })
    expect(router.currentRoute.value.path).toBe('/examen')
    expect(useExamStore(pinia).warnings).toEqual(['Aviso de prueba'])
  })

  it('shows the error and lets the student retry', async () => {
    useExamStore(pinia).updateSetupDraft({ simulateAccess: true })
    startAttempt.mockRejectedValueOnce(httpError(503, 'Servidor ocupado'))
    const { el, router } = await mountRoutes(pinia, { '/acceso': AccessView }, '/acceso')
    await reachInstructions(el)
    button(el, 'Comenzar examen').click()
    await flush()
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('Servidor ocupado')
    expect(router.currentRoute.value.path).toBe('/acceso')

    button(el, 'Reintentar').click()
    await flush()
    expect(startAttempt).toHaveBeenCalledTimes(2)
    expect(router.currentRoute.value.path).toBe('/examen')
  })

  it('opening the access screen does not create an attempt', async () => {
    useExamStore(pinia).updateSetupDraft({ simulateAccess: true })
    await mountRoutes(pinia, { '/acceso': AccessView }, '/acceso')
    await flush()
    expect(startAttempt).not.toHaveBeenCalled()
  })

  it('without simulated access the attempt is still created from the setup screen', async () => {
    const { el, router } = await mountRoutes(pinia, { '/': SetupView }, '/')
    button(el, 'Iniciar simulacro').click()
    await flush()
    expect(startAttempt).toHaveBeenCalledTimes(1)
    expect(router.currentRoute.value.path).toBe('/examen')
  })
})
