import type { BankQuestion } from '../types/exam'

const lecturaPasaje = `La ciudadanía digital no consiste únicamente en saber usar dispositivos, sino en participar de forma responsable en espacios en línea. Un usuario con criterio verifica la fuente de una noticia antes de compartirla, distingue entre opinión e información y reconoce que sus mensajes pueden afectar a otras personas. En cambio, la reacción impulsiva —reenviar por enojo, burla o prisa— suele amplificar rumores y dificultar el diálogo público. Por ello, la alfabetización digital incluye habilidades técnicas, pero también éticas: cuidar la privacidad propia, respetar la ajena y contribuir a conversaciones informadas.`

const englishPassage = `Many cities are rethinking how people move. Instead of adding more car lanes, planners are investing in bike paths, reliable buses, and safer sidewalks. The goal is not to ban cars completely, but to offer real choices. When public transportation is frequent and affordable, residents can decide how to travel depending on distance, cost, and time. These changes can also reduce noise and improve air quality, which benefits everyone, including drivers.`

export const MOCK_QUESTIONS: BankQuestion[] = [
  // Comprensión lectora (3, misma lectura)
  {
    id: 'lec-01',
    areaId: 'lectora',
    areaName: 'Comprensión lectora',
    areaKind: 'transversal',
    subject: 'Comprensión lectora',
    topic: 'Ámbito de participación social',
    passageId: 'p-ciudadania-digital',
    passageTitle: 'Participar con responsabilidad',
    passageText: lecturaPasaje,
    prompt: 'Según el texto, ¿qué distingue principalmente a un usuario con criterio en entornos digitales?',
    options: [
      { id: 'A', text: 'Comparte rápidamente cualquier noticia para mantener informados a los demás.' },
      { id: 'B', text: 'Evalúa la información y considera el impacto de lo que publica o comparte.' },
      { id: 'C', text: 'Evita participar en espacios en línea para no afectar a otras personas.' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. El texto advierte que reenviar por prisa o impulso amplifica rumores.',
      B: 'Correcta. El pasaje señala que el usuario con criterio verifica fuentes, distingue opinión de información y considera el efecto de sus mensajes.',
      C: 'Incorrecta. El texto promueve participar responsablemente, no dejar de participar.',
    },
  },
  {
    id: 'lec-02',
    areaId: 'lectora',
    areaName: 'Comprensión lectora',
    areaKind: 'transversal',
    subject: 'Comprensión lectora',
    topic: 'Ámbito de estudio',
    passageId: 'p-ciudadania-digital',
    passageTitle: 'Participar con responsabilidad',
    passageText: lecturaPasaje,
    prompt: '¿Cuál es la idea central del texto?',
    options: [
      { id: 'A', text: 'La alfabetización digital combina habilidades técnicas con responsabilidad ética.' },
      { id: 'B', text: 'Las habilidades técnicas son más importantes que las normas sociales en internet.' },
      { id: 'C', text: 'Los rumores en internet son inevitables y no pueden reducirse con educación.' },
    ],
    correctOption: 'A',
    explanations: {
      A: 'Correcta. El texto integra el uso de dispositivos con prácticas éticas como verificar, respetar la privacidad y dialogar con responsabilidad.',
      B: 'Incorrecta. El autor afirma explícitamente que la alfabetización digital también incluye aspectos éticos.',
      C: 'Incorrecta. El texto sugiere que la alfabetización digital ayuda a reducir la difusión de rumores.',
    },
  },
  {
    id: 'lec-03',
    areaId: 'lectora',
    areaName: 'Comprensión lectora',
    areaKind: 'transversal',
    subject: 'Comprensión lectora',
    topic: 'Ámbito de participación social',
    passageId: 'p-ciudadania-digital',
    passageTitle: 'Participar con responsabilidad',
    passageText: lecturaPasaje,
    prompt: 'A partir del texto, ¿qué consecuencia se asocia con la reacción impulsiva al compartir contenido?',
    options: [
      { id: 'A', text: 'Fortalece el diálogo público al aumentar la cantidad de mensajes.' },
      { id: 'B', text: 'Dificulta el diálogo público y favorece la difusión de rumores.' },
      { id: 'C', text: 'Mejora la privacidad porque reduce el tiempo de exposición en línea.' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. Más mensajes no equivalen a mejor diálogo; el texto indica que la impulsividad dificulta el diálogo.',
      B: 'Correcta. El texto afirma que reenviar por enojo, burla o prisa "suele amplificar rumores y dificultar el diálogo público".',
      C: 'Incorrecta. Compartir impulsivamente no protege la privacidad; puede exponer información propia o ajena.',
    },
  },

  // Redacción indirecta (3)
  {
    id: 'red-01',
    areaId: 'redaccion',
    areaName: 'Redacción indirecta',
    areaKind: 'transversal',
    subject: 'Redacción indirecta',
    topic: 'Participación social',
    prompt: 'Un estudiante enviará un correo a la coordinadora académica para solicitar la reprogramación de una asesoría. Selecciona la opción más adecuada por su registro y claridad.',
    options: [
      { id: 'A', text: 'Profa, no pude caerle a la asesoría, ¿la movemos para otro día o qué?' },
      { id: 'B', text: 'Estimada coordinadora: le escribo para solicitar la reprogramación de mi asesoría del jueves, debido a un imprevisto. Quedo atenta a su disponibilidad. Agradezco su apoyo.' },
      { id: 'C', text: 'Coordinadora, reprograma mi asesoría porque tuve un imprevisto; avísame cuándo.' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. Usa un registro coloquial inapropiado para una solicitud formal y carece de datos claros.',
      B: 'Correcta. Mantiene un registro formal, explica el motivo con claridad y formula la solicitud de manera respetuosa.',
      C: 'Incorrecta. Aunque es breve, el tono es imperativo y poco cortés para un correo institucional.',
    },
  },
  {
    id: 'red-02',
    areaId: 'redaccion',
    areaName: 'Redacción indirecta',
    areaKind: 'transversal',
    subject: 'Redacción indirecta',
    topic: 'Estudio',
    prompt: 'Selecciona la oración que expresa la idea con **concordancia y redacción** correctas.',
    options: [
      { id: 'A', text: 'El equipo de investigación presentaron los resultados preliminares en la conferencia.' },
      { id: 'B', text: 'El equipo de investigación presentó los resultados preliminares en la conferencia.' },
      { id: 'C', text: 'El equipo de investigación presentaron el resultados preliminares en la conferencia.' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. Hay discordancia entre el sujeto singular "el equipo" y el verbo plural "presentaron".',
      B: 'Correcta. El sujeto singular concuerda con el verbo "presentó" y el artículo "los" concuerda con "resultados".',
      C: 'Incorrecta. Además de la discordancia verbal, "el resultados" presenta discordancia de número.',
    },
  },
  {
    id: 'red-03',
    areaId: 'redaccion',
    areaName: 'Redacción indirecta',
    areaKind: 'transversal',
    subject: 'Redacción indirecta',
    topic: 'Estudio',
    prompt: 'Elige la opción que completa correctamente el enunciado: *Aún no sabemos ___ se cambió la fecha del examen, pero ___ importante llegar puntuales.*',
    options: [
      { id: 'A', text: 'por qué / es' },
      { id: 'B', text: 'porque / es' },
      { id: 'C', text: 'porqué / és' },
    ],
    correctOption: 'A',
    explanations: {
      A: 'Correcta. "Por qué" introduce una interrogativa indirecta (causa) y "es" es la forma correcta del verbo ser.',
      B: 'Incorrecta. "Porque" expresa causa/explicación, no una pregunta indirecta; aquí se pregunta la razón del cambio.',
      C: 'Incorrecta. "Porqué" es un sustantivo y "és" lleva tilde incorrecta; ninguna forma es adecuada en este contexto.',
    },
  },

  // Pensamiento matemático (3 con LaTeX)
  {
    id: 'mat-01',
    areaId: 'matematica',
    areaName: 'Pensamiento matemático',
    areaKind: 'transversal',
    subject: 'Pensamiento matemático',
    topic: 'Comprensión de lo matemático',
    prompt: 'En una tienda, un cuaderno cuesta $80 y tiene un descuento del 25 %. ¿Cuál es el precio final?',
    options: [
      { id: 'A', text: '$55' },
      { id: 'B', text: '$60' },
      { id: 'C', text: '$20' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. $55 correspondería a un descuento mayor al 25 %.',
      B: 'Correcta. El descuento es $0.25 \\times 80 = 20$, por lo que el precio final es $80 - 20 = 60$.',
      C: 'Incorrecta. $20 es solo el monto del descuento, no el precio final.',
    },
  },
  {
    id: 'mat-02',
    areaId: 'matematica',
    areaName: 'Pensamiento matemático',
    areaKind: 'transversal',
    subject: 'Pensamiento matemático',
    topic: 'Matematización',
    prompt: 'Resuelve la ecuación: $$2x - 5 = 11$$ ¿Cuál es el valor de $x$?',
    options: [
      { id: 'A', text: '$x = 3$' },
      { id: 'B', text: '$x = 8$' },
      { id: 'C', text: '$x = 16$' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. Si $x=3$, entonces $2(3)-5=1$, no 11.',
      B: 'Correcta. Al despejar: $2x = 11 + 5 = 16$, por tanto $x = \\frac{16}{2} = 8$.',
      C: 'Incorrecta. $16$ es el valor de $2x$ antes de dividir entre 2.',
    },
  },
  {
    id: 'mat-03',
    areaId: 'matematica',
    areaName: 'Pensamiento matemático',
    areaKind: 'transversal',
    subject: 'Pensamiento matemático',
    topic: 'Comprensión de lo matemático',
    prompt: 'En una urna hay 3 canicas rojas y 2 azules. Si se extrae una canica al azar, ¿cuál es la probabilidad de que sea roja?',
    options: [
      { id: 'A', text: '$\\frac{2}{5}$' },
      { id: 'B', text: '$\\frac{3}{5}$' },
      { id: 'C', text: '$\\frac{3}{2}$' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. $\\frac{2}{5}$ corresponde a la probabilidad de sacar una canica azul.',
      B: 'Correcta. Hay 3 casos favorables de 5 posibles: $P(\\text{roja}) = \\frac{3}{3+2} = \\frac{3}{5}$.',
      C: 'Incorrecta. Una probabilidad no puede ser mayor que 1; $\\frac{3}{2}$ no es un valor válido.',
    },
  },

  // Inglés B1 (3, misma lectura)
  {
    id: 'ing-01',
    areaId: 'ingles',
    areaName: 'Inglés (diagnóstico B1)',
    areaKind: 'diagnostico',
    subject: 'Inglés',
    topic: 'Comprensión lectora',
    passageId: 'p-urban-mobility',
    passageTitle: 'Rethinking urban mobility',
    passageText: englishPassage,
    prompt: 'What is the main purpose of the changes described in the text?',
    options: [
      { id: 'A', text: 'To completely eliminate the use of cars in cities.' },
      { id: 'B', text: 'To give people more transportation options.' },
      { id: 'C', text: 'To make bike paths more expensive than buses.' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrect. The text says the goal is not to ban cars completely.',
      B: 'Correct. The passage states that planners want to "offer real choices" for how people travel.',
      C: 'Incorrect. The text does not compare the price of bike paths and buses.',
    },
  },
  {
    id: 'ing-02',
    areaId: 'ingles',
    areaName: 'Inglés (diagnóstico B1)',
    areaKind: 'diagnostico',
    subject: 'Inglés',
    topic: 'Comprensión lectora',
    passageId: 'p-urban-mobility',
    passageTitle: 'Rethinking urban mobility',
    passageText: englishPassage,
    prompt: 'According to the text, which benefit can these changes bring?',
    options: [
      { id: 'A', text: 'Better air quality for everyone.' },
      { id: 'B', text: 'Longer travel times for all residents.' },
      { id: 'C', text: 'More noise in city centers.' },
    ],
    correctOption: 'A',
    explanations: {
      A: 'Correct. The text mentions that the changes can "reduce noise and improve air quality, which benefits everyone."',
      B: 'Incorrect. The passage does not claim that travel times will increase for everyone.',
      C: 'Incorrect. The opposite is stated: these changes can reduce noise.',
    },
  },
  {
    id: 'ing-03',
    areaId: 'ingles',
    areaName: 'Inglés (diagnóstico B1)',
    areaKind: 'diagnostico',
    subject: 'Inglés',
    topic: 'Redacción indirecta',
    prompt: 'Choose the option that best completes the sentence: *When public transportation is reliable, people can depend ___ it to get to work.*',
    options: [
      { id: 'A', text: 'of' },
      { id: 'B', text: 'on' },
      { id: 'C', text: 'in' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrect. "Depend of" is not the correct preposition in English.',
      B: 'Correct. The correct collocation is "depend on" (rely on).',
      C: 'Incorrect. "Depend in" is not used in this context.',
    },
  },

  // Cálculo diferencial e integral (3)
  {
    id: 'cal-01',
    areaId: 'mod-calculo',
    areaName: 'Cálculo diferencial e integral',
    areaKind: 'modulo',
    subject: 'Cálculo diferencial e integral',
    topic: 'Límites',
    prompt: 'Calcula el siguiente límite: $$\\lim_{x \\to 2} (3x + 1)$$',
    options: [
      { id: 'A', text: '$5$' },
      { id: 'B', text: '$7$' },
      { id: 'C', text: '$6$' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. $5$ resultaría de evaluar $3(2)-1$, pero la expresión es $3x+1$.',
      B: 'Correcta. Por sustitución directa: $3(2) + 1 = 6 + 1 = 7$.',
      C: 'Incorrecta. $6$ omite sumar el término constante $+1$.',
    },
  },
  {
    id: 'cal-02',
    areaId: 'mod-calculo',
    areaName: 'Cálculo diferencial e integral',
    areaKind: 'modulo',
    subject: 'Cálculo diferencial e integral',
    topic: 'Derivadas',
    prompt: 'Si $f(x) = x^3 - 2x$, ¿cuál es $f\'(x)$?',
    options: [
      { id: 'A', text: '$3x^2 - 2$' },
      { id: 'B', text: '$3x^2 - 2x$' },
      { id: 'C', text: '$x^2 - 2$' },
    ],
    correctOption: 'A',
    explanations: {
      A: 'Correcta. Aplicando la regla de potencia: $\\frac{d}{dx}(x^3)=3x^2$ y $\\frac{d}{dx}(-2x)=-2$.',
      B: 'Incorrecta. La derivada de $-2x$ es $-2$, no $-2x$; solo se deriva la parte lineal.',
      C: 'Incorrecta. Falta multiplicar por el exponente 3 al derivar $x^3$.',
    },
  },
  {
    id: 'cal-03',
    areaId: 'mod-calculo',
    areaName: 'Cálculo diferencial e integral',
    areaKind: 'modulo',
    subject: 'Cálculo diferencial e integral',
    topic: 'Integrales',
    prompt: '¿Cuál es el valor de la integral definida? $$\\int_{0}^{2} 3x^2\\,dx$$',
    options: [
      { id: 'A', text: '$6$' },
      { id: 'B', text: '$8$' },
      { id: 'C', text: '$4$' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. $6$ podría salir de evaluar $3x$ en vez de integrar correctamente.',
      B: 'Correcta. La antiderivada es $x^3$, así que $\\int_{0}^{2} 3x^2\\,dx = [x^3]_0^2 = 8 - 0 = 8$.',
      C: 'Incorrecta. $4$ no corresponde al resultado de evaluar $x^3$ en los límites 0 y 2.',
    },
  },

  // Física (3)
  {
    id: 'fis-01',
    areaId: 'mod-fisica',
    areaName: 'Física',
    areaKind: 'modulo',
    subject: 'Física',
    topic: 'Mecánica / momento angular',
    prompt: 'Una partícula de masa $m = 2\\,\\text{kg}$ se mueve con rapidez $v = 3\\,\\text{m/s}$ en una trayectoria circular de radio $r = 4\\,\\text{m}$. ¿Cuál es la magnitud de su momento angular respecto al centro? ($L = mvr$)',
    options: [
      { id: 'A', text: '$24\\,\\text{kg}\\cdot\\text{m}^2/\\text{s}$' },
      { id: 'B', text: '$12\\,\\text{kg}\\cdot\\text{m}^2/\\text{s}$' },
      { id: 'C', text: '$9\\,\\text{kg}\\cdot\\text{m}^2/\\text{s}$' },
    ],
    correctOption: 'A',
    explanations: {
      A: 'Correcta. Sustituyendo en $L = mvr$: $L = (2)(3)(4) = 24\\,\\text{kg}\\cdot\\text{m}^2/\\text{s}$.',
      B: 'Incorrecta. $12$ omite uno de los factores (por ejemplo, no multiplica por el radio).',
      C: 'Incorrecta. $9$ corresponde a $v \\times r$ sin considerar la masa.',
    },
  },
  {
    id: 'fis-02',
    areaId: 'mod-fisica',
    areaName: 'Física',
    areaKind: 'modulo',
    subject: 'Física',
    topic: 'Ondas / óptica',
    prompt: 'Una onda luminosa en el vacío tiene longitud de onda $\\lambda = 600\\,\\text{nm}$. Considerando $c = 3.0\\times 10^8\\,\\text{m/s}$, ¿cuál es su frecuencia aproximada? ($f = \\frac{c}{\\lambda}$)',
    options: [
      { id: 'A', text: '$5.0\\times 10^{14}\\,\\text{Hz}$' },
      { id: 'B', text: '$2.0\\times 10^{14}\\,\\text{Hz}$' },
      { id: 'C', text: '$5.0\\times 10^{12}\\,\\text{Hz}$' },
    ],
    correctOption: 'A',
    explanations: {
      A: 'Correcta. $f = \\frac{3.0\\times 10^8}{600\\times 10^{-9}} = \\frac{3.0\\times 10^8}{6.0\\times 10^{-7}} = 5.0\\times 10^{14}\\,\\text{Hz}$.',
      B: 'Incorrecta. $2.0\\times 10^{14}\\,\\text{Hz}$ resulta de un error al dividir por $1.5$ en lugar de $0.6$.',
      C: 'Incorrecta. $5.0\\times 10^{12}\\,\\text{Hz}$ omite convertir correctamente nanómetros a metros (error de $10^2$).',
    },
  },
  {
    id: 'fis-03',
    areaId: 'mod-fisica',
    areaName: 'Física',
    areaKind: 'modulo',
    subject: 'Física',
    topic: 'Electromagnetismo',
    prompt: 'Por una resistencia de $R = 10\\,\\Omega$ circula una corriente de $I = 2\\,\\text{A}$. ¿Cuál es el voltaje aplicado? (Ley de Ohm: $V = IR$)',
    options: [
      { id: 'A', text: '$5\\,\\text{V}$' },
      { id: 'B', text: '$20\\,\\text{V}$' },
      { id: 'C', text: '$12\\,\\text{V}$' },
    ],
    correctOption: 'B',
    explanations: {
      A: 'Incorrecta. $5\\,\\text{V}$ corresponde a dividir $R/I$ en lugar de multiplicar.',
      B: 'Correcta. Por la ley de Ohm: $V = I R = (2)(10) = 20\\,\\text{V}$.',
      C: 'Incorrecta. $12\\,\\text{V}$ resultaría de sumar $I+R$, lo cual no es correcto.',
    },
  },
]

export function getQuestionsByAreaId(areaId: string): BankQuestion[] {
  return MOCK_QUESTIONS.filter((q) => q.areaId === areaId)
}

export function getQuestionsByModuleId(moduleId: string): BankQuestion[] {
  return MOCK_QUESTIONS.filter((q) => q.areaId === `mod-${moduleId}`)
}
