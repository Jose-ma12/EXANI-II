<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { RouterLink, useRouter } from 'vue-router'
import { BookOpenCheck, ChevronDown, Clock3, LoaderCircle, Play, RotateCcw, Search, TriangleAlert } from '@lucide/vue'
import { DISCIPLINARY_MODULES, QUICK_PROFILES, TRANSVERSAL_AREAS, ENGLISH_AREA, getModuleById, validateModuleSelection } from '../data/catalog'
import { useExamStore } from '../stores/examStore'
import { useAuthStore } from '../stores/authStore'
import { examService } from '../services/examService'
import type { ExamMode, ModuleDefinition } from '../types/exam'

const router = useRouter()
const store = useExamStore()
const auth = useAuthStore()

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

// Live availability from /api/catalog; falls back to the static catalog flag when offline
const serverAvailability = ref<Record<string, number> | null>(null)
onMounted(async () => {
  try {
    const cat = await examService.getCatalog()
    serverAvailability.value = Object.fromEntries((cat.modules || []).map((m: any) => [m.slug, Number(m.availableQuestions) || 0]))
  } catch { /* keep static flags */ }
})
function hasSample(mod: ModuleDefinition) {
  return serverAvailability.value ? (serverAvailability.value[mod.id] ?? 0) > 0 : mod.available
}

type ModuleFilter = 'all' | 'available' | 'general'
const moduleFilter = ref<ModuleFilter>('all')
const moduleSearch = ref('')
const filterOptions: { id: ModuleFilter; label: string }[] = [
  { id: 'all', label: 'Todos' },
  { id: 'available', label: 'Con reactivos' },
  { id: 'general', label: 'Generales' },
]
function normalize(text: string) {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
}
const visibleModules = computed(() => {
  const q = normalize(moduleSearch.value.trim())
  return DISCIPLINARY_MODULES.filter((m) => {
    if (moduleFilter.value === 'available' && !hasSample(m)) return false
    if (moduleFilter.value === 'general' && m.type !== 'general') return false
    // keep selected modules visible so they can always be unchecked
    if (q && !normalize(m.name).includes(q) && !selectedModules.value.includes(m.id)) return false
    return true
  })
})

// Only the exceptions get a hint; the general rule is in the section header
function moduleHint(mod: ModuleDefinition) {
  if (mod.id === 'premedicina') return 'Se presenta sola.'
  if (mod.type === 'general') return 'Solo junto al otro módulo general.'
  return ''
}

