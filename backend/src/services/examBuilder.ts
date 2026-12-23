import type { AreaDoc, AttemptDoc, OptionLabel, QuestionDoc } from '../db/collections.js'
import { getBank, type Bank } from './bank.js'
import { scoreAttemptItem } from './scoring.js'

export type AttemptMode = 'full' | 'practice' | 'retry_wrong'

export interface BuildAttemptInput {
  mode: AttemptMode
  selectedModuleSlugs: string[]
  includeEnglish: boolean
  /** Practice only: "area/subarea" keys; an area without any listed keeps every subarea. */
  subareaSlugs?: string[]
  /** Practice only: at most this many questions in total, never splitting a reading. */
  questionLimit?: number | null
  /** Question id -> how recently the user saw it (higher = more recent); unseen questions come first. */
  seen?: Map<string, number>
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

/** Questions sharing a reading form one block (ordered by slug); questions without one are blocks of one. */
function toBlocks(rows: QuestionDoc[]): QuestionDoc[][] {
  const byPassage = new Map<string, QuestionDoc[]>()
  const blocks: QuestionDoc[][] = []
  for (const q of [...rows].sort(bySlug)) {
    if (!q.passage_id) {
      blocks.push([q])
      continue
    }
    const block = byPassage.get(q.passage_id)
    if (block) block.push(q)
    else {
      const created = [q]
      byPassage.set(q.passage_id, created)
      blocks.push(created)
    }
  }
  return blocks
}

function shuffledBlocks<T>(items: T[], random: () => number): T[] {
  const copy = [...items]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j]!, copy[i]!]
  }
  return copy
}

/** 0 for a block nobody saw recently; otherwise how recently its most recent question was seen. */
export type BlockRank = (block: QuestionDoc[]) => number
const noRank: BlockRank = () => 0
export function rankBySeen(seen: Map<string, number> | undefined): BlockRank {
  if (!seen?.size) return noRank
  return (block) => Math.max(0, ...block.map((q) => seen.get(q.id) ?? 0))
}

/**
 * Picks shuffled blocks whose sizes add up to exactly `quota` (backtracking, memoizing dead ends).
 * Without an exact combination it targets the largest reachable total below the quota. Blocks with a lower
 * `rank` are tried first (unseen before seen, and the ones seen longest ago before the recent ones).
 */
function pickBlocks(blocks: QuestionDoc[][], quota: number, random: () => number, rank: BlockRank = noRank): { picked: QuestionDoc[][]; exact: boolean } {
  // Stable sort after the shuffle: random order inside each rank
  const shuffled = shuffledBlocks(blocks, random).map((b) => ({ b, r: rank(b) })).sort((x, y) => x.r - y.r).map((x) => x.b)

  // reachable[s] = some subset of blocks sums to s
  const reachable = new Array<boolean>(quota + 1).fill(false)
  reachable[0] = true
  for (const b of shuffled) {
    for (let s = quota; s >= b.length; s--) if (reachable[s - b.length]) reachable[s] = true
  }
  let target = quota
  while (target > 0 && !reachable[target]) target--

  const dead = new Set<string>()
  const chosen: QuestionDoc[][] = []
  const search = (i: number, remaining: number): boolean => {
    if (remaining === 0) return true
    if (i >= shuffled.length || dead.has(`${i}:${remaining}`)) return false
    const block = shuffled[i]!
    if (block.length <= remaining) {
      chosen.push(block)
      if (search(i + 1, remaining - block.length)) return true
      chosen.pop()
    }
    if (search(i + 1, remaining)) return true
    dead.add(`${i}:${remaining}`)
    return false
  }
  search(0, target)
  return { picked: chosen, exact: target === quota }
}

/**
 * Full-mode selection for one area: each subarea is filled up to its own quota, and a shared reading
 * always enters whole and contiguous. Subareas keep the catalog order.
 */
