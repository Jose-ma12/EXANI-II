import { Router, type Request, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import { COL, col, nowIso, type AssignmentDoc, type AttemptDoc, type ClassroomDoc, type ClassroomMemberDoc, type TeacherNoteDoc } from '../db/collections.js'
import { requireAuth, requireRole } from '../middleware/auth.js'
import {
  assignmentCreateSchema, assignmentPatchSchema, classroomCreateSchema, classroomPatchSchema, noteCreateSchema, notePatchSchema,
} from '../schemas/teacherSchemas.js'
import {
  aggregateAccuracy, attemptPercent, getAttemptsForUsers, isClosedAttempt, percent, type AttemptLite,
} from '../services/attemptStats.js'
import { getBank } from '../services/bank.js'
import {
  assignmentProgress, createClassroom, getActiveMember, getManagedClassroom, listActiveMembers, listAssignments,
  regenerateJoinCode, removeMember, shapeAssignment, shapeClassroom,
} from '../services/classrooms.js'
import { validateModuleSelection } from '../services/examBuilder.js'
import { scoreAttempt } from '../services/scoring.js'
import { getUsersBasic, type UserBasic } from '../services/users.js'
import { toCsv } from '../utils/csv.js'

export const teacherRoutes = Router()
teacherRoutes.use('/teacher', requireAuth, requireRole('teacher', 'admin'))

const DAY_MS = 24 * 60 * 60 * 1000
const INACTIVE_AFTER_MS = 7 * DAY_MS
const ALERT_PERCENT = 60

const NOT_FOUND = { error: 'Grupo no encontrado.' }
const STUDENT_NOT_FOUND = { error: 'El alumno no pertenece a este grupo.' }

function parseUserId(value: string) {
  return /^\d{1,9}$/.test(value) ? Number(value) : null
}

const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null)

async function managedOr404(req: Request, res: Response) {
  const classroom = await getManagedClassroom(req.user!, String(req.params.id))
  if (!classroom) res.status(404).json(NOT_FOUND)
  return classroom
}

function studentRow(member: ClassroomMemberDoc, user: UserBasic | undefined, attempts: AttemptLite[], assignments: AssignmentDoc[], now: number) {
  const closed = attempts.filter(isClosedAttempt)
  const scores = closed.map((a) => attemptPercent(a.summary)).filter((p): p is number => p !== null)
  const lastActivity = Math.max(Date.parse(member.joinedAt), ...attempts.map((a) => a.submittedAt ?? a.startedAt))
  const last = attempts[0]
  const avgPercent = mean(scores)
  const inactive = now - lastActivity > INACTIVE_AFTER_MS
  const lowScore = avgPercent !== null && avgPercent < ALERT_PERCENT
  const active = assignments.filter((a) => a.isActive)
  return {
    id: member.studentId,
    name: user?.name ?? 'Usuario eliminado',
    email: user?.email ?? '',
    joinedAt: member.joinedAt,
    completedAttempts: closed.length,
    avgPercent,
    bestPercent: scores.length ? Math.max(...scores) : null,
    lastAttempt: last ? { id: last.id, mode: last.mode, status: last.status, startedAt: last.startedAt, percent: attemptPercent(last.summary) } : null,
    lastActivity: new Date(lastActivity).toISOString(),
    inactive,
    lowScore,
    alert: inactive || lowScore,
    assignmentsCompleted: active.filter((a) => assignmentProgress(a, attempts).completed).length,
    assignmentsTotal: active.length,
  }
}

async function loadClassroomData(classroom: ClassroomDoc) {
  const members = await listActiveMembers(classroom.id)
  const ids = members.map((m) => m.studentId)
  const [users, attemptsByUser, assignments] = await Promise.all([getUsersBasic(ids), getAttemptsForUsers(ids), listAssignments(classroom.id)])
  const now = Date.now()
  const students = members
    .map((m) => studentRow(m, users.get(m.studentId), attemptsByUser.get(m.studentId) ?? [], assignments, now))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
  return { members, users, attemptsByUser, assignments, students }
}

// ---------------------------------------------------------------- classrooms
teacherRoutes.get('/teacher/classrooms', async (req, res) => {
  const user = req.user!
  const snap = user.role === 'admin'
    ? await col(COL.classrooms).get()
    : await col(COL.classrooms).where('teacherId', '==', user.id).get()
  const classrooms = snap.docs.map((d) => d.data() as ClassroomDoc)
    .sort((a, b) => Number(b.isActive) - Number(a.isActive) || b.createdAt.localeCompare(a.createdAt))
  const teachers = await getUsersBasic(classrooms.map((c) => c.teacherId))
  res.json({ items: classrooms.map((c) => shapeClassroom(c, teachers.get(c.teacherId)?.name)) })
})

