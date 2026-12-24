import { apiFetch } from './apiClient'

export interface Classroom {
  id: string
  name: string
  description: string
  teacherId: number
  teacherName: string | null
  joinCode: string
  isActive: boolean
  archivedAt: string | null
  studentCount: number
  createdAt: string
  updatedAt: string
}

export interface AccuracyRow { correct: number; total: number; percent: number }
export interface AreaAccuracy extends AccuracyRow { areaSlug: string; areaName: string; kind: string }
export interface SubareaAccuracy extends AccuracyRow { areaSlug: string; areaName: string; subareaSlug: string; subareaName: string }

export interface StudentRow {
  id: number
  name: string
  email: string
  joinedAt: string
  completedAttempts: number
  avgPercent: number | null
  bestPercent: number | null
  lastAttempt: { id: string; mode: string; status: string; startedAt: number; percent: number | null } | null
  lastActivity: string
  inactive: boolean
  lowScore: boolean
  alert: boolean
  assignmentsCompleted: number
  assignmentsTotal: number
}

export interface Overview {
  classroom: Classroom
  kpis: {
    activeStudents: number
    completedAttempts: number
    avgEvaluablePercent: number | null
    avgIndex: number | null
    avgEnglishPercent: number | null
    avgDurationSeconds: number | null
    inactiveStudents: number
    alertStudents: number
  }
  areas: AreaAccuracy[]
  subareas: SubareaAccuracy[]
  english: AccuracyRow | null
  students: StudentRow[]
}

/** Catalog entry offered when assigning a practice. */
export interface AreaOption { slug: string; name: string; group: 'Áreas transversales' | 'Módulos' | 'Diagnóstico' }

export interface AssignmentConfig { mode: 'practice' | 'full'; selectedModuleSlugs: string[]; includeEnglish: boolean }
export interface Assignment {
  id: string
  classroomId: string
  title: string
  description: string
  config: AssignmentConfig
  dueDate: string | null
  /** The due day is over (Mexico City); students can still complete it. */
  isOverdue?: boolean
  isActive: boolean
  createdAt: string
  updatedAt: string
}
export interface AssignmentProgress { completed: boolean; bestPercent: number | null; completedAt: number | null; attempts: number }
export interface AssignmentWithProgress extends Assignment {
  completedCount: number
  totalStudents: number
  students: ({ studentId: number; name: string } & AssignmentProgress)[]
}

export interface TeacherNote {
  id: string
  classroomId: string
  studentId: number
  attemptId: string | null
  content: string
  visibleToStudent: boolean
  createdAt: string
  updatedAt: string
}

export interface StudentAttemptRow {
  id: string
  mode: 'full' | 'practice' | 'retry_wrong'
  status: string
  startedAt: number
  submittedAt: number | null
  selectedModuleSlugs: string[]
  includeEnglish: boolean
  assignmentId: string | null
  estimatedIndex: number | null
  percent: number | null
  englishPercent: number | null
  durationSeconds: number | null
  reviewable: boolean
}

export interface StudentRecord {
  student: StudentRow
  attempts: StudentAttemptRow[]
  evolution: { attemptId: string; date: string; percent: number | null; estimatedIndex: number | null }[]
  areas: AreaAccuracy[]
  subareas: SubareaAccuracy[]
  english: AccuracyRow | null
  notes: TeacherNote[]
  assignments: (Assignment & AssignmentProgress)[]
}

const base = (id: string) => `/api/teacher/classrooms/${encodeURIComponent(id)}`
const json = (method: string, body: unknown) => ({ method, body: JSON.stringify(body) })

function downloadName(disposition: string, fallback: string) {
  const utf8 = /filename\*=UTF-8''([^;]+)/i.exec(disposition)
  if (utf8) {
    try { return decodeURIComponent(utf8[1].trim().replace(/^"|"$/g, '')) } catch { /* malformed: try the plain filename */ }
  }
  const plain = /filename="([^"]+)"/i.exec(disposition)
  return plain ? plain[1] : fallback
}

