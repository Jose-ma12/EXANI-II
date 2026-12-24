import { Router, type Request, type Response } from 'express'
import { randomUUID } from 'node:crypto'
import { COL, col, nowIso, type AssignmentDoc, type AttemptDoc, type ClassroomDoc, type TeacherNoteDoc } from '../db/collections.js'
import { requireAuth, requireRole } from '../middleware/auth.js'
import {
  assignmentCreateSchema, assignmentPatchSchema, classroomCreateSchema, classroomPatchSchema, noteCreateSchema, notePatchSchema,
} from '../schemas/teacherSchemas.js'
import { aggregateAccuracy, attemptPercent, isClosedAttempt, percent } from '../services/attemptStats.js'
import { getBank } from '../services/bank.js'
import {
  assignmentProgress, createClassroom, deleteClassroomData, getActiveMember, getManagedClassroom, loadClassroomData, loadStudentData,
  mean, regenerateJoinCode, removeMember, shapeAssignment, shapeClassroom, studentRow,
} from '../services/classrooms.js'
import { validateModuleSelection } from '../services/examBuilder.js'
import {
  buildClassroomReport, buildStudentReport, classroomCsv, classroomXlsx, studentCsv, studentXlsx,
} from '../services/teacherReports.js'
import { scoreAttempt } from '../services/scoring.js'
import { getAttemptSnapshot } from '../services/attemptSnapshot.js'
import { dueDay, isPastDue } from '../utils/mexicoDate.js'
import { getUsersBasic } from '../services/users.js'

export const teacherRoutes = Router()
teacherRoutes.use('/teacher', requireAuth, requireRole('teacher', 'admin'))

const NOT_FOUND = { error: 'Grupo no encontrado.' }
const STUDENT_NOT_FOUND = { error: 'El alumno no pertenece a este grupo.' }

function parseUserId(value: string) {
  return /^\d{1,9}$/.test(value) ? Number(value) : null
}

async function managedOr404(req: Request, res: Response) {
  const classroom = await getManagedClassroom(req.user!, String(req.params.id))
  if (!classroom) res.status(404).json(NOT_FOUND)
  return classroom
}

function studentRows(data: Awaited<ReturnType<typeof loadClassroomData>>, now = Date.now()) {
  return data.members
    .map((m) => studentRow(m, data.users.get(m.studentId), data.attemptsByUser.get(m.studentId) ?? [], data.assignments, now))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'))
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
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const patch: Partial<ClassroomDoc> = { updatedAt: nowIso() }
  if (input.name !== undefined) patch.name = input.name
  if (input.description !== undefined) patch.description = input.description
  if (input.isActive !== undefined) {
    patch.isActive = input.isActive
    patch.archivedAt = input.isActive ? null : nowIso()
  }
  await col(COL.classrooms).doc(classroom.id).update(patch)
  let updated: ClassroomDoc = { ...classroom, ...patch }
  if (input.regenerateCode) updated = await regenerateJoinCode(updated)
  const teachers = await getUsersBasic([updated.teacherId])
  res.json({ classroom: shapeClassroom(updated, teachers.get(updated.teacherId)?.name) })
})

