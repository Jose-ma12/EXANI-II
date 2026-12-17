<script setup lang="ts">
defineProps<{ eyebrow: string; title: string; subtitle: string }>()
</script>

<template>
  <main class="mx-auto flex min-h-[calc(100vh-140px)] max-w-5xl items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
    <div class="auth-card shadow-sm">
      <!-- El logotipo cubre toda la tarjeta; el formulario flota encima -->
      <img src="/jaguar-bg.png" alt="" aria-hidden="true" class="auth-bg-image" />

      <!-- Translucent layer so the form stays legible without hiding the jaguar -->
      <section class="auth-form">
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">{{ eyebrow }}</p>
        <h1 class="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">{{ title }}</h1>
        <p class="mt-1 text-sm text-slate-700 dark:text-slate-300">{{ subtitle }}</p>
        <div class="mt-6">
          <slot />
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
.auth-card {
  position: relative;
  width: 100%;
  /* The logo is 1334x1059; matching that shape lets cover fill the card without cutting "Project Yucatán" */
  max-width: 880px;
  aspect-ratio: 1334 / 1059;
  min-height: 580px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  border-radius: 1.25rem;
  /* Only shows behind the transparent areas of the PNG */
  background-color: #ffffff;
}
.auth-bg-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
  opacity: 1;
  pointer-events: none;
  user-select: none;
  z-index: 0;
}
.auth-form {
  position: relative;
  z-index: 1;
  width: 100%;
  max-width: 420px;
  margin: 0 auto;
  padding: 2rem;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.72);
  backdrop-filter: blur(2px);
  -webkit-backdrop-filter: blur(2px);
}
.auth-form :deep(input) {
  background-color: rgba(255, 255, 255, 0.85);
}
:where(.dark) .auth-form {
  border-color: rgba(255, 255, 255, 0.14);
  background: rgba(11, 18, 32, 0.58);
}
:where(.dark) .auth-form :deep(input) {
  background-color: rgba(11, 18, 32, 0.78);
}
@media (max-width: 640px) {
  .auth-card {
    aspect-ratio: auto;
    min-height: 520px;
    padding: 1.25rem;
  }
  /* A tall, narrow card would crop the name off with cover, so keep the logo whole */
  .auth-bg-image { object-fit: contain; }
  .auth-form { padding: 1.5rem; }
}
</style>
