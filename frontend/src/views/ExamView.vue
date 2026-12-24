<script setup lang="ts">
import { dialogState, showNotice } from '../utils/dialog'
import { useAuthStore } from '../stores/authStore'
const auth = useAuthStore()
import { optionIdForKey } from '../utils/optionLetter'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useExamStore } from '../stores/examStore'
import { formatDuration } from '../services/examService'
import ExamToolbar from '../components/exam/ExamToolbar.vue'
import QuestionNavigator from '../components/exam/QuestionNavigator.vue'
import StimulusPanel from '../components/exam/StimulusPanel.vue'
import OptionsPanel from '../components/exam/OptionsPanel.vue'
import CalculatorModal from '../components/exam/CalculatorModal.vue'
import MonitorModal from '../components/exam/MonitorModal.vue'
import ConfirmFinishModal from '../components/exam/ConfirmFinishModal.vue'
import HelpModal from '../components/exam/HelpModal.vue'
import FloatingStimulusModal from '../components/exam/FloatingStimulusModal.vue'
import ReportQuestionModal from '../components/common/ReportQuestionModal.vue'
import type { AnswerOptionId } from '../types/exam'

const router = useRouter()
const store = useExamStore()

const now = ref(Date.now())
let timer: number | null = null

const showCalculator = ref(false)
const showMonitor = ref(false)
const showHelp = ref(false)
const showConfirmFinish = ref(false)
const finishing = ref(false)
const floatingMode = ref<'stimulus' | 'options' | 'both' | null>(null)
const mobileTab = ref<'pregunta' | 'opciones'>('pregunta')
const showReport = ref(false)

const attempt = computed(() => store.attempt)
const question = computed(() => store.currentQuestion)
const questions = computed(() => attempt.value?.questions ?? [])
const questionIds = computed(() => questions.value.map((q) => q.id))
const questionAreas = computed(() => questions.value.map((q) => ({ areaId: q.areaId, areaName: q.areaName })))

const modeLabel = computed(() => {
  if (!attempt.value) return ''
  return attempt.value.config.mode === 'simulacro' ? 'Simulacro (270 min)' : 'Práctica'
})

// `now` is the device clock; the store measures it on the server clock
const remainingMs = computed(() => store.getRemainingMs(store.serverTime(now.value)))

const timeLabel = computed(() => {
  if (!attempt.value) return '--:--:--'
  // Practice without a time limit shows the elapsed time (a paused timed practice keeps its remaining time)
  const hasLimit = !!attempt.value.expiresAt || (attempt.value.status === 'paused' && attempt.value.remainingMs !== null)
  if (attempt.value.config.mode === 'practica' && !hasLimit) {
    return formatDuration(store.getElapsedMs(store.serverTime(now.value)))
  }
  if (remainingMs.value === null) return '--:--:--'
  return formatDuration(remainingMs.value)
})

const currentAnswer = computed<AnswerOptionId | null>(() => {
  if (!attempt.value || !question.value) return null
  return (attempt.value.answers[question.value.id] as AnswerOptionId | null) ?? null
})

// Answers waiting on this device because the network or the server failed; cleared once they are saved
const online = ref(typeof navigator === 'undefined' ? true : navigator.onLine !== false)
const unsyncedNotice = computed(() => {
  const waiting = !!store.pendingSaves && store.pendingSaves.attemptId === attempt.value?.id
  if (!waiting || store.submitStatus === 'retrying' || store.submitStatus === 'rejected') return null
  if (!online.value || store.saveProblem === 'offline') return 'Sin conexión: tus respuestas se guardaron en este dispositivo y se enviarán al reconectar.'
  if (store.saveProblem === 'server') return 'Hay respuestas sin enviar por un error del servidor. Están guardadas en este dispositivo; reintentaremos en breve.'
  return null
})
// Small screens have one short line: the same notice in a few words (the full text stays in its title)
const unsyncedShort = computed(() => {
  if (!unsyncedNotice.value) return null
  return unsyncedNotice.value.startsWith('Sin conexión') ? 'Sin conexión · respuestas guardadas aquí' : 'Error del servidor · respuestas guardadas aquí'
})
function onOnline() {
  online.value = true
  void store.flushAnswers()
}
function onOffline() { online.value = false }

