import { defineStore } from 'pinia'
import { examService, type AnswerBatchEntry, type PendingAnswer } from '../services/examService'
import type { ApiError } from '../services/apiClient'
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

// Answers are queued and sent together instead of one Firestore write per click (Spark daily quota)
const AUTOSAVE_INTERVAL_MS = 25_000

interface PendingSaves {
  attemptId: string
  items: Record<string, PendingAnswer>
}

let flushTimer: number | null = null
let inflightSave: Promise<void> | null = null

// A submit that failed for a transient reason (network, 5xx, 429) is retried on this cadence and on "online"
const SUBMIT_RETRY_MS = 15_000

/**
 * idle: nothing in flight. sending: one submit request in flight. retrying: waiting for the next automatic
 * retry. rejected: the server refused it, so there is no automatic retry.
 */
export type SubmitStatus = 'idle' | 'sending' | 'retrying' | 'rejected'
export interface SubmitFailure { status: number | null; message: string }

let submitRetryTimer: number | null = null
let onlineHandler: (() => void) | null = null

function describeSubmitError(err: unknown): SubmitFailure & { retryable: boolean } {
  const raw = (err as ApiError | null)?.status
  const status = typeof raw === 'number' ? raw : null
  const serverMessage = err instanceof Error ? err.message : ''
  if (status === null) return { status, retryable: true, message: 'No hay conexión con el servidor.' }
  if (status >= 500 || status === 429) return { status, retryable: true, message: `El servidor no pudo procesar el envío (HTTP ${status}).` }
  if (status === 401) return { status, retryable: false, message: 'Tu sesión expiró. Inicia sesión de nuevo para enviar el examen.' }
  if (status === 404) return { status, retryable: false, message: 'El servidor no encontró este intento: pudo eliminarse o pertenecer a otra cuenta.' }
  if (status === 409) return { status, retryable: false, message: `El servidor rechazó el envío: ${serverMessage || 'el intento ya está cerrado.'}` }
  return { status, retryable: false, message: `El servidor rechazó el envío (HTTP ${status})${serverMessage ? `: ${serverMessage}` : '.'}` }
}

function toEntries(items: Record<string, PendingAnswer>): AnswerBatchEntry[] {
  return Object.entries(items).map(([questionId, patch]) => ({ questionId, ...patch }))
}

