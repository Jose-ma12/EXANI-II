import type { PendingAnswer } from '../../services/examService'
import { useAuthStore } from '../authStore'
import type { AccessData, Attempt, AttemptResult, ExamConfig } from '../../types/exam'

const STORAGE_BASE = 'exani-simulador-v1'
// Theme is a device preference, shared by every account
const THEME_KEY = `${STORAGE_BASE}:theme`

export interface PendingSaves {
  attemptId: string
  items: Record<string, PendingAnswer>
}

export interface PersistedState {
  attempt: Attempt | null
  pendingSaves: PendingSaves | null
  lastResult: AttemptResult | null
  darkMode: boolean
  showTimer: boolean
  setupDraft: ExamConfig
  accessDraft: AccessData
}

/*
 * The exam is stored in two keys. The questions (with their readings) never change during an attempt, so
 * they are written once to `<key>:questions`; what changes on every click (answers, flags, position, timer,
 * queued saves) goes to `<key>` without them, so each click only rewrites a small value. States saved
 * before this split carry the questions inside the attempt and still load.
 */
interface StoredQuestions { attemptId: string; questions: Attempt['questions'] }
type StoredAttempt = Omit<Attempt, 'questions'> & { questions?: Attempt['questions'] }

/** `<key>|<attemptId>` whose questions are already in storage, so they are not rewritten on every click. */
let storedQuestions: string | null = null

function loadTheme(): boolean | null {
  try {
    const v = localStorage.getItem(THEME_KEY)
    return v === null ? null : v === 'dark'
  } catch {
    return null
  }
}

export function storageKey(uid?: number | 'anon') {
  if (uid !== undefined) return `${STORAGE_BASE}:u:${uid}`
  // Lazy import guard: auth store may not be ready during initial module eval
  try {
    const auth = useAuthStore()
    return `${STORAGE_BASE}:u:${auth.user?.id ?? 'anon'}`
  } catch {
    return `${STORAGE_BASE}:u:anon`
  }
}

const questionsKey = (key: string) => `${key}:questions`

export function defaultConfig(): ExamConfig {
  return {
    mode: 'simulacro',
    moduleIds: ['calculo', 'fisica'],
    includeEnglish: true,
    simulateAccess: false,
    durationMinutes: 270,
    pauseAllowed: false,
  }
}

export function defaultAccess(): AccessData {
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

/** The stored attempt with its questions, or null when they cannot be found. */
function restoreAttempt(key: string, stored: StoredAttempt | null | undefined): Attempt | null {
  if (!stored) return null
  if (Array.isArray(stored.questions)) return stored as Attempt
  const raw = localStorage.getItem(questionsKey(key))
  const fixed = raw ? (JSON.parse(raw) as StoredQuestions) : null
  if (fixed?.attemptId !== stored.id || !Array.isArray(fixed.questions)) return null
  storedQuestions = `${key}|${stored.id}`
  return { ...stored, questions: fixed.questions }
}

export function hasStoredState() {
  try { return localStorage.getItem(storageKey()) !== null } catch { return false }
}

export function loadState(): PersistedState {
  try {
    const key = storageKey()
    const raw = localStorage.getItem(key)
    if (!raw) throw new Error('no state')
    const parsed = JSON.parse(raw) as Partial<Omit<PersistedState, 'attempt'>> & { attempt?: StoredAttempt | null }
    return {
      attempt: restoreAttempt(key, parsed.attempt),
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

export function persist(state: PersistedState) {
  try {
    const key = storageKey()
    let attempt: StoredAttempt | null = state.attempt
    if (state.attempt) {
      const marker = `${key}|${state.attempt.id}`
      if (storedQuestions !== marker) {
        try {
          const fixed: StoredQuestions = { attemptId: state.attempt.id, questions: state.attempt.questions }
          localStorage.setItem(questionsKey(key), JSON.stringify(fixed))
          storedQuestions = marker
        } catch {
          storedQuestions = null
        }
      }
      // If the questions could not be stored apart, they stay inside the attempt as before
      if (storedQuestions === marker) {
        const { questions: _fixed, ...changing } = state.attempt
        attempt = changing
      }
    } else if (storedQuestions !== null) {
      localStorage.removeItem(questionsKey(key))
      storedQuestions = null
    }
    const safeState = { ...state, attempt, accessDraft: persistedAccess(state.accessDraft) }
    localStorage.setItem(key, JSON.stringify(safeState))
    localStorage.setItem(THEME_KEY, state.darkMode ? 'dark' : 'light')
  } catch { /* storage unavailable */ }
}

/** Removes the saved exam of the current user and of the anonymous key (both parts). */
export function removeStoredState() {
  storedQuestions = null
  try {
    for (const key of [storageKey(), storageKey('anon')]) {
      localStorage.removeItem(key)
      localStorage.removeItem(questionsKey(key))
    }
  } catch { /* storage unavailable */ }
}
