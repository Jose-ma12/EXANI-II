<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { AlertTriangle, CheckCircle2, KeyRound, Lock, LogIn, ShieldCheck, UserRound } from '@lucide/vue'
import { useExamStore } from '../stores/examStore'
import { useCatalogStore } from '../stores/catalogStore'

const router = useRouter()
const store = useExamStore()
const catalog = useCatalogStore()
// Module names for the summary; already loaded when coming from the setup screen
void catalog.load()

const step = ref<1 | 2 | 3 | 4>(1)
const capsLockOn = ref(false)
const loginError = ref('')
const confirmError = ref('')
const showNoticeModal = ref(false)
const showInstructionsModal = ref(false)

const access = computed(() => store.accessDraft)
const config = computed(() => store.setupDraft)
const modulesLabel = computed(() => {
  const names = config.value.moduleIds.map((id) => catalog.moduleById(id)?.name ?? id).filter(Boolean)
  return names.length ? names.join(', ') : 'Sin módulos seleccionados'
})
const modeLabel = computed(() => (config.value.mode === 'simulacro' ? 'Simulacro completo (270 min)' : 'Práctica por área/módulo'))

function onPasswordKeyEvent(e: KeyboardEvent) {
  capsLockOn.value = e.getModifierState?.('CapsLock') ?? false
}

function onPasswordPointerEvent(e: MouseEvent) {
  capsLockOn.value = e.getModifierState?.('CapsLock') ?? false
}

function goStep2() {
  loginError.value = ''
  if (!access.value.folio.trim() || !access.value.password.trim()) {
    loginError.value = 'Ingresa folio y contraseña para continuar (datos de prueba).'
    return
  }
  step.value = 2
}

function goStep3() {
  confirmError.value = ''
  if (!access.value.accepted) {
    confirmError.value = 'Debes confirmar que los datos son correctos para continuar.'
    return
  }
  step.value = 3
}

function startSession() {
  store.updateAccessDraft({ sessionSelected: true })
  showNoticeModal.value = true
}

function closeNotice() {
  showNoticeModal.value = false
  showInstructionsModal.value = true
}

const starting = ref(false)
const startError = ref('')

// The attempt (and its clock) starts here, not when leaving the setup screen
async function closeInstructions() {
  if (starting.value) return
  starting.value = true
  startError.value = ''
  try {
    await store.startNewAttempt()
    showInstructionsModal.value = false
    await router.push('/examen')
  } catch (e: unknown) {
    startError.value = e instanceof Error && e.message ? e.message : 'No se pudo iniciar el intento.'
  } finally {
    starting.value = false
  }
}

function backToSetup() {
  router.push('/')
}
</script>

