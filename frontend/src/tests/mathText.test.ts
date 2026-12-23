import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, type App } from 'vue'
import MathText from '../components/common/MathText.vue'

let app: App | null = null

/** Mounts MathText in a detached element and returns that element. */
function render(text: string) {
  const el = document.createElement('div')
  app = createApp({ render: () => h(MathText, { text }) })
  app.mount(el)
  return el
}

afterEach(() => {
  app?.unmount()
  app = null
})

describe('MathText sanitization', () => {
  it('shows HTML outside tables and SVG as plain text', () => {
    const el = render('<b>hola</b> <script>alert(1)</script>')
    expect(el.querySelector('b')).toBeNull()
    expect(el.querySelector('script')).toBeNull()
    expect(el.textContent).toContain('<b>hola</b>')
  })

  it('removes scripts, event handlers and links inside a table', () => {
    const el = render('<table><tr><td onclick="alert(1)">x<script>alert(2)</script><a href="https://evil.test">enlace</a>'
      + '<img src="https://evil.test/a.png" onerror="alert(3)"></td></tr></table>')
    expect(el.querySelector('table')).not.toBeNull()
    expect(el.querySelector('script, a, img')).toBeNull()
    expect(el.querySelector('[onclick], [onerror]')).toBeNull()
    expect(el.innerHTML).not.toContain('evil.test')
  })

  it('removes foreignObject, use and external references inside an SVG', () => {
    const el = render('<svg viewBox="0 0 10 10"><circle cx="5" cy="5" r="4" onload="alert(1)"/>'
      + '<foreignObject><div>x</div></foreignObject><use href="#a"/><image href="https://evil.test/x.png"/></svg>')
    expect(el.querySelector('svg circle')).not.toBeNull()
    expect(el.querySelector('foreignObject, use, image')).toBeNull()
    expect(el.querySelector('[onload], [href]')).toBeNull()
  })

  it('renders formulas with KaTeX and keeps the simple text formats', () => {
    const el = render('Si $x^2 = 4$ entonces **x** es *par*')
    expect(el.querySelector('.katex')).not.toBeNull()
    expect(el.querySelector('strong')?.textContent).toBe('x')
    expect(el.querySelector('em')?.textContent).toBe('par')
  })

  it('does not let a formula inject HTML', () => {
    const el = render('$\\text{<img src=x onerror=alert(1)>}$')
    expect(el.querySelector('img')).toBeNull()
    expect(el.querySelector('[onerror]')).toBeNull()
  })
})

describe('MathText blanks and underline (A1)', () => {
  it('shows a blank of eight underscores literally', () => {
    const el = render('I ________ in this city since 2019.')
    expect(el.querySelector('u')).toBeNull()
    expect(el.textContent).toBe('I ________ in this city since 2019.')
  })

  it('keeps __text__ underlined', () => {
    const el = render('Lee la palabra __subrayada__ con cuidado')
    expect(el.querySelector('u')?.textContent).toBe('subrayada')
  })

  it('does not underline the text between two blanks', () => {
    const el = render('She ________ to the store and ________ some milk.')
    expect(el.querySelector('u')).toBeNull()
    expect(el.textContent).toBe('She ________ to the store and ________ some milk.')
  })

  it('keeps a blank next to a formula literal', () => {
    const el = render('Si ___ = $x^2$, entonces ___')
    expect(el.querySelector('.katex')).not.toBeNull()
    expect(el.querySelector('u')).toBeNull()
    expect(el.textContent).toContain('Si ___ = ')
  })

  it('handles a blank and an underline in the same string', () => {
    const el = render('The word __quickly__ fills the blank: He ran ________.')
    const underlined = el.querySelectorAll('u')
    expect(underlined).toHaveLength(1)
    expect(underlined[0].textContent).toBe('quickly')
    expect(el.textContent).toContain('He ran ________.')
  })

  it('never turns a blank in the question bank into an underline', () => {
    type BankFile = {
      passages?: { text?: string }[]
      questions?: { prompt?: string; explanation?: string; options?: { text?: string; explanation?: string }[] }[]
    }
    const files = import.meta.glob<BankFile>('../../../backend/src/db/questions/*.json', { eager: true, import: 'default' })
    expect(Object.keys(files).length).toBeGreaterThan(0)
    const texts: string[] = []
    for (const data of Object.values(files)) {
      for (const p of data.passages ?? []) texts.push(p.text ?? '')
      for (const q of data.questions ?? []) {
        texts.push(q.prompt ?? '', q.explanation ?? '')
        for (const o of q.options ?? []) texts.push(o.text ?? '', o.explanation ?? '')
      }
    }
    const withBlanks = texts.filter((t) => /_{3,}/.test(t))
    expect(withBlanks.length).toBeGreaterThan(0)
    for (const t of withBlanks) {
      const el = render(t)
      expect(el.querySelector('u'), t).toBeNull()
      app?.unmount()
      app = null
    }
  })
})
