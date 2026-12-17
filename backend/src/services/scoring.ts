import { query, type Query } from '../db/index.js'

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
    options: { id: 'A' | 'B' | 'C'; text: string }[]
    imageUrl?: string
  }
  selected: 'A' | 'B' | 'C' | null
  correctOption: 'A' | 'B' | 'C'
  isCorrect: boolean
  explanations: Record<'A' | 'B' | 'C', string>
}

export async function scoreAttempt(attemptId: string, db: Query = query) {
  const rows = await db.all(`
    SELECT aq.position, aq.selected_option, aq.option_order,
           q.id as qid, q.slug as qslug, q.topic, q.prompt, q.image_url,
           a.slug as area_slug, a.name as area_name, a.kind as area_kind, a.is_diagnostic,
           s.name as subarea_name,
           p.slug as passage_slug, p.title as passage_title, p.text as passage_text
    FROM attempt_questions aq
    JOIN questions q ON q.id = aq.question_id
    JOIN areas a ON a.id = q.area_id
    JOIN subareas s ON s.id = q.subarea_id
    LEFT JOIN passages p ON p.id = q.passage_id
    WHERE aq.attempt_id = ?
    ORDER BY aq.position
  `, [attemptId])

  const optionRows = rows.length
    ? await db.all(`SELECT question_id, label, text, is_correct, explanation FROM question_options WHERE question_id = ANY(?::int[]) ORDER BY question_id, label`, [rows.map((r) => r.qid)])
    : []
  const scored: ScoredQuestion[] = []

  for (const r of rows) {
    const opts = optionRows.filter((o) => o.question_id === r.qid)
    const correct = opts.find((o) => o.is_correct === true)
    const correctOption = (correct?.label ?? 'A') as 'A' | 'B' | 'C'
    const selected = (r.selected_option ?? null) as 'A' | 'B' | 'C' | null
    const explanations = { A: '', B: '', C: '' } as Record<'A' | 'B' | 'C', string>
    for (const o of opts) explanations[o.label as 'A' | 'B' | 'C'] = o.explanation || ''
    scored.push({
      question: {
        id: r.qslug,
        areaId: r.area_slug,
        areaName: r.area_name,
        areaKind: r.area_kind,
        subject: r.area_name,
        topic: r.topic || r.subarea_name,
        passageId: r.passage_slug ?? undefined,
        passageText: r.passage_text ?? undefined,
        passageTitle: r.passage_title ?? undefined,
        prompt: r.prompt,
        options: opts.map((o) => ({ id: o.label as 'A' | 'B' | 'C', text: o.text })) as any,
        imageUrl: r.image_url ?? undefined,
      },
      selected,
      correctOption,
      isCorrect: selected !== null && selected === correctOption,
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

