import { normalizeEmail } from './auth.js'

export const MIN_PASSWORD_LENGTH = 8

// Compared after trimming and lowercasing; short on purpose: the length minimum already rules out most guesses
const COMMON_PASSWORDS = new Set([
  '12345678', '123456789', '1234567890', '87654321', '12341234', '12345678a', 'abc12345', 'abcd1234', 'abcdefgh',
  'password', 'password1', 'password123', 'contraseña', 'contrasena', 'contraseña1', 'contrasena1',
  'qwertyui', 'qwertyuiop', 'qwerty123', 'asdfghjk', 'iloveyou', 'teamo123', 'exani2026', 'exaniii2026',
])

/**
 * Reason why a new password is rejected, or null when it is acceptable. Only checked when a password is
 * chosen (registration, password change), never at login, so existing accounts keep working.
 */
export function weakPasswordReason(password: string, email?: string): string | null {
  if (password.length < MIN_PASSWORD_LENGTH) return `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`
  const lower = password.trim().toLowerCase()
  if (/^(.)\1*$/su.test(password)) return 'La contraseña no puede ser un solo carácter repetido.'
  if (COMMON_PASSWORDS.has(lower)) return 'Esa contraseña es demasiado común. Elige otra más difícil de adivinar.'
  if (email) {
    const normalized = normalizeEmail(email)
    if (lower === normalized || lower === normalized.split('@')[0]) return 'La contraseña no puede ser igual a tu correo.'
  }
  return null
}
