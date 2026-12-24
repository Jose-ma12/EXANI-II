<script setup lang="ts">
import { askConfirm } from '../utils/dialog'
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { examService } from '../services/examService'
import { useExamStore } from '../stores/examStore'
import { useToastStore } from '../stores/toastStore'
import { useCatalogStore } from '../stores/catalogStore'
import type { HistoryAttempt, HistoryMetrics } from '../types/api'
import { askReplaceActive } from '../utils/confirmReplace'

const router = useRouter()
const exam = useExamStore()
const toast = useToastStore()
const catalog = useCatalogStore()
// Names of the areas and modules of each attempt
void catalog.load()

const loading = ref(true)
const busyId = ref<string | null>(null)
const attempts = ref<HistoryAttempt[]>([])
const metrics = ref<HistoryMetrics | null>(null)
// Cursor of the next page (20 attempts per page); null when everything is loaded
const nextCursor = ref<string | null>(null)
const loadingMore = ref(false)
const modeFilter = ref('all')
const statusFilter = ref('all')
const showSubareas = ref(false)

async function load() {
  loading.value = true
  try {
    const res = await examService.listHistory()
    attempts.value = res.attempts || []
    metrics.value = res.metrics ?? null
    nextCursor.value = res.nextCursor ?? null
  } catch (e: unknown) {
    toast.error(e instanceof Error && e.message ? e.message : 'No se pudo cargar el historial.')
  } finally { loading.value = false }
}
onMounted(load)

async function loadMore() {
  if (!nextCursor.value || loadingMore.value) return
  loadingMore.value = true
  try {
    const res = await examService.listHistory(nextCursor.value)
    const known = new Set(attempts.value.map((a) => a.id))
    attempts.value.push(...(res.attempts || []).filter((a) => !known.has(a.id)))
    nextCursor.value = res.nextCursor ?? null
  } catch (e: unknown) {
    toast.error(e instanceof Error && e.message ? e.message : 'No se pudieron cargar más intentos.')
  } finally { loadingMore.value = false }
}

const filtered = computed(() => attempts.value.filter((a) => {
  if (modeFilter.value !== 'all' && a.mode !== modeFilter.value) return false
  if (statusFilter.value !== 'all' && a.status !== statusFilter.value) return false
  return true
}))

const isOpen = (a: HistoryAttempt) => a.status === 'in_progress' || a.status === 'paused'
const isClosed = (a: HistoryAttempt) => a.status === 'completed' || a.status === 'expired'

function fmtDate(ts: number | null) { return ts ? new Date(ts).toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : '—' }
function statusLabel(s: string) { return ({ in_progress: 'En curso', paused: 'Pausado', completed: 'Completado', expired: 'Expirado' } as Record<string, string>)[s] || s }
function statusClass(s: string) {
  if (s === 'completed') return 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
  if (s === 'expired') return 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'
  return 'bg-sky-50 text-sky-800 dark:bg-sky-950/40 dark:text-sky-300'
}
function modeLabel(m: string) { return ({ full: 'Simulacro', practice: 'Práctica', retry_wrong: 'Repaso de incorrectas' } as Record<string, string>)[m] || m }
function scoreLabel(a: HistoryAttempt) {
  if (!isClosed(a)) return '—'
  return a.maxEvaluableScore ? `${a.rawScore ?? 0}/${a.maxEvaluableScore}` : '—'
}

async function withBusy(id: string, fn: () => Promise<void>) {
  busyId.value = id
  try { await fn() } catch (e: any) { toast.error(e?.message || 'No se pudo completar la acción.') } finally { busyId.value = null }
}

function resumeAttempt(id: string) {
  return withBusy(id, async () => {
    const res = await exam.loadAttemptFromServer(id)
    const status = res?.attempt?.status
    if (status === 'active' || status === 'paused') await router.push('/examen')
    else if (res?.report) await router.push(`/resultados/${id}`)
    else toast.error('No se pudo abrir el intento.')
  })
}
// Viewing a result never replaces the attempt in progress (it goes to the store's review)
function viewResult(id: string) {
  return withBusy(id, async () => {
    const res = await exam.loadReview(id)
    if (res?.report) await router.push(`/resultados/${id}`)
    else toast.error('Este intento no tiene resultados.')
  })
}
async function retryWrong(id: string) {
  if (!(await askReplaceActive(exam.hasActiveAttempt))) return
  return withBusy(id, async () => {
    const res = await exam.loadReview(id)
    if (!res?.report) { toast.error('No se pudo cargar el intento.'); return }
    const retry = await exam.startRetryFailed(res.attempt)
    if (retry) await router.push('/examen')
  })
}

