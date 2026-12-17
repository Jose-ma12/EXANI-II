<script setup lang="ts">
defineProps<{ eyebrow: string; title: string; subtitle: string }>()
</script>

<template>
  <main class="mx-auto flex min-h-[calc(100vh-140px)] max-w-5xl items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
    <!-- Una sola tarjeta: el logotipo jaguar es el fondo de todo el rectángulo -->
    <div class="auth-card shadow-sm">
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
  max-width: 960px;
  min-height: 540px;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 2rem;
  border-radius: 1.25rem;
  /* The white base only shows behind the transparent areas of the PNG */
  background-color: #ffffff;
  background-image:
    linear-gradient(rgba(255, 255, 255, 0.3), rgba(255, 255, 255, 0.3)),
    url('/jaguar-bg.png');
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
}
:where(.dark) .auth-card {
  background-image:
    linear-gradient(rgba(8, 14, 24, 0.35), rgba(8, 14, 24, 0.35)),
    url('/jaguar-bg.png');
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
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
}
.auth-form :deep(input) {
  background-color: rgba(255, 255, 255, 0.85);
}
:where(.dark) .auth-form {
  border-color: rgba(255, 255, 255, 0.16);
  background: rgba(8, 14, 24, 0.5);
}
:where(.dark) .auth-form :deep(input) {
  background-color: rgba(8, 14, 24, 0.78);
}
@media (max-width: 640px) {
  .auth-card {
    min-height: 500px;
    padding: 1rem;
  }
  .auth-form { padding: 1.5rem 1.25rem; }
}
</style>
