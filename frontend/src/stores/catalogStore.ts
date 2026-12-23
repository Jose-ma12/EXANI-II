import { defineStore } from 'pinia'
import { examService } from '../services/examService'
import type { ApiCatalogArea } from '../types/api'
import type { AreaDefinition, ModuleDefinition } from '../types/exam'

export type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error'

function toArea(a: ApiCatalogArea): AreaDefinition {
  return {
    id: a.slug,
    name: a.name,
    kind: a.kind,
    description: a.description,
    officialQuestionCount: a.questionQuota,
    breakdown: a.breakdown.map((b) => ({ label: b.label, count: b.count })),
  }
}

function toModule(a: ApiCatalogArea): ModuleDefinition {
  return {
    id: a.slug,
    name: a.name,
    type: a.isGeneral ? 'general' : 'especifico',
    officialQuestionCount: a.questionQuota,
    description: a.description,
    available: a.availableQuestions > 0,
  }
}

/**
 * Areas, modules and quotas come from /api/catalog (the backend catalog is the single source of truth).
 * Loaded once per session; `load()` can be called again after an error.
 */
export const useCatalogStore = defineStore('catalog', {
  state: () => ({
    status: 'idle' as CatalogStatus,
    error: '',
    transversalAreas: [] as AreaDefinition[],
    englishArea: null as AreaDefinition | null,
    modules: [] as ModuleDefinition[],
    // Subareas of every area and module, for narrowing a practice
    subareas: {} as Record<string, { slug: string; label: string }[]>,
  }),

  getters: {
    moduleById: (state) => (id: string) => state.modules.find((m) => m.id === id),
    /** Name of any selectable slug: a module, a transversal area or English. */
    areaName: (state) => (id: string) => state.modules.find((m) => m.id === id)?.name
      ?? state.transversalAreas.find((a) => a.id === id)?.name
      ?? (state.englishArea?.id === id ? state.englishArea.name : undefined),
    /** Questions of the disciplinary part: 48 for two modules or Premedicina. */
    moduleQuestionCount: (state) => {
      const premed = state.modules.find((m) => m.id === 'premedicina')
      return premed?.officialQuestionCount ?? 48
    },
  },

  actions: {
    async load(force = false) {
      if (this.status === 'loading' || (this.status === 'ready' && !force)) return
      this.status = 'loading'
      this.error = ''
      try {
        const cat = await examService.getCatalog()
        this.transversalAreas = cat.areas.map(toArea)
        this.englishArea = cat.englishArea ? toArea(cat.englishArea) : null
        this.modules = cat.modules.map(toModule)
        this.subareas = Object.fromEntries([...cat.areas, ...cat.modules, ...(cat.englishArea ? [cat.englishArea] : [])]
          .map((a) => [a.slug, a.breakdown.map((b) => ({ slug: b.slug, label: b.label }))]))
        this.status = 'ready'
      } catch (err) {
        this.error = err instanceof Error && err.message ? err.message : 'No se pudo cargar el catálogo.'
        this.status = 'error'
      }
    },
  },
})
