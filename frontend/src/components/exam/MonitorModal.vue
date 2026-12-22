<script setup lang="ts">
import { computed } from 'vue'
import { X, Flag, CheckCircle2, CircleDashed, AlertTriangle } from '@lucide/vue'
import type { AttemptQuestion } from '../../types/exam'

const props = defineProps<{
  open: boolean
  questions: AttemptQuestion[]
  answers: Record<string, string | null>
  flagged: Record<string, boolean>
  currentIndex: number
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'go', index: number): void
}>()

const answered = computed(() => props.questions.filter((q) => props.answers[q.id]).length)
const unanswered = computed(() => props.questions.length - answered.value)
const flaggedCount = computed(() => props.questions.filter((q) => props.flagged[q.id]).length)

function status(index: number) {
  const q = props.questions[index]!
  return {
    answered: !!props.answers[q.id],
    flagged: !!props.flagged[q.id],
    current: index === props.currentIndex,
  }
}
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" @click.self="emit('close')">
    <div class="flex max-h-[90vh] w-full max-w-4xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
      <div class="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
        <div>
          <h3 class="text-lg font-semibold text-slate-900 dark:text-slate-100">Monitor de preguntas</h3>
          <p class="text-sm text-slate-500 dark:text-slate-400">Revisa tu avance y salta a cualquier reactivo.</p>
        </div>
        <button type="button" class="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" @click="emit('close')" aria-label="Cerrar">
          <X class="h-5 w-5" />
        </button>
      </div>

      <div class="grid grid-cols-1 gap-3 border-b border-slate-200 px-5 py-4 sm:grid-cols-3 dark:border-slate-700">
        <div class="rounded-lg bg-emerald-50 px-4 py-3 dark:bg-emerald-950/30">
          <div class="flex items-center gap-2 text-emerald-800 dark:text-emerald-300">
            <CheckCircle2 class="h-4 w-4" />
            <span class="text-sm font-medium">Contestadas</span>
          </div>
          <p class="mt-1 text-2xl font-bold text-emerald-900 dark:text-emerald-200">{{ answered }}</p>
        </div>
        <div class="rounded-lg bg-slate-100 px-4 py-3 dark:bg-slate-800">
          <div class="flex items-center gap-2 text-slate-700 dark:text-slate-300">
            <CircleDashed class="h-4 w-4" />
            <span class="text-sm font-medium">Pendientes</span>
          </div>
          <p class="mt-1 text-2xl font-bold text-slate-900 dark:text-slate-100">{{ unanswered }}</p>
        </div>
        <div class="rounded-lg bg-amber-50 px-4 py-3 dark:bg-amber-950/30">
          <div class="flex items-center gap-2 text-amber-800 dark:text-amber-300">
            <Flag class="h-4 w-4" />
            <span class="text-sm font-medium">Resaltadas</span>
          </div>
          <p class="mt-1 text-2xl font-bold text-amber-900 dark:text-amber-200">{{ flaggedCount }}</p>
        </div>
      </div>

      <div class="min-h-0 overflow-auto p-5">
        <div class="grid grid-cols-5 gap-2 sm:grid-cols-8 md:grid-cols-10">
          <button
            v-for="(q, i) in questions"
            :key="q.id"
            type="button"
            class="relative rounded-lg border px-2 py-2 text-sm font-semibold transition hover:brightness-95"
            :class="[
              status(i).current ? 'ring-2 ring-brand-500 ring-offset-1 dark:ring-offset-slate-900' : '',
              status(i).flagged
                ? 'border-amber-400 bg-amber-100 text-amber-900 dark:border-amber-700 dark:bg-amber-900/40 dark:text-amber-200'
                : status(i).answered
                  ? 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300'
                  : 'border-slate-300 bg-white text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200',
            ]"
            @click="emit('go', i); emit('close')"
          >
            {{ i + 1 }}
            <span v-if="status(i).flagged" class="absolute -right-1 -top-1 inline-flex h-4 w-4 items-center justify-center rounded-full bg-amber-500 text-white">
              <Flag class="h-2.5 w-2.5 fill-current" />
            </span>
          </button>
        </div>

        <div v-if="unanswered > 0" class="mt-5 flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
          <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
          <p>Aún tienes <strong>{{ unanswered }}</strong> pregunta{{ unanswered === 1 ? '' : 's' }} sin contestar. Puedes ir a cualquiera haciendo clic en su número.</p>
        </div>
      </div>
    </div>
  </div>
</template>
