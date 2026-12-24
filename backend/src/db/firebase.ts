import { cert, getApps, initializeApp, type ServiceAccount } from 'firebase-admin/app'
import { getFirestore, type Firestore } from 'firebase-admin/firestore'
import { env } from '../config/env.js'
import { createMemoryFirestore } from './memoryFirestore.js'

function readServiceAccount(): ServiceAccount | null {
  if (env.FIREBASE_SERVICE_ACCOUNT_JSON) {
    let parsed: Record<string, string>
    try {
      parsed = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT_JSON)
    } catch {
      throw new Error('FIREBASE_SERVICE_ACCOUNT_JSON no contiene un JSON válido.')
    }
    return {
      projectId: parsed.project_id,
      clientEmail: parsed.client_email,
      privateKey: parsed.private_key?.replace(/\\n/g, '\n'),
    }
  }
  if (env.FIREBASE_PROJECT_ID && env.FIREBASE_CLIENT_EMAIL && env.FIREBASE_PRIVATE_KEY) {
    return {
      projectId: env.FIREBASE_PROJECT_ID,
      clientEmail: env.FIREBASE_CLIENT_EMAIL,
      // Hosting dashboards store the key on one line with literal "\n" sequences
      privateKey: env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
    }
  }
  return null
}

export type FirestoreMode = 'firestore' | 'emulator' | 'memory' | 'unconfigured'

/** Project used with the local emulator. Firebase never connects a "demo-" project to a real one. */
export const EMULATOR_PROJECT_ID = 'demo-exani'

/** Resolved without touching the network, so /api/health and startup logs can report it. */
export const firestoreMode: FirestoreMode = env.FIRESTORE_IN_MEMORY === 'true'
  ? 'memory'
  : env.FIRESTORE_EMULATOR_HOST
    ? 'emulator'
    : readServiceAccount()
      ? 'firestore'
      : env.NODE_ENV === 'production' ? 'unconfigured' : 'memory'

let instance: Firestore | null = null

function getDb(): Firestore {
  if (instance) return instance
  if (firestoreMode === 'unconfigured') {
    throw Object.assign(
      new Error('El servicio de datos no está configurado: faltan las credenciales de Firebase en el servidor.'),
      { status: 503 },
    )
  }
  if (firestoreMode === 'memory') {
    if (env.NODE_ENV !== 'test') console.warn('AVISO: sin credenciales de Firebase. Se usa un Firestore en memoria: los datos se pierden al reiniciar.')
    instance = createMemoryFirestore()
    return instance
  }
  if (firestoreMode === 'emulator') {
    // No credentials: the SDK sends every request to FIRESTORE_EMULATOR_HOST
    const app = getApps()[0] ?? initializeApp({ projectId: EMULATOR_PROJECT_ID })
    instance = getFirestore(app)
    instance.settings({ ignoreUndefinedProperties: true })
    return instance
  }
  const account = readServiceAccount()!
  const app = getApps()[0] ?? initializeApp({ credential: cert(account), projectId: account.projectId })
  instance = getFirestore(app)
  instance.settings({ ignoreUndefinedProperties: true })
  return instance
}

/*
 * Firestore is created lazily on first use: the process starts (and /api/health answers) even when
 * production credentials are missing; data routes then fail with a clear 503 instead of crashing.
 */
export const db: Firestore = new Proxy({} as Firestore, {
  get(_target, prop) {
    const real = getDb() as any
    const value = real[prop]
    return typeof value === 'function' ? value.bind(real) : value
  },
})
