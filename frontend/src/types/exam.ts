export type ExamMode = 'simulacro' | 'practica'
export type AttemptStatus = 'idle' | 'active' | 'paused' | 'finished'
export type QuestionAreaKind = 'transversal' | 'modulo' | 'diagnostico'

export type AnswerOptionId = 'A' | 'B' | 'C'

export interface AnswerOption {
  id: AnswerOptionId
  text: string
}

export interface Question {
  id: string
  areaId: string
  areaName: string
  areaKind: QuestionAreaKind
  subject: string
  topic: string
  passageId?: string
  passageText?: string
  passageTitle?: string
  prompt: string
  options: [AnswerOption, AnswerOption, AnswerOption]
  imageUrl?: string
}

export interface QuestionAnswerKey {
  questionId: string
  correctOption: AnswerOptionId
  explanations: Record<AnswerOptionId, string>
}

export interface BankQuestion extends Question {
  correctOption: AnswerOptionId
  explanations: Record<AnswerOptionId, string>
}

export interface AreaDefinition {
  id: string
  name: string
  kind: QuestionAreaKind
  description: string
  officialQuestionCount: number
  breakdown: { label: string; count: number }[]
}

export interface ModuleDefinition {
  id: string
  name: string
  type: 'especifico' | 'general'
  officialQuestionCount: number
  description: string
  available: boolean
}

export interface QuickProfile {
  id: string
  name: string
  description: string
  moduleIds: string[]
  includeEnglish: boolean
}

export interface ExamConfig {
  mode: ExamMode
  moduleIds: string[]
  includeEnglish: boolean
  simulateAccess: boolean
  durationMinutes: number
  pauseAllowed: boolean
  // Practice only: "area/subarea" keys of the areas narrowed to some subareas (absent or empty: all)
  subareaSlugs?: string[]
  // Practice only: total questions (absent or null: all of them)
  questionLimit?: number | null
}

export interface AccessData {
  folio: string
  password: string
  nombre: string
  sede: string
  accepted: boolean
  sessionSelected: boolean
}

export interface AttemptQuestion extends Question {
  // no correct answer in active attempt
}

export interface Attempt {
  id: string
  config: ExamConfig
  status: AttemptStatus
  questions: AttemptQuestion[]
  answers: Record<string, AnswerOptionId | null>
  flagged: Record<string, boolean>
  currentIndex: number
  startedAt: number | null
  expiresAt: number | null
  pausedAt: number | null
  // Time spent in finished pauses (absent in attempts saved before it existed: 0)
  pausedTotalMs?: number
  remainingMs: number | null
  finishedAt: number | null
  access: AccessData
  // Server clock minus the device's, so expiresAt is measured on the server's time (absent: 0)
  clockOffsetMs?: number
}

export interface ScoredQuestionResult {
  question: Question
  selected: AnswerOptionId | null
  correctOption: AnswerOptionId
  isCorrect: boolean
  explanations: Record<AnswerOptionId, string>
}

export interface AreaScore {
  areaId: string
  areaName: string
  kind: QuestionAreaKind
  correct: number
  total: number
  percent: number
  // One row per official subarea (slug is absent in reports cached before it existed)
  breakdown: { slug?: string; label: string; correct: number; total: number; percent: number }[]
}

export interface AttemptResult {
  attemptId: string
  finishedAt: number
  mode: ExamMode
  totalCorrect: number
  totalQuestions: number
  totalEvaluable: number
  globalPercent: number
  estimatedScore: number
  areaScores: AreaScore[]
  englishDiagnostic: AreaScore | null
  englishLevel: 'Satisfactorio' | 'Aún no satisfactorio' | null
  questions: ScoredQuestionResult[]
}
