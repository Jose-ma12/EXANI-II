import { apiFetch, type ApiError } from './apiClient'
import type { AnswerOptionId, Attempt, AttemptQuestion, AttemptResult, ExamConfig } from '../types/exam'

function mapModeToApi(mode: ExamConfig['mode']): 'full' | 'practice' {
  return mode === 'simulacro' ? 'full' : 'practice'
}
function mapModeFromApi(mode: string): ExamConfig['mode'] {
  return mode === 'full' ? 'simulacro' : 'practica'
}
function mapStatusFromApi(status: string): Attempt['status'] {
  if (status === 'in_progress') return 'active'
  if (status === 'paused') return 'paused'
  return 'finished'
}

function mapAttemptFromApi(api: any, config: ExamConfig, access: Attempt['access'], questions: AttemptQuestion[], answers: Record<string, AnswerOptionId | null>, flagged: Record<string, boolean>): Attempt {
  const startedAt = api.startedAt ?? null
  const expiresAt = api.expiresAt ?? null
  const submittedAt = api.submittedAt ?? null
  const status = mapStatusFromApi(api.status)
  const remainingMs = expiresAt ? Math.max(0, expiresAt - Date.now()) : (api.durationSeconds ? api.durationSeconds * 1000 : null)
  return {
    id: api.id,
    config: {
      ...config,
      mode: mapModeFromApi(api.mode),
      moduleIds: api.selectedModuleSlugs ?? config.moduleIds,
      includeEnglish: !!api.includeEnglish,
      durationMinutes: api.durationSeconds ? Math.round(api.durationSeconds / 60) : config.durationMinutes,
    },
    status,
    questions,
    answers,
    flagged,
    currentIndex: 0,
    startedAt,
    expiresAt,
    pausedAt: null,
    remainingMs,
    finishedAt: submittedAt,
    access,
  }
}

function mapReportFromApi(report: any, attemptId: string, mode: ExamConfig['mode']): AttemptResult {
  return {
    attemptId,
    finishedAt: report.finishedAt ?? Date.now(),
    mode,
    totalCorrect: report.totalCorrect,
    totalQuestions: report.totalQuestions,
    totalEvaluable: report.totalEvaluable,
    globalPercent: report.globalPercent,
    estimatedScore: report.estimatedIndex ?? report.estimatedScore,
    areaScores: (report.areaScores || []).map((a: any) => ({
      areaId: a.areaId,
      areaName: a.areaName,
      kind: a.kind,
      correct: a.correct,
      total: a.total,
      percent: a.percent,
      breakdown: a.breakdown || [],
    })),
    englishDiagnostic: report.englishDiagnostic ?? null,
    englishLevel: report.englishLevel ?? null,
    questions: (report.questions || []),
  }
}

/** Answer/flag change queued on the client until the next batched save. */
export type PendingAnswer = { selectedOption?: AnswerOptionId | null; isFlagged?: boolean }
export type AnswerBatchEntry = PendingAnswer & { questionId: string }
/** 'rejected': the server will never accept it (attempt closed/missing, invalid payload), so it is dropped. */
export type BatchSaveResult = 'ok' | 'rejected' | 'failed'

export interface StartAttemptResult {
  attempt: Attempt
  warnings: string[]
  coverage?: { areaSlug: string; requested: number; selected: number }[]
}

