<script setup lang="ts">
import { optionLetter } from '../../utils/optionLetter'
import { computed, ref } from 'vue'
import { X } from '@lucide/vue'
import MathText from '../common/MathText.vue'
import { fmtDate, fmtPercent, MODE_LABELS } from '../../utils/format'

const props = defineProps<{ studentName: string; attempt: any; report: any }>()
const emit = defineEmits<{ close: [] }>()

const onlyWrong = ref(false)
// Each question keeps its number in the whole attempt when the list is filtered
const questions = computed(() => (props.report?.questions ?? [])
  .map((q: any, i: number) => ({ ...q, number: i + 1 }))
  .filter((q: { isCorrect: boolean }) => !onlyWrong.value || !q.isCorrect))
const evaluablePercent = computed(() => props.report?.totalEvaluable ? (props.report.totalCorrect / props.report.totalEvaluable) * 100 : null)
</script>

<template>
  <div class="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-950/60 p-3 sm:p-6" role="dialog" aria-modal="true" aria-label="Revisión del intento" @click.self="emit('close')">
    <div class="w-full max-w-3xl rounded-2xl border border-slate-200 bg-white shadow-xl dark:border-slate-800 dark:bg-slate-900">
      <header class="flex items-start justify-between gap-4 border-b border-slate-100 p-5 dark:border-slate-800">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Revisión de intento</p>
          <h3 class="mt-1 text-lg font-bold text-slate-900 dark:text-slate-100">{{ studentName }}</h3>
          <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            {{ MODE_LABELS[attempt.mode] || attempt.mode }} · {{ fmtDate(attempt.submittedAt, true) }} ·
            {{ report.totalCorrect }}/{{ report.totalEvaluable }} evaluables ({{ fmtPercent(evaluablePercent) }})
            <template v-if="report.englishDiagnostic"> · Inglés {{ report.englishDiagnostic.correct }}/{{ report.englishDiagnostic.total }}</template>
          </p>
        </div>
        <button type="button" class="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800" aria-label="Cerrar" @click="emit('close')"><X class="h-4 w-4" /></button>
      </header>

      <div class="flex items-center justify-between gap-3 px-5 pt-4 text-sm">
        <label class="inline-flex items-center gap-2 text-slate-700 dark:text-slate-200"><input v-model="onlyWrong" type="checkbox" class="accent-brand-700" /> Solo incorrectas o sin responder</label>
        <span class="text-xs text-slate-500">{{ questions.length }} reactivos</span>
      </div>

      <ol class="space-y-4 p-5">
        <li v-for="q in questions" :key="q.question.id" class="rounded-xl border p-4" :class="q.isCorrect ? 'border-emerald-200 dark:border-emerald-900/60' : 'border-amber-200 dark:border-amber-900/60'">
          <div class="mb-2 flex flex-wrap items-center gap-2 text-xs">
            <span class="font-semibold text-slate-500">#{{ q.number }}</span>
            <span class="rounded-md bg-slate-100 px-2 py-0.5 text-slate-700 dark:bg-slate-800 dark:text-slate-300">{{ q.question.areaName }} · {{ q.question.topic }}</span>
            <span class="rounded-md px-2 py-0.5 font-medium" :class="q.isCorrect ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300'">
              {{ q.isCorrect ? 'Correcta' : q.selected ? 'Incorrecta' : 'Sin responder' }}
            </span>
          </div>
          <details v-if="q.question.passageText" class="mb-2 rounded-lg border border-brand-200 bg-brand-50/60 px-3 py-2 dark:border-brand-900/70 dark:bg-brand-950/20">
            <summary class="cursor-pointer text-xs font-semibold text-brand-800 dark:text-brand-300">Lectura{{ q.question.passageTitle ? `: ${q.question.passageTitle}` : '' }}</summary>
            <MathText :text="q.question.passageText" class="mt-2 text-sm text-slate-800 dark:text-slate-200" />
          </details>
          <p v-else-if="q.question.passageTitle" class="mb-1 text-xs text-slate-500">Lectura: {{ q.question.passageTitle }}</p>
          <MathText :text="q.question.prompt" class="text-sm text-slate-900 dark:text-slate-100" />
          <div v-if="q.question.imageUrl" class="mt-3 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
            <img :src="q.question.imageUrl" alt="Imagen de apoyo de la pregunta" class="max-h-80 w-full object-contain bg-white" />
          </div>
          <ul class="mt-3 space-y-1.5 text-sm">
            <li v-for="o in q.question.options" :key="o.id" class="flex gap-2 rounded-lg px-2 py-1"
              :class="o.id === q.correctOption ? 'bg-emerald-50 dark:bg-emerald-950/30' : o.id === q.selected ? 'bg-amber-50 dark:bg-amber-950/30' : ''">
              <span class="font-semibold">{{ optionLetter(q.question, o.id) }})</span>
              <MathText :text="o.text" class="min-w-0 flex-1" />
              <span v-if="o.id === q.correctOption" class="shrink-0 text-xs font-semibold text-emerald-700 dark:text-emerald-300">Correcta</span>
              <span v-else-if="o.id === q.selected" class="shrink-0 text-xs font-semibold text-amber-700 dark:text-amber-300">Elegida</span>
            </li>
          </ul>
          <div class="mt-3 rounded-lg bg-slate-50 p-3 text-xs text-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
            <MathText :text="q.explanations[q.correctOption]" />
            <MathText v-if="q.selected && q.selected !== q.correctOption" :text="q.explanations[q.selected]" class="mt-2 border-t border-slate-200 pt-2 dark:border-slate-700" />
          </div>
        </li>
      </ol>
    </div>
  </div>
</template>
