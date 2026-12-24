import { randomInt, randomUUID } from 'node:crypto'
import type { Transaction } from 'firebase-admin/firestore'
import { COL, col, commitInBatches, nowIso, type AssignmentConfig, type AssignmentDoc, type ClassroomDoc, type ClassroomMemberDoc, type TeacherNoteDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import type { AuthUser } from '../middleware/auth.js'
import { attemptPercent, getAttemptsForUsers, isClosedAttempt, percent, type AttemptLite } from './attemptStats.js'
import { isPastDue } from '../utils/mexicoDate.js'
import { getUsersBasic, type UserBasic } from './users.js'

// Easy to dictate: no O/0 or I/1 (nor L, which is confused with 1 in handwriting)
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const JOIN_CODE_LENGTH = 8

export function generateJoinCode() {
  let code = ''
  for (let i = 0; i < JOIN_CODE_LENGTH; i++) code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return code
}

/** Accepts "abcd efgh", "ABCD-EFGH", etc. */
export function normalizeJoinCode(raw: string) {
  return raw.toUpperCase().replace(/[\s-]+/g, '')
}

export const memberId = (classroomId: string, studentId: number) => `${classroomId}_${studentId}`

class CodeCollision extends Error {}

/**
 * Runs `write` inside a transaction that reserves a fresh join code in classroomCodes/{code}.
 * A collision (astronomically unlikely with 31^8 codes) simply retries with another code.
 */
async function withNewCode<T>(write: (tx: Transaction, code: string) => Promise<T> | T): Promise<T> {
  for (let i = 0; i < 5; i++) {
    const code = generateJoinCode()
    try {
      return await db.runTransaction(async (tx) => {
        const codeRef = col(COL.classroomCodes).doc(code)
        if ((await tx.get(codeRef)).exists) throw new CodeCollision()
        return write(tx, code)
      })
    } catch (err) {
      if (!(err instanceof CodeCollision)) throw err
    }
  }
  throw new Error('No se pudo generar un código de invitación único. Intenta de nuevo.')
}

export async function createClassroom(teacherId: number, name: string, description: string): Promise<ClassroomDoc> {
  const id = randomUUID()
  return withNewCode((tx, code) => {
    const now = nowIso()
    const doc: ClassroomDoc = {
      id, name, description, teacherId, joinCode: code, isActive: true, archivedAt: null, studentCount: 0, createdAt: now, updatedAt: now,
    }
    tx.create(col(COL.classroomCodes).doc(code), { classroomId: id })
    tx.set(col(COL.classrooms).doc(id), doc)
    return doc
  })
}

export async function regenerateJoinCode(classroom: ClassroomDoc): Promise<ClassroomDoc> {
  return withNewCode(async (tx, code) => {
    const ref = col(COL.classrooms).doc(classroom.id)
    const current = (await tx.get(ref)).data() as ClassroomDoc
    const updated = { ...current, joinCode: code, updatedAt: nowIso() }
    tx.create(col(COL.classroomCodes).doc(code), { classroomId: classroom.id })
    tx.delete(col(COL.classroomCodes).doc(current.joinCode))
    tx.update(ref, { joinCode: code, updatedAt: updated.updatedAt })
    return updated
  })
}

/** The classroom if the user may manage it: its teacher, or any admin. Otherwise undefined (→ 404, no leak). */
export async function getManagedClassroom(user: AuthUser, classroomId: string): Promise<ClassroomDoc | undefined> {
  if (!classroomId || classroomId.includes('/')) return undefined
  const snap = await col(COL.classrooms).doc(classroomId).get()
  if (!snap.exists) return undefined
  const classroom = snap.data() as ClassroomDoc
  if (user.role !== 'admin' && classroom.teacherId !== user.id) return undefined
  return classroom
}

export async function getActiveMember(classroomId: string, studentId: number) {
  const snap = await col(COL.classroomMembers).doc(memberId(classroomId, studentId)).get()
  const member = snap.exists ? (snap.data() as ClassroomMemberDoc) : undefined
  return member?.status === 'active' ? member : undefined
}

export async function listActiveMembers(classroomId: string) {
  const snap = await col(COL.classroomMembers).where('classroomId', '==', classroomId).get()
  return snap.docs.map((d) => d.data() as ClassroomMemberDoc).filter((m) => m.status === 'active')
}

/**
 * Permanently deletes an archived classroom: memberships, assignments, notes and join codes, then the classroom
 * itself (last, so a retry after a failure still finds it). Student accounts and attempts are never touched.
 */
export async function deleteClassroomData(classroomId: string) {
  const counts: Record<string, number> = {}
  for (const name of [COL.classroomMembers, COL.assignments, COL.teacherNotes, COL.classroomCodes] as const) {
    const refs = (await col(name).where('classroomId', '==', classroomId).select().get()).docs.map((d) => d.ref)
    counts[name] = await commitInBatches(refs.map((ref) => ({ type: 'delete' as const, ref })))
  }
  await col(COL.classrooms).doc(classroomId).delete()
  return counts
}

/** Marks a membership as removed (the student's account and attempts are never touched). */
export async function removeMember(classroomId: string, studentId: number) {
  return db.runTransaction(async (tx) => {
    const ref = col(COL.classroomMembers).doc(memberId(classroomId, studentId))
    const classroomRef = col(COL.classrooms).doc(classroomId)
    const [snap, classroomSnap] = await Promise.all([tx.get(ref), tx.get(classroomRef)])
    const member = snap.data() as ClassroomMemberDoc | undefined
    if (!member || member.status !== 'active') return false
    tx.update(ref, { status: 'removed', removedAt: nowIso() })
    if (classroomSnap.exists) {
      const count = Number(classroomSnap.get('studentCount') ?? 1)
      tx.update(classroomRef, { studentCount: Math.max(0, count - 1) })
    }
    return true
  })
}

export async function listAssignments(classroomId: string) {
  const snap = await col(COL.assignments).where('classroomId', '==', classroomId).get()
  return snap.docs.map((d) => d.data() as AssignmentDoc).sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

const DAY_MS = 24 * 60 * 60 * 1000
export const INACTIVE_AFTER_MS = 7 * DAY_MS
export const ALERT_PERCENT = 60
export const mean = (xs: number[]) => (xs.length ? Math.round((xs.reduce((s, x) => s + x, 0) / xs.length) * 10) / 10 : null)

export function studentRow(member: ClassroomMemberDoc, user: UserBasic | undefined, attempts: AttemptLite[], assignments: AssignmentDoc[], now: number) {
  const closed = attempts.filter(isClosedAttempt)
  const scores = closed.map((a) => attemptPercent(a.summary)).filter((p): p is number => p !== null)
  const lastActivity = Math.max(Date.parse(member.joinedAt), ...attempts.map((a) => a.submittedAt ?? a.startedAt))
  const last = attempts[0]
  // Latest score: the most recent finished attempt (the newest one may still be open)
  const lastFinished = [...closed].sort((a, b) => (b.submittedAt ?? b.startedAt) - (a.submittedAt ?? a.startedAt))[0]
  const avgPercent = mean(scores)
  const inactive = now - lastActivity > INACTIVE_AFTER_MS
  const lowScore = avgPercent !== null && avgPercent < ALERT_PERCENT
  const active = assignments.filter((a) => a.isActive)
  const english = mean(closed.map((a) => percent(a.summary?.english)).filter((p): p is number => p !== null))
  const durations = closed.map((a) => a.summary?.durationSeconds).filter((d): d is number => typeof d === 'number')
  return {
    id: member.studentId,
    name: user?.name ?? 'Usuario eliminado',
    email: user?.email ?? '',
    joinedAt: member.joinedAt,
    completedAttempts: closed.length,
    inProgressAttempts: attempts.length - closed.length,
    avgPercent,
    bestPercent: scores.length ? Math.max(...scores) : null,
    lastScore: lastFinished?.summary?.evaluable.correct ?? null,
    lastEvaluableTotal: lastFinished?.summary?.evaluable.total ?? null,
    lastFinishedPercent: lastFinished ? attemptPercent(lastFinished.summary) : null,
    // null only without finished attempts: a real 0 is shown
    bestScore: closed.length ? closed.reduce((best, a) => Math.max(best, a.summary?.evaluable.correct ?? 0), 0) : null,
    lastAttempt: last ? { id: last.id, mode: last.mode, status: last.status, startedAt: last.startedAt, percent: attemptPercent(last.summary) } : null,
    lastActivity: new Date(lastActivity).toISOString(),
    inactive,
    lowScore,
    alert: inactive || lowScore,
    englishPercent: english,
    avgDurationSeconds: durations.length ? Math.round(durations.reduce((s, d) => s + d, 0) / durations.length) : null,
    assignmentsCompleted: active.filter((a) => assignmentProgress(a, attempts).completed).length,
    assignmentsTotal: active.length,
  }
}

export async function loadClassroomData(classroom: ClassroomDoc) {
  const members = await listActiveMembers(classroom.id)
  const ids = members.map((m) => m.studentId)
  const [users, attemptsByUser, assignments, notesSnap] = await Promise.all([
    getUsersBasic(ids),
    getAttemptsForUsers(ids),
    listAssignments(classroom.id),
    col(COL.teacherNotes).where('classroomId', '==', classroom.id).get(),
  ])
  const notes = notesSnap.docs.map((d) => d.data() as TeacherNoteDoc)
  return { members, users, attemptsByUser, assignments, notes }
}

export async function loadStudentData(classroomId: string, studentId: number) {
  const member = await getActiveMember(classroomId, studentId)
  if (!member) return undefined
  const [users, attemptsByUser, assignments, notesSnap] = await Promise.all([
    getUsersBasic([studentId]),
    getAttemptsForUsers([studentId]),
    listAssignments(classroomId),
    col(COL.teacherNotes).where('studentId', '==', studentId).get(),
  ])
  const attempts = attemptsByUser.get(studentId) ?? []
  const notes = notesSnap.docs.map((d) => d.data() as TeacherNoteDoc)
    .filter((n) => n.classroomId === classroomId)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
  return { member, user: users.get(studentId), attempts, assignments, notes }
}

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|')

/** Whether an attempt's mode, modules and English fulfil an assignment's configuration. */
export function attemptFitsAssignment(attempt: Pick<AttemptLite, 'mode' | 'selectedModuleSlugs' | 'includeEnglish'>, config: AssignmentConfig) {
  return attempt.mode === config.mode
    && sameSet(attempt.selectedModuleSlugs, config.selectedModuleSlugs)
    && (!config.includeEnglish || attempt.includeEnglish)
}

/** An attempt fulfills an assignment if it was launched from it, or if it was taken afterwards with the same configuration. */
export function attemptMatchesAssignment(attempt: AttemptLite, assignment: Pick<AssignmentDoc, 'id' | 'config' | 'createdAt'>) {
  if (!isClosedAttempt(attempt)) return false
  // The assignmentId comes from the client: an attempt tagged with it still needs the assignment's configuration
  // (discards attempts stored before the server started validating it)
  if (attempt.assignmentId === assignment.id) return attemptFitsAssignment(attempt, assignment.config)
  return attempt.startedAt >= Date.parse(assignment.createdAt) && attemptFitsAssignment(attempt, assignment.config)
}

export type AssignmentCheck = { ok: true } | { ok: false; status: 400 | 403 | 404; message: string }

/**
 * Validates, before an attempt is created, the assignmentId the client sent: the assignment exists and is
 * active, the student is an active member of its classroom, and the attempt fulfils its configuration.
 */
export async function checkAssignmentForAttempt(
  assignmentId: string,
  studentId: number,
  attempt: Pick<AttemptLite, 'mode' | 'selectedModuleSlugs' | 'includeEnglish'>,
): Promise<AssignmentCheck> {
  const snap = assignmentId.includes('/') ? null : await col(COL.assignments).doc(assignmentId).get()
  const assignment = snap?.exists ? (snap.data() as AssignmentDoc) : undefined
  if (!assignment || !assignment.isActive) return { ok: false, status: 404, message: 'La práctica asignada no existe o ya no está activa.' }
  if (!(await getActiveMember(assignment.classroomId, studentId))) {
    return { ok: false, status: 403, message: 'No perteneces al grupo de esta práctica asignada.' }
  }
  if (!attemptFitsAssignment(attempt, assignment.config)) {
    return { ok: false, status: 400, message: 'El intento no coincide con la configuración de la práctica asignada (modo, módulos o inglés).' }
  }
  return { ok: true }
}

export function assignmentProgress(assignment: AssignmentDoc, attempts: AttemptLite[]) {
  const matches = attempts.filter((a) => attemptMatchesAssignment(a, assignment))
  if (matches.length === 0) return { completed: false, bestPercent: null as number | null, completedAt: null as number | null, attempts: 0 }
  const scores = matches.map((a) => attemptPercent(a.summary)).filter((p): p is number => p !== null)
  return {
    completed: true,
    bestPercent: scores.length ? Math.max(...scores) : null,
    completedAt: Math.min(...matches.map((a) => a.submittedAt ?? a.startedAt)),
    attempts: matches.length,
  }
}

export function shapeClassroom(c: ClassroomDoc, teacherName?: string) {
  return {
    id: c.id, name: c.name, description: c.description, teacherId: c.teacherId, teacherName: teacherName ?? null,
    joinCode: c.joinCode, isActive: c.isActive, archivedAt: c.archivedAt, studentCount: c.studentCount ?? 0,
    createdAt: c.createdAt, updatedAt: c.updatedAt,
  }
}

export function shapeAssignment(a: AssignmentDoc) {
  return {
    id: a.id, classroomId: a.classroomId, title: a.title, description: a.description, config: a.config,
    dueDate: a.dueDate, isOverdue: isPastDue(a.dueDate), isActive: a.isActive, createdAt: a.createdAt, updatedAt: a.updatedAt,
  }
}
