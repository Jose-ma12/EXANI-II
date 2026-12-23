<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { examService } from '../services/examService'
import { useExamStore } from '../stores/examStore'
import { useToastStore } from '../stores/toastStore'
import type { HistoryAttempt, HistoryMetrics } from '../types/api'
import { confirmReplaceActive } from '../utils/confirmReplace'

const router = useRouter()
const exam = useExamStore()
const toast = useToastStore()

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
function retryWrong(id: string) {
  if (!confirmReplaceActive(exam.hasActiveAttempt)) return
  return withBusy(id, async () => {
    const res = await exam.loadReview(id)
    if (!res?.report) { toast.error('No se pudo cargar el intento.'); return }
    const retry = await exam.startRetryFailed(res.attempt)
    if (retry) await router.push('/examen')
  })
}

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
      <div class="card p-4"><p class="text-xs text-slate-500 dark:text-text-secondary">Índice promedio</p><p class="mt-1 text-2xl font-bold text-brand-700 dark:text-brand-400">{{ metrics?.averageIndex ?? '—' }}</p></div>
      <div class="card p-4"><p class="text-xs text-slate-500 dark:text-text-secondary">Mejor índice</p><p class="mt-1 text-2xl font-bold">{{ metrics?.bestIndex ?? '—' }}</p></div>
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
              <tr><th class="py-2 pr-4">Fecha</th><th class="py-2 pr-4">Modo</th><th class="py-2 pr-4">Estado</th><th class="py-2 pr-4">Aciertos</th><th class="py-2 pr-4">Índice</th><th class="py-2">Acciones</th></tr>
            </thead>
            <tbody>
              <tr v-for="a in filtered" :key="a.id" class="border-b border-slate-100 dark:border-border-subtle">
                <td class="whitespace-nowrap py-3 pr-4">{{ fmtDate(a.startedAt) }}</td>
                <td class="py-3 pr-4">{{ modeLabel(a.mode) }}</td>
                <td class="py-3 pr-4"><span class="rounded-full px-2 py-0.5 text-xs font-medium" :class="statusClass(a.status)">{{ statusLabel(a.status) }}</span></td>
                <td class="py-3 pr-4">{{ scoreLabel(a) }}</td>
                <td class="py-3 pr-4 font-semibold">{{ a.estimatedIndex ?? '—' }}</td>
                <td class="py-3">
                  <div class="flex flex-wrap gap-3">
                    <button v-if="isOpen(a)" class="action" :disabled="busyId === a.id" @click="resumeAttempt(a.id)">Reanudar</button>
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
            <p class="mt-2 text-sm text-slate-600 dark:text-slate-300">Aciertos: {{ scoreLabel(a) }} · Índice: <strong>{{ a.estimatedIndex ?? '—' }}</strong></p>
            <div class="mt-3 flex flex-wrap gap-3 text-sm">
              <button v-if="isOpen(a)" class="action" :disabled="busyId === a.id" @click="resumeAttempt(a.id)">Reanudar</button>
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
.action-muted { @apply font-medium text-slate-700 hover:underline disabled:opacity-50 dark:text-slate-300; }
</style>
