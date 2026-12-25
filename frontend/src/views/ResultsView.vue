<script setup lang="ts">
import { useAuthStore } from '../stores/authStore'
const auth = useAuthStore()
import { optionLetter, withoutVerdict } from '../utils/optionLetter'
import { countOf, plural } from '../utils/format'
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { BarChart3, CheckCircle2, ChevronDown, FileText, Home, RefreshCcw, RotateCcw, XCircle } from '@lucide/vue'
import { useExamStore } from '../stores/examStore'
import { useToastStore } from '../stores/toastStore'
import { askReplaceActive } from '../utils/confirmReplace'
import MathText from '../components/common/MathText.vue'
import ReportQuestionModal from '../components/common/ReportQuestionModal.vue'

const router = useRouter()
const route = useRoute()
const store = useExamStore()
const toast = useToastStore()

const routeId = computed(() => (typeof route.params.id === 'string' ? route.params.id : ''))
// The attempt just finished on this device; any other one is a review that never replaces the attempt in progress
const showsCurrent = computed(() => !!store.lastResult && store.attempt?.status === 'finished' && (!routeId.value || store.attempt.id === routeId.value))
const reviewed = computed(() => (routeId.value && store.review?.attempt.id === routeId.value ? store.review : null))
const result = computed(() => (showsCurrent.value ? store.lastResult : reviewed.value?.result ?? null))
// Evaluable questions left blank (the English diagnostic does not count) and the wrong ones
const unansweredCount = computed(() => result.value?.questions.filter((q) => q.question.areaKind !== 'diagnostico' && q.selected === null).length ?? 0)
const incorrectCount = computed(() => (result.value ? result.value.totalEvaluable - result.value.totalCorrect - unansweredCount.value : 0))
const attempt = computed(() => (showsCurrent.value ? store.attempt : reviewed.value?.attempt ?? null))
const loading = ref(false)

// /resultados/:id opened directly (bookmark, refresh, history link) or changed in place: fetch it from the server
watch(routeId, async (id) => {
  if (!id || showsCurrent.value || reviewed.value) return
  loading.value = true
  try {
    const res = await store.loadReview(id)
    if (routeId.value === id && !res?.report) await router.replace({ name: 'history' })
  } finally {
    if (routeId.value === id) loading.value = false
  }
}, { immediate: true })

const filter = ref<'all' | 'incorrect' | 'unanswered' | 'flagged'>('all')
const reportQuestionId = ref<string | null>(null)

const scorePosition = computed(() => {
  if (!result.value) return 0
  return ((result.value.estimatedScore - 700) / 600) * 100
})

const filteredQuestions = computed(() => {
  if (!result.value) return []
  const flagged = attempt.value?.flagged ?? {}
  return result.value.questions.filter((q) => {
    if (filter.value === 'all') return true
    if (filter.value === 'incorrect') return !q.isCorrect && q.selected !== null
    if (filter.value === 'unanswered') return q.selected === null
    if (filter.value === 'flagged') return !!flagged[q.question.id]
    return true
  })
})

// Review folded by area (closed by default) with its incorrect and unanswered counts; a filter other than
// "Todas" shows only the areas with matches and opens them
const reviewGroups = computed(() => {
  const groups: { areaId: string; areaName: string; items: typeof filteredQuestions.value; incorrect: number; unanswered: number }[] = []
  const byArea = new Map<string, (typeof groups)[number]>()
  for (const q of result.value?.questions ?? []) {
    let g = byArea.get(q.question.areaId)
    if (!g) {
      g = { areaId: q.question.areaId, areaName: q.question.areaName, items: [], incorrect: 0, unanswered: 0 }
      byArea.set(q.question.areaId, g)
      groups.push(g)
    }
    if (q.selected === null) g.unanswered++
    else if (!q.isCorrect) g.incorrect++
  }
  for (const item of filteredQuestions.value) byArea.get(item.question.areaId)?.items.push(item)
  return filter.value === 'all' ? groups : groups.filter((g) => g.items.length)
})
const openAreas = ref<Set<string>>(new Set())
watch(filter, (f) => {
  openAreas.value = f === 'all' ? new Set() : new Set(reviewGroups.value.map((g) => g.areaId))
})
function toggleArea(areaId: string) {
  const next = new Set(openAreas.value)
  if (next.has(areaId)) next.delete(areaId)
  else next.add(areaId)
  openAreas.value = next
}
// A practice has no 700–1,300 index: it shows hits and percent
const isPracticeResult = computed(() => result.value?.mode === 'practica')