async function start() {
  localError.value = ''
  if (!validation.value.ok) {
    localError.value = validation.value.message
    return
  }
  if (!auth.isAuthenticated) {
    // the draft survives login (see examStore.hydrateForCurrentUser); come back here to start
    await router.push({ name: 'login', query: { redirect: '/' } })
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
  } catch (e: any) {
    localError.value = e?.message || 'No se pudo iniciar el intento.'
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
  <main class="mx-auto max-w-[1320px] px-4 py-6 sm:px-6 sm:py-8">
    <!-- Hero compacto para visitantes -->
    <section v-if="!auth.isAuthenticated" class="mb-6 flex flex-col gap-4 rounded-2xl border border-teal-200 bg-gradient-to-r from-teal-50 to-white px-5 py-4 dark:border-teal-900/60 dark:from-teal-950/40 dark:to-slate-900 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <p class="font-semibold text-slate-900 dark:text-slate-100">Simulador EXANI-II con estructura y tiempo oficiales</p>
        <p class="mt-0.5 text-sm text-slate-600 dark:text-slate-300">138 reactivos evaluables + 30 de inglés diagnóstico · 270 minutos · historial y resultados por área. Inicia sesión para guardar tu progreso.</p>
      </div>
      <div class="flex shrink-0 gap-2">
        <RouterLink :to="{ name: 'login', query: { redirect: '/' } }" class="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700">Iniciar sesión</RouterLink>
        <RouterLink :to="{ name: 'register', query: { redirect: '/' } }" class="rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-800">Crear cuenta</RouterLink>
      </div>
    </section>

    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <!-- Columna izquierda: configuración -->
      <section class="card p-5 sm:p-6">
        <h1 class="text-xl font-semibold text-slate-900 dark:text-slate-100">Configura tu simulacro</h1>
        <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Elige el modo y los módulos. El banco actual es una muestra inicial con reactivos originales.</p>

        <div class="mt-6">
          <p class="step-title">1. Modo</p>
          <div class="mt-3 grid gap-3 sm:grid-cols-2">
            <button type="button" class="mode-card" :class="config.mode === 'simulacro' ? 'mode-card-active' : ''" :aria-pressed="config.mode === 'simulacro'" @click="setMode('simulacro')">
              <div class="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100"><Clock3 class="h-4 w-4 text-teal-700 dark:text-teal-400" />Simulacro completo</div>
              <p class="mt-1.5 text-sm text-slate-600 dark:text-slate-300">4 h 30 min (270 min) sin receso. Cierre automático al agotar el tiempo.</p>
            </button>
            <button type="button" class="mode-card" :class="config.mode === 'practica' ? 'mode-card-active' : ''" :aria-pressed="config.mode === 'practica'" @click="setMode('practica')">
              <div class="flex items-center gap-2 font-semibold text-slate-900 dark:text-slate-100"><BookOpenCheck class="h-4 w-4 text-teal-700 dark:text-teal-400" />Práctica por área/módulo</div>
              <p class="mt-1.5 text-sm text-slate-600 dark:text-slate-300">Sin límite obligatorio. Puedes pausar, reanudar y limpiar respuestas.</p>
            </button>
          </div>
        </div>

        <div class="mt-6">
          <p class="step-title">2. Perfil rápido</p>
          <div class="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <button
              v-for="profile in QUICK_PROFILES"
              :key="profile.id"
              type="button"
              class="rounded-xl border px-3.5 py-2.5 text-left transition"
              :class="JSON.stringify([...selectedModules].sort()) === JSON.stringify([...profile.moduleIds].sort())
                ? 'border-teal-600 bg-teal-50 dark:border-teal-500 dark:bg-teal-950/40'
                : 'border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800'"
              @click="applyProfile(profile.id)"
            >
              <p class="text-sm font-medium text-slate-900 dark:text-slate-100">{{ profile.name }}</p>
              <p class="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{{ profile.description }}</p>
            </button>
          </div>
        </div>

        <div class="mt-6">
          <div class="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p class="step-title">3. Módulos disciplinares</p>
              <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Elige <strong class="font-semibold text-slate-800 dark:text-slate-100">2 módulos específicos</strong> (24 reactivos c/u), <strong class="font-semibold text-slate-800 dark:text-slate-100">Premedicina</strong> sola (48) o el <strong class="font-semibold text-slate-800 dark:text-slate-100">par de módulos generales</strong>.</p>
            </div>
            <p class="text-xs font-medium text-slate-500 dark:text-slate-400">Seleccionados: {{ selectedModules.length }}</p>
          </div>

          <div class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div class="inline-flex self-start rounded-lg border border-slate-200 p-0.5 text-xs dark:border-slate-700" role="group" aria-label="Filtrar módulos">
              <button
                v-for="f in filterOptions"
                :key="f.id"
                type="button"
                class="rounded-md px-3 py-1.5 font-medium transition"
                :class="moduleFilter === f.id ? 'bg-teal-700 text-white' : 'text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white'"
                :aria-pressed="moduleFilter === f.id"
                @click="moduleFilter = f.id"
              >{{ f.label }}</button>
            </div>
            <label class="relative block sm:w-60">
              <span class="sr-only">Buscar módulo</span>
              <Search class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input v-model="moduleSearch" type="search" placeholder="Buscar módulo…" class="w-full rounded-lg border border-slate-300 bg-white py-1.5 pl-8 pr-3 text-sm text-slate-900 outline-none focus:border-teal-500 focus:ring-2 focus:ring-teal-100 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-100 dark:focus:ring-teal-900/40" />
            </label>
          </div>

          <div class="mt-3 grid gap-2.5 md:grid-cols-2 xl:grid-cols-3">
            <label
              v-for="mod in visibleModules"
              :key="mod.id"
              class="flex gap-2.5 rounded-xl border px-3 py-2.5 transition"
              :class="[
                selectedModules.includes(mod.id) ? 'border-teal-600 bg-teal-50 ring-1 ring-teal-600 dark:border-teal-500 dark:bg-teal-950/40 dark:ring-teal-500' : 'border-slate-200 bg-white dark:border-slate-700 dark:bg-slate-900',
                isModuleDisabled(mod.id) ? 'cursor-not-allowed opacity-50' : 'cursor-pointer hover:border-slate-300 dark:hover:border-slate-500',
              ]"
            >
              <input
                type="checkbox"
                class="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                :checked="selectedModules.includes(mod.id)"
                :disabled="isModuleDisabled(mod.id)"
                @change="toggleModule(mod.id)"
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-start justify-between gap-2">
                  <span class="text-sm font-medium leading-snug text-slate-900 dark:text-slate-50">{{ mod.name }}</span>
                  <span class="shrink-0 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{{ mod.officialQuestionCount }}</span>
                </div>
                <p class="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">{{ mod.description }}</p>
                <div v-if="mod.type === 'general' || !hasSample(mod) || moduleHint(mod)" class="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span v-if="mod.type === 'general'" class="badge border-violet-200 text-violet-700 dark:border-violet-800 dark:text-violet-300">General</span>
                  <span v-if="!hasSample(mod)" class="badge border-slate-200 text-slate-500 dark:border-slate-700 dark:text-slate-400">Sin muestra</span>
                  <span v-if="moduleHint(mod)" class="text-[11px] text-slate-500 dark:text-slate-400">{{ moduleHint(mod) }}</span>
                </div>
              </div>
            </label>
          </div>
          <p v-if="visibleModules.length === 0" class="mt-3 rounded-lg border border-dashed border-slate-300 px-4 py-6 text-center text-sm text-slate-500 dark:border-slate-700 dark:text-slate-400">Ningún módulo coincide con el filtro.</p>

          <div class="mt-3 rounded-lg border px-4 py-2.5 text-sm" role="status" :class="validation.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'">
            {{ validation.message }}
          </div>
        </div>
      </section>

      <!-- Columna derecha: resumen y acción, siempre visible en escritorio -->
      <aside class="space-y-4 lg:sticky lg:top-[84px]">
        <div class="card p-5">
          <h2 class="font-semibold text-slate-900 dark:text-slate-100">Tu selección</h2>
          <dl class="mt-3 space-y-2 text-sm">
            <div class="flex justify-between gap-3"><dt class="text-slate-500 dark:text-slate-400">Modo</dt><dd class="text-right font-medium text-slate-800 dark:text-slate-100">{{ config.mode === 'simulacro' ? 'Simulacro (270 min)' : 'Práctica' }}</dd></div>
            <div class="flex justify-between gap-3"><dt class="text-slate-500 dark:text-slate-400">Módulos</dt><dd class="text-right font-medium text-slate-800 dark:text-slate-100">{{ selectedModuleDetails.length ? selectedModuleDetails.map(m => m?.name).join(' + ') : 'Sin seleccionar' }}</dd></div>
          </dl>

          <div class="mt-4 space-y-2">
            <label class="toggle-row">
              <input type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600" :checked="config.includeEnglish" @change="store.updateSetupDraft({ includeEnglish: !config.includeEnglish })" />
              <span>
                <span class="block text-sm font-medium text-slate-900 dark:text-slate-100">Incluir Inglés diagnóstico (B1)</span>
                <span class="block text-xs text-slate-600 dark:text-slate-400">30 reactivos. No cuenta para el puntaje global.</span>
              </span>
            </label>
            <label class="toggle-row">
              <input type="checkbox" class="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-700 focus:ring-teal-600" :checked="config.simulateAccess" @change="store.updateSetupDraft({ simulateAccess: !config.simulateAccess })" />
              <span>
                <span class="block text-sm font-medium text-slate-900 dark:text-slate-100">Simular pantalla de acceso</span>
                <span class="block text-xs text-slate-600 dark:text-slate-400">Folio, confirmación de datos y aviso previo.</span>
              </span>
            </label>
          </div>

          <p v-if="localError" role="alert" class="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">{{ localError }}</p>

          <button type="button" class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-teal-700 px-5 py-3 text-sm font-semibold text-white transition hover:bg-teal-800 disabled:cursor-not-allowed disabled:opacity-60" :disabled="submitting" @click="start">
            <LoaderCircle v-if="submitting" class="h-4 w-4 animate-spin" />
            <Play v-else class="h-4 w-4" />
            {{ submitting ? 'Preparando…' : 'Iniciar simulacro' }}
          </button>
          <p v-if="!auth.isAuthenticated" class="mt-2 text-center text-xs text-slate-500 dark:text-slate-400">Te pediremos iniciar sesión; tu selección se conserva.</p>
          <button v-if="store.hasActiveAttempt" type="button" class="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700" @click="resume">
            <RotateCcw class="h-4 w-4" />
            Retomar intento guardado
          </button>
          <button v-if="store.attempt || store.lastResult" type="button" class="mt-2 w-full text-center text-xs font-medium text-slate-500 underline underline-offset-2 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200" @click="resetAll">
            Borrar intento guardado
          </button>
        </div>

        <details class="card group">
          <summary class="flex cursor-pointer list-none items-center justify-between px-5 py-3.5 text-sm font-semibold text-slate-900 dark:text-slate-100">
            Estructura oficial (referencia)
            <ChevronDown class="h-4 w-4 text-slate-500 transition group-open:rotate-180" />
          </summary>
          <ul class="space-y-2 border-t border-slate-100 px-5 py-3.5 text-sm dark:border-slate-800">
            <li v-for="area in TRANSVERSAL_AREAS" :key="area.id">
              <div class="flex justify-between gap-2"><span class="font-medium text-slate-800 dark:text-slate-100">{{ area.name }}</span><span class="text-xs font-semibold text-slate-500 dark:text-slate-400">{{ area.officialQuestionCount }}</span></div>
              <p class="text-xs text-slate-500 dark:text-slate-400">{{ area.breakdown.map(b => `${b.label} ${b.count}`).join(' · ') }}</p>
            </li>
            <li>
              <div class="flex justify-between gap-2"><span class="font-medium text-slate-800 dark:text-slate-100">Módulos disciplinares</span><span class="text-xs font-semibold text-slate-500 dark:text-slate-400">48</span></div>
            </li>
            <li>
              <div class="flex justify-between gap-2"><span class="font-medium text-orange-700 dark:text-orange-300">{{ ENGLISH_AREA.name }}</span><span class="text-xs font-semibold text-orange-600 dark:text-orange-300">{{ ENGLISH_AREA.officialQuestionCount }}</span></div>
              <p class="text-xs text-slate-500 dark:text-slate-400">Diagnóstico. No suma al puntaje global.</p>
            </li>
          </ul>
        </details>

        <div class="flex gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-600 dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-300">
          <TriangleAlert class="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p><span class="font-semibold text-slate-800 dark:text-slate-100">Aviso importante:</span> simulador independiente, no afiliado al Ceneval. La calificación es orientativa y no corresponde a la fórmula psicométrica oficial.</p>
        </div>
      </aside>
    </div>
  </main>
</template>

<style scoped>
@reference "../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900; }
.step-title { @apply text-sm font-semibold text-slate-800 dark:text-slate-100; }
.mode-card { @apply rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:hover:bg-slate-800; }
.mode-card-active { @apply border-teal-600 bg-teal-50 ring-1 ring-teal-600 dark:border-teal-500 dark:bg-teal-950/40 dark:ring-teal-500; }
.badge { @apply rounded-md border px-1.5 py-px text-[10px] font-medium uppercase tracking-wide; }
.toggle-row { @apply flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800/60 dark:hover:border-slate-600; }
summary::-webkit-details-marker { display: none; }
</style>
