import { randomBytes } from 'node:crypto'
import { COL, col, docIdFromSlug, nowIso, type OptionDoc, type PassageDoc, type QuestionDoc, type WriteOp } from '../db/collections.js'
import type { Bank } from './bank.js'

/** Wrong data in the editor or the import: the error handler answers 400 with this message. */
// `field` lets the admin form show the message next to the input that caused it
function badInput(message: string, field?: string) {
  return Object.assign(new Error(message), { status: 400, issues: field ? [{ path: field, message }] : undefined })
}

export interface QuestionInput {
  slug: string
  areaSlug: string
  subareaSlug: string
  topic?: string
  passageSlug?: string | null
  passageTitle?: string | null
  passageText?: string | null
  prompt: string
  imageUrl?: string | null
  difficulty?: 'easy' | 'medium' | 'hard'
  status?: QuestionDoc['status']
  options: { label: 'A' | 'B' | 'C'; text: string; isCorrect: boolean; explanation: string }[]
}

export interface PassageInput { slug: string; title?: string | null; text: string; areaSlug: string }

/*
 * Plans idempotent writes against a working copy of the bank. Several questions planned with the same
 * context see each other's passages (e.g. an import batch that creates a reading and reuses it).
 * Nothing is written until the caller commits `ops`; then it calls `apply` for the cache write-through.
 */
export class WritePlan {
  ops: WriteOp[] = []
  questions = new Map<string, QuestionDoc>()
  passages = new Map<string, PassageDoc>()
  private questionBySlug: Map<string, QuestionDoc>
  private passageBySlug: Map<string, PassageDoc>
  private takenQuestionIds: Set<string>
  private takenPassageIds: Set<string>

  constructor(private bank: Bank) {
    this.questionBySlug = new Map(bank.questionBySlug)
    this.passageBySlug = new Map(bank.passageBySlug)
    this.takenQuestionIds = new Set(bank.questions.keys())
    this.takenPassageIds = new Set(bank.passages.keys())
  }

  private freshId(slug: string, taken: Set<string>) {
    let id = docIdFromSlug(slug)
    // A renamed document keeps its original id, so a new document may need a suffix
    while (taken.has(id)) id = `${docIdFromSlug(slug)}-${randomBytes(3).toString('hex')}`
    taken.add(id)
    return id
  }

  findQuestion(slug: string) {
    return this.questionBySlug.get(slug)
  }

  findPassage(slug: string) {
    return this.passageBySlug.get(slug)
  }

  upsertPassage(p: PassageInput, targetId?: string): PassageDoc {
    if (!this.bank.areaBySlug.has(p.areaSlug)) throw badInput(`Área no encontrada: ${p.areaSlug}`, 'areaSlug')
    const existing = targetId ? [...this.passageBySlug.values()].find((x) => x.id === targetId) : this.passageBySlug.get(p.slug)
    const id = existing?.id ?? this.freshId(p.slug, this.takenPassageIds)
    const doc: PassageDoc = { id, slug: p.slug, title: p.title ?? null, text: p.text, area_slug: p.areaSlug }
    if (existing && existing.slug !== p.slug) this.passageBySlug.delete(existing.slug)
    this.passageBySlug.set(doc.slug, doc)
    this.passages.set(id, doc)
    const { id: _id, ...data } = doc
    this.ops.push({ type: 'set', ref: col(COL.passages).doc(id), data })
    return doc
  }

  /** Returns 'inserted' or 'updated'. With `targetId` the document keeps its id even if the slug changes. */
  upsertQuestion(q: QuestionInput, targetId?: string): { id: string; status: 'inserted' | 'updated' } {
    const area = this.bank.areaBySlug.get(q.areaSlug)
    if (!area) throw badInput(`Área no encontrada: ${q.areaSlug}`, 'areaSlug')
    if (!area.subareas.some((s) => s.slug === q.subareaSlug)) throw badInput(`Subárea no encontrada: ${q.subareaSlug} (área ${q.areaSlug})`, 'subareaSlug')

    let passageId: string | null = null
    if (q.passageSlug) {
      const p = this.passageBySlug.get(q.passageSlug)
      if (p) {
        passageId = p.id
        if (q.passageText) this.upsertPassage({ slug: p.slug, title: q.passageTitle ?? p.title, text: q.passageText, areaSlug: q.areaSlug })
      } else if (q.passageText) {
        passageId = this.upsertPassage({ slug: q.passageSlug, title: q.passageTitle ?? null, text: q.passageText, areaSlug: q.areaSlug }).id
      } else {
        throw badInput(`Lectura no encontrada: ${q.passageSlug}`, 'passageSlug')
      }
    }

    const existing = targetId ? this.bank.questions.get(targetId) ?? this.questions.get(targetId) : this.questionBySlug.get(q.slug)
    const id = existing?.id ?? this.freshId(q.slug, this.takenQuestionIds)
    const options: OptionDoc[] = [...q.options]
      .sort((a, b) => a.label.localeCompare(b.label))
      .map((o) => ({ label: o.label, text: o.text, is_correct: o.isCorrect, explanation: o.explanation }))
    const doc: QuestionDoc = {
      id,
      slug: q.slug,
      area_slug: q.areaSlug,
      subarea_slug: q.subareaSlug,
      topic: q.topic ?? '',
      passage_id: passageId,
      prompt: q.prompt,
      image_url: q.imageUrl || null,
      difficulty: q.difficulty ?? 'medium',
      status: q.status ?? 'active',
      created_at: existing?.created_at ?? nowIso(),
      options,
    }
    if (existing && existing.slug !== q.slug) this.questionBySlug.delete(existing.slug)
    this.questionBySlug.set(doc.slug, doc)
    this.questions.set(id, doc)
    const { id: _id, ...data } = doc
    this.ops.push({ type: 'set', ref: col(COL.questions).doc(id), data })
    return { id, status: existing ? 'updated' : 'inserted' }
  }
}
