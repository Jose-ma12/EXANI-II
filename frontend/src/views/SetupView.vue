<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import { BookOpenCheck, ChevronDown, Clock3, LoaderCircle, Play, RotateCcw, Search, TriangleAlert } from '@lucide/vue'
import { QUICK_PROFILES, validateModuleSelection } from '../data/catalog'
import { useCatalogStore } from '../stores/catalogStore'
import { useExamStore } from '../stores/examStore'
import { useAuthStore } from '../stores/authStore'
import type { ExamMode, ModuleDefinition } from '../types/exam'
import { confirmReplaceActive } from '../utils/confirmReplace'

const router = useRouter()
const store = useExamStore()
const auth = useAuthStore()
const catalog = useCatalogStore()
const getModuleById = (id: string) => catalog.moduleById(id)

const localError = ref('')
const submitting = ref(false)

const config = computed(() => store.setupDraft)
const selectedModules = computed(() => config.value.moduleIds)
const isPractice = computed(() => config.value.mode === 'practica')
const validation = computed(() => validateModuleSelection(config.value.moduleIds, catalog.modules, config.value.mode))
const selectedNames = computed(() => config.value.moduleIds.map((id) => catalog.areaName(id)).filter(Boolean))
// A practice can also take the transversal areas and English, each as one more area
const practiceAreas = computed(() => [...catalog.transversalAreas, ...(catalog.englishArea ? [catalog.englishArea] : [])])

function setMode(mode: ExamMode) {
  changeNote.value = ''
  store.updateSetupDraft({ mode })
}

function applyProfile(profileId: string) {
  const profile = QUICK_PROFILES.find((p) => p.id === profileId)
  if (!profile) return
  changeNote.value = ''
  store.updateSetupDraft({ moduleIds: [...profile.moduleIds], includeEnglish: profile.includeEnglish })
}

// What a choice replaced in the simulacro, announced in the role="status" message
const changeNote = ref('')
const namesOf = (ids: string[]) => ids.map((id) => catalog.areaName(id) ?? id).join(' y ')

/**
 * Practice: any combination. Simulacro: no card is ever disabled; a choice replaces what does not fit with it
 * (a third specific replaces the oldest one, Premedicina replaces everything, a general marks the pair and a
 * specific drops Premedicina or the pair).
 */
function toggleModule(moduleId: string) {
  changeNote.value = ''
  const selected = [...selectedModules.value]
  if (isPractice.value) {
    store.updateSetupDraft({ moduleIds: selected.includes(moduleId) ? selected.filter((x) => x !== moduleId) : [...selected, moduleId] })
    return
  }
  const mod = getModuleById(moduleId)
  if (!mod) return
  const generals = catalog.modules.filter((m) => m.type === 'general').map((m) => m.id)
  if (selected.includes(moduleId)) {
    // The generals only go together, so unchecking one drops the pair
    store.updateSetupDraft({ moduleIds: mod.type === 'general' ? selected.filter((x) => !generals.includes(x)) : selected.filter((x) => x !== moduleId) })
    return
  }
  let next: string[]
  let removed: string[] = []
  if (moduleId === 'premedicina') {
    next = ['premedicina']
    removed = selected
    if (removed.length) changeNote.value = `Premedicina se presenta sola: se quitó ${namesOf(removed)}.`
  } else if (mod.type === 'general') {
    next = [...generals]
    removed = selected.filter((x) => !generals.includes(x))
    changeNote.value = removed.length
      ? `Los módulos generales van juntos: se quitó ${namesOf(removed)} y se marcó el par.`
      : 'Los módulos generales van juntos: se marcaron ambos.'
  } else {
    const specifics = selected.filter((x) => x !== 'premedicina' && !generals.includes(x))
    removed = selected.filter((x) => !specifics.includes(x))
    if (removed.length) changeNote.value = `${namesOf(removed)} no se combina con módulos específicos: se quitó.`
    if (specifics.length >= 2) {
      const oldest = specifics.shift()!
      changeNote.value = `En simulacro van 2 módulos específicos: ${catalog.areaName(moduleId) ?? moduleId} reemplazó a ${namesOf([oldest])}.`
    }
    next = [...specifics, moduleId]
  }
  store.updateSetupDraft({ moduleIds: next })
}

