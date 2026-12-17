import type { AttemptDoc, OptionLabel, QuestionDoc } from '../db/collections.js'
import type { Bank } from './bank.js'

export interface ScoredArea {
  areaId: string
  areaName: string
  kind: 'transversal' | 'modulo' | 'diagnostico'
  correct: number
  total: number
  percent: number
  breakdown: { label: string; correct: number; total: number; percent: number }[]
}

export interface ScoredQuestion {
  question: {
    id: string
    areaId: string
    areaName: string
    areaKind: 'transversal' | 'modulo' | 'diagnostico'
    subject: string
    topic: string
    passageId?: string
    passageText?: string
    passageTitle?: string
    prompt: string
    options: { id: OptionLabel; text: string }[]
    imageUrl?: string
  }
  selected: OptionLabel | null
  correctOption: OptionLabel
  isCorrect: boolean
  explanations: Record<OptionLabel, string>
}

export function scoreItem(q: QuestionDoc, selected: OptionLabel | null) {
  const correctOption = (q.options.find((o) => o.is_correct)?.label ?? 'A') as OptionLabel
  return { correctOption, isCorrect: selected !== null && selected === correctOption }
}

/** Pure function over the attempt and the in-memory bank (no Firestore reads). */
export function scoreAttempt(attempt: AttemptDoc, bank: Bank) {
  const scored: ScoredQuestion[] = []

  for (const item of [...attempt.items].sort((a, b) => a.position - b.position)) {
    const q = bank.questions.get(item.question_id)
    const area = q ? bank.areaBySlug.get(q.area_slug) : undefined
    if (!q || !area) continue
    const sub = area.subareas.find((s) => s.slug === q.subarea_slug)
    const passage = q.passage_id ? bank.passages.get(q.passage_id) : undefined
    const opts = [...q.options].sort((a, b) => a.label.localeCompare(b.label))
    const selected = (item.selected_option ?? null) as OptionLabel | null
    const { correctOption, isCorrect } = scoreItem(q, selected)
    const explanations = { A: '', B: '', C: '' } as Record<OptionLabel, string>
    for (const o of opts) explanations[o.label] = o.explanation || ''
    scored.push({
      question: {
        id: q.slug,
        areaId: area.slug,
        areaName: area.name,
        areaKind: area.kind,
        subject: area.name,
        topic: q.topic || sub?.name || '',
        passageId: passage?.slug ?? undefined,
        passageText: passage?.text ?? undefined,
        passageTitle: passage?.title ?? undefined,
        prompt: q.prompt,
        options: opts.map((o) => ({ id: o.label, text: o.text })),
        imageUrl: q.image_url ?? undefined,
      },
      selected,
      correctOption,
      isCorrect,
      explanations,
    })
  }

  const evaluable = scored.filter((s) => s.question.areaKind !== 'diagnostico')
  const totalCorrect = evaluable.filter((s) => s.isCorrect).length
  const totalEvaluable = evaluable.length
  const globalPercent = totalEvaluable === 0 ? 0 : (totalCorrect / totalEvaluable) * 100
  const estimatedIndex = Math.round(700 + (globalPercent / 100) * 600)

  const areaMap = new Map<string, ScoredQuestion[]>()
  for (const s of scored) {
    const list = areaMap.get(s.question.areaId) ?? []
    list.push(s)
    areaMap.set(s.question.areaId, list)
  }

  const areaScores: ScoredArea[] = []
  let englishDiagnostic: ScoredArea | null = null
  for (const [areaId, items] of areaMap.entries()) {
    const first = items[0]!
    const bySub = new Map<string, ScoredQuestion[]>()
    for (const it of items) {
      const k = it.question.topic || 'General'
      const list = bySub.get(k) ?? []
      list.push(it)
      bySub.set(k, list)
    }
    const breakdown = [...bySub.entries()].map(([label, arr]) => {
      const correct = arr.filter((x) => x.isCorrect).length
      const total = arr.length
      return { label, correct, total, percent: total === 0 ? 0 : (correct / total) * 100 }
    })
    const correct = items.filter((x) => x.isCorrect).length
    const total = items.length
    const score: ScoredArea = {
      areaId,
      areaName: first.question.areaName,
      kind: first.question.areaKind,
      correct,
      total,
      percent: total === 0 ? 0 : (correct / total) * 100,
      breakdown,
    }
    if (score.kind === 'diagnostico') englishDiagnostic = score
    else areaScores.push(score)
  }
  areaScores.sort((a, b) => {
    const order = { transversal: 0, modulo: 1, diagnostico: 2 } as const
    return (order[a.kind] - order[b.kind]) || a.areaName.localeCompare(b.areaName, 'es')
  })

  const englishLevel: 'Satisfactorio' | 'Aún no satisfactorio' | null = englishDiagnostic
    ? (englishDiagnostic.percent >= 60 ? 'Satisfactorio' : 'Aún no satisfactorio')
    : null

  return {
    estimatedIndexIsOrientative: true, // índice orientativo 700-1300
    totalCorrect,
    totalQuestions: scored.length,
    totalEvaluable,
    globalPercent,
    estimatedIndex,
    areaScores,
    englishDiagnostic,
    englishLevel,
    questions: scored,
  }
}
