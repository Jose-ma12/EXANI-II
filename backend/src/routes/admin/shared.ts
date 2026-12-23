import { commitInBatches } from '../../db/collections.js'
import { applyPassage, applyQuestion } from '../../services/bank.js'
import type { WritePlan } from '../../services/questionWriter.js'

// Route ids must be integers; anything else is a 404
export function parseId(value: string) {
  return /^\d{1,9}$/.test(value) ? Number(value) : null
}

export async function commitPlan(plan: WritePlan) {
  await commitInBatches(plan.ops)
  for (const p of plan.passages.values()) await applyPassage(p)
  for (const q of plan.questions.values()) await applyQuestion(q)
}