export function selectFullAreaQuestions(area: AreaDoc, rows: QuestionDoc[], random: () => number = Math.random, rank: BlockRank = noRank): { picked: QuestionDoc[]; warnings: string[] } {
  const warnings: string[] = []
  const picked: QuestionDoc[] = []
  const groups = area.subareas.length
    ? area.subareas.map((s) => ({ name: s.name, quota: s.question_quota, rows: rows.filter((q) => q.subarea_slug === s.slug) }))
    : [{ name: area.name, quota: area.question_quota, rows }]

  for (const g of groups) {
    const { picked: blocks, exact } = pickBlocks(toBlocks(g.rows), g.quota, random, rank)
    const count = blocks.reduce((n, b) => n + b.length, 0)
    if (!exact) {
      warnings.push(`"${area.name}" › "${g.name}": no hay una combinación de lecturas que sume ${g.quota} reactivos; se usarán ${count}.`)
    }
    for (const b of blocks) picked.push(...b)
  }
  return { picked, warnings }
}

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

  const rank = rankBySeen(input.seen)
  const practice = input.mode !== 'full'
  // Practice only: the chosen subareas of each area ("area/subarea"); an area not listed keeps all of them
  const subareas = new Map<string, Set<string>>()
  for (const key of practice ? input.subareaSlugs ?? [] : []) {
    const [areaSlug, subSlug] = key.split('/')
    if (!areaSlug || !subSlug) continue
    subareas.set(areaSlug, (subareas.get(areaSlug) ?? new Set()).add(subSlug))
  }
  const narrowed = subareas.size > 0 || !!input.questionLimit

  const areas: { area: AreaDoc; blocks: QuestionDoc[][] }[] = []
  for (const areaSlug of targetAreaSlugs) {
    const area = bank.areaBySlug.get(areaSlug)
    if (!area) {
      warnings.push(`Área no encontrada: ${areaSlug}`)
      continue
    }
    const only = subareas.get(area.slug)
    const rows = [...bank.questions.values()]
      .filter((q) => q.area_slug === area.slug && q.status === 'active' && (!only || only.has(q.subarea_slug)))
      .sort(bySlug)

    if (!practice) {
      const full = selectFullAreaQuestions(area, rows, Math.random, rank)
      warnings.push(...full.warnings)
      if (full.picked.length < area.question_quota) {
        warnings.push(`"${area.name}" tiene ${full.picked.length} de ${area.question_quota} reactivos disponibles. Se usarán los disponibles.`)
      }
      coverage.push({ areaSlug, requested: area.question_quota, selected: full.picked.length })
      for (const row of full.picked) selected.push(toBuilt(bank, row))
      continue
    }
    if (!narrowed && rows.length < area.question_quota) {
      warnings.push(`"${area.name}" tiene ${rows.length} de ${area.question_quota} reactivos disponibles. Se usarán los disponibles.`)
    }
    areas.push({ area, blocks: toBlocks(rows) })
  }
  if (!practice) return { questions: selected, warnings, coverage }

  // Practice: a limit keeps whole readings, preferring what the user has not seen lately
  let kept: Set<QuestionDoc[]> | null = null
  const limit = input.questionLimit ?? null
  const all = areas.flatMap((a) => a.blocks)
  const total = all.reduce((n, b) => n + b.length, 0)
  if (limit && limit < total) {
    const { picked, exact } = pickBlocks(all, limit, Math.random, rank)
    kept = new Set(picked)
    const count = picked.reduce((n, b) => n + b.length, 0)
    if (!exact) warnings.push(`No hay una combinación de lecturas completas que sume ${limit} reactivos; la práctica tendrá ${count}.`)
  }
  // Areas keep their order; inside each one the readings and questions are mixed (a reading stays together)
  for (const { area, blocks } of areas) {
    const chosen = shuffledBlocks(blocks.filter((b) => !kept || kept.has(b)), Math.random)
    const count = chosen.reduce((n, b) => n + b.length, 0)
    coverage.push({ areaSlug: area.slug, requested: blocks.reduce((n, b) => n + b.length, 0), selected: count })
    for (const block of chosen) for (const row of block) selected.push(toBuilt(bank, row))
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
      return !scoreAttemptItem(item, q).isCorrect
    })

  const warnings: string[] = []
  const coverage: CoverageItem[] = []
  const selected = failed.map((item) => toBuilt(bank, bank.questions.get(item.question_id)!))
  if (selected.length === 0) warnings.push('No había preguntas falladas o sin responder para repetir.')
  coverage.push({ areaSlug: 'retry_wrong', requested: failed.length, selected: selected.length })
  const sourceModules: string[] = Array.isArray(attempt.selected_module_slugs) ? attempt.selected_module_slugs : []
  return { questions: selected, warnings, coverage, sourceMode: attempt.mode, sourceModules, includeEnglish: !!attempt.include_english }
}
