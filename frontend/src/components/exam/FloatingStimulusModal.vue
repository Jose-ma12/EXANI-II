<script setup lang="ts">
import { optionLetter } from '../../utils/optionLetter'
import { X } from '@lucide/vue'
import MathText from '../common/MathText.vue'
import type { AnswerOptionId, AttemptQuestion } from '../../types/exam'

defineProps<{
  open: boolean
  question: AttemptQuestion
  selected: AnswerOptionId | null
  allowSelect: boolean
  mode: 'stimulus' | 'options' | 'both'
}>()

const emit = defineEmits<{
  (e: 'close'): void
  (e: 'select', option: AnswerOptionId): void
}>()
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6" @click.self="emit('close')">
    <div class="flex max-h-[92vh] w-full max-w-5xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
      <div class="flex items-center justify-between gap-4 border-b border-slate-200 px-5 py-4 dark:border-slate-700">
        <div>
          <p class="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">Vista ampliada</p>
          <h3 class="text-lg font-semibold text-slate-900 dark:text-slate-100">{{ question.subject }} · {{ question.topic }}</h3>
        </div>
        <button type="button" class="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" @click="emit('close')" aria-label="Cerrar">
          <X class="h-5 w-5" />
        </button>
      </div>

      <div class="min-h-0 overflow-auto px-5 py-5">
        <div v-if="mode !== 'options' && question.passageText" class="mb-6 rounded-xl border border-brand-200 bg-brand-50/60 p-5 dark:border-brand-900/70 dark:bg-brand-950/20">
          <p class="mb-2 text-sm font-semibold text-brand-800 dark:text-brand-300">Lectura{{ question.passageTitle ? `: ${question.passageTitle}` : '' }}</p>
          <MathText :text="question.passageText" class="text-[16px] text-slate-800 dark:text-slate-100" />
        </div>

        <div v-if="mode !== 'options'" class="mb-6">
          <p class="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Enunciado</p>
          <MathText :text="question.prompt" class="text-[16px] text-slate-900 dark:text-slate-100" />
          <div v-if="question.imageUrl" class="mt-4 overflow-hidden rounded-lg border border-slate-200 dark:border-slate-700">
            <img :src="question.imageUrl" alt="Imagen de apoyo de la pregunta" class="max-h-[60vh] w-full object-contain bg-white" />
          </div>
        </div>

        <div v-if="mode !== 'stimulus'" class="space-y-3">
          <p class="mb-2 text-sm font-semibold text-slate-700 dark:text-slate-300">Opciones</p>
          <button
            v-for="opt in question.options"
            :key="opt.id"
            type="button"
            class="flex w-full gap-3 rounded-xl border p-4 text-left transition"
            :class="selected === opt.id
              ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600 dark:border-brand-500 dark:bg-brand-950/30'
              : 'border-slate-200 hover:bg-slate-50 dark:border-slate-700 dark:hover:bg-slate-800/70'"
            @click="allowSelect ? emit('select', opt.id) : undefined"
          >
            <span class="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sm font-bold"
              :class="selected === opt.id ? 'bg-brand-700 text-on-primary dark:bg-brand-600' : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200'">
              {{ optionLetter(question, opt.id) }}
            </span>
            <MathText :text="opt.text" class="pt-0.5 text-[16px] text-slate-800 dark:text-slate-100" />
          </button>
          <p v-if="!allowSelect" class="text-xs text-slate-500 dark:text-slate-400">Vista de solo lectura.</p>
        </div>
      </div>
    </div>
  </div>
</template>
