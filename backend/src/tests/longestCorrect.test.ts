import { describe, expect, it } from 'vitest'
import { longestCorrectReport } from '../db/questionBank.js'
import type { ImportQuestionInput } from '../schemas/examSchemas.js'

function q(slug: string, areaSlug: string, a: string, b: string, c: string): ImportQuestionInput {
  // Option A is always the correct one
  return {
    slug, areaSlug, subareaSlug: 'x', topic: '', prompt: slug, difficulty: 'medium', status: 'active',
    options: [
      { label: 'A', text: a, isCorrect: true, explanation: 'e' },
      { label: 'B', text: b, isCorrect: false, explanation: 'e' },
      { label: 'C', text: c, isCorrect: false, explanation: 'e' },
    ],
  }
}

describe('longestCorrectReport', () => {
  it('counts only strictly longest correct options and warns above 40 %', () => {
    const report = longestCorrectReport([
      q('fis-1', 'fisica', 'respuesta larga', 'corta', 'media'),
      q('fis-2', 'fisica', 'empate', 'empate', 'x'), // tie with a distractor: not strictly longest
      q('fis-3', 'fisica', 'a', 'bb', 'cc'),
      q('fis-4', 'fisica', '  bastante larga  ', 'corta', 'otra'), // surrounding spaces are ignored
      q('qui-1', 'quimica', 'no', 'distractor largo', 'otro'),
      q('qui-2', 'quimica', 'si', 'distractor', 'otro largo'),
      q('qui-3', 'quimica', 'la más larga de todas', 'b', 'c'),
    ])
    const fisica = report.find((r) => r.areaSlug === 'fisica')!
    expect(fisica).toMatchObject({ total: 4, count: 2, slugs: ['fis-1', 'fis-4'], warn: true })
    expect(fisica.ratio).toBe(0.5)

    const quimica = report.find((r) => r.areaSlug === 'quimica')!
    expect(quimica).toMatchObject({ total: 3, count: 1, slugs: ['qui-3'], warn: false })

    // Areas without questions are omitted
    expect(report.map((r) => r.areaSlug).sort()).toEqual(['fisica', 'quimica'])
  })

  it('does not warn at exactly 40 %', () => {
    const rows = [
      q('h-1', 'historia', 'larga larga', 'b', 'c'),
      q('h-2', 'historia', 'larga larga', 'b', 'c'),
      q('h-3', 'historia', 'a', 'bbbb', 'c'),
      q('h-4', 'historia', 'a', 'bbbb', 'c'),
      q('h-5', 'historia', 'a', 'bbbb', 'c'),
    ]
    const [row] = longestCorrectReport(rows)
    expect(row).toMatchObject({ count: 2, total: 5, warn: false })
  })
})

describe('longestCorrectReport and drafts (Fase 9)', () => {
  it('leaves draft questions out of the count', () => {
    const draft = { ...q('h-9', 'historia', 'la más larga de todas', 'b', 'c'), status: 'draft' as const }
    const [row] = longestCorrectReport([q('h-1', 'historia', 'a', 'bbbb', 'c'), draft])
    expect(row).toMatchObject({ total: 1, count: 0, slugs: [] })
  })
})
