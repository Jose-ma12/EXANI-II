import ExcelJS from 'exceljs'
import type { AssignmentDoc, AttemptSummary, ClassroomDoc, TeacherNoteDoc } from '../db/collections.js'
import { aggregateAccuracy, isClosedAttempt, percent, type AttemptLite } from './attemptStats.js'
import { ALERT_PERCENT, assignmentProgress, mean, studentRow } from './classrooms.js'
import { safeText, toCsv } from '../utils/csv.js'

type Cell = ExcelJS.CellValue
type Sheet = ExcelJS.Worksheet

type AreaHeader = { slug: string; name: string }

export type ClassroomReportData = {
  members: Awaited<ReturnType<typeof import('./classrooms.js')['loadClassroomData']>>['members']
  users: Awaited<ReturnType<typeof import('./classrooms.js')['loadClassroomData']>>['users']
  attemptsByUser: Awaited<ReturnType<typeof import('./classrooms.js')['loadClassroomData']>>['attemptsByUser']
  assignments: AssignmentDoc[]
  notes: TeacherNoteDoc[]
}

type StudentReportRow = ReturnType<typeof studentRow> & {
  areaPercents: Map<string, number | null>
  weakestArea: string
  notesVisible: number
  notesTotal: number
}

export type ClassroomReport = {
  classroom: ClassroomDoc
  teacherName: string
  exportedAt: Date
  students: StudentReportRow[]
  areaHeaders: AreaHeader[]
  summary: Record<string, string | number | null>
  attemptsByUser: Map<number, AttemptLite[]>
  assignments: AssignmentDoc[]
  accuracy: ReturnType<typeof aggregateAccuracy>
}

export type StudentReport = {
  classroom: ClassroomDoc
  exportedAt: Date
  student: StudentReportRow
  attempts: AttemptLite[]
  assignments: (AssignmentDoc & ReturnType<typeof assignmentProgress> & { status: string; completionDate: Date | null })[]
  accuracy: ReturnType<typeof aggregateAccuracy>
  notes: TeacherNoteDoc[]
}

const MODE_LABELS: Record<string, string> = {
  full: 'Simulacro',
  practice: 'Práctica',
  retry_wrong: 'Práctica (repaso)',
}

const KIND_LABELS: Record<string, string> = {
  transversal: 'Transversal',
  modulo: 'Disciplinar',
  diagnostico: 'Inglés diagnóstico',
}

const round1 = (n: number) => Math.round(n * 10) / 10
const fmtPercent = (p: number | null) => (p === null ? '' : p.toFixed(1))
const fmtMinutes = (seconds: number | null) => (seconds === null ? null : round1(seconds / 60))
const fmtDate = (value: string | number | Date | null | undefined) => {
  if (value === null || value === undefined || value === '') return ''
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })
}
const dateCell = (value: string | number | Date | null | undefined): Date | null => {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}
const statusLabel = (s: { inactive: boolean; lowScore: boolean }) => s.inactive
  ? 'Inactivo >7 días'
  : s.lowScore
    ? `En alerta <${ALERT_PERCENT}%`
    : 'Activo'
const completionStatus = (p: { completed: boolean }) => (p.completed ? 'Completada' : 'Pendiente')
const percentOrNull = (summary: AttemptSummary | null | undefined) => percent(summary?.evaluable)

function accuracyMap(attempts: AttemptLite[]) {
  const result = new Map<string, number | null>()
  for (const a of aggregateAccuracy(attempts).areas) result.set(a.areaSlug, a.percent)
  return result
}

function notesFor(notes: TeacherNoteDoc[], studentId: number) {
  const own = notes.filter((n) => n.studentId === studentId)
  return { visible: own.filter((n) => n.visibleToStudent).length, total: own.length }
}

