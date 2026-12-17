import fs from 'node:fs'
import path from 'node:path'
import { commitInBatches } from '../db/collections.js'
import { importBatchSchema } from '../schemas/examSchemas.js'
import { getBank } from '../services/bank.js'
import { WritePlan } from '../services/questionWriter.js'

async function main() {
  const fileArg = process.argv[2]
  if (!fileArg) {
    console.error('Uso: npm run import:questions -- ./ruta/al/archivo.json')
    process.exit(1)
  }
  const full = path.resolve(process.cwd(), fileArg)
  if (!fs.existsSync(full)) {
    console.error(`No se encontró el archivo: ${full}`)
    process.exit(1)
  }

  const raw = JSON.parse(fs.readFileSync(full, 'utf8'))
  const parsed = importBatchSchema.safeParse(raw)
  if (!parsed.success) {
    console.error('JSON inválido:')
    console.error(JSON.stringify(parsed.error.flatten(), null, 2))
    process.exit(1)
  }

  // Each question is validated against the catalog first; a failed one is reported without stopping the rest
  const plan = new WritePlan(await getBank())
  const results: { slug: string; status: string; message?: string }[] = []
  for (const q of parsed.data.questions) {
    try {
      results.push({ slug: q.slug, status: plan.upsertQuestion(q).status })
    } catch (err: any) {
      results.push({ slug: q.slug, status: 'error', message: err?.message || String(err) })
    }
  }
  // Idempotent upserts in WriteBatch chunks of 400
  await commitInBatches(plan.ops)

  const inserted = results.filter((r) => r.status === 'inserted').length
  const updated = results.filter((r) => r.status === 'updated').length
  const failed = results.filter((r) => r.status === 'error')
  console.log(`Importación terminada. Insertadas: ${inserted}, Actualizadas: ${updated}, Fallidas: ${failed.length}`)
  for (const f of failed) console.log(` - ${f.slug}: ${f.message}`)
  process.exit(failed.length > 0 ? 2 : 0)
}

main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1) })
