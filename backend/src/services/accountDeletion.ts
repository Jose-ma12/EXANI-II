import { COL, col, commitInBatches, type ClassroomMemberDoc, type UserDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { invalidateSessionCache } from '../middleware/auth.js'
import { invalidateUserAttempts } from './attemptStats.js'
import { invalidateUserBasic } from './users.js'
import { normalizeEmail } from '../utils/auth.js'

/*
 * Account deletion (DELETE /api/auth/account). Every step is idempotent and the user document goes last,
 * together with its email lock: if a step fails the user can still log in and repeat the operation, and a
 * repeated run neither fails on what is already gone nor decrements a group's studentCount twice.
 */

export type DeletionBlock = { blocked: true; message: string } | { blocked: false }

/** The last active admin and a teacher who still owns groups cannot delete their account. */
export async function accountDeletionBlock(user: UserDoc): Promise<DeletionBlock> {
  if (user.role === 'admin') {
    const admins = await col(COL.users).where('role', '==', 'admin').get()
    const others = admins.docs.map((d) => d.data() as UserDoc).filter((u) => u.id !== user.id && u.is_active)
    if (others.length === 0) {
      return { blocked: true, message: 'Eres el único administrador activo. Asigna el rol de administrador a otra cuenta antes de eliminar la tuya.' }
    }
  }
  const groups = await col(COL.classrooms).where('teacherId', '==', user.id).select().get()
  if (!groups.empty) {
    return {
      blocked: true,
      message: `Tienes ${groups.size} grupo(s) a tu cargo, incluidos los archivados. Sus alumnos, prácticas asignadas y notas dependen de ellos, `
        + 'así que no se puede eliminar tu cuenta mientras existan.',
    }
  }
  return { blocked: false }
}

const refsWhere = async (name: (typeof COL)[keyof typeof COL], field: string, value: unknown) =>
  (await col(name).where(field, '==', value).select().get()).docs.map((d) => d.ref)

/** Deletes the user's data in batches of 400 and the user last. Safe to run again after a failure. */
export async function deleteAccountData(user: UserDoc) {
  const userId = user.id

  // 1. Exam attempts (with their snapshots) and the teachers' notes about this student
  const attempts = await refsWhere(COL.attempts, 'user_id', userId)
  await commitInBatches(attempts.flatMap((ref) => [
    { type: 'delete' as const, ref: col(COL.attemptSnapshots).doc(ref.id) },
    { type: 'delete' as const, ref },
  ]))
  const notes = await refsWhere(COL.teacherNotes, 'studentId', userId)
  await commitInBatches(notes.map((ref) => ({ type: 'delete' as const, ref })))

  // 2. Group memberships: one transaction each, so an active membership is subtracted from studentCount exactly once
  const memberships = await col(COL.classroomMembers).where('studentId', '==', userId).get()
  for (const m of memberships.docs) {
    await db.runTransaction(async (tx) => {
      const snap = await tx.get(m.ref)
      if (!snap.exists) return
      const member = snap.data() as ClassroomMemberDoc
      const classroomRef = col(COL.classrooms).doc(member.classroomId)
      const classroom = await tx.get(classroomRef)
      if (member.status === 'active' && classroom.exists) {
        tx.update(classroomRef, { studentCount: Math.max(0, Number(classroom.get('studentCount') ?? 1) - 1) })
      }
      tx.delete(m.ref)
    })
  }

  // 3. Question reports are kept for the question bank (reason only): no user, attempt or free text that could identify them
  const reported = await refsWhere(COL.reports, 'user_id', userId)
  await commitInBatches(reported.map((ref) => ({ type: 'update' as const, ref, data: { user_id: null, attempt_id: null, notes: '' } })))
  const resolved = await refsWhere(COL.reports, 'resolved_by', userId)
  await commitInBatches(resolved.map((ref) => ({ type: 'update' as const, ref, data: { resolved_by: null } })))

  // 4. Sessions (the user can still log in again until the very last step)
  const sessions = await refsWhere(COL.sessions, 'user_id', userId)
  await commitInBatches(sessions.map((ref) => ({ type: 'delete' as const, ref })))

  // 5. The user, its history metrics and its email lock together, last
  await commitInBatches([
    { type: 'delete' as const, ref: col(COL.userStats).doc(String(userId)) },
    { type: 'delete' as const, ref: col(COL.userEmails).doc(normalizeEmail(user.email)) },
    { type: 'delete' as const, ref: col(COL.users).doc(String(userId)) },
  ])

  invalidateSessionCache(userId)
  invalidateUserBasic(userId)
  invalidateUserAttempts(userId)
  return { attempts: attempts.length, notes: notes.length, memberships: memberships.size, reports: reported.length, sessions: sessions.length }
}
