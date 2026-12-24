import { z } from 'zod'

export const optionLabelSchema = z.enum(['A', 'B', 'C'])

// Practice durations above this are rejected (a simulacro is fixed by the server at 270 minutes)
export const MAX_PRACTICE_SECONDS = 6 * 60 * 60

/**
 * Two options with the same text once spaces are normalized make a question unanswerable. Case still counts:
 * a capitalization question (ri-007) has options that differ only in their capitals.
 */
export function addDuplicateOptionIssues(options: { label: string; text: string }[], ctx: z.RefinementCtx) {
  const seen = new Map<string, string>()
  options.forEach((o, idx) => {
    const key = o.text.replace(/\s+/g, ' ').trim()
    const first = seen.get(key)
    if (first) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options', idx, 'text'], message: `La opción ${o.label} tiene el mismo texto que la opción ${first}.` })
    else seen.set(key, o.label)
  })
}

export const createAttemptSchema = z.object({
  folio: z.string().min(1).max(80).default('EXA-LOCAL'),
  mode: z.enum(['full', 'practice', 'retry_wrong']),
  selectedModuleSlugs: z.array(z.string().min(1)).default([]),
  includeEnglish: z.boolean().default(false),
  durationSeconds: z.number().int().positive().max(MAX_PRACTICE_SECONDS, 'La duración máxima de una práctica es de 6 horas.').nullable().optional(),
  sourceAttemptId: z.string().optional(),
  // Practice only: "area/subarea" keys (an area without any keeps all its subareas) and a total question limit
  subareaSlugs: z.array(z.string().regex(/^[a-z0-9-]+\/[a-z0-9-]+$/, 'Subárea inválida: usa el formato área/subárea.')).max(100).optional(),
  questionLimit: z.number().int().min(1).max(200).nullable().optional(),
  // Only display data plus the assignment link (verified by the route); any other key is dropped
  config: z.object({
    nombre: z.string().max(120).optional(),
    sede: z.string().max(120).optional(),
    assignmentId: z.string().min(1).max(100).optional(),
  }).optional(),
})

// A full exam has fewer than 200 items; the cap keeps a single batch request small and bounded
export const MAX_ANSWER_BATCH = 250

const batchEntrySchema = z.object({
  questionId: z.string().min(1).max(200),
  selectedOption: optionLabelSchema.nullable().optional(),
  isFlagged: z.boolean().optional(),
}).refine((v) => v.selectedOption !== undefined || v.isFlagged !== undefined, {
  message: 'Cada respuesta debe incluir selectedOption o isFlagged.',
})

export const saveAnswersBatchSchema = z.object({
  answers: z.array(batchEntrySchema).min(1).max(MAX_ANSWER_BATCH),
})

/** Submit may carry the answers still pending on the client, applied in the same transaction that scores. */
export const submitAttemptSchema = z.object({
  answers: z.array(batchEntrySchema).max(MAX_ANSWER_BATCH).optional(),
})

export const importOptionSchema = z.object({
  label: optionLabelSchema,
  text: z.string().min(1),
  isCorrect: z.boolean(),
  explanation: z.string().min(1),
})

export const importQuestionSchema = z.object({
  slug: z.string().min(1),
  areaSlug: z.string().min(1),
  subareaSlug: z.string().min(1),
  topic: z.string().default(''),
  passageSlug: z.string().optional(),
  passageTitle: z.string().optional(),
  passageText: z.string().optional(),
  prompt: z.string().min(1),
  imageUrl: z.union([z.string().url().regex(/^https?:\/\//i), z.string().regex(/^\/uploads\/[\w-]+\.(png|jpe?g|webp)$/i)]).optional().nullable(),
  difficulty: z.enum(['easy', 'medium', 'hard']).default('medium'),
  status: z.enum(['draft', 'active', 'pilot']).default('active'),
  options: z.array(importOptionSchema).length(3),
}).superRefine((q, ctx) => {
  const labels = q.options.map((o) => o.label).sort().join(',')
  if (labels !== 'A,B,C') {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Las opciones deben ser exactamente A, B y C.' })
  }
  const correctCount = q.options.filter((o) => o.isCorrect).length
  if (correctCount !== 1) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['options'], message: 'Debe haber exactamente una opción correcta.' })
  }
  addDuplicateOptionIssues(q.options, ctx)
  if ((q.passageSlug && !q.passageText) || (!q.passageSlug && q.passageText)) {
    // allow passageSlug referencing existing passage without text; but if text provided slug required
  }
  if (q.passageText && !q.passageSlug) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['passageSlug'], message: 'passageSlug es requerido cuando se envía passageText.' })
  }
})

export const passageInputSchema = z.object({
  slug: z.string().min(1),
  title: z.string().optional().nullable(),
  text: z.string().min(1),
  areaSlug: z.string().min(1),
})

export const importBatchSchema = z.object({
  questions: z.array(importQuestionSchema).min(1),
})

export const reportSchema = z.object({
  questionId: z.string().min(1),
  attemptId: z.string().optional(),
  reason: z.string().min(1).max(120),
  notes: z.string().max(2000).default(''),
})

export type CreateAttemptInput = z.infer<typeof createAttemptSchema>
export type AnswerBatchEntry = z.infer<typeof batchEntrySchema>
export type ImportQuestionInput = z.infer<typeof importQuestionSchema>
export type PassageInput = z.infer<typeof passageInputSchema>
