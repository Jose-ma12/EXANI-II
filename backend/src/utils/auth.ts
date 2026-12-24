import bcrypt from 'bcryptjs'
import { randomBytes, randomInt, createHash } from 'node:crypto'

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12)
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash)
}

// Same cost as real hashes, computed once on first use: an unknown email costs the same time as a wrong password
let dummyHash: Promise<string> | null = null
export async function verifyAgainstDummy(password: string) {
  dummyHash ??= bcrypt.hash(randomBytes(16).toString('hex'), 12)
  await bcrypt.compare(password, await dummyHash)
  return false
}

export function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

export function createSessionToken() {
  return randomBytes(32).toString('hex')
}

// No easily confused characters (0/O, 1/l/I), so the temporary password can be dictated or copied by hand
const TEMP_PASSWORD_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'

/** Random temporary password (CSPRNG), 16 symbols in groups of 4: about 92 bits of entropy. */
export function generateTemporaryPassword() {
  const groups = Array.from({ length: 4 }, () =>
    Array.from({ length: 4 }, () => TEMP_PASSWORD_ALPHABET[randomInt(TEMP_PASSWORD_ALPHABET.length)]).join(''))
  return groups.join('-')
}

export function generateFolio() {
  const year = new Date().getFullYear()
  const rand = randomBytes(3).toString('hex').toUpperCase()
  return `EXA-${year}-${rand}`
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}
