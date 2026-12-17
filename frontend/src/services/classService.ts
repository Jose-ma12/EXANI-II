import { apiFetch } from './apiClient'
import type { Assignment, AssignmentProgress } from './teacherService'

export interface MyClassroom { id: string; name: string; description: string; teacherName: string; joinedAt: string }
export interface MyAssignment extends Assignment, AssignmentProgress { classroomName: string; status: 'pendiente' | 'completada' }
export interface MyFeedback { id: string; content: string; attemptId: string | null; createdAt: string; updatedAt: string; classroomName: string; teacherName: string }

/** Student side of the teacher panel: groups, assigned practices and visible feedback. */
export const classService = {
  classrooms: () => apiFetch<{ items: MyClassroom[] }>('/api/student/classrooms'),
  join: (joinCode: string) => apiFetch<{ ok: true; alreadyMember: boolean; classroom: MyClassroom }>('/api/student/classrooms/join', { method: 'POST', body: JSON.stringify({ joinCode }) }),
  leave: (classroomId: string) => apiFetch<{ ok: true }>(`/api/student/classrooms/${encodeURIComponent(classroomId)}/leave`, { method: 'DELETE' }),
  assignments: () => apiFetch<{ items: MyAssignment[] }>('/api/student/assignments'),
  feedback: () => apiFetch<{ items: MyFeedback[] }>('/api/student/feedback'),
}
