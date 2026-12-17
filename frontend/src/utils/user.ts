import type { AuthUser } from '../services/authService'

const ROLE_LABELS: Record<AuthUser['role'], string> = {
  student: 'Estudiante',
  editor: 'Editor',
  teacher: 'Docente',
  admin: 'Administrador',
}

export function roleLabel(role: AuthUser['role'] | undefined | null) {
  return role ? ROLE_LABELS[role] : '—'
}

export function userInitials(name: string | undefined | null) {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  const first = parts[0]!.charAt(0)
  const last = parts.length > 1 ? parts[parts.length - 1]!.charAt(0) : ''
  return (first + last).toUpperCase()
}
