<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from '@lucide/vue'

const props = defineProps<{
  total: number
  currentIndex: number
  answers: Record<string, string | null>
  flagged: Record<string, boolean>
  questionIds: string[]
}>()

const emit = defineEmits<{
  (e: 'go', index: number): void
}>()

const pageSize = 10
const page = ref(0)

const totalPages = computed(() => Math.max(1, Math.ceil(props.total / pageSize)))

watch(
  () => props.currentIndex,
  (idx) => {
    page.value = Math.floor(idx / pageSize)
  },
  { immediate: true },
)

const visibleIndices = computed(() => {
  const start = page.value * pageSize
  const end = Math.min(props.total, start + pageSize)
  return Array.from({ length: end - start }, (_, i) => start + i)
})

function statusClass(index: number) {
  const qid = props.questionIds[index]
  const isCurrent = index === props.currentIndex
  const isFlagged = qid ? !!props.flagged[qid] : false
  const isAnswered = qid ? props.answers[qid] !== null && props.answers[qid] !== undefined : false

  if (isCurrent) return 'bg-brand-700 text-on-primary border-brand-700 ring-2 ring-brand-200 dark:ring-brand-900 light:bg-brand-bright! light:text-brand-navy light:border-brand-antique! light:ring-brand-antique'
  if (isFlagged) return 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-600'
  if (isAnswered) return 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800 light:bg-brand-navy light:text-brand-ivory light:border-brand-navy'
  return 'bg-white text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-600 light:bg-[#FFFFFF] light:text-brand-navy light:border-[#CCB27F]'
}

function goPrevPage() {
  page.value = Math.max(0, page.value - 1)
}
function goNextPage() {
  page.value = Math.min(totalPages.value - 1, page.value + 1)
}
</script>

<template>
  <div class="border-b border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-900/60">
    <div class="mx-auto flex max-w-[1800px] flex-wrap items-center gap-2 px-3 py-3 lg:px-5">
      <div class="mr-2 flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
        <span class="font-medium text-slate-700 dark:text-slate-200">Preguntas</span>
        <span class="hidden items-center gap-1 sm:inline-flex"><span class="h-2.5 w-2.5 rounded-full bg-emerald-400 light:bg-brand-navy"></span>Contestada</span>
        <span class="hidden items-center gap-1 sm:inline-flex"><span class="h-2.5 w-2.5 rounded-full bg-amber-400"></span>Resaltada</span>
        <span class="hidden items-center gap-1 sm:inline-flex"><span class="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600 light:bg-[#FFFFFF] light:ring-1 light:ring-[#CCB27F]"></span>Pendiente</span>
      </div>

      <div class="ml-auto flex w-full items-center gap-1 overflow-x-auto pb-1 sm:w-auto sm:pb-0">
        <button type="button" class="nav-btn" :disabled="page === 0" aria-label="Primera página" @click="page = 0; emit('go', 0)">
          <ChevronsLeft class="h-4 w-4" />
        </button>
        <button type="button" class="nav-btn" :disabled="page === 0" aria-label="Página anterior" @click="goPrevPage">
          <ChevronLeft class="h-4 w-4" />
        </button>

        <button
          v-for="idx in visibleIndices"
          :key="idx"
          type="button"
          :class="['h-9 min-w-9 rounded-md border px-2 text-sm font-semibold transition', statusClass(idx)]"
          :aria-label="`Ir a pregunta ${idx + 1}`"
          :aria-current="idx === currentIndex ? 'true' : undefined"
          @click="emit('go', idx)"
        >
          {{ idx + 1 }}
        </button>

        <button type="button" class="nav-btn" :disabled="page >= totalPages - 1" aria-label="Página siguiente" @click="goNextPage">
          <ChevronRight class="h-4 w-4" />
        </button>
        <button type="button" class="nav-btn" :disabled="page >= totalPages - 1" aria-label="Última página" @click="page = totalPages - 1; emit('go', (totalPages - 1) * pageSize)">
          <ChevronsRight class="h-4 w-4" />
        </button>
      </div>

      <div class="w-full text-right text-xs text-slate-500 dark:text-slate-400 sm:w-auto">
        Página {{ page + 1 }} / {{ totalPages }}
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference "../../style.css";
.nav-btn {
  @apply inline-flex h-9 w-9 items-center justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700;
}
</style>
