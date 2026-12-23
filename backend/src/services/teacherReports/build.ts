import type { AssignmentDoc, ClassroomDoc, TeacherNoteDoc } from '../../db/collections.js'
import { aggregateAccuracy, isClosedAttempt, percent, type AttemptLite } from '../attemptStats.js'
import { assignmentProgress, mean, studentRow } from '../classrooms.js'
import { completionStatus, fmtDate, fmtMinutes, fmtPercent, percentOrNull, type AreaHeader } from './format.js'

/* Report data for a classroom or one student, computed from the dashboard data (no extra reads). */

export type ClassroomReportData = {
  members: Awaited<ReturnType<typeof import('../classrooms.js')['loadClassroomData']>>['members']
  users: Awaited<ReturnType<typeof import('../classrooms.js')['loadClassroomData']>>['users']
  attemptsByUser: Awaited<ReturnType<typeof import('../classrooms.js')['loadClassroomData']>>['attemptsByUser']
  assignments: AssignmentDoc[]
  notes: TeacherNoteDoc[]
}

export type StudentReportRow = ReturnType<typeof studentRow> & {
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
  teacherName: string
  exportedAt: Date
  student: StudentReportRow
  attempts: AttemptLite[]
  assignments: (AssignmentDoc & ReturnType<typeof assignmentProgress> & { status: string; completionDate: Date | null })[]
  accuracy: ReturnType<typeof aggregateAccuracy>
  notes: TeacherNoteDoc[]
}

const maxOrNull = (xs: number[]) => (xs.length ? Math.max(...xs) : null)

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
    'En alerta (inactivos o <60%)': students.filter((s) => s.lowScore || s.inactive).length,
    'Intentos finalizados': closed.length,
    'Promedio evaluable %': mean(evaluable.map((a) => percentOrNull(a.summary)!).filter((p): p is number => p !== null)),
    'Mejor promedio': maxOrNull(students.map((s) => s.avgPercent).filter((p): p is number => p !== null)),
    'Promedio inglés diagnóstico %': mean(english.map((a) => percent(a.summary?.english)!).filter((p): p is number => p !== null)),
    'Tiempo promedio (min)': fmtMinutes(mean(durations)),
    'Top áreas más débiles': accuracy.areas.slice(0, 5).map((a) => `${a.areaName} (${fmtPercent(a.percent)}%)`).join(' · ') || '',
  }

  return { classroom, teacherName, exportedAt, students, areaHeaders, summary, attemptsByUser: data.attemptsByUser, assignments: data.assignments, accuracy }
}

export function buildStudentReport(
  classroom: ClassroomDoc,
  data: NonNullable<Awaited<ReturnType<typeof import('../classrooms.js')['loadStudentData']>>>,
  teacherName = '',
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
  return { classroom, teacherName, exportedAt, student, attempts: data.attempts, assignments, accuracy: aggregateAccuracy(closed), notes: data.notes }
}
