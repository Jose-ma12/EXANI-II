import type { AuthUser } from '../services/authService'
import type { Attempt, AttemptQuestion, AttemptResult } from '../types/exam'

export function question(id: string, areaId = 'calculo'): AttemptQuestion {
  return {
    id, areaId, areaName: areaId, areaKind: 'modulo', subject: areaId, topic: '', prompt: `Pregunta ${id}`,
    options: [{ id: 'A', text: 'a' }, { id: 'B', text: 'b' }, { id: 'C', text: 'c' }],
  }
}

export function attempt(overrides: Partial<Attempt> = {}): Attempt {
  return {
    id: 'att-1',
    config: { mode: 'practica', moduleIds: ['calculo'], includeEnglish: false, simulateAccess: false, durationMinutes: 0, pauseAllowed: true },
    status: 'active',
    questions: [question('q1'), question('q2'), question('q3', 'fisica')],
    answers: { q1: null, q2: null, q3: null },
    flagged: { q1: false, q2: false, q3: false },
    currentIndex: 0,
    startedAt: Date.now(),
    expiresAt: null,
    pausedAt: null,
    remainingMs: null,
    finishedAt: null,
    access: { folio: '', password: '', nombre: '', sede: 'En línea', accepted: false, sessionSelected: false },
    ...overrides,
  }
}

export const result = { attemptId: 'att-1' } as unknown as AttemptResult

export function user(overrides: Partial<AuthUser> = {}): AuthUser {
  return {
    id: 7, name: 'Alumna', email: 'alumna@test.local', folio: 'F-1', role: 'student', targetCareer: '', defaultModuleSlugs: null,
    isActive: true, credentialChangeRequired: false, createdAt: '', updatedAt: '', ...overrides,
  }
}

export function httpError(status: number, message = `HTTP ${status}`) {
  return Object.assign(new Error(message), { status })
}
