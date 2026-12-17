<script setup lang="ts">
import { RouterLink } from 'vue-router'
</script>
<template>
  <main class="mx-auto flex min-h-[calc(100vh-140px)] max-w-3xl items-center justify-center px-4 py-10">
    <div class="text-center">
      <p class="text-sm font-semibold text-teal-700 dark:text-teal-400">404</p>
      <h1 class="mt-2 text-3xl font-bold text-slate-900 dark:text-slate-100">Página no encontrada</h1>
      <p class="mt-2 text-slate-600 dark:text-slate-300">La ruta que abriste no existe.</p>
      <RouterLink to="/" class="mt-6 inline-flex rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white hover:bg-teal-800">Ir al inicio</RouterLink>
    </div>
  </main>
</template>