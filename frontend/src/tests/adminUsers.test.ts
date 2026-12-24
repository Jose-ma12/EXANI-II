import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

vi.mock('../services/adminService', () => ({
  adminService: {
    stats: vi.fn().mockResolvedValue({ totals: {}, areas: [] }),
    listUsers: vi.fn(),
    patchUser: vi.fn().mockResolvedValue({ ok: true }),
    patchUserRole: vi.fn().mockResolvedValue({ ok: true }),
    uploadStatus: vi.fn().mockResolvedValue({ enabled: false, message: null }),
  },
}))

const { adminService } = await import('../services/adminService')
const { default: AdminView } = await import('../views/AdminView.vue')
const { useAuthStore } = await import('../stores/authStore')
const { user } = await import('./fixtures')
const { button, flush, mountRoutes, unmountAll } = await import('./mountView')

const listUsers = vi.mocked(adminService.listUsers)
let pinia: Pinia

function page(n: number, totalPages = 3) {
  return { items: [{ id: n * 10, name: `Usuario ${n}`, email: `u${n}@t`, role: 'student', isActive: true }], page: n, pageSize: 100, total: 250, totalPages }
}

beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user({ id: 1, role: 'admin' })
  listUsers.mockReset().mockImplementation(async (params = {}) => page(params.page ?? 1))
})

afterEach(() => unmountAll())

async function openUsers() {
  const view = await mountRoutes(pinia, { '/admin': AdminView }, '/admin', ['/admin'])
  await flush()
  button(view.el, 'Usuarios y roles').click()
  await flush()
  return view
}

const lastPage = () => listUsers.mock.calls.at(-1)?.[0]?.page

describe('user pagination in the admin panel (D2)', () => {
  it('moves through the pages with Anterior / Siguiente', async () => {
    const { el } = await openUsers()
    expect(lastPage()).toBe(1)
    expect(el.textContent).toContain('Página 1 / 3')
    expect(button(el, 'Anterior').disabled).toBe(true)
    button(el, 'Siguiente').click()
    await flush()
    expect(lastPage()).toBe(2)
    expect(el.textContent).toContain('Usuario 2')
    button(el, 'Siguiente').click()
    await flush()
    expect(button(el, 'Siguiente').disabled).toBe(true)
    button(el, 'Anterior').click()
    await flush()
    expect(lastPage()).toBe(2)
  })

  it('goes back to page 1 when searching', async () => {
    const { el } = await openUsers()
    button(el, 'Siguiente').click()
    await flush()
    el.querySelector('form')!.dispatchEvent(new Event('submit'))
    await flush()
    expect(lastPage()).toBe(1)
  })

  it('stays on the same page after changing a role or the status', async () => {
    const { el } = await openUsers()
    button(el, 'Siguiente').click()
    await flush()
    const select = el.querySelector('tbody select') as HTMLSelectElement
    select.value = 'teacher'
    select.dispatchEvent(new Event('change'))
    await flush()
    expect(adminService.patchUserRole).toHaveBeenCalled()
    expect(lastPage()).toBe(2)
    button(el, 'Desactivar').click()
    await flush()
    expect(lastPage()).toBe(2)
  })
})
