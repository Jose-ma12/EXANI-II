import { afterEach, describe, expect, it, vi } from 'vitest'
import { answerDialog, askConfirm, dialogState } from '../utils/dialog'
import { optionIdForKey, optionLetter } from '../utils/optionLetter'

describe('option letters follow the position on screen', () => {
  const q = { options: [{ id: 'B' as const }, { id: 'C' as const }, { id: 'A' as const }] }
  it('labels shuffled options A, B, C and maps the keys back', () => {
    expect(q.options.map((o) => optionLetter(q, o.id))).toEqual(['A', 'B', 'C'])
    expect(optionIdForKey(q, 'a')).toBe('B')
    expect(optionIdForKey(q, 'c')).toBe('A')
  })
})

describe('own confirmation dialog', () => {
  afterEach(() => { dialogState.hosted = false; vi.restoreAllMocks() })
  it('waits for the answer', async () => {
    dialogState.hosted = true
    const answer = askConfirm('¿Continuar?')
    expect(dialogState.open).toBe(true)
    answerDialog(false)
    await expect(answer).resolves.toBe(false)
  })
  it('still asks when the dialog component is not on screen', async () => {
    const native = vi.spyOn(window, 'confirm').mockReturnValue(false)
    await expect(askConfirm('¿Continuar?')).resolves.toBe(false)
    expect(native).toHaveBeenCalled()
  })
})