// Module groups of the setup screen; a module missing from them goes to "Otros"
const MODULE_GROUPS = [
  { id: 'exactas', title: 'Exactas', ids: ['aritmetica', 'calculo', 'fisica', 'prob-estadistica', 'quimica'] },
  { id: 'salud', title: 'Salud y biológicas', ids: ['biologia', 'salud', 'premedicina'] },
  { id: 'sociales', title: 'Sociales y humanidades', ids: ['derecho', 'filosofia', 'historia', 'literatura', 'psicologia'] },
  { id: 'economicas', title: 'Económico-administrativas', ids: ['administracion', 'economia', 'mate-financieras'] },
  { id: 'generales', title: 'Generales', ids: ['ciencias-experimentales', 'ciencias-sociales'] },
]
const groupedModules = computed(() => {
  const known = new Set(MODULE_GROUPS.flatMap((g) => g.ids))
  return [...MODULE_GROUPS, { id: 'otros', title: 'Otros', ids: visibleModules.value.filter((m) => !known.has(m.id)).map((m) => m.id) }]
    .map((g) => ({ ...g, modules: visibleModules.value.filter((m) => g.ids.includes(m.id)) }))
    .filter((g) => g.modules.length)
})
// Below 1024 px the groups fold; the ones with a selection start open (a click overrides it)
const groupToggles = ref<Record<string, boolean>>({})
function isGroupOpen(group: { id: string; ids: string[] }) {
  return groupToggles.value[group.id] ?? group.ids.some((id) => selectedModules.value.includes(id))
}
function toggleGroup(group: { id: string; ids: string[] }) {
  groupToggles.value = { ...groupToggles.value, [group.id]: !isGroupOpen(group) }
}

// Practice: subareas narrowed per area ("area/subarea" keys; none listed = all) and a total question limit
const LIMIT_OPTIONS: { value: number | null; label: string }[] = [{ value: 10, label: '10' }, { value: 20, label: '20' }, { value: null, label: 'Todas' }]
const keysOf = (areaId: string) => (config.value.subareaSlugs ?? []).filter((k) => k.startsWith(`${areaId}/`))
function isSubareaOn(areaId: string, subSlug: string) {
  const keys = keysOf(areaId)
  return !keys.length || keys.includes(`${areaId}/${subSlug}`)
}
function toggleSubarea(areaId: string, subSlug: string) {
  const all = (catalog.subareas[areaId] ?? []).map((s) => `${areaId}/${s.slug}`)
  const current = new Set(keysOf(areaId).length ? keysOf(areaId) : all)
  const key = `${areaId}/${subSlug}`
  if (current.has(key)) {
    // At least one subarea stays: the checkbox simply keeps its mark
    if (current.size === 1) return
    current.delete(key)
  } else current.add(key)
  const others = (config.value.subareaSlugs ?? []).filter((k) => !k.startsWith(`${areaId}/`))
  store.updateSetupDraft({ subareaSlugs: current.size === all.length ? others : [...others, ...current] })
}