teacherRoutes.post('/teacher/classrooms', async (req, res) => {
  const input = classroomCreateSchema.parse(req.body)
  const classroom = await createClassroom(req.user!.id, input.name, input.description)
  res.status(201).json({ classroom: shapeClassroom(classroom, req.user!.name) })
})

teacherRoutes.patch('/teacher/classrooms/:id', async (req, res) => {
  const input = classroomPatchSchema.parse(req.body)
  let classroom = await managedOr404(req, res)
  if (!classroom) return
  const patch: Partial<ClassroomDoc> = { updatedAt: nowIso() }
  if (input.name !== undefined) patch.name = input.name
  if (input.description !== undefined) patch.description = input.description
  if (input.isActive !== undefined) {
    patch.isActive = input.isActive
    patch.archivedAt = input.isActive ? null : nowIso()
  }
  await col(COL.classrooms).doc(classroom.id).update(patch)
  classroom = { ...classroom, ...patch }
  if (input.regenerateCode) classroom = await regenerateJoinCode(classroom)
  const teachers = await getUsersBasic([classroom.teacherId])
  res.json({ classroom: shapeClassroom(classroom, teachers.get(classroom.teacherId)?.name) })
})

teacherRoutes.delete('/teacher/classrooms/:id/members/:studentId', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const studentId = parseUserId(String(req.params.studentId))
  if (studentId === null || !(await removeMember(classroom.id, studentId))) return res.status(404).json(STUDENT_NOT_FOUND)
  res.json({ ok: true })
})

// ---------------------------------------------------------------- dashboard
teacherRoutes.get('/teacher/classrooms/:id/overview', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const { attemptsByUser, students } = await loadClassroomData(classroom)
  const closed = [...attemptsByUser.values()].flat().filter(isClosedAttempt)
  const evaluable = closed.filter((a) => (a.summary?.evaluable.total ?? 0) > 0)
  const withEnglish = closed.filter((a) => (a.summary?.english?.total ?? 0) > 0)
  const durations = closed.map((a) => a.summary?.durationSeconds).filter((d): d is number => typeof d === 'number')
  res.json({
    classroom: shapeClassroom(classroom),
    kpis: {
      activeStudents: students.length,
      completedAttempts: closed.length,
      avgEvaluablePercent: mean(evaluable.map((a) => percent(a.summary!.evaluable)!)),
      avgIndex: mean(evaluable.map((a) => a.estimatedIndex).filter((x): x is number => typeof x === 'number')),
      avgEnglishPercent: mean(withEnglish.map((a) => percent(a.summary!.english)!)),
      avgDurationSeconds: durations.length ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length) : null,
      inactiveStudents: students.filter((s) => s.inactive).length,
      alertStudents: students.filter((s) => s.alert).length,
    },
    ...aggregateAccuracy(closed),
    students,
  })
})

teacherRoutes.get('/teacher/classrooms/:id/students/:studentId', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const studentId = parseUserId(String(req.params.studentId))
  const member = studentId === null ? undefined : await getActiveMember(classroom.id, studentId)
  if (!member) return res.status(404).json(STUDENT_NOT_FOUND)

  const [users, attemptsByUser, assignments, notesSnap] = await Promise.all([
    getUsersBasic([member.studentId]),
    getAttemptsForUsers([member.studentId]),
    listAssignments(classroom.id),
    col(COL.teacherNotes).where('studentId', '==', member.studentId).get(),
  ])
  const attempts = attemptsByUser.get(member.studentId) ?? []
  const closed = attempts.filter(isClosedAttempt)
  const notes = notesSnap.docs.map((d) => d.data() as TeacherNoteDoc)
    .filter((n) => n.classroomId === classroom.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))

  res.json({
    student: studentRow(member, users.get(member.studentId), attempts, assignments, Date.now()),
    attempts: attempts.map((a) => ({
      id: a.id, mode: a.mode, status: a.status, startedAt: a.startedAt, submittedAt: a.submittedAt,
      selectedModuleSlugs: a.selectedModuleSlugs, includeEnglish: a.includeEnglish, assignmentId: a.assignmentId,
      estimatedIndex: a.estimatedIndex, percent: attemptPercent(a.summary), englishPercent: percent(a.summary?.english),
      durationSeconds: a.summary?.durationSeconds ?? null, reviewable: isClosedAttempt(a),
    })),
    evolution: closed
      .filter((a) => a.submittedAt)
      .sort((a, b) => a.submittedAt! - b.submittedAt!)
      .map((a) => ({ attemptId: a.id, date: new Date(a.submittedAt!).toISOString(), percent: attemptPercent(a.summary), estimatedIndex: a.estimatedIndex })),
    ...aggregateAccuracy(closed),
    notes: notes.map(shapeNote),
    assignments: assignments.filter((a) => a.isActive).map((a) => ({ ...shapeAssignment(a), ...assignmentProgress(a, attempts) })),
  })
})

