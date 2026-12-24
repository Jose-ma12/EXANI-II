import type { Transaction } from 'firebase-admin/firestore'
import { randomInt } from 'node:crypto'
import { COL, col, nowIso, type Role, type UserDoc } from '../db/collections.js'
import { db } from '../db/firebase.js'
import { generateFolio, normalizeEmail } from '../utils/auth.js'

export class EmailTakenError extends Error {}

export async function getUserById(id: number | string): Promise<UserDoc | undefined> {
  const snap = await col(COL.users).doc(String(id)).get()
  return snap.exists ? (snap.data() as UserDoc) : undefined
}

// Names and emails for dashboards (teacher panel, reports). Short TTL; dropped when a profile or role changes.
const BASIC_TTL_MS = 10 * 60_000
const basicCache = new Map<number, { at: number; user: UserBasic }>()
export interface UserBasic { id: number; name: string; email: string; role: Role; isActive: boolean }

export function invalidateUserBasic(id: number) {
  basicCache.delete(Number(id))
}

/** Drops every cached entry (tests reset the store between cases). */
export function clearUserBasicCache() {
  basicCache.clear()
}

export async function getUsersBasic(ids: number[]): Promise<Map<number, UserBasic>> {
  const now = Date.now()
  const out = new Map<number, UserBasic>()
  const missing: number[] = []
  for (const id of new Set(ids.map(Number))) {
    const hit = basicCache.get(id)
    if (hit && now - hit.at < BASIC_TTL_MS) out.set(id, hit.user)
    else missing.push(id)
  }
  if (missing.length) {
    const snaps = await db.getAll(...missing.map((id) => col(COL.users).doc(String(id))))
    for (const s of snaps) {
      if (!s.exists) continue
      const u = s.data() as UserDoc
      const basic: UserBasic = { id: u.id, name: u.name, email: u.email, role: u.role, isActive: !!u.is_active }
      basicCache.set(u.id, { at: now, user: basic })
      out.set(u.id, basic)
    }
  }
  return out
}

export async function getUserByEmail(emailRaw: string): Promise<UserDoc | undefined> {
  const lock = await col(COL.userEmails).doc(normalizeEmail(emailRaw)).get()
  if (!lock.exists) return undefined
  return getUserById(lock.get('user_id'))
}

/*
 * New users get a random 9-digit id instead of the counters/users sequence: it does not reveal how many
 * accounts exist and registrations no longer contend on a single counter document. Existing ids (1, 2, 3...)
 * are kept; the 9-digit range starts far above them.
 */
const USER_ID_MIN = 100_000_000
const USER_ID_MAX = 1_000_000_000
const USER_ID_TRIES = 5

/** Picks an id not used yet, checked inside the transaction (call before any tx write). */
async function reserveUserId(tx: Transaction) {
  for (let i = 0; i < USER_ID_TRIES; i++) {
    const id = randomInt(USER_ID_MIN, USER_ID_MAX)
    if (!(await tx.get(col(COL.users).doc(String(id)))).exists) return id
  }
  throw new Error('No se pudo asignar un identificador de usuario; intenta de nuevo.')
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
  /** Version of the privacy notice accepted at registration (stored with the acceptance date). */
  privacyVersion?: string
}): Promise<UserDoc> {
  const email = normalizeEmail(input.email)
  return db.runTransaction(async (tx) => {
    const lockRef = col(COL.userEmails).doc(email)
    if ((await tx.get(lockRef)).exists) throw new EmailTakenError(email)
    const id = await reserveUserId(tx)
    const now = nowIso()
    const user: UserDoc = {
      id,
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
      ...(input.privacyVersion ? { privacy_accepted_at: now, privacy_version: input.privacyVersion } : {}),
    }
    tx.create(lockRef, { user_id: user.id })
    tx.create(col(COL.users).doc(String(user.id)), user)
    return user
  })
}
