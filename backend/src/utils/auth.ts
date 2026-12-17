import bcrypt from 'bcryptjs'
import { randomBytes, createHash } from 'node:crypto'

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12)
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash)
}

export function sha256(value: string) {
  return createHash('sha256').update(value).digest('hex')
}

export function createSessionToken() {
  return randomBytes(32).toString('hex')
}

export function generateFolio() {
  const year = new Date().getFullYear()
  const rand = randomBytes(3).toString('hex').toUpperCase()
  return `EXA-${year}-${rand}`
}

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase()
}
