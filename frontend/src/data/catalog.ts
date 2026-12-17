import type { AreaDefinition, ModuleDefinition, QuickProfile } from '../types/exam'

export const TRANSVERSAL_AREAS: AreaDefinition[] = [
  {
    id: 'lectora',
    name: 'Comprensión lectora',
    kind: 'transversal',
    description: 'Evalúa la capacidad de comprender, interpretar y evaluar textos.',
    officialQuestionCount: 30,
    breakdown: [
      { label: 'Ámbito de estudio', count: 12 },
      { label: 'Ámbito literario', count: 12 },
      { label: 'Ámbito de participación social', count: 6 },
    ],
    color: '#0f766e',
  },
  {
    id: 'redaccion',
    name: 'Redacción indirecta',
    kind: 'transversal',
    description: 'Evalúa la capacidad de identificar pasajes textuales que cumplen con convenciones gramaticales, semánticas y ortográficas.',
    officialQuestionCount: 30,
    breakdown: [
      { label: 'Estudio', count: 15 },
      { label: 'Participación social', count: 15 },
    ],
    color: '#7c3aed',
  },
  {
    id: 'matematica',
    name: 'Pensamiento matemático',
    kind: 'transversal',
    description: 'Evalúa la comprensión y aplicación de las matemáticas para la resolución de problemas.',
    officialQuestionCount: 30,
    breakdown: [
      { label: 'Comprensión de lo matemático', count: 18 },
      { label: 'Matematización', count: 12 },
    ],
    color: '#2563eb',
  },
]

export const ENGLISH_AREA: AreaDefinition = {
  id: 'ingles',
  name: 'Inglés (diagnóstico B1)',
  kind: 'diagnostico',
  description: 'Diagnóstico de nivel B1. No cuenta para el puntaje global.',
  officialQuestionCount: 30,
  breakdown: [
    { label: 'Comprensión lectora', count: 15 },
    { label: 'Redacción indirecta', count: 15 },
  ],
  color: '#ea580c',
}

export const DISCIPLINARY_MODULES: ModuleDefinition[] = [
  { id: 'administracion', name: 'Administración', type: 'especifico', officialQuestionCount: 24, description: 'Organización, gestión y procesos administrativos.', available: false },
  { id: 'aritmetica', name: 'Aritmética', type: 'especifico', officialQuestionCount: 24, description: 'Operaciones, números y razonamiento aritmético.', available: false },
  { id: 'biologia', name: 'Biología', type: 'especifico', officialQuestionCount: 24, description: 'Seres vivos, células y procesos biológicos.', available: false },
  { id: 'calculo', name: 'Cálculo diferencial e integral', type: 'especifico', officialQuestionCount: 24, description: 'Límites, derivadas e integrales.', available: true },
  { id: 'salud', name: 'Ciencias de la salud', type: 'especifico', officialQuestionCount: 24, description: 'Bases de salud, prevención y cuidado.', available: false },
  { id: 'derecho', name: 'Derecho', type: 'especifico', officialQuestionCount: 24, description: 'Fundamentos jurídicos y normas.', available: false },
  { id: 'economia', name: 'Economía', type: 'especifico', officialQuestionCount: 24, description: 'Conceptos económicos y mercados.', available: false },
  { id: 'filosofia', name: 'Filosofía', type: 'especifico', officialQuestionCount: 24, description: 'Pensamiento, argumentación y corrientes filosóficas.', available: false },
  { id: 'fisica', name: 'Física', type: 'especifico', officialQuestionCount: 24, description: 'Mecánica, ondas, energía y electromagnetismo.', available: true },
  { id: 'historia', name: 'Historia', type: 'especifico', officialQuestionCount: 24, description: 'Procesos históricos y análisis de fuentes.', available: false },
  { id: 'literatura', name: 'Literatura', type: 'especifico', officialQuestionCount: 24, description: 'Géneros, análisis y obras literarias.', available: false },
  { id: 'mate-financieras', name: 'Matemáticas financieras', type: 'especifico', officialQuestionCount: 24, description: 'Interés, anualidades y decisiones financieras.', available: false },
  { id: 'premedicina', name: 'Premedicina', type: 'especifico', officialQuestionCount: 48, description: 'Bases para estudios médicos. No se combina con otros módulos.', available: false },
  { id: 'prob-estadistica', name: 'Probabilidad y estadística', type: 'especifico', officialQuestionCount: 24, description: 'Datos, probabilidad y análisis estadístico.', available: false },
  { id: 'psicologia', name: 'Psicología', type: 'especifico', officialQuestionCount: 24, description: 'Conducta, procesos mentales y bases psicológicas.', available: false },
  { id: 'quimica', name: 'Química', type: 'especifico', officialQuestionCount: 24, description: 'Materia, reacciones y estructura química.', available: false },
  { id: 'ciencias-experimentales', name: 'Ciencias experimentales (módulo general)', type: 'general', officialQuestionCount: 24, description: 'Enfoque integral de ciencias experimentales. Solo se combina con Ciencias sociales.', available: false },
  { id: 'ciencias-sociales', name: 'Ciencias sociales (módulo general)', type: 'general', officialQuestionCount: 24, description: 'Enfoque integral de ciencias sociales. Solo se combina con Ciencias experimentales.', available: false },
]

export const QUICK_PROFILES: QuickProfile[] = [
  { id: 'ingenieria', name: 'Ingeniería', description: 'Cálculo + Física', moduleIds: ['calculo', 'fisica'], includeEnglish: false },
  { id: 'salud', name: 'Salud', description: 'Premedicina (48 reactivos)', moduleIds: ['premedicina'], includeEnglish: false },
  { id: 'general', name: 'Ciencias (general)', description: 'Ciencias experimentales + Ciencias sociales', moduleIds: ['ciencias-experimentales', 'ciencias-sociales'], includeEnglish: false },
  { id: 'derecho-admin', name: 'Derecho / Admin', description: 'Derecho + Administración', moduleIds: ['derecho', 'administracion'], includeEnglish: false },
]

export function getModuleById(id: string) {
  return DISCIPLINARY_MODULES.find((m) => m.id === id)
}

export function validateModuleSelection(moduleIds: string[]): { ok: boolean; message: string } {
  const modules = moduleIds.map(getModuleById).filter((m): m is ModuleDefinition => !!m)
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
