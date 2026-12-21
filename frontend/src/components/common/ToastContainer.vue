<script setup lang="ts">
import { useToastStore } from '../../stores/toastStore'
const toast = useToastStore()
</script>

<template>
  <div class="toast-container pointer-events-none fixed bottom-4 left-4 right-4 z-[60] flex flex-col gap-2 sm:bottom-5 sm:left-auto sm:right-5 sm:w-[min(92vw,360px)]">
    <div
      v-for="t in toast.items"
      :key="t.id"
      role="status"
      class="pointer-events-auto max-w-sm rounded-xl border px-4 py-3 text-sm shadow-lg"
      :class="t.kind === 'success'
        ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-700 dark:bg-emerald-950 dark:text-emerald-100'
        : t.kind === 'error'
          ? 'border-rose-300 bg-rose-50 text-rose-950 dark:border-rose-700 dark:bg-rose-950 dark:text-rose-100'
          : 'border-slate-300 bg-white text-slate-900 dark:border-slate-600 dark:bg-slate-900 dark:text-slate-100'"
    >
      <div class="flex items-start justify-between gap-4">
        <p class="min-w-0 leading-snug">{{ t.message }}</p>
        <button
          type="button"
          class="shrink-0 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs font-semibold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          @click="toast.remove(t.id)"
        >Cerrar</button>
      </div>
    </div>
  </div>
</template>
