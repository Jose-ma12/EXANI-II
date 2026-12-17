import { apiFetch } from './apiClient'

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
  importQuestions: (payload: any) => apiFetch<any>('/api/admin/questions/import', { method: 'POST', body: JSON.stringify(payload) }),
  listReports: (status?: string) => apiFetch<any>(`/api/admin/reports${status ? `?status=${encodeURIComponent(status)}` : ''}`),
  patchReport: (id: number, payload: any) => apiFetch<any>(`/api/admin/reports/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  listUsers: () => apiFetch<any>('/api/admin/users'),
  patchUser: (id: number, payload: any) => apiFetch<any>(`/api/admin/users/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  uploadStatus: () => apiFetch<{ enabled: boolean; message: string | null }>('/api/admin/uploads/status'),
  uploadImage: async (file: File) => {
    const fd = new FormData()
    fd.append('image', file)
    return apiFetch<any>('/api/admin/uploads', { method: 'POST', body: fd })
  },
}