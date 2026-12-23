import { createApp } from './app.js'
import { env } from './config/env.js'
import { COL, col } from './db/collections.js'
import { firestoreMode } from './db/firebase.js'
import { runSeed } from './db/seed.js'
import { getBank } from './services/bank.js'
import { uploadQuestionBank } from './services/bankSeeder.js'
import { loadQuestionBank } from './db/questionBank.js'
import { startSessionCleanup } from './services/sessionCleanup.js'

// Catalog/seed users only when the catalog is missing (1 read per boot instead of rewriting it every time),
// then warm the question bank cache. Failures are logged; the server keeps serving /api/health.
async function bootstrap() {
  if (firestoreMode === 'unconfigured') {
    console.error('AVISO: faltan las credenciales de Firebase. /api/health responde, pero las rutas de datos devolverán 503.')
    return
  }
  const catalog = await col(COL.areas).limit(1).get()
  if (catalog.empty) await runSeed()
  let bank = await getBank()
  if (firestoreMode === 'memory' && bank.questions.size === 0) {
    // Local development without credentials: load the JSON bank so the app is usable right away
    const loaded = loadQuestionBank()
    if (loaded.errors.length === 0) await uploadQuestionBank(loaded)
    bank = await getBank()
  }
  console.log(`Firestore (${firestoreMode}): ${bank.areas.length} áreas/módulos, ${bank.questions.size} reactivos, ${bank.passages.size} lecturas en caché.`)
  if (bank.questions.size === 0) console.warn('AVISO: no hay reactivos cargados. Ejecuta "npm run seed:questions" en backend/.')
}

let stopSessionCleanup: (() => void) | null = null

const app = createApp()
const port = Number(process.env.PORT) || env.PORT || 3000
const server = app.listen(port, '0.0.0.0', () => {
  console.log(`API EXANI-II escuchando en http://0.0.0.0:${port} (${env.NODE_ENV})`)
  bootstrap()
    .then(() => { if (firestoreMode !== 'unconfigured') stopSessionCleanup = startSessionCleanup() })
    .catch((err) => console.error('Error al inicializar los datos:', err instanceof Error ? err.message : err))
})

// Render sends SIGTERM on deploys: finish in-flight requests before exiting
const shutdown = (signal: string) => {
  console.log(`${signal} recibido, cerrando servidor...`)
  stopSessionCleanup?.()
  server.close(() => process.exit(0))
  setTimeout(() => process.exit(1), 10_000).unref()
}
process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
