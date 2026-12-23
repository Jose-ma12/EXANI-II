import { COL, col, commitInBatches } from '../db/collections.js'

/*
 * Expired sessions are only deleted when someone uses them or logs in again, so sessions abandoned on other
 * devices stay forever. This sweep deletes them at startup and every 6 hours, 400 at a time
 * (single-field query on expires_at: no composite index needed).
 */
export const SESSION_CLEANUP_INTERVAL_MS = 6 * 60 * 60_000
const BATCH_SIZE = 400
/** Upper bound per sweep (10,000 sessions), so one run never spends a large share of the daily quota. */
const MAX_BATCHES = 25

export async function purgeExpiredSessions(now = Date.now()) {
  let deleted = 0
  for (let i = 0; i < MAX_BATCHES; i++) {
    const snap = await col(COL.sessions).where('expires_at', '<=', now).select().limit(BATCH_SIZE).get()
    if (snap.empty) break
    deleted += await commitInBatches(snap.docs.map((d) => ({ type: 'delete' as const, ref: d.ref })))
    if (snap.size < BATCH_SIZE) break
  }
  return deleted
}

async function sweep() {
  try {
    const deleted = await purgeExpiredSessions()
    if (deleted) console.log(`[sesiones] ${deleted} sesión(es) vencida(s) eliminada(s).`)
  } catch (err) {
    console.warn('[sesiones] No se pudo limpiar las sesiones vencidas:', err instanceof Error ? err.message : err)
  }
}

/** Runs a sweep now and every 6 h; returns the function that stops it (called on shutdown). */
export function startSessionCleanup(intervalMs = SESSION_CLEANUP_INTERVAL_MS) {
  void sweep()
  const timer = setInterval(() => void sweep(), intervalMs)
  timer.unref()
  return () => clearInterval(timer)
}