// Modules, quotas and live availability come from /api/catalog
onMounted(() => { void catalog.load() })
function hasSample(mod: ModuleDefinition) {
  return mod.available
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
  return catalog.modules.filter((m) => {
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
  if (!confirmReplaceActive(store.hasActiveAttempt)) return
  if (store.setupDraft.simulateAccess) {
    // The attempt is created when the instructions are closed, so the access screens do not use exam time
    store.updateAccessDraft({ accepted: false, sessionSelected: false })
    await router.push('/acceso')
    return
  }
  submitting.value = true
  try {
    // Warnings stay in the store and are shown in the exam
    await store.startNewAttempt()
    await router.push('/examen')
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
  <!-- Bottom padding below 1024 px so the fixed bar never covers the last content -->
  <main class="mx-auto max-w-[1320px] px-4 pb-32 pt-6 sm:px-6 sm:pt-8 lg:pb-8">
    <!-- Two clear entries: the full simulation or a practice -->
    <div class="mb-6 grid gap-3 sm:grid-cols-2" role="group" aria-label="¿Qué quieres hacer?">
      <button type="button" class="mode-card" :class="config.mode === 'simulacro' ? 'mode-card-active' : ''" :aria-pressed="config.mode === 'simulacro'" @click="setMode('simulacro')">
        <div class="flex items-center gap-2 text-lg font-semibold text-text-primary dark:text-text-primary"><Clock3 class="h-5 w-5 text-brand-700 dark:text-brand-400" />Simulacro</div>
        <p class="mt-1.5 text-sm text-slate-600 dark:text-slate-300">Examen completo: 4 h 30 min (270 min) sin receso, con cierre automático.</p>
      </button>
      <button type="button" class="mode-card" :class="config.mode === 'practica' ? 'mode-card-active' : ''" :aria-pressed="config.mode === 'practica'" @click="setMode('practica')">
        <div class="flex items-center gap-2 text-lg font-semibold text-text-primary dark:text-text-primary"><BookOpenCheck class="h-5 w-5 text-brand-700 dark:text-brand-400" />Practicar</div>
        <p class="mt-1.5 text-sm text-slate-600 dark:text-slate-300">Por área, subárea o módulo, sin límite obligatorio. Puedes pausar y limpiar respuestas.</p>
      </button>
    </div>
    <div class="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
      <!-- Columna izquierda: configuración -->
      <section class="card p-5 sm:p-6">
        <h1 class="text-xl font-semibold text-text-primary dark:text-text-primary">{{ isPractice ? 'Configura tu práctica' : 'Configura tu simulacro' }}</h1>
        <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">{{ isPractice ? 'Elige las áreas o módulos que quieres practicar.' : 'Elige los módulos disciplinares; las áreas transversales se incluyen siempre.' }} El banco actual es una muestra inicial con reactivos originales.</p>

        <div v-if="!isPractice" class="mt-6">
          <p class="step-title">1. Perfil rápido</p>
          <div class="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
            <button
              v-for="profile in QUICK_PROFILES"
              :key="profile.id"
              type="button"
              class="rounded-xl border px-3.5 py-2.5 text-left transition"
              :class="JSON.stringify([...selectedModules].sort()) === JSON.stringify([...profile.moduleIds].sort())
                ? 'border-brand-600 bg-brand-50 dark:border-brand-500 dark:bg-brand-950/40'
                : 'border-slate-200 bg-white hover:bg-app dark:border-border-subtle dark:bg-surface dark:hover:bg-slate-800'"
              @click="applyProfile(profile.id)"
            >
              <p class="text-sm font-medium text-text-primary dark:text-text-primary">{{ profile.name }}</p>
              <p class="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{{ profile.description }}</p>
            </button>
          </div>
        </div>

        <div v-if="isPractice && catalog.status === 'ready'" class="mt-6">
          <p class="step-title">1. Áreas</p>
          <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Elige una o más áreas; puedes combinarlas con módulos.</p>
          <div class="mt-3 grid gap-2.5 md:grid-cols-2 xl:grid-cols-4">
            <label
              v-for="area in practiceAreas"
              :key="area.id"
              class="flex cursor-pointer gap-2.5 rounded-xl border px-3 py-2.5 transition hover:border-border-subtle dark:hover:border-slate-500"
              :class="selectedModules.includes(area.id) ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600 dark:border-brand-500 dark:bg-brand-950/40 dark:ring-brand-500' : 'border-slate-200 bg-white dark:border-border-subtle dark:bg-surface'"
            >
              <input type="checkbox" class="mt-0.5 h-4 w-4 shrink-0 rounded border-border-subtle text-brand-700 focus:ring-brand-600" :checked="selectedModules.includes(area.id)" @change="toggleModule(area.id)" />
              <div class="min-w-0 flex-1">
                <div class="flex items-start justify-between gap-2">
                  <span class="text-sm font-medium leading-snug text-text-primary dark:text-slate-50">{{ area.name }}</span>
                  <span class="shrink-0 text-[11px] font-semibold text-slate-500 dark:text-text-secondary">{{ area.officialQuestionCount }}</span>
                </div>
                <p class="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">{{ area.kind === 'diagnostico' ? 'Diagnóstico: no suma al puntaje global.' : area.description }}</p>
              </div>
            </label>
          </div>
        </div>

        <div class="mt-6">
          <div class="flex flex-wrap items-end justify-between gap-2">
            <div>
              <p class="step-title">2. {{ isPractice ? 'Módulos' : 'Módulos disciplinares' }}</p>
              <p v-if="isPractice" class="mt-1 text-sm text-slate-600 dark:text-slate-300">Cualquier combinación: un módulo, varios o ninguno si ya elegiste un área.</p>
              <p v-else class="mt-1 text-sm text-slate-600 dark:text-slate-300">Elige <strong class="font-semibold text-slate-800 dark:text-text-primary">2 módulos específicos</strong> (24 reactivos c/u), <strong class="font-semibold text-slate-800 dark:text-text-primary">Premedicina</strong> sola (48) o el <strong class="font-semibold text-slate-800 dark:text-text-primary">par de módulos generales</strong>.</p>
            </div>
            <p class="text-xs font-medium text-slate-500 dark:text-text-secondary">Seleccionados: {{ selectedModules.length }}</p>
          </div>

          <div class="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div class="inline-flex self-start rounded-lg border border-slate-200 p-0.5 text-xs dark:border-border-subtle" role="group" aria-label="Filtrar módulos">
              <button
                v-for="f in filterOptions"
                :key="f.id"
                type="button"
                class="rounded-md px-3 py-1.5 font-medium transition"
                :class="moduleFilter === f.id ? 'bg-brand-700 text-on-primary' : 'text-slate-600 hover:text-text-primary dark:text-slate-300 dark:hover:text-on-primary'"
                :aria-pressed="moduleFilter === f.id"
                @click="moduleFilter = f.id"
              >{{ f.label }}</button>
            </div>
            <label class="relative block sm:w-60">
              <span class="sr-only">Buscar módulo</span>
              <Search class="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input v-model="moduleSearch" type="search" placeholder="Buscar módulo…" class="w-full rounded-lg border border-border-subtle bg-white py-1.5 pl-8 pr-3 text-sm text-text-primary outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-100 dark:border-border-subtle dark:bg-slate-950 dark:text-text-primary dark:focus:ring-brand-900/40" />
            </label>
          </div>

          <div v-if="catalog.status === 'loading' || catalog.status === 'idle'" class="mt-3 flex items-center justify-center gap-2 rounded-lg border border-dashed border-border-subtle px-4 py-6 text-sm text-slate-500 dark:border-border-subtle dark:text-text-secondary">
            <LoaderCircle class="h-4 w-4 animate-spin" /> Cargando módulos…
          </div>
          <div v-else-if="catalog.status === 'error'" role="alert" class="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-4 py-4 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
            <p>No se pudo cargar el catálogo de módulos. {{ catalog.error }}</p>
            <button type="button" class="mt-2 font-semibold underline underline-offset-2" @click="catalog.load(true)">Reintentar</button>
          </div>
          <div v-else class="mt-3 space-y-4">
            <section v-for="group in groupedModules" :key="group.id" :aria-labelledby="`grupo-${group.id}`">
              <h3 :id="`grupo-${group.id}`" class="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-text-secondary">
                <!-- Below 1024 px the heading folds its group; on desktop every group is open -->
                <button type="button" class="flex w-full items-center justify-between gap-2 py-1 text-left lg:pointer-events-none" :aria-expanded="isGroupOpen(group)" @click="toggleGroup(group)">
                  <span>{{ group.title }} <span class="font-normal normal-case tracking-normal">· {{ group.modules.filter((m) => selectedModules.includes(m.id)).length }}/{{ group.modules.length }}</span></span>
                  <ChevronDown class="h-4 w-4 transition lg:hidden" :class="isGroupOpen(group) ? 'rotate-180' : ''" />
                </button>
              </h3>
              <div class="mt-2 gap-2.5 md:grid-cols-2 xl:grid-cols-3 lg:grid" :class="isGroupOpen(group) ? 'grid' : 'hidden'">
            <label
              v-for="mod in group.modules"
              :key="mod.id"
              class="flex cursor-pointer gap-2.5 rounded-xl border px-3 py-2.5 transition hover:border-border-subtle dark:hover:border-slate-500"
              :class="selectedModules.includes(mod.id) ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600 dark:border-brand-500 dark:bg-brand-950/40 dark:ring-brand-500' : 'border-slate-200 bg-white dark:border-border-subtle dark:bg-surface'"
            >
              <input
                type="checkbox"
                class="mt-0.5 h-4 w-4 shrink-0 rounded border-border-subtle text-brand-700 focus:ring-brand-600"
                :checked="selectedModules.includes(mod.id)"
                @change="toggleModule(mod.id)"
              />
              <div class="min-w-0 flex-1">
                <div class="flex items-start justify-between gap-2">
                  <span class="text-sm font-medium leading-snug text-text-primary dark:text-slate-50">{{ mod.name }}</span>
                  <span class="shrink-0 text-[11px] font-semibold text-slate-500 dark:text-text-secondary">{{ mod.officialQuestionCount }}</span>
                </div>
                <p class="mt-0.5 line-clamp-2 text-xs text-slate-600 dark:text-slate-300">{{ mod.description }}</p>
                <div v-if="mod.type === 'general' || !hasSample(mod) || moduleHint(mod)" class="mt-1.5 flex flex-wrap items-center gap-1.5">
                  <span v-if="mod.type === 'general'" class="badge border-violet-200 text-violet-700 dark:border-violet-800 dark:text-violet-300">General</span>
                  <span v-if="!hasSample(mod)" class="badge border-slate-200 text-slate-500 dark:border-border-subtle dark:text-text-secondary">Sin muestra</span>
                  <span v-if="moduleHint(mod)" class="text-[11px] text-slate-500 dark:text-text-secondary">{{ moduleHint(mod) }}</span>
                </div>
              </div>
            </label>
              </div>
            </section>
          </div>
          <p v-if="catalog.status === 'ready' && visibleModules.length === 0" class="mt-3 rounded-lg border border-dashed border-border-subtle px-4 py-6 text-center text-sm text-slate-500 dark:border-border-subtle dark:text-text-secondary">Ningún módulo coincide con el filtro.</p>

          <div class="mt-3 rounded-lg border px-4 py-2.5 text-sm" role="status" :class="validation.ok ? 'border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-300' : 'border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200'">
            <p v-if="changeNote" class="font-medium">{{ changeNote }}</p>
            <p>{{ validation.message }}</p>
          </div>
        </div>
        <div v-if="isPractice && selectedModules.length" class="mt-6">
          <p class="step-title">3. Subáreas y cantidad</p>
          <p class="mt-1 text-sm text-slate-600 dark:text-slate-300">Por defecto entran todas las subáreas de cada área elegida. Las lecturas siempre entran completas.</p>
          <div class="mt-3 space-y-2.5">
            <fieldset v-for="id in selectedModules" :key="id" class="rounded-xl border border-slate-200 px-3 pb-2.5 pt-1 dark:border-border-subtle">
              <legend class="px-1 text-sm font-medium text-text-primary dark:text-text-primary">{{ catalog.areaName(id) ?? id }}</legend>
              <div class="flex flex-wrap gap-x-4 gap-y-1.5">
                <label v-for="sub in catalog.subareas[id] ?? []" :key="sub.slug" class="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 dark:text-slate-200">
                  <input type="checkbox" class="h-4 w-4 rounded border-border-subtle text-brand-700 focus:ring-brand-600" :checked="isSubareaOn(id, sub.slug)" @change="toggleSubarea(id, sub.slug); ($event.target as HTMLInputElement).checked = isSubareaOn(id, sub.slug)" />
                  {{ sub.label }}
                </label>
              </div>
            </fieldset>
          </div>
          <p id="limit-label" class="mt-4 text-sm font-medium text-text-primary dark:text-text-primary">Cantidad de reactivos</p>
          <div class="mt-2 inline-flex rounded-lg border border-slate-200 p-0.5 text-sm dark:border-border-subtle" role="group" aria-labelledby="limit-label">
            <button
              v-for="opt in LIMIT_OPTIONS"
              :key="opt.label"
              type="button"
              class="rounded-md px-4 py-1.5 font-medium transition"
              :class="(config.questionLimit ?? null) === opt.value ? 'bg-brand-700 text-on-primary' : 'text-slate-600 hover:text-text-primary dark:text-slate-300 dark:hover:text-on-primary'"
              :aria-pressed="(config.questionLimit ?? null) === opt.value"
              @click="store.updateSetupDraft({ questionLimit: opt.value })"
            >{{ opt.label }}</button>
          </div>
        </div>
      </section>

      <!-- Columna derecha: resumen y acción, siempre visible en escritorio -->
      <aside class="space-y-4 lg:sticky lg:top-[84px]">
        <div class="card p-5">
          <h2 class="font-semibold text-text-primary dark:text-text-primary">Tu selección</h2>
          <dl class="mt-3 space-y-2 text-sm">
            <div class="flex justify-between gap-3"><dt class="text-slate-500 dark:text-text-secondary">Modo</dt><dd class="text-right font-medium text-slate-800 dark:text-text-primary">{{ config.mode === 'simulacro' ? 'Simulacro (270 min)' : 'Práctica' }}</dd></div>
            <div class="flex justify-between gap-3"><dt class="text-slate-500 dark:text-text-secondary">{{ isPractice ? 'Áreas y módulos' : 'Módulos' }}</dt><dd class="text-right font-medium text-slate-800 dark:text-text-primary">{{ selectedNames.length ? selectedNames.join(' + ') : 'Sin seleccionar' }}</dd></div>
            <div v-if="isPractice" class="flex justify-between gap-3"><dt class="text-slate-500 dark:text-text-secondary">Reactivos</dt><dd class="text-right font-medium text-slate-800 dark:text-text-primary">{{ config.questionLimit ? `Hasta ${config.questionLimit}` : 'Todos los disponibles' }}</dd></div>
          </dl>

          <div class="mt-4 space-y-2">
            <label v-if="!isPractice" class="toggle-row">
              <input type="checkbox" class="mt-0.5 h-4 w-4 rounded border-border-subtle text-brand-700 focus:ring-brand-600" :checked="config.includeEnglish" @change="store.updateSetupDraft({ includeEnglish: !config.includeEnglish })" />
              <span>
                <span class="block text-sm font-medium text-text-primary dark:text-text-primary">Incluir Inglés diagnóstico (B1)</span>
                <span class="block text-xs text-slate-600 dark:text-text-secondary">30 reactivos. No cuenta para el puntaje global.</span>
              </span>
            </label>
            <label class="toggle-row">
              <input type="checkbox" class="mt-0.5 h-4 w-4 rounded border-border-subtle text-brand-700 focus:ring-brand-600" :checked="config.simulateAccess" @change="store.updateSetupDraft({ simulateAccess: !config.simulateAccess })" />
              <span>
                <span class="block text-sm font-medium text-text-primary dark:text-text-primary">Simular pantalla de acceso</span>
                <span class="block text-xs text-slate-600 dark:text-text-secondary">Folio, confirmación de datos y aviso previo.</span>
              </span>
            </label>
          </div>

          <p v-if="localError" role="alert" class="mt-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300">{{ localError }}</p>

          <button type="button" class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-brand-700 px-5 py-3 text-sm font-semibold text-on-primary transition hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60" :disabled="submitting" @click="start">
            <LoaderCircle v-if="submitting" class="h-4 w-4 animate-spin" />
            <Play v-else class="h-4 w-4" />
            {{ submitting ? 'Preparando…' : isPractice ? 'Iniciar práctica' : 'Iniciar simulacro' }}
          </button>
          <button v-if="store.hasActiveAttempt" type="button" class="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-border-subtle bg-white px-5 py-2.5 text-sm font-semibold text-slate-700 hover:bg-app dark:border-border-subtle dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700" @click="resume">
            <RotateCcw class="h-4 w-4" />
            Retomar intento guardado
          </button>
          <button v-if="store.attempt || store.lastResult" type="button" class="mt-2 w-full text-center text-xs font-medium text-slate-500 underline underline-offset-2 hover:text-slate-700 dark:text-text-secondary dark:hover:text-slate-200" @click="resetAll">
            Borrar intento guardado
          </button>
        </div>

        <details class="card group">
          <summary class="flex cursor-pointer list-none items-center justify-between px-5 py-3.5 text-sm font-semibold text-text-primary dark:text-text-primary">
            Estructura oficial (referencia)
            <ChevronDown class="h-4 w-4 text-slate-500 transition group-open:rotate-180" />
          </summary>
          <ul class="space-y-2 border-t border-slate-100 px-5 py-3.5 text-sm dark:border-border-subtle">
            <li v-if="catalog.status !== 'ready'" class="text-xs text-slate-500 dark:text-text-secondary">{{ catalog.status === 'error' ? 'No se pudo cargar la estructura.' : 'Cargando estructura…' }}</li>
            <li v-for="area in catalog.transversalAreas" :key="area.id">
              <div class="flex justify-between gap-2"><span class="font-medium text-slate-800 dark:text-text-primary">{{ area.name }}</span><span class="text-xs font-semibold text-slate-500 dark:text-text-secondary">{{ area.officialQuestionCount }}</span></div>
              <p class="text-xs text-slate-500 dark:text-text-secondary">{{ area.breakdown.map(b => `${b.label} ${b.count}`).join(' · ') }}</p>
            </li>
            <li>
              <div class="flex justify-between gap-2"><span class="font-medium text-slate-800 dark:text-text-primary">Módulos disciplinares</span><span class="text-xs font-semibold text-slate-500 dark:text-text-secondary">{{ catalog.moduleQuestionCount }}</span></div>
            </li>
            <li v-if="catalog.englishArea">
              <div class="flex justify-between gap-2"><span class="font-medium text-orange-700 dark:text-orange-300">{{ catalog.englishArea.name }}</span><span class="text-xs font-semibold text-orange-600 dark:text-orange-300">{{ catalog.englishArea.officialQuestionCount }}</span></div>
              <p class="text-xs text-slate-500 dark:text-text-secondary">Diagnóstico. No suma al puntaje global.</p>
            </li>
          </ul>
        </details>

        <div class="flex gap-2.5 rounded-2xl border border-slate-200 bg-app px-4 py-3 text-xs text-slate-600 dark:border-border-subtle dark:bg-surface/60 dark:text-slate-300">
          <TriangleAlert class="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <p><span class="font-semibold text-slate-800 dark:text-text-primary">Aviso importante:</span> simulador independiente, no afiliado al Ceneval. La calificación es orientativa y no corresponde a la fórmula psicométrica oficial.</p>
        </div>
      </aside>
    </div>

    <!-- Below 1024 px: summary and start button always visible -->
    <div class="fixed inset-x-0 bottom-0 z-30 border-t border-border-subtle bg-white/95 px-4 py-3 shadow-[0_-4px_12px_rgb(0_0_0/0.06)] backdrop-blur lg:hidden dark:bg-surface/95">
      <div class="mx-auto flex max-w-[1320px] items-center gap-3">
        <div class="min-w-0 flex-1 text-xs">
          <p class="font-semibold text-text-primary dark:text-text-primary">{{ isPractice ? 'Práctica' : 'Simulacro (270 min)' }}</p>
          <p class="truncate text-slate-600 dark:text-text-secondary" :class="validation.ok ? '' : 'text-amber-700 dark:text-amber-300'">{{ selectedNames.length ? selectedNames.join(' + ') : 'Sin seleccionar' }}</p>
        </div>
        <button type="button" class="inline-flex shrink-0 items-center gap-2 rounded-xl bg-brand-700 px-4 py-2.5 text-sm font-semibold text-on-primary hover:bg-brand-800 disabled:cursor-not-allowed disabled:opacity-60" :disabled="submitting" @click="start">
          <LoaderCircle v-if="submitting" class="h-4 w-4 animate-spin" />
          <Play v-else class="h-4 w-4" />
          {{ submitting ? 'Preparando…' : isPractice ? 'Iniciar práctica' : 'Iniciar simulacro' }}
        </button>
      </div>
    </div>
  </main>
</template>

<style scoped>
@reference "../style.css";
.card { @apply rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-border-subtle dark:bg-surface; }
.step-title { @apply text-sm font-semibold text-slate-800 dark:text-text-primary; }
.mode-card { @apply rounded-xl border border-slate-200 bg-white p-4 text-left transition hover:bg-app dark:border-border-subtle dark:bg-surface dark:hover:bg-slate-800 light:hover:border-brand-antique; }
.mode-card-active { @apply border-brand-600 bg-brand-50 ring-1 ring-brand-600 dark:border-brand-500 dark:bg-brand-950/40 dark:ring-brand-500 light:border-brand-navy! light:bg-brand-ivory/65 light:ring-brand-navy!; }
.badge { @apply rounded-md border px-1.5 py-px text-[10px] font-medium uppercase tracking-wide; }
.toggle-row { @apply flex cursor-pointer items-start gap-3 rounded-xl border border-slate-200 bg-app px-3 py-2.5 hover:border-border-subtle dark:border-border-subtle dark:bg-slate-800/60 dark:hover:border-slate-600; }
summary::-webkit-details-marker { display: none; }
</style>
