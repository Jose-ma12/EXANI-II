const FORMULA_PREFIX = /^[=+\-@\t\r]/

export function safeText(value: unknown): string {
  const text = value === null || value === undefined ? '' : String(value)
  return FORMULA_PREFIX.test(text) ? `'${text}` : text
}

export function csvCell(value: unknown): string {
  return `"${safeText(value).replace(/"/g, '""')}"`
}

/** UTF-8 CSV with BOM, so Excel in Spanish shows accents correctly. */
export function toCsv(rows: unknown[][]): string {
  return '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n'
}
