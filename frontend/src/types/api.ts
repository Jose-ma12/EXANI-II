import type { AnswerOptionId, AreaScore, AttemptQuestion, QuestionAreaKind, ScoredQuestionResult } from './exam'

/*
 * Shapes of the backend JSON responses, as sent by the routes (backend/src/routes). The UI models in
 * types/exam.ts are mapped from these in services/examService.ts.
 */

export type ApiAttemptMode = 'full' | 'practice' | 'retry_wrong'
export type ApiAttemptStatus = 'in_progress' | 'paused' | 'completed' | 'expired'
export type ApiEnglishLevel = 'Satisfactorio' | 'Aún no satisfactorio' | null

/** attempt block of GET/POST /api/attempts/:id (buildAttemptResponse). */
export interface ApiAttempt {
  id: string
  userId: number | null
  folio: string
  mode: ApiAttemptMode
  status: ApiAttemptStatus
  selectedModuleSlugs: string[]
  includeEnglish: boolean
  durationSeconds: number | null
  startedAt: number
  expiresAt: number | null
  submittedAt: number | null
  rawScore: number | null
  maxEvaluableScore: number | null
  estimatedIndex: number | null
  englishScore: number | null
  englishTotal: number | null
  englishLevel: ApiEnglishLevel
}

/** Report of a closed attempt (scoreAttempt). */
export interface ApiReport {
  estimatedIndexIsOrientative: boolean
  totalCorrect: number
  totalQuestions: number
  totalEvaluable: number
  globalPercent: number
  estimatedIndex: number
  areaScores: AreaScore[]
  englishDiagnostic: AreaScore | null
  englishLevel: ApiEnglishLevel
  questions: ScoredQuestionResult[]
}

export interface ApiCoverageItem { areaSlug: string; requested: number; selected: number }

export interface ApiAttemptResponse {
  attempt: ApiAttempt
  questions: AttemptQuestion[]
  answers: Record<string, AnswerOptionId | null>
  flagged: Record<string, boolean>
  report?: ApiReport
  // Server clock when the response was built (absent from older servers)
  serverNow?: number
}

/** POST /api/attempts */
export interface ApiCreateAttemptResponse extends ApiAttemptResponse {
  warnings: string[]
  coverage: ApiCoverageItem[]
}

/** POST /api/attempts/:id/submit */
export interface ApiSubmitResponse extends ApiAttemptResponse {
  ok: true
  report: ApiReport
}

/** Row of GET /api/attempts */
export interface HistoryAttempt {
  id: string
  folio: string
  mode: ApiAttemptMode
  status: ApiAttemptStatus
  selectedModuleSlugs: string[]
  includeEnglish: boolean
  startedAt: number
  expiresAt: number | null
  submittedAt: number | null
  rawScore: number | null
  maxEvaluableScore: number | null
  estimatedIndex: number | null
  englishScore: number | null
  englishTotal: number | null
  englishLevel: ApiEnglishLevel
}

// subareaSlug and answered come with the subarea rows (absent from older servers)
export interface AccuracyRow { areaSlug: string; areaName: string; subareaName?: string; subareaSlug?: string; answered?: number; kind?: QuestionAreaKind; correct: number; total: number; percent: number }

/** Metrics over every attempt of the user (only sent with the first page). */
export interface HistoryMetrics {
  totalCompleted: number
  averageIndex: number | null
  bestIndex: number | null
  lastEnglishLevel: ApiEnglishLevel
  accuracyByArea: AccuracyRow[]
  accuracyBySubarea: AccuracyRow[]
}

export interface HistoryPage {
  attempts: HistoryAttempt[]
  nextCursor: string | null
  metrics?: HistoryMetrics
}

/** Area or module of GET /api/catalog */
export interface ApiCatalogArea {
  id: string
  slug: string
  name: string
  kind: QuestionAreaKind
  isModule: boolean
  isGeneral: boolean
  isStandalone: boolean
  isDiagnostic: boolean
  questionQuota: number
  description: string
  availableQuestions: number
  breakdown: { label: string; slug: string; count: number }[]
}

export interface ApiCatalog {
  areas: ApiCatalogArea[]
  englishArea: ApiCatalogArea | null
  modules: ApiCatalogArea[]
}

export interface ApiReportCreated { ok: true; reportId: string }
