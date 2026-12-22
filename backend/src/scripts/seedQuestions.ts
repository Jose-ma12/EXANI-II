import { coverageTable, loadQuestionBank, longestCorrectReport, LONGEST_CORRECT_WARN_RATIO, QUESTIONS_DIR } from '../db/questionBank.js'

/*
 * Validates every JSON file of backend/src/db/questions/ with the real Zod schemas and prints the coverage
 * table. Without --dry-run it also upserts passages and questions into Firestore (WriteBatch, 400 writes
 * per batch). It never deletes or touches users, sessions, attempts or reports.
 *
 *   npm run seed:questions -- --dry-run
 *   npm run seed:questions
 */
const dryRun = process.argv.includes('--dry-run')

function pad(value: string | number, width: number) {
  const s = String(value)
  return s.length >= width ? s : s + ' '.repeat(width - s.length)
}

async function main() {
  const bank = loadQuestionBank()
  console.log(`Banco de reactivos: ${QUESTIONS_DIR}`)
  for (const f of bank.files) console.log(`  ${pad(f.file, 34)} ${pad(f.areaSlug, 24)} ${pad(f.questions, 4)} reactivos, ${f.passages} lecturas`)

  if (bank.errors.length) {
    console.error(`\n${bank.errors.length} error(es) de validación:`)
    for (const e of bank.errors) console.error(`  - ${e}`)
    process.exit(1)
  }
  console.log(`\nValidación correcta: ${bank.questions.length} reactivos y ${bank.passages.length} lecturas, 0 errores.\n`)

  const rows = coverageTable(bank.questions)
  console.log(`${pad('Área / módulo', 44)} ${pad('Slug', 24)} ${pad('Cuota', 6)} ${pad('Listos', 7)} Estado`)
  console.log('-'.repeat(92))
  for (const r of rows) {
    console.log(`${pad(r.name, 44)} ${pad(r.areaSlug, 24)} ${pad(r.quota, 6)} ${pad(r.ready, 7)} ${r.status}`)
    for (const s of r.subareas) {
      const mark = s.ready >= s.quota ? '' : '  (bajo la cuota de subárea)'
      console.log(`    · ${pad(s.name, 52)} ${pad(s.quota, 6)} ${pad(s.ready, 7)}${mark}`)
    }
  }
  const missing = rows.filter((r) => r.status === 'FALTANTE')
  console.log('-'.repeat(92))
  console.log(`Total: ${rows.length} áreas/módulos, ${rows.length - missing.length} OK, ${missing.length} FALTANTE.`)

  if (dryRun) {
    // Informative only: a high share never blocks the upload and no JSON file is modified
    const longest = longestCorrectReport(bank.questions)
    console.log(`\nOpción correcta estrictamente más larga (aviso si supera el ${LONGEST_CORRECT_WARN_RATIO * 100} % del área):`)
    console.log(`${pad('Área / módulo', 44)} ${pad('Reactivos', 10)} ${pad('Más larga', 10)} %`)
    console.log('-'.repeat(72))
    for (const r of longest) {
      const pct = `${(r.ratio * 100).toFixed(1)} %`
      console.log(`${pad(r.name, 44)} ${pad(r.total, 10)} ${pad(r.count, 10)} ${pct}${r.warn ? '  ⚠ ADVERTENCIA' : ''}`)
      if (r.slugs.length) console.log(`    ${r.slugs.join(', ')}`)
    }
    const flagged = longest.filter((r) => r.warn)
    if (flagged.length) {
      console.warn(`\nAdvertencia: en ${flagged.length} área(s) la correcta es la más larga en más del ${LONGEST_CORRECT_WARN_RATIO * 100} % de los reactivos: ${flagged.map((r) => r.areaSlug).join(', ')}.`)
    }
    console.log('\n--dry-run: no se escribió nada en Firestore.')
    return
  }

  // Firestore is only loaded for a real upload, so --dry-run works without credentials
  const { firestoreMode } = await import('../db/firebase.js')
  if (firestoreMode !== 'firestore') {
    console.error('\nNo hay credenciales de Firebase configuradas (FIREBASE_SERVICE_ACCOUNT_JSON o FIREBASE_PROJECT_ID/CLIENT_EMAIL/PRIVATE_KEY).')
    process.exit(1)
  }
  const { seedCatalog } = await import('../db/seed.js')
  const { uploadQuestionBank } = await import('../services/bankSeeder.js')
  await seedCatalog() // questions reference the catalog; idempotent
  const r = await uploadQuestionBank(bank)
  console.log(`\nFirestore actualizado: ${r.passages} lecturas, ${r.inserted} reactivos nuevos, ${r.updated} actualizados (${r.writes} escrituras en lotes de 400).`)
  console.log('Si el servidor ya está corriendo, recarga su caché con POST /api/admin/cache/reload o reinicia el servicio.')
}

main()
  .then(() => process.exit(0))
  .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1) })
