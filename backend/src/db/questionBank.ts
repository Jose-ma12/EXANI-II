import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { z } from 'zod'
import { importQuestionSchema, passageInputSchema, type ImportQuestionInput, type PassageInput } from '../schemas/examSchemas.js'
import { OFFICIAL_AREAS } from './catalog.js'

/*
 * Original question bank: one JSON file per area/module in backend/src/db/questions/.
 *   { "areaSlug": "lectora", "passages": [{ slug, title, text }], "questions": [{ slug, subareaSlug, ... }] }
 * `areaSlug` is written once per file and injected into every passage and question before validating
 * them with the real schemas of examSchemas.ts.
 */
const here = path.dirname(fileURLToPath(import.meta.url))
// Works from src/db (tsx) and dist/db (compiled): the JSON files always live in src/db/questions
export const QUESTIONS_DIR = path.resolve(here, '../../src/db/questions')

const bankFileSchema = z.object({
  areaSlug: z.string().min(1),
  passages: z.array(z.record(z.string(), z.unknown())).default([]),
  questions: z.array(z.record(z.string(), z.unknown())).min(1),
})

export interface LoadedBank {
  files: { file: string; areaSlug: string; passages: number; questions: number }[]
  passages: PassageInput[]
  questions: ImportQuestionInput[]
  errors: string[]
}

function formatZod(err: z.ZodError) {
  return err.issues.map((i) => `${i.path.join('.') || '(raíz)'}: ${i.message}`).join('; ')
}

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').trim()

export function loadQuestionBank(dir = QUESTIONS_DIR): LoadedBank {
  const result: LoadedBank = { files: [], passages: [], questions: [], errors: [] }
  if (!fs.existsSync(dir)) {
    result.errors.push(`No existe la carpeta ${dir}`)
    return result
  }
  const areas = new Map(OFFICIAL_AREAS.map((a) => [a.slug, a]))
  const questionSlugs = new Map<string, string>()
  const passageSlugs = new Map<string, string>()
  const prompts = new Map<string, string>()

  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
    let raw: unknown
    try {
      raw = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
    } catch (err: any) {
      result.errors.push(`${file}: JSON inválido (${err.message})`)
      continue
    }
    const parsedFile = bankFileSchema.safeParse(raw)
    if (!parsedFile.success) {
      result.errors.push(`${file}: estructura inválida (${formatZod(parsedFile.error)})`)
      continue
    }
    const { areaSlug } = parsedFile.data
    const area = areas.get(areaSlug)
    if (!area) {
      result.errors.push(`${file}: areaSlug "${areaSlug}" no existe en el catálogo`)
      continue
    }

    const filePassages = new Set<string>()
    parsedFile.data.passages.forEach((p, idx) => {
      const parsed = passageInputSchema.safeParse({ ...p, areaSlug })
      if (!parsed.success) return void result.errors.push(`${file} passages[${idx}]: ${formatZod(parsed.error)}`)
      const prev = passageSlugs.get(parsed.data.slug)
      if (prev) return void result.errors.push(`${file}: lectura "${parsed.data.slug}" duplicada (también en ${prev})`)
      passageSlugs.set(parsed.data.slug, file)
      filePassages.add(parsed.data.slug)
      result.passages.push(parsed.data)
    })

    let count = 0
    parsedFile.data.questions.forEach((q, idx) => {
      const label = `${file} questions[${idx}]${typeof q.slug === 'string' ? ` (${q.slug})` : ''}`
      const parsed = importQuestionSchema.safeParse({ ...q, areaSlug })
      if (!parsed.success) return void result.errors.push(`${label}: ${formatZod(parsed.error)}`)
      const item = parsed.data
      if (!area.subareas.some((s) => s.slug === item.subareaSlug)) {
        return void result.errors.push(`${label}: subárea "${item.subareaSlug}" no existe en ${areaSlug}`)
      }
      if (item.passageSlug && !item.passageText && !filePassages.has(item.passageSlug)) {
        return void result.errors.push(`${label}: lectura "${item.passageSlug}" no está definida en el archivo`)
      }
      const prevSlug = questionSlugs.get(item.slug)
      if (prevSlug) return void result.errors.push(`${label}: slug duplicado (también en ${prevSlug})`)
      const prevPrompt = prompts.get(normalize(item.prompt))
      if (prevPrompt) return void result.errors.push(`${label}: enunciado repetido (igual a ${prevPrompt})`)
      if (item.options.some((o) => !o.explanation.trim())) return void result.errors.push(`${label}: todas las opciones requieren explicación`)
      questionSlugs.set(item.slug, file)
      prompts.set(normalize(item.prompt), item.slug)
      result.questions.push(item)
      count++
    })
    result.files.push({ file, areaSlug, passages: filePassages.size, questions: count })
  }
  return result
}

/** Share of questions above which "the correct option is the longest one" becomes a usable test-taking cue. */
export const LONGEST_CORRECT_WARN_RATIO = 0.4

export interface LongestCorrectRow {
  areaSlug: string
  name: string
  total: number
  count: number
  ratio: number
  warn: boolean
  slugs: string[]
}

/**
 * Per area, the active questions whose correct option is strictly longer (trimmed characters) than both
 * distractors. Ties do not count, and draft questions never reach an exam, so they are left out.
 * Read-only report: it never blocks the upload.
 */
export function longestCorrectReport(questions: ImportQuestionInput[]): LongestCorrectRow[] {
  return OFFICIAL_AREAS.flatMap((a) => {
    const rows = questions.filter((q) => q.areaSlug === a.slug && (q.status ?? 'active') === 'active')
    if (!rows.length) return []
    const slugs = rows.filter((q) => {
      const correct = q.options.find((o) => o.isCorrect)
      if (!correct) return false
      const len = correct.text.trim().length
      return q.options.every((o) => o === correct || o.text.trim().length < len)
    }).map((q) => q.slug)
    const ratio = slugs.length / rows.length
    return [{ areaSlug: a.slug, name: a.name, total: rows.length, count: slugs.length, ratio, warn: ratio > LONGEST_CORRECT_WARN_RATIO, slugs }]
  })
}

export interface CoverageRow {
  areaSlug: string
  name: string
  quota: number
  ready: number
  status: 'OK' | 'FALTANTE'
  subareas: { slug: string; name: string; quota: number; ready: number }[]
}

/** Coverage against the quotas used by examBuilder.ts (area.question_quota, active questions only). */
export function coverageTable(questions: ImportQuestionInput[]): CoverageRow[] {
  return OFFICIAL_AREAS.map((a) => {
    const active = questions.filter((q) => q.areaSlug === a.slug && q.status === 'active')
    return {
      areaSlug: a.slug,
      name: a.name,
      quota: a.questionQuota,
      ready: active.length,
      status: active.length >= a.questionQuota ? 'OK' : 'FALTANTE',
      subareas: a.subareas.map((s) => ({ slug: s.slug, name: s.name, quota: s.questionQuota, ready: active.filter((q) => q.subareaSlug === s.slug).length })),
    }
  })
}
