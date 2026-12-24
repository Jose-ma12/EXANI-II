<script setup lang="ts">
import { optionLetter } from '../../utils/optionLetter'
import { Maximize2, Eraser } from '@lucide/vue'
import MathText from '../common/MathText.vue'
import type { AnswerOptionId, AttemptQuestion } from '../../types/exam'

defineProps<{
  question: AttemptQuestion
  selected: AnswerOptionId | null
  allowClear: boolean
}>()

const emit = defineEmits<{
  (e: 'select', option: AnswerOptionId): void
  (e: 'clear'): void
  (e: 'open-floating'): void
}>()
</script>

<template>
  <section class="flex h-full min-h-0 flex-col rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900">
    <div class="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-3 dark:border-slate-800">
      <div>
        <p class="text-sm font-semibold text-slate-900 dark:text-slate-100">Opciones de respuesta</p>
        <p class="mt-1 text-xs text-slate-500 dark:text-slate-400">Selecciona una sola opción (A, B o C).</p>
      </div>
      <div class="flex items-center gap-2">
        <button
          v-if="allowClear && selected"
          type="button"
          class="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          @click="emit('clear')"
          title="Limpiar selección"
        >
          <Eraser class="h-4 w-4" />
          <span class="hidden sm:inline">Limpiar</span>
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          @click="emit('open-floating')"
        >
          <Maximize2 class="h-4 w-4" />
          <span class="hidden sm:inline">Ver ventana flotante</span>
          <span class="sm:hidden">Ampliar</span>
        </button>
      </div>
    </div>

    <div class="min-h-0 flex-1 overflow-auto px-4 py-4">
      <div class="space-y-3" role="radiogroup" aria-label="Opciones de respuesta">
        <label
          v-for="opt in question.options"
          :key="opt.id"
          :class="[
            'flex cursor-pointer gap-3 rounded-xl border p-3 transition sm:p-4',
            selected === opt.id
              ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600 dark:border-brand-500 dark:bg-brand-950/30 dark:ring-brand-500 light:border-brand-navy! light:bg-brand-ivory light:ring-brand-navy!'
              : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:border-slate-600 dark:hover:bg-slate-800/70 light:bg-[#FFFFFF] light:hover:border-brand-antique light:hover:bg-brand-ivory/40',
          ]"
        >
          <input
            class="mt-1 h-4 w-4 shrink-0 border-slate-300 text-brand-700 focus:ring-brand-600 dark:border-slate-600 dark:bg-slate-800"
            type="radio"
            :name="`q-${question.id}`"
            :value="opt.id"
            :checked="selected === opt.id"
            @change="emit('select', opt.id)"
          />
          <div class="min-w-0 flex-1">
            <div class="flex items-start gap-2">
              <span
                :class="[
                  'inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-sm font-bold',
                  selected === opt.id
                    ? 'bg-brand-700 text-on-primary dark:bg-brand-600 light:text-brand-bright'
                    : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-200 light:text-brand-navy',
                ]"
              >
                {{ optionLetter(question, opt.id) }}
              </span>
              <MathText :text="opt.text" class="pt-0.5 text-[15px] text-slate-800 dark:text-slate-100" />
            </div>
          </div>
        </label>
      </div>

      <p class="mt-4 text-xs text-slate-500 dark:text-slate-400">
        Consejo: usa las teclas <kbd class="kbd">A</kbd>, <kbd class="kbd">B</kbd> o <kbd class="kbd">C</kbd> para responder más rápido.
      </p>
    </div>
  </section>
</template>

<style scoped>
@reference "../../style.css";
.kbd {
  @apply rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-200;
}
</style>
