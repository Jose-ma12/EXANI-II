import { defineStore } from 'pinia'
import { examService } from '../services/examService'
import { useAuthStore } from './authStore'
import type { AccessData, AnswerOptionId, Attempt, AttemptResult, ExamConfig } from '../types/exam'

const STORAGE_BASE = 'exani-simulador-v1'
// Theme is a device preference, shared by every account
const THEME_KEY = `${STORAGE_BASE}:theme`

function loadTheme(): boolean | null {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === null ? null : v === 'dark'
  } catch {
    return null
  }
}

interface PersistedState {
  attempt: Attempt | null
  lastResult: AttemptResult | null
  darkMode: boolean
  showTimer: boolean
  setupDraft: ExamConfig
  accessDraft: AccessData
}

function storageKey(uid?: number | 'anon') {
  if (uid !== undefined) return `${STORAGE_BASE}:u:${uid}`
  // Lazy import guard: auth store may not be ready during initial module eval
  try {
    const auth = useAuthStore()
    return `${STORAGE_BASE}:u:${auth.user?.id ?? 'anon'}`
  } catch {
    return `${STORAGE_BASE}:u:anon`
  }
}

function defaultConfig(): ExamConfig {
  return {
    mode: 'simulacro',
    moduleIds: ['calculo', 'fisica'],
    includeEnglish: true,
    simulateAccess: false,
    durationMinutes: 270,
    pauseAllowed: false,
  }
}

function defaultAccess(): AccessData {
  return {
    folio: '',
    password: '',
    nombre: '',
    sede: 'En línea',
    accepted: false,
    sessionSelected: false,
  }
}

function persistedAccess(access: AccessData): AccessData {
  return { ...access, password: '' }
}

function loadState(): PersistedState {
  try {
    const raw = localStorage.getItem(storageKey())
    if (!raw) throw new Error('no state')
    const parsed = JSON.parse(raw) as Partial<PersistedState>
    return {
      attempt: parsed.attempt ?? null,
      lastResult: parsed.lastResult ?? null,
      darkMode: loadTheme() ?? parsed.darkMode ?? false,
      showTimer: parsed.showTimer ?? true,
      setupDraft: { ...defaultConfig(), ...(parsed.setupDraft ?? {}) },
      accessDraft: { ...defaultAccess(), ...(parsed.accessDraft ?? {}), password: '' },
    }
  } catch {
    return {
      attempt: null,
      lastResult: null,
      darkMode: loadTheme() ?? false,
      showTimer: true,
      setupDraft: defaultConfig(),
      accessDraft: defaultAccess(),
    }
  }
}

function persist(state: PersistedState) {
  try {
    const safeState = { ...state, accessDraft: persistedAccess(state.accessDraft) }
    localStorage.setItem(storageKey(), JSON.stringify(safeState))
    localStorage.setItem(THEME_KEY, state.darkMode ? 'dark' : 'light')
  } catch { /* storage unavailable */ }
}