function areasLabel(a: HistoryAttempt) {
  return a.selectedModuleSlugs.length ? a.selectedModuleSlugs.map((slug) => catalog.areaName(slug) ?? slug).join(', ') : '—'
}
// A practice has no 700–1,300 index: it shows its percent of hits
const isPractice = (a: HistoryAttempt) => a.mode !== 'full'
function percentOf(a: HistoryAttempt) {
  return isClosed(a) && a.maxEvaluableScore ? Math.round(((a.rawScore ?? 0) / a.maxEvaluableScore) * 100) : null
}
function indexLabel(a: HistoryAttempt) {
  if (!isPractice(a)) return a.estimatedIndex ?? '—'
  const p = percentOf(a)
  return p === null ? '—' : `${p} %`
}

/** Discards an attempt in progress or paused, here and on this device if it is the local one. */
async function discard(a: HistoryAttempt) {
  if (!(await askConfirm('¿Descartar este intento? Se borrará y no podrás retomarlo.'))) return
  await withBusy(a.id, async () => {
    await examService.discardAttempt(a.id)
    attempts.value = attempts.value.filter((x) => x.id !== a.id)
    if (exam.attempt?.id === a.id) exam.abandonAttempt()
    toast.success('Intento descartado.')
  })
}

// The 3 subareas with the lowest accuracy among those with at least 5 answered questions
const recommended = computed(() => (metrics.value?.accuracyBySubarea ?? [])
  .filter((r) => r.subareaSlug && (r.answered ?? r.total) >= 5)
  .sort((x, y) => x.percent - y.percent)
  .slice(0, 3))
const startingKey = ref('')
async function practiceSubarea(row: { areaSlug: string; subareaSlug?: string }) {
  if (!row.subareaSlug || startingKey.value) return
  if (!(await askReplaceActive(exam.hasActiveAttempt))) return
  startingKey.value = `${row.areaSlug}/${row.subareaSlug}`
  try {
    exam.updateSetupDraft({ mode: 'practica', moduleIds: [row.areaSlug], subareaSlugs: [startingKey.value], questionLimit: null })
    await exam.startNewAttempt()
    await router.push('/examen')
  } catch (e: unknown) {
    toast.error(e instanceof Error && e.message ? e.message : 'No se pudo iniciar la práctica.')
  } finally {
    startingKey.value = ''
  }
}

// Progress chart: percent of hits of each finished attempt loaded, oldest first
const chart = computed(() => {
  const points = attempts.value.filter((a) => percentOf(a) !== null)
    .sort((x, y) => (x.submittedAt ?? x.startedAt) - (y.submittedAt ?? y.startedAt))
    .map((a) => ({ id: a.id, percent: percentOf(a)!, date: fmtDate(a.submittedAt ?? a.startedAt), mode: modeLabel(a.mode) }))
  const W = 600
  const H = 160
  const PAD = 24
  const x = (i: number) => (points.length === 1 ? W / 2 : PAD + (i * (W - 2 * PAD)) / (points.length - 1))
  const y = (p: number) => H - PAD - (p / 100) * (H - 2 * PAD)
  const placed = points.map((p, i) => ({ ...p, cx: x(i), cy: y(p.percent) }))
  const plural = points.length === 1 ? '' : 's'
  const summary = points.length
    ? `Porcentaje de aciertos en ${points.length} intento${plural} terminado${plural}: del ${points[0]!.percent} % al ${points.at(-1)!.percent} %.`
    : ''
  return { W, H, PAD, y, points: placed, line: placed.map((p) => `${p.cx},${p.cy}`).join(' '), summary }
})

