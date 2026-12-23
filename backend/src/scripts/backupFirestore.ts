import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { firestoreMode } from '../db/firebase.js'
import { exportCollections } from '../services/backup.js'

/*
 * Exports every Firestore collection to backend/backups/<fecha>/<colección>.json (folder ignored by git),
 * without sessions or password hashes. Reads every document once: see the README for its limits.
 *
 *   npm run db:backup
 */
const here = path.dirname(fileURLToPath(import.meta.url))
const BACKUPS_DIR = path.resolve(here, '../../backups')

async function main() {
  // Exporting the throwaway in-memory store would only pretend to succeed
  if (firestoreMode !== 'firestore') {
    console.error('No hay credenciales de Firebase configuradas en backend/.env. No se exportó nada.')
    process.exit(1)
  }
  const outDir = path.join(BACKUPS_DIR, new Date().toISOString().replace(/[:.]/g, '-'))
  const counts = await exportCollections(outDir)
  const total = Object.values(counts).reduce((s, n) => s + n, 0)
  for (const [name, n] of Object.entries(counts)) console.log(`  ${name}: ${n}`)
  console.log(`Respaldo listo: ${total} documentos en ${outDir}`)
}

main()
  .then(() => process.exit(0))
  .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1) })
