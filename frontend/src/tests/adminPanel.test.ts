/// <reference types="node" />
// The contrast check reads the real theme tokens (vitest runs with css: false, so ?raw would be empty)
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

vi.mock('../services/adminService', () => ({
  adminService: {
    stats: vi.fn().mockResolvedValue({ totals: {}, areas: [{ areaSlug: 'calculo', areaName: 'Cálculo', available: 3, missing: 1, subareas: [] }] }),
    listQuestions: vi.fn().mockResolvedValue({ items: [], totalPages: 1 }),
    createQuestion: vi.fn(),
    listReports: vi.fn(),
    patchReport: vi.fn().mockResolvedValue({ ok: true }),
    listUsers: vi.fn(),
    patchUser: vi.fn().mockResolvedValue({ ok: true }),
    patchUserRole: vi.fn().mockResolvedValue({ ok: true }),
    uploadStatus: vi.fn().mockResolvedValue({ enabled: true, message: null }),
  },
}))

const { adminService } = await import('../services/adminService')
const { default: AdminView } = await import('../views/AdminView.vue')
const { useAuthStore } = await import('../stores/authStore')
const { user } = await import('./fixtures')
const { button, flush, mountRoutes, unmountAll } = await import('./mountView')
const { reportReasonLabel, REPORT_REASONS } = await import('../utils/reportReasons')

let pinia: Pinia
beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user({ id: 1, role: 'admin' })
  vi.mocked(adminService.createQuestion).mockReset()
})
afterEach(() => unmountAll())

async function open(tabLabel: string) {
  const view = await mountRoutes(pinia, { '/admin': AdminView }, '/admin', ['/admin'])
  await flush()
  button(view.el, tabLabel).click()
  await flush()
  return view.el
}

describe('question editor', () => {
  it('starts with no correct option and asks to choose one before saving', async () => {
    const el = await open('Reactivos')
    button(el, 'Nuevo reactivo').click()
    await flush()
    const radios = [...el.querySelectorAll<HTMLInputElement>('input[type="radio"][name="correct"]')]
    expect(radios).toHaveLength(3)
    expect(radios.some((r) => r.checked)).toBe(false)
    button(el, 'Guardar').click()
    await flush()
    expect(adminService.createQuestion).not.toHaveBeenCalled()
    expect(el.textContent).toContain('Elige cuál de las tres opciones es la correcta.')
  })

  it('shows each server validation problem next to its field, in Spanish', async () => {
    vi.mocked(adminService.createQuestion).mockRejectedValue(Object.assign(new Error('Datos inválidos.'), {
      status: 400,
      issues: [
        { path: 'slug', message: 'Este campo es obligatorio.' },
        { path: 'prompt', message: 'Este campo es obligatorio.' },
        { path: 'options.2.text', message: 'La opción C tiene el mismo texto que la opción A.' },
      ],
    }))
    const el = await open('Reactivos')
    button(el, 'Nuevo reactivo').click()
    await flush()
    el.querySelectorAll<HTMLInputElement>('input[type="radio"][name="correct"]')[1]!.dispatchEvent(new Event('change'))
    await flush()
    button(el, 'Guardar').click()
    await flush()
    expect(adminService.createQuestion).toHaveBeenCalledOnce()
    const slugLabel = [...el.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent === 'Slug')!
    expect(slugLabel.querySelector('.field-error')?.textContent).toBe('Este campo es obligatorio.')
    expect(slugLabel.querySelector('input')?.getAttribute('aria-invalid')).toBe('true')
    const optionC = [...el.querySelectorAll('textarea')].filter((t) => t.closest('label')?.querySelector('span')?.textContent === 'Texto')[2]!
    expect(optionC.closest('label')!.querySelector('.field-error')?.textContent).toBe('La opción C tiene el mismo texto que la opción A.')
    expect(el.textContent).not.toMatch(/Too small|Required|Invalid/)
  })
})

