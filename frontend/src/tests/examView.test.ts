import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, nextTick, type App } from 'vue'
import { createPinia, setActivePinia, type Pinia } from 'pinia'
import { createMemoryHistory, createRouter, RouterView } from 'vue-router'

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
  const empty = { render: () => null }
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: empty }, { path: '/examen', component: ExamView }, { path: '/resultados', component: empty }],
  })
  await router.push('/examen')
  await router.isReady()
  const el = document.createElement('div')
  document.body.appendChild(el)
  app = createApp(RouterView)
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

function press(key: string, init: KeyboardEventInit = {}) {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
  window.dispatchEvent(event)
  return event
}

describe('keyboard shortcuts (A3)', () => {
  it('answers, flags and moves with plain keys', async () => {
    const { store } = await mountExam()
    expect(press('b').defaultPrevented).toBe(true)
    expect(store.attempt?.answers.q1).toBe('B')
    press('r')
    expect(store.attempt?.flagged.q1).toBe(true)
    press('ArrowRight')
    expect(store.attempt?.currentIndex).toBe(1)
    press('ArrowLeft')
    expect(store.attempt?.currentIndex).toBe(0)
  })

  it('leaves Ctrl, Cmd and Alt combinations to the browser', async () => {
    const { store } = await mountExam()
    for (const init of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }]) {
      for (const key of ['c', 'a', 'r', 'b']) {
        expect(press(key, init).defaultPrevented).toBe(false)
      }
    }
    expect(store.attempt?.answers.q1).toBeNull()
    expect(store.attempt?.flagged.q1).toBe(false)
  })

  it('ignores a held key, so the flag does not toggle back and forth', async () => {
    const { store } = await mountExam()
    press('r')
    press('r', { repeat: true })
    expect(store.attempt?.flagged.q1).toBe(true)
  })

  it('does nothing while the report dialog is open', async () => {
    const { el, store } = await mountExam()
    const reportButton = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Reportar reactivo')!
    reportButton.click()
    await nextTick()
    press('a')
    press('r')
    press('ArrowRight')
    expect(store.attempt?.answers.q1).toBeNull()
    expect(store.attempt?.flagged.q1).toBe(false)
    expect(store.attempt?.currentIndex).toBe(0)
  })
})

describe('timer with the device clock out of sync (A6)', () => {
  for (const skew of [5 * 3_600_000, -5 * 3_600_000]) {
    it(`shows the server's remaining time (device ${skew > 0 ? 'ahead' : 'behind'} by 5 h)`, async () => {
      const serverNow = Date.now() - skew
      const simulacro = { ...attempt().config, mode: 'simulacro' as const, durationMinutes: 270, pauseAllowed: false }
      const { el, store } = await mountExam({ config: simulacro, startedAt: serverNow, expiresAt: serverNow + 270 * 60_000, clockOffsetMs: -skew })
      await vi.advanceTimersByTimeAsync(1_000)
      expect(clock(el)).toBe('04:29:59')
      expect(store.attempt?.status).toBe('active')
    })
  }
})

describe('unsent answers notice (Fase 4)', () => {
  const notices = (el: HTMLElement) => [el.querySelector('[data-testid="unsynced-notice"]'), el.querySelector('[data-testid="unsynced-notice-mobile"]')]

  it('appears when a save fails, without moving the question, and goes away after syncing', async () => {
    const { examService } = await import('../services/examService')
    const { el, store } = await mountExam()
    const mobileLine = el.querySelector('[data-testid="unsynced-notice-mobile"]')!
    expect(mobileLine.textContent?.trim()).toBe('')
    expect(el.textContent).toContain('Si detectas un error en el reactivo, repórtalo.')

    vi.mocked(examService.saveAnswersBatch).mockResolvedValueOnce('failed')
    store.selectAnswer('q1', 'A')
    await store.flushAnswers()
    await nextTick()
    const [desktop, mobile] = notices(el)
    expect(desktop?.textContent).toContain('error del servidor')
    expect(mobile?.textContent?.trim()).toBe('Error del servidor · respuestas guardadas aquí')
    expect(mobile?.getAttribute('title')).toContain('error del servidor')
    // Same element and fixed height on small screens; on wider screens it replaces the hint on the same line
    expect(mobile).toBe(mobileLine)
    expect(mobile?.className).toContain('h-4')
    expect(el.textContent).not.toContain('Si detectas un error en el reactivo, repórtalo.')

    await store.flushAnswers()
    await nextTick()
    expect(notices(el)[0]).toBeNull()
    expect(mobileLine.textContent?.trim()).toBe('')
  })

  it('says it is offline and sends the answers when the connection returns', async () => {
    const { examService } = await import('../services/examService')
    const batch = vi.mocked(examService.saveAnswersBatch)
    const { el, store } = await mountExam()
    store.selectAnswer('q1', 'B')
    window.dispatchEvent(new Event('offline'))
    await nextTick()
    expect(notices(el)[0]?.textContent).toContain('Sin conexión')
    batch.mockClear()
    window.dispatchEvent(new Event('online'))
    await vi.advanceTimersByTimeAsync(0)
    expect(batch).toHaveBeenCalledWith('att-1', [{ questionId: 'q1', selectedOption: 'B' }], {})
    expect(notices(el)[0]).toBeNull()
  })
})