const isFlagged = computed(() => {
  if (!attempt.value || !question.value) return false
  return !!attempt.value.flagged[question.value.id]
})

function startTimer() {
  stopTimer()
  timer = window.setInterval(() => {
    now.value = Date.now()
    store.tick(store.serverTime(now.value))
    // if finished by tick
    if (store.attempt?.status === 'finished' && store.lastResult) {
      router.replace('/resultados')
    }
  }, 1000)
}

function stopTimer() {
  if (timer !== null) {
    window.clearInterval(timer)
    timer = null
  }
}

onMounted(() => {
  if (!store.attempt) {
    router.replace('/')
    return
  }
  startTimer()
  window.addEventListener('keydown', handleKeydown)
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', flushOnExit)
  window.addEventListener('online', onOnline)
  window.addEventListener('offline', onOffline)
})

onBeforeUnmount(() => {
  stopTimer()
  window.removeEventListener('keydown', handleKeydown)
  document.removeEventListener('visibilitychange', onVisibilityChange)
  window.removeEventListener('pagehide', flushOnExit)
  window.removeEventListener('online', onOnline)
  window.removeEventListener('offline', onOffline)
  void store.flushAnswers()
})

// Hidden tab or closing page: send the queued answers with keepalive so the request survives the unload
function flushOnExit() {
  void store.flushAnswers({ keepalive: true })
}

function onVisibilityChange() {
  if (document.visibilityState === 'hidden') flushOnExit()
}

watch(
  () => store.attempt?.status,
  (status) => {
    if (status === 'finished' && store.lastResult) {
      router.replace('/resultados')
    }
  },
)

function handleKeydown(e: KeyboardEvent) {
  if (dialogState.open) return
  const target = e.target as HTMLElement | null
  const tag = target?.tagName?.toLowerCase()
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return
  // Ctrl/Cmd/Alt combinations (copy, select all, reload...) belong to the browser
  if (e.ctrlKey || e.metaKey || e.altKey) return
  if (showCalculator.value || showMonitor.value || showHelp.value || showConfirmFinish.value || showReport.value || floatingMode.value) return
  if (!store.attempt || store.attempt.status !== 'active') return
  const key = e.key.toLowerCase()
  // A held letter would toggle the flag back and forth
  if (e.repeat && ['a', 'b', 'c', 'r'].includes(key)) return

  if (e.key === 'ArrowRight') { e.preventDefault(); store.nextQuestion() }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); store.prevQuestion() }
  else if (key === 'r') { e.preventDefault(); if (question.value) store.toggleFlag(question.value.id) }
  else if (['a', 'b', 'c'].includes(key)) {
    e.preventDefault()
    const id = question.value && optionIdForKey(question.value, key)
    if (question.value && id) store.selectAnswer(question.value.id, id)
  }
}

function onSelect(option: AnswerOptionId) {
  if (!question.value) return
  store.selectAnswer(question.value.id, option)
}

function onClear() {
  if (!question.value) return
  store.clearAnswer(question.value.id)
}

function onInterrupt() {
  if (!attempt.value) return
  if (attempt.value.config.mode === 'practica') {
    if (attempt.value.status === 'paused') store.resumeAttempt()
    else store.pauseAttempt()
  } else {
    showNotice('En el modo simulacro el tiempo no se puede pausar. Puedes usar "Terminar" para finalizar el intento.')
  }
}

function requestFinish() {
  showConfirmFinish.value = true
  void store.flushAnswers()
}

async function confirmFinish() {
  finishing.value = true
  try {
    await store.finishAttempt(false)
    showConfirmFinish.value = false
    await router.replace('/resultados')
  } catch {
    // The notice above the exam shows the reason (and the retries, when they apply)
    showConfirmFinish.value = false
  } finally {
    finishing.value = false
  }
}

function openFloating(mode: 'stimulus' | 'options' | 'both') {
  floatingMode.value = mode
}

