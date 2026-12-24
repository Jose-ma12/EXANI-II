import { defineStore } from 'pinia'
import { examService, type PendingAnswer } from '../services/examService'
import { useAuthStore } from './authStore'
import type { AccessData, AnswerOptionId, Attempt, AttemptResult, ExamConfig } from '../types/exam'
import { PRACTICE_ONLY_AREA_IDS } from '../data/catalog'
import { defaultAccess, defaultConfig, hasStoredState, loadState, persist, removeStoredState } from './exam/persistence'
import {
  cancelFlush, clearInflight, getInflight, mergeUndelivered, queueChange, runSave, scheduleFlush, settleSaves, toEntries, trackInflight,
} from './exam/autosave'
import { cancelSubmitRetry, describeSubmitError, scheduleSubmitRetry, type SubmitFailure, type SubmitStatus } from './exam/submit'

export type { SubmitFailure, SubmitStatus } from './exam/submit'

/*
 * Exam state. The pieces live in ./exam/: persistence.ts (localStorage, questions apart from what changes),
 * autosave.ts (queue of answers sent in batches) and submit.ts (submit errors and retries).
 */
export const useExamStore = defineStore('exam', {
  state: () => ({
    ...loadState(),
    loading: false,
    warnings: [] as string[],
    // Not persisted: after a reload an expired, unsent attempt is simply submitted again
    submitStatus: 'idle' as SubmitStatus,
    submitFailure: null as SubmitFailure | null,
    // Changes on logout or an expired session, so requests still in flight do not write their outcome
    sessionEpoch: 0,
    // Why the last batched save did not reach the server (null once a save succeeds); not persisted
    saveProblem: null as 'offline' | 'server' | null,
    // Past attempt shown on the results page; apart from the attempt in progress, never persisted
    review: null as { attempt: Attempt; result: AttemptResult } | null,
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
      // Changes of a batch still in flight are stored too: if the tab closes and that batch fails, they survive
      const inflight = getInflight()
      persist({
        attempt: this.attempt,
        pendingSaves: inflight ? mergeUndelivered(this.pendingSaves, inflight.attemptId, inflight.items) : this.pendingSaves,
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
        this.setupDraft.moduleIds = this.setupDraft.moduleIds.filter((id) => !PRACTICE_ONLY_AREA_IDS.includes(id))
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
      const hasSaved = hasStoredState()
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
      // Nothing saved on this device and no modules picked before logging in: start from the profile's preferred ones
      const preferred = useAuthStore().user?.defaultModuleSlugs
      const untouched = carriedDraft.moduleIds.join('|') === defaultConfig().moduleIds.join('|')
      if (!hasSaved && untouched && preferred?.length) this.setupDraft = { ...this.setupDraft, moduleIds: [...preferred] }
      this.accessDraft = loaded.accessDraft
      this.warnings = []
      this.review = null
      this._resetSubmit()
      this.applyTheme()
      // Time ran out while the page was closed, or the submit never arrived: send it now
      // (not while the account must change its password: the server would reject it; the exam view retries later)
      const mustChangePassword = !!useAuthStore().user?.credentialChangeRequired
      if (!mustChangePassword && this.attempt?.status === 'active' && this.attempt.expiresAt && this.serverTime() >= this.attempt.expiresAt) {
        void this.finishAttempt(true)
      }
    },

    /** Whether this device holds an exam in progress or answers the server has not confirmed. */
    hasUnsavedWork() {
      return this.hasActiveAttempt || !!this.pendingSaves || !!getInflight()
    },

    /**
     * The session expired with an exam on this device: saves it, with the changes still in flight, under the
     * current account and empties memory only. The same account gets it back on login; another one does not.
     * Must run while auth.user is still set (the storage key depends on it).
     */
    suspendForExpiredSession() {
      this._cancelFlush()
      this._resetSubmit()
      const inflight = getInflight()
      if (inflight) this.pendingSaves = mergeUndelivered(this.pendingSaves, inflight.attemptId, inflight.items)
      this._persist()
      // Requests still in flight must not write their outcome anywhere (see flushAnswers and finishAttempt)
      this.sessionEpoch++
      this.attempt = null
      this.pendingSaves = null
      this.saveProblem = null
      this.lastResult = null
      this.review = null
      this.warnings = []
      this.loading = false
      this.setupDraft = defaultConfig()
      this.accessDraft = defaultAccess()
    },

    // Must run while auth.user is still set so the user's own key is removed
    clearForLogout() {
      removeStoredState()
      this._cancelFlush()
      this._resetSubmit()
      this.sessionEpoch++
      this.attempt = null
      this.pendingSaves = null
      this.saveProblem = null
      this.lastResult = null
      this.review = null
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
        // In a practice English is picked as one more area, so the simulacro's switch does not apply
        const config = this.setupDraft.mode === 'practica' ? { ...this.setupDraft, includeEnglish: false } : this.setupDraft
        const res = await examService.startAttempt(config, { ...this.accessDraft })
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

    /** `source`: the finished attempt to repeat (by default the one just finished on this device). */
    async startRetryFailed(source?: Attempt) {
      const base = source ?? (this.lastResult ? this.attempt : null)
      if (!base || base.status !== 'finished') return null
      await this.flushAnswers()
      this.loading = true
      try {
        // The server picks the failed questions from its own (frozen) results of the source attempt
        const res = await examService.startRetryAttempt(base, { ...this.accessDraft })
        this.attempt = res.attempt
        this.warnings = res.warnings
        this.lastResult = null
        this._persist()
        return res
      } finally {
        this.loading = false
      }
    },

    /**
     * Loads a past attempt into `review` for the results page. The attempt in progress, its position and its
     * answers are never touched; its pending answers are sent first so the server is up to date.
     */
    async loadReview(attemptId: string) {
      await this.flushAnswers()
      const res = await examService.getAttempt(attemptId, this.setupDraft, this.accessDraft)
      if (res?.report) this.review = { attempt: res.attempt, result: res.report }
      return res
    },

    /**
     * Continues an attempt from the history. A closed one is only reviewed (see loadReview), unless it is the
     * attempt of this device, which the server closed meanwhile.
     */
    async loadAttemptFromServer(attemptId: string) {
      await this.flushAnswers()
      this.loading = true
      try {
        const config = this.setupDraft
        const access = this.accessDraft
        const res = await examService.getAttempt(attemptId, config, access)
        if (!res) return null
        const local = this.attempt?.id === res.attempt.id ? this.attempt : null
        if (res.attempt.status === 'finished') {
          if (res.report) this.review = { attempt: res.attempt, result: res.report }
          if (!local || !res.report) return res
          this._resetSubmit()
          this.lastResult = res.report
        } else {
          this.lastResult = null
        }
        if (local) {
          // The server does not know about pauses: keep the local total (an ongoing pause ends here)
          const ongoing = local.status === 'paused' && local.pausedAt ? Math.max(0, Date.now() + (local.clockOffsetMs ?? 0) - local.pausedAt) : 0
          const pausedTotalMs = (local.pausedTotalMs ?? 0) + ongoing
          if (pausedTotalMs) res.attempt.pausedTotalMs = pausedTotalMs
          // Same attempt: keep the position and show the answers still waiting to be saved
          res.attempt.currentIndex = Math.min(local.currentIndex, Math.max(0, res.attempt.questions.length - 1))
          if (this.pendingSaves?.attemptId === local.id && res.attempt.status !== 'finished') {
            for (const [id, patch] of Object.entries(this.pendingSaves.items)) {
              if (patch.selectedOption !== undefined) res.attempt.answers[id] = patch.selectedOption
              if (patch.isFlagged !== undefined) res.attempt.flagged[id] = patch.isFlagged
            }
          }
        }
        this.attempt = res.attempt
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
      this.pendingSaves = queueChange(this.pendingSaves, this.attempt.id, questionId, patch)
      this._persist()
      this._scheduleFlush()
    },

    _scheduleFlush() { scheduleFlush(() => { void this.flushAnswers() }) },
    _cancelFlush() { cancelFlush() },
    /** Waits until no batch is in flight, so later requests (submit) never race an earlier save. */
    async _settleSaves() { await settleSaves() },

    /** Removes and returns the queued changes of `attemptId`. */
    _takePending(attemptId: string): Record<string, PendingAnswer> {
      const pending = this.pendingSaves
      if (!pending || pending.attemptId !== attemptId) return {}
      this.pendingSaves = null
      return pending.items
    },

    /** Puts back changes that could not be delivered, without overwriting newer ones queued meanwhile. */
    _restorePending(attemptId: string, items: Record<string, PendingAnswer>) {
      this.pendingSaves = mergeUndelivered(this.pendingSaves, attemptId, items)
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
      const epoch = this.sessionEpoch
      trackInflight(attemptId, items)
      await runSave(async () => {
        const result = await examService.saveAnswersBatch(attemptId, entries, options)
        clearInflight()
        // The session expired meanwhile: these changes were saved under that account for its next login
        if (this.sessionEpoch !== epoch) {
          ok = false
          return
        }
        if (result === 'failed') {
          ok = false
          this._restorePending(attemptId, items)
          this.saveProblem = typeof navigator !== 'undefined' && navigator.onLine === false ? 'offline' : 'server'
        } else {
          // Saved, or refused by the server (closed attempt): nothing is waiting for the network any more
          this.saveProblem = null
        }
        this._persist()
        if (this.pendingSaves) this._scheduleFlush()
      })
      return ok
    },

    pauseAttempt() {
      if (!this.attempt || this.attempt.status !== 'active') return
      if (this.attempt.config.mode !== 'practica') return
      const now = this.serverTime()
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
      const now = this.serverTime()
      if (this.attempt.remainingMs && this.attempt.remainingMs > 0) {
        this.attempt.expiresAt = now + this.attempt.remainingMs
      }
      if (this.attempt.pausedAt) {
        this.attempt.pausedTotalMs = (this.attempt.pausedTotalMs ?? 0) + Math.max(0, now - this.attempt.pausedAt)
      }
      this.attempt.pausedAt = null
      this.attempt.status = 'active'
      this._persist()
    },

    /** `deviceNow` on the server's clock (expiresAt, startedAt and pausedAt are server times). */
    serverTime(deviceNow = Date.now()): number {
      return deviceNow + (this.attempt?.clockOffsetMs ?? 0)
    },

    tick(serverNow?: number) {
      const now = serverNow ?? this.serverTime()
      if (!this.attempt || this.attempt.status !== 'active') return
      if (!this.attempt.expiresAt) return
      // A submit in flight, waiting for its retry or rejected by the server is not restarted by the clock
      if (this.submitStatus !== 'idle') return
      if (now >= this.attempt.expiresAt) {
        this.attempt.expiresAt = now
        void this.finishAttempt(true)
      }
    },

    /** Time spent answering, without the pauses; frozen while paused. */
    getElapsedMs(serverNow?: number): number {
      const now = serverNow ?? this.serverTime()
      const attempt = this.attempt
      if (!attempt?.startedAt) return 0
      const end = attempt.status === 'paused' && attempt.pausedAt ? attempt.pausedAt : now
      return Math.max(0, end - attempt.startedAt - (attempt.pausedTotalMs ?? 0))
    },

    getRemainingMs(serverNow?: number): number | null {
      const now = serverNow ?? this.serverTime()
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
      const epoch = this.sessionEpoch
      trackInflight(attempt.id, pending)
      try {
        const result = await examService.submitAttempt(attempt, toEntries(pending))
        clearInflight()
        if (this.attempt !== attempt) return { auto, result }
        attempt.status = 'finished'
        attempt.finishedAt = Date.now() + (attempt.clockOffsetMs ?? 0)
        if (attempt.expiresAt && attempt.expiresAt < attempt.finishedAt) {
          attempt.finishedAt = attempt.expiresAt
        }
        this.lastResult = result
        this.submitStatus = 'idle'
        this._persist()
        return { auto, result }
      } catch (err) {
        clearInflight()
        // The session expired meanwhile: the attempt and these answers are already saved for the next login
        if (this.sessionEpoch !== epoch) {
          if (!auto) throw err
          return null
        }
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

    _scheduleSubmitRetry() { scheduleSubmitRetry(() => { void this.retrySubmit() }) },
    _cancelSubmitRetry() { cancelSubmitRetry() },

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