// Number of each question in the whole attempt, so a filter never renumbers them
const questionNumber = computed(() => new Map((result.value?.questions ?? []).map((q, i) => [q.question.id, i + 1])))

function statusLabel(q: { isCorrect: boolean; selected: string | null }) {
  if (q.selected === null) return 'Sin responder'
  return q.isCorrect ? 'Correcta' : 'Incorrecta'
}

function statusClass(q: { isCorrect: boolean; selected: string | null }) {
  if (q.selected === null) return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
  return q.isCorrect ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-rose-100 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
}

function formatDate(ts: number) {
  return new Intl.DateTimeFormat('es-MX', { dateStyle: 'long', timeStyle: 'short' }).format(new Date(ts))
}

// Same rule as the server: failed or unanswered questions outside the English diagnostic
const retryableCount = computed(() => (result.value?.questions ?? []).filter((q) => q.question.areaKind !== 'diagnostico' && !q.isCorrect).length)
const retrying = ref(false)

async function retryFailed() {
  if (retrying.value || retryableCount.value === 0) return
  if (!(await askReplaceActive(store.hasActiveAttempt))) return
  retrying.value = true
  try {
    // The source is the attempt shown here (a reviewed one or the one just finished)
    const res = attempt.value ? await store.startRetryFailed(attempt.value) : null
    if (res) await router.push('/examen')
    else toast.error('No se pudo preparar el repaso de este intento.')
  } catch (e: unknown) {
    toast.error(e instanceof Error && e.message ? e.message : 'No se pudo iniciar el repaso de falladas.')
  } finally {
    retrying.value = false
  }
}

function newSimulation() {
  router.push('/')
}
</script>