export const useExamStore = defineStore('exam', {
  state: () => ({
    ...loadState(),
    loading: false,
    warnings: [] as string[],
  }),

  getters: {
    hasActiveAttempt: (state) => state.attempt?.status === 'active' || state.attempt?.status === 'paused',
    hasFinishedAttempt: (state) => state.attempt?.status === 'finished' && !!state.lastResult,
    currentQuestion(state) {
      if (!state.attempt) return null
      return state.attempt.questions[state.attempt.currentIndex] ?? null
    },
    totalQuestions: (state) => state.attempt?.questions.length ?? 0,
    answeredCount(state) {
      if (!state.attempt) return 0
      return Object.values(state.attempt.answers).filter((v) => v !== null && v !== undefined).length
    },
    unansweredCount(): number {
      return this.totalQuestions - this.answeredCount
    },
    flaggedCount(state) {
      if (!state.attempt) return 0
      return Object.values(state.attempt.flagged).filter(Boolean).length
    },
    isPractice: (state) => state.attempt?.config.mode === 'practica',
    isSimulacro: (state) => state.attempt?.config.mode === 'simulacro',
  },

  actions: {
    _persist() {
      persist({
        attempt: this.attempt,
        lastResult: this.lastResult,
        darkMode: this.darkMode,
        showTimer: this.showTimer,
        setupDraft: this.setupDraft,
        accessDraft: this.accessDraft,
      })
    },

    setDarkMode(value: boolean) {
      this.darkMode = value
      document.documentElement.classList.toggle('dark', value)
      this._persist()
    },
    toggleDarkMode() { this.setDarkMode(!this.darkMode) },
    setShowTimer(value: boolean) { this.showTimer = value; this._persist() },
    applyTheme() { document.documentElement.classList.toggle('dark', this.darkMode) },

    updateSetupDraft(patch: Partial<ExamConfig>) {
      this.setupDraft = { ...this.setupDraft, ...patch }
      if (this.setupDraft.mode === 'simulacro') {
        this.setupDraft.durationMinutes = 270
        this.setupDraft.pauseAllowed = false
      } else {
        this.setupDraft.pauseAllowed = true
        if (this.setupDraft.durationMinutes === 270) this.setupDraft.durationMinutes = 0
      }
      this._persist()
    },

    updateAccessDraft(patch: Partial<AccessData>) {
      this.accessDraft = { ...this.accessDraft, ...patch }
      this._persist()
    },

    resetAccessDraft() { this.accessDraft = defaultAccess(); this._persist() },

    hydrateForCurrentUser() {
      let hasSaved = false
      try { hasSaved = localStorage.getItem(storageKey()) !== null } catch { /* storage unavailable */ }
      const carriedDraft = this.setupDraft
      const loaded = loadState()
      this.attempt = loaded.attempt
      this.lastResult = loaded.lastResult
      this.darkMode = loaded.darkMode
      this.showTimer = loaded.showTimer
      // keep the configuration chosen before logging in when the account has nothing saved yet
      this.setupDraft = hasSaved ? loaded.setupDraft : carriedDraft
      this.accessDraft = loaded.accessDraft
      this.warnings = []
      this.applyTheme()
    },

    // Must run while auth.user is still set so the user's own key is removed
    clearForLogout() {
      try {
        localStorage.removeItem(storageKey())
        localStorage.removeItem(storageKey('anon'))
      } catch { /* storage unavailable */ }
      this.attempt = null
      this.lastResult = null
      this.warnings = []
      this.loading = false
      this.setupDraft = defaultConfig()
      this.accessDraft = defaultAccess()
    },

    async startNewAttempt() {
      this.loading = true
      this.warnings = []
      try {
        const res = await examService.startAttempt(this.setupDraft, { ...this.accessDraft })
        this.attempt = res.attempt
        this.warnings = res.warnings
        this.lastResult = null
        this._persist()
        return res
      } finally {
        this.loading = false
      }
    },

    /** Starts a practice assigned by a teacher: preloads its configuration into the simulator and links the attempt. */
    async startAssignment(config: { mode: 'practice' | 'full'; selectedModuleSlugs: string[]; includeEnglish: boolean }, assignmentId: string) {
      this.updateSetupDraft({
        mode: config.mode === 'full' ? 'simulacro' : 'practica',
        moduleIds: [...config.selectedModuleSlugs],
        includeEnglish: config.includeEnglish,
        simulateAccess: false,
      })
      this.loading = true
      this.warnings = []
      try {
        const res = await examService.startAttempt(this.setupDraft, { ...this.accessDraft }, assignmentId)
        this.attempt = res.attempt
        this.warnings = res.warnings
        this.lastResult = null
        this._persist()
        return res
      } finally {
        this.loading = false
      }
    },

    async startRetryFailed() {
      if (!this.attempt || !this.lastResult) return null
      const failedIds = this.lastResult.questions
        .filter((q) => q.question.areaKind !== 'diagnostico' && !q.isCorrect)
        .map((q) => q.question.id)
      this.loading = true
      try {
        const res = await examService.startRetryAttempt(this.attempt, failedIds, { ...this.accessDraft })
        this.attempt = res.attempt
        this.warnings = res.warnings
        this.lastResult = null
        this._persist()
        return res
      } finally {
        this.loading = false
      }
    },

    async loadAttemptFromServer(attemptId: string) {
      this.loading = true
      try {
        const config = this.setupDraft
        const access = this.accessDraft
        const res = await examService.getAttempt(attemptId, config, access)
        if (!res) return null
        this.attempt = res.attempt
        if (res.report) this.lastResult = res.report
        this._persist()
        return res
      } finally {
        this.loading = false
      }
    },

    goToQuestion(index: number) {
      if (!this.attempt) return
      const clamped = Math.max(0, Math.min(index, this.attempt.questions.length - 1))
      this.attempt.currentIndex = clamped
      this._persist()
    },
    nextQuestion() { if (this.attempt) this.goToQuestion(this.attempt.currentIndex + 1) },
    prevQuestion() { if (this.attempt) this.goToQuestion(this.attempt.currentIndex - 1) },

    selectAnswer(questionId: string, option: AnswerOptionId) {
      if (!this.attempt || this.attempt.status !== 'active') return
      this.attempt.answers[questionId] = option
      this._persist()
      void examService.saveAnswer(this.attempt.id, questionId, { selectedOption: option })
    },

    clearAnswer(questionId: string) {
      if (!this.attempt || this.attempt.status !== 'active') return
      if (this.attempt.config.mode !== 'practica') return
      this.attempt.answers[questionId] = null
      this._persist()
      void examService.saveAnswer(this.attempt.id, questionId, { selectedOption: null })
    },

    toggleFlag(questionId: string) {
      if (!this.attempt) return
      const next = !this.attempt.flagged[questionId]
      this.attempt.flagged[questionId] = next
      this._persist()
      void examService.saveAnswer(this.attempt.id, questionId, { isFlagged: next })
    },

    pauseAttempt() {
      if (!this.attempt || this.attempt.status !== 'active') return
      if (this.attempt.config.mode !== 'practica') return
      const now = Date.now()
      if (this.attempt.expiresAt) {
        this.attempt.remainingMs = Math.max(0, this.attempt.expiresAt - now)
        this.attempt.expiresAt = null
      }
      this.attempt.pausedAt = now
      this.attempt.status = 'paused'
      this._persist()
    },

    resumeAttempt() {
      if (!this.attempt || this.attempt.status !== 'paused') return
      const now = Date.now()
      if (this.attempt.remainingMs && this.attempt.remainingMs > 0) {
        this.attempt.expiresAt = now + this.attempt.remainingMs
      }
      this.attempt.pausedAt = null
      this.attempt.status = 'active'
      this._persist()
    },

    tick(now = Date.now()) {
      if (!this.attempt || this.attempt.status !== 'active') return
      if (!this.attempt.expiresAt) return
      if ((this.attempt as any)._finishing || (this.attempt as any)._submitFailed) return
      if (now >= this.attempt.expiresAt) {
        this.attempt.expiresAt = now
        void this.finishAttempt(true).catch(() => {})
      }
    },

    getRemainingMs(now = Date.now()): number | null {
      if (!this.attempt) return null
      if (this.attempt.status === 'paused') return this.attempt.remainingMs
      if (!this.attempt.expiresAt) return null
      return Math.max(0, this.attempt.expiresAt - now)
    },

    async finishAttempt(auto = false) {
      if (!this.attempt || this.attempt.status === 'finished' || (this.attempt as any)._finishing) return
      const attempt = this.attempt
      ;(attempt as any)._finishing = true
      delete (attempt as any)._submitFailed
      try {
        const result = await examService.submitAttempt(attempt)
        if (this.attempt !== attempt) return { auto, result }
        attempt.status = 'finished'
        attempt.finishedAt = Date.now()
        if (attempt.expiresAt && attempt.expiresAt < attempt.finishedAt) {
          attempt.finishedAt = attempt.expiresAt
        }
        this.lastResult = result
        this._persist()
        return { auto, result }
      } catch (err) {
        ;(attempt as any)._submitFailed = true
        throw err
      } finally {
        delete (attempt as any)._finishing
      }
    },

    abandonAttempt() {
      this.attempt = null
      this.lastResult = null
      this.warnings = []
      this.resetAccessDraft()
      this._persist()
    },
  },
})
