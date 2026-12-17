import { apiFetch } from './apiClient'
import type { AuthUser } from './authService'

export const profileService = {
  getMe: () => apiFetch<{ user: AuthUser }>('/api/auth/me'),
  updateProfile: (payload: { name?: string; targetCareer?: string; defaultModuleSlugs?: string[] | null }) =>
    apiFetch<{ user: AuthUser }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }),
}