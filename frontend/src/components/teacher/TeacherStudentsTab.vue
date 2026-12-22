<script setup lang="ts">
import { computed, ref } from 'vue'
import type { StudentRow } from '../../services/teacherService'
import { fmtPercent, relativeDays } from '../../utils/format'

const props = defineProps<{ students: StudentRow[]; joinCode: string }>()
const emit = defineEmits<{ open: [studentId: number]; remove: [student: StudentRow] }>()

const search = ref('')
const filter = ref<'all' | 'alert' | 'inactive'>('all')

const visible = computed(() => {
  const q = search.value.trim().toLowerCase()
  return props.students
    .filter((s) => !q || s.name.toLowerCase().includes(q) || s.email.toLowerCase().includes(q))
    .filter((s) => filter.value === 'all' || (filter.value === 'alert' ? s.alert : s.inactive))
})
</script>

<template>
  <div v-if="students.length === 0" class="card p-8 text-center">
    <p class="text-base font-semibold text-slate-900 dark:text-slate-100">Aún no hay alumnos en este grupo</p>
    <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Comparte el código <span class="font-mono font-bold tracking-widest text-brand-700 dark:text-brand-400">{{ joinCode }}</span>; cada alumno lo escribe en «Mi grupo».</p>
  </div>

  <div v-else class="card p-4 sm:p-5">
    <div class="mb-4 flex flex-wrap items-center gap-2">
      <input v-model="search" type="search" placeholder="Buscar alumno o correo" aria-label="Buscar alumno" class="field max-w-xs" />
      <div class="flex overflow-hidden rounded-lg border border-slate-300 text-sm dark:border-slate-700" role="group" aria-label="Filtrar alumnos">
        <button v-for="f in ([['all','Todos'],['alert','Con alerta'],['inactive','Inactivos']] as const)" :key="f[0]" type="button"
          class="px-3 py-1.5" :class="filter === f[0] ? 'bg-brand-700 text-on-primary' : 'text-slate-600 hover:bg-slate-50 dark:text-slate-300 dark:hover:bg-slate-800'"
          @click="filter = f[0]">{{ f[1] }}</button>
      </div>
      <span class="ml-auto text-xs text-slate-500 dark:text-text-secondary">{{ visible.length }} de {{ students.length }}</span>
    </div>

    <div class="overflow-x-auto">
      <table class="min-w-full text-left text-sm">
        <thead class="border-b border-slate-200 text-xs uppercase tracking-wide text-slate-500 dark:border-slate-700 dark:text-text-secondary">
          <tr><th class="py-2 pr-3">Alumno</th><th class="py-2 pr-3">Intentos</th><th class="py-2 pr-3">Promedio evaluable</th><th class="py-2 pr-3">Última actividad</th><th class="py-2 pr-3">Estado</th><th class="py-2"></th></tr>
        </thead>
        <tbody>
          <tr v-for="s in visible" :key="s.id" class="border-b border-slate-100 align-middle dark:border-slate-800">
            <td class="py-2.5 pr-3"><p class="font-medium text-slate-900 dark:text-slate-100">{{ s.name }}</p><p class="text-xs text-slate-500 dark:text-text-secondary">{{ s.email }}</p></td>
            <td class="py-2.5 pr-3 tabular-nums">{{ s.completedAttempts }}</td>
            <td class="py-2.5 pr-3 font-semibold tabular-nums" :class="s.lowScore ? 'text-amber-600 dark:text-amber-400' : 'text-slate-900 dark:text-slate-100'">{{ fmtPercent(s.avgPercent) }}</td>
            <td class="py-2.5 pr-3 text-slate-600 dark:text-slate-300">{{ relativeDays(s.lastActivity) }}</td>
            <td class="py-2.5 pr-3">
              <span v-if="s.inactive" class="badge bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">Inactivo</span>
              <span v-if="s.lowScore" class="badge bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Bajo 60 %</span>
              <span v-if="!s.alert" class="badge bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300">Al corriente</span>
            </td>
            <td class="py-2.5 text-right whitespace-nowrap">
              <button type="button" class="rounded-lg bg-brand-700 px-3 py-1.5 text-xs font-semibold text-on-primary hover:bg-brand-800" @click="emit('open', s.id)">Ver avance</button>
              <button type="button" class="ml-2 text-xs text-slate-500 hover:text-rose-700 dark:text-text-secondary dark:hover:text-rose-300" :aria-label="`Retirar a ${s.name} del grupo`" @click="emit('remove', s)">Retirar</button>
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="visible.length === 0" class="py-6 text-center text-sm text-slate-500">Ningún alumno coincide con el filtro.</p>
    </div>
  </div>
</template>

<style scoped>
@reference "../../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900; }
.field { @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none focus:border-brand-500 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100; }
.badge { @apply mr-1 inline-block rounded-md px-2 py-0.5 text-[11px] font-medium; }
</style>
