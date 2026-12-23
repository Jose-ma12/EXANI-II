import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { COL, col } from '../db/collections.js'

/*
 * JSON export of the Firestore collections (npm run db:backup). Sessions are left out (they are only
 * login tokens) and so is every password_hash, so a backup file never holds credentials.
 */
export const BACKUP_EXCLUDED_COLLECTIONS: readonly string[] = [COL.sessions]
const EXCLUDED_FIELDS = ['password_hash']

export async function exportCollections(outDir: string) {
  mkdirSync(outDir, { recursive: true })
  const counts: Record<string, number> = {}
  for (const name of Object.values(COL)) {
    if (BACKUP_EXCLUDED_COLLECTIONS.includes(name)) continue
    const snap = await col(name).get()
    const docs = snap.docs.map((d) => {
      const data = { ...(d.data() as Record<string, unknown>) }
      for (const field of EXCLUDED_FIELDS) delete data[field]
      return { id: d.id, data }
    })
    writeFileSync(path.join(outDir, `${name}.json`), JSON.stringify(docs, null, 2))
    counts[name] = docs.length
  }
  writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify({ createdAt: new Date().toISOString(), counts }, null, 2))
  return counts
}
