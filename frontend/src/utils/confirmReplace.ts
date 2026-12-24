/**
 * Asks before starting an attempt that replaces the one in progress (or paused) on this device.
 * True when there is nothing to replace or the student accepts.
 */
export function confirmReplaceActive(hasActiveAttempt: boolean) {
  if (!hasActiveAttempt) return true
  return window.confirm('Tienes un examen en curso o en pausa. Si comienzas otro, dejará de ser el examen activo en este dispositivo (podrás retomarlo desde el Historial). ¿Continuar?')
}
