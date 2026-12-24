import ExcelJS from 'exceljs'
import { safeText } from '../../utils/csv.js'
import { isClosedAttempt, percent } from '../attemptStats.js'
import { assignmentProgress } from '../classrooms.js'
import type { ClassroomReport, StudentReport } from './build.js'
import { attemptStatusLabel, compliance, mexicoWallTime, completionStatus, dateCell, fmtMinutes, KIND_LABELS, MODE_LABELS, percentOrNull, statusLabel, STUDENT_HEADERS, studentValues, type Cell } from './format.js'

type Sheet = ExcelJS.Worksheet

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
    excelRow.values = row.map((value) => (typeof value === 'string' ? safeText(value) : value instanceof Date ? mexicoWallTime(value) : value))
    // Dates in columns without their own format (the summary sheets) still show day and time
    row.forEach((value, i) => { if (value instanceof Date) excelRow.getCell(i + 1).numFmt = 'dd/mm/yyyy hh:mm' })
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
    ['Docente', report.teacherName],
    ['Alumno', s.name],
    ['Correo', s.email],
    ['Estado', statusLabel(s)],
    ['Fecha de ingreso', dateCell(s.joinedAt)],
    ['Fecha de exportación', report.exportedAt],
    ['Intentos completados', s.completedAttempts],
    ['Intentos en progreso', s.inProgressAttempts],
    ['Último % evaluable', s.lastFinishedPercent],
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
    a.id, MODE_LABELS[a.mode] ?? a.mode, attemptStatusLabel(a.status), dateCell(a.submittedAt), fmtMinutes(a.summary?.durationSeconds ?? null),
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
