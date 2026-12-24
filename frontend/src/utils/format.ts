// Shared display helpers for the teacher panel and the student class page
export function fmtPercent(p: number | null | undefined) {
  return p === null || p === undefined ? '—' : `${Math.round(p)} %`
}

export function fmtDate(value: string | number | null | undefined, withTime = false) {
  if (value === null || value === undefined || value === '') return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  // toLocaleDateString rejects timeStyle (TypeError), so a date with time goes through toLocaleString
  return withTime ? d.toLocaleString('es-MX', { dateStyle: 'medium', timeStyle: 'short' }) : d.toLocaleDateString('es-MX', { dateStyle: 'medium' })
}

export function fmtDuration(seconds: number | null | undefined) {
  if (!seconds && seconds !== 0) return '—'
  const h = Math.floor(seconds / 3600)
  const m = Math.round((seconds % 3600) / 60)
  return h > 0 ? `${h} h ${m} min` : `${m} min`
}

export function relativeDays(value: string | number | null | undefined) {
  if (!value) return '—'
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86_400_000)
  if (days <= 0) return 'Hoy'
  if (days === 1) return 'Ayer'
  return `Hace ${days} días`
}

export const MODE_LABELS: Record<string, string> = { full: 'Simulacro', practice: 'Práctica', retry_wrong: 'Repaso de incorrectas' }

/** Teal when on track, amber below 60 % (the alert threshold used by the backend). */
export function scoreTone(p: number | null | undefined) {
  if (p === null || p === undefined) return 'bg-slate-300 dark:bg-slate-600'
  if (p >= 80) return 'bg-emerald-600'
  if (p >= 60) return 'bg-brand-600'
  return 'bg-amber-500'
}

/** "1 acierto", "2 aciertos", "0 aciertos": singular only for exactly one. */
export function plural(n: number, one: string, many: string) {
  return n === 1 ? one : many
}

export const countOf = (n: number, one: string, many: string) => `${n} ${plural(n, one, many)}`
