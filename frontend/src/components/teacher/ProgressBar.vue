<script setup lang="ts">
import { computed } from 'vue'
import { fmtPercent, scoreTone } from '../../utils/format'

const props = defineProps<{ label: string; percent: number | null; detail?: string }>()
const width = computed(() => `${Math.max(0, Math.min(100, props.percent ?? 0))}%`)
</script>

<template>
  <div>
    <div class="flex items-baseline justify-between gap-3 text-sm">
      <span class="min-w-0 truncate text-slate-700 dark:text-slate-200">{{ label }}</span>
      <span class="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-slate-100">{{ fmtPercent(percent) }}</span>
    </div>
    <div class="mt-1.5 h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800 light:bg-brand-ivory light:ring-1 light:ring-[#CCB27F]/70 light:ring-inset" role="progressbar" :aria-valuenow="percent ?? 0" aria-valuemin="0" aria-valuemax="100" :aria-label="label">
      <div class="h-full rounded-full transition-all" :class="scoreTone(percent)" :style="{ width }" />
    </div>
    <p v-if="detail" class="mt-1 text-[11px] text-slate-500 dark:text-slate-400">{{ detail }}</p>
  </div>
</template>
