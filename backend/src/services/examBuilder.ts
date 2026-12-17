import { query } from '../db/index.js'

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
  questionId: number
  slug: string
  areaId: number
  areaSlug: string
  areaName: string
  areaKind: 'transversal' | 'modulo' | 'diagnostico'
  subareaName: string
  topic: string
  passageId: number | null
  passageTitle: string | null
  passageText: string | null
  prompt: string
  imageUrl: string | null
  options: { label: 'A' | 'B' | 'C'; text: string }[]
  optionOrder: ('A' | 'B' | 'C')[]
}

export async function validateModuleSelection(mode: AttemptMode, moduleSlugs: string[]) {
  const unique = [...new Set(moduleSlugs)]
  const rows = await Promise.all(unique.map((slug) => query.get(`SELECT slug, is_module, is_general, is_standalone, name, kind FROM areas WHERE slug = ?`, [slug])))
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

function shuffleOptions(): ('A' | 'B' | 'C')[] {
  return pickRandom(['A', 'B', 'C'] as ('A' | 'B' | 'C')[], 3)
}

function getAreaBySlug(slug: string) {
  return query.get(`SELECT * FROM areas WHERE slug = ?`, [slug])
}

type OptionRow = { question_id: number; label: 'A' | 'B' | 'C'; text: string }

// One query for the options of many questions (avoids one round trip per question)
async function getOptionsByQuestion(questionIds: number[]) {
  const map = new Map<number, { label: 'A' | 'B' | 'C'; text: string }[]>()
  if (questionIds.length === 0) return map
  const rows = await query.all<OptionRow>(`SELECT question_id, label, text FROM question_options WHERE question_id = ANY(?::int[]) ORDER BY question_id, label`, [questionIds])
  for (const r of rows) {
    const list = map.get(r.question_id) ?? []
    list.push({ label: r.label, text: r.text })
    map.set(r.question_id, list)
  }
  return map
}

export async function buildAttemptQuestions(input: BuildAttemptInput): Promise<{ questions: BuiltQuestion[]; warnings: string[]; coverage: CoverageItem[] }> {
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
    const area = await getAreaBySlug(areaSlug)
    if (!area) {
      warnings.push(`Área no encontrada: ${areaSlug}`)
      continue
    }
    const requested = area.question_quota as number
    const rows = await query.all(`
      SELECT q.id, q.slug, q.area_id, q.subarea_id, q.topic, q.passage_id, q.prompt, q.image_url,
             a.slug as area_slug, a.name as area_name, a.kind as area_kind,
             s.name as subarea_name, p.title as passage_title, p.text as passage_text
      FROM questions q
      JOIN areas a ON a.id = q.area_id
      JOIN subareas s ON s.id = q.subarea_id
      LEFT JOIN passages p ON p.id = q.passage_id
      WHERE q.area_id = ? AND q.status = 'active'
      ORDER BY q.id
    `, [area.id])

    const picked = input.mode === 'full' ? pickRandom(rows, requested) : rows
    if (picked.length < requested) {
      warnings.push(`"${area.name}" tiene ${picked.length} de ${requested} reactivos disponibles. Se usarán los disponibles.`)
    }
    coverage.push({ areaSlug, requested, selected: picked.length })

    const optionsByQuestion = await getOptionsByQuestion(picked.map((r) => r.id))
    for (const row of picked) {
      const opts = optionsByQuestion.get(row.id) ?? []
      const optionOrder = shuffleOptions()
      selected.push({
        questionId: row.id,
        slug: row.slug,
        areaId: row.area_id,
        areaSlug: row.area_slug,
        areaName: row.area_name,
        areaKind: row.area_kind,
        subareaName: row.subarea_name,
        topic: row.topic || row.subarea_name,
        passageId: row.passage_id ?? null,
        passageTitle: row.passage_title ?? null,
        passageText: row.passage_text ?? null,
        prompt: row.prompt,
        imageUrl: row.image_url ?? null,
        options: opts,
        optionOrder,
      })
    }
  }

  return { questions: selected, warnings, coverage }
}

export async function buildRetryQuestions(sourceAttemptId: string): Promise<{ questions: BuiltQuestion[]; warnings: string[]; coverage: CoverageItem[]; sourceMode: string; sourceModules: string[]; includeEnglish: boolean }> {
  const attempt = await query.get(`SELECT * FROM exam_attempts WHERE id = ?`, [sourceAttemptId])
  if (!attempt) throw new Error('Intento origen no encontrado')
  const rows = await query.all(`
    SELECT aq.question_id, aq.position
    FROM attempt_questions aq
    JOIN questions q ON q.id = aq.question_id
    JOIN areas a ON a.id = q.area_id
    WHERE aq.attempt_id = ?
      AND a.is_diagnostic = false
      AND (
        aq.selected_option IS NULL
        OR NOT EXISTS (
          SELECT 1 FROM question_options qo
          WHERE qo.question_id = aq.question_id AND qo.label = aq.selected_option AND qo.is_correct = true
        )
      )
    ORDER BY aq.position
  `, [sourceAttemptId])

  const warnings: string[] = []
  const coverage: CoverageItem[] = []
  const selected: BuiltQuestion[] = []
  const optionsByQuestion = await getOptionsByQuestion(rows.map((r) => r.question_id))
  for (const r of rows) {
    const row = await query.get(`
      SELECT q.id, q.slug, q.area_id, q.subarea_id, q.topic, q.passage_id, q.prompt, q.image_url,
             a.slug as area_slug, a.name as area_name, a.kind as area_kind,
             s.name as subarea_name, p.title as passage_title, p.text as passage_text
      FROM questions q
      JOIN areas a ON a.id = q.area_id
      JOIN subareas s ON s.id = q.subarea_id
      LEFT JOIN passages p ON p.id = q.passage_id
      WHERE q.id = ?
    `, [r.question_id])
    if (!row) continue
    const opts = optionsByQuestion.get(row.id) ?? []
    selected.push({
      questionId: row.id,
      slug: row.slug,
      areaId: row.area_id,
      areaSlug: row.area_slug,
      areaName: row.area_name,
      areaKind: row.area_kind,
      subareaName: row.subarea_name,
      topic: row.topic || row.subarea_name,
      passageId: row.passage_id ?? null,
      passageTitle: row.passage_title ?? null,
      passageText: row.passage_text ?? null,
      prompt: row.prompt,
      imageUrl: row.image_url ?? null,
      options: opts,
      optionOrder: shuffleOptions(),
    })
  }
  if (selected.length === 0) warnings.push('No había preguntas falladas o sin responder para repetir.')
  coverage.push({ areaSlug: 'retry_wrong', requested: rows.length, selected: selected.length })
  const sourceModules: string[] = Array.isArray(attempt.selected_module_slugs) ? attempt.selected_module_slugs : []
  return { questions: selected, warnings, coverage, sourceMode: attempt.mode, sourceModules, includeEnglish: !!attempt.include_english }
}
