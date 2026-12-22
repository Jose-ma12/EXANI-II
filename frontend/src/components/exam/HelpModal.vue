<script setup lang="ts">
import { X, Keyboard, Clock, Flag, Calculator, MousePointerClick } from '@lucide/vue'

defineProps<{ open: boolean }>()
const emit = defineEmits<{ (e: 'close'): void }>()
</script>

<template>
  <div v-if="open" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" @click.self="emit('close')">
    <div class="flex max-h-[90vh] w-full max-w-2xl flex-col rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
      <div class="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-700">
        <div>
          <h3 class="text-lg font-semibold text-slate-900 dark:text-slate-100">Ayuda rápida</h3>
          <p class="text-sm text-slate-500 dark:text-slate-400">Cómo usar el simulador.</p>
        </div>
        <button type="button" class="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800" @click="emit('close')" aria-label="Cerrar">
          <X class="h-5 w-5" />
        </button>
      </div>

      <div class="min-h-0 space-y-5 overflow-auto px-5 py-5 text-sm text-slate-700 dark:text-slate-200">
        <section class="flex gap-3">
          <MousePointerClick class="mt-0.5 h-5 w-5 shrink-0 text-brand-700 dark:text-brand-400" />
          <div>
            <h4 class="font-semibold text-slate-900 dark:text-slate-100">Navegación</h4>
            <ul class="mt-1 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">
              <li>Usa <strong>Anterior</strong> y <strong>Siguiente</strong> o el índice numerado para moverte entre preguntas.</li>
              <li>La barra de preguntas muestra: <span class="font-medium text-emerald-700 dark:text-emerald-300">contestada</span>, <span class="font-medium text-amber-700 dark:text-amber-300">resaltada</span> y pendiente.</li>
              <li>En móvil puedes cambiar entre las pestañas <strong>Pregunta</strong> y <strong>Opciones</strong>.</li>
            </ul>
          </div>
        </section>

        <section class="flex gap-3">
          <Keyboard class="mt-0.5 h-5 w-5 shrink-0 text-brand-700 dark:text-brand-400" />
          <div>
            <h4 class="font-semibold text-slate-900 dark:text-slate-100">Atajos de teclado</h4>
            <p class="mt-1 text-slate-600 dark:text-slate-300">Cuando no estés escribiendo en un campo:</p>
            <div class="mt-2 flex flex-wrap gap-2">
              <span class="shortcut"><kbd>←</kbd> Anterior</span>
              <span class="shortcut"><kbd>→</kbd> Siguiente</span>
              <span class="shortcut"><kbd>A</kbd> <kbd>B</kbd> <kbd>C</kbd> Seleccionar opción</span>
              <span class="shortcut"><kbd>R</kbd> Resaltar pregunta</span>
            </div>
          </div>
        </section>

        <section class="flex gap-3">
          <Clock class="mt-0.5 h-5 w-5 shrink-0 text-brand-700 dark:text-brand-400" />
          <div>
            <h4 class="font-semibold text-slate-900 dark:text-slate-100">Tiempo y modos</h4>
            <ul class="mt-1 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">
              <li><strong>Simulacro completo:</strong> 4 h 30 min (270 min) sin receso. El cierre es automático al llegar a 00:00:00.</li>
              <li><strong>Modo práctica:</strong> permite pausar/reanudar con “Interrumpir” y no tiene límite de tiempo obligatorio.</li>
              <li>Puedes ocultar/mostrar el cronómetro con el botón “Ver tiempo”.</li>
            </ul>
          </div>
        </section>

        <section class="flex gap-3">
          <Flag class="mt-0.5 h-5 w-5 shrink-0 text-brand-700 dark:text-brand-400" />
          <div>
            <h4 class="font-semibold text-slate-900 dark:text-slate-100">Resaltar y monitor</h4>
            <ul class="mt-1 list-disc space-y-1 pl-5 text-slate-600 dark:text-slate-300">
              <li>Usa <strong>Resaltar</strong> para marcar preguntas que quieras revisar después.</li>
              <li>Abre <strong>Monitor</strong> para ver contestadas, pendientes y resaltadas y saltar a cualquiera.</li>
            </ul>
          </div>
        </section>

        <section class="flex gap-3">
          <Calculator class="mt-0.5 h-5 w-5 shrink-0 text-brand-700 dark:text-brand-400" />
          <div>
            <h4 class="font-semibold text-slate-900 dark:text-slate-100">Material de apoyo</h4>
            <p class="mt-1 text-slate-600 dark:text-slate-300">La calculadora básica está disponible durante el examen. No se permite material externo en un examen real; aquí es solo apoyo de práctica.</p>
          </div>
        </section>

        <section class="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-slate-600 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-300">
          <p class="font-medium text-slate-800 dark:text-slate-100">Reglas de calificación</p>
          <p class="mt-1">1 punto por acierto, 0 por error o en blanco. No hay penalización por respuestas incorrectas. Todas las preguntas evaluables valen lo mismo.</p>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference "../../style.css";
.shortcut {
  @apply inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-slate-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200;
}
.shortcut kbd {
  @apply rounded border border-slate-300 bg-white px-1.5 py-0.5 font-mono text-[11px] dark:border-slate-600 dark:bg-slate-900;
}
</style>
