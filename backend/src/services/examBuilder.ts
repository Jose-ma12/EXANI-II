import type { AttemptDoc, OptionLabel, QuestionDoc } from '../db/collections.js'
import { getBank, type Bank } from './bank.js'
import { scoreItem } from './scoring.js'

export type AttemptMode = 'full' | 'practice' | 'retry_wrong'

export interface BuildAttemptInput {
  mode: AttemptMode
  selectedModuleSlugs: string[]
  includeEnglish: boolean
}

export interface CoverageItem {
  areaSlug: string
  requested: number
  selected: number
}

export interface BuiltQuestion {
  questionId: string
  slug: string
  areaId: string
  areaSlug: string
  areaName: string
  areaKind: 'transversal' | 'modulo' | 'diagnostico'
  subareaName: string
  topic: string
  passageId: string | null
  passageTitle: string | null
  passageText: string | null
  prompt: string
  imageUrl: string | null
  options: { label: OptionLabel; text: string }[]
  optionOrder: OptionLabel[]
}

export async function validateModuleSelection(mode: AttemptMode, moduleSlugs: string[]) {
  const bank = await getBank()
  const unique = [...new Set(moduleSlugs)]
  const rows = unique.map((slug) => bank.areaBySlug.get(slug))
  if (rows.some((r) => !r)) {
    return { ok: false as const, message: 'Uno o más módulos/áreas no existen en el catálogo.' }
  }
  const modules = rows.filter((r) => r !== undefined)

  if (mode !== 'full') {
    // practice: allow 1+ areas/módulos without strict pairing rules
    if (unique.length === 0) return { ok: false as const, message: 'Selecciona al menos un área o módulo para practicar.' }
    return { ok: true as const, normalized: unique }
  }

  // full mode: only disciplinary modules allowed in selection
  if (modules.some((m) => !m.is_module)) {
    return { ok: false as const, message: 'En simulacro completo la selección debe ser de módulos disciplinares (las áreas transversales se incluyen automáticamente).' }
  }

  const hasPremed = modules.some((m) => m.is_standalone || m.slug === 'premedicina')
  const hasGeneral = modules.some((m) => m.is_general)
  const hasSpecific = modules.some((m) => !m.is_general && !m.is_standalone)

  if (hasPremed) {
    if (unique.length !== 1) return { ok: false as const, message: 'Premedicina vale 48 reactivos y no se puede combinar con ningún otro módulo.' }
    return { ok: true as const, normalized: unique }
  }
  if (hasGeneral) {
    if (hasSpecific) return { ok: false as const, message: 'Los módulos generales no se pueden mezclar con módulos específicos.' }
    const sorted = [...unique].sort()
    const valid = sorted.length === 2 && sorted[0] === 'ciencias-experimentales' && sorted[1] === 'ciencias-sociales'
    if (!valid) return { ok: false as const, message: 'Los módulos generales solo pueden elegirse juntos: Ciencias experimentales + Ciencias sociales.' }
    return { ok: true as const, normalized: unique }
  }
  if (unique.length !== 2) return { ok: false as const, message: 'Elige exactamente 2 módulos específicos (24 reactivos cada uno).' }
  return { ok: true as const, normalized: unique }
}

function pickRandom<T>(arr: T[], n: number): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j] as T, copy[i] as T]
  }
  return copy.slice(0, n)
}

function shuffleOptions(): OptionLabel[] {
  return pickRandom(['A', 'B', 'C'] as OptionLabel[], 3)
}

const bySlug = (a: QuestionDoc, b: QuestionDoc) => a.slug.localeCompare(b.slug, 'es', { numeric: true })

function toBuilt(bank: Bank, q: QuestionDoc): BuiltQuestion {
  const area = bank.areaBySlug.get(q.area_slug)!
  const sub = area.subareas.find((s) => s.slug === q.subarea_slug)
  const passage = q.passage_id ? bank.passages.get(q.passage_id) : undefined
  return {
    questionId: q.id,
    slug: q.slug,
    areaId: area.slug,
    areaSlug: area.slug,
    areaName: area.name,
    areaKind: area.kind,
    subareaName: sub?.name ?? '',
    topic: q.topic || sub?.name || '',
    passageId: q.passage_id ?? null,
    passageTitle: passage?.title ?? null,
    passageText: passage?.text ?? null,
    prompt: q.prompt,
    imageUrl: q.image_url ?? null,
    options: q.options.map((o) => ({ label: o.label, text: o.text })),
    optionOrder: shuffleOptions(),
  }
}

export async function buildAttemptQuestions(input: BuildAttemptInput): Promise<{ questions: BuiltQuestion[]; warnings: string[]; coverage: CoverageItem[] }> {
  const bank = await getBank()
  const warnings: string[] = []
  const coverage: CoverageItem[] = []
  const selected: BuiltQuestion[] = []

  const targetAreaSlugs: string[] = []
  if (input.mode === 'full') {
    targetAreaSlugs.push('lectora', 'redaccion', 'matematica')
    targetAreaSlugs.push(...input.selectedModuleSlugs)
    if (input.includeEnglish) targetAreaSlugs.push('ingles')
  } else {
    // practice: allow passing transversal/module slugs directly
    targetAreaSlugs.push(...input.selectedModuleSlugs)
    if (input.includeEnglish && !targetAreaSlugs.includes('ingles')) targetAreaSlugs.push('ingles')
  }

  for (const areaSlug of targetAreaSlugs) {
    const area = bank.areaBySlug.get(areaSlug)
    if (!area) {
      warnings.push(`Área no encontrada: ${areaSlug}`)
      continue
    }
    const requested = area.question_quota
    const rows = [...bank.questions.values()].filter((q) => q.area_slug === area.slug && q.status === 'active').sort(bySlug)

    const picked = input.mode === 'full' ? pickRandom(rows, requested) : rows
    if (picked.length < requested) {
      warnings.push(`"${area.name}" tiene ${picked.length} de ${requested} reactivos disponibles. Se usarán los disponibles.`)
    }
    coverage.push({ areaSlug, requested, selected: picked.length })
    for (const row of picked) selected.push(toBuilt(bank, row))
  }

  return { questions: selected, warnings, coverage }
}

export async function buildRetryQuestions(attempt: AttemptDoc): Promise<{ questions: BuiltQuestion[]; warnings: string[]; coverage: CoverageItem[]; sourceMode: string; sourceModules: string[]; includeEnglish: boolean }> {
  const bank = await getBank()
  // Failed or unanswered, non-diagnostic questions of the source attempt, in their original order
  const failed = [...attempt.items]
    .sort((a, b) => a.position - b.position)
    .filter((item) => {
      const q = bank.questions.get(item.question_id)
      if (!q || bank.areaBySlug.get(q.area_slug)?.is_diagnostic) return false
      return !scoreItem(q, item.selected_option).isCorrect
    })

  const warnings: string[] = []
  const coverage: CoverageItem[] = []
  const selected = failed.map((item) => toBuilt(bank, bank.questions.get(item.question_id)!))
  if (selected.length === 0) warnings.push('No había preguntas falladas o sin responder para repetir.')
  coverage.push({ areaSlug: 'retry_wrong', requested: failed.length, selected: selected.length })
  const sourceModules: string[] = Array.isArray(attempt.selected_module_slugs) ? attempt.selected_module_slugs : []
  return { questions: selected, warnings, coverage, sourceMode: attempt.mode, sourceModules, includeEnglish: !!attempt.include_english }
}
