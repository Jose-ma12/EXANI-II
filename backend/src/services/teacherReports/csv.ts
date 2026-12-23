import { toCsv } from '../../utils/csv.js'
import { percent } from '../attemptStats.js'
import type { ClassroomReport, StudentReport } from './build.js'
import { attemptStatusLabel, fmtDate, fmtMinutes, fmtPercent, KIND_LABELS, MODE_LABELS, percentOrNull, statusLabel, STUDENT_HEADERS, studentValues } from './format.js'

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
    ['Grupo', report.classroom.name, 'Código', report.classroom.joinCode, 'Docente', report.teacherName, 'Fecha de exportación', fmtDate(report.exportedAt)],
    ['Alumno', s.name, 'Correo', s.email, 'Estado', statusLabel(s), 'Ingreso al grupo', fmtDate(s.joinedAt)],
    ['Intentos completados', s.completedAttempts, 'Intentos en progreso', s.inProgressAttempts, 'Promedio evaluable %', fmtPercent(s.avgPercent), 'Mejor % evaluable', fmtPercent(s.bestPercent), 'Promedio inglés diagnóstico %', fmtPercent(s.englishPercent)],
    [],
    ['Historial de intentos'],
    ['ID', 'Modo', 'Estado', 'Fecha de finalización', 'Duración (min)', 'Aciertos evaluables', 'Total evaluables', '% evaluable', 'Aciertos inglés', 'Total inglés', '% inglés', 'Asignación'],
    ...report.attempts.map((a) => [
      a.id, MODE_LABELS[a.mode] ?? a.mode, attemptStatusLabel(a.status), fmtDate(a.submittedAt), fmtMinutes(a.summary?.durationSeconds ?? null),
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