function barColor(p: number) {
  if (p >= 70) return 'bg-emerald-600'
  if (p >= 50) return 'bg-brand-600'
  return 'bg-amber-500'
}
</script>

<template>
  <main class="mx-auto max-w-7xl px-4 py-6 sm:px-6">
    <div class="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Mi progreso</p>
        <h1 class="mt-1 text-2xl font-bold text-text-primary dark:text-text-primary">Historial</h1>
      </div>
      <div class="flex w-full flex-wrap gap-2 sm:w-auto">
        <select v-model="modeFilter" aria-label="Filtrar por modo" class="filter">
          <option value="all">Todos los modos</option>
          <option value="full">Simulacro</option>
          <option value="practice">Práctica</option>
          <option value="retry_wrong">Repaso de incorrectas</option>
        </select>
        <select v-model="statusFilter" aria-label="Filtrar por estado" class="filter">
          <option value="all">Todos los estados</option>
          <option value="in_progress">En curso</option>
          <option value="paused">Pausado</option>
          <option value="completed">Completado</option>
          <option value="expired">Expirado</option>
        </select>
      </div>
    </div>

    <div class="mb-6 grid gap-4 sm:grid-cols-3">
      <div class="card p-4"><p class="text-xs text-slate-500 dark:text-text-secondary">Intentos finalizados</p><p class="mt-1 text-2xl font-bold">{{ metrics?.totalCompleted ?? 0 }}</p></div>
      <div class="card p-4"><p class="text-xs text-slate-500 dark:text-text-secondary">Índice promedio (simulacros)</p><p class="mt-1 text-2xl font-bold text-brand-700 dark:text-brand-400">{{ metrics?.averageIndex ?? '—' }}</p></div>
      <div class="card p-4"><p class="text-xs text-slate-500 dark:text-text-secondary">Mejor índice (simulacros)</p><p class="mt-1 text-2xl font-bold">{{ metrics?.bestIndex ?? '—' }}</p></div>
    </div>

    <div v-if="!loading && (recommended.length || chart.points.length)" class="mb-6 grid gap-4 lg:grid-cols-2">
      <section v-if="recommended.length" class="card p-5" aria-labelledby="recomendado">
        <h2 id="recomendado" class="text-sm font-semibold text-text-primary dark:text-text-primary">Recomendado para ti</h2>
        <p class="mt-1 text-xs text-slate-500 dark:text-text-secondary">Las subáreas con menor precisión (al menos 5 preguntas contestadas).</p>
        <ul class="mt-3 space-y-2">
          <li v-for="row in recommended" :key="row.areaSlug + row.subareaSlug" class="flex items-center justify-between gap-3 rounded-lg border border-border-subtle px-3 py-2 dark:border-border-subtle">
            <div class="min-w-0 text-sm">
              <p class="truncate font-medium text-text-primary dark:text-text-primary">{{ row.subareaName }}</p>
              <p class="truncate text-xs text-slate-500 dark:text-text-secondary">{{ row.areaName }} · {{ row.correct }}/{{ row.total }} ({{ row.percent.toFixed(0) }} %)</p>
            </div>
            <button type="button" class="shrink-0 rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-brand-800 disabled:opacity-60" :disabled="!!startingKey" @click="practiceSubarea(row)">
              {{ startingKey === `${row.areaSlug}/${row.subareaSlug}` ? 'Preparando…' : 'Practicar' }}
            </button>
          </li>
        </ul>
      </section>
      <section v-if="chart.points.length" class="card p-5" aria-labelledby="avance">
        <h2 id="avance" class="text-sm font-semibold text-text-primary dark:text-text-primary">Avance</h2>
        <p class="mt-1 text-xs text-slate-500 dark:text-text-secondary">Porcentaje de aciertos por intento terminado (de los cargados).</p>
        <svg :viewBox="`0 0 ${chart.W} ${chart.H}`" class="mt-3 h-auto w-full" role="img" :aria-label="chart.summary">
          <title>{{ chart.summary }}</title>
          <g class="text-slate-300 dark:text-slate-700" stroke="currentColor" stroke-width="1">
            <line v-for="p in [0, 50, 100]" :key="p" :x1="chart.PAD" :x2="chart.W - chart.PAD" :y1="chart.y(p)" :y2="chart.y(p)" stroke-dasharray="4 4" />
          </g>
          <g class="fill-slate-500 text-[11px] dark:fill-slate-400">
            <text v-for="p in [0, 50, 100]" :key="p" x="0" :y="chart.y(p) + 4">{{ p }}</text>
          </g>
          <polyline v-if="chart.points.length > 1" :points="chart.line" fill="none" class="stroke-brand-600 dark:stroke-brand-400" stroke-width="2.5" stroke-linejoin="round" />
          <circle v-for="p in chart.points" :key="p.id" :cx="p.cx" :cy="p.cy" r="4" class="fill-brand-700 dark:fill-brand-400">
            <title>{{ p.date }} · {{ p.mode }}: {{ p.percent }} %</title>
          </circle>
        </svg>
      </section>
    </div>

    <section class="card p-5">
      <div v-if="loading" class="py-8 text-center text-sm text-slate-500">Cargando historial…</div>
      <div v-else-if="filtered.length === 0 && !nextCursor" class="py-8 text-center text-sm text-slate-500">
        No hay intentos para mostrar.
        <RouterLink to="/" class="ml-1 font-medium text-brand-700 hover:underline dark:text-brand-400">Inicia uno nuevo</RouterLink>
      </div>
      <template v-else>
        <!-- Tabla en pantallas medianas y grandes -->
        <div class="hidden overflow-x-auto md:block">
          <table class="min-w-full text-left text-sm">
            <thead class="border-b border-border-subtle text-slate-500 dark:border-border-subtle dark:text-text-secondary">
              <tr><th class="py-2 pr-4">Fecha</th><th class="py-2 pr-4">Modo</th><th class="py-2 pr-4">Áreas/Módulos</th><th class="py-2 pr-4">Estado</th><th class="py-2 pr-4">Aciertos</th><th class="py-2 pr-4">Índice / %</th><th class="py-2">Acciones</th></tr>
            </thead>
            <tbody>
              <tr v-for="a in filtered" :key="a.id" class="border-b border-slate-100 dark:border-border-subtle">
                <td class="whitespace-nowrap py-3 pr-4">{{ fmtDate(a.startedAt) }}</td>
                <td class="py-3 pr-4">{{ modeLabel(a.mode) }}</td>
                <td class="max-w-56 py-3 pr-4 text-slate-600 dark:text-slate-300">{{ areasLabel(a) }}</td>
                <td class="py-3 pr-4"><span class="rounded-full px-2 py-0.5 text-xs font-medium" :class="statusClass(a.status)">{{ statusLabel(a.status) }}</span></td>
                <td class="py-3 pr-4">{{ scoreLabel(a) }}</td>
                <td class="py-3 pr-4 font-semibold">{{ indexLabel(a) }}</td>
                <td class="py-3">
                  <div class="flex flex-wrap gap-3">
                    <button v-if="isOpen(a)" class="action" :disabled="busyId === a.id" @click="resumeAttempt(a.id)">Reanudar</button>
                    <button v-if="isOpen(a)" class="action-danger" :disabled="busyId === a.id" @click="discard(a)">Descartar</button>
                    <button v-if="isClosed(a)" class="action" :disabled="busyId === a.id" @click="viewResult(a.id)">Ver resultados</button>
                    <button v-if="isClosed(a)" class="action-muted" :disabled="busyId === a.id" @click="retryWrong(a.id)">Reintentar incorrectas</button>
                  </div>
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <!-- Tarjetas en móvil -->
        <ul class="space-y-3 md:hidden">
          <li v-for="a in filtered" :key="a.id" class="rounded-xl border border-border-subtle p-4 dark:border-border-subtle">
            <div class="flex items-start justify-between gap-3">
              <div>
                <p class="font-semibold text-text-primary dark:text-text-primary">{{ modeLabel(a.mode) }}</p>
                <p class="text-xs text-slate-500 dark:text-text-secondary">{{ fmtDate(a.startedAt) }}</p>
              </div>
              <span class="rounded-full px-2 py-0.5 text-xs font-medium" :class="statusClass(a.status)">{{ statusLabel(a.status) }}</span>
            </div>
            <p class="mt-2 text-sm text-slate-600 dark:text-slate-300">{{ areasLabel(a) }}</p>
            <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Aciertos: {{ scoreLabel(a) }} · {{ isPractice(a) ? 'Porcentaje' : 'Índice' }}: <strong>{{ indexLabel(a) }}</strong></p>
            <div class="mt-3 flex flex-wrap gap-3 text-sm">
              <button v-if="isOpen(a)" class="action" :disabled="busyId === a.id" @click="resumeAttempt(a.id)">Reanudar</button>
              <button v-if="isOpen(a)" class="action-danger" :disabled="busyId === a.id" @click="discard(a)">Descartar</button>
              <button v-if="isClosed(a)" class="action" :disabled="busyId === a.id" @click="viewResult(a.id)">Ver resultados</button>
              <button v-if="isClosed(a)" class="action-muted" :disabled="busyId === a.id" @click="retryWrong(a.id)">Reintentar incorrectas</button>
            </div>
          </li>
        </ul>
      </template>

      <!-- Filters apply to the loaded pages; older attempts come in pages of 20 -->
      <div v-if="!loading && nextCursor" class="mt-4 flex flex-col items-center gap-1">
        <p v-if="filtered.length === 0" class="text-sm text-slate-500">Ningún intento cargado coincide con el filtro.</p>
        <button type="button" class="action" :disabled="loadingMore" @click="loadMore">{{ loadingMore ? 'Cargando…' : 'Cargar más' }}</button>
      </div>

      <div v-if="metrics?.accuracyByArea?.length" class="mt-6 border-t border-border-subtle pt-5 dark:border-border-subtle">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h2 class="text-sm font-semibold text-text-primary dark:text-text-primary">Precisión acumulada (intentos finalizados)</h2>
          <div class="inline-flex rounded-lg border border-border-subtle p-0.5 text-xs dark:border-border-subtle">
            <button class="rounded-md px-2.5 py-1" :class="!showSubareas ? 'bg-brand-700 text-on-primary' : 'text-slate-600 dark:text-slate-300'" @click="showSubareas = false">Por área</button>
            <button class="rounded-md px-2.5 py-1" :class="showSubareas ? 'bg-brand-700 text-on-primary' : 'text-slate-600 dark:text-slate-300'" @click="showSubareas = true">Por subárea</button>
          </div>
        </div>
        <div class="mt-3 space-y-3">
          <div v-for="row in (showSubareas ? metrics.accuracyBySubarea : metrics.accuracyByArea)" :key="row.areaSlug + (row.subareaName || '')">
            <div class="flex justify-between gap-3 text-xs text-slate-600 dark:text-slate-300">
              <span class="truncate">{{ showSubareas ? `${row.areaName} · ${row.subareaName}` : row.areaName }}</span>
              <span class="shrink-0">{{ row.correct }}/{{ row.total }} ({{ row.percent.toFixed(0) }} %)</span>
            </div>
            <div class="mt-1 h-2 rounded-full bg-slate-100 dark:bg-slate-800"><div class="h-2 rounded-full" :class="barColor(row.percent)" :style="{ width: `${Math.min(100, row.percent)}%` }"></div></div>
          </div>
        </div>
        <p class="mt-3 text-xs text-slate-500 dark:text-text-secondary">El inglés es diagnóstico y no se incluye en estas métricas.</p>
      </div>
    </section>
  </main>
</template>

<style scoped>
@reference "../style.css";
.card { @apply rounded-2xl border border-border-subtle bg-white shadow-sm dark:border-border-subtle dark:bg-surface; }
.filter { @apply flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-text-primary sm:flex-none dark:border-border-subtle dark:bg-surface dark:text-text-primary; }
.action { @apply font-medium text-brand-700 hover:underline disabled:opacity-50 dark:text-brand-400; }
.action-danger { @apply font-medium text-rose-700 hover:underline disabled:opacity-50 dark:text-rose-300; }
.action-muted { @apply font-medium text-slate-700 hover:underline disabled:opacity-50 dark:text-slate-300; }
</style>