export const examService = {
  async getCatalog() {
    return apiFetch<any>('/api/catalog')
  },

  async startAttempt(config: ExamConfig, access: Attempt['access'], assignmentId?: string): Promise<StartAttemptResult> {
    const data = await apiFetch<any>('/api/attempts', {
      method: 'POST',
      body: JSON.stringify({
        folio: access.folio || 'EXA-LOCAL',
        mode: mapModeToApi(config.mode),
        selectedModuleSlugs: config.moduleIds,
        includeEnglish: config.includeEnglish,
        // assignmentId links the attempt to a practice assigned by a teacher
        config: { nombre: access.nombre, sede: access.sede, ...(assignmentId ? { assignmentId } : {}) },
      }),
    })
    const attempt = mapAttemptFromApi(data.attempt, config, access, data.questions as AttemptQuestion[], data.answers || {}, data.flagged || {})
    if (data.attempt?.expiresAt) attempt.expiresAt = data.attempt.expiresAt
    if (data.attempt?.startedAt) attempt.startedAt = data.attempt.startedAt
    attempt.remainingMs = attempt.expiresAt ? Math.max(0, attempt.expiresAt - Date.now()) : null
    return { attempt, warnings: data.warnings || [], coverage: data.coverage || [] }
  },

  async getAttempt(attemptId: string, config: ExamConfig, access: Attempt['access']): Promise<{ attempt: Attempt; report?: AttemptResult } | null> {
    try {
      const data = await apiFetch<any>(`/api/attempts/${attemptId}`)
      const attempt = mapAttemptFromApi(data.attempt, config, access, data.questions as AttemptQuestion[], data.answers || {}, data.flagged || {})
      const report = data.report ? mapReportFromApi(data.report, data.attempt.id, attempt.config.mode) : undefined
      return { attempt, report }
    } catch {
      return null
    }
  },

  /** One request for many answers. `keepalive` lets it finish while the tab is being hidden or closed. */
  async saveAnswersBatch(attemptId: string, answers: AnswerBatchEntry[], options: { keepalive?: boolean } = {}): Promise<BatchSaveResult> {
    try {
      await apiFetch(`/api/attempts/${attemptId}/answers/batch`, {
        method: 'PUT',
        body: JSON.stringify({ answers }),
        keepalive: options.keepalive,
      })
      return 'ok'
    } catch (err) {
      const status = (err as ApiError).status
      return status === 400 || status === 404 || status === 409 ? 'rejected' : 'failed'
    }
  },

  /** `pending`: answers not saved yet; the server applies them in the same transaction that scores. */
  async submitAttempt(attempt: Attempt, pending: AnswerBatchEntry[] = []): Promise<AttemptResult> {
    const data = await apiFetch<any>(`/api/attempts/${attempt.id}/submit`, {
      method: 'POST',
      ...(pending.length ? { body: JSON.stringify({ answers: pending }) } : {}),
    })
    const report = data.report || data
    return mapReportFromApi(report, attempt.id, attempt.config.mode)
  },

  async listHistory() {
    return apiFetch<any>('/api/attempts')
  },

  buildRetryConfigFromResult(result: AttemptResult, base: ExamConfig): { config: ExamConfig; questionIds: string[] } {
    const failedIds = result.questions
      .filter((q) => q.question.areaKind !== 'diagnostico' && !q.isCorrect)
      .map((q) => q.question.id)
    return { config: { ...base, mode: 'practica', durationMinutes: 0, pauseAllowed: true }, questionIds: failedIds }
  },

  async startRetryAttempt(baseAttempt: Attempt, _questionIds: string[], access: Attempt['access']): Promise<StartAttemptResult> {
    const data = await apiFetch<any>('/api/attempts', {
      method: 'POST',
      body: JSON.stringify({
        folio: access.folio || baseAttempt.access.folio || 'EXA-LOCAL',
        mode: 'retry_wrong',
        sourceAttemptId: baseAttempt.id,
        includeEnglish: baseAttempt.config.includeEnglish,
        selectedModuleSlugs: baseAttempt.config.moduleIds,
        config: { nombre: access.nombre, sede: access.sede },
      }),
    })
    const config = { ...baseAttempt.config, mode: 'practica' as const, durationMinutes: 0, pauseAllowed: true }
    const attempt = mapAttemptFromApi(data.attempt, config, access, data.questions as AttemptQuestion[], data.answers || {}, data.flagged || {})
    attempt.config.mode = 'practica'
    return { attempt, warnings: data.warnings || [], coverage: data.coverage || [] }
  },

  async reportQuestion(payload: { questionId: string; attemptId?: string; reason: string; notes?: string }) {
    return apiFetch<any>('/api/reports', { method: 'POST', body: JSON.stringify(payload) })
  },
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}