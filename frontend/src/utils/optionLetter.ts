import type { AnswerOptionId } from '../types/exam'

/**
 * Options are shuffled per attempt, so the stored ids arrive out of order. What the student sees
 * (and types) is the position: the first option is always A.
 */
export const LETTERS = ['A', 'B', 'C'] as const

export function optionLetter(question: { options: { id: string }[] }, id: string | null | undefined): string {
  const i = question.options.findIndex((o) => o.id === id)
  return LETTERS[i] ?? id ?? ''
}

export function optionIdForKey(question: { options: { id: AnswerOptionId }[] }, key: string): AnswerOptionId | undefined {
  return question.options[LETTERS.findIndex((l) => l === key.toUpperCase())]?.id
}

/** Bank explanations open with «Correcta.»/«Incorrecta.», which the review already shows as a label. */
export function withoutVerdict(text: string | undefined): string {
  return (text ?? '').replace(/^(In)?[Cc]orrecta[.:]\s*/, '')
}