async function downloadFile(path: string, fallback: string) {
  const res = await fetch(path, { credentials: 'include' })
  if (!res.ok) {
    let message = `No se pudo descargar el reporte (HTTP ${res.status}).`
    try {
      const data = await res.json()
      message = data?.error || data?.message || message
    } catch { /* not JSON: keep the HTTP message */ }
    throw new Error(message)
  }
  const filename = downloadName(res.headers.get('content-disposition') || '', fallback)
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export const teacherService = {
  listClassrooms: () => apiFetch<{ items: Classroom[] }>('/api/teacher/classrooms'),
  createClassroom: (payload: { name: string; description?: string }) => apiFetch<{ classroom: Classroom }>('/api/teacher/classrooms', json('POST', payload)),
  updateClassroom: (id: string, payload: { name?: string; description?: string; isActive?: boolean; regenerateCode?: boolean }) =>
    apiFetch<{ classroom: Classroom }>(base(id), json('PATCH', payload)),
  /** Only archived classrooms; student accounts and attempts are kept. */
  deleteClassroom: (id: string) => apiFetch<{ ok: true }>(base(id), { method: 'DELETE' }),
  removeStudent: (id: string, studentId: number) => apiFetch<{ ok: true }>(`${base(id)}/members/${studentId}`, { method: 'DELETE' }),
  overview: (id: string) => apiFetch<Overview>(`${base(id)}/overview`),
  student: (id: string, studentId: number) => apiFetch<StudentRecord>(`${base(id)}/students/${studentId}`),
  attempt: (id: string, studentId: number, attemptId: string) => apiFetch<{ attempt: any; report: any }>(`${base(id)}/students/${studentId}/attempts/${encodeURIComponent(attemptId)}`),
  listAssignments: (id: string) => apiFetch<{ items: AssignmentWithProgress[] }>(`${base(id)}/assignments`),
  createAssignment: (id: string, payload: { title: string; description?: string; config: AssignmentConfig; dueDate?: string | null }) =>
    apiFetch<{ assignment: Assignment }>(`${base(id)}/assignments`, json('POST', payload)),
  updateAssignment: (id: string, assignmentId: string, payload: Partial<Pick<Assignment, 'title' | 'description' | 'dueDate' | 'isActive' | 'config'>>) =>
    apiFetch<{ assignment: Assignment }>(`${base(id)}/assignments/${assignmentId}`, json('PATCH', payload)),
  deleteAssignment: (id: string, assignmentId: string) => apiFetch<{ ok: true }>(`${base(id)}/assignments/${assignmentId}`, { method: 'DELETE' }),
  addNote: (id: string, studentId: number, payload: { content: string; visibleToStudent: boolean; attemptId?: string | null }) =>
    apiFetch<{ note: TeacherNote }>(`${base(id)}/students/${studentId}/notes`, json('POST', payload)),
  updateNote: (noteId: string, payload: { content?: string; visibleToStudent?: boolean }) => apiFetch<{ note: TeacherNote }>(`/api/teacher/notes/${noteId}`, json('PATCH', payload)),
  deleteNote: (noteId: string) => apiFetch<{ ok: true }>(`/api/teacher/notes/${noteId}`, { method: 'DELETE' }),
  exportUrl: (id: string) => `${base(id)}/export.csv`,
  downloadGroupXlsx: (id: string) => downloadFile(`${base(id)}/export.xlsx`, `grupo-${id}.xlsx`),
  downloadGroupCsv: (id: string) => downloadFile(`${base(id)}/export.csv`, `grupo-${id}.csv`),
  downloadStudentXlsx: (id: string, studentId: number) => downloadFile(`${base(id)}/students/${studentId}/export.xlsx`, `alumno-${studentId}.xlsx`),
  downloadStudentCsv: (id: string, studentId: number) => downloadFile(`${base(id)}/students/${studentId}/export.csv`, `alumno-${studentId}.csv`),
}
