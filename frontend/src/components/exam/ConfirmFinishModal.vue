<script setup lang="ts">
import { AlertTriangle, X } from '@lucide/vue'

defineProps<{
  open: boolean
  unanswered: number
  total: number
  loading?: boolean
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'confirm'): void
}>()
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" @click.self="emit('close')">
    <div class="w-full max-w-lg rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900" role="dialog" aria-modal="true" aria-label="Confirmar término del intento">
      <div class="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
        <h3 class="text-lg font-semibold text-slate-900 dark:text-slate-100">Terminar intento</h3>
        <button type="button" class="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" @click="emit('close')" aria-label="Cerrar">
          <X class="h-5 w-5" />
        </button>
      </div>
      <div class="px-5 py-5">
        <div class="flex gap-3 rounded-xl border px-4 py-4" :class="unanswered > 0 ? 'border-amber-200 bg-amber-50 dark:border-amber-900/60 dark:bg-amber-950/20' : 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/60 dark:bg-emerald-950/20'">
          <AlertTriangle class="mt-0.5 h-5 w-5 shrink-0" :class="unanswered > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-emerald-700 dark:text-emerald-300'" />
          <div class="text-sm text-slate-800 dark:text-slate-200">
            <p v-if="unanswered > 0" class="font-medium">
              Te faltan <span class="font-bold">{{ unanswered }}</span> de {{ total }} pregunta{{ total === 1 ? '' : 's' }} por responder.
            </p>
            <p v-else class="font-medium">Has respondido las {{ total }} preguntas.</p>
            <p class="mt-2 text-slate-600 dark:text-slate-300">
              Si terminas ahora, se calificará tu intento con las respuestas registradas hasta este momento. Las preguntas sin contestar cuentan como incorrectas/no acertadas (sin penalización adicional).
            </p>
          </div>
        </div>
      </div>
      <div class="flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 px-5 py-4 dark:border-slate-700">
        <button type="button" class="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800" @click="emit('close')">
          Volver al examen
        </button>
        <button type="button" class="rounded-lg bg-rose-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-rose-800 disabled:opacity-60" :disabled="loading" @click="emit('confirm')">
          {{ loading ? 'Calificando…' : 'Sí, terminar intento' }}
        </button>
      </div>
    </div>
  </div>
</template>
