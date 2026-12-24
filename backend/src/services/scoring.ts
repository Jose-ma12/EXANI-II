import type { AttemptDoc, AttemptItem, OptionLabel, QuestionDoc } from '../db/collections.js'
import type { Bank } from './bank.js'
import { contentResolver, type AttemptSnapshotDoc } from './attemptSnapshot.js'

export interface ScoredArea {
  areaId: string
  areaName: string
  /** Catalog sort_order of the area (the order of the exam). */
  areaOrder: number
  kind: 'transversal' | 'modulo' | 'diagnostico'
  correct: number
  total: number
  percent: number
  /** One row per official subarea of the area (catalog order); `label` is the subarea name. */
  breakdown: { slug: string; label: string; correct: number; total: number; percent: number }[]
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

/** One item's result: the values frozen at finalization when present, otherwise scored against the current bank. */
export function scoreAttemptItem(item: Pick<AttemptItem, 'selected_option' | 'correct_option' | 'is_correct'>, q: QuestionDoc) {
  const selected = item.selected_option ?? null
  if (item.correct_option) {
    return { correctOption: item.correct_option, isCorrect: item.is_correct ?? (selected !== null && selected === item.correct_option) }
  }
  return scoreItem(q, selected)
}

/** Copies the current correct option and result into every item; runs once, inside the finalize transaction. */
export function freezeItemResults(attempt: AttemptDoc, bank: Bank) {
  for (const item of attempt.items) {
    const q = bank.questions.get(item.question_id)
    if (!q) continue
    const { correctOption, isCorrect } = scoreItem(q, item.selected_option ?? null)
    item.correct_option = correctOption
    item.is_correct = isCorrect
  }
}

/**
 * Pure function over the attempt and the in-memory bank (no Firestore reads). With the attempt's snapshot,
 * questions, options, explanations and readings are the ones the student saw, whatever the bank says now.
 */
export function scoreAttempt(attempt: AttemptDoc, bank: Bank, snapshot: AttemptSnapshotDoc | null = null) {
  const scored: ScoredQuestion[] = []
  // Official subarea and catalog order of each scored question, used for the per-area breakdown
  const meta = new Map<ScoredQuestion, { subareaSlug: string; subareaName: string; subareaOrder: number; areaOrder: number }>()
  const contentOf = contentResolver(bank, snapshot)

  for (const item of [...attempt.items].sort((a, b) => a.position - b.position)) {
    const c = contentOf(item)
    if (!c) continue
    const selected = (item.selected_option ?? null) as OptionLabel | null
    const correctOption = item.correct_option ?? c.correctOption
    const isCorrect = item.correct_option && item.is_correct !== undefined ? item.is_correct : selected !== null && selected === correctOption
    const explanations = { A: '', B: '', C: '' } as Record<OptionLabel, string>
    for (const o of c.options) explanations[o.label] = o.explanation
    const entry: ScoredQuestion = {
      question: {
        id: c.slug,
        areaId: c.areaSlug,
        areaName: c.areaName,
        areaKind: c.areaKind,
        subject: c.areaName,
        topic: c.topic,
        passageId: c.passage?.slug ?? undefined,
        passageText: c.passage?.text ?? undefined,
        passageTitle: c.passage?.title ?? undefined,
        prompt: c.prompt,
        options: c.options.map((o) => ({ id: o.label, text: o.text })),
        imageUrl: c.imageUrl,
      },
      selected,
      correctOption,
      isCorrect,
      explanations,
    }
    scored.push(entry)
    meta.set(entry, { subareaSlug: c.subareaSlug, subareaName: c.subareaName, subareaOrder: c.subareaOrder, areaOrder: c.areaOrder })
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
    // Official subareas in catalog order, labelled like the teacher summary (summarizeAttempt.bySubarea)
    const bySub = new Map<string, { label: string; order: number; arr: ScoredQuestion[] }>()
    for (const it of items) {
      const m = meta.get(it)!
      const group = bySub.get(m.subareaSlug) ?? { label: m.subareaName, order: m.subareaOrder, arr: [] }
      group.arr.push(it)
      bySub.set(m.subareaSlug, group)
    }
    const breakdown = [...bySub.entries()]
      .sort((a, b) => a[1].order - b[1].order || a[0].localeCompare(b[0]))
      .map(([slug, { label, arr }]) => {
        const correct = arr.filter((x) => x.isCorrect).length
        const total = arr.length
        return { slug, label, correct, total, percent: total === 0 ? 0 : (correct / total) * 100 }
      })
    const correct = items.filter((x) => x.isCorrect).length
    const total = items.length
    const score: ScoredArea = {
      areaId,
      areaOrder: meta.get(first)!.areaOrder,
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
  // Same order as in the exam: catalog sort_order (transversal areas first, then the modules)
  areaScores.sort((a, b) => a.areaOrder - b.areaOrder || a.areaName.localeCompare(b.areaName, 'es'))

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
