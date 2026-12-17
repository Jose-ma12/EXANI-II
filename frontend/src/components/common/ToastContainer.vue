<script setup lang="ts">
import { useToastStore } from '../../stores/toastStore'
const toast = useToastStore()
</script>

<template>
  <div class="pointer-events-none fixed right-4 top-4 z-[100] flex w-[min(92vw,360px)] flex-col gap-2">
    <div
      v-for="t in toast.items"
      :key="t.id"
      class="pointer-events-auto rounded-xl border px-4 py-3 text-sm shadow-lg"
      :class="t.kind === 'success'
        ? 'border-emerald-200 bg-emerald-50 text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200'
        : t.kind === 'error'
          ? 'border-rose-200 bg-rose-50 text-rose-900 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200'
          : 'border-slate-200 bg-white text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100'"
    >
      <div class="flex items-start justify-between gap-3">
        <p>{{ t.message }}</p>
        <button class="text-xs opacity-70 hover:opacity-100" @click="toast.remove(t.id)">Cerrar</button>
      </div>
    </div>
  </div>
</template>