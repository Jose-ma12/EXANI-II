<script setup lang="ts">
defineProps<{ eyebrow: string; title: string; subtitle: string }>()
</script>

<template>
  <main class="mx-auto flex min-h-[calc(100vh-140px)] max-w-5xl items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
    <!-- Una sola tarjeta: el logotipo jaguar es el fondo del propio formulario -->
    <section class="auth-card shadow-sm">
      <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">{{ eyebrow }}</p>
      <h1 class="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">{{ title }}</h1>
      <p class="mt-1 text-sm text-slate-800 dark:text-slate-200">{{ subtitle }}</p>
      <div class="mt-6">
        <slot />
      </div>
    </section>
  </main>
</template>

<style scoped>
.auth-card {
  position: relative;
  width: 100%;
  max-width: 480px;
  min-height: 460px;
  overflow: hidden;
  padding: 2rem;
  border: 1px solid rgba(15, 23, 42, 0.08);
  border-radius: 16px;
  /* The white base only shows behind the transparent areas of the PNG */
  background-color: #ffffff;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.42), rgba(255, 255, 255, 0.42)),
    url('/jaguar-bg.png');
  /* contain keeps the whole jaguar and "Project Yucatán" inside the card */
  background-size: contain;
  background-position: center;
  background-repeat: no-repeat;
}
.auth-card :deep(input) {
  background-color: rgba(255, 255, 255, 0.9);
}
:where(.dark) .auth-card {
  border-color: rgba(255, 255, 255, 0.16);
  background-image:
    linear-gradient(rgba(8, 14, 24, 0.52), rgba(8, 14, 24, 0.52)),
    url('/jaguar-bg.png');
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.85);
}
:where(.dark) .auth-card :deep(input) {
  background-color: rgba(11, 18, 32, 0.84);
}
/* The shadow is for text over the image; inputs and buttons already have their own backgrounds */
:where(.dark) .auth-card :deep(input),
:where(.dark) .auth-card :deep(button) {
  text-shadow: none;
}
@media (max-width: 640px) {
  .auth-card {
    min-height: 0;
    padding: 1.5rem 1.25rem;
  }
}
</style>
