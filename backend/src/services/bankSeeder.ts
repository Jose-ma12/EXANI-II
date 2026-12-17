import { commitInBatches } from '../db/collections.js'
import type { LoadedBank } from '../db/questionBank.js'
import { applyPassage, applyQuestion, getBank } from './bank.js'
import { WritePlan } from './questionWriter.js'

/**
 * Idempotent upsert of a validated question bank (passages first, then questions) in WriteBatch
 * chunks of 400. Documents keep their ids and created_at, so running it again only rewrites content.
 * Users, sessions, attempts and reports are never touched.
 */
export async function uploadQuestionBank(loaded: LoadedBank) {
  const plan = new WritePlan(await getBank())
  for (const p of loaded.passages) plan.upsertPassage(p)
  let inserted = 0
  let updated = 0
  for (const q of loaded.questions) {
    if (plan.upsertQuestion(q).status === 'inserted') inserted++
    else updated++
  }
  const writes = await commitInBatches(plan.ops)
  for (const p of plan.passages.values()) await applyPassage(p)
  for (const q of plan.questions.values()) await applyQuestion(q)
  return { passages: loaded.passages.length, inserted, updated, writes }
}
