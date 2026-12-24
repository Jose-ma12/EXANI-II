import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, ref, type App } from 'vue'
import QuestionNavigator from '../components/exam/QuestionNavigator.vue'

let app: App | null = null
afterEach(() => { app?.unmount(); app = null })

// 12 questions of lectora followed by 3 of física
const areas = [...Array.from({ length: 12 }, () => ({ areaId: 'lectora', areaName: 'Lectora' })), ...Array.from({ length: 3 }, () => ({ areaId: 'fisica', areaName: 'Física' }))]
const ids = areas.map((_, i) => `q${i + 1}`)

function mount(currentIndex: number, answers: Record<string, string | null> = {}) {
  const el = document.createElement('div')
  const current = ref(currentIndex)
  const went: number[] = []
  app = createApp({
    render: () => h(QuestionNavigator, {
      total: ids.length, currentIndex: current.value, answers, flagged: {}, questionIds: ids, questionAreas: areas,
      onGo: (i: number) => { went.push(i); current.value = i },
    }),
  })
  app.mount(el)
  return { el, went, current }
}
const numbers = (el: HTMLElement) => [...el.querySelectorAll('button[aria-label^="Ir a pregunta"]')].map((b) => b.textContent?.trim())

describe('question navigator by area (Fase 4)', () => {
  it('shows each area with answered/total and pages of 10 inside the area', async () => {
    const { el } = mount(0, { q1: 'A', q2: 'B', q13: 'C' })
    const tabs = [...el.querySelectorAll('[aria-label="Áreas del examen"] button')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim())
    expect(tabs).toEqual(['Lectora 2/12', 'Física 1/3'])
    expect(numbers(el)).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9', '10'])
    ;(el.querySelector('[aria-label="Página siguiente"]') as HTMLButtonElement).click()
    await nextTick()
    // The second page of the area holds only its last two questions, with their global numbers
    expect(numbers(el)).toEqual(['11', '12'])
  })

  it('choosing an area goes to its first question, keeping global numbers', async () => {
    const { el, went } = mount(0)
    ;([...el.querySelectorAll('[aria-label="Áreas del examen"] button')][1] as HTMLButtonElement).click()
    await nextTick()
    expect(went).toEqual([12])
    expect(numbers(el)).toEqual(['13', '14', '15'])
  })

  it('follows the current question when it moves to another area', async () => {
    const { el, current } = mount(11)
    expect(numbers(el)).toEqual(['11', '12'])
    current.value = 12
    await nextTick()
    expect(numbers(el)).toEqual(['13', '14', '15'])
  })
})

describe('page buttons on narrow screens (Fase 4)', () => {
  it('keeps next and last outside the scrolling strip of numbers', () => {
    const { el } = mount(0)
    const strip = el.querySelector('[data-testid="question-strip"]')!
    expect(strip.className).toContain('overflow-x-auto')
    for (const label of ['Primera página del área', 'Página anterior', 'Página siguiente', 'Última página del área']) {
      const btn = el.querySelector(`[aria-label="${label}"]`)!
      expect(strip.contains(btn)).toBe(false)
      expect(btn.className).toContain('nav-btn')
    }
    expect(strip.querySelectorAll('button[aria-label^="Ir a pregunta"]')).toHaveLength(10)
  })
})
