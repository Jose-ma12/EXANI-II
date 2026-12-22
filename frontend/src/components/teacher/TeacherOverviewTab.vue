<script setup lang="ts">
import { computed } from 'vue'
import type { Overview } from '../../services/teacherService'
import { fmtDuration, fmtPercent } from '../../utils/format'
import ProgressBar from './ProgressBar.vue'

const props = defineProps<{ overview: Overview }>()

const kpis = computed(() => {
  const k = props.overview.kpis
  return [
    { label: 'Alumnos activos', value: String(k.activeStudents), hint: 'Inscritos con el código del grupo' },
    { label: 'Simulacros terminados', value: String(k.completedAttempts), hint: k.avgDurationSeconds ? `Duración promedio: ${fmtDuration(k.avgDurationSeconds)}` : 'Aún sin intentos finalizados' },
    { label: 'Promedio evaluable', value: fmtPercent(k.avgEvaluablePercent), hint: k.avgIndex ? `Índice orientativo promedio: ${Math.round(k.avgIndex)}` : 'Sin inglés diagnóstico', accent: true },
    { label: 'Alertas', value: String(k.alertStudents), hint: `${k.inactiveStudents} sin actividad en 7 días · bajo 60 %: ${props.overview.students.filter((s) => s.lowScore).length}`, warn: k.alertStudents > 0 },
  ]
})

const weakAreas = computed(() => props.overview.areas.slice(0, 8))
const weakSubareas = computed(() => props.overview.subareas.slice(0, 8))
</script>

<template>
  <div class="space-y-6">
    <section class="grid grid-cols-2 gap-4 lg:grid-cols-4" aria-label="Indicadores del grupo">
      <div v-for="k in kpis" :key="k.label" class="card p-4 light:border-t-[3px]! light:border-t-brand-antique!">
        <p class="text-xs text-slate-500 dark:text-slate-400 light:text-brand-old">{{ k.label }}</p>
        <p class="mt-1 text-2xl font-bold tabular-nums" :class="k.warn ? 'text-amber-600 dark:text-amber-400' : k.accent ? 'text-brand-700 dark:text-brand-400' : 'text-slate-900 dark:text-slate-100'">{{ k.value }}</p>
        <p class="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400">{{ k.hint }}</p>
      </div>
    </section>

    <div v-if="overview.kpis.completedAttempts === 0" class="card p-6 text-center text-sm text-slate-600 dark:text-slate-300">
      Cuando tus alumnos terminen sus primeros simulacros o prácticas, aquí verás qué áreas y subáreas conviene reforzar.
    </div>

    <div v-else class="grid gap-6 lg:grid-cols-2">
      <section class="card p-5">
        <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">Áreas por reforzar</h3>
        <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Porcentaje de aciertos del grupo, de menor a mayor.</p>
        <div class="mt-4 space-y-3">
          <ProgressBar v-for="a in weakAreas" :key="a.areaSlug" :label="a.areaName" :percent="a.percent" :detail="`${a.correct} de ${a.total} reactivos`" />
        </div>
      </section>

      <section class="card p-5">
        <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">Subáreas por reforzar</h3>
        <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Las ocho subáreas con menor porcentaje de aciertos.</p>
        <div class="mt-4 space-y-3">
          <ProgressBar v-for="s in weakSubareas" :key="`${s.areaSlug}|${s.subareaSlug}`" :label="s.subareaName" :percent="s.percent" :detail="`${s.areaName} · ${s.correct}/${s.total}`" />
        </div>
      </section>

      <section v-if="overview.english" class="card p-5 lg:col-span-2">
        <h3 class="text-sm font-semibold text-slate-900 dark:text-slate-100">Inglés (diagnóstico)</h3>
        <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">No cuenta para el promedio evaluable; se muestra por separado.</p>
        <div class="mt-4 max-w-md">
          <ProgressBar label="Aciertos del grupo" :percent="overview.english.percent" :detail="`${overview.english.correct} de ${overview.english.total} reactivos · promedio por intento ${fmtPercent(overview.kpis.avgEnglishPercent)}`" />
        </div>
      </section>
    </div>
  </div>
</template>

<style scoped>
@reference "../../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900; }
</style>