interface PersistedState {
  attempt: Attempt | null
  pendingSaves: PendingSaves | null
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
      pendingSaves: parsed.pendingSaves ?? null,
      lastResult: parsed.lastResult ?? null,
      darkMode: loadTheme() ?? parsed.darkMode ?? false,
      showTimer: parsed.showTimer ?? true,
      setupDraft: { ...defaultConfig(), ...(parsed.setupDraft ?? {}) },
      accessDraft: { ...defaultAccess(), ...(parsed.accessDraft ?? {}), password: '' },
    }
  } catch {
    return {
      attempt: null,
      pendingSaves: null,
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
    // Not persisted: after a reload an expired, unsent attempt is simply submitted again
    submitStatus: 'idle' as SubmitStatus,
    submitFailure: null as SubmitFailure | null,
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
        pendingSaves: this.pendingSaves,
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
      // Answers queued before a reload or a closed tab are sent again (the server ignores unchanged ones)
      this.pendingSaves = loaded.pendingSaves?.attemptId === loaded.attempt?.id ? loaded.pendingSaves : null
      if (this.pendingSaves) this._scheduleFlush()
      this.lastResult = loaded.lastResult
      this.darkMode = loaded.darkMode
      this.showTimer = loaded.showTimer
      // keep the configuration chosen before logging in when the account has nothing saved yet
      this.setupDraft = hasSaved ? loaded.setupDraft : carriedDraft
      this.accessDraft = loaded.accessDraft
      this.warnings = []
      this._resetSubmit()
      this.applyTheme()
      // Time ran out while the page was closed, or the submit never arrived: send it now
      // (not while the account must change its password: the server would reject it; the exam view retries later)
      const mustChangePassword = !!useAuthStore().user?.credentialChangeRequired
      if (!mustChangePassword && this.attempt?.status === 'active' && this.attempt.expiresAt && Date.now() >= this.attempt.expiresAt) {
        void this.finishAttempt(true)
      }
    },

    // Must run while auth.user is still set so the user's own key is removed
    clearForLogout() {
      try {
        localStorage.removeItem(storageKey())
        localStorage.removeItem(storageKey('anon'))
      } catch { /* storage unavailable */ }
      this._cancelFlush()
      this._resetSubmit()
      this.attempt = null
      this.pendingSaves = null
      this.lastResult = null
      this.warnings = []
      this.loading = false
      this.setupDraft = defaultConfig()
      this.accessDraft = defaultAccess()
    },

    async startNewAttempt() {
      await this.flushAnswers()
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
      await this.flushAnswers()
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
      await this.flushAnswers()
      this.loading = true
      try {
        // The server picks the failed questions from its own (frozen) results of the source attempt
        const res = await examService.startRetryAttempt(this.attempt, { ...this.accessDraft })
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
      const fromArea = this.attempt.questions[this.attempt.currentIndex]?.areaId
      this.attempt.currentIndex = clamped
      this._persist()
      // Moving to another area/section is a natural checkpoint for the queued answers
      if (fromArea !== this.attempt.questions[clamped]?.areaId) void this.flushAnswers()
    },
    nextQuestion() { if (this.attempt) this.goToQuestion(this.attempt.currentIndex + 1) },
    prevQuestion() { if (this.attempt) this.goToQuestion(this.attempt.currentIndex - 1) },

    selectAnswer(questionId: string, option: AnswerOptionId) {
      // Once a submit has started (or is pending a retry) the answers are frozen
      if (!this.attempt || this.attempt.status !== 'active' || this.submitStatus !== 'idle') return
      this.attempt.answers[questionId] = option
      this._queueSave(questionId, { selectedOption: option })
    },

    clearAnswer(questionId: string) {
      if (!this.attempt || this.attempt.status !== 'active' || this.submitStatus !== 'idle') return
      if (this.attempt.config.mode !== 'practica') return
      this.attempt.answers[questionId] = null
      this._queueSave(questionId, { selectedOption: null })
    },

    toggleFlag(questionId: string) {
      if (!this.attempt || this.submitStatus !== 'idle') return
      const next = !this.attempt.flagged[questionId]
      this.attempt.flagged[questionId] = next
      this._queueSave(questionId, { isFlagged: next })
    },

    /** Records a change locally (persisted, so a reload keeps it) and schedules the next batched save. */
    _queueSave(questionId: string, patch: PendingAnswer) {
      if (!this.attempt) return
      if (this.pendingSaves?.attemptId !== this.attempt.id) this.pendingSaves = { attemptId: this.attempt.id, items: {} }
      this.pendingSaves.items[questionId] = { ...this.pendingSaves.items[questionId], ...patch }
      this._persist()
      this._scheduleFlush()
    },

    _scheduleFlush() {
      if (flushTimer !== null) return
      flushTimer = window.setTimeout(() => {
        flushTimer = null
        void this.flushAnswers()
      }, AUTOSAVE_INTERVAL_MS)
    },

    _cancelFlush() {
      if (flushTimer !== null) window.clearTimeout(flushTimer)
      flushTimer = null
    },

    /** Waits until no batch is in flight, so later requests (submit) never race an earlier save. */
    async _settleSaves() {
      while (inflightSave) await inflightSave
    },

    /** Removes and returns the queued changes of `attemptId`. */
    _takePending(attemptId: string): Record<string, PendingAnswer> {
      const pending = this.pendingSaves
      if (!pending || pending.attemptId !== attemptId) return {}
      this.pendingSaves = null
      return pending.items
    },

    /** Puts back changes that could not be delivered, without overwriting newer ones queued meanwhile. */
    _restorePending(attemptId: string, items: Record<string, PendingAnswer>) {
      if (!Object.keys(items).length) return
      const current = this.pendingSaves?.attemptId === attemptId ? this.pendingSaves.items : {}
      const merged: Record<string, PendingAnswer> = { ...items }
      for (const [id, patch] of Object.entries(current)) merged[id] = { ...merged[id], ...patch }
      this.pendingSaves = { attemptId, items: merged }
    },

    /**
     * Sends every queued change in one request. Never throws: on a network error the changes stay queued
     * and are retried on the next cycle. `keepalive` is used when the tab is hidden or being closed.
     */
    async flushAnswers(options: { keepalive?: boolean } = {}): Promise<boolean> {
      this._cancelFlush()
      await this._settleSaves()
      const attemptId = this.pendingSaves?.attemptId
      if (!attemptId) return true
      const items = this._takePending(attemptId)
      const entries = toEntries(items)
      if (!entries.length) return true
      let ok = true
      inflightSave = (async () => {
        const result = await examService.saveAnswersBatch(attemptId, entries, options)
        if (result === 'failed') {
          ok = false
          this._restorePending(attemptId, items)
        }
        this._persist()
        if (this.pendingSaves) this._scheduleFlush()
      })()
      try {
        await inflightSave
      } finally {
        inflightSave = null
      }
      return ok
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
      // A submit in flight, waiting for its retry or rejected by the server is not restarted by the clock
      if (this.submitStatus !== 'idle') return
      if (now >= this.attempt.expiresAt) {
        this.attempt.expiresAt = now
        void this.finishAttempt(true)
      }
    },

    getRemainingMs(now = Date.now()): number | null {
      if (!this.attempt) return null
      if (this.attempt.status === 'paused') return this.attempt.remainingMs
      if (!this.attempt.expiresAt) return null
      return Math.max(0, this.attempt.expiresAt - now)
    },

    /**
     * Submits the attempt; only one submit is ever in flight. A transient failure (network, 5xx, 429)
     * schedules retries every 15 s and on "online"; a rejection (401, 404, 409...) stops and keeps the reason.
     * Automatic submits never throw; a manual one rethrows after recording the failure.
     */
    async finishAttempt(auto = false) {
      if (!this.attempt || this.attempt.status === 'finished' || this.submitStatus === 'sending') return
      const attempt = this.attempt
      this._cancelSubmitRetry()
      this.submitStatus = 'sending'
      this.submitFailure = null
      // Every queued answer is delivered (and awaited) before scoring: inside the submit itself, atomically
      this._cancelFlush()
      await this._settleSaves()
      const pending = this._takePending(attempt.id)
      try {
        const result = await examService.submitAttempt(attempt, toEntries(pending))
        if (this.attempt !== attempt) return { auto, result }
        attempt.status = 'finished'
        attempt.finishedAt = Date.now()
        if (attempt.expiresAt && attempt.expiresAt < attempt.finishedAt) {
          attempt.finishedAt = attempt.expiresAt
        }
        this.lastResult = result
        this.submitStatus = 'idle'
        this._persist()
        return { auto, result }
      } catch (err) {
        // The answers stay queued (and persisted) so the next submit sends them
        this._restorePending(attempt.id, pending)
        this._persist()
        if (this.attempt !== attempt) {
          this.submitStatus = 'idle'
        } else {
          const { retryable, ...failure } = describeSubmitError(err)
          this.submitFailure = failure
          this.submitStatus = retryable ? 'retrying' : 'rejected'
          if (retryable) this._scheduleSubmitRetry()
        }
        if (!auto) throw err
        return null
      }
    },

    /** Retries a failed submit now (button, timer or "online"); ignored while one is in flight or after a rejection. */
    async retrySubmit() {
      if (this.submitStatus !== 'retrying') return
      await this.finishAttempt(true)
    },

    _scheduleSubmitRetry() {
      if (submitRetryTimer !== null) window.clearTimeout(submitRetryTimer)
      submitRetryTimer = window.setTimeout(() => {
        submitRetryTimer = null
        void this.retrySubmit()
      }, SUBMIT_RETRY_MS)
      if (!onlineHandler) {
        onlineHandler = () => { void this.retrySubmit() }
        window.addEventListener('online', onlineHandler)
      }
    },

    _cancelSubmitRetry() {
      if (submitRetryTimer !== null) window.clearTimeout(submitRetryTimer)
      submitRetryTimer = null
      if (onlineHandler) window.removeEventListener('online', onlineHandler)
      onlineHandler = null
    },

    _resetSubmit() {
      this._cancelSubmitRetry()
      this.submitStatus = 'idle'
      this.submitFailure = null
    },

    abandonAttempt() {
      this._cancelFlush()
      this._resetSubmit()
      this.pendingSaves = null
      this.attempt = null
      this.lastResult = null
      this.warnings = []
      this.resetAccessDraft()
      this._persist()
    },
  },
})
