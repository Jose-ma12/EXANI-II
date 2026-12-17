<script setup lang="ts">
defineProps<{ eyebrow: string; title: string; subtitle: string }>()
</script>

<template>
  <main class="mx-auto flex min-h-[calc(100vh-140px)] max-w-5xl items-center px-4 py-8 sm:px-6 sm:py-12">
    <div class="grid w-full overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <!-- Panel de marca: solo el logotipo, sobre fondo claro sólido para conservar su contraste -->
      <aside class="brand-panel">
        <img src="/jaguar-bg.png" alt="Project Yucatán" class="brand-logo" />
      </aside>

      <!-- Formulario -->
      <section class="p-6 sm:p-10">
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">{{ eyebrow }}</p>
        <h1 class="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">{{ title }}</h1>
        <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">{{ subtitle }}</p>
        <div class="mt-7">
          <slot />
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
.brand-panel {
  display: flex;
  align-items: center;
  justify-content: center;
  background: #ffffff;
  border-bottom: 1px solid #e2e8f0;
}
.brand-logo {
  width: 100%;
  height: 100%;
  object-fit: contain;
  padding: 2rem;
  opacity: 1;
  user-select: none;
}
/* Stacked layout (below lg): compact logo above the form so the form stays on screen */
@media (max-width: 1023.98px) {
  .brand-logo {
    max-height: 180px;
    padding: 1.25rem 2rem;
  }
}
@media (min-width: 1024px) {
  .brand-panel {
    border-bottom: 0;
    border-right: 1px solid #e2e8f0;
  }
}
</style>
