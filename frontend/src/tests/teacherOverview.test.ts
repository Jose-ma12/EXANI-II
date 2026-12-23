import { afterEach, describe, expect, it } from 'vitest'
import { createApp, h, nextTick, type App } from 'vue'
import TeacherOverviewTab from '../components/teacher/TeacherOverviewTab.vue'

let app: App | null = null

afterEach(() => {
  app?.unmount()
  app = null
})

describe('group summary texts (C7)', () => {
  it('counts every finished attempt and explains a missing index', async () => {
    const el = document.createElement('div')
    const overview = {
      classroom: {},
      kpis: { activeStudents: 2, completedAttempts: 3, avgEvaluablePercent: 50, avgIndex: null, avgEnglishPercent: null, avgDurationSeconds: null, inactiveStudents: 0, alertStudents: 0 },
      areas: [], subareas: [], english: null, students: [],
    }
    app = createApp({ render: () => h(TeacherOverviewTab, { overview } as never) })
    app.mount(el)
    await nextTick()
    expect(el.textContent).toContain('Intentos terminados')
    expect(el.textContent).not.toContain('Simulacros terminados')
    expect(el.textContent).toContain('Sin índice todavía')
    expect(el.textContent).not.toContain('Sin inglés diagnóstico')
  })
})
