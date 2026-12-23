import { apiFetch } from './apiClient'

// Imports and image uploads send large bodies: they get more time than the default limit
const UPLOAD_TIMEOUT_MS = 120_000

export const adminService = {
  stats: () => apiFetch<any>('/api/admin/stats'),
  listQuestions: (params: Record<string, string | number | undefined> = {}) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') q.set(k, String(v))
    const qs = q.toString()
    return apiFetch<any>(`/api/admin/questions${qs ? `?${qs}` : ''}`)
  },
  getQuestion: (slug: string) => apiFetch<any>(`/api/admin/questions/${encodeURIComponent(slug)}`),
  createQuestion: (payload: any) => apiFetch<any>('/api/admin/questions', { method: 'POST', body: JSON.stringify(payload) }),
  updateQuestion: (slug: string, payload: any) => apiFetch<any>(`/api/admin/questions/${encodeURIComponent(slug)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  archiveQuestion: (slug: string) => apiFetch<any>(`/api/admin/questions/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
  listPassages: () => apiFetch<any>('/api/admin/passages'),
  createPassage: (payload: any) => apiFetch<any>('/api/admin/passages', { method: 'POST', body: JSON.stringify(payload) }),
  updatePassage: (slug: string, payload: any) => apiFetch<any>(`/api/admin/passages/${encodeURIComponent(slug)}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deletePassage: (slug: string) => apiFetch<any>(`/api/admin/passages/${encodeURIComponent(slug)}`, { method: 'DELETE' }),
  importQuestions: (payload: any) => apiFetch<any>('/api/admin/questions/import', { method: 'POST', body: JSON.stringify(payload), timeoutMs: UPLOAD_TIMEOUT_MS }),
  listReports: (status?: string) => apiFetch<any>(`/api/admin/reports${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  patchReport: (id: number, payload: any) => apiFetch<any>(`/api/admin/reports/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  listUsers: (params: { q?: string; role?: string; page?: number; pageSize?: number } = {}) => {
    const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]))
    return apiFetch<any>(`/api/admin/users${qs.toString() ? `?${qs}` : ''}`)
  },
  patchUserRole: (id: number, role: string) => apiFetch<any>(`/api/admin/users/${id}/role`, { method: 'PATCH', body: JSON.stringify({ role }) }),
  patchUser: (id: number, payload: any) => apiFetch<any>(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  /** The temporary password comes only in this response: it cannot be read again. */
  resetUserPassword: (id: number) => apiFetch<{ ok: true; temporaryPassword: string; expiresAt: number; user: { id: number; name: string; email: string } }>(`/api/admin/users/${id}/reset-password`, { method: 'POST' }),
  uploadStatus: () => apiFetch<{ enabled: boolean; message: string | null }>('/api/admin/uploads/status'),
  uploadImage: async (file: File) => {
    const fd = new FormData()
    fd.append('image', file)
    return apiFetch<any>('/api/admin/uploads', { method: 'POST', body: fd, timeoutMs: UPLOAD_TIMEOUT_MS })
  },
}