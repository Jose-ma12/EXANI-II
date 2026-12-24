import { apiFetch, type ApiError } from './apiClient'
import { useAuthStore } from '../stores/authStore'
import type { AnswerOptionId, Attempt, AttemptQuestion, AttemptResult, ExamConfig } from '../types/exam'
import type {
  ApiAttempt, ApiAttemptMode, ApiAttemptResponse, ApiAttemptStatus, ApiCatalog, ApiCoverageItem, ApiCreateAttemptResponse,
  ApiReport, ApiReportCreated, ApiSubmitResponse, HistoryPage,
} from '../types/api'

function mapModeToApi(mode: ExamConfig['mode']): 'full' | 'practice' {
  return mode === 'simulacro' ? 'full' : 'practice'
}
function mapModeFromApi(mode: ApiAttemptMode): ExamConfig['mode'] {
  return mode === 'full' ? 'simulacro' : 'practica'
}
function mapStatusFromApi(status: ApiAttemptStatus): Attempt['status'] {
  if (status === 'in_progress') return 'active'
  if (status === 'paused') return 'paused'
  return 'finished'
}

/** Server clock minus this device's; 0 when the server did not send its time. */
function clockOffset(serverNow: number | undefined) {
  return typeof serverNow === 'number' ? serverNow - Date.now() : 0
}

function mapAttemptFromApi(api: ApiAttempt, config: ExamConfig, access: Attempt['access'], questions: AttemptQuestion[], answers: Record<string, AnswerOptionId | null>, flagged: Record<string, boolean>, clockOffsetMs = 0): Attempt {
  const startedAt = api.startedAt ?? null
  const expiresAt = api.expiresAt ?? null
  const submittedAt = api.submittedAt ?? null
  const status = mapStatusFromApi(api.status)
  const remainingMs = expiresAt ? Math.max(0, expiresAt - (Date.now() + clockOffsetMs)) : (api.durationSeconds ? api.durationSeconds * 1000 : null)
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
    clockOffsetMs,
  }
}

function mapReportFromApi(report: ApiReport, attemptId: string, mode: ExamConfig['mode'], finishedAt: number | null): AttemptResult {
  return {
    attemptId,
    finishedAt: finishedAt ?? Date.now(),
    mode,
    totalCorrect: report.totalCorrect,
    totalQuestions: report.totalQuestions,
    totalEvaluable: report.totalEvaluable,
    globalPercent: report.globalPercent,
    estimatedScore: report.estimatedIndex,
    areaScores: (report.areaScores || []).map((a) => ({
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
    questions: report.questions || [],
  }
}

/** Folio stored with the attempt by the server; without it, the account's (the access draft is often empty). */
function attemptFolio(api: ApiAttempt) {
  if (api.folio) return api.folio
  try { return useAuthStore().user?.folio ?? '' } catch { return '' }
}

function attemptFromResponse(data: ApiAttemptResponse, config: ExamConfig, access: Attempt['access']) {
  const withFolio = { ...access, folio: attemptFolio(data.attempt) || access.folio }
  return mapAttemptFromApi(data.attempt, config, withFolio, data.questions, data.answers || {}, data.flagged || {}, clockOffset(data.serverNow))
}

/** Answer/flag change queued on the client until the next batched save. */
export type PendingAnswer = { selectedOption?: AnswerOptionId | null; isFlagged?: boolean }
export type AnswerBatchEntry = PendingAnswer & { questionId: string }
/** 'rejected': the server will never accept it (attempt closed/missing, invalid payload), so it is dropped. */
export type BatchSaveResult = 'ok' | 'rejected' | 'failed'

export interface StartAttemptResult {
  attempt: Attempt
  warnings: string[]
  coverage?: ApiCoverageItem[]
}

/** Subareas (only of the selected areas) and question limit of a practice, when set. */
function practiceNarrowing(config: ExamConfig) {
  const subareaSlugs = (config.subareaSlugs ?? []).filter((key) => config.moduleIds.includes(key.split('/')[0]!))
  return {
    ...(subareaSlugs.length ? { subareaSlugs } : {}),
    ...(config.questionLimit ? { questionLimit: config.questionLimit } : {}),
  }
}

export const examService = {
  async getCatalog() {
    return apiFetch<ApiCatalog>('/api/catalog')
  },

  async startAttempt(config: ExamConfig, access: Attempt['access'], assignmentId?: string): Promise<StartAttemptResult> {
    const data = await apiFetch<ApiCreateAttemptResponse>('/api/attempts', {
      method: 'POST',
      body: JSON.stringify({
        folio: access.folio || 'EXA-LOCAL',
        mode: mapModeToApi(config.mode),
        selectedModuleSlugs: config.moduleIds,
        includeEnglish: config.includeEnglish,
        // A free practice can be narrowed; the server rejects narrowing a simulacro or an assignment
        ...(config.mode === 'practica' && !assignmentId ? practiceNarrowing(config) : {}),
        // assignmentId links the attempt to a practice assigned by a teacher
        config: { nombre: access.nombre, sede: access.sede, ...(assignmentId ? { assignmentId } : {}) },
      }),
    })
    const attempt = attemptFromResponse(data, config, access)
    if (data.attempt?.expiresAt) attempt.expiresAt = data.attempt.expiresAt
    if (data.attempt?.startedAt) attempt.startedAt = data.attempt.startedAt
    attempt.remainingMs = attempt.expiresAt ? Math.max(0, attempt.expiresAt - (Date.now() + (attempt.clockOffsetMs ?? 0))) : null
    return { attempt, warnings: data.warnings || [], coverage: data.coverage || [] }
  },

  async getAttempt(attemptId: string, config: ExamConfig, access: Attempt['access']): Promise<{ attempt: Attempt; report?: AttemptResult } | null> {
    try {
      const data = await apiFetch<ApiAttemptResponse>(`/api/attempts/${attemptId}`)
      const attempt = attemptFromResponse(data, config, access)
      const report = data.report ? mapReportFromApi(data.report, data.attempt.id, attempt.config.mode, data.attempt.submittedAt) : undefined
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
    const data = await apiFetch<ApiSubmitResponse>(`/api/attempts/${attempt.id}/submit`, {
      method: 'POST',
      ...(pending.length ? { body: JSON.stringify({ answers: pending }) } : {}),
    })
    return mapReportFromApi(data.report, attempt.id, attempt.config.mode, data.attempt?.submittedAt ?? null)
  },

  /** One page (20) of the history, newest first; `metrics` covers every attempt and only comes with the first page. */
  async listHistory(cursor?: string | null) {
    return apiFetch<HistoryPage>(cursor ? `/api/attempts?cursor=${encodeURIComponent(cursor)}` : '/api/attempts')
  },

  async startRetryAttempt(baseAttempt: Attempt, access: Attempt['access']): Promise<StartAttemptResult> {
    const data = await apiFetch<ApiCreateAttemptResponse>('/api/attempts', {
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
    const attempt = attemptFromResponse(data, config, access)
    attempt.config.mode = 'practica'
    return { attempt, warnings: data.warnings || [], coverage: data.coverage || [] }
  },

  /** Deletes an attempt still in progress or paused (the server refuses a finished one). */
  async discardAttempt(attemptId: string) {
    return apiFetch<{ ok: true; id: string }>(`/api/attempts/${encodeURIComponent(attemptId)}`, { method: 'DELETE' })
  },

  async reportQuestion(payload: { questionId: string; attemptId?: string; reason: string; notes?: string }) {
    return apiFetch<ApiReportCreated>('/api/reports', { method: 'POST', body: JSON.stringify(payload) })
  },
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}