export function buildClassroomReport(
  classroom: ClassroomDoc,
  teacherName: string,
  data: ClassroomReportData,
  exportedAt = new Date(),
): ClassroomReport {
  const closed = [...data.attemptsByUser.values()].flat().filter(isClosedAttempt)
  const accuracy = aggregateAccuracy(closed)
  const areaHeaders = accuracy.areas.map((a) => ({ slug: a.areaSlug, name: a.areaName }))
  const students = data.members
    .map((m) => {
      const attempts = data.attemptsByUser.get(m.studentId) ?? []
      const ownAccuracy = aggregateAccuracy(attempts.filter(isClosedAttempt))
      const notes = notesFor(data.notes, m.studentId)
      const base = studentRow(m, data.users.get(m.studentId), attempts, data.assignments, exportedAt.getTime())
      const weakest = ownAccuracy.areas[0]
      return {
        ...base,
        areaPercents: accuracyMap(attempts.filter(isClosedAttempt)),
        weakestArea: weakest ? `${weakest.areaName} (${fmtPercent(weakest.percent)}%)` : '',
        notesVisible: notes.visible,
        notesTotal: notes.total,
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))

  const evaluable = closed.filter((a) => (a.summary?.evaluable.total ?? 0) > 0)
  const english = closed.filter((a) => (a.summary?.english?.total ?? 0) > 0)
  const durations = closed.map((a) => a.summary?.durationSeconds).filter((d): d is number => typeof d === 'number')
  const summary = {
    'Nombre del grupo': classroom.name,
    'Código': classroom.joinCode,
    'Docente': teacherName || '',
    'Fecha de exportación': fmtDate(exportedAt),
    'Alumnos activos': students.length,
    'Inactivos (>7 días)': students.filter((s) => s.inactive).length,
    'En alerta (<60%)': students.filter((s) => s.lowScore || s.inactive).length,
    'Intentos finalizados': closed.length,
    'Promedio evaluable %': mean(evaluable.map((a) => percentOrNull(a.summary)!).filter((p): p is number => p !== null)),
    'Mejor promedio': mean(students.map((s) => s.avgPercent).filter((p): p is number => p !== null)),
    'Promedio inglés diagnóstico %': mean(english.map((a) => percent(a.summary?.english)!).filter((p): p is number => p !== null)),
    'Tiempo promedio (min)': fmtMinutes(mean(durations)),
    'Top áreas más débiles': accuracy.areas.slice(0, 5).map((a) => `${a.areaName} (${fmtPercent(a.percent)}%)`).join(' · ') || '',
  }

  return { classroom, teacherName, exportedAt, students, areaHeaders, summary, attemptsByUser: data.attemptsByUser, assignments: data.assignments, accuracy }
}

export function buildStudentReport(
  classroom: ClassroomDoc,
  data: NonNullable<Awaited<ReturnType<typeof import('./classrooms.js')['loadStudentData']>>>,
  exportedAt = new Date(),
): StudentReport {
  const base = studentRow(data.member, data.user, data.attempts, data.assignments, exportedAt.getTime())
  const closed = data.attempts.filter(isClosedAttempt)
  const notes = notesFor(data.notes, base.id)
  const student = {
    ...base,
    areaPercents: accuracyMap(closed),
    weakestArea: aggregateAccuracy(closed).areas[0]?.areaName ?? '',
    notesVisible: notes.visible,
    notesTotal: notes.total,
  }
  const assignments = data.assignments.map((assignment) => {
    const progress = assignmentProgress(assignment, data.attempts)
    return {
      ...assignment,
      ...progress,
      status: completionStatus(progress),
      completionDate: progress.completedAt ? new Date(progress.completedAt) : null,
    }
  })
  return { classroom, exportedAt, student, attempts: data.attempts, assignments, accuracy: aggregateAccuracy(closed), notes: data.notes }
}

const STUDENT_HEADERS = [
  'Alumno', 'Correo', 'Estado', 'Fecha de ingreso', 'Intentos completados', 'Intentos en progreso',
  'Último puntaje evaluable', 'Último % evaluable', 'Mejor puntaje evaluable', 'Mejor % evaluable',
  'Promedio % evaluable', 'Promedio inglés diagnóstico %', 'Promedio duración (min)',
  'Prácticas asignadas completadas', 'Prácticas pendientes', '% cumplimiento asignaciones',
  'Área más débil', 'Última actividad', 'Notas visibles', 'Notas totales',
]

function compliance(s: { assignmentsCompleted: number; assignmentsTotal: number }) {
  return s.assignmentsTotal ? round1((s.assignmentsCompleted / s.assignmentsTotal) * 100) : null
}

function studentValues(s: StudentReportRow, areaHeaders: AreaHeader[]): Cell[] {
  const compliancePercent = compliance(s)
  return [
    s.name, s.email, statusLabel(s), dateCell(s.joinedAt), s.completedAttempts, s.inProgressAttempts,
    s.lastScore, s.lastAttempt?.percent ?? null, s.bestScore, s.bestPercent, s.avgPercent, s.englishPercent,
    fmtMinutes(s.avgDurationSeconds), s.assignmentsCompleted, Math.max(0, s.assignmentsTotal - s.assignmentsCompleted),
    compliancePercent, s.weakestArea, dateCell(s.lastActivity), s.notesVisible, s.notesTotal,
    ...areaHeaders.map((a) => s.areaPercents.get(a.slug) ?? null),
  ]
}

export function classroomCsv(report: ClassroomReport): string {
  const headers = ['Grupo', 'Código', ...STUDENT_HEADERS, ...report.areaHeaders.map((a) => `% ${a.name}`)]
  const rows: unknown[][] = [headers]
  for (const s of report.students) {
    rows.push([
      report.classroom.name, report.classroom.joinCode, ...studentValues(s, report.areaHeaders).map((v) => (v instanceof Date ? fmtDate(v) : v)),
    ])
  }
  return toCsv(rows)
}

export function studentCsv(report: StudentReport): string {
  const s = report.student
  const rows: unknown[][] = [
    ['Reporte individual del alumno'],
    ['Grupo', report.classroom.name, 'Código', report.classroom.joinCode, 'Docente', '', 'Fecha de exportación', fmtDate(report.exportedAt)],
    ['Alumno', s.name, 'Correo', s.email, 'Estado', statusLabel(s), 'Ingreso al grupo', fmtDate(s.joinedAt)],
    ['Intentos completados', s.completedAttempts, 'Intentos en progreso', s.inProgressAttempts, 'Promedio evaluable %', fmtPercent(s.avgPercent), 'Mejor % evaluable', fmtPercent(s.bestPercent), 'Promedio inglés diagnóstico %', fmtPercent(s.englishPercent)],
    [],
    ['Historial de intentos'],
    ['ID', 'Modo', 'Estado', 'Fecha de finalización', 'Duración (min)', 'Aciertos evaluables', 'Total evaluables', '% evaluable', 'Aciertos inglés', 'Total inglés', '% inglés', 'Asignación'],
    ...report.attempts.map((a) => [
      a.id, MODE_LABELS[a.mode] ?? a.mode, a.status, fmtDate(a.submittedAt), fmtMinutes(a.summary?.durationSeconds ?? null),
      a.summary?.evaluable.correct ?? null, a.summary?.evaluable.total ?? null, fmtPercent(percentOrNull(a.summary)),
      a.summary?.english?.correct ?? null, a.summary?.english?.total ?? null, fmtPercent(percent(a.summary?.english)),
      a.assignmentId ?? '',
    ]),
    [],
    ['Áreas y subáreas'],
    ['Tipo', 'Área', 'Subárea', 'Clasificación', 'Aciertos', 'Reactivos totales', '% de acierto'],
    ...report.accuracy.areas.map((a) => ['Área', a.areaName, '', KIND_LABELS[a.kind] ?? a.kind, a.correct, a.total, fmtPercent(a.percent)]),
    ...report.accuracy.subareas.map((a) => ['Subárea', a.areaName, a.subareaName, 'Disciplinar', a.correct, a.total, fmtPercent(a.percent)]),
    ...(report.accuracy.english ? [['Diagnóstico', 'Inglés', '', 'Inglés diagnóstico', report.accuracy.english.correct, report.accuracy.english.total, fmtPercent(report.accuracy.english.percent)]] : []),
    [],
    ['Asignaciones'],
    ['Título', 'Fecha límite', 'Estado', 'Mejor %', 'Fecha de cumplimiento', 'Intentos'],
    ...report.assignments.map((a) => [a.title, fmtDate(a.dueDate), a.status, fmtPercent(a.bestPercent), fmtDate(a.completionDate), a.attempts]),
    [],
    ['Observaciones del docente'],
    ['Fecha', 'Visibilidad', 'Contenido'],
    ...report.notes.map((n) => [fmtDate(n.createdAt), n.visibleToStudent ? 'Visible para el alumno' : 'Privada', n.content]),
  ]
  return toCsv(rows)
}

function writeSheet(wb: ExcelJS.Workbook, name: string, headers: string[], values: Cell[][], formats: Record<string, string> = {}) {
  const sheet: Sheet = wb.addWorksheet(name)
  sheet.getRow(1).values = headers
  const header = sheet.getRow(1)
  header.height = 30
  header.font = { bold: true, color: { argb: 'FFE9D8B5' } }
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF0B1935' } }
  header.alignment = { vertical: 'middle', wrapText: true }
  header.eachCell((cell) => {
    cell.border = { bottom: { style: 'medium', color: { argb: 'FFB47A19' } } }
  })

  values.forEach((row, index) => {
    const excelRow = sheet.getRow(index + 2)
    excelRow.values = row.map((value) => (typeof value === 'string' ? safeText(value) : value))
    if (index % 2 === 1) {
      excelRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF8F3E6' } }
    }
    excelRow.alignment = { vertical: 'top', wrapText: true }
    excelRow.eachCell((cell) => {
      cell.border = { bottom: { style: 'thin', color: { argb: 'FFE9D8B5' } } }
    })
  })

  headers.forEach((title, i) => {
    const column = sheet.getColumn(i + 1)
    const width = Math.max(
      12,
      Math.min(42, Math.max(title.length + 3, ...values.map((row) => String(row[i] ?? '').length + 2))),
    )
    column.width = width
    if (formats[title]) {
      for (let r = 2; r <= values.length + 1; r++) sheet.getCell(r, i + 1).numFmt = formats[title]
    }
  })

  sheet.views = [{ state: 'frozen', ySplit: 1 }]
  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: headers.length } }
  return sheet
}

function groupHistoryValues(report: ClassroomReport): Cell[][] {
  const names = new Map(report.students.map((s) => [s.id, s.name]))
  const emails = new Map(report.students.map((s) => [s.id, s.email]))
  const assignmentTitles = new Map(report.assignments.map((a) => [a.id, a.title]))
  return [...report.attemptsByUser.entries()].flatMap(([userId, attempts]) => attempts
    .filter(isClosedAttempt)
    .map((a) => [
      names.get(userId) ?? '', emails.get(userId) ?? '', MODE_LABELS[a.mode] ?? a.mode, dateCell(a.submittedAt),
      fmtMinutes(a.summary?.durationSeconds ?? null), a.summary?.evaluable.correct ?? 0, a.summary?.evaluable.total ?? 0,
      percentOrNull(a.summary), a.summary?.english?.correct ?? 0, a.summary?.english?.total ?? 0,
      percent(a.summary?.english), a.assignmentId ? assignmentTitles.get(a.assignmentId) ?? a.assignmentId : '',
    ]))
}

function groupAreaValues(report: ClassroomReport): Cell[][] {
  return [
    ...report.accuracy.areas.map((a) => [a.areaName, '', KIND_LABELS[a.kind] ?? a.kind, a.correct, a.total, a.percent] as Cell[]),
    ...report.accuracy.subareas.map((a) => [a.areaName, a.subareaName, KIND_LABELS['modulo'], a.correct, a.total, a.percent] as Cell[]),
    ...(report.accuracy.english ? [['Inglés', '', KIND_LABELS['diagnostico'], report.accuracy.english.correct, report.accuracy.english.total, report.accuracy.english.percent] as Cell[]] : []),
  ]
}

function groupAssignmentValues(report: ClassroomReport): Cell[][] {
  return report.assignments.flatMap((assignment) => report.students.map((s) => {
    const attempts = report.attemptsByUser.get(s.id) ?? []
    const progress = assignmentProgress(assignment, attempts)
    return [
      assignment.title, dateCell(assignment.dueDate), s.name, s.email, completionStatus(progress), progress.bestPercent,
      progress.completedAt ? new Date(progress.completedAt) : null,
    ] as Cell[]
  }))
}

export async function classroomXlsx(report: ClassroomReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'EXANI-II Simulador'
  wb.created = report.exportedAt
  wb.title = `Reporte del grupo ${report.classroom.name}`

  const summarySheet = writeSheet(
    wb,
    'Resumen del grupo',
    ['Campo', 'Valor'],
    Object.entries(report.summary).map(([k, v]) => [k, v] as Cell[]),
    { 'Fecha de exportación': 'dd/mm/yyyy hh:mm' },
  )
  summarySheet.getColumn(1).width = 32
  summarySheet.getColumn(2).width = 78

  const headers = ['Grupo', 'Código', ...STUDENT_HEADERS, ...report.areaHeaders.map((a) => `% ${a.name}`)]
  writeSheet(wb, 'Alumnos', headers, report.students.map((s) => [
    report.classroom.name, report.classroom.joinCode, ...studentValues(s, report.areaHeaders),
  ]), {
    'Último % evaluable': '0.0"%"',
    'Mejor % evaluable': '0.0"%"',
    'Promedio % evaluable': '0.0"%"',
    'Promedio inglés diagnóstico %': '0.0"%"',
    '% cumplimiento asignaciones': '0.0"%"',
    ...Object.fromEntries(report.areaHeaders.map((a) => [`% ${a.name}`, '0.0"%"'])),
    'Fecha de ingreso': 'dd/mm/yyyy hh:mm',
    'Última actividad': 'dd/mm/yyyy hh:mm',
  })

  writeSheet(wb, 'Historial de intentos', [
    'Alumno', 'Correo', 'Modo', 'Fecha de finalización', 'Duración (min)', 'Aciertos evaluables', 'Total evaluables',
    '% evaluable', 'Aciertos inglés', 'Total inglés', '% inglés', 'Asignación',
  ], groupHistoryValues(report), {
    'Fecha de finalización': 'dd/mm/yyyy hh:mm',
    '% evaluable': '0.0"%"',
    '% inglés': '0.0"%"',
  })

  writeSheet(wb, 'Áreas y subáreas', ['Área', 'Subárea', 'Clasificación', 'Aciertos', 'Reactivos totales', '% de acierto'], groupAreaValues(report), {
    '% de acierto': '0.0"%"',
  })

  writeSheet(wb, 'Asignaciones', [
    'Título', 'Fecha límite', 'Alumno', 'Correo', 'Estado', 'Mejor %', 'Fecha de cumplimiento',
  ], groupAssignmentValues(report), {
    'Fecha límite': 'dd/mm/yyyy',
    'Mejor %': '0.0"%"',
    'Fecha de cumplimiento': 'dd/mm/yyyy hh:mm',
  })

  const data = await wb.xlsx.writeBuffer()
  return Buffer.from(data as ArrayBuffer)
}

