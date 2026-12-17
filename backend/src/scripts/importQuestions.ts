import fs from 'node:fs'
import path from 'node:path'
import { initDb, sqlite } from '../db/index.js'
import { importBatchSchema, type ImportQuestionInput } from '../schemas/examSchemas.js'

function upsertQuestion(q: ImportQuestionInput) {
  const area = sqlite.prepare(`SELECT id FROM areas WHERE slug = ?`).get(q.areaSlug) as { id: number } | undefined
  if (!area) throw new Error(`Área no encontrada: ${q.areaSlug}`)
  const sub = sqlite.prepare(`SELECT id FROM subareas WHERE area_id = ? AND slug = ?`).get(area.id, q.subareaSlug) as { id: number } | undefined
  if (!sub) throw new Error(`Subárea no encontrada: ${q.subareaSlug} (área ${q.areaSlug})`)

  let passageId: number | null = null
  if (q.passageSlug) {
    const existing = sqlite.prepare(`SELECT id FROM passages WHERE slug = ?`).get(q.passageSlug) as { id: number } | undefined
    if (existing) {
      passageId = existing.id
      if (q.passageText) {
        sqlite.prepare(`UPDATE passages SET title = ?, text = ?, area_id = ? WHERE id = ?`).run(q.passageTitle ?? null, q.passageText, area.id, passageId)
      }
    } else {
      if (!q.passageText) throw new Error(`passageSlug ${q.passageSlug} no existe y no se envió passageText`)
      const info = sqlite.prepare(`INSERT INTO passages (slug, title, text, area_id) VALUES (?, ?, ?, ?)`).run(q.passageSlug, q.passageTitle ?? null, q.passageText, area.id)
      passageId = Number(info.lastInsertRowid)
    }
  }

  sqlite.prepare(`INSERT INTO questions (slug, area_id, subarea_id, topic, passage_id, prompt, image_url, difficulty, status)
    VALUES (@slug,@areaId,@subareaId,@topic,@passageId,@prompt,@imageUrl,@difficulty,@status)
    ON CONFLICT(slug) DO UPDATE SET area_id=excluded.area_id, subarea_id=excluded.subarea_id, topic=excluded.topic, passage_id=excluded.passage_id,
      prompt=excluded.prompt, image_url=excluded.image_url, difficulty=excluded.difficulty, status=excluded.status`)
    .run({
      slug: q.slug, areaId: area.id, subareaId: sub.id, topic: q.topic ?? '', passageId,
      prompt: q.prompt, imageUrl: q.imageUrl ?? null, difficulty: q.difficulty ?? 'medium', status: q.status ?? 'active',
    })
  const row = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(q.slug) as { id: number }
  for (const opt of q.options) {
    sqlite.prepare(`INSERT INTO question_options (question_id,label,text,is_correct,explanation)
      VALUES (@questionId,@label,@text,@isCorrect,@explanation)
      ON CONFLICT(question_id,label) DO UPDATE SET text=excluded.text, is_correct=excluded.is_correct, explanation=excluded.explanation`)
      .run({ questionId: row.id, label: opt.label, text: opt.text, isCorrect: opt.isCorrect ? 1 : 0, explanation: opt.explanation })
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

  initDb()
  const raw = JSON.parse(fs.readFileSync(full, 'utf8'))
  const parsed = importBatchSchema.safeParse(raw)
  if (!parsed.success) {
    console.error('JSON inválido:')
    console.error(JSON.stringify(parsed.error.flatten(), null, 2))
    process.exit(1)
  }

  const results: { slug: string; status: string; message?: string }[] = []
  const tx = sqlite.transaction((items: ImportQuestionInput[]) => {
    for (const q of items) {
      try {
        const existing = sqlite.prepare(`SELECT id FROM questions WHERE slug = ?`).get(q.slug) as any
        upsertQuestion(q)
        results.push({ slug: q.slug, status: existing ? 'updated' : 'inserted' })
      } catch (err: any) {
        results.push({ slug: q.slug, status: 'error', message: err?.message || String(err) })
      }
    }
  })
  tx(parsed.data.questions)

  const inserted = results.filter((r) => r.status === 'inserted').length
  const updated = results.filter((r) => r.status === 'updated').length
  const failed = results.filter((r) => r.status === 'error')
  console.log(`Importación terminada. Insertadas: ${inserted}, Actualizadas: ${updated}, Fallidas: ${failed.length}`)
  for (const f of failed) console.log(` - ${f.slug}: ${f.message}`)
  if (failed.length > 0) process.exit(2)
}

main().catch((e) => { console.error(e); process.exit(1) })
