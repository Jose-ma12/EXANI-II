import { createApp, defineComponent, nextTick, type App, type Component } from 'vue'
import type { Pinia } from 'pinia'
import { createMemoryHistory, createRouter, type RouteRecordRaw } from 'vue-router'

const empty = defineComponent({ render: () => null })

let mounted: App | null = null

/** Mounts `views` (path -> component; other paths render nothing) on a memory router at `start`. */
export async function mountRoutes(pinia: Pinia, views: Record<string, Component>, start: string, extraPaths: string[] = []) {
  const routes: RouteRecordRaw[] = [
    ...Object.entries(views).map(([path, component]) => ({ path, component })),
    ...['/', '/login', '/acceso', '/examen', '/resultados/:id?', '/historial', ...extraPaths]
      .filter((p) => !(p in views))
      .map((path) => ({ path, component: empty })),
  ]
  const router = createRouter({ history: createMemoryHistory(), routes })
  await router.push(start)
  await router.isReady()
  const el = document.createElement('div')
  document.body.appendChild(el)
  mounted = createApp({ template: '<RouterView />' })
  mounted.use(pinia).use(router)
  mounted.mount(el)
  await nextTick()
  return { el, router }
}

export function unmountAll() {
  mounted?.unmount()
  mounted = null
  document.body.innerHTML = ''
}

/** The button whose visible text is exactly `text`. */
export function button(el: HTMLElement, text: string) {
  const found = [...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)
  if (!found) throw new Error(`No button "${text}"`)
  return found as HTMLButtonElement
}

export function input(el: HTMLElement, selector: string, value: string) {
  const field = el.querySelector(selector) as HTMLInputElement
  field.value = value
  field.dispatchEvent(new Event('input'))
}

export async function flush() {
  for (let i = 0; i < 5; i++) await nextTick()
  await new Promise((r) => setTimeout(r, 0))
}
