import { describe, expect, it } from 'vitest'
import ExcelJS from 'exceljs'

// In-memory Firestore: the report services import the database module, which must never reach a real project
process.env.FIRESTORE_IN_MEMORY = 'true'
process.env.NODE_ENV = 'test'

const { buildClassroomReport, buildStudentReport, classroomCsv, studentCsv, studentXlsx } = await import('../services/teacherReports.js')
const { studentRow } = await import('../services/classrooms.js')
const { assignmentCreateSchema } = await import('../schemas/teacherSchemas.js')
type AttemptLite = import('../services/attemptStats.js').AttemptLite
type ClassroomDoc = import('../db/collections.js').ClassroomDoc
type ClassroomMemberDoc = import('../db/collections.js').ClassroomMemberDoc

const FINISHED_AT = Date.parse('2026-12-31T23:59:59-06:00')
const classroom: ClassroomDoc = {
  id: 'c1', name: 'Grupo 6A', description: '', teacherId: 1, joinCode: 'ABC123', isActive: true, archivedAt: null, studentCount: 1,
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
}
const member: ClassroomMemberDoc = { id: 'm1', classroomId: 'c1', studentId: 7, teacherId: 1, joinedAt: '2026-12-01T18:00:00.000Z', status: 'active', removedAt: null }

function summary(correct: number, total = 10) {
  return { evaluable: { correct, total }, english: null, durationSeconds: 600, byArea: [], bySubarea: [] }
}

function lite(id: string, status: AttemptLite['status'], startedAt: number, correct: number | null, submittedAt: number | null = null): AttemptLite {
  return {
    id, userId: 7, mode: 'practice', status, startedAt, submittedAt, selectedModuleSlugs: ['calculo'], includeEnglish: false,
    assignmentId: null, estimatedIndex: null, summary: correct === null ? null : summary(correct),
  }
}

// Newest first, as getAttemptsForUsers returns them: one open, then a finished 0/10, then a finished 7/10
const attempts = [
  lite('open', 'in_progress', FINISHED_AT + 60_000, null),
  lite('zero', 'completed', FINISHED_AT - 3_600_000, 0, FINISHED_AT),
  lite('seven', 'expired', FINISHED_AT - 7_200_000, 7, FINISHED_AT - 3_600_000),
]

const dueDate = assignmentCreateSchema.parse({
  title: 'Tarea', config: { mode: 'practice', selectedModuleSlugs: ['calculo'], includeEnglish: false }, dueDate: '2026-12-31',
}).dueDate!
const assignment = {
  id: 'as1', classroomId: 'c1', teacherId: 1, title: 'Tarea', description: '', dueDate, isActive: true,
  config: { mode: 'practice' as const, selectedModuleSlugs: ['calculo'], includeEnglish: false },
  createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
}
const studentData = { member, user: { id: 7, name: 'Ana Pérez', email: 'ana@test.local' }, attempts, assignments: [assignment], notes: [] }
const studentReport = () => buildStudentReport(classroom, studentData as never, 'Mtra. López', new Date(FINISHED_AT))

async function readSheet(buffer: Buffer, name: string) {
  const wb = new ExcelJS.Workbook()
  await wb.xlsx.load(buffer)
  const sheet = wb.getWorksheet(name)!
  const rows: unknown[][] = []
  sheet.eachRow((row) => rows.push((row.values as unknown[]).slice(1)))
  return rows
}

