import { Router } from 'express'
import { COL, col, nowIso, type AssignmentDoc, type ClassroomDoc, type ClassroomMemberDoc, type TeacherNoteDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { requireAuth } from '../middleware/auth.js'
import { joinClassroomSchema } from '../schemas/teacherSchemas.js'
import { getAttemptsForUsers } from '../services/attemptStats.js'
import { assignmentProgress, JOIN_CODE_LENGTH, memberId, normalizeJoinCode, removeMember, shapeAssignment } from '../services/classrooms.js'
import { getUsersBasic } from '../services/users.js'

export const studentRoutes = Router()
studentRoutes.use('/student', requireAuth)

class JoinError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

/** Active memberships of the current user with their (still active) classrooms. */
async function myClassrooms(userId: number) {
  const snap = await col(COL.classroomMembers).where('studentId', '==', userId).get()
  const members = snap.docs.map((d) => d.data() as ClassroomMemberDoc).filter((m) => m.status === 'active')
  if (members.length === 0) return []
  const classroomSnaps = await db.getAll(...members.map((m) => col(COL.classrooms).doc(m.classroomId)))
  const classrooms = new Map(classroomSnaps.filter((s) => s.exists).map((s) => [s.id, s.data() as ClassroomDoc]))
  return members
    .filter((m) => classrooms.get(m.classroomId)?.isActive)
    .map((m) => ({ member: m, classroom: classrooms.get(m.classroomId)! }))
}

studentRoutes.get('/student/classrooms', async (req, res) => {
  const list = await myClassrooms(req.user!.id)
  const teachers = await getUsersBasic(list.map((x) => x.classroom.teacherId))
  res.json({
    items: list.map(({ member, classroom }) => ({
      id: classroom.id, name: classroom.name, description: classroom.description,
      teacherName: teachers.get(classroom.teacherId)?.name ?? 'Docente', joinedAt: member.joinedAt,
    })),
  })
})

studentRoutes.post('/student/classrooms/join', async (req, res) => {
  const { joinCode } = joinClassroomSchema.parse(req.body)
  const code = normalizeJoinCode(joinCode)
  const user = req.user!
  if (code.length !== JOIN_CODE_LENGTH) return res.status(404).json({ error: 'Código de grupo no válido.' })
  try {
    const result = await db.runTransaction(async (tx) => {
      const codeSnap = await tx.get(col(COL.classroomCodes).doc(code))
      if (!codeSnap.exists) throw new JoinError(404, 'Código de grupo no válido.')
      const classroomRef = col(COL.classrooms).doc(String(codeSnap.get('classroomId')))
      const memberRef = col(COL.classroomMembers).doc(memberId(classroomRef.id, user.id))
      const [classroomSnap, memberSnap] = await Promise.all([tx.get(classroomRef), tx.get(memberRef)])
      const classroom = classroomSnap.data() as ClassroomDoc | undefined
      if (!classroom || classroom.joinCode !== code) throw new JoinError(404, 'Código de grupo no válido.')
      if (!classroom.isActive) throw new JoinError(409, 'Este grupo ya no acepta alumnos.')
      if (classroom.teacherId === user.id) throw new JoinError(400, 'No puedes unirte a un grupo que tú administras.')
      const existing = memberSnap.data() as ClassroomMemberDoc | undefined
      // Idempotent: joining twice keeps the original membership
      if (existing?.status === 'active') return { classroom, member: existing, alreadyMember: true }
      const member: ClassroomMemberDoc = {
        id: memberRef.id, classroomId: classroom.id, studentId: user.id, teacherId: classroom.teacherId,
        joinedAt: nowIso(), status: 'active', removedAt: null,
      }
      tx.set(memberRef, member)
      tx.update(classroomRef, { studentCount: Number(classroom.studentCount ?? 0) + 1 })
      return { classroom, member, alreadyMember: false }
    })
    const teachers = await getUsersBasic([result.classroom.teacherId])
    res.status(result.alreadyMember ? 200 : 201).json({
      ok: true,
      alreadyMember: result.alreadyMember,
      classroom: {
        id: result.classroom.id, name: result.classroom.name, description: result.classroom.description,
        teacherName: teachers.get(result.classroom.teacherId)?.name ?? 'Docente', joinedAt: result.member.joinedAt,
      },
    })
  } catch (err) {
    if (err instanceof JoinError) return res.status(err.status).json({ error: err.message })
    throw err
  }
})

studentRoutes.delete('/student/classrooms/:classroomId/leave', async (req, res) => {
  const classroomId = String(req.params.classroomId)
  // Only the membership changes; the student keeps every attempt and their history
  if (classroomId.includes('/') || !(await removeMember(classroomId, req.user!.id))) {
    return res.status(404).json({ error: 'No perteneces a ese grupo.' })
  }
  res.json({ ok: true })
})

studentRoutes.get('/student/assignments', async (req, res) => {
  const userId = req.user!.id
  const list = await myClassrooms(userId)
  if (list.length === 0) return res.json({ items: [] })
  const names = new Map(list.map((x) => [x.classroom.id, x.classroom.name]))
  const ids = [...names.keys()]
  const assignments: AssignmentDoc[] = []
  for (let i = 0; i < ids.length; i += 30) {
    const snap = await col(COL.assignments).where('classroomId', 'in', ids.slice(i, i + 30)).get()
    assignments.push(...snap.docs.map((d) => d.data() as AssignmentDoc).filter((a) => a.isActive))
  }
  const attempts = (await getAttemptsForUsers([userId])).get(userId) ?? []
  res.json({
    items: assignments
      .sort((a, b) => (a.dueDate ?? '9999').localeCompare(b.dueDate ?? '9999') || b.createdAt.localeCompare(a.createdAt))
      .map((a) => {
        const progress = assignmentProgress(a, attempts)
        return { ...shapeAssignment(a), classroomName: names.get(a.classroomId) ?? '', status: progress.completed ? 'completada' : 'pendiente', ...progress }
      }),
  })
})

studentRoutes.get('/student/feedback', async (req, res) => {
  const userId = req.user!.id
  const snap = await col(COL.teacherNotes).where('studentId', '==', userId).get()
  // Private notes never leave the server
  const notes = snap.docs.map((d) => d.data() as TeacherNoteDoc)
    .filter((n) => n.visibleToStudent === true && n.studentId === userId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  const classroomSnaps = notes.length ? await db.getAll(...[...new Set(notes.map((n) => n.classroomId))].map((id) => col(COL.classrooms).doc(id))) : []
  const classrooms = new Map(classroomSnaps.filter((s) => s.exists).map((s) => [s.id, s.data() as ClassroomDoc]))
  const teachers = await getUsersBasic(notes.map((n) => n.teacherId))
  res.json({
    items: notes.map((n) => ({
      id: n.id, content: n.content, attemptId: n.attemptId, createdAt: n.createdAt, updatedAt: n.updatedAt,
      classroomName: classrooms.get(n.classroomId)?.name ?? '', teacherName: teachers.get(n.teacherId)?.name ?? 'Docente',
    })),
  })
})