function goTo(index: number) {
  store.goToQuestion(index)
  mobileTab.value = 'pregunta'
}
</script>

<template>
  <div v-if="attempt && question" class="flex min-h-screen flex-col bg-slate-100 dark:bg-slate-950">
    <ExamToolbar
      :folio="attempt.access.folio"
      :nombre="attempt.access.nombre || auth.user?.name || 'Sustentante'"
      :mode-label="modeLabel"
      :time-label="timeLabel"
      :show-timer="store.showTimer"
      :is-paused="attempt.status === 'paused'"
      :is-practice="attempt.config.mode === 'practica'"
      :dark-mode="store.darkMode"
      :can-prev="attempt.currentIndex > 0"
      :can-next="attempt.currentIndex < questions.length - 1"
      :is-flagged="isFlagged"
      @finish="requestFinish"
      @interrupt="onInterrupt"
      @toggle-timer="store.setShowTimer(!store.showTimer)"
      @open-monitor="showMonitor = true"
      @open-calculator="showCalculator = true"
      @open-help="showHelp = true"
      @toggle-flag="store.toggleFlag(question.id)"
      @toggle-theme="store.toggleDarkMode()"
      @prev="store.prevQuestion()"
      @next="store.nextQuestion()"
      @report="showReport = true"
    />

    <QuestionNavigator
      :total="questions.length"
      :current-index="attempt.currentIndex"
      :answers="attempt.answers"
      :flagged="attempt.flagged"
      :question-ids="questionIds"
      :question-areas="questionAreas"
      @go="goTo"
    />

    <div v-if="store.warnings.length" class="mx-auto w-full max-w-[1800px] px-3 pt-3 lg:px-5">
      <div class="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
        <p class="font-medium">Aviso sobre el banco de reactivos</p>
        <ul class="mt-1 list-disc pl-5">
          <li v-for="(w, i) in store.warnings" :key="i">{{ w }}</li>
        </ul>
      </div>
    </div>

    <div v-if="store.submitStatus === 'retrying' || store.submitStatus === 'rejected'" class="mx-auto w-full max-w-[1800px] px-3 pt-3 lg:px-5">
      <div role="alert" class="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-900 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-100">
        <div class="min-w-0">
          <p class="font-semibold">
            {{ store.submitStatus === 'retrying'
              ? 'No pudimos enviar tu examen. Tus respuestas están guardadas en este dispositivo; reintentando…'
              : 'No pudimos enviar tu examen. Tus respuestas están guardadas en este dispositivo.' }}
          </p>
          <p v-if="store.submitFailure" class="mt-0.5 text-xs">{{ store.submitFailure.message }}</p>
        </div>
        <button
          v-if="store.submitStatus === 'retrying'"
          type="button"
          class="shrink-0 rounded-lg border border-rose-400 bg-white px-3 py-1.5 text-xs font-semibold text-rose-800 hover:bg-rose-100 dark:border-rose-700 dark:bg-rose-950 dark:text-rose-100 dark:hover:bg-rose-900"
          @click="store.retrySubmit()"
        >Reintentar ahora</button>
      </div>
    </div>

    <div v-if="attempt.status === 'paused'" class="mx-auto w-full max-w-[1800px] px-3 pt-3 lg:px-5">
      <div class="rounded-lg border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900 dark:border-blue-900/60 dark:bg-blue-950/20 dark:text-blue-200">
        El intento está en pausa. Pulsa <strong>Reanudar</strong> para continuar.
      </div>
    </div>

    <main class="mx-auto flex w-full max-w-[1800px] flex-1 flex-col px-3 py-2 lg:px-5 lg:py-4">
      <!-- On small screens "Reportar reactivo" is in the toolbar menu -->
      <!-- The unsent-answers notice takes the place of the hint (same line), so the question never moves -->
      <div class="mb-3 hidden items-center justify-between gap-3 md:flex">
        <p v-if="unsyncedNotice" role="status" data-testid="unsynced-notice" class="flex min-w-0 items-center gap-1.5 text-xs font-medium text-amber-800 dark:text-amber-300"><span aria-hidden="true" class="h-2 w-2 shrink-0 rounded-full bg-amber-500"></span><span class="truncate">{{ unsyncedNotice }}</span></p>
        <p v-else class="text-xs text-slate-500 dark:text-slate-400">Si detectas un error en el reactivo, repórtalo.</p>
        <button type="button" class="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-app dark:border-border-subtle dark:bg-surface dark:text-slate-200" @click="showReport = true">Reportar reactivo</button>
      </div>
      <!-- Mobile tabs -->
      <!-- Small screens: a line reserved for the notice (always the same height) -->
      <p role="status" data-testid="unsynced-notice-mobile" :title="unsyncedNotice ?? undefined" class="mb-1 flex h-4 min-w-0 items-center gap-1.5 text-[11px] font-medium leading-4 text-amber-800 md:hidden dark:text-amber-300">
        <template v-if="unsyncedShort"><span aria-hidden="true" class="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500"></span><span class="truncate">{{ unsyncedShort }}</span></template>
      </p>
      <div class="mb-2 flex gap-2 lg:hidden">
        <button type="button" class="mobile-tab" :class="mobileTab === 'pregunta' ? 'mobile-tab-active' : ''" @click="mobileTab = 'pregunta'">Pregunta</button>
        <button type="button" class="mobile-tab" :class="mobileTab === 'opciones' ? 'mobile-tab-active' : ''" @click="mobileTab = 'opciones'">Opciones</button>
      </div>

      <!-- grid-cols-1 (minmax(0, 1fr)) keeps long truncated titles from widening the page on mobile -->
      <div class="grid min-h-0 flex-1 grid-cols-1 gap-4 lg:grid-cols-2">
        <div :class="['min-h-[320px]', mobileTab === 'pregunta' ? 'block' : 'hidden lg:block']">
          <StimulusPanel
            :question="question"
            :index="attempt.currentIndex"
            :total="questions.length"
            @open-floating="openFloating('stimulus')"
          />
        </div>
        <div :class="['min-h-[320px]', mobileTab === 'opciones' ? 'block' : 'hidden lg:block']">
          <OptionsPanel
            :question="question"
            :selected="currentAnswer"
            :allow-clear="attempt.config.mode === 'practica'"
            @select="onSelect"
            @clear="onClear"
            @open-floating="openFloating('options')"
          />
        </div>
      </div>
    </main>

    <CalculatorModal :open="showCalculator" @close="showCalculator = false" />
    <MonitorModal
      :open="showMonitor"
      :questions="questions"
      :answers="attempt.answers"
      :flagged="attempt.flagged"
      :current-index="attempt.currentIndex"
      @close="showMonitor = false"
      @go="goTo"
    />
    <ConfirmFinishModal
      :open="showConfirmFinish"
      :unanswered="store.unansweredCount"
      :total="store.totalQuestions"
      :loading="finishing"
      @close="showConfirmFinish = false"
      @confirm="confirmFinish"
    />
    <HelpModal :open="showHelp" @close="showHelp = false" />
    <FloatingStimulusModal
      v-if="floatingMode"
      :open="!!floatingMode"
      :question="question"
      :selected="currentAnswer"
      :allow-select="attempt.status === 'active'"
      :mode="floatingMode"
      @close="floatingMode = null"
      @select="onSelect"
    />
    <ReportQuestionModal :open="showReport" :question-id="question.id" :attempt-id="attempt.id" @close="showReport = false" />
  </div>

  <div v-else class="flex min-h-screen items-center justify-center p-6 text-slate-600 dark:text-text-secondary">
    Cargando intento…
  </div>
</template>

<style scoped>
@reference "../style.css";
.mobile-tab {
  @apply flex-1 rounded-lg border border-border-subtle bg-white px-4 py-1.5 text-sm font-medium text-slate-700 dark:border-border-subtle dark:bg-surface dark:text-slate-200;
}
.mobile-tab-active {
  @apply border-brand-600 bg-brand-50 text-brand-800 dark:border-brand-500 dark:bg-brand-950/30 dark:text-brand-300 light:border-brand-antique;
}
</style>
