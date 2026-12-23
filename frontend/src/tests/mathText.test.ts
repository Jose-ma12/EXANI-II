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