teacherRoutes.get('/teacher/classrooms/:id/students/:studentId/attempts/:attemptId', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const studentId = parseUserId(String(req.params.studentId))
  if (studentId === null || !(await getActiveMember(classroom.id, studentId))) return res.status(404).json(STUDENT_NOT_FOUND)
  const attemptId = String(req.params.attemptId)
  const snap = attemptId.includes('/') ? null : await col(COL.attempts).doc(attemptId).get()
  const attempt = snap?.exists ? (snap.data() as AttemptDoc) : undefined
  if (!attempt || Number(attempt.user_id) !== studentId) return res.status(404).json({ error: 'Intento no encontrado.' })
  // Answers and explanations are only revealed for finalized attempts (same rule as for the student)
  if (!isClosedAttempt(attempt)) return res.status(409).json({ error: 'El intento sigue abierto; podrás revisarlo cuando el alumno lo termine.' })
  res.json({
    attempt: {
      id: attempt.id, mode: attempt.mode, status: attempt.status, startedAt: attempt.started_at, submittedAt: attempt.submitted_at,
      selectedModuleSlugs: attempt.selected_module_slugs, includeEnglish: attempt.include_english, estimatedIndex: attempt.estimated_index,
    },
    report: scoreAttempt(attempt, await getBank()),
  })
})

// ---------------------------------------------------------------- assignments
async function checkAssignmentConfig(config: AssignmentDoc['config']) {
  const v = await validateModuleSelection(config.mode, config.selectedModuleSlugs)
  return v.ok ? { ...config, selectedModuleSlugs: v.normalized } : v.message
}

teacherRoutes.get('/teacher/classrooms/:id/assignments', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const { assignments, attemptsByUser, students } = await loadClassroomData(classroom)
  res.json({
    items: assignments.map((a) => {
      const progress = students.map((s) => ({ studentId: s.id, name: s.name, ...assignmentProgress(a, attemptsByUser.get(s.id) ?? []) }))
      return { ...shapeAssignment(a), completedCount: progress.filter((p) => p.completed).length, totalStudents: students.length, students: progress }
    }),
  })
})

teacherRoutes.post('/teacher/classrooms/:id/assignments', async (req, res) => {
  const input = assignmentCreateSchema.parse(req.body)
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const config = await checkAssignmentConfig(input.config)
  if (typeof config === 'string') return res.status(400).json({ error: config })
  const now = nowIso()
  const assignment: AssignmentDoc = {
    id: randomUUID(), classroomId: classroom.id, teacherId: classroom.teacherId, title: input.title, description: input.description,
    config, dueDate: input.dueDate ?? null, isActive: true, createdAt: now, updatedAt: now,
  }
  await col(COL.assignments).doc(assignment.id).set(assignment)
  res.status(201).json({ assignment: shapeAssignment(assignment) })
})

async function managedAssignment(req: Request, res: Response) {
  const classroom = await managedOr404(req, res)
  if (!classroom) return undefined
  const id = String(req.params.assignmentId)
  const snap = id.includes('/') ? null : await col(COL.assignments).doc(id).get()
  const assignment = snap?.exists ? (snap.data() as AssignmentDoc) : undefined
  if (!assignment || assignment.classroomId !== classroom.id) {
    res.status(404).json({ error: 'Práctica no encontrada.' })
    return undefined
  }
  return assignment
}

teacherRoutes.patch('/teacher/classrooms/:id/assignments/:assignmentId', async (req, res) => {
  const input = assignmentPatchSchema.parse(req.body)
  const assignment = await managedAssignment(req, res)
  if (!assignment) return
  const patch: Partial<AssignmentDoc> = { updatedAt: nowIso() }
  if (input.title !== undefined) patch.title = input.title
  if (input.description !== undefined) patch.description = input.description
  if (input.dueDate !== undefined) patch.dueDate = input.dueDate
  if (input.isActive !== undefined) patch.isActive = input.isActive
  if (input.config) {
    const config = await checkAssignmentConfig(input.config)
    if (typeof config === 'string') return res.status(400).json({ error: config })
    patch.config = config
  }
  await col(COL.assignments).doc(assignment.id).update(patch)
  res.json({ assignment: shapeAssignment({ ...assignment, ...patch }) })
})

teacherRoutes.delete('/teacher/classrooms/:id/assignments/:assignmentId', async (req, res) => {
  const assignment = await managedAssignment(req, res)
  if (!assignment) return
  // Only the assignment is removed; attempts that fulfilled it keep existing as normal history
  await col(COL.assignments).doc(assignment.id).delete()
  res.json({ ok: true })
})

