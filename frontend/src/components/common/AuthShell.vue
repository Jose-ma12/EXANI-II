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
  <main class="mx-auto flex min-h-[calc(100vh-140px)] max-w-5xl items-center px-4 py-8 sm:px-6 sm:py-12">
    <div class="grid w-full overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
      <!-- Panel de marca: solo escritorio -->
      <aside class="relative hidden flex-col justify-between gap-10 bg-gradient-to-br from-teal-800 via-teal-700 to-slate-900 p-10 text-white lg:flex">
        <div>
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/25">
              <GraduationCap class="h-5 w-5" />
            </div>
            <div class="leading-tight">
              <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-teal-100">Práctica EXANI-II</p>
              <p class="font-bold">Simulador</p>
            </div>
          </div>
          <h2 class="mt-10 text-2xl font-bold leading-snug">Practica con la estructura y el tiempo del examen real.</h2>
          <p class="mt-3 text-sm text-teal-50/90">Plataforma independiente de práctica. Tu progreso se guarda en tu cuenta.</p>
        </div>
        <ul class="space-y-5">
          <li v-for="h in highlights" :key="h.title" class="flex gap-3">
            <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 ring-1 ring-white/20">
              <component :is="h.icon" class="h-4 w-4" />
            </div>
            <div>
              <p class="text-sm font-semibold">{{ h.title }}</p>
              <p class="text-xs text-teal-50/80">{{ h.text }}</p>
            </div>
          </li>
        </ul>
        <p class="text-[11px] text-teal-100/70">No afiliado, avalado ni vinculado al Ceneval.</p>
      </aside>

      <!-- Formulario -->
      <section class="relative overflow-hidden p-6 sm:p-10">
        <div class="jaguar-bg" aria-hidden="true"></div>
        <div class="relative z-[1]">
          <p class="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">{{ eyebrow }}</p>
          <h1 class="mt-2 text-2xl font-bold text-slate-900 dark:text-slate-100">{{ title }}</h1>
          <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">{{ subtitle }}</p>
          <div class="mt-7">
            <slot />
          </div>
        </div>
      </section>
    </div>
  </main>
</template>

<style scoped>
/* Decorative watermark behind the form; never interactive and never overflows the card */
.jaguar-bg {
  position: absolute;
  inset: 1.5rem;
  z-index: 0;
  background-image: url('/jaguar-bg.png');
  background-size: contain;
  background-repeat: no-repeat;
  background-position: center;
  opacity: 0.08;
  pointer-events: none;
  user-select: none;
}
html.dark .jaguar-bg {
  opacity: 0.12;
}
</style>
