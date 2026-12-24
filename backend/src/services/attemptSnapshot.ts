import type { Transaction } from 'firebase-admin/firestore'
import { COL, col, nowIso, type AreaDoc, type AttemptDoc, type AttemptItem, type OptionLabel } from '../db/collections.js'
import type { Bank } from './bank.js'
import { scoreItem } from './scoring.js'

/*
 * Copy of what the student saw, written in the same transaction that closes the attempt. The student and
 * teacher reviews read it instead of the bank, so later edits of a question or reading never change a
 * delivered exam. It lives in attempt_snapshots/{attemptId}, apart from the attempt, so the attempt stays
 * far below the 1 MiB document limit; each reading is stored once even when several questions share it.
 * Attempts closed before this existed have no snapshot and keep reading the current bank.
 */
export interface SnapshotQuestion {
  question_id: string
  slug: string
  area_slug: string
  area_name: string
  area_kind: AreaDoc['kind']
  area_order: number
  subarea_slug: string
  subarea_name: string
  subarea_order: number
  topic: string
  passage_id: string | null
  prompt: string
  image_url: string | null
  /** Sorted by label; the order shown in the exam is the item's option_order. */
  options: { label: OptionLabel; text: string; explanation: string }[]
  correct_option: OptionLabel
}

export interface SnapshotPassage { id: string; slug: string; title: string | null; text: string }

export interface AttemptSnapshotDoc {
  attempt_id: string
  user_id: number | null
  created_at: string
  questions: SnapshotQuestion[]
  passages: SnapshotPassage[]
}

/** Question content as shown in a review, from the snapshot or from the current bank. */
export interface ItemContent {
  slug: string
  areaSlug: string
  areaName: string
  areaKind: AreaDoc['kind']
  areaOrder: number
  subareaSlug: string
  subareaName: string
  subareaOrder: number
  topic: string
  passage?: { slug: string; title: string | null; text: string }
  prompt: string
  imageUrl?: string
  options: { label: OptionLabel; text: string; explanation: string }[]
  /** Correct option at finalization (snapshot) or in the current bank. */
  correctOption: OptionLabel
}

export function buildAttemptSnapshot(attempt: AttemptDoc, bank: Bank): AttemptSnapshotDoc {
  const questions: SnapshotQuestion[] = []
  const passages = new Map<string, SnapshotPassage>()
  for (const item of attempt.items) {
    const q = bank.questions.get(item.question_id)
    const area = q ? bank.areaBySlug.get(q.area_slug) : undefined
    if (!q || !area) continue
    const subIndex = area.subareas.findIndex((s) => s.slug === q.subarea_slug)
    const sub = subIndex < 0 ? undefined : area.subareas[subIndex]
    const passage = q.passage_id ? bank.passages.get(q.passage_id) : undefined
    if (passage && !passages.has(passage.id)) passages.set(passage.id, { id: passage.id, slug: passage.slug, title: passage.title ?? null, text: passage.text })
    questions.push({
      question_id: q.id,
      slug: q.slug,
      area_slug: area.slug,
      area_name: area.name,
      area_kind: area.kind,
      area_order: area.sort_order,
      subarea_slug: q.subarea_slug,
      subarea_name: sub?.name ?? q.subarea_slug,
      subarea_order: subIndex < 0 ? Number.MAX_SAFE_INTEGER : subIndex,
      topic: q.topic || sub?.name || '',
      passage_id: passage?.id ?? null,
      prompt: q.prompt,
      image_url: q.image_url ?? null,
      options: [...q.options].sort((a, b) => a.label.localeCompare(b.label))
        .map((o) => ({ label: o.label, text: o.text, explanation: o.explanation || '' })),
      correct_option: item.correct_option ?? scoreItem(q, item.selected_option ?? null).correctOption,
    })
  }
  return { attempt_id: attempt.id, user_id: attempt.user_id, created_at: nowIso(), questions, passages: [...passages.values()] }
}

export const snapshotRef = (attemptId: string) => col(COL.attemptSnapshots).doc(attemptId)

/** Written inside the finalize transaction, after its reads. */
export function writeAttemptSnapshot(tx: Transaction, snapshot: AttemptSnapshotDoc) {
  tx.set(snapshotRef(snapshot.attempt_id), snapshot)
}

/** Only for closed attempts: a snapshot is never sent while the attempt is open. */
export async function getAttemptSnapshot(attemptId: string): Promise<AttemptSnapshotDoc | null> {
  const snap = await snapshotRef(attemptId).get()
  return snap.exists ? (snap.data() as AttemptSnapshotDoc) : null
}

/**
 * Resolves the review content of attempt items: the snapshot when the attempt has one (questions deleted
 * from the bank afterwards still appear), otherwise the current bank.
 */
export function contentResolver(bank: Bank, snapshot: AttemptSnapshotDoc | null) {
  const frozen = new Map(snapshot?.questions.map((q) => [q.question_id, q]) ?? [])
  const frozenPassages = new Map(snapshot?.passages.map((p) => [p.id, p]) ?? [])
  return (item: Pick<AttemptItem, 'question_id' | 'selected_option'>): ItemContent | undefined => {
    const s = frozen.get(item.question_id)
    if (s) {
      const passage = s.passage_id ? frozenPassages.get(s.passage_id) : undefined
      return {
        slug: s.slug, areaSlug: s.area_slug, areaName: s.area_name, areaKind: s.area_kind, areaOrder: s.area_order,
        subareaSlug: s.subarea_slug, subareaName: s.subarea_name, subareaOrder: s.subarea_order, topic: s.topic,
        passage: passage ? { slug: passage.slug, title: passage.title, text: passage.text } : undefined,
        prompt: s.prompt, imageUrl: s.image_url ?? undefined, options: s.options, correctOption: s.correct_option,
      }
    }
    const q = bank.questions.get(item.question_id)
    const area = q ? bank.areaBySlug.get(q.area_slug) : undefined
    if (!q || !area) return undefined
    const subIndex = area.subareas.findIndex((x) => x.slug === q.subarea_slug)
    const sub = subIndex < 0 ? undefined : area.subareas[subIndex]
    const passage = q.passage_id ? bank.passages.get(q.passage_id) : undefined
    return {
      slug: q.slug, areaSlug: area.slug, areaName: area.name, areaKind: area.kind, areaOrder: area.sort_order,
      subareaSlug: q.subarea_slug, subareaName: sub?.name ?? q.subarea_slug, subareaOrder: subIndex < 0 ? Number.MAX_SAFE_INTEGER : subIndex,
      topic: q.topic || sub?.name || '',
      passage: passage ? { slug: passage.slug, title: passage.title ?? null, text: passage.text } : undefined,
      prompt: q.prompt, imageUrl: q.image_url ?? undefined,
      options: [...q.options].sort((a, b) => a.label.localeCompare(b.label)).map((o) => ({ label: o.label, text: o.text, explanation: o.explanation || '' })),
      correctOption: scoreItem(q, item.selected_option ?? null).correctOption,
    }
  }
}
