/** Reasons offered by the report form; the admin panel shows the same labels. */
export const REPORT_REASONS = [
  'Reactivo confuso o ambiguo',
  'La respuesta correcta parece incorrecta',
  'Error de redacción u ortografía',
  'Imagen o fórmula no se ve bien',
  'El contenido no corresponde al tema',
  'Otro',
] as const

// Codes stored by older reports or sent by API clients, mapped to the form's labels
const LEGACY_CODES: Record<string, (typeof REPORT_REASONS)[number]> = {
  ambiguous: 'Reactivo confuso o ambiguo',
  confusing: 'Reactivo confuso o ambiguo',
  wrong_answer: 'La respuesta correcta parece incorrecta',
  incorrect_answer: 'La respuesta correcta parece incorrecta',
  typo: 'Error de redacción u ortografía',
  spelling: 'Error de redacción u ortografía',
  image: 'Imagen o fórmula no se ve bien',
  formula: 'Imagen o fórmula no se ve bien',
  rendering: 'Imagen o fórmula no se ve bien',
  off_topic: 'El contenido no corresponde al tema',
  wrong_topic: 'El contenido no corresponde al tema',
  other: 'Otro',
}

export function reportReasonLabel(reason: string | null | undefined) {
  const raw = (reason ?? '').trim()
  return LEGACY_CODES[raw.toLowerCase().replace(/[\s-]+/g, '_')] ?? (raw || 'Otro')
}
