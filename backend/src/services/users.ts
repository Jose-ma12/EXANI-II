import { COL, col, nextId, nowIso, type Role, type UserDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { generateFolio, normalizeEmail } from '../utils/auth.js'

export class EmailTakenError extends Error {}

export async function getUserById(id: number | string): Promise<UserDoc | undefined> {
  const snap = await col(COL.users).doc(String(id)).get()
  return snap.exists ? (snap.data() as UserDoc) : undefined
}

export async function getUserByEmail(emailRaw: string): Promise<UserDoc | undefined> {
  const lock = await col(COL.userEmails).doc(normalizeEmail(emailRaw)).get()
  if (!lock.exists) return undefined
  return getUserById(lock.get('user_id'))
}

/**
 * Creates a user atomically. `user_emails/{email}` acts as a unique index: two concurrent
 * registrations with the same email cannot both commit.
 */
export async function createUser(input: {
  name: string
  email: string
  passwordHash: string
  role: Role
  targetCareer?: string
  defaultModuleSlugs?: string[] | null
}): Promise<UserDoc> {
  const email = normalizeEmail(input.email)
  return db.runTransaction(async (tx) => {
    const lockRef = col(COL.userEmails).doc(email)
    if ((await tx.get(lockRef)).exists) throw new EmailTakenError(email)
    const id = await nextId(tx, 'users')
    const now = nowIso()
    const user: UserDoc = {
      id: id.value,
      name: input.name,
      email,
      folio: generateFolio(),
      password_hash: input.passwordHash,
      role: input.role,
      target_career: input.targetCareer ?? '',
      default_module_slugs: input.defaultModuleSlugs ?? null,
      is_active: true,
      created_at: now,
      updated_at: now,
    }
    id.commit()
    tx.create(lockRef, { user_id: user.id })
    tx.set(col(COL.users).doc(String(user.id)), user)
    return user
  })
}
