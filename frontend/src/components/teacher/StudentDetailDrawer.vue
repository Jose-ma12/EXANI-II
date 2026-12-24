<script setup lang="ts">
import { askConfirm } from '../../utils/dialog'
import { computed, onMounted, ref } from 'vue'
import { Download, X } from '@lucide/vue'
import { teacherService, type StudentRecord, type TeacherNote } from '../../services/teacherService'
import { useToastStore } from '../../stores/toastStore'
import { fmtDate, fmtDuration, fmtPercent, MODE_LABELS, relativeDays } from '../../utils/format'
import AttemptReviewModal from './AttemptReviewModal.vue'
import ProgressBar from './ProgressBar.vue'

const props = defineProps<{ classroomId: string; studentId: number }>()
const emit = defineEmits<{ close: []; changed: [] }>()
const toast = useToastStore()

const record = ref<StudentRecord | null>(null)
const loading = ref(true)
const review = ref<{ attempt: any; report: any } | null>(null)
const reviewBusy = ref('')
const noteText = ref('')
const noteVisible = ref(false)
const noteBusy = ref(false)
const exporting = ref(false)

async function load() {
  loading.value = true
  try { record.value = await teacherService.student(props.classroomId, props.studentId) }
  catch (e: any) { toast.error(e?.message || 'No se pudo cargar el expediente.'); emit('close') }
  finally { loading.value = false }
}
onMounted(load)

// Simple SVG line chart of the score of each finished attempt (no chart library)
const chart = computed(() => {
  const points = (record.value?.evolution ?? []).filter((p) => p.percent !== null)
  if (points.length === 0) return null
  const w = 320
  const h = 110
  const step = points.length > 1 ? w / (points.length - 1) : 0
  const coords = points.map((p, i) => ({ x: points.length > 1 ? i * step : w / 2, y: h - (p.percent! / 100) * h, p }))
  return { w, h, coords, path: coords.map((c) => `${c.x.toFixed(1)},${c.y.toFixed(1)}`).join(' ') }
})

async function downloadReport() {
  exporting.value = true
  try {
    await teacherService.downloadStudentXlsx(props.classroomId, props.studentId)
    toast.success('Reporte individual descargado.')
  } catch (e: any) { toast.error(e?.message || 'No se pudo descargar el reporte.') }
  finally { exporting.value = false }
}

async function openReview(attemptId: string) {
  reviewBusy.value = attemptId
  try { review.value = await teacherService.attempt(props.classroomId, props.studentId, attemptId) }
  catch (e: any) { toast.error(e?.message || 'No se pudo abrir el intento.') }
  finally { reviewBusy.value = '' }
}

async function addNote() {
  if (!noteText.value.trim()) return
  noteBusy.value = true
  try {
    const { note } = await teacherService.addNote(props.classroomId, props.studentId, { content: noteText.value.trim(), visibleToStudent: noteVisible.value })
    record.value?.notes.unshift(note)
    noteText.value = ''
    noteVisible.value = false
    toast.success(note.visibleToStudent ? 'Retroalimentación enviada al alumno.' : 'Observación privada guardada.')
  } catch (e: any) { toast.error(e?.message || 'No se pudo guardar la nota.') }
  finally { noteBusy.value = false }
}

async function toggleNote(note: TeacherNote) {
  try {
    const { note: updated } = await teacherService.updateNote(note.id, { visibleToStudent: !note.visibleToStudent })
    Object.assign(note, updated)
  } catch (e: any) { toast.error(e?.message || 'No se pudo actualizar la nota.') }
}

async function removeNote(note: TeacherNote) {
  if (!(await askConfirm('¿Eliminar esta nota?'))) return
  try {
    await teacherService.deleteNote(note.id)
    if (record.value) record.value.notes = record.value.notes.filter((n) => n.id !== note.id)
  } catch (e: any) { toast.error(e?.message || 'No se pudo eliminar la nota.') }
}
</script>

