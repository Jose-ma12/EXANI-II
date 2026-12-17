import { ENGLISH_AREA, TRANSVERSAL_AREAS, getModuleById } from '../data/catalog'
import { MOCK_QUESTIONS, getQuestionsByAreaId, getQuestionsByModuleId } from '../data/mockBank'
import type {
  AnswerOptionId,
  AreaScore,
  Attempt,
  AttemptQuestion,
  AttemptResult,
  BankQuestion,
  ExamConfig,
  Question,
  ScoredQuestionResult,
} from '../types/exam'

const API_BASE = import.meta.env.VITE_API_URL || '/api'

const delay = (ms = 250) => new Promise((resolve) => setTimeout(resolve, ms))

async function apiFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const message = (data && (data.error || data.message)) || `Error HTTP ${res.status}`
    throw new Error(message)
  }
  return data as T
}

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
    })) as AreaScore[],
    englishDiagnostic: report.englishDiagnostic ?? null,
    englishLevel: report.englishLevel ?? null,
    questions: (report.questions || []) as ScoredQuestionResult[],
  }
}

// ---------- Local fallback (kept for offline/dev without backend) ----------
function stripAnswer(question: BankQuestion): AttemptQuestion {
  const { correctOption: _correctOption, explanations: _explanations, ...rest } = question
  return rest
}
function buildQuestionsLocal(config: ExamConfig): { questions: AttemptQuestion[]; warnings: string[] } {
  const selected: BankQuestion[] = []
  const warnings: string[] = []
  for (const area of TRANSVERSAL_AREAS) {
    const qs = getQuestionsByAreaId(area.id)
    if (qs.length === 0) warnings.push(`No hay reactivos de muestra para "${area.name}".`)
    selected.push(...qs)
  }
  for (const moduleId of config.moduleIds) {
    const mod = getModuleById(moduleId)
    const qs = getQuestionsByModuleId(moduleId)
    if (!mod) continue
    if (qs.length === 0) warnings.push(`El módulo "${mod.name}" aún no tiene reactivos en el banco local de muestra. Puedes continuar con las áreas disponibles.`)
    else selected.push(...qs)
  }
  if (config.includeEnglish) {
    const qs = getQuestionsByAreaId(ENGLISH_AREA.id)
    if (qs.length === 0) warnings.push('No hay reactivos de muestra para Inglés diagnóstico.')
    selected.push(...qs)
  }
  const finalQs = selected.length === 0 ? MOCK_QUESTIONS.slice(0, 6) : selected
  if (selected.length === 0) warnings.push('No se encontraron reactivos para la configuración elegida. Se cargó una muestra mínima.')
  return { questions: finalQs.map(stripAnswer), warnings }
}

export interface StartAttemptResult {
  attempt: Attempt
  warnings: string[]
  coverage?: { areaSlug: string; requested: number; selected: number }[]
}

