import type { ExamMode, ModuleDefinition, QuickProfile } from '../types/exam'

/*
 * Areas, modules and quotas are not repeated here: they come from /api/catalog (stores/catalogStore.ts).
 * This file only keeps UI presets and the selection rules shown before the server validates them.
 */

/** Areas only a practice selects: the simulacro always includes the transversal ones and has its own English switch. */
export const PRACTICE_ONLY_AREA_IDS = ['lectora', 'redaccion', 'matematica', 'ingles']

export const QUICK_PROFILES: QuickProfile[] = [
  { id: 'ingenieria', name: 'Ingeniería', description: 'Cálculo + Física', moduleIds: ['calculo', 'fisica'], includeEnglish: false },
  { id: 'salud', name: 'Salud', description: 'Premedicina (48 reactivos)', moduleIds: ['premedicina'], includeEnglish: false },
  { id: 'general', name: 'Ciencias (general)', description: 'Ciencias experimentales + Ciencias sociales', moduleIds: ['ciencias-experimentales', 'ciencias-sociales'], includeEnglish: false },
  { id: 'derecho-admin', name: 'Derecho / Admin', description: 'Derecho + Administración', moduleIds: ['derecho', 'administracion'], includeEnglish: false },
]

/**
 * Same rules as backend validateModuleSelection (examBuilder.ts), over the modules loaded from the catalog.
 * A practice takes any 1 or more areas (transversal, English or modules) without the pairing rules.
 */
export function validateModuleSelection(moduleIds: string[], catalog: ModuleDefinition[], mode: ExamMode = 'simulacro'): { ok: boolean; message: string } {
  if (mode === 'practica') {
    const count = new Set(moduleIds).size
    if (count === 0) return { ok: false, message: 'Selecciona al menos un área o módulo para practicar.' }
    return { ok: true, message: count === 1 ? 'Práctica de 1 área o módulo.' : `Práctica de ${count} áreas o módulos.` }
  }
  const modules = moduleIds.map((id) => catalog.find((m) => m.id === id)).filter((m): m is ModuleDefinition => !!m)
  if (modules.length === 0) {
    return { ok: false, message: 'Selecciona al menos una opción de módulos (o un perfil) para continuar.' }
  }
  const hasPremedicina = modules.some((m) => m.id === 'premedicina')
  const hasGeneral = modules.some((m) => m.type === 'general')
  const hasSpecific = modules.some((m) => m.type === 'especifico' && m.id !== 'premedicina')

  if (hasPremedicina) {
    if (modules.length !== 1) {
      return { ok: false, message: 'Premedicina vale 48 reactivos y no se puede combinar con ningún otro módulo.' }
    }
    return { ok: true, message: 'Selección válida: Premedicina (48 reactivos).' }
  }

  if (hasGeneral) {
    if (hasSpecific) {
      return { ok: false, message: 'Los módulos generales no se pueden mezclar con módulos específicos.' }
    }
    const ids = modules.map((m) => m.id).sort()
    const valid = ids.length === 2 && ids[0] === 'ciencias-experimentales' && ids[1] === 'ciencias-sociales'
    if (!valid) {
      return { ok: false, message: 'Los módulos generales solo pueden elegirse juntos: Ciencias experimentales + Ciencias sociales.' }
    }
    return { ok: true, message: 'Selección válida: módulos generales.' }
  }

  if (modules.length !== 2) {
    return { ok: false, message: 'Elige exactamente 2 módulos específicos (24 reactivos cada uno).' }
  }
  const unique = new Set(modules.map((m) => m.id))
  if (unique.size !== 2) {
    return { ok: false, message: 'Los módulos seleccionados deben ser distintos.' }
  }
  return { ok: true, message: 'Selección válida: 2 módulos específicos.' }
}
