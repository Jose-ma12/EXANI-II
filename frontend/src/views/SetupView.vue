<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { BookOpenCheck, Clock3, GraduationCap, Moon, Play, RotateCcw, Sun, TriangleAlert } from '@lucide/vue'
import { DISCIPLINARY_MODULES, QUICK_PROFILES, TRANSVERSAL_AREAS, ENGLISH_AREA, getModuleById, validateModuleSelection } from '../data/catalog'
import { useExamStore } from '../stores/examStore'
import type { ExamMode } from '../types/exam'

const router = useRouter()
const store = useExamStore()

const localError = ref('')
const submitting = ref(false)

const config = computed(() => store.setupDraft)
const selectedModules = computed(() => config.value.moduleIds)
const validation = computed(() => validateModuleSelection(config.value.moduleIds))
const selectedModuleDetails = computed(() => config.value.moduleIds.map(getModuleById).filter(Boolean))

const hasPremedicina = computed(() => selectedModules.value.includes('premedicina'))
const hasGeneral = computed(() => selectedModules.value.some((id) => getModuleById(id)?.type === 'general'))
const hasSpecificNonPremed = computed(() => selectedModules.value.some((id) => {
  const m = getModuleById(id)
  return m?.type === 'especifico' && m.id !== 'premedicina'
}))

function setMode(mode: ExamMode) {
  store.updateSetupDraft({ mode })
}

function applyProfile(profileId: string) {
  const profile = QUICK_PROFILES.find((p) => p.id === profileId)
  if (!profile) return
  store.updateSetupDraft({ moduleIds: [...profile.moduleIds], includeEnglish: profile.includeEnglish })
}

function isModuleDisabled(moduleId: string) {
  const mod = getModuleById(moduleId)
  if (!mod) return true
  const selected = selectedModules.value
  const isSelected = selected.includes(moduleId)
  if (isSelected) return false

  if (hasPremedicina.value) return true
  if (mod.id === 'premedicina') return selected.length > 0

  if (mod.type === 'general') {
    if (hasSpecificNonPremed.value) return true
    // allow picking generals only as the pair
    if (hasGeneral.value) {
      // if one general selected, only allow the other general
      const otherGeneralIds = DISCIPLINARY_MODULES.filter((m) => m.type === 'general').map((m) => m.id)
      return !otherGeneralIds.includes(moduleId) || selected.length >= 2
    }
    return false
  }

  // specific non-premed
  if (hasGeneral.value) return true
  if (selected.length >= 2) return true
  return false
}

function toggleModule(moduleId: string) {
  const selected = [...selectedModules.value]
  const idx = selected.indexOf(moduleId)
  if (idx >= 0) {
    selected.splice(idx, 1)
    store.updateSetupDraft({ moduleIds: selected })
    return
  }
  if (isModuleDisabled(moduleId)) return
  selected.push(moduleId)
  store.updateSetupDraft({ moduleIds: selected })
}

function moduleHint(moduleId: string) {
  const mod = getModuleById(moduleId)
  if (!mod) return ''
  if (mod.id === 'premedicina') return '48 reactivos. No se combina con otros módulos.'
  if (mod.type === 'general') return 'Solo se combina con el otro módulo general.'
  return '24 reactivos. Elige exactamente 2 módulos específicos.'
}

async function start() {
  localError.value = ''
  if (!validation.value.ok) {
    localError.value = validation.value.message
    return
  }
  submitting.value = true
  try {
    const res = await store.startNewAttempt()
    if (res?.warnings.length) {
      // keep warnings in store; show after navigation too
    }
    if (store.setupDraft.simulateAccess) {
      store.updateAccessDraft({ accepted: false, sessionSelected: false })
      await router.push('/acceso')
    } else {
      await router.push('/examen')
    }
  } finally {
    submitting.value = false
  }
}

function resume() {
  if (store.hasActiveAttempt) router.push('/examen')
}

function resetAll() {
  if (confirm('Esto borrará el intento guardado y la configuración local. ¿Continuar?')) {
    store.abandonAttempt()
  }
}
</script>