<template>
  <div class="no-print fixed inset-0 z-40 flex justify-end bg-slate-950/50" role="dialog" aria-modal="true" aria-label="Avance del alumno" @click.self="emit('close')">
    <aside class="h-full w-full max-w-2xl overflow-y-auto border-l border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-950">
      <header class="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-slate-200 bg-white/95 p-5 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Avance del alumno</p>
          <h2 class="mt-1 truncate text-lg font-bold text-slate-900 dark:text-slate-100">{{ record?.student.name ?? 'Cargando…' }}</h2>
          <p v-if="record" class="text-xs text-slate-500 dark:text-text-secondary">{{ record.student.email }} · en el grupo desde {{ fmtDate(record.student.joinedAt) }}</p>
        </div>
        <div class="flex shrink-0 items-center gap-2">
          <button type="button" class="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800" :disabled="exporting || !record" @click="downloadReport"><Download class="h-4 w-4" />{{ exporting ? 'Generando…' : 'Descargar reporte' }}</button>
          <button type="button" class="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" aria-label="Cerrar" @click="emit('close')"><X class="h-4 w-4" /></button>
        </div>
      </header>

      <div v-if="loading" class="p-6 text-sm text-slate-500">Cargando expediente…</div>
      <div v-else-if="record" class="space-y-5 p-5">
        <section class="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <div class="card p-3"><p class="text-[11px] text-slate-500">Intentos finalizados</p><p class="mt-1 text-xl font-bold tabular-nums">{{ record.student.completedAttempts }}</p></div>
          <div class="card p-3"><p class="text-[11px] text-slate-500">Promedio evaluable</p><p class="mt-1 text-xl font-bold tabular-nums" :class="record.student.lowScore ? 'text-amber-600 dark:text-amber-400' : 'text-brand-700 dark:text-brand-400'">{{ fmtPercent(record.student.avgPercent) }}</p></div>
          <div class="card p-3"><p class="text-[11px] text-slate-500">Mejor resultado</p><p class="mt-1 text-xl font-bold tabular-nums">{{ fmtPercent(record.student.bestPercent) }}</p></div>
          <div class="card p-3"><p class="text-[11px] text-slate-500">Última actividad</p><p class="mt-1 text-sm font-semibold">{{ relativeDays(record.student.lastActivity) }}</p></div>
        </section>

        <section class="card p-4">
          <h3 class="text-sm font-semibold">Evolución de puntajes</h3>
          <div v-if="chart" class="mt-3">
            <svg :viewBox="`-8 -8 ${chart.w + 16} ${chart.h + 16}`" class="h-32 w-full" role="img" aria-label="Evolución del porcentaje de aciertos por intento">
              <line x1="0" :y1="chart.h * 0.4" :x2="chart.w" :y2="chart.h * 0.4" class="stroke-amber-400/60" stroke-dasharray="4 4" stroke-width="1" />
              <polyline :points="chart.path" fill="none" class="stroke-brand-600 dark:stroke-brand-400" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
              <circle v-for="c in chart.coords" :key="c.p.attemptId" :cx="c.x" :cy="c.y" r="4" class="fill-brand-700 dark:fill-brand-300"><title>{{ fmtDate(c.p.date) }}: {{ fmtPercent(c.p.percent) }}</title></circle>
            </svg>
            <p class="text-[11px] text-slate-500">La línea punteada marca el 60 %, umbral de alerta.</p>
          </div>
          <p v-else class="mt-2 text-sm text-slate-500">Aún no hay intentos finalizados.</p>
        </section>

        <section v-if="record.areas.length" class="card p-4">
          <h3 class="text-sm font-semibold">Desglose por área</h3>
          <div class="mt-3 space-y-3">
            <ProgressBar v-for="a in record.areas" :key="a.areaSlug" :label="a.areaName" :percent="a.percent" :detail="`${a.correct}/${a.total}`" />
            <ProgressBar v-if="record.english" label="Inglés (diagnóstico)" :percent="record.english.percent" :detail="`${record.english.correct}/${record.english.total} · no cuenta para el promedio`" />
          </div>
        </section>

        <section class="card p-4">
          <h3 class="text-sm font-semibold">Historial de intentos</h3>
          <ul v-if="record.attempts.length" class="mt-3 divide-y divide-slate-100 text-sm dark:divide-slate-800">
            <li v-for="a in record.attempts" :key="a.id" class="flex flex-wrap items-center justify-between gap-2 py-2">
              <div class="min-w-0">
                <p class="font-medium">{{ MODE_LABELS[a.mode] || a.mode }} <span v-if="a.assignmentId" class="ml-1 rounded bg-brand-50 px-1.5 py-0.5 text-[10px] font-semibold text-brand-800 dark:bg-brand-950/40 dark:text-brand-300">Práctica asignada</span></p>
                <p class="text-xs text-slate-500">{{ fmtDate(a.submittedAt ?? a.startedAt, true) }} · {{ a.selectedModuleSlugs.join(', ') || '—' }}<template v-if="a.durationSeconds"> · {{ fmtDuration(a.durationSeconds) }}</template></p>
              </div>
              <div class="flex items-center gap-3">
                <span class="font-semibold tabular-nums">{{ a.reviewable ? fmtPercent(a.percent) : 'En curso' }}</span>
                <button v-if="a.reviewable" type="button" class="rounded-lg border border-slate-300 px-2.5 py-1 text-xs font-medium hover:bg-slate-50 disabled:opacity-60 dark:border-slate-700 dark:hover:bg-slate-800" :disabled="reviewBusy === a.id" @click="openReview(a.id)">{{ reviewBusy === a.id ? 'Abriendo…' : 'Revisar intento' }}</button>
              </div>
            </li>
          </ul>
          <p v-else class="mt-2 text-sm text-slate-500">Este alumno aún no presenta intentos.</p>
        </section>

        <section v-if="record.assignments.length" class="card p-4">
          <h3 class="text-sm font-semibold">Prácticas asignadas</h3>
          <ul class="mt-3 space-y-2 text-sm">
            <li v-for="a in record.assignments" :key="a.id" class="flex items-center justify-between gap-3">
              <span class="min-w-0 truncate">{{ a.title }}</span>
              <span v-if="a.completed" class="shrink-0 rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">Completada · {{ fmtPercent(a.bestPercent) }}</span>
              <span v-else class="shrink-0 rounded-md bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Pendiente</span>
            </li>
          </ul>
        </section>

        <section class="card p-4">
          <h3 class="text-sm font-semibold">Observaciones y retroalimentación</h3>
          <form class="mt-3 space-y-2" @submit.prevent="addNote">
            <textarea v-model="noteText" rows="3" maxlength="4000" class="field" placeholder="Escribe una observación o un mensaje para el alumno"></textarea>
            <div class="flex flex-wrap items-center justify-between gap-2">
              <label class="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-200"><input v-model="noteVisible" type="checkbox" class="accent-brand-700" /> Visible para el alumno</label>
              <button type="submit" class="rounded-lg bg-brand-700 px-3 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800 disabled:opacity-60" :disabled="noteBusy || !noteText.trim()">Guardar nota</button>
            </div>
          </form>
          <ul v-if="record.notes.length" class="mt-4 space-y-2">
            <li v-for="n in record.notes" :key="n.id" class="rounded-lg border border-slate-200 p-3 text-sm dark:border-slate-700">
              <p class="whitespace-pre-line text-slate-800 dark:text-slate-200">{{ n.content }}</p>
              <div class="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500">
                <span>{{ fmtDate(n.createdAt, true) }}</span>
                <span :class="n.visibleToStudent ? 'text-brand-700 dark:text-brand-400' : ''">{{ n.visibleToStudent ? 'Visible para el alumno' : 'Privada' }}</span>
                <button type="button" class="hover:underline" @click="toggleNote(n)">{{ n.visibleToStudent ? 'Hacer privada' : 'Mostrar al alumno' }}</button>
                <button type="button" class="text-rose-700 hover:underline dark:text-rose-300" @click="removeNote(n)">Eliminar</button>
              </div>
            </li>
          </ul>
        </section>
      </div>
    </aside>

    <AttemptReviewModal v-if="review && record" :student-name="record.student.name" :attempt="review.attempt" :report="review.report" @close="review = null" />
  </div>
</template>

<style scoped>
@reference "../../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900; }
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100; }
</style>
