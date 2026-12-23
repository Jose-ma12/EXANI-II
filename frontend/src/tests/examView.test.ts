import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, defineComponent, nextTick, type App } from 'vue'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter } from 'vue-router'

vi.mock('../services/examService', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../services/examService')>()
  return {
    ...actual,
    examService: { saveAnswersBatch: vi.fn().mockResolvedValue('ok'), submitAttempt: vi.fn(), reportQuestion: vi.fn() },
  }
})

const { default: ExamView } = await import('../views/ExamView.vue')
const { useExamStore } = await import('../stores/examStore')
const { useAuthStore } = await import('../stores/authStore')
const { attempt, user } = await import('./fixtures')

let app: App | null = null
let pinia: Pinia

/** Mounts the exam view with the given attempt and returns its root element. */
async function mountExam(overrides: Parameters<typeof attempt>[0] = {}) {
  const store = useExamStore(pinia)
  store.attempt = attempt(overrides)
  const empty = defineComponent({ render: () => null })
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: empty }, { path: '/examen', component: ExamView }, { path: '/resultados', component: empty }],
  })
  await router.push('/examen')
  await router.isReady()
  const el = document.createElement('div')
  document.body.appendChild(el)
  app = createApp({ template: '<RouterView />' })
  app.use(pinia).use(router)
  app.mount(el)
  await nextTick()
  return { el, store }
}

/** Text of the timer shown in the toolbar (formatted HH:MM:SS). */
function clock(el: HTMLElement) {
  return el.textContent?.match(/\d{2}:\d{2}:\d{2}|--:--:--/)?.[0]
}

beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user()
})

afterEach(() => {
  app?.unmount()
  app = null
  document.body.innerHTML = ''
  useExamStore(pinia).abandonAttempt()
  vi.useRealTimers()
})

describe('practice clock (A2)', () => {
  it('advances every second, freezes while paused and continues after resuming', async () => {
    const { el, store } = await mountExam({ startedAt: Date.now() })
    await vi.advanceTimersByTimeAsync(5_000)
    expect(clock(el)).toBe('00:00:05')

    store.pauseAttempt()
    await vi.advanceTimersByTimeAsync(60_000)
    expect(clock(el)).toBe('00:00:05')

    store.resumeAttempt()
    await vi.advanceTimersByTimeAsync(5_000)
    expect(clock(el)).toBe('00:00:10')
  })
})
