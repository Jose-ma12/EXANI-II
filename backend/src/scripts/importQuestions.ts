import fs from 'node:fs'
import path from 'node:path'
import { closeDb, initDb, transaction, type Query } from '../db/index.js'
import { importBatchSchema, type ImportQuestionInput } from '../schemas/examSchemas.js'

async function upsertQuestion(q: ImportQuestionInput, tx: Query) {
  const area = await tx.get<{ id: number }>(`SELECT id FROM areas WHERE slug = ?`, [q.areaSlug])
  if (!area) throw new Error(`Área no encontrada: ${q.areaSlug}`)
  const sub = await tx.get<{ id: number }>(`SELECT id FROM subareas WHERE area_id = ? AND slug = ?`, [area.id, q.subareaSlug])
  if (!sub) throw new Error(`Subárea no encontrada: ${q.subareaSlug} (área ${q.areaSlug})`)

  let passageId: number | null = null
  if (q.passageSlug) {
    const existing = await tx.get<{ id: number }>(`SELECT id FROM passages WHERE slug = ?`, [q.passageSlug])
    if (existing) {
      passageId = existing.id
      if (q.passageText) {
        await tx.run(`UPDATE passages SET title = ?, text = ?, area_id = ? WHERE id = ?`, [q.passageTitle ?? null, q.passageText, area.id, passageId])
      }
    } else {
      if (!q.passageText) throw new Error(`passageSlug ${q.passageSlug} no existe y no se envió passageText`)
      const inserted = await tx.get<{ id: number }>(`INSERT INTO passages (slug, title, text, area_id) VALUES (?, ?, ?, ?) RETURNING id`, [q.passageSlug, q.passageTitle ?? null, q.passageText, area.id])
      passageId = inserted!.id
    }
  }

  const row = (await tx.get<{ id: number }>(`INSERT INTO questions (slug, area_id, subarea_id, topic, passage_id, prompt, image_url, difficulty, status)
    VALUES (?,?,?,?,?,?,?,?,?)
    ON CONFLICT(slug) DO UPDATE SET area_id=excluded.area_id, subarea_id=excluded.subarea_id, topic=excluded.topic, passage_id=excluded.passage_id,
      prompt=excluded.prompt, image_url=excluded.image_url, difficulty=excluded.difficulty, status=excluded.status
    RETURNING id`,
    [q.slug, area.id, sub.id, q.topic ?? '', passageId, q.prompt, q.imageUrl ?? null, q.difficulty ?? 'medium', q.status ?? 'active']))!
  for (const opt of q.options) {
    await tx.run(`INSERT INTO question_options (question_id,label,text,is_correct,explanation)
      VALUES (?,?,?,?,?)
      ON CONFLICT(question_id,label) DO UPDATE SET text=excluded.text, is_correct=excluded.is_correct, explanation=excluded.explanation`,
      [row.id, opt.label, opt.text, opt.isCorrect, opt.explanation])
  }
}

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

  await initDb()
  const raw = JSON.parse(fs.readFileSync(full, 'utf8'))
  const parsed = importBatchSchema.safeParse(raw)
  if (!parsed.success) {
    console.error('JSON inválido:')
    console.error(JSON.stringify(parsed.error.flatten(), null, 2))
    process.exit(1)
  }

  const results: { slug: string; status: string; message?: string }[] = []
  await transaction(async (tx) => {
    for (const q of parsed.data.questions) {
      // A SAVEPOINT per question: a failed one is reported without aborting the rest of the batch
      await tx.run('SAVEPOINT import_question')
      try {
        const existing = await tx.get(`SELECT id FROM questions WHERE slug = ?`, [q.slug])
        await upsertQuestion(q, tx)
        await tx.run('RELEASE SAVEPOINT import_question')
        results.push({ slug: q.slug, status: existing ? 'updated' : 'inserted' })
      } catch (err: any) {
        await tx.run('ROLLBACK TO SAVEPOINT import_question')
        results.push({ slug: q.slug, status: 'error', message: err?.message || String(err) })
      }
    }
  })

  const inserted = results.filter((r) => r.status === 'inserted').length
  const updated = results.filter((r) => r.status === 'updated').length
  const failed = results.filter((r) => r.status === 'error')
  console.log(`Importación terminada. Insertadas: ${inserted}, Actualizadas: ${updated}, Fallidas: ${failed.length}`)
  for (const f of failed) console.log(` - ${f.slug}: ${f.message}`)
  await closeDb()
  if (failed.length > 0) process.exit(2)
}

main().catch(async (e) => { console.error(e); await closeDb().catch(() => {}); process.exit(1) })