<template>
  <div class="min-h-screen bg-slate-100 dark:bg-slate-950">
    <header class="border-b border-border-subtle bg-white dark:border-border-subtle dark:bg-surface">
      <div class="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-4">
        <div>
          <p class="text-xs font-semibold uppercase tracking-[0.18em] text-brand-700 dark:text-brand-400">Simulador EXANI-II</p>
          <h1 class="text-lg font-bold text-text-primary dark:text-text-primary">Acceso al examen</h1>
        </div>
        <button type="button" class="text-sm font-medium text-slate-600 hover:text-text-primary dark:text-slate-300 dark:hover:text-on-primary" @click="backToSetup">
          Volver a configuración
        </button>
      </div>
    </header>

    <main class="mx-auto max-w-5xl px-4 py-8">
      <div class="mb-6 flex flex-wrap items-center gap-2 text-sm">
        <span class="step-pill" :class="step >= 1 ? 'step-pill-active' : ''">1. Acceso</span>
        <span class="text-slate-400">→</span>
        <span class="step-pill" :class="step >= 2 ? 'step-pill-active' : ''">2. Confirmación</span>
        <span class="text-slate-400">→</span>
        <span class="step-pill" :class="step >= 3 ? 'step-pill-active' : ''">3. Sesión</span>
      </div>

      <div class="grid gap-6 lg:grid-cols-[1fr_0.9fr]">
        <section class="rounded-2xl border border-border-subtle bg-white p-6 shadow-sm dark:border-border-subtle dark:bg-surface">
          <!-- Step 1 -->
          <div v-if="step === 1">
            <div class="flex items-center gap-3">
              <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                <Lock class="h-5 w-5" />
              </div>
              <div>
                <h2 class="text-xl font-semibold text-text-primary dark:text-text-primary">Ingresa tus datos</h2>
                <p class="text-sm text-slate-600 dark:text-slate-300">Usa los datos de prueba o edítalos para la simulación.</p>
              </div>
            </div>

            <div class="mt-6 space-y-4">
              <label class="block">
                <span class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Folio</span>
                <div class="relative">
                  <UserRound class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    :value="access.folio"
                    type="text"
                    autocomplete="username"
                    class="field pl-10"
                    placeholder="Ej. EXA-2026-001234"
                    @input="store.updateAccessDraft({ folio: ($event.target as HTMLInputElement).value })"
                  />
                </div>
              </label>

              <label class="block">
                <span class="mb-1.5 block text-sm font-medium text-slate-700 dark:text-slate-200">Contraseña</span>
                <div class="relative">
                  <KeyRound class="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    :value="access.password"
                    type="password"
                    autocomplete="current-password"
                    class="field pl-10"
                    placeholder="Contraseña"
                    @input="store.updateAccessDraft({ password: ($event.target as HTMLInputElement).value })"
                    @keydown="onPasswordKeyEvent"
                    @keyup="onPasswordKeyEvent"
                    @click="onPasswordPointerEvent"
                  />
                </div>
              </label>

              <div v-if="capsLockOn" class="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
                <AlertTriangle class="mt-0.5 h-4 w-4 shrink-0" />
                <span>Bloq Mayús está activado.</span>
              </div>

              <div v-if="loginError" class="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300">
                {{ loginError }}
              </div>

              <button type="button" class="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 py-3 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="goStep2">
                <LogIn class="h-4 w-4" />
                Continuar
              </button>
            </div>
          </div>

          <!-- Step 2 -->
          <div v-else-if="step === 2">
            <div class="flex items-center gap-3">
              <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-950/40 dark:text-brand-300">
                <ShieldCheck class="h-5 w-5" />
              </div>
              <div>
                <h2 class="text-xl font-semibold text-text-primary dark:text-text-primary">Confirma tus datos</h2>
                <p class="text-sm text-slate-600 dark:text-slate-300">Verifica que la información de la sesión sea correcta.</p>
              </div>
            </div>

            <dl class="mt-6 divide-y divide-slate-200 rounded-xl border border-border-subtle dark:divide-slate-800 dark:border-border-subtle">
              <div class="grid grid-cols-3 gap-4 px-4 py-3">
                <dt class="text-sm font-medium text-slate-500 dark:text-text-secondary">Nombre</dt>
                <dd class="col-span-2 text-sm text-text-primary dark:text-text-primary">
                  <input :value="access.nombre" type="text" class="field" @input="store.updateAccessDraft({ nombre: ($event.target as HTMLInputElement).value })" />
                </dd>
              </div>
              <div class="grid grid-cols-3 gap-4 px-4 py-3">
                <dt class="text-sm font-medium text-slate-500 dark:text-text-secondary">Folio</dt>
                <dd class="col-span-2 text-sm font-mono text-text-primary dark:text-text-primary">{{ access.folio }}</dd>
              </div>
              <div class="grid grid-cols-3 gap-4 px-4 py-3">
                <dt class="text-sm font-medium text-slate-500 dark:text-text-secondary">Tipo de examen</dt>
                <dd class="col-span-2 text-sm text-text-primary dark:text-text-primary">{{ modeLabel }}</dd>
              </div>
              <div class="grid grid-cols-3 gap-4 px-4 py-3">
                <dt class="text-sm font-medium text-slate-500 dark:text-text-secondary">Módulos</dt>
                <dd class="col-span-2 text-sm text-text-primary dark:text-text-primary">{{ modulesLabel }}</dd>
              </div>
              <div class="grid grid-cols-3 gap-4 px-4 py-3">
                <dt class="text-sm font-medium text-slate-500 dark:text-text-secondary">Sede</dt>
                <dd class="col-span-2 text-sm text-text-primary dark:text-text-primary">{{ access.sede }}</dd>
              </div>
            </dl>

            <label class="mt-5 flex items-start gap-3 rounded-xl border border-border-subtle bg-app px-4 py-3 dark:border-border-subtle dark:bg-slate-800/50">
              <input type="checkbox" class="mt-1 h-4 w-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600" :checked="access.accepted" @change="store.updateAccessDraft({ accepted: ($event.target as HTMLInputElement).checked })" />
              <span class="text-sm text-slate-700 dark:text-slate-200">Acepto que los datos son correctos y corresponden a esta sesión de práctica.</span>
            </label>

            <div v-if="confirmError" class="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300">
              {{ confirmError }}
            </div>

            <div class="mt-6 flex flex-wrap gap-3">
              <button type="button" class="rounded-xl border border-slate-300 px-5 py-3 text-sm font-medium text-slate-700 hover:bg-app dark:border-border-subtle dark:text-slate-200 dark:hover:bg-slate-800" @click="step = 1">Atrás</button>
              <button type="button" class="rounded-xl bg-brand-700 px-5 py-3 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="goStep3">Confirmar datos</button>
            </div>
          </div>

          <!-- Step 3 -->
          <div v-else>
            <h2 class="text-xl font-semibold text-text-primary dark:text-text-primary">Sesión disponible</h2>
            <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Selecciona la sesión para iniciar tu examen de práctica.</p>

            <div class="mt-6 overflow-x-auto rounded-xl border border-border-subtle dark:border-border-subtle">
              <table class="min-w-full divide-y divide-slate-200 text-sm dark:divide-slate-700">
                <thead class="bg-app dark:bg-slate-800/70">
                  <tr>
                    <th class="px-4 py-3 text-left font-semibold text-slate-700 dark:text-slate-200">Examen</th>
                    <th class="px-4 py-3 text-left font-semibold text-slate-700 dark:text-slate-200">Estado</th>
                    <th class="px-4 py-3 text-left font-semibold text-slate-700 dark:text-slate-200">Acción</th>
                  </tr>
                </thead>
                <tbody class="divide-y divide-slate-200 bg-white dark:divide-slate-800 dark:bg-surface">
                  <tr>
                    <td class="px-4 py-4">
                      <p class="font-medium text-text-primary dark:text-text-primary">EXANI-II · {{ config.mode === 'simulacro' ? 'Simulacro' : 'Práctica' }}</p>
                      <p class="text-xs text-slate-500 dark:text-text-secondary">{{ modulesLabel }}</p>
                    </td>
                    <td class="px-4 py-4">
                      <span class="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">
                        <span class="h-1.5 w-1.5 rounded-full bg-emerald-500"></span>
                        Nueva
                      </span>
                    </td>
                    <td class="px-4 py-4">
                      <button type="button" class="rounded-lg bg-brand-700 px-4 py-2 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="startSession">
                        Iniciar sesión
                      </button>
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>

            <div class="mt-6">
              <button type="button" class="rounded-xl border border-slate-300 px-5 py-3 text-sm font-medium text-slate-700 hover:bg-app dark:border-border-subtle dark:text-slate-200 dark:hover:bg-slate-800" @click="step = 2">Atrás</button>
            </div>
          </div>
        </section>

        <aside class="rounded-2xl border border-border-subtle bg-app p-6 dark:border-border-subtle dark:bg-surface/60">
          <h3 class="font-semibold text-text-primary dark:text-text-primary">Antes de comenzar</h3>
          <ul class="mt-4 space-y-3 text-sm text-slate-700 dark:text-slate-300">
            <li class="flex gap-2"><CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-brand-700 dark:text-brand-400" />Este es un simulador independiente, no afiliado al Ceneval.</li>
            <li class="flex gap-2"><CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-brand-700 dark:text-brand-400" />Verifica tu folio y la configuración del examen.</li>
            <li class="flex gap-2"><CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-brand-700 dark:text-brand-400" />En modo simulacro el tiempo corre de forma continua (270 minutos).</li>
            <li class="flex gap-2"><CheckCircle2 class="mt-0.5 h-4 w-4 shrink-0 text-brand-700 dark:text-brand-400" />Puedes usar la calculadora integrada y resaltar preguntas durante la sesión.</li>
          </ul>
          <div class="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200">
            <p class="font-medium">Datos de prueba</p>
            <p class="mt-1">La pantalla de acceso es una simulación. No se conecta a un sistema real de aplicación.</p>
          </div>
        </aside>
      </div>
    </main>

    <!-- Notice modal -->
    <div v-if="showNoticeModal" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div class="w-full max-w-lg rounded-2xl border border-border-subtle bg-white p-6 shadow-2xl dark:border-border-subtle dark:bg-surface">
        <div class="flex items-start gap-3">
          <div class="rounded-full bg-amber-100 p-2 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">
            <AlertTriangle class="h-5 w-5" />
          </div>
          <div>
            <h3 class="text-lg font-semibold text-text-primary dark:text-text-primary">Aviso importante</h3>
            <div class="mt-2 space-y-2 text-sm text-slate-700 dark:text-slate-300">
              <p>Este simulador es una herramienta independiente de práctica con fines académicos. <strong>No está afiliado, avalado ni vinculado al Ceneval.</strong></p>
              <p>Los reactivos son originales de muestra y la calificación es orientativa; no representa el resultado oficial de un examen real.</p>
            </div>
          </div>
        </div>
        <div class="mt-6 flex justify-end">
          <button type="button" class="rounded-lg bg-brand-700 px-5 py-2.5 text-sm font-semibold text-on-primary hover:bg-brand-800" @click="closeNotice">Entendido, continuar</button>
        </div>
      </div>
    </div>

    <!-- Instructions modal -->
    <div v-if="showInstructionsModal" class="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
      <div class="w-full max-w-2xl rounded-2xl border border-border-subtle bg-white p-6 shadow-2xl dark:border-border-subtle dark:bg-surface">
        <h3 class="text-lg font-semibold text-text-primary dark:text-text-primary">Instrucciones antes de iniciar</h3>
        <div class="mt-4 grid gap-3 text-sm text-slate-700 dark:text-slate-300 sm:grid-cols-2">
          <div class="rounded-lg bg-app p-3 dark:bg-slate-800/60"><p class="font-medium text-text-primary dark:text-text-primary">Responder</p><p class="mt-1">Selecciona una opción (A, B o C). En modo práctica puedes limpiar la respuesta.</p></div>
          <div class="rounded-lg bg-app p-3 dark:bg-slate-800/60"><p class="font-medium text-text-primary dark:text-text-primary">Navegar</p><p class="mt-1">Usa Anterior/Siguiente, el índice numérico o el Monitor para saltar a otra pregunta.</p></div>
          <div class="rounded-lg bg-app p-3 dark:bg-slate-800/60"><p class="font-medium text-text-primary dark:text-text-primary">Resaltar</p><p class="mt-1">Marca preguntas con duda para revisarlas antes de terminar.</p></div>
          <div class="rounded-lg bg-app p-3 dark:bg-slate-800/60"><p class="font-medium text-text-primary dark:text-text-primary">Tiempo</p><p class="mt-1">En simulacro el cronómetro corre continuamente. Al llegar a 00:00:00 se cierra automáticamente.</p></div>
        </div>
        <p class="mt-4 text-sm text-slate-600 dark:text-text-secondary">Atajos: <kbd class="kbd">←</kbd> <kbd class="kbd">→</kbd> navegar, <kbd class="kbd">A</kbd><kbd class="kbd">B</kbd><kbd class="kbd">C</kbd> responder, <kbd class="kbd">R</kbd> resaltar.</p>
        <p v-if="startError" role="alert" class="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300">
          No se pudo iniciar el examen: {{ startError }}
        </p>
        <div class="mt-6 flex justify-end gap-3">
          <button type="button" class="rounded-lg bg-brand-700 px-5 py-2.5 text-sm font-semibold text-on-primary hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60" :disabled="starting" @click="closeInstructions">
            {{ starting ? 'Preparando…' : startError ? 'Reintentar' : 'Comenzar examen' }}
          </button>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped>
@reference "../style.css";
.field {
  @apply w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-text-primary outline-none ring-brand-600 placeholder:text-slate-400 focus:border-brand-600 focus:ring-1 light:ring-brand-antique light:focus:border-brand-antique dark:border-border-subtle dark:bg-slate-800 dark:text-text-primary;
}
.step-pill {
  @apply rounded-full border border-border-subtle bg-white px-3 py-1 text-slate-500 dark:border-border-subtle dark:bg-surface dark:text-text-secondary;
}
.step-pill-active {
  @apply border-brand-200 bg-brand-50 font-medium text-brand-800 dark:border-brand-900 dark:bg-brand-950/30 dark:text-brand-300;
}
.kbd {
  @apply rounded border border-slate-300 bg-app px-1.5 py-0.5 font-mono text-[11px] text-slate-700 dark:border-border-subtle dark:bg-slate-800 dark:text-slate-200;
}
</style>
