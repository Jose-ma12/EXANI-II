import { describe, expect, it } from 'vitest'
import { fmtDate } from '../utils/format'

describe('fmtDate (error found during the audit)', () => {
  it('formats a date with time instead of throwing', () => {
    const value = Date.parse('2026-12-31T23:59:00-06:00')
    expect(() => fmtDate(value, true)).not.toThrow()
    expect(fmtDate(value, true)).toMatch(/2026/)
    expect(fmtDate(value, true)).toMatch(/\d{1,2}:\d{2}/)
  })

  it('keeps the date-only format and the empty values', () => {
    expect(fmtDate(Date.parse('2026-12-31T12:00:00-06:00'))).toMatch(/2026/)
    expect(fmtDate(null, true)).toBe('—')
  })
})
