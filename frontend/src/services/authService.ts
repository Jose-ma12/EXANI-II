import { apiFetch } from './apiClient'

export interface AuthUser {
  id: number
  name: string
  email: string
  folio: string
  role: 'student' | 'editor' | 'teacher' | 'admin'
  targetCareer: string
  defaultModuleSlugs: string[] | null
  isActive: boolean
  /** Set after an admin password reset: only the password change is allowed until it is done. */
  credentialChangeRequired: boolean
  createdAt: string
  updatedAt: string
}

export const authService = {
  me: () => apiFetch<{ user: AuthUser }>('/api/auth/me'),
  login: (payload: { email: string; password: string }) =>
    apiFetch<{ user: AuthUser }>('/api/auth/login', { method: 'POST', body: JSON.stringify(payload) }),
  register: (payload: { name: string; email: string; password: string; acceptedPrivacy: true; targetCareer?: string; defaultModuleSlugs?: string[] | null }) =>
    apiFetch<{ user: AuthUser }>('/api/auth/register', { method: 'POST', body: JSON.stringify(payload) }),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
  updateProfile: (payload: { name?: string; targetCareer?: string; defaultModuleSlugs?: string[] | null }) =>
    apiFetch<{ user: AuthUser }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
  /** Deletes the account and its data; the server also closes every session. */
  deleteAccount: (password: string) =>
    apiFetch<{ ok: true }>('/api/auth/account', { method: 'DELETE', body: JSON.stringify({ password }) }),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiFetch<{ ok: boolean; user: AuthUser }>('/api/auth/password', { method: 'PATCH', body: JSON.stringify(payload) }),
}