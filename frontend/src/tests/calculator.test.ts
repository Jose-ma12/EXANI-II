import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import CalculatorModal from '../components/exam/CalculatorModal.vue'

let app: App | null = null
let el: HTMLElement

const KEYS: Record<string, string> = { '*': '×', '/': '÷', '-': '−' }

function mount() {
  el = document.createElement('div')
  app = createApp({ render: () => h(CalculatorModal, { open: true }) })
  app.mount(el)
}

/** Presses the keys in order ("5", "+", "*", "√", "=", ".") and returns the display. */
async function press(...keys: string[]) {
  for (const key of keys) {
    const label = KEYS[key] ?? key
    const btn = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
    if (!btn) throw new Error(`No key ${key}`)
    btn.click()
    await nextTick()
  }
  return el.querySelector('.font-mono.text-3xl')?.textContent
}

afterEach(() => {
  app?.unmount()
  app = null
})

describe('calculator (B8)', () => {
  it('two operators in a row only change the operator', async () => {
    mount()
    expect(await press('5', '+', '*', '3', '=')).toBe('15')
  })

  it('rounds chained results', async () => {
    mount()
    expect(await press('0', '.', '1', '+', '0', '.', '2', '+')).toBe('0.3')
  })

  it('a square root is a new operand', async () => {
    mount()
    expect(await press('5', '+', '9', '√', '=')).toBe('8')
  })

  it('rounds the square root', async () => {
    mount()
    expect(await press('2', '√')).toBe('1.41421356237')
  })

  it('the point after an error starts at 0.', async () => {
    mount()
    expect(await press('4', '+/− Cambiar signo', '√')).toBe('Error')
    expect(await press('.')).toBe('0.')
    expect(await press('5', '+', '1', '=')).toBe('1.5')
  })

  it('a number typed after an operator still works as before', async () => {
    mount()
    expect(await press('1', '2', '-', '2', '=')).toBe('10')
    expect(await press('8', '/', '0', '=')).toBe('Error')
  })
})
