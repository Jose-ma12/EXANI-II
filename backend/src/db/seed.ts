import bcrypt from 'bcryptjs'
import { weakPasswordReason } from '../utils/passwordPolicy.js'
import { env } from '../config/env.js'
import { applyAreas } from '../services/bank.js'
import { createUser, EmailTakenError, getUserByEmail } from '../services/users.js'
import { OFFICIAL_AREAS } from './catalog.js'
import { COL, col, commitInBatches, type AreaDoc, type WriteOp } from './collections.js'

/** Official catalog as Firestore documents (areas/{slug} with their subareas embedded). */
export function catalogDocs(): AreaDoc[] {
  return OFFICIAL_AREAS.map((a) => ({
    slug: a.slug,
    name: a.name,
    kind: a.kind,
    is_module: a.isModule,
    is_general: a.isGeneral,
    is_standalone: a.isStandalone,
    is_diagnostic: a.isDiagnostic,
    question_quota: a.questionQuota,
    description: a.description,
    sort_order: a.sortOrder,
    subareas: a.subareas.map((s, idx) => ({ slug: s.slug, name: s.name, question_quota: s.questionQuota, sort_order: idx + 1 })),
  }))
}

/** Idempotent: overwrites the catalog documents only (22 writes, no reads). */
export async function seedCatalog() {
  const docs = catalogDocs()
  const ops: WriteOp[] = docs.map((a) => ({ type: 'set', ref: col(COL.areas).doc(a.slug), data: { ...a } }))
  await commitInBatches(ops)
  await applyAreas(docs)
  return docs.length
}

async function ensureSeedUser(email: string, password: string | undefined, name: string, role: 'admin' | 'student' | 'teacher') {
  if (await getUserByEmail(email)) return 'existente'
  if (!password) {
    console.warn(`Seed: se omite ${email} (define su contraseña en backend/.env).`)
    return 'omitido'
  }
  const weak = weakPasswordReason(password, email)
  if (weak) {
    console.warn(`Seed: se omite ${email}: ${weak} Cambia su contraseña en backend/.env.`)
    return 'omitido'
  }
  try {
    await createUser({ name, email, passwordHash: await bcrypt.hash(password, 12), role })
    return 'creado'
  } catch (err) {
    if (err instanceof EmailTakenError) return 'existente' // another instance created it meanwhile
    throw err
  }
}

/** Catalog + seed users. Never touches questions, users' data, sessions or attempts. */
export async function runSeed() {
  const areas = await seedCatalog()
  // Seed users (idempotent). Passwords come from env; no hardcoded real secrets.
  const admin = await ensureSeedUser(env.SEED_ADMIN_EMAIL, env.SEED_ADMIN_PASSWORD, 'Administrador EXANI', 'admin')
  const student = await ensureSeedUser(env.SEED_STUDENT_EMAIL, env.SEED_STUDENT_PASSWORD, 'Estudiante Demo', 'student')
  // Optional and backward compatible: only when SEED_TEACHER_EMAIL and SEED_TEACHER_PASSWORD are configured
  const teacher = env.SEED_TEACHER_EMAIL && env.SEED_TEACHER_PASSWORD
    ? await ensureSeedUser(env.SEED_TEACHER_EMAIL, env.SEED_TEACHER_PASSWORD, 'Docente Demo', 'teacher')
    : 'no configurado'
  console.log(`Seed completo: ${areas} áreas/módulos; admin ${admin}; estudiante ${student}; docente ${teacher}.`)
}

if (process.argv[1]?.endsWith('seed.ts') || process.argv[1]?.endsWith('seed.js')) {
  // Seeding the throwaway in-memory store from the CLI would only pretend to succeed
  const { firestoreMode } = await import('./firebase.js')
  if (firestoreMode !== 'firestore') {
    console.error('No hay credenciales de Firebase configuradas (FIREBASE_PROJECT_ID/FIREBASE_CLIENT_EMAIL/FIREBASE_PRIVATE_KEY o FIREBASE_SERVICE_ACCOUNT_JSON en backend/.env). No se sembró nada.')
    process.exit(1)
  }
  runSeed()
    .then(() => process.exit(0))
    .catch((err) => { console.error(err instanceof Error ? err.message : err); process.exit(1) })
}
