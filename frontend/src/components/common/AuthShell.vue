<script setup lang="ts">
import { BarChart3, Clock3, GraduationCap, ListChecks } from '@lucide/vue'

defineProps<{ eyebrow: string; title: string; subtitle: string }>()

const highlights = [
  { icon: ListChecks, title: '138 evaluables + 30 de inglés', text: 'Áreas transversales, módulos disciplinares e inglés diagnóstico.' },
  { icon: Clock3, title: '270 minutos', text: 'Duración oficial sin receso, con cierre automático.' },
  { icon: BarChart3, title: 'Historial y reportes', text: 'Resultados por área y subárea, y reintento de incorrectas.' },
]
</script>

<template>
  <main class="mx-auto flex min-h-[calc(100vh-140px)] max-w-5xl items-center justify-center px-4 py-8 sm:px-6 sm:py-12">
    <!-- Un solo rectángulo: el logotipo jaguar es el fondo continuo de ambas columnas -->
    <div class="auth-split border border-slate-200 shadow-sm dark:border-slate-800">
      <!-- Panel de marca -->
      <aside class="brand-panel flex flex-col justify-between gap-10 p-10 text-slate-900 dark:text-white">
        <div>
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700/10 text-teal-800 ring-1 ring-teal-700/25 dark:bg-white/15 dark:text-white dark:ring-white/25">
              <GraduationCap class="h-5 w-5" />
            </div>
            <div class="leading-tight">
              <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal-800 dark:text-teal-100">Práctica EXANI-II</p>
              <p class="font-bold">Simulador</p>
            </div>
          </div>
          <h2 class="mt-10 text-2xl font-bold leading-snug">Practica con la estructura y el tiempo del examen real.</h2>
          <p class="mt-3 text-sm text-slate-800 dark:text-teal-50/90">Plataforma independiente de práctica. Tu progreso se guarda en tu cuenta.</p>
        </div>
        <ul class="space-y-5">
          <li v-for="h in highlights" :key="h.title" class="flex gap-3">
            <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-teal-700/10 text-teal-800 ring-1 ring-teal-700/20 dark:bg-white/10 dark:text-white dark:ring-white/20">
              <component :is="h.icon" class="h-4 w-4" />
            </div>
            <div>
              <p class="text-sm font-semibold">{{ h.title }}</p>
              <p class="text-xs text-slate-700 dark:text-teal-50/80">{{ h.text }}</p>
            </div>
          </li>
        </ul>
        <p class="text-[11px] text-slate-600 dark:text-teal-100/70">No afiliado, avalado ni vinculado al Ceneval.</p>
      </aside>

      <!-- Formulario -->
      <section class="auth-card">
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">{{ eyebrow }}</p>
        <h1 class="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">{{ title }}</h1>
        <p class="mt-1 text-sm text-slate-800 dark:text-slate-200">{{ subtitle }}</p>
        <div class="mt-6">
          <slot />
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
.auth-split {
  position: relative;
  display: grid;
  grid-template-columns: 1fr 1fr;
  width: 100%;
  max-width: 960px;
  min-height: 520px;
  border-radius: 16px;
  overflow: hidden;
  background: #ffffff;
}
/* Jaguar layer, shared by both columns */
.auth-split::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background-image: url('/jaguar-bg.png');
  background-size: contain;
  background-position: center;
  background-repeat: no-repeat;
  opacity: 0.85;
}
/* Veil over the jaguar so the text stays legible */
.auth-split::after {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background: rgba(255, 255, 255, 0.48);
}
:where(.dark) .auth-split {
  /* Dark base under the PNG, so the veil does not wash it out to gray */
  background: linear-gradient(135deg, #062b2a 0%, #0b1626 58%, #070f1b 100%);
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.85);
}
:where(.dark) .auth-split::before { opacity: 0.72; }
:where(.dark) .auth-split::after { background: rgba(7, 15, 27, 0.28); }

/* Both columns stay transparent over the shared background */
.brand-panel,
.auth-card {
  position: relative;
  z-index: 1;
  background: transparent;
}
.auth-card { padding: 2.5rem; }

.auth-split :deep(input) {
  background-color: rgba(255, 255, 255, 0.9);
}
:where(.dark) .auth-split :deep(input) {
  background-color: rgba(11, 18, 32, 0.82);
}
/* The shadow is for text over the image; inputs and buttons already have their own backgrounds */
:where(.dark) .auth-split :deep(input),
:where(.dark) .auth-split :deep(button) {
  text-shadow: none;
}
/* Mobile: one column, form first and a compact brand panel below it */
@media (max-width: 768px) {
  .auth-split {
    grid-template-columns: 1fr;
    min-height: 0;
  }
  .auth-card {
    order: -1;
    padding: 1.5rem 1.25rem;
  }
  .brand-panel {
    gap: 1.5rem;
    padding: 1.5rem 1.25rem;
  }
  .brand-panel h2 { margin-top: 1.25rem; font-size: 1.25rem; }
}
</style>
