<script setup lang="ts">
import { Maximize2, BookOpen } from '@lucide/vue'
import MathText from '../common/MathText.vue'
import type { AttemptQuestion } from '../../types/exam'

defineProps<{
  question: AttemptQuestion
  index: number
  total: number
}>()

const emit = defineEmits<{
  (e: 'open-floating'): void
}>()
</script>

<template>
  <section class="flex h-full min-h-0 flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
    <div class="flex items-center justify-between gap-3 border-b border-slate-200 px-3 py-1.5 sm:items-start sm:px-4 sm:py-3 dark:border-slate-800">
      <div class="min-w-0">
        <p class="truncate text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          Pregunta {{ index + 1 }} de {{ total }}<span class="normal-case tracking-normal sm:hidden"> · {{ question.subject }}</span>
        </p>
        <h2 class="mt-1 hidden text-base font-semibold text-slate-900 sm:block dark:text-slate-100">
          {{ question.subject }}
          <span class="hidden font-normal text-slate-500 sm:inline dark:text-slate-400">· {{ question.topic }}</span>
        </h2>
      </div>
      <button
        type="button"
        class="inline-flex shrink-0 items-center gap-2 rounded-lg border border-slate-200 px-2.5 py-1.5 text-sm font-medium sm:px-3 sm:py-2 text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
        @click="emit('open-floating')"
      >
        <Maximize2 class="h-4 w-4" />
        <span class="hidden sm:inline">Ver ventana flotante</span>
        <span class="sm:hidden">Ampliar</span>
      </button>
    </div>

    <div class="min-h-0 flex-1 overflow-auto px-3 py-3 sm:px-4 sm:py-4">
      <div v-if="question.passageText" class="mb-4 rounded-lg border border-brand-200 bg-brand-50/60 p-3 sm:mb-5 sm:p-4 dark:border-brand-900/70 dark:bg-brand-950/20">
        <div class="mb-1.5 flex items-center gap-2 text-sm font-semibold text-brand-800 sm:mb-2 dark:text-brand-300">
          <BookOpen class="h-4 w-4 shrink-0" />
          <span class="truncate sm:whitespace-normal">Lectura{{ question.passageTitle ? `: ${question.passageTitle}` : '' }}</span>
        </div>
        <MathText :text="question.passageText" class="text-[15px] text-slate-800 dark:text-slate-200" />
      </div>

      <div class="space-y-4">
        <div>
          <p class="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Enunciado</p>
          <MathText :text="question.prompt" class="text-[15px] text-slate-900 dark:text-slate-100" />
        </div>

        <div v-if="question.imageUrl" class="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
          <img :src="question.imageUrl" alt="Imagen de apoyo de la pregunta" class="max-h-96 w-full object-contain bg-white" />
        </div>
      </div>
    </div>
  </section>
</template>
