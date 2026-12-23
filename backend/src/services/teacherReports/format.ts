import type ExcelJS from 'exceljs'
import type { AttemptSummary } from '../../db/collections.js'
import { percent } from '../attemptStats.js'
import { ALERT_PERCENT } from '../classrooms.js'
import type { StudentReportRow } from './build.js'

/* Labels, formatting and the student columns shared by the CSV and Excel reports. */

export type Cell = ExcelJS.CellValue
export type AreaHeader = { slug: string; name: string }

export const MODE_LABELS: Record<string, string> = {
  full: 'Simulacro',
  practice: 'Práctica',
  retry_wrong: 'Práctica (repaso)',
}

export const KIND_LABELS: Record<string, string> = {
  transversal: 'Transversal',
  modulo: 'Disciplinar',
  diagnostico: 'Inglés diagnóstico',
}

export const round1 = (n: number) => Math.round(n * 10) / 10
export const fmtPercent = (p: number | null) => (p === null ? '' : p.toFixed(1))
export const fmtMinutes = (seconds: number | null) => (seconds === null ? null : round1(seconds / 60))
export const fmtDate = (value: string | number | Date | null | undefined) => {
  if (value === null || value === undefined || value === '') return ''
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleString('es-MX', { timeZone: 'America/Mexico_City' })
}
export const dateCell = (value: string | number | Date | null | undefined): Date | null => {
  if (value === null || value === undefined || value === '') return null
  const date = value instanceof Date ? value : new Date(value)
  return Number.isNaN(date.getTime()) ? null : date
}
export const statusLabel = (s: { inactive: boolean; lowScore: boolean }) => s.inactive
  ? 'Inactivo >7 días'
  : s.lowScore
    ? `En alerta <${ALERT_PERCENT}%`
    : 'Activo'
export const completionStatus = (p: { completed: boolean }) => (p.completed ? 'Completada' : 'Pendiente')
export const percentOrNull = (summary: AttemptSummary | null | undefined) => percent(summary?.evaluable)

export const STUDENT_HEADERS = [
  'Alumno', 'Correo', 'Estado', 'Fecha de ingreso', 'Intentos completados', 'Intentos en progreso',
  'Último puntaje evaluable', 'Último % evaluable', 'Mejor puntaje evaluable', 'Mejor % evaluable',
  'Promedio % evaluable', 'Promedio inglés diagnóstico %', 'Promedio duración (min)',
  'Prácticas asignadas completadas', 'Prácticas pendientes', '% cumplimiento asignaciones',
  'Área más débil', 'Última actividad', 'Notas visibles', 'Notas totales',
]

export function compliance(s: { assignmentsCompleted: number; assignmentsTotal: number }) {
  return s.assignmentsTotal ? round1((s.assignmentsCompleted / s.assignmentsTotal) * 100) : null
}

export function studentValues(s: StudentReportRow, areaHeaders: AreaHeader[]): Cell[] {
  const compliancePercent = compliance(s)
  return [
    s.name, s.email, statusLabel(s), dateCell(s.joinedAt), s.completedAttempts, s.inProgressAttempts,
    s.lastScore, s.lastAttempt?.percent ?? null, s.bestScore, s.bestPercent, s.avgPercent, s.englishPercent,
    fmtMinutes(s.avgDurationSeconds), s.assignmentsCompleted, Math.max(0, s.assignmentsTotal - s.assignmentsCompleted),
    compliancePercent, s.weakestArea, dateCell(s.lastActivity), s.notesVisible, s.notesTotal,
    ...areaHeaders.map((a) => s.areaPercents.get(a.slug) ?? null),
  ]
}