export const examService = {
  async getCatalog() {
    try {
      return await apiFetch<any>('/catalog')
    } catch {
      await delay(120)
      return { transversalAreas: TRANSVERSAL_AREAS, englishArea: ENGLISH_AREA, modules: [] }
    }
  },

  async startAttempt(config: ExamConfig, access: Attempt['access']): Promise<StartAttemptResult> {
    try {
      const data = await apiFetch<any>('/attempts', {
        method: 'POST',
        body: JSON.stringify({
          folio: access.folio || 'EXA-LOCAL',
          mode: mapModeToApi(config.mode),
          selectedModuleSlugs: config.moduleIds,
          includeEnglish: config.includeEnglish,
          config: { nombre: access.nombre, sede: access.sede },
        }),
      })
      const attempt = mapAttemptFromApi(data.attempt, config, access, data.questions as AttemptQuestion[], data.answers || {}, data.flagged || {})
      // prefer server authoritative expiresAt
      if (data.attempt?.expiresAt) attempt.expiresAt = data.attempt.expiresAt
      if (data.attempt?.startedAt) attempt.startedAt = data.attempt.startedAt
      attempt.remainingMs = attempt.expiresAt ? Math.max(0, attempt.expiresAt - Date.now()) : null
      return { attempt, warnings: data.warnings || [], coverage: data.coverage || [] }
    } catch (err: any) {
      // fallback local
      console.warn('Backend no disponible, usando banco local:', err?.message)
      const { questions, warnings } = buildQuestionsLocal(config)
      const now = Date.now()
      const durationMs = config.mode === 'simulacro' ? config.durationMinutes * 60 * 1000 : null
      const attempt: Attempt = {
        id: `att-${now}`,
        config,
        status: 'active',
        questions,
        answers: Object.fromEntries(questions.map((q) => [q.id, null])),
        flagged: Object.fromEntries(questions.map((q) => [q.id, false])),
        currentIndex: 0,
        startedAt: now,
        expiresAt: durationMs ? now + durationMs : null,
        pausedAt: null,
        remainingMs: durationMs,
        finishedAt: null,
        access,
      }
      return { attempt, warnings: [...warnings, 'Aviso: no se pudo conectar al backend; se usó el banco local de muestra.'] }
    }
  },

  async getAttempt(attemptId: string, config: ExamConfig, access: Attempt['access']): Promise<{ attempt: Attempt; report?: AttemptResult } | null> {
    try {
      const data = await apiFetch<any>(`/attempts/${attemptId}`)
      const attempt = mapAttemptFromApi(data.attempt, config, access, data.questions as AttemptQuestion[], data.answers || {}, data.flagged || {})
      const report = data.report ? mapReportFromApi(data.report, data.attempt.id, attempt.config.mode) : undefined
      return { attempt, report }
    } catch {
      return null
    }
  },

  async saveAnswer(attemptId: string, questionId: string, payload: { selectedOption?: AnswerOptionId | null; isFlagged?: boolean }) {
    try {
      await apiFetch(`/attempts/${attemptId}/answers/${encodeURIComponent(questionId)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      })
      return true
    } catch {
      return false
    }
  },

  async submitAttempt(attempt: Attempt): Promise<AttemptResult> {
    try {
      const data = await apiFetch<any>(`/attempts/${attempt.id}/submit`, { method: 'POST' })
      const report = data.report || data
      return mapReportFromApi(report, attempt.id, attempt.config.mode)
    } catch (err) {
      // local fallback scoring
      console.warn('Submit en backend falló, calificando localmente:', (err as any)?.message)
      return localSubmit(attempt)
    }
  },

  buildRetryConfigFromResult(result: AttemptResult, base: ExamConfig): { config: ExamConfig; questionIds: string[] } {
    const failedIds = result.questions
      .filter((q) => q.question.areaKind !== 'diagnostico' && !q.isCorrect)
      .map((q) => q.question.id)
    return { config: { ...base, mode: 'practica', durationMinutes: 0, pauseAllowed: true }, questionIds: failedIds }
  },

  async startRetryAttempt(baseAttempt: Attempt, questionIds: string[], access: Attempt['access']): Promise<StartAttemptResult> {
    // try backend retry endpoint
    try {
      const data = await apiFetch<any>('/attempts', {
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
    } catch (err: any) {
      console.warn('Retry backend falló, usando local:', err?.message)
      const source = new Map(baseAttempt.questions.map((q) => [q.id, q]))
      const questions = questionIds.map((id) => source.get(id)).filter((q): q is AttemptQuestion => !!q)
      const finalQuestions = questions.length > 0 ? questions : baseAttempt.questions.filter((q) => q.areaKind !== 'diagnostico')
      const now = Date.now()
      const attempt: Attempt = {
        id: `att-${now}`,
        config: { ...baseAttempt.config, mode: 'practica', durationMinutes: 0, pauseAllowed: true },
        status: 'active',
        questions: finalQuestions,
        answers: Object.fromEntries(finalQuestions.map((q) => [q.id, null])),
        flagged: Object.fromEntries(finalQuestions.map((q) => [q.id, false])),
        currentIndex: 0,
        startedAt: now,
        expiresAt: null,
        pausedAt: null,
        remainingMs: null,
        finishedAt: null,
        access,
      }
      const warnings = questions.length === 0 ? ['No había preguntas falladas para repetir; se cargó un repaso general.'] : []
      return { attempt, warnings }
    }
  },
}

function localSubmit(attempt: Attempt): AttemptResult {
  const bankById = new Map<string, BankQuestion>(MOCK_QUESTIONS.map((q) => [q.id, q]))
  const scored: ScoredQuestionResult[] = attempt.questions.map((q) => {
    const key = bankById.get(q.id)
    const correctOption: AnswerOptionId = key?.correctOption ?? 'A'
    const explanations = key?.explanations ?? { A: 'Sin justificación disponible (modo local).', B: 'Sin justificación disponible (modo local).', C: 'Sin justificación disponible (modo local).' }
    const selected = attempt.answers[q.id] ?? null
    return { question: q as Question, selected, correctOption, isCorrect: selected === correctOption, explanations }
  })
  const evaluable = scored.filter((r) => r.question.areaKind !== 'diagnostico')
  const totalCorrect = evaluable.filter((r) => r.isCorrect).length
  const totalEvaluable = evaluable.length
  const globalPercent = totalEvaluable === 0 ? 0 : (totalCorrect / totalEvaluable) * 100
  const estimatedScore = Math.round(700 + (globalPercent / 100) * 600)
  const areaMap = new Map<string, ScoredQuestionResult[]>()
  for (const r of scored) { const list = areaMap.get(r.question.areaId) ?? []; list.push(r); areaMap.set(r.question.areaId, list) }
  const areaScores: AreaScore[] = []
  let englishDiagnostic: AreaScore | null = null
  for (const [areaId, items] of areaMap.entries()) {
    const first = items[0]!
    const byTopic = new Map<string, ScoredQuestionResult[]>()
    for (const item of items) { const t = item.question.topic || 'General'; const list = byTopic.get(t) ?? []; list.push(item); byTopic.set(t, list) }
    const breakdown = Array.from(byTopic.entries()).map(([label, rs]) => { const correct = rs.filter((x) => x.isCorrect).length; const total = rs.length; return { label, correct, total, percent: total === 0 ? 0 : (correct / total) * 100 } })
    const correct = items.filter((x) => x.isCorrect).length
    const total = items.length
    const score: AreaScore = { areaId, areaName: first.question.areaName, kind: first.question.areaKind, correct, total, percent: total === 0 ? 0 : (correct / total) * 100, breakdown }
    if (score.kind === 'diagnostico') englishDiagnostic = score; else areaScores.push(score)
  }
  areaScores.sort((a, b) => { const order = { transversal: 0, modulo: 1, diagnostico: 2 } as const; return (order[a.kind] - order[b.kind]) || a.areaName.localeCompare(b.areaName, 'es') })
  const englishLevel = englishDiagnostic ? (englishDiagnostic.percent >= 60 ? 'Satisfactorio' : 'Aún no satisfactorio') : null
  return { attemptId: attempt.id, finishedAt: Date.now(), mode: attempt.config.mode, totalCorrect, totalQuestions: scored.length, totalEvaluable, globalPercent, estimatedScore, areaScores, englishDiagnostic, englishLevel, questions: scored }
}

export function formatDuration(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return [h, m, s].map((n) => String(n).padStart(2, '0')).join(':')
}