<template>
  <div v-if="result && attempt" class="app-results min-h-screen bg-slate-100 dark:bg-slate-950">
    <header class="border-b border-border-subtle bg-white dark:border-border-subtle dark:bg-surface">
      <div class="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Simulador EXANI-II</p>
          <h1 class="text-xl font-bold text-text-primary dark:text-text-primary">Reporte individual de resultados</h1>
        </div>
        <div class="flex items-center gap-2">
          <button type="button" class="inline-flex items-center gap-2 rounded-lg border border-border-subtle bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-app dark:border-border-subtle dark:bg-slate-800 dark:text-slate-200" @click="newSimulation">
            <Home class="h-4 w-4" /> Inicio
          </button>
        </div>
      </div>
    </header>

    <main class="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-6">
      <!-- Header info -->
      <section class="rounded-2xl border border-border-subtle bg-white p-5 shadow-sm dark:border-border-subtle dark:bg-surface">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 class="text-lg font-semibold text-text-primary dark:text-text-primary">Datos del intento</h2>
            <dl class="mt-3 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div><dt class="text-slate-500 dark:text-text-secondary">Folio</dt><dd class="font-mono font-medium text-text-primary dark:text-text-primary">{{ attempt.access.folio }}</dd></div>
              <div><dt class="text-slate-500 dark:text-text-secondary">Nombre</dt><dd class="font-medium text-text-primary dark:text-text-primary">{{ attempt.access.nombre || auth.user?.name || 'Sustentante' }}</dd></div>
              <div><dt class="text-slate-500 dark:text-text-secondary">Fecha</dt><dd class="text-text-primary dark:text-text-primary">{{ formatDate(result.finishedAt) }}</dd></div>
              <div><dt class="text-slate-500 dark:text-text-secondary">Modo</dt><dd class="text-text-primary dark:text-text-primary">{{ result.mode === 'simulacro' ? 'Simulacro completo' : 'Práctica por área/módulo' }}</dd></div>
            </dl>
          </div>
          <div v-if="!isPracticeResult" class="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200 max-w-md">
            <p class="font-semibold">Puntaje orientativo de práctica</p>
            <p class="mt-1 text-xs">Escala estimada 700–1,300; no corresponde a la fórmula psicométrica oficial del Ceneval. No afiliado al Ceneval.</p>
          </div>
        </div>
      </section>

      <!-- Global score -->
      <section class="grid gap-6 lg:grid-cols-[0.9fr_1.1fr]">
        <div class="rounded-2xl border border-border-subtle bg-white p-6 shadow-sm dark:border-border-subtle dark:bg-surface">
          <div class="flex items-center gap-2 text-slate-700 dark:text-slate-200">
            <BarChart3 class="h-5 w-5 text-brand-700 dark:text-brand-400" />
            <h2 class="text-lg font-semibold text-text-primary dark:text-text-primary">{{ isPracticeResult ? 'Resultado de la práctica' : 'Puntaje global estimado' }}</h2>
          </div>
          <div v-if="isPracticeResult" class="mt-6 flex items-end gap-3">
            <p class="text-5xl font-bold tracking-tight text-brand-700 dark:text-brand-400">{{ result.globalPercent.toFixed(0) }}%</p>
            <p class="mb-1 text-sm text-slate-500 dark:text-text-secondary">{{ countOf(result.totalCorrect, 'acierto', 'aciertos') }} de {{ result.totalEvaluable }}</p>
          </div>
          <div v-else class="mt-6 flex items-end gap-3">
            <p class="text-5xl font-bold tracking-tight text-brand-700 dark:text-brand-400">{{ result.estimatedScore }}</p>
            <p class="mb-1 text-sm text-slate-500 dark:text-text-secondary">/ 1,300</p>
          </div>
          <p v-if="!isPracticeResult" class="mt-2 text-sm text-slate-600 dark:text-slate-300">
            {{ countOf(result.totalCorrect, 'acierto', 'aciertos') }} de {{ countOf(result.totalEvaluable, 'reactivo evaluable', 'reactivos evaluables') }} ({{ result.globalPercent.toFixed(1) }}%).
          </p>

          <div v-if="!isPracticeResult" class="mt-6">
            <div class="flex justify-between text-xs text-slate-500 dark:text-text-secondary">
              <span>700</span><span>1,000</span><span>1,300</span>
            </div>
            <div class="mt-2 h-3 rounded-full bg-slate-200 dark:bg-slate-800">
              <div class="relative h-3 rounded-full bg-gradient-to-r from-brand-600 to-brand-400" :style="{ width: `${Math.max(0, Math.min(100, scorePosition))}%` }">
                <span class="absolute -right-1 -top-1 h-5 w-5 rounded-full border-2 border-white bg-brand-700 shadow dark:border-border-subtle"></span>
              </div>
            </div>
            <p class="mt-3 text-xs text-slate-500 dark:text-text-secondary">Referencia visual en la escala 700–1,300 (no oficial).</p>
          </div>

          <div class="mt-6 grid grid-cols-3 gap-3 text-center">
            <div class="rounded-lg bg-emerald-50 px-3 py-3 dark:bg-emerald-950/30">
              <p class="text-2xl font-bold text-emerald-700 dark:text-emerald-300">{{ result.totalCorrect }}</p>
              <p class="text-xs text-emerald-800 dark:text-emerald-400">{{ plural(result.totalCorrect, 'Acierto', 'Aciertos') }}</p>
            </div>
            <div class="rounded-lg bg-rose-50 px-3 py-3 dark:bg-rose-950/30">
              <p class="text-2xl font-bold text-rose-700 dark:text-rose-300">{{ incorrectCount }}</p>
              <p class="text-xs text-rose-800 dark:text-rose-400">{{ plural(incorrectCount, 'Incorrecta', 'Incorrectas') }}</p>
            </div>
            <div class="rounded-lg bg-slate-100 px-3 py-3 dark:bg-slate-800">
              <p class="text-2xl font-bold text-slate-700 dark:text-slate-200">{{ unansweredCount }}</p>
              <p class="text-xs text-slate-600 dark:text-text-secondary">Sin responder</p>
            </div>
          </div>
        </div>

        <div class="rounded-2xl border border-border-subtle bg-white p-6 shadow-sm dark:border-border-subtle dark:bg-surface">
          <h2 class="text-lg font-semibold text-text-primary dark:text-text-primary">Puntaje por área</h2>
          <div class="mt-4 space-y-5">
            <div v-for="area in result.areaScores" :key="area.areaId">
              <div class="flex items-center justify-between gap-3 text-sm">
                <p class="font-medium text-slate-800 dark:text-text-primary">{{ area.areaName }}</p>
                <p class="text-slate-600 dark:text-slate-300"><span class="font-semibold text-text-primary dark:text-text-primary">{{ area.correct }}/{{ area.total }}</span> ({{ area.percent.toFixed(0) }}%)</p>
              </div>
              <!-- Same light track as the subarea bars, so 0 % reads as empty in both themes -->
              <div class="mt-2 h-2.5 rounded-full bg-slate-100 dark:bg-slate-800">
                <div class="h-2.5 rounded-full bg-brand-600 dark:bg-brand-500" :style="{ width: `${area.percent}%` }"></div>
              </div>
              <div class="mt-2 space-y-1.5 pl-1">
                <div v-for="b in area.breakdown" :key="b.label" class="flex items-center gap-3 text-xs">
                  <span class="w-44 shrink-0 truncate text-slate-500 dark:text-text-secondary">{{ b.label }}</span>
                  <div class="h-1.5 flex-1 rounded-full bg-slate-100 dark:bg-slate-800">
                    <div class="h-1.5 rounded-full bg-slate-400 dark:bg-app0" :style="{ width: `${b.percent}%` }"></div>
                  </div>
                  <span class="w-14 text-right text-slate-600 dark:text-slate-300">{{ b.correct }}/{{ b.total }}</span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <!-- English diagnostic -->
      <section v-if="result.englishDiagnostic" class="rounded-2xl border border-orange-200 bg-orange-50 p-6 dark:border-orange-900/60 dark:bg-orange-950/20">
        <div class="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p class="text-sm font-semibold uppercase tracking-wide text-orange-700 dark:text-orange-300">Diagnóstico (no suma al puntaje global)</p>
            <h2 class="mt-1 text-lg font-semibold text-text-primary dark:text-text-primary">Inglés · Nivel B1</h2>
            <p class="mt-2 text-sm text-slate-700 dark:text-slate-300">
              Resultado: <span class="font-semibold" :class="result.englishLevel === 'Satisfactorio' ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'">{{ result.englishLevel }}</span>
              · {{ countOf(result.englishDiagnostic.correct, 'acierto', 'aciertos') }} de {{ result.englishDiagnostic.total }} ({{ result.englishDiagnostic.percent.toFixed(0) }}%).
            </p>
            <p class="mt-2 max-w-3xl text-sm text-slate-600 dark:text-text-secondary">
              {{ result.englishLevel === 'Satisfactorio'
                ? 'El desempeño en esta muestra sugiere un nivel cercano al B1 en las habilidades evaluadas (comprensión lectora y redacción indirecta). Sigue practicando para consolidarlo.'
                : 'El desempeño en esta muestra aún no alcanza el umbral orientativo de B1. Conviene reforzar comprensión lectora y estructuras gramaticales en inglés.' }}
            </p>
          </div>
          <div class="rounded-xl bg-white px-5 py-4 text-center shadow-sm dark:bg-surface">
            <p class="text-3xl font-bold text-orange-700 dark:text-orange-300">{{ result.englishDiagnostic.percent.toFixed(0) }}%</p>
            <p class="text-xs text-slate-500 dark:text-text-secondary">aciertos</p>
          </div>
        </div>
      </section>

      <!-- Actions -->
      <section class="flex flex-wrap items-center gap-3">
        <button type="button" class="inline-flex items-center gap-2 rounded-xl bg-brand-700 px-5 py-3 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="newSimulation">
          <RefreshCcw class="h-4 w-4" /> {{ attempt.config.mode === 'practica' ? 'Nueva práctica' : 'Nuevo simulacro' }}
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-app disabled:cursor-not-allowed disabled:opacity-60 dark:border-border-subtle dark:bg-slate-800 dark:text-slate-200"
          :disabled="retrying || retryableCount === 0"
          :aria-describedby="retryableCount === 0 ? 'retry-hint' : undefined"
          @click="retryFailed"
        >
          <RotateCcw class="h-4 w-4" /> {{ retrying ? 'Preparando…' : 'Repetir solo falladas' }}
        </button>
        <p v-if="retryableCount === 0" id="retry-hint" class="text-sm text-slate-600 dark:text-text-secondary">
          No hay reactivos fallados ni sin responder para repetir (el diagnóstico de inglés no cuenta).
        </p>
      </section>

      <!-- Review -->
      <section class="rounded-2xl border border-border-subtle bg-white p-5 shadow-sm dark:border-border-subtle dark:bg-surface">
        <div class="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 class="text-lg font-semibold text-text-primary dark:text-text-primary">Revisión por reactivo</h2>
            <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Revisa tu respuesta, la correcta y la justificación de cada opción.</p>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" class="filter-btn" :class="filter === 'all' ? 'filter-btn-active' : ''" @click="filter = 'all'">Todas ({{ result.questions.length }})</button>
            <button type="button" class="filter-btn" :class="filter === 'incorrect' ? 'filter-btn-active' : ''" @click="filter = 'incorrect'">Incorrectas</button>
            <button type="button" class="filter-btn" :class="filter === 'unanswered' ? 'filter-btn-active' : ''" @click="filter = 'unanswered'">Sin responder</button>
            <button type="button" class="filter-btn" :class="filter === 'flagged' ? 'filter-btn-active' : ''" @click="filter = 'flagged'">Resaltadas</button>
          </div>
        </div>

        <div class="mt-5 space-y-3">
          <section v-for="g in reviewGroups" :key="g.areaId" class="rounded-xl border border-border-subtle dark:border-border-subtle">
            <h3>
              <button type="button" class="flex w-full flex-wrap items-center justify-between gap-2 px-4 py-3 text-left" :aria-expanded="openAreas.has(g.areaId)" @click="toggleArea(g.areaId)">
                <span class="font-semibold text-text-primary dark:text-text-primary">{{ g.areaName }}</span>
                <span class="flex items-center gap-3 text-xs text-slate-600 dark:text-text-secondary">
                  <span>{{ countOf(g.incorrect, 'incorrecta', 'incorrectas') }} · {{ g.unanswered }} sin responder</span>
                  <span v-if="filter !== 'all'" class="font-medium text-text-primary dark:text-text-primary">{{ g.items.length }} con este filtro</span>
                  <ChevronDown class="h-4 w-4 transition" :class="openAreas.has(g.areaId) ? 'rotate-180' : ''" />
                </span>
              </button>
            </h3>
            <div v-if="openAreas.has(g.areaId)" class="space-y-4 border-t border-border-subtle p-3 dark:border-border-subtle">
          <article v-for="item in g.items" :key="item.question.id" class="rounded-xl border border-border-subtle p-4 dark:border-border-subtle">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p class="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-text-secondary">{{ item.question.areaName }} · {{ item.question.topic }}</p>
                <p class="mt-1 text-sm font-medium text-text-primary dark:text-text-primary">Reactivo {{ questionNumber.get(item.question.id) }}</p>
              </div>
              <div class="flex items-center gap-2">
                <button type="button" class="text-xs font-medium text-slate-600 underline-offset-2 hover:underline dark:text-slate-300" @click="reportQuestionId = item.question.id">Reportar</button>
                <span class="inline-flex items-center rounded-full px-2.5 py-1 text-xs font-semibold" :class="statusClass(item)">
                  {{ statusLabel(item) }}
                </span>
              </div>
            </div>

            <details v-if="item.question.passageText" class="mt-3 rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2 dark:border-brand-900/70 dark:bg-brand-950/20">
              <summary class="cursor-pointer text-sm font-semibold text-brand-800 dark:text-brand-300">Lectura{{ item.question.passageTitle ? `: ${item.question.passageTitle}` : '' }}</summary>
              <MathText :text="item.question.passageText" class="mt-2 text-sm text-slate-800 dark:text-text-primary" />
            </details>
            <MathText :text="item.question.prompt" class="mt-3 text-sm text-slate-800 dark:text-text-primary" />
            <div v-if="item.question.imageUrl" class="mt-3 overflow-hidden rounded-lg border border-border-subtle">
              <img :src="item.question.imageUrl" alt="Imagen de apoyo de la pregunta" class="max-h-80 w-full object-contain bg-white" />
            </div>

            <div class="mt-4 grid gap-3 sm:grid-cols-2">
              <div class="rounded-lg bg-app px-3 py-3 text-sm dark:bg-slate-800/60">
                <p class="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-text-secondary">Tu respuesta</p>
                <p class="mt-1 font-medium" :class="item.isCorrect ? 'text-emerald-700 dark:text-emerald-300' : 'text-rose-700 dark:text-rose-300'">
                  {{ item.selected ? optionLetter(item.question, item.selected) : 'Sin responder' }}
                </p>
              </div>
              <div class="rounded-lg bg-emerald-50 px-3 py-3 text-sm dark:bg-emerald-950/20">
                <p class="text-xs font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">Respuesta correcta</p>
                <p class="mt-1 font-medium text-emerald-800 dark:text-emerald-300">{{ optionLetter(item.question, item.correctOption) }}</p>
              </div>
            </div>

            <div class="mt-4 space-y-2">
              <div v-for="opt in item.question.options" :key="opt.id" class="rounded-lg border px-3 py-3 text-sm" :class="opt.id === item.correctOption ? 'border-emerald-200 bg-emerald-50/70 dark:border-emerald-900/60 dark:bg-emerald-950/10' : (opt.id === item.selected ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900/60 dark:bg-rose-950/10' : 'border-border-subtle dark:border-border-subtle')">
                <div class="flex items-start gap-2">
                  <span class="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded bg-slate-100 text-xs font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-200">{{ optionLetter(item.question, opt.id) }}</span>
                  <div class="min-w-0 flex-1">
                    <MathText :text="opt.text" class="text-slate-800 dark:text-text-primary" />
                    <div class="mt-2 text-xs text-slate-600 dark:text-text-secondary">
                      <span class="font-semibold" :class="opt.id === item.correctOption ? 'text-emerald-700 dark:text-emerald-300' : 'text-slate-600 dark:text-text-secondary'">
                        {{ opt.id === item.correctOption ? 'Correcta:' : 'Por qué no:' }}
                      </span>
                      <MathText :text="withoutVerdict(item.explanations[opt.id])" />
                    </div>
                  </div>
                  <CheckCircle2 v-if="opt.id === item.correctOption" class="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                  <XCircle v-else-if="opt.id === item.selected" class="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
                </div>
              </div>
            </div>
          </article>
            </div>
          </section>

          <div v-if="filteredQuestions.length === 0" class="rounded-lg border border-border-subtle bg-app px-4 py-8 text-center text-sm text-slate-600 dark:border-border-subtle dark:bg-slate-800/50 dark:text-slate-300">
            No hay reactivos para este filtro.
          </div>
        </div>
      </section>
    </main>
    <ReportQuestionModal :open="!!reportQuestionId" :question-id="reportQuestionId || ''" :attempt-id="attempt.id" @close="reportQuestionId = null" />
  </div>

  <div v-else-if="loading" class="flex min-h-screen items-center justify-center p-6 text-slate-600 dark:text-text-secondary" role="status">
    Cargando…
  </div>

  <div v-else class="flex min-h-screen items-center justify-center p-6">
    <div class="text-center">
      <FileText class="mx-auto h-10 w-10 text-slate-400" />
      <p class="mt-3 text-slate-700 dark:text-slate-200">No hay resultados para mostrar.</p>
      <button type="button" class="mt-4 rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="newSimulation">Ir al inicio</button>
    </div>
  </div>
</template>

<style scoped>
@reference "../style.css";
.filter-btn {
  @apply rounded-lg border border-border-subtle bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-app dark:border-border-subtle dark:bg-slate-800 dark:text-slate-200;
}
.filter-btn-active {
  @apply border-brand-600 bg-brand-50 text-brand-800 dark:border-brand-500 dark:bg-brand-950/30 dark:text-brand-300 light:border-brand-antique;
}
</style>