// ---------------------------------------------------------------- notes
function shapeNote(n: TeacherNoteDoc) {
  return {
    id: n.id, classroomId: n.classroomId, studentId: n.studentId, attemptId: n.attemptId, content: n.content,
    visibleToStudent: n.visibleToStudent, createdAt: n.createdAt, updatedAt: n.updatedAt,
  }
}

teacherRoutes.post('/teacher/classrooms/:id/students/:studentId/notes', async (req, res) => {
  const input = noteCreateSchema.parse(req.body)
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const studentId = parseUserId(String(req.params.studentId))
  if (studentId === null || !(await getActiveMember(classroom.id, studentId))) return res.status(404).json(STUDENT_NOT_FOUND)
  if (input.attemptId) {
    const snap = input.attemptId.includes('/') ? null : await col(COL.attempts).doc(input.attemptId).get()
    if (!snap?.exists || Number(snap.get('user_id')) !== studentId) return res.status(404).json({ error: 'Intento no encontrado.' })
  }
  const now = nowIso()
  const note: TeacherNoteDoc = {
    id: randomUUID(), classroomId: classroom.id, teacherId: req.user!.id, studentId, attemptId: input.attemptId ?? null,
    content: input.content, visibleToStudent: input.visibleToStudent, createdAt: now, updatedAt: now,
  }
  await col(COL.teacherNotes).doc(note.id).set(note)
  res.status(201).json({ note: shapeNote(note) })
})

async function managedNote(req: Request, res: Response) {
  const id = String(req.params.noteId)
  const snap = id.includes('/') ? null : await col(COL.teacherNotes).doc(id).get()
  const note = snap?.exists ? (snap.data() as TeacherNoteDoc) : undefined
  // A teacher may only touch notes written in classrooms they manage
  const allowed = note && (req.user!.role === 'admin' || (await getManagedClassroom(req.user!, note.classroomId)))
  if (!note || !allowed) {
    res.status(404).json({ error: 'Nota no encontrada.' })
    return undefined
  }
  return note
}

teacherRoutes.patch('/teacher/notes/:noteId', async (req, res) => {
  const input = notePatchSchema.parse(req.body)
  const note = await managedNote(req, res)
  if (!note) return
  const patch: Partial<TeacherNoteDoc> = { updatedAt: nowIso() }
  if (input.content !== undefined) patch.content = input.content
  if (input.visibleToStudent !== undefined) patch.visibleToStudent = input.visibleToStudent
  await col(COL.teacherNotes).doc(note.id).update(patch)
  res.json({ note: shapeNote({ ...note, ...patch }) })
})

teacherRoutes.delete('/teacher/notes/:noteId', async (req, res) => {
  const note = await managedNote(req, res)
  if (!note) return
  await col(COL.teacherNotes).doc(note.id).delete()
  res.json({ ok: true })
})

// ---------------------------------------------------------------- export
const fmtPercent = (p: number | null) => (p === null ? '' : p.toFixed(1))
const fmtDate = (iso: string | null) => (iso ? new Date(iso).toLocaleString('es-MX', { timeZone: 'America/Mexico_City' }) : '')

teacherRoutes.get('/teacher/classrooms/:id/export.csv', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const { attemptsByUser, students } = await loadClassroomData(classroom)
  const rows: unknown[][] = [[
    'Grupo', 'Alumno', 'Correo', 'Ingreso al grupo', 'Intentos finalizados', 'Promedio evaluable (%)', 'Mejor resultado (%)',
    'Promedio inglés diagnóstico (%)', 'Última actividad', 'Prácticas completadas', 'Prácticas asignadas', 'Estado',
  ]]
  for (const s of students) {
    const closed = (attemptsByUser.get(s.id) ?? []).filter(isClosedAttempt)
    const english = mean(closed.map((a) => percent(a.summary?.english)).filter((p): p is number => p !== null))
    const status = s.inactive && s.lowScore ? 'Inactivo y bajo 60%' : s.inactive ? 'Inactivo' : s.lowScore ? 'Bajo 60%' : 'Al corriente'
    rows.push([
      classroom.name, s.name, s.email, fmtDate(s.joinedAt), s.completedAttempts, fmtPercent(s.avgPercent), fmtPercent(s.bestPercent),
      fmtPercent(english), fmtDate(s.lastActivity), s.assignmentsCompleted, s.assignmentsTotal, status,
    ])
  }
  const slug = classroom.name.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w]+/g, '-').replace(/^-|-$/g, '').toLowerCase() || 'grupo'
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', `attachment; filename="grupo-${slug}.csv"`)
  res.setHeader('Cache-Control', 'no-store')
  res.send(toCsv(rows))
})