/** Day and time of an Excel date cell as Excel shows it (wall time, stored without a zone). */
function shown(d: unknown) {
  const date = d as Date
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(date.getUTCDate())}/${p(date.getUTCMonth() + 1)}/${date.getUTCFullYear()} ${p(date.getUTCHours())}:${p(date.getUTCMinutes())}`
}

describe('dates in Excel (C1) and due dates (C2)', () => {
  it('Excel shows the same Mexico City day and time as the CSV', async () => {
    const report = studentReport()
    const history = await readSheet(await studentXlsx(report), 'Historial de intentos')
    expect(shown(history.find((r) => r[0] === 'zero')![3])).toBe('31/12/2026 23:59')
    expect(studentCsv(report)).toContain('"31/12/2026, 11:59:59 p.m."')

    const summaryRows = await readSheet(await studentXlsx(report), 'Resumen del alumno')
    expect(shown(summaryRows.find((r) => r[0] === 'Fecha de exportación')![1])).toBe('31/12/2026 23:59')
    expect(shown(summaryRows.find((r) => r[0] === 'Fecha de ingreso')![1])).toBe('01/12/2026 12:00')
  })

  it('a YYYY-MM-DD due date is the end of that day in Mexico City, the same day in CSV and Excel', async () => {
    expect(dueDate).toBe('2027-01-01T05:59:59.000Z')
    const report = studentReport()
    const rows = await readSheet(await studentXlsx(report), 'Asignaciones')
    expect(shown(rows[1]![1]).slice(0, 10)).toBe('31/12/2026')
    expect(studentCsv(report)).toContain('"Tarea","31/12/2026, 11:59:59 p.m."')
  })
})

describe('individual report content (C3, C5)', () => {
  it('shows the teacher in the CSV and in Excel', async () => {
    const report = studentReport()
    expect(studentCsv(report)).toContain('"Docente","Mtra. López"')
    const rows = await readSheet(await studentXlsx(report), 'Resumen del alumno')
    expect(rows.find((r) => r[0] === 'Docente')?.[1]).toBe('Mtra. López')
  })

  it('shows the attempt status in Spanish', async () => {
    const report = studentReport()
    const csv = studentCsv(report)
    expect(csv).toContain('"open","Práctica","En curso"')
    expect(csv).toContain('"zero","Práctica","Completado"')
    expect(csv).toContain('"seven","Práctica","Expirado"')
    const rows = await readSheet(await studentXlsx(report), 'Historial de intentos')
    expect(rows.slice(1).map((r) => r[2])).toEqual(['En curso', 'Completado', 'Expirado'])
  })
})

describe('group summary labels (C4)', () => {
  it('"Mejor promedio" is the best student average and the alert label includes inactive students', () => {
    const second = { ...member, id: 'm2', studentId: 8 }
    const data = {
      members: [member, second],
      users: new Map([[7, { id: 7, name: 'Ana', email: 'a@t' }], [8, { id: 8, name: 'Beto', email: 'b@t' }]]),
      attemptsByUser: new Map([[7, [lite('a', 'completed', 1, 9, 2)]], [8, [{ ...lite('b', 'completed', 1, 3, 2), userId: 8 }]]]),
      assignments: [], notes: [],
    }
    const report = buildClassroomReport(classroom, 'Mtra. López', data as never, new Date(FINISHED_AT))
    expect(report.summary['Mejor promedio']).toBe(90)
    expect(report.summary).toHaveProperty(['En alerta (inactivos o <60%)'])
    expect(report.summary).not.toHaveProperty(['En alerta (<60%)'])
    expect(classroomCsv(report)).toContain('Ana')
  })
})

describe('latest score with an attempt in progress (C6)', () => {
  it('uses the most recent finished attempt and keeps a real 0', () => {
    const row = studentRow(member, studentData.user, attempts, [], FINISHED_AT)
    expect(row.lastAttempt?.id).toBe('open')
    expect(row.lastScore).toBe(0)
    expect(row.lastEvaluableTotal).toBe(10)
    expect(row.lastFinishedPercent).toBe(0)
    expect(row.bestScore).toBe(7)
  })

  it('a best score of 0 is shown as 0; without finished attempts it is empty', () => {
    expect(studentRow(member, undefined, [lite('z', 'completed', 1, 0, 2)], [], FINISHED_AT).bestScore).toBe(0)
    const none = studentRow(member, undefined, [lite('o', 'in_progress', 1, null)], [], FINISHED_AT)
    expect(none.bestScore).toBeNull()
    expect(none.lastScore).toBeNull()
  })

  it('the "Último % evaluable" cells use the finished attempt', async () => {
    const report = studentReport()
    const rows = await readSheet(await studentXlsx(report), 'Resumen del alumno')
    expect(rows.find((r) => r[0] === 'Último % evaluable')?.[1]).toBe(0)
  })
})