describe('reports', () => {
  it('shows the reason with the report form labels and only the actions that apply', async () => {
    vi.mocked(adminService.listReports).mockResolvedValue({ items: [
      { id: 1, questionSlug: 'q-abierto', status: 'open', reason: 'typo', createdAt: '2026-12-01T10:00:00Z' },
      { id: 2, questionSlug: 'q-resuelto', status: 'resolved', reason: 'other', createdAt: '2026-12-01T10:00:00Z' },
      { id: 3, questionSlug: 'q-descartado', status: 'dismissed', reason: 'La respuesta correcta parece incorrecta', createdAt: '2026-12-01T10:00:00Z' },
    ] })
    const el = await open('Reportes')
    const card = (slug: string) => [...el.querySelectorAll('.rounded-xl')].find((c) => c.textContent?.includes(slug))!
    const buttons = (slug: string) => [...card(slug).querySelectorAll('button')].map((b) => b.textContent?.trim())
    expect(card('q-abierto').textContent).toContain('Error de redacción u ortografía')
    expect(card('q-resuelto').textContent).toContain('Otro')
    expect(el.textContent).not.toMatch(/\btypo\b|\bother\b/)
    expect(buttons('q-abierto')).toEqual(['Resolver', 'Descartar'])
    expect(buttons('q-resuelto')).toEqual(['Reabrir'])
    expect(buttons('q-descartado')).toEqual(['Reabrir'])
  })

  it('maps legacy codes and keeps the form labels', () => {
    for (const label of REPORT_REASONS) expect(reportReasonLabel(label)).toBe(label)
    expect(reportReasonLabel('wrong_answer')).toBe('La respuesta correcta parece incorrecta')
    expect(reportReasonLabel('')).toBe('Otro')
  })
})

describe('users', () => {
  it('hides Desactivar and locks the role on your own row', async () => {
    vi.mocked(adminService.listUsers).mockResolvedValue({ items: [
      { id: 1, name: 'Yo Admin', email: 'yo@t', role: 'admin', isActive: true },
      { id: 2, name: 'Otra Persona', email: 'otra@t', role: 'student', isActive: true },
    ], totalPages: 1 })
    const el = await open('Usuarios y roles')
    const row = (name: string) => [...el.querySelectorAll('tbody tr')].find((r) => r.textContent?.includes(name))!
    expect(row('Yo Admin').textContent).not.toContain('Desactivar')
    expect(row('Yo Admin').querySelector('select')!.disabled).toBe(true)
    expect(row('Otra Persona').textContent).toContain('Desactivar')
    expect(row('Otra Persona').querySelector('select')!.disabled).toBe(false)
  })
})

describe('coverage contrast in dark mode', () => {
  const css = readFileSync(path.resolve(process.cwd(), 'src/style.css'), 'utf8')
  const darkBlock = css.slice(css.indexOf('html.dark {'), css.indexOf('}', css.indexOf('html.dark {')))
  const token = (name: string) => darkBlock.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`))![1]!
  const slate = (n: number) => [...css.matchAll(new RegExp(`--color-slate-${n}:\\s*(#[0-9A-Fa-f]{6})`, 'g'))].at(-1)![1]!
  const lum = (hex: string) => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!
  }
  const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x! + 0.05) / (y! + 0.05) }

  it('titles and counts reach 4.5:1 on the dark card', async () => {
    const el = await open('Cobertura')
    const title = [...el.querySelectorAll('p')].find((p) => p.textContent === 'Cálculo')!
    const count = [...el.querySelectorAll('p')].find((p) => p.textContent?.includes('disponibles / faltan'))!
    expect(title.className).toContain('dark:text-slate-100')
    expect(count.className).toContain('dark:text-text-secondary')
    const surface = token('bg-surface')
    expect(ratio(slate(100), surface)).toBeGreaterThanOrEqual(4.5)
    expect(ratio(token('text-secondary'), surface)).toBeGreaterThanOrEqual(4.5)
  })
})
