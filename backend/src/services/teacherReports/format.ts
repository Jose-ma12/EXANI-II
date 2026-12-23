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
const MEXICO_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Mexico_City', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
})
/**
 * Excel stores dates without a time zone and exceljs writes the UTC fields, so each date is shifted to the
 * Mexico City wall time first: Excel then shows the same day and time as the CSV.
 */
export function mexicoWallTime(date: Date): Date {
  const p = Object.fromEntries(MEXICO_PARTS.formatToParts(date).map((x) => [x.type, Number(x.value)]))
  return new Date(Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!, date.getUTCMilliseconds()))
}
export const ATTEMPT_STATUS_LABELS: Record<string, string> = {
  completed: 'Completado',
  expired: 'Expirado',
  in_progress: 'En curso',
  paused: 'Pausado',
}
export const attemptStatusLabel = (status: string) => ATTEMPT_STATUS_LABELS[status] ?? status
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
    s.lastScore, s.lastFinishedPercent, s.bestScore, s.bestPercent, s.avgPercent, s.englishPercent,
    fmtMinutes(s.avgDurationSeconds), s.assignmentsCompleted, Math.max(0, s.assignmentsTotal - s.assignmentsCompleted),
    compliancePercent, s.weakestArea, dateCell(s.lastActivity), s.notesVisible, s.notesTotal,
    ...areaHeaders.map((a) => s.areaPercents.get(a.slug) ?? null),
  ]
}
