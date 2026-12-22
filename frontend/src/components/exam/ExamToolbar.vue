<script setup lang="ts">
import {
  AlarmClock,
  Calculator,
  CircleHelp,
  Eye,
  EyeOff,
  Flag,
  LogOut,
  Moon,
  Pause,
  Play,
  Sun,
  ChevronLeft,
  ChevronRight,
} from '@lucide/vue'

defineProps<{
  folio: string
  nombre: string
  modeLabel: string
  timeLabel: string
  showTimer: boolean
  isPaused: boolean
  isPractice: boolean
  darkMode: boolean
  canPrev: boolean
  canNext: boolean
  isFlagged: boolean
}>()

const emit = defineEmits<{
  (e: 'finish'): void
  (e: 'interrupt'): void
  (e: 'toggle-timer'): void
  (e: 'open-monitor'): void
  (e: 'open-calculator'): void
  (e: 'open-help'): void
  (e: 'toggle-flag'): void
  (e: 'toggle-theme'): void
  (e: 'prev'): void
  (e: 'next'): void
}>()
</script>

<template>
  <header class="border-b border-slate-200 bg-white/95 backdrop-blur dark:border-slate-800 dark:bg-slate-900/95">
    <div class="mx-auto flex max-w-[1800px] flex-col gap-3 px-3 py-3 lg:px-5">
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0">
          <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Simulador EXANI-II</p>
          <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-slate-600 dark:text-slate-300">
            <span class="truncate font-medium text-slate-900 dark:text-slate-100">{{ nombre }}</span>
            <span class="hidden text-slate-300 dark:text-slate-600 sm:inline">•</span>
            <span>Folio: <span class="font-mono">{{ folio }}</span></span>
            <span class="hidden text-slate-300 dark:text-slate-600 sm:inline">•</span>
            <span class="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-700 dark:bg-slate-800 dark:text-slate-200">{{ modeLabel }}</span>
          </div>
        </div>

        <div class="flex items-center gap-2">
          <div class="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
            <AlarmClock class="h-4 w-4 text-slate-500 dark:text-slate-400" />
            <span class="min-w-[5.5rem] text-center font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
              {{ showTimer ? timeLabel : 'Oculto' }}
            </span>
            <button
              type="button"
              class="rounded p-1 text-slate-500 hover:bg-slate-200 hover:text-slate-800 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-slate-100"
              :title="showTimer ? 'Ocultar tiempo' : 'Ver tiempo'"
              @click="emit('toggle-timer')"
            >
              <EyeOff v-if="showTimer" class="h-4 w-4" />
              <Eye v-else class="h-4 w-4" />
            </button>
          </div>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <button type="button" class="btn-tool btn-danger" @click="emit('finish')">
          <LogOut class="h-4 w-4" />
          <span>Terminar</span>
        </button>
        <button type="button" class="btn-tool" @click="emit('interrupt')">
          <Pause v-if="!isPaused" class="h-4 w-4" />
          <Play v-else class="h-4 w-4" />
          <span>{{ isPaused ? 'Reanudar' : 'Interrumpir' }}</span>
        </button>
        <button type="button" class="btn-tool" @click="emit('open-monitor')">
          <svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="4" width="18" height="14" rx="2"/><path d="M7 8h4M7 12h10"/></svg>
          <span>Monitor</span>
        </button>
        <button type="button" class="btn-tool" @click="emit('open-calculator')">
          <Calculator class="h-4 w-4" />
          <span class="hidden sm:inline">Material apoyo</span>
          <span class="sm:hidden">Apoyo</span>
        </button>
        <button type="button" class="btn-tool" @click="emit('open-help')">
          <CircleHelp class="h-4 w-4" />
          <span>Ayuda</span>
        </button>

        <div class="ml-auto flex items-center gap-2">
          <button
            type="button"
            :class="['btn-tool', isFlagged ? 'btn-flag-active' : '']"
            :title="isFlagged ? 'Quitar resaltado' : 'Resaltar pregunta (R)'"
            @click="emit('toggle-flag')"
          >
            <Flag class="h-4 w-4" :class="isFlagged ? 'fill-current' : ''" />
            <span class="hidden md:inline">{{ isFlagged ? 'Resaltada' : 'Resaltar' }}</span>
          </button>
          <button
            type="button"
            class="btn-tool"
            :title="darkMode ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro'"
            @click="emit('toggle-theme')"
          >
            <Sun v-if="darkMode" class="h-4 w-4" />
            <Moon v-else class="h-4 w-4" />
            <span class="hidden md:inline">{{ darkMode ? 'Claro' : 'Oscuro' }}</span>
          </button>
          <div class="mx-1 hidden h-6 w-px bg-slate-200 dark:bg-slate-700 sm:block"></div>
          <button type="button" class="btn-tool" :disabled="!canPrev" @click="emit('prev')">
            <ChevronLeft class="h-4 w-4" />
            <span>Anterior</span>
          </button>
          <button type="button" class="btn-tool btn-primary" :disabled="!canNext" @click="emit('next')">
            <span>Siguiente</span>
            <ChevronRight class="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  </header>
</template>

<style scoped>
@reference "../../style.css";
.btn-tool {
  @apply inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-45 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700;
}
.btn-primary {
  @apply border-brand-700 bg-brand-700 text-on-primary hover:bg-brand-800 dark:border-brand-600 dark:bg-brand-600 dark:hover:bg-brand-500 light:border-brand-navy light:bg-brand-navy light:hover:bg-[#152A54];
}
.btn-danger {
  @apply border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-300 dark:hover:bg-rose-950/70;
}
.btn-flag-active {
  @apply border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-700 dark:bg-amber-950/40 dark:text-amber-300;
}
</style>