export async function studentXlsx(report: StudentReport): Promise<Buffer> {
  const wb = new ExcelJS.Workbook()
  wb.creator = 'EXANI-II Simulador'
  wb.created = report.exportedAt
  wb.title = `Reporte de ${report.student.name}`

  const s = report.student
  writeSheet(wb, 'Resumen del alumno', ['Campo', 'Valor'], [
    ['Grupo', report.classroom.name],
    ['Código', report.classroom.joinCode],
    ['Alumno', s.name],
    ['Correo', s.email],
    ['Estado', statusLabel(s)],
    ['Fecha de ingreso', dateCell(s.joinedAt)],
    ['Fecha de exportación', report.exportedAt],
    ['Intentos completados', s.completedAttempts],
    ['Intentos en progreso', s.inProgressAttempts],
    ['Último % evaluable', s.lastAttempt?.percent ?? null],
    ['Mejor % evaluable', s.bestPercent],
    ['Promedio % evaluable', s.avgPercent],
    ['Promedio inglés diagnóstico %', s.englishPercent],
    ['Promedio duración (min)', fmtMinutes(s.avgDurationSeconds)],
    ['Prácticas completadas', s.assignmentsCompleted],
    ['Prácticas pendientes', Math.max(0, s.assignmentsTotal - s.assignmentsCompleted)],
    ['% cumplimiento asignaciones', compliance(s)],
    ['Área más débil', s.weakestArea],
    ['Notas visibles', s.notesVisible],
    ['Notas totales', s.notesTotal],
  ] as Cell[][], {
    'Fecha de ingreso': 'dd/mm/yyyy hh:mm',
    'Fecha de exportación': 'dd/mm/yyyy hh:mm',
    'Último % evaluable': '0.0"%"',
    'Mejor % evaluable': '0.0"%"',
    'Promedio % evaluable': '0.0"%"',
    'Promedio inglés diagnóstico %': '0.0"%"',
    '% cumplimiento asignaciones': '0.0"%"',
  })

  writeSheet(wb, 'Historial de intentos', [
    'ID', 'Modo', 'Estado', 'Fecha de finalización', 'Duración (min)', 'Aciertos evaluables', 'Total evaluables',
    '% evaluable', 'Aciertos inglés', 'Total inglés', '% inglés', 'Asignación',
  ], report.attempts.map((a) => [
    a.id, MODE_LABELS[a.mode] ?? a.mode, a.status, dateCell(a.submittedAt), fmtMinutes(a.summary?.durationSeconds ?? null),
    a.summary?.evaluable.correct ?? null, a.summary?.evaluable.total ?? null, percentOrNull(a.summary),
    a.summary?.english?.correct ?? null, a.summary?.english?.total ?? null, percent(a.summary?.english), a.assignmentId ?? '',
  ]), {
    'Fecha de finalización': 'dd/mm/yyyy hh:mm',
    '% evaluable': '0.0"%"',
    '% inglés': '0.0"%"',
  })

  writeSheet(wb, 'Áreas y subáreas', ['Tipo', 'Área', 'Subárea', 'Clasificación', 'Aciertos', 'Reactivos totales', '% de acierto'], [
    ...report.accuracy.areas.map((a) => ['Área', a.areaName, '', KIND_LABELS[a.kind] ?? a.kind, a.correct, a.total, a.percent] as Cell[]),
    ...report.accuracy.subareas.map((a) => ['Subárea', a.areaName, a.subareaName, KIND_LABELS['modulo'], a.correct, a.total, a.percent] as Cell[]),
    ...(report.accuracy.english ? [['Diagnóstico', 'Inglés', '', KIND_LABELS['diagnostico'], report.accuracy.english.correct, report.accuracy.english.total, report.accuracy.english.percent] as Cell[]] : []),
  ], {
    '% de acierto': '0.0"%"',
  })

  writeSheet(wb, 'Asignaciones', [
    'Título', 'Fecha límite', 'Estado', 'Mejor %', 'Fecha de cumplimiento', 'Intentos',
  ], report.assignments.map((a) => [a.title, dateCell(a.dueDate), a.status, a.bestPercent, a.completionDate, a.attempts]), {
    'Fecha límite': 'dd/mm/yyyy',
    'Mejor %': '0.0"%"',
    'Fecha de cumplimiento': 'dd/mm/yyyy hh:mm',
  })

  writeSheet(wb, 'Observaciones del docente', ['Fecha', 'Visibilidad', 'Contenido'], report.notes.map((n) => [
    dateCell(n.createdAt), n.visibleToStudent ? 'Visible para el alumno' : 'Privada', n.content,
  ]), {
    'Fecha': 'dd/mm/yyyy hh:mm',
  })

  const data = await wb.xlsx.writeBuffer()
  return Buffer.from(data as ArrayBuffer)
}