<template>
  <div class="min-h-screen">
    <header class="border-b border-slate-200 bg-white/90 backdrop-blur dark:border-slate-800 dark:bg-slate-900/90">
      <div class="mx-auto flex max-w-7xl items-center justify-between gap-4 px-4 py-4 sm:px-6">
        <div class="flex items-center gap-3">
          <div class="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white">
            <GraduationCap class="h-5 w-5" />
          </div>
          <div>
            <p class="text-sm font-semibold uppercase tracking-[0.18em] text-teal-700 dark:text-teal-400">Práctica EXANI-II</p>
            <h1 class="text-lg font-bold text-slate-900 dark:text-slate-100 sm:text-xl">Simulador de examen</h1>
          </div>
        </div>
        <button
          type="button"
          class="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          @click="store.toggleDarkMode()"
        >
          <Sun v-if="store.darkMode" class="h-4 w-4" />
          <Moon v-else class="h-4 w-4" />
          <span class="hidden sm:inline">{{ store.darkMode ? 'Modo claro' : 'Modo oscuro' }}</span>
        </button>
      </div>
    </header>

    <main class="mx-auto max-w-7xl px-4 py-6 sm:px-6 sm:py-8">
      <div class="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
        <section class="space-y-6">
          <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-6">
            <h2 class="text-xl font-semibold text-slate-900 dark:text-slate-100">Configura tu simulacro</h2>
            <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Elige el modo, los módulos y las opciones de práctica. El banco local actual es una muestra inicial con reactivos originales.</p>

            <div class="mt-6">
              <p class="text-sm font-semibold text-slate-800 dark:text-slate-100">1. Modo</p>
              <div class="mt-3 grid gap-3 sm:grid-cols-2">
                <button type="button" class="mode-card" :class="config.mode === 'simulacro' ? 'mode-card-active' : ''" @click="setMode('simulacro')">
                  <div class="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100"><Clock3 class="h-4 w-4 text-teal-700 dark:text-teal-400" />Simulacro completo</div>
                  <p class="mt-2 text-sm text-slate-600 dark:text-slate-300">Duración oficial de 4 h 30 min (270 min), sin receso. Cierre automático al agotar el tiempo.</p>
                </button>
                <button type="button" class="mode-card" :class="config.mode === 'practica' ? 'mode-card-active' : ''" @click="setMode('practica')">
                  <div class="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100"><BookOpenCheck class="h-4 w-4 text-teal-700 dark:text-teal-400" />Práctica por área/módulo</div>
                  <p class="mt-2 text-sm text-slate-600 dark:text-slate-300">Sin límite de tiempo obligatorio. Puedes pausar/reanudar y limpiar respuestas.</p>
                </button>
              </div>
            </div>

            <div class="mt-6">
              <p class="text-sm font-semibold text-slate-800 dark:text-slate-100">2. Perfil rápido</p>
              <div class="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <button
                  v-for="profile in QUICK_PROFILES"
                  :key="profile.id"
                  type="button"
                  class="rounded-xl border px-4 py-3 text-left transition"
                  :class="JSON.stringify([...selectedModules].sort()) === JSON.stringify([...profile.moduleIds].sort())
                    ? 'border-teal-600 bg-teal-50 dark:border-teal-500 dark:bg-teal-950/30'
                    : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'"
                  @click="applyProfile(profile.id)"
                >
                  <p class="font-medium text-slate-900 dark:text-slate-100">{{ profile.name }}</p>
                  <p class="mt-1 text-xs text-slate-600 dark:text-slate-400">{{ profile.description }}</p>
                </button>
              </div>
            </div>

            <div class="mt-6">
              <div class="flex flex-wrap items-end justify-between gap-2">
                <div>
                  <p class="text-sm font-semibold text-slate-800 dark:text-slate-100">3. Módulos disciplinares</p>
                  <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Elige 2 módulos específicos (24 c/u) o 1 Premedicina (48) o el par de módulos generales.</p>
                </div>
                <p class="text-xs text-slate-500 dark:text-slate-400">Seleccionados: {{ selectedModules.length }}</p>
              </div>

              <div class="mt-3 grid gap-3 md:grid-cols-2">
                <label
                  v-for="mod in DISCIPLINARY_MODULES"
                  :key="mod.id"
                  class="flex gap-3 rounded-xl border px-4 py-3 transition"
                  :class="[
                    selectedModules.includes(mod.id) ? 'border-teal-600 bg-teal-50 dark:border-teal-500 dark:bg-teal-950/30' : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900',
                    isModuleDisabled(mod.id) ? 'opacity-55' : 'hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer',
                  ]"
                >
                  <input
                    type="checkbox"
                    class="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    :checked="selectedModules.includes(mod.id)"
                    :disabled="isModuleDisabled(mod.id)"
                    @change="toggleModule(mod.id)"
                  />
                  <div class="min-w-0">
                    <div class="flex flex-wrap items-center gap-2">
                      <span class="font-medium text-slate-900 dark:text-slate-100">{{ mod.name }}</span>
                      <span class="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">{{ mod.officialQuestionCount }} reactivos</span>
                      <span v-if="mod.type === 'general'" class="rounded-full bg-violet-100 px-2 py-0.5 text-[11px] font-medium text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">General</span>
                      <span v-if="!mod.available" class="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">Muestra pendiente</span>
                    </div>
                    <p class="mt-1 text-xs text-slate-600 dark:text-slate-400">{{ mod.description }}</p>
                    <p class="mt-1 text-[11px] text-slate-500 dark:text-slate-500">{{ moduleHint(mod.id) }}</p>
                  </div>
                </label>
              </div>

              <div class="mt-3 rounded-lg border px-4 py-3 text-sm" :class="validation.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/20 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/20 dark:text-amber-200'">
                {{ validation.message }}
              </div>
            </div>

            <div class="mt-6 grid gap-4 sm:grid-cols-2">
              <label class="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/50">
                <input type="checkbox" class="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600" :checked="config.includeEnglish" @change="store.updateSetupDraft({ includeEnglish: !config.includeEnglish })" />
                <div>
                  <p class="font-medium text-slate-900 dark:text-slate-100">Incluir Inglés diagnóstico (B1)</p>
                  <p class="text-xs text-slate-600 dark:text-slate-400">30 reactivos. No cuenta para el puntaje global.</p>
                </div>
              </label>
              <label class="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-slate-700 dark:bg-slate-800/50">
                <input type="checkbox" class="mt-1 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600" :checked="config.simulateAccess" @change="store.updateSetupDraft({ simulateAccess: !config.simulateAccess })" />
                <div>
                  <p class="font-medium text-slate-900 dark:text-slate-100">Simular pantalla de acceso</p>
                  <p class="text-xs text-slate-600 dark:text-slate-400">Muestra folio, confirmación de datos y aviso antes del examen.</p>
                </div>
              </label>
            </div>

            <div v-if="localError" class="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/20 dark:text-rose-300">
              {{ localError }}
            </div>

            <div class="mt-6 flex flex-wrap items-center gap-3">
              <button type="button" class="inline-flex items-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800 disabled:opacity-60" :disabled="submitting" @click="start">
                <Play class="h-4 w-4" />
                {{ submitting ? 'Preparando…' : 'Iniciar simulacro' }}
              </button>
              <button v-if="store.hasActiveAttempt" type="button" class="inline-flex items-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200" @click="resume">
                <RotateCcw class="h-4 w-4" />
                Retomar intento guardado
              </button>
              <button v-if="store.attempt || store.lastResult" type="button" class="text-sm font-medium text-slate-500 underline underline-offset-2 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200" @click="resetAll">
                Borrar intento guardado
              </button>
            </div>
          </div>
        </section>

        <aside class="space-y-6">
          <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h3 class="font-semibold text-slate-900 dark:text-slate-100">Estructura oficial (referencia)</h3>
            <div class="mt-4 space-y-4">
              <div v-for="area in TRANSVERSAL_AREAS" :key="area.id" class="rounded-lg border border-slate-200 p-3 dark:border-slate-700">
                <div class="flex items-center justify-between gap-2">
                  <p class="font-medium text-slate-900 dark:text-slate-100">{{ area.name }}</p>
                  <span class="text-xs font-semibold text-slate-500 dark:text-slate-400">{{ area.officialQuestionCount }}</span>
                </div>
                <ul class="mt-2 space-y-1 text-xs text-slate-600 dark:text-slate-400">
                  <li v-for="b in area.breakdown" :key="b.label">• {{ b.label }}: {{ b.count }}</li>
                </ul>
              </div>
              <div class="rounded-lg border border-orange-200 bg-orange-50 p-3 dark:border-orange-900/60 dark:bg-orange-950/20">
                <div class="flex items-center justify-between gap-2">
                  <p class="font-medium text-orange-900 dark:text-orange-200">{{ ENGLISH_AREA.name }}</p>
                  <span class="text-xs font-semibold text-orange-700 dark:text-orange-300">{{ ENGLISH_AREA.officialQuestionCount }}</span>
                </div>
                <p class="mt-1 text-xs text-orange-800 dark:text-orange-300">Diagnóstico. No suma al puntaje global.</p>
              </div>
            </div>
          </div>

          <div class="rounded-2xl border border-slate-200 bg-slate-50 p-5 dark:border-slate-800 dark:bg-slate-900/60">
            <div class="flex gap-3">
              <TriangleAlert class="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
              <div class="text-sm text-slate-700 dark:text-slate-300">
                <p class="font-semibold text-slate-900 dark:text-slate-100">Aviso importante</p>
                <p class="mt-1">Simulador independiente de práctica, no afiliado al Ceneval. El banco local actual es una muestra inicial con reactivos originales.</p>
                <p class="mt-2">La calificación mostrada es orientativa y no corresponde a la fórmula psicométrica oficial.</p>
              </div>
            </div>
          </div>

          <div class="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900">
            <h3 class="font-semibold text-slate-900 dark:text-slate-100">Tu selección</h3>
            <ul class="mt-3 space-y-2 text-sm text-slate-700 dark:text-slate-300">
              <li><span class="text-slate-500 dark:text-slate-400">Modo:</span> {{ config.mode === 'simulacro' ? 'Simulacro completo (270 min)' : 'Práctica por área/módulo' }}</li>
              <li><span class="text-slate-500 dark:text-slate-400">Módulos:</span> {{ selectedModuleDetails.length ? selectedModuleDetails.map(m => m?.name).join(', ') : 'Sin seleccionar' }}</li>
              <li><span class="text-slate-500 dark:text-slate-400">Inglés diagnóstico:</span> {{ config.includeEnglish ? 'Sí' : 'No' }}</li>
              <li><span class="text-slate-500 dark:text-slate-400">Pantalla de acceso:</span> {{ config.simulateAccess ? 'Activada' : 'Omitida' }}</li>
            </ul>
          </div>
        </aside>
      </div>
    </main>
  </div>
</template>

<style scoped>
@reference "../style.css";
.mode-card {
  @apply rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800;
}
.mode-card-active {
  @apply border-teal-600 bg-teal-50 ring-1 ring-teal-600 dark:border-teal-500 dark:bg-teal-950/30 dark:ring-teal-500;
}
</style>
