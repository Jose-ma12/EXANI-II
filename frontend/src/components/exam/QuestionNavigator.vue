<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from '@lucide/vue'

const props = defineProps<{
  total: number
  currentIndex: number
  answers: Record<string, string | null>
  flagged: Record<string, boolean>
  questionIds: string[]
  // Area of each question, in exam order (the questions of an area are consecutive)
  questionAreas: { areaId: string; areaName: string }[]
}>()

const emit = defineEmits<{
  (e: 'go', index: number): void
}>()

const pageSize = 10

/** Consecutive runs of questions of the same area; the numbers shown stay global. */
const groups = computed(() => {
  const out: { areaId: string; name: string; start: number; end: number }[] = []
  props.questionAreas.forEach((q, i) => {
    const last = out.at(-1)
    if (last && last.areaId === q.areaId) last.end = i + 1
    else out.push({ areaId: q.areaId, name: q.areaName, start: i, end: i + 1 })
  })
  return out.length ? out : [{ areaId: '', name: 'Preguntas', start: 0, end: props.total }]
})
const groupOf = (index: number) => Math.max(0, groups.value.findIndex((g) => index >= g.start && index < g.end))

const isAnswered = (index: number) => {
  const qid = props.questionIds[index]
  return qid ? props.answers[qid] !== null && props.answers[qid] !== undefined : false
}
const answeredIn = (g: { start: number; end: number }) => {
  let n = 0
  for (let i = g.start; i < g.end; i++) if (isAnswered(i)) n++
  return n
}

// The area and page follow the current question; the page buttons browse without moving it
const groupIndex = ref(0)
const page = ref(0)
watch(
  () => props.currentIndex,
  (idx) => {
    groupIndex.value = groupOf(idx)
    page.value = Math.floor((idx - groups.value[groupIndex.value]!.start) / pageSize)
  },
  { immediate: true },
)

const group = computed(() => groups.value[groupIndex.value] ?? groups.value[0]!)
const totalPages = computed(() => Math.max(1, Math.ceil((group.value.end - group.value.start) / pageSize)))
const visibleIndices = computed(() => {
  const start = group.value.start + page.value * pageSize
  const end = Math.min(group.value.end, start + pageSize)
  return Array.from({ length: Math.max(0, end - start) }, (_, i) => start + i)
})

/** Choosing an area goes to its first question. */
function selectArea(i: number) {
  const g = groups.value[i]
  if (g) emit('go', g.start)
}

function statusClass(index: number) {
  const qid = props.questionIds[index]
  const isCurrent = index === props.currentIndex
  const isFlagged = qid ? !!props.flagged[qid] : false

  if (isCurrent) return 'bg-brand-700 text-on-primary border-brand-700 ring-2 ring-brand-200 dark:ring-brand-900 light:bg-brand-bright! light:text-brand-navy light:border-brand-antique! light:ring-brand-antique'
  if (isFlagged) return 'bg-amber-100 text-amber-900 border-amber-400 dark:bg-amber-900/40 dark:text-amber-200 dark:border-amber-600'
  if (isAnswered(index)) return 'bg-emerald-50 text-emerald-800 border-emerald-300 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800 light:bg-brand-navy light:text-brand-ivory light:border-brand-navy'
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
    <div class="mx-auto flex max-w-[1800px] flex-col gap-2 px-3 py-2 lg:px-5 lg:py-3">
      <!-- Areas: tabs from 640 px, a selector below -->
      <div v-if="groups.length > 1" class="hidden flex-wrap gap-1.5 sm:flex" role="group" aria-label="Áreas del examen">
        <button
          v-for="(g, i) in groups"
          :key="g.areaId"
          type="button"
          class="rounded-lg border px-3 py-1.5 text-xs font-medium transition"
          :class="i === groupIndex ? 'border-brand-600 bg-brand-50 text-brand-800 dark:border-brand-500 dark:bg-brand-950/40 dark:text-brand-200' : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700'"
          :aria-pressed="i === groupIndex"
          @click="selectArea(i)"
        >
          {{ g.name }} <span class="tabular-nums opacity-75">{{ answeredIn(g) }}/{{ g.end - g.start }}</span>
        </button>
      </div>
      <label v-if="groups.length > 1" class="sm:hidden">
        <span class="sr-only">Área del examen</span>
        <select class="w-full rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm text-slate-800 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100" :value="groupIndex" @change="selectArea(Number(($event.target as HTMLSelectElement).value))">
          <option v-for="(g, i) in groups" :key="g.areaId" :value="i">{{ g.name }} · {{ answeredIn(g) }}/{{ g.end - g.start }} contestadas</option>
        </select>
      </label>

      <div class="flex flex-wrap items-center gap-2">
        <div class="mr-2 hidden items-center gap-3 text-xs text-slate-500 sm:flex dark:text-slate-400">
          <span class="font-medium text-slate-700 dark:text-slate-200">Preguntas</span>
          <span class="inline-flex items-center gap-1"><span class="h-2.5 w-2.5 rounded-full bg-emerald-400 light:bg-brand-navy"></span>Contestada</span>
          <span class="inline-flex items-center gap-1"><span class="h-2.5 w-2.5 rounded-full bg-amber-400"></span>Resaltada</span>
          <span class="inline-flex items-center gap-1"><span class="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-slate-600 light:bg-[#FFFFFF] light:ring-1 light:ring-[#CCB27F]"></span>Pendiente</span>
        </div>

        <!-- Page buttons stay outside the scrolling strip, so next and last are always visible (320-390 px) -->
        <div class="flex min-w-0 flex-1 items-center gap-1 sm:ml-auto sm:flex-none">
          <button type="button" class="nav-btn" :disabled="page === 0" aria-label="Primera página del área" @click="page = 0">
            <ChevronsLeft class="h-4 w-4" />
          </button>
          <button type="button" class="nav-btn" :disabled="page === 0" aria-label="Página anterior" @click="goPrevPage">
            <ChevronLeft class="h-4 w-4" />
          </button>

          <div class="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto" data-testid="question-strip">
            <button
              v-for="idx in visibleIndices"
              :key="idx"
              type="button"
              :class="['h-8 min-w-8 shrink-0 rounded-md border px-2 text-sm font-semibold transition sm:h-9 sm:min-w-9', statusClass(idx)]"
              :aria-label="`Ir a pregunta ${idx + 1}`"
              :aria-current="idx === currentIndex ? 'true' : undefined"
              @click="emit('go', idx)"
            >
              {{ idx + 1 }}
            </button>
          </div>

          <button type="button" class="nav-btn" :disabled="page >= totalPages - 1" aria-label="Página siguiente" @click="goNextPage">
            <ChevronRight class="h-4 w-4" />
          </button>
          <button type="button" class="nav-btn" :disabled="page >= totalPages - 1" aria-label="Última página del área" @click="page = totalPages - 1">
            <ChevronsRight class="h-4 w-4" />
          </button>
        </div>

        <div class="shrink-0 text-right text-xs text-slate-500 dark:text-slate-400" :aria-label="`Página ${page + 1} de ${totalPages}`">
          <span class="hidden sm:inline">Página {{ page + 1 }} / {{ totalPages }}</span><span class="sm:hidden" aria-hidden="true">{{ page + 1 }}/{{ totalPages }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference "../../style.css";
.nav-btn {
  @apply inline-flex h-8 w-8 shrink-0 items-center sm:h-9 sm:w-9 justify-center rounded-md border border-slate-300 bg-white text-slate-600 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700;
}
</style>
