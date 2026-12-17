import { initDb, sqlite } from './index.js'
import { env } from '../config/env.js'
import { generateFolio, normalizeEmail } from '../utils/auth.js'
import bcrypt from 'bcryptjs'

type SeedSubarea = { slug: string; name: string; questionQuota: number }
type SeedArea = {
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

type SeedQuestion = {
  slug: string
  areaSlug: string
  subareaSlug: string
  topic: string
  passageSlug?: string
  prompt: string
  imageUrl?: string
  options: { label: 'A' | 'B' | 'C'; text: string; isCorrect: boolean; explanation: string }[]
}

const MOCK_QUESTIONS: SeedQuestion[] = [
  // Lectora (3, misma lectura)
  { slug: 'lec-01', areaSlug: 'lectora', subareaSlug: 'ambito-participacion-social', topic: 'Ámbito de participación social', passageSlug: 'p-ciudadania-digital',
    prompt: 'Según el texto, ¿qué distingue principalmente a un usuario con criterio en entornos digitales?',
    options: [
      { label: 'A', text: 'Comparte rápidamente cualquier noticia para mantener informados a los demás.', isCorrect: false, explanation: 'Incorrecta. El texto advierte que reenviar por prisa o impulso amplifica rumores.' },
      { label: 'B', text: 'Evalúa la información y considera el impacto de lo que publica o comparte.', isCorrect: true, explanation: 'Correcta. El pasaje señala que el usuario con criterio verifica fuentes, distingue opinión de información y considera el efecto de sus mensajes.' },
      { label: 'C', text: 'Evita participar en espacios en línea para no afectar a otras personas.', isCorrect: false, explanation: 'Incorrecta. El texto promueve participar responsablemente, no dejar de participar.' },
    ] },
  { slug: 'lec-02', areaSlug: 'lectora', subareaSlug: 'ambito-estudio', topic: 'Ámbito de estudio', passageSlug: 'p-ciudadania-digital',
    prompt: '¿Cuál es la idea central del texto?',
    options: [
      { label: 'A', text: 'La alfabetización digital combina habilidades técnicas con responsabilidad ética.', isCorrect: true, explanation: 'Correcta. El texto integra el uso de dispositivos con prácticas éticas como verificar, respetar la privacidad y dialogar con responsabilidad.' },
      { label: 'B', text: 'Las habilidades técnicas son más importantes que las normas sociales en internet.', isCorrect: false, explanation: 'Incorrecta. El autor afirma explícitamente que la alfabetización digital también incluye aspectos éticos.' },
      { label: 'C', text: 'Los rumores en internet son inevitables y no pueden reducirse con educación.', isCorrect: false, explanation: 'Incorrecta. El texto sugiere que la alfabetización digital ayuda a reducir la difusión de rumores.' },
    ] },
  { slug: 'lec-03', areaSlug: 'lectora', subareaSlug: 'ambito-participacion-social', topic: 'Ámbito de participación social', passageSlug: 'p-ciudadania-digital',
    prompt: 'A partir del texto, ¿qué consecuencia se asocia con la reacción impulsiva al compartir contenido?',
    options: [
      { label: 'A', text: 'Fortalece el diálogo público al aumentar la cantidad de mensajes.', isCorrect: false, explanation: 'Incorrecta. Más mensajes no equivalen a mejor diálogo; el texto indica que la impulsividad dificulta el diálogo.' },
      { label: 'B', text: 'Dificulta el diálogo público y favorece la difusión de rumores.', isCorrect: true, explanation: 'Correcta. El texto afirma que reenviar por enojo, burla o prisa "suele amplificar rumores y dificultar el diálogo público".' },
      { label: 'C', text: 'Mejora la privacidad porque reduce el tiempo de exposición en línea.', isCorrect: false, explanation: 'Incorrecta. Compartir impulsivamente no protege la privacidad; puede exponer información propia o ajena.' },
    ] },
  // Redacción (3)
  { slug: 'red-01', areaSlug: 'redaccion', subareaSlug: 'participacion-social', topic: 'Participación social',
    prompt: 'Un estudiante enviará un correo a la coordinadora académica para solicitar la reprogramación de una asesoría. Selecciona la opción más adecuada por su registro y claridad.',
    options: [
      { label: 'A', text: 'Profa, no pude caerle a la asesoría, ¿la movemos para otro día o qué?', isCorrect: false, explanation: 'Incorrecta. Usa un registro coloquial inapropiado para una solicitud formal y carece de datos claros.' },
      { label: 'B', text: 'Estimada coordinadora: le escribo para solicitar la reprogramación de mi asesoría del jueves, debido a un imprevisto. Quedo atenta a su disponibilidad. Agradezco su apoyo.', isCorrect: true, explanation: 'Correcta. Mantiene un registro formal, explica el motivo con claridad y formula la solicitud de manera respetuosa.' },
      { label: 'C', text: 'Coordinadora, reprograma mi asesoría porque tuve un imprevisto; avísame cuándo.', isCorrect: false, explanation: 'Incorrecta. Aunque es breve, el tono es imperativo y poco cortés para un correo institucional.' },
    ] },
  { slug: 'red-02', areaSlug: 'redaccion', subareaSlug: 'estudio', topic: 'Estudio',
    prompt: 'Selecciona la oración que expresa la idea con **concordancia y redacción** correctas.',
    options: [
      { label: 'A', text: 'El equipo de investigación presentaron los resultados preliminares en la conferencia.', isCorrect: false, explanation: 'Incorrecta. Hay discordancia entre el sujeto singular "el equipo" y el verbo plural "presentaron".' },
      { label: 'B', text: 'El equipo de investigación presentó los resultados preliminares en la conferencia.', isCorrect: true, explanation: 'Correcta. El sujeto singular concuerda con el verbo "presentó" y el artículo "los" concuerda con "resultados".' },
      { label: 'C', text: 'El equipo de investigación presentaron el resultados preliminares en la conferencia.', isCorrect: false, explanation: 'Incorrecta. Además de la discordancia verbal, "el resultados" presenta discordancia de número.' },
    ] },
  { slug: 'red-03', areaSlug: 'redaccion', subareaSlug: 'estudio', topic: 'Estudio',
    prompt: 'Elige la opción que completa correctamente el enunciado: *Aún no sabemos ___ se cambió la fecha del examen, pero ___ importante llegar puntuales.*',
    options: [
      { label: 'A', text: 'por qué / es', isCorrect: true, explanation: 'Correcta. "Por qué" introduce una interrogativa indirecta (causa) y "es" es la forma correcta del verbo ser.' },
      { label: 'B', text: 'porque / es', isCorrect: false, explanation: 'Incorrecta. "Porque" expresa causa/explicación, no una pregunta indirecta; aquí se pregunta la razón del cambio.' },
      { label: 'C', text: 'porqué / és', isCorrect: false, explanation: 'Incorrecta. "Porqué" es un sustantivo y "és" lleva tilde incorrecta; ninguna forma es adecuada en este contexto.' },
    ] },
  // Matemática (3)
  { slug: 'mat-01', areaSlug: 'matematica', subareaSlug: 'comprension-matematica', topic: 'Comprensión de lo matemático',
    prompt: 'En una tienda, un cuaderno cuesta $80 y tiene un descuento del 25 %. ¿Cuál es el precio final?',
    options: [
      { label: 'A', text: '$55', isCorrect: false, explanation: 'Incorrecta. $55 correspondería a un descuento mayor al 25 %.' },
      { label: 'B', text: '$60', isCorrect: true, explanation: 'Correcta. El descuento es $0.25 \\times 80 = 20$, por lo que el precio final es $80 - 20 = 60$.' },
      { label: 'C', text: '$20', isCorrect: false, explanation: 'Incorrecta. $20 es solo el monto del descuento, no el precio final.' },
    ] },
  { slug: 'mat-02', areaSlug: 'matematica', subareaSlug: 'matematizacion', topic: 'Matematización',
    prompt: 'Resuelve la ecuación: $$2x - 5 = 11$$ ¿Cuál es el valor de $x$?',
    options: [
      { label: 'A', text: '$x = 3$', isCorrect: false, explanation: 'Incorrecta. Si $x=3$, entonces $2(3)-5=1$, no 11.' },
      { label: 'B', text: '$x = 8$', isCorrect: true, explanation: 'Correcta. Al despejar: $2x = 11 + 5 = 16$, por tanto $x = \\frac{16}{2} = 8$.' },
      { label: 'C', text: '$x = 16$', isCorrect: false, explanation: 'Incorrecta. $16$ es el valor de $2x$ antes de dividir entre 2.' },
    ] },
  { slug: 'mat-03', areaSlug: 'matematica', subareaSlug: 'comprension-matematica', topic: 'Comprensión de lo matemático',
    prompt: 'En una urna hay 3 canicas rojas y 2 azules. Si se extrae una canica al azar, ¿cuál es la probabilidad de que sea roja?',
    options: [
      { label: 'A', text: '$\\frac{2}{5}$', isCorrect: false, explanation: 'Incorrecta. $\\frac{2}{5}$ corresponde a la probabilidad de sacar una canica azul.' },
      { label: 'B', text: '$\\frac{3}{5}$', isCorrect: true, explanation: 'Correcta. Hay 3 casos favorables de 5 posibles: $P(\\text{roja}) = \\frac{3}{3+2} = \\frac{3}{5}$.' },
      { label: 'C', text: '$\\frac{3}{2}$', isCorrect: false, explanation: 'Incorrecta. Una probabilidad no puede ser mayor que 1; $\\frac{3}{2}$ no es un valor válido.' },
    ] },
  // Inglés (3)
  { slug: 'ing-01', areaSlug: 'ingles', subareaSlug: 'comprension-lectora', topic: 'Comprensión lectora', passageSlug: 'p-urban-mobility',
    prompt: 'What is the main purpose of the changes described in the text?',
    options: [
      { label: 'A', text: 'To completely eliminate the use of cars in cities.', isCorrect: false, explanation: 'Incorrect. The text says the goal is not to ban cars completely.' },
      { label: 'B', text: 'To give people more transportation options.', isCorrect: true, explanation: 'Correct. The passage states that planners want to "offer real choices" for how people travel.' },
      { label: 'C', text: 'To make bike paths more expensive than buses.', isCorrect: false, explanation: 'Incorrect. The text does not compare the price of bike paths and buses.' },
    ] },
  { slug: 'ing-02', areaSlug: 'ingles', subareaSlug: 'comprension-lectora', topic: 'Comprensión lectora', passageSlug: 'p-urban-mobility',
    prompt: 'According to the text, which benefit can these changes bring?',
    options: [
      { label: 'A', text: 'Better air quality for everyone.', isCorrect: true, explanation: 'Correct. The text mentions that the changes can "reduce noise and improve air quality, which benefits everyone."' },
      { label: 'B', text: 'Longer travel times for all residents.', isCorrect: false, explanation: 'Incorrect. The passage does not claim that travel times will increase for everyone.' },
      { label: 'C', text: 'More noise in city centers.', isCorrect: false, explanation: 'Incorrect. The opposite is stated: these changes can reduce noise.' },
    ] },
  { slug: 'ing-03', areaSlug: 'ingles', subareaSlug: 'redaccion-indirecta', topic: 'Redacción indirecta',
    prompt: 'Choose the option that best completes the sentence: *When public transportation is reliable, people can depend ___ it to get to work.*',
    options: [
      { label: 'A', text: 'of', isCorrect: false, explanation: 'Incorrect. "Depend of" is not the correct preposition in English.' },
      { label: 'B', text: 'on', isCorrect: true, explanation: 'Correct. The correct collocation is "depend on" (rely on).' },
      { label: 'C', text: 'in', isCorrect: false, explanation: 'Incorrect. "Depend in" is not used in this context.' },
    ] },
  // Cálculo (3)
  { slug: 'cal-01', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 'Límites',
    prompt: 'Calcula el siguiente límite: $$\\lim_{x \\to 2} (3x + 1)$$',
    options: [
      { label: 'A', text: '$5$', isCorrect: false, explanation: 'Incorrecta. $5$ resultaría de evaluar $3(2)-1$, pero la expresión es $3x+1$.' },
      { label: 'B', text: '$7$', isCorrect: true, explanation: 'Correcta. Por sustitución directa: $3(2) + 1 = 6 + 1 = 7$.' },
      { label: 'C', text: '$6$', isCorrect: false, explanation: 'Incorrecta. $6$ omite sumar el término constante $+1$.' },
    ] },
  { slug: 'cal-02', areaSlug: 'calculo', subareaSlug: 'calculo-diferencial', topic: 'Derivadas',
    prompt: "Si $f(x) = x^3 - 2x$, ¿cuál es $f'(x)$?",
    options: [
      { label: 'A', text: "$3x^2 - 2$", isCorrect: true, explanation: "Correcta. Aplicando la regla de potencia: $\\frac{d}{dx}(x^3)=3x^2$ y $\\frac{d}{dx}(-2x)=-2$." },
      { label: 'B', text: "$3x^2 - 2x$", isCorrect: false, explanation: "Incorrecta. La derivada de $-2x$ es $-2$, no $-2x$; solo se deriva la parte lineal." },
      { label: 'C', text: "$x^2 - 2$", isCorrect: false, explanation: "Incorrecta. Falta multiplicar por el exponente 3 al derivar $x^3$." },
    ] },
  { slug: 'cal-03', areaSlug: 'calculo', subareaSlug: 'calculo-integral', topic: 'Integrales',
    prompt: '¿Cuál es el valor de la integral definida? $$\\int_{0}^{2} 3x^2\\,dx$$',
    options: [
      { label: 'A', text: '$6$', isCorrect: false, explanation: 'Incorrecta. $6$ podría salir de evaluar $3x$ en vez de integrar correctamente.' },
      { label: 'B', text: '$8$', isCorrect: true, explanation: 'Correcta. La antiderivada es $x^3$, así que $\\int_{0}^{2} 3x^2\\,dx = [x^3]_0^2 = 8 - 0 = 8$.' },
      { label: 'C', text: '$4$', isCorrect: false, explanation: 'Incorrecta. $4$ no corresponde al resultado de evaluar $x^3$ en los límites 0 y 2.' },
    ] },
  // Física (3)
  { slug: 'fis-01', areaSlug: 'fisica', subareaSlug: 'mecanica', topic: 'Mecánica / momento angular',
    prompt: 'Una partícula de masa $m = 2\\,\\text{kg}$ se mueve con rapidez $v = 3\\,\\text{m/s}$ en una trayectoria circular de radio $r = 4\\,\\text{m}$. ¿Cuál es la magnitud de su momento angular respecto al centro? ($L = mvr$)',
    options: [
      { label: 'A', text: '$24\\,\\text{kg}\\cdot\\text{m}^2/\\text{s}$', isCorrect: true, explanation: 'Correcta. Sustituyendo en $L = mvr$: $L = (2)(3)(4) = 24\\,\\text{kg}\\cdot\\text{m}^2/\\text{s}$.' },
      { label: 'B', text: '$12\\,\\text{kg}\\cdot\\text{m}^2/\\text{s}$', isCorrect: false, explanation: 'Incorrecta. $12$ omite uno de los factores (por ejemplo, no multiplica por el radio).' },
      { label: 'C', text: '$9\\,\\text{kg}\\cdot\\text{m}^2/\\text{s}$', isCorrect: false, explanation: 'Incorrecta. $9$ corresponde a $v \\times r$ sin considerar la masa.' },
    ] },
  { slug: 'fis-02', areaSlug: 'fisica', subareaSlug: 'optica-ondas-electromagnetismo', topic: 'Ondas / óptica',
    prompt: 'Una onda luminosa en el vacío tiene longitud de onda $\\lambda = 600\\,\\text{nm}$. Considerando $c = 3.0\\times 10^8\\,\\text{m/s}$, ¿cuál es su frecuencia aproximada? ($f = \\frac{c}{\\lambda}$)',
    options: [
      { label: 'A', text: '$5.0\\times 10^{14}\\,\\text{Hz}$', isCorrect: true, explanation: 'Correcta. $f = \\frac{3.0\\times 10^8}{600\\times 10^{-9}} = \\frac{3.0\\times 10^8}{6.0\\times 10^{-7}} = 5.0\\times 10^{14}\\,\\text{Hz}$.' },
      { label: 'B', text: '$2.0\\times 10^{14}\\,\\text{Hz}$', isCorrect: false, explanation: 'Incorrecta. $2.0\\times 10^{14}\\,\\text{Hz}$ resulta de un error al dividir por $1.5$ en lugar de $0.6$.' },
      { label: 'C', text: '$5.0\\times 10^{12}\\,\\text{Hz}$', isCorrect: false, explanation: 'Incorrecta. $5.0\\times 10^{12}\\,\\text{Hz}$ omite convertir correctamente nanómetros a metros (error de $10^2$).' },
    ] },
  { slug: 'fis-03', areaSlug: 'fisica', subareaSlug: 'optica-ondas-electromagnetismo', topic: 'Electromagnetismo',
    prompt: 'Por una resistencia de $R = 10\\,\\Omega$ circula una corriente de $I = 2\\,\\text{A}$. ¿Cuál es el voltaje aplicado? (Ley de Ohm: $V = IR$)',
    options: [
      { label: 'A', text: '$5\\,\\text{V}$', isCorrect: false, explanation: 'Incorrecta. $5\\,\\text{V}$ corresponde a dividir $R/I$ en lugar de multiplicar.' },
      { label: 'B', text: '$20\\,\\text{V}$', isCorrect: true, explanation: 'Correcta. Por la ley de Ohm: $V = I R = (2)(10) = 20\\,\\text{V}$.' },
      { label: 'C', text: '$12\\,\\text{V}$', isCorrect: false, explanation: 'Incorrecta. $12\\,\\text{V}$ resultaría de sumar $I+R$, lo cual no es correcto.' },
    ] },
]

const PASSAGES = [
  {
    slug: 'p-ciudadania-digital',
    title: 'Participar con responsabilidad',
    areaSlug: 'lectora',
    text: `La ciudadanía digital no consiste únicamente en saber usar dispositivos, sino en participar de forma responsable en espacios en línea. Un usuario con criterio verifica la fuente de una noticia antes de compartirla, distingue entre opinión e información y reconoce que sus mensajes pueden afectar a otras personas. En cambio, la reacción impulsiva —reenviar por enojo, burla o prisa— suele amplificar rumores y dificultar el diálogo público. Por ello, la alfabetización digital incluye habilidades técnicas, pero también éticas: cuidar la privacidad propia, respetar la ajena y contribuir a conversaciones informadas.`,
  },
  {
    slug: 'p-urban-mobility',
    title: 'Rethinking urban mobility',
    areaSlug: 'ingles',
    text: `Many cities are rethinking how people move. Instead of adding more car lanes, planners are investing in bike paths, reliable buses, and safer sidewalks. The goal is not to ban cars completely, but to offer real choices. When public transportation is frequent and affordable, residents can decide how to travel depending on distance, cost, and time. These changes can also reduce noise and improve air quality, which benefits everyone, including drivers.`,
  },
]

function ensureSeedUser(emailRaw: string, password: string | undefined, name: string, role: 'admin' | 'student') {
  const email = normalizeEmail(emailRaw)
  const existing = sqlite.prepare('SELECT id FROM users WHERE email = ?').get(email) as { id: number } | undefined
  if (existing) return existing.id
  if (!password) {
    console.warn(`Seed: se omite ${email} (define su contraseña en backend/.env).`)
    return null
  }
  const passwordHash = bcrypt.hashSync(password, 12)
  const folio = generateFolio()
  const now = new Date().toISOString()
  const info = sqlite.prepare("INSERT INTO users (name,email,folio,password_hash,role,target_career,default_module_slugs,is_active,created_at,updated_at) VALUES (?,?,?,?,?, '', NULL, 1, ?, ?)")
    .run(name, email, folio, passwordHash, role, now, now)
  return Number(info.lastInsertRowid)
}

export function runSeed() {
  initDb()
  const insertArea = sqlite.prepare(`INSERT INTO areas (slug,name,kind,is_module,is_general,is_standalone,is_diagnostic,question_quota,description,sort_order)
    VALUES (@slug,@name,@kind,@isModule,@isGeneral,@isStandalone,@isDiagnostic,@questionQuota,@description,@sortOrder)
    ON CONFLICT(slug) DO UPDATE SET name=excluded.name, kind=excluded.kind, is_module=excluded.is_module, is_general=excluded.is_general,
      is_standalone=excluded.is_standalone, is_diagnostic=excluded.is_diagnostic, question_quota=excluded.question_quota,
      description=excluded.description, sort_order=excluded.sort_order`)
  const insertSub = sqlite.prepare(`INSERT INTO subareas (area_id,slug,name,question_quota,sort_order)
    VALUES (@areaId,@slug,@name,@questionQuota,@sortOrder)
    ON CONFLICT(area_id,slug) DO UPDATE SET name=excluded.name, question_quota=excluded.question_quota, sort_order=excluded.sort_order`)
  const insertPassage = sqlite.prepare(`INSERT INTO passages (slug,title,text,area_id) VALUES (@slug,@title,@text,@areaId)
    ON CONFLICT(slug) DO UPDATE SET title=excluded.title, text=excluded.text, area_id=excluded.area_id`)
  const insertQuestion = sqlite.prepare(`INSERT INTO questions (slug,area_id,subarea_id,topic,passage_id,prompt,image_url,difficulty,status)
    VALUES (@slug,@areaId,@subareaId,@topic,@passageId,@prompt,@imageUrl,@difficulty,@status)
    ON CONFLICT(slug) DO UPDATE SET area_id=excluded.area_id, subarea_id=excluded.subarea_id, topic=excluded.topic, passage_id=excluded.passage_id,
      prompt=excluded.prompt, image_url=excluded.image_url, difficulty=excluded.difficulty, status=excluded.status`)
  const insertOption = sqlite.prepare(`INSERT INTO question_options (question_id,label,text,is_correct,explanation)
    VALUES (@questionId,@label,@text,@isCorrect,@explanation)
    ON CONFLICT(question_id,label) DO UPDATE SET text=excluded.text, is_correct=excluded.is_correct, explanation=excluded.explanation`)

  const tx = sqlite.transaction(() => {
    for (const a of OFFICIAL_AREAS) {
      insertArea.run({
        slug: a.slug, name: a.name, kind: a.kind,
        isModule: a.isModule ? 1 : 0, isGeneral: a.isGeneral ? 1 : 0, isStandalone: a.isStandalone ? 1 : 0, isDiagnostic: a.isDiagnostic ? 1 : 0,
        questionQuota: a.questionQuota, description: a.description, sortOrder: a.sortOrder,
      })
      const areaRow = sqlite.prepare(`SELECT id FROM areas WHERE slug = ?`).get(a.slug) as { id: number }
      a.subareas.forEach((s, idx) => {
        insertSub.run({ areaId: areaRow.id, slug: s.slug, name: s.name, questionQuota: s.questionQuota, sortOrder: idx + 1 })
      })
    }

    for (const p of PASSAGES) {
      const areaRow = sqlite.prepare(`SELECT id FROM areas WHERE slug = ?`).get(p.areaSlug) as { id: number }
      insertPassage.run({ slug: p.slug, title: p.title, text: p.text, areaId: areaRow.id })
    }

    for (const q of MOCK_QUESTIONS) {
      const areaRow = sqlite.prepare(`SELECT id FROM areas WHERE slug = ?`).get(q.areaSlug) as { id: number } | undefined
      const subRow = sqlite.prepare(`SELECT id FROM subareas WHERE area_id = ? AND slug = ?`).get(areaRow?.id, q.subareaSlug) as { id: number } | undefined
      if (!areaRow || !subRow) {
        console.warn(`Skip question ${q.slug}: area/subarea not found (${q.areaSlug}/${q.subareaSlug})`)
        continue
      }
      const passageRow = q.passageSlug
        ? (sqlite.prepare(`SELECT id FROM passages WHERE slug = ?`).get(q.passageSlug) as { id: number } | undefined)
        : undefined
      insertQuestion.run({
        slug: q.slug, areaId: areaRow.id, subareaId: subRow.id, topic: q.topic,
        passageId: passageRow?.id ?? null, prompt: q.prompt, imageUrl: q.imageUrl ?? null, difficulty: 'medium', status: 'active',
      })
      const qRow = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(q.slug) as { id: number }
      for (const opt of q.options) {
        insertOption.run({ questionId: qRow.id, label: opt.label, text: opt.text, isCorrect: opt.isCorrect ? 1 : 0, explanation: opt.explanation })
      }
    }
  })

  tx()

  // Seed users (idempotent). Passwords come from env; no hardcoded real secrets.
  ensureSeedUser(env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD, 'Administrador EXANI', 'admin')
  ensureSeedUser(env.SEED_STUDENT_EMAIL, env.SEED_STUDENT_PASSWORD, 'Estudiante Demo', 'student')

  const counts = sqlite.prepare(`SELECT (SELECT COUNT(*) FROM areas) as areas, (SELECT COUNT(*) FROM subareas) as subareas, (SELECT COUNT(*) FROM questions) as questions, (SELECT COUNT(*) FROM passages) as passages, (SELECT COUNT(*) FROM users) as users`).get() as any
  console.log(`Seed completo: ${counts.areas} areas, ${counts.subareas} subareas, ${counts.passages} lecturas, ${counts.questions} preguntas, ${counts.users} usuarios.`)
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, '/')}` || process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  runSeed()
}
