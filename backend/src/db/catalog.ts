// Catálogo oficial de áreas, subáreas y módulos (datos puros, sin dependencias de base de datos).
// Lo usan el seed, el validador del banco de reactivos y las pruebas.

export type SeedSubarea = { slug: string; name: string; questionQuota: number }
export type SeedArea = {
  slug: string
  name: string
  kind: 'transversal' | 'modulo' | 'diagnostico'
  isModule: boolean
  isGeneral: boolean
  isStandalone: boolean
  isDiagnostic: boolean
  questionQuota: number
  description: string
  sortOrder: number
  subareas: SeedSubarea[]
}

export const OFFICIAL_AREAS: SeedArea[] = [
  {
    slug: 'lectora',
    name: 'Comprensión lectora',
    kind: 'transversal',
    isModule: false, isGeneral: false, isStandalone: false, isDiagnostic: false,
    questionQuota: 30,
    description: 'Evalúa la capacidad de comprender, interpretar y evaluar textos.',
    sortOrder: 1,
    subareas: [
      { slug: 'ambito-estudio', name: 'Ámbito de estudio', questionQuota: 12 },
      { slug: 'ambito-literario', name: 'Ámbito literario', questionQuota: 12 },
      { slug: 'ambito-participacion-social', name: 'Ámbito de participación social', questionQuota: 6 },
    ],
  },
  {
    slug: 'redaccion',
    name: 'Redacción indirecta',
    kind: 'transversal',
    isModule: false, isGeneral: false, isStandalone: false, isDiagnostic: false,
    questionQuota: 30,
    description: 'Evalúa la capacidad de identificar pasajes textuales que cumplen con convenciones gramaticales, semánticas y ortográficas.',
    sortOrder: 2,
    subareas: [
      { slug: 'estudio', name: 'Estudio', questionQuota: 15 },
      { slug: 'participacion-social', name: 'Participación social', questionQuota: 15 },
    ],
  },
  {
    slug: 'matematica',
    name: 'Pensamiento matemático',
    kind: 'transversal',
    isModule: false, isGeneral: false, isStandalone: false, isDiagnostic: false,
    questionQuota: 30,
    description: 'Evalúa la comprensión y aplicación de las matemáticas para la resolución de problemas.',
    sortOrder: 3,
    subareas: [
      { slug: 'comprension-matematica', name: 'Comprensión de lo matemático', questionQuota: 18 },
      { slug: 'matematizacion', name: 'Matematización', questionQuota: 12 },
    ],
  },
  {
    slug: 'ingles',
    name: 'Inglés (diagnóstico B1)',
    kind: 'diagnostico',
    isModule: false, isGeneral: false, isStandalone: false, isDiagnostic: true,
    questionQuota: 30,
    description: 'Diagnóstico de nivel B1. No cuenta para el puntaje global.',
    sortOrder: 4,
    subareas: [
      { slug: 'comprension-lectora', name: 'Comprensión lectora', questionQuota: 15 },
      { slug: 'redaccion-indirecta', name: 'Redacción indirecta', questionQuota: 15 },
    ],
  },
  // 16 específicos
  { slug: 'administracion', name: 'Administración', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Organización, gestión y procesos administrativos.', sortOrder: 10,
    subareas: [{ slug: 'fundamentos', name: 'Fundamentos', questionQuota: 10 }, { slug: 'proceso-administrativo', name: 'Proceso administrativo', questionQuota: 14 }] },
  { slug: 'aritmetica', name: 'Aritmética', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Operaciones, números y razonamiento aritmético.', sortOrder: 11,
    subareas: [{ slug: 'principios-numeros-reales', name: 'Principios de números reales', questionQuota: 14 }, { slug: 'problemas-numeros-racionales', name: 'Problemas con números racionales', questionQuota: 10 }] },
  { slug: 'biologia', name: 'Biología', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Seres vivos, células y procesos biológicos.', sortOrder: 12,
    subareas: [{ slug: 'la-celula', name: 'La célula', questionQuota: 12 }, { slug: 'biodiversidad', name: 'Biodiversidad', questionQuota: 12 }] },
  { slug: 'calculo', name: 'Cálculo diferencial e integral', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Límites, derivadas e integrales.', sortOrder: 13,
    subareas: [{ slug: 'calculo-diferencial', name: 'Cálculo diferencial', questionQuota: 12 }, { slug: 'calculo-integral', name: 'Cálculo integral', questionQuota: 12 }] },
  { slug: 'salud', name: 'Ciencias de la salud', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Bases de salud, prevención y cuidado.', sortOrder: 14,
    subareas: [{ slug: 'proceso-salud-enfermedad', name: 'Estudio del proceso salud-enfermedad', questionQuota: 11 }, { slug: 'morfofisiologia', name: 'Morfofisiología del cuerpo humano', questionQuota: 13 }] },
  { slug: 'derecho', name: 'Derecho', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Fundamentos jurídicos y normas.', sortOrder: 15,
    subareas: [{ slug: 'nociones-derecho', name: 'Nociones de Derecho', questionQuota: 10 }, { slug: 'ramas-derecho', name: 'Ramas del derecho', questionQuota: 14 }] },
  { slug: 'economia', name: 'Economía', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Conceptos económicos y mercados.', sortOrder: 16,
    subareas: [{ slug: 'principios-economia', name: 'Principios de economía', questionQuota: 10 }, { slug: 'micro-macro', name: 'Microeconomía y Macroeconomía', questionQuota: 14 }] },
  { slug: 'filosofia', name: 'Filosofía', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Pensamiento, argumentación y corrientes filosóficas.', sortOrder: 17,
    subareas: [{ slug: 'fundamentos', name: 'Fundamentos', questionQuota: 10 }, { slug: 'quehacer-filosofico', name: 'Quehacer filosófico', questionQuota: 14 }] },
  { slug: 'fisica', name: 'Física', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Mecánica, ondas, energía y electromagnetismo.', sortOrder: 18,
    subareas: [{ slug: 'mecanica', name: 'Mecánica', questionQuota: 10 }, { slug: 'optica-ondas-electromagnetismo', name: 'Óptica, ondas y electromagnetismo', questionQuota: 14 }] },
  { slug: 'historia', name: 'Historia', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Procesos históricos y análisis de fuentes.', sortOrder: 19,
    subareas: [{ slug: 'historia-mexico', name: 'Historia de México', questionQuota: 14 }, { slug: 'historia-universal', name: 'Historia Universal', questionQuota: 10 }] },
  { slug: 'literatura', name: 'Literatura', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Géneros, análisis y obras literarias.', sortOrder: 20,
    subareas: [{ slug: 'ubicacion-espacio-temporal', name: 'Ubicación espacio temporal de la obra literaria', questionQuota: 10 }, { slug: 'generos-literarios', name: 'Géneros literarios y sus elementos estructurales', questionQuota: 14 }] },
  { slug: 'mate-financieras', name: 'Matemáticas financieras', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Interés, anualidades y decisiones financieras.', sortOrder: 21,
    subareas: [{ slug: 'elementos-financieros-basicos', name: 'Elementos financieros básicos', questionQuota: 14 }, { slug: 'interes-simple', name: 'Interés simple', questionQuota: 10 }] },
  { slug: 'premedicina', name: 'Premedicina', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: true, isDiagnostic: false, questionQuota: 48, description: 'Bases para estudios médicos. No se combina con otros módulos.', sortOrder: 22,
    subareas: [
      { slug: 'salud-publica', name: 'Salud pública y medicina comunitaria', questionQuota: 10 },
      { slug: 'anatomia-fisiologia', name: 'Anatomía y fisiología', questionQuota: 18 },
      { slug: 'biologia-celular-microbiologia', name: 'Biología celular y microbiología', questionQuota: 10 },
      { slug: 'bioquimica-biologia-molecular', name: 'Bioquímica y biología molecular', questionQuota: 10 },
    ] },
  { slug: 'prob-estadistica', name: 'Probabilidad y estadística', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Datos, probabilidad y análisis estadístico.', sortOrder: 23,
    subareas: [{ slug: 'estadistica', name: 'Estadística', questionQuota: 12 }, { slug: 'probabilidad', name: 'Probabilidad', questionQuota: 12 }] },
  { slug: 'psicologia', name: 'Psicología', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Conducta, procesos mentales y bases psicológicas.', sortOrder: 24,
    subareas: [{ slug: 'bases-biopsicosociales', name: 'Bases biopsicosociales de la conducta', questionQuota: 14 }, { slug: 'aportaciones-psicologia', name: 'Aportaciones de la Psicología', questionQuota: 10 }] },
  { slug: 'quimica', name: 'Química', kind: 'modulo', isModule: true, isGeneral: false, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Materia, reacciones y estructura química.', sortOrder: 25,
    subareas: [{ slug: 'fundamentos-generales', name: 'Fundamentos generales', questionQuota: 14 }, { slug: 'quimica-organica', name: 'Química orgánica', questionQuota: 10 }] },
  // 2 generales
  { slug: 'ciencias-experimentales', name: 'Ciencias experimentales (módulo general)', kind: 'modulo', isModule: true, isGeneral: true, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Enfoque integral de ciencias experimentales. Solo se combina con Ciencias sociales.', sortOrder: 30,
    subareas: [{ slug: 'quimica', name: 'Química', questionQuota: 8 }, { slug: 'fisica', name: 'Física', questionQuota: 8 }, { slug: 'biologia', name: 'Biología', questionQuota: 8 }] },
  { slug: 'ciencias-sociales', name: 'Ciencias sociales (módulo general)', kind: 'modulo', isModule: true, isGeneral: true, isStandalone: false, isDiagnostic: false, questionQuota: 24, description: 'Enfoque integral de ciencias sociales. Solo se combina con Ciencias experimentales.', sortOrder: 31,
    subareas: [{ slug: 'construccion-conocimiento', name: 'Construcción del conocimiento', questionQuota: 12 }, { slug: 'fenomenos-sociales', name: 'Estudio de los fenómenos sociales', questionQuota: 12 }] },
]

