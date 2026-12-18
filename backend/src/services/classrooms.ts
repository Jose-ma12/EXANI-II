import { randomInt, randomUUID } from 'node:crypto'
import type { Transaction } from 'firebase-admin/firestore'
import { COL, col, nowIso, type AssignmentConfig, type AssignmentDoc, type ClassroomDoc, type ClassroomMemberDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import type { AuthUser } from '../middleware/auth.js'
import { attemptPercent, isClosedAttempt, type AttemptLite } from './attemptStats.js'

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

const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join('|') === [...b].sort().join('|')

/** An attempt fulfills an assignment if it was launched from it, or if it was taken afterwards with the same configuration. */
export function attemptMatchesAssignment(attempt: AttemptLite, assignment: Pick<AssignmentDoc, 'id' | 'config' | 'createdAt'>) {
  if (!isClosedAttempt(attempt)) return false
  if (attempt.assignmentId === assignment.id) return true
  const config: AssignmentConfig = assignment.config
  return attempt.startedAt >= Date.parse(assignment.createdAt)
    && attempt.mode === config.mode
    && sameSet(attempt.selectedModuleSlugs, config.selectedModuleSlugs)
    && (!config.includeEnglish || attempt.includeEnglish)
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
    dueDate: a.dueDate, isActive: a.isActive, createdAt: a.createdAt, updatedAt: a.updatedAt,
  }
}
