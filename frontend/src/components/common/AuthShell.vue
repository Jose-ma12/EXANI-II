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
    <div class="auth-split border border-border-subtle shadow-sm dark:border-border-subtle">
      <!-- Panel de marca -->
      <aside class="brand-panel flex flex-col justify-between gap-10 p-10 text-text-primary dark:text-white light:text-brand-ivory">
        <div>
          <div class="flex items-center gap-3">
            <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-700/10 text-brand-800 ring-1 ring-brand-700/25 dark:bg-white/15 dark:text-white dark:ring-white/25 light:bg-brand-ivory/10 light:text-brand-bright light:ring-brand-bright/40">
              <GraduationCap class="h-5 w-5" />
            </div>
            <div class="leading-tight">
              <p class="text-[11px] font-semibold uppercase tracking-[0.18em] text-brand-800 dark:text-brand-ivory light:text-brand-bright">Práctica EXANI-II</p>
              <p class="font-bold">Simulador</p>
            </div>
          </div>
          <h2 class="mt-10 text-2xl font-bold leading-snug">Practica con la estructura y el tiempo del examen real.</h2>
          <p class="mt-3 text-sm text-slate-800 dark:text-brand-ivory/90 light:text-brand-ivory/90">Plataforma independiente de práctica. Tu progreso se guarda en tu cuenta.</p>
        </div>
        <ul class="space-y-5">
          <li v-for="h in highlights" :key="h.title" class="flex gap-3">
            <div class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-700/10 text-brand-800 ring-1 ring-brand-700/20 dark:bg-white/10 dark:text-white dark:ring-white/20 light:bg-brand-ivory/10 light:text-brand-bright light:ring-brand-bright/35">
              <component :is="h.icon" class="h-4 w-4" />
            </div>
            <div>
              <p class="text-sm font-semibold">{{ h.title }}</p>
              <p class="text-xs text-slate-700 dark:text-brand-ivory/80 light:text-brand-ivory/80">{{ h.text }}</p>
            </div>
          </li>
        </ul>
        <p class="text-[11px] text-slate-600 dark:text-brand-ivory/70 light:text-brand-ivory/70">No afiliado, avalado ni vinculado al Ceneval.</p>
      </aside>

      <!-- Formulario -->
      <section class="auth-card">
        <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">{{ eyebrow }}</p>
        <h1 class="mt-2 text-2xl font-bold text-text-primary dark:text-slate-100">{{ title }}</h1>
        <p class="mt-1 text-sm text-slate-800 dark:text-text-primary">{{ subtitle }}</p>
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
  /* WebP is ~70 % lighter; browsers without image-set() keep the PNG above */
  background-image: image-set(url('/jaguar-bg.webp') type('image/webp'), url('/jaguar-bg.png') type('image/png'));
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
  background: rgba(248, 243, 230, 0.55);
}
:where(.dark) .auth-split {
  /* Dark base under the PNG, so the veil does not wash it out to gray */
  background: linear-gradient(135deg, #0B1935 0%, #5B3508 58%, #0B1935 100%);
  text-shadow: 0 1px 6px rgba(0, 0, 0, 0.85);
}
:where(.dark) .auth-split::before { opacity: 0.72; }
:where(.dark) .auth-split::after { background: rgba(11, 25, 53, 0.35); }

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
/*
 * Light mode: elegant split. The brand panel keeps the jaguar rich over navy + bronze (no washed-out veil)
 * and the form sits on solid ivory paper. Every rule is scoped to html:not(.dark): dark mode is untouched.
 */
:where(html:not(.dark)) .auth-split {
  background: linear-gradient(135deg, #0B1935 0%, #5B3508 58%, #0B1935 100%);
  border-color: #B47A19;
  box-shadow: 0 10px 28px rgba(11, 25, 53, 0.12);
}
:where(html:not(.dark)) .auth-split::before { opacity: 0.72; }
:where(html:not(.dark)) .auth-split::after { background: rgba(11, 25, 53, 0.35); }
:where(html:not(.dark)) .brand-panel { text-shadow: 0 1px 6px rgba(0, 0, 0, 0.6); }
:where(html:not(.dark)) .auth-card {
  background: #FCF9F2;
  border-left: 2px solid #B47A19;
}
/* Background only: borders keep their utilities so the red invalid state still shows */
:where(html:not(.dark)) .auth-split :deep(input) {
  background-color: #EFE5D0;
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
  :where(html:not(.dark)) .auth-card {
    border-left: 0;
    border-bottom: 2px solid #B47A19;
  }
}
</style>
