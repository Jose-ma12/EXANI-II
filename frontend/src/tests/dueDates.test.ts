import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, type App } from 'vue'
import { createPinia, setActivePinia, type Pinia } from 'pinia'

vi.mock('../services/teacherService', () => ({ teacherService: { listAssignments: vi.fn(), createAssignment: vi.fn() } }))
vi.mock('../services/classService', () => ({
  classService: { classrooms: vi.fn().mockResolvedValue({ items: [] }), assignments: vi.fn(), feedback: vi.fn().mockResolvedValue({ items: [] }) },
}))

const { teacherService } = await import('../services/teacherService')
const { classService } = await import('../services/classService')
const { default: TeacherAssignmentsTab } = await import('../components/teacher/TeacherAssignmentsTab.vue')
const { default: MyClassView } = await import('../views/MyClassView.vue')
const { useAuthStore } = await import('../stores/authStore')
const { user } = await import('./fixtures')
const { flush, mountRoutes, unmountAll } = await import('./mountView')
const { isPastDue, mexicoToday } = await import('../utils/dueDate')

const config = { mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false }
const base = { classroomId: 'c1', description: '', config, isActive: true, createdAt: '', updatedAt: '' }

let app: App | null = null
let pinia: Pinia
beforeEach(() => {
  pinia = createPinia()
  setActivePinia(pinia)
  useAuthStore(pinia).user = user()
})
afterEach(() => { app?.unmount(); app = null; unmountAll() })

describe('overdue practices', () => {
  it('Mexico City decides the day', () => {
    expect(isPastDue('2026-12-24', new Date('2026-12-25T05:30:00Z'))).toBe(false)
    expect(isPastDue('2026-12-24', new Date('2026-12-25T06:30:00Z'))).toBe(true)
    expect(mexicoToday(new Date('2026-12-25T05:30:00Z'))).toBe('2026-12-24')
  })

  it('the teacher panel labels them "Vencida" and the date picker starts today', async () => {
    vi.mocked(teacherService.listAssignments).mockResolvedValue({ items: [
      { ...base, id: 'a1', title: 'Vieja', dueDate: '2020-01-10', isOverdue: true, completedCount: 0, totalStudents: 0, students: [] },
      { ...base, id: 'a2', title: 'Nueva', dueDate: '2999-01-10', isOverdue: false, completedCount: 0, totalStudents: 0, students: [] },
    ] } as any)
    const el = document.createElement('div')
    document.body.appendChild(el)
    app = createApp({ render: () => h(TeacherAssignmentsTab, { classroomId: 'c1', areaOptions: [] }) })
    app.use(pinia).mount(el)
    await flush()
    const card = (title: string) => [...el.querySelectorAll('.card')].find((c) => c.textContent?.includes(title))!
    expect(card('Vieja').textContent).toContain('Vencida')
    expect(card('Nueva').textContent).not.toContain('Vencida')
    ;[...el.querySelectorAll('button')].find((b) => b.textContent?.trim() === 'Nueva práctica')!.click()
    await flush()
    expect(el.querySelector<HTMLInputElement>('input[type="date"]')!.min).toBe(mexicoToday())
  })

  it('"Mi grupo" labels pending overdue practices and still lets the student start them', async () => {
    vi.mocked(classService.assignments).mockResolvedValue({ items: [
      { ...base, id: 'a1', title: 'Atrasada', dueDate: '2020-01-10', isOverdue: true, classroomName: 'Grupo', status: 'pendiente', completed: false, bestPercent: null },
      { ...base, id: 'a2', title: 'Hecha', dueDate: '2020-01-10', isOverdue: true, classroomName: 'Grupo', status: 'completada', completed: true, bestPercent: 90 },
    ] } as any)
    const { el } = await mountRoutes(pinia, { '/mi-grupo': MyClassView }, '/mi-grupo', ['/mi-grupo'])
    await flush()
    const card = (title: string) => [...el.querySelectorAll('article')].find((c) => c.textContent?.includes(title))!
    expect(card('Atrasada').textContent).toContain('Vencida')
    expect(card('Atrasada').querySelector('button')!.disabled).toBe(false)
    expect(card('Atrasada').textContent).toContain('Iniciar práctica')
    expect(card('Hecha').textContent).not.toContain('Vencida')
  })
})
