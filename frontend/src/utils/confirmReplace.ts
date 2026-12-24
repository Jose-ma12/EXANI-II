import { askConfirm } from './dialog'

/**
 * Asks before starting an attempt that replaces the one in progress (or paused) on this device.
 * True when there is nothing to replace or the student accepts.
 */
export function confirmReplaceActive(hasActiveAttempt: boolean) {
  if (!hasActiveAttempt) return true
  return window.confirm('Tienes un examen en curso o en pausa. Si comienzas otro, dejará de ser el examen activo en este dispositivo (podrás retomarlo desde el Historial). ¿Continuar?')
}

const MESSAGE = 'Tienes un examen en curso o en pausa. Si comienzas otro, dejará de ser el examen activo en este dispositivo (podrás retomarlo desde el Historial). ¿Continuar?'

/** Same question with the app's own dialog; the setup screen keeps the function above. */
export async function askReplaceActive(hasActiveAttempt: boolean) {
  return !hasActiveAttempt || askConfirm(MESSAGE)
}