// Only archived classrooms can be deleted (its teacher or an admin); students keep their accounts and attempts
teacherRoutes.delete('/teacher/classrooms/:id', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  if (classroom.isActive) return res.status(409).json({ error: 'Archiva el grupo antes de eliminarlo definitivamente.' })
  await deleteClassroomData(classroom.id)
  res.json({ ok: true })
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
  const data = await loadClassroomData(classroom)
  const students = studentRows(data)
  const closed = [...data.attemptsByUser.values()].flat().filter(isClosedAttempt)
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
  const data = studentId === null ? undefined : await loadStudentData(classroom.id, studentId)
  if (!data) return res.status(404).json(STUDENT_NOT_FOUND)

  const attempts = data.attempts
  const closed = attempts.filter(isClosedAttempt)
  const notes = data.notes

  res.json({
    student: studentRow(data.member, data.user, attempts, data.assignments, Date.now()),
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
    assignments: data.assignments.filter((a) => a.isActive).map((a) => ({ ...shapeAssignment(a), ...assignmentProgress(a, attempts) })),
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
    report: scoreAttempt(attempt, await getBank(), await getAttemptSnapshot(attempt.id)),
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
  const data = await loadClassroomData(classroom)
  const students = studentRows(data)
  res.json({
    items: data.assignments.map((a) => {
      const progress = students.map((s) => ({ studentId: s.id, name: s.name, ...assignmentProgress(a, data.attemptsByUser.get(s.id) ?? []) }))
      return { ...shapeAssignment(a), completedCount: progress.filter((p) => p.completed).length, totalStudents: students.length, students: progress }
    }),
  })
})

const PAST_DUE = 'La fecha límite no puede ser anterior a hoy (hora de Ciudad de México).'
const pastDue = (res: Response) => res.status(400).json({ error: PAST_DUE, issues: [{ path: 'dueDate', message: PAST_DUE }] })

teacherRoutes.post('/teacher/classrooms/:id/assignments', async (req, res) => {
  const input = assignmentCreateSchema.parse(req.body)
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  if (isPastDue(input.dueDate)) return pastDue(res)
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
  if (input.dueDate !== undefined) {
    // Keeping the date it already had is allowed even once it has passed; a new date cannot be in the past
    const unchanged = !!input.dueDate && !!assignment.dueDate && dueDay(input.dueDate) === dueDay(assignment.dueDate)
    if (!unchanged && isPastDue(input.dueDate)) return pastDue(res)
    patch.dueDate = input.dueDate
  }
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

function fileStem(value: string) {
  return value.trim().replace(/[\\/:*?"<>|\r\n]+/g, '-').replace(/\s+/g, ' ').slice(0, 90) || 'reporte'
}

function downloadHeaders(res: Response, filename: string, contentType: string) {
  const ascii = filename.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '_').replace(/["\\;\r\n]/g, '_')
  res.setHeader('Content-Type', contentType)
  res.setHeader('Content-Disposition', `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename).replace(/'/g, '%27')}`)
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
}

const CSV_TYPE = 'text/csv; charset=utf-8'
const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'

teacherRoutes.get('/teacher/classrooms/:id/export.csv', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const data = await loadClassroomData(classroom)
  const teachers = await getUsersBasic([classroom.teacherId])
  const report = buildClassroomReport(classroom, teachers.get(classroom.teacherId)?.name ?? '', data)
  downloadHeaders(res, `${fileStem(classroom.name)} - reporte grupo.csv`, CSV_TYPE)
  res.send(classroomCsv(report))
})

teacherRoutes.get('/teacher/classrooms/:id/export.xlsx', async (req, res) => {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const data = await loadClassroomData(classroom)
  const teachers = await getUsersBasic([classroom.teacherId])
  const report = buildClassroomReport(classroom, teachers.get(classroom.teacherId)?.name ?? '', data)
  downloadHeaders(res, `${fileStem(classroom.name)} - reporte grupo.xlsx`, XLSX_TYPE)
  res.send(await classroomXlsx(report))
})

async function studentExport(req: Request, res: Response, format: 'csv' | 'xlsx') {
  const classroom = await managedOr404(req, res)
  if (!classroom) return
  const studentId = parseUserId(String(req.params.studentId))
  const data = studentId === null ? undefined : await loadStudentData(classroom.id, studentId)
  if (!data) return res.status(404).json(STUDENT_NOT_FOUND)
  const teachers = await getUsersBasic([classroom.teacherId])
  const report = buildStudentReport(classroom, data, teachers.get(classroom.teacherId)?.name ?? '')
  const extension = format === 'csv' ? 'csv' : 'xlsx'
  downloadHeaders(res, `${fileStem(classroom.name)} - ${fileStem(data.user?.name ?? `alumno-${studentId}`)}.${extension}`, format === 'csv' ? CSV_TYPE : XLSX_TYPE)
  res.send(format === 'csv' ? studentCsv(report) : await studentXlsx(report))
}

teacherRoutes.get('/teacher/classrooms/:id/students/:studentId/export.csv', async (req, res) => {
  await studentExport(req, res, 'csv')
})

teacherRoutes.get('/teacher/classrooms/:id/students/:studentId/export.xlsx', async (req, res) => {
  await studentExport(req, res, 'xlsx')
})

teacherRoutes.get('/teacher/classrooms/:id/students/:studentId/export', async (req, res) => {
  const format = String(req.query.format ?? '').toLowerCase() === 'csv' ? 'csv' : 'xlsx'
  await studentExport(req, res, format)
})
