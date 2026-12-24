import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

vi.mock('../services/examService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/examService')>()
  return { ...actual, examService: { listHistory: vi.fn(() => new Promise(() => {})), getCatalog: vi.fn(() => new Promise(() => {})), saveAnswersBatch: vi.fn() } }
})
vi.mock('../services/profileService', () => ({ profileService: { updateProfile: vi.fn() } }))

const { profileService } = await import('../services/profileService')
const { default: ProfileView } = await import('../views/ProfileView.vue')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { useCatalogStore } = await import('../stores/catalogStore')
const { user } = await import('./fixtures')
const { flush, mountRoutes, unmountAll } = await import('./mountView')

let pinia: Pinia
const PREFERRED = ['biologia', 'quimica']

beforeEach(() => {
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
})

afterEach(() => unmountAll())

describe('preferred modules (B9)', () => {
  it('fill the setup when the account has nothing saved on this device', () => {
    const store = useExamStore(pinia)
    useAuthStore(pinia).user = user({ defaultModuleSlugs: PREFERRED })
    store.hydrateForCurrentUser()
    expect(store.setupDraft.moduleIds).toEqual(PREFERRED)
  })

  it('do not replace a configuration saved on this device', () => {
    useAuthStore(pinia).user = user()
    const store = useExamStore(pinia)
    store.updateSetupDraft({ moduleIds: ['derecho', 'historia'] })
    setActivePinia(createPinia())
    useAuthStore().user = user({ defaultModuleSlugs: PREFERRED })
    const reloaded = useExamStore()
    reloaded.hydrateForCurrentUser()
    expect(reloaded.setupDraft.moduleIds).toEqual(['derecho', 'historia'])
  })

  it('do not replace a selection made before logging in', () => {
    const store = useExamStore(pinia)
    store.updateSetupDraft({ moduleIds: ['derecho', 'historia'] })
    useAuthStore(pinia).user = user({ defaultModuleSlugs: PREFERRED })
    store.hydrateForCurrentUser()
    expect(store.setupDraft.moduleIds).toEqual(['derecho', 'historia'])
  })

  it('saving the profile with modules also updates the setup', async () => {
    useAuthStore(pinia).user = user({ defaultModuleSlugs: null })
    const catalog = useCatalogStore(pinia)
    catalog.status = 'ready'
    catalog.modules = ['calculo', 'fisica', 'biologia', 'quimica'].map((id) => ({ id, name: id, type: 'especifico', officialQuestionCount: 24, description: '', available: true }))
    vi.mocked(profileService.updateProfile).mockResolvedValueOnce({ user: user({ defaultModuleSlugs: PREFERRED }) })
    const { el } = await mountRoutes(pinia, { '/perfil': ProfileView }, '/perfil', ['/perfil'])
    await flush()
    for (const id of PREFERRED) {
      ;[...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === id)!.click()
      await flush()
    }
    await flush()
    el.querySelector('form')!.dispatchEvent(new Event('submit'))
    await flush()
    expect(useExamStore(pinia).setupDraft.moduleIds).toEqual(PREFERRED)
  })
})
