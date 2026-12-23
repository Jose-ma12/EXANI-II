import type { Firestore } from 'firebase-admin/firestore'

/*
 * Minimal in-memory implementation of the Firestore Admin API subset this backend uses:
 * doc get/set/update/create/delete, where/orderBy/limit/startAfter/select/count queries, getAll, WriteBatch and
 * serialized transactions. Used by the automated tests and by local development without credentials.
 * It also counts document reads and writes (`readCount`, `writeCount`) so tests can assert quota-sensitive behavior.
 */

type Data = Record<string, any>
type Op = '==' | '!=' | '<' | '<=' | '>' | '>=' | 'in' | 'array-contains'
type Filter = { field: string; op: Op; value: unknown }

class FirestoreError extends Error {
  constructor(public code: number, message: string) { super(message) }
}

function isPlainObject(v: unknown): v is Data {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

// Mirrors `ignoreUndefinedProperties: true` and isolates stored data from callers
function clean(value: any): any {
  if (Array.isArray(value)) return value.filter((v) => v !== undefined).map(clean)
  if (isPlainObject(value)) {
    const out: Data = {}
    for (const [k, v] of Object.entries(value)) if (v !== undefined) out[k] = clean(v)
    return out
  }
  return value
}

function deepMerge(target: Data, source: Data): Data {
  const out: Data = { ...target }
  for (const [k, v] of Object.entries(source)) {
    out[k] = isPlainObject(v) && isPlainObject(out[k]) ? deepMerge(out[k], v) : v
  }
  return out
}

function compare(a: any, b: any) {
  if (a === b) return 0
  if (a === undefined || a === null) return -1
  if (b === undefined || b === null) return 1
  return a < b ? -1 : 1
}

function matches(data: Data, f: Filter) {
  const v = data[f.field]
  switch (f.op) {
    case '==': return v === f.value
    case '!=': return v !== f.value && v !== undefined
    case '<': return v !== undefined && compare(v, f.value) < 0
    case '<=': return v !== undefined && compare(v, f.value) <= 0
    case '>': return v !== undefined && compare(v, f.value) > 0
    case '>=': return v !== undefined && compare(v, f.value) >= 0
    case 'in': return (f.value as unknown[]).includes(v)
    case 'array-contains': return Array.isArray(v) && v.includes(f.value)
  }
}

class Store {
  collections = new Map<string, Map<string, Data>>()
  readCount = 0
  writeCount = 0
  private txChain: Promise<unknown> = Promise.resolve()

  col(name: string) {
    let c = this.collections.get(name)
    if (!c) { c = new Map(); this.collections.set(name, c) }
    return c
  }

  // Transactions run one at a time, which gives the same isolation the app relies on in Firestore
  serialize<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.txChain.then(fn, fn)
    this.txChain = run.catch(() => undefined)
    return run
  }
}

class DocSnapshot {
  constructor(public ref: DocRef, private value: Data | undefined) {}
  get id() { return this.ref.id }
  get exists() { return this.value !== undefined }
  data() { return this.value === undefined ? undefined : structuredClone(this.value) }
  get(field: string) { return this.value?.[field] }
}

class QuerySnapshot {
  constructor(public docs: DocSnapshot[]) {}
  get empty() { return this.docs.length === 0 }
  get size() { return this.docs.length }
  forEach(cb: (d: DocSnapshot) => void) { this.docs.forEach(cb) }
}

class DocRef {
  constructor(private store: Store, public collection: string, public id: string) {}
  get path() { return `${this.collection}/${this.id}` }
  read(): DocSnapshot {
    this.store.readCount++
    return new DocSnapshot(this, this.store.col(this.collection).get(this.id))
  }
  async get() { return this.read() }
  writeSet(data: Data, opts?: { merge?: boolean }) {
    this.store.writeCount++
    const c = this.store.col(this.collection)
    const prev = c.get(this.id)
    const next = clean(data)
    c.set(this.id, opts?.merge && prev ? deepMerge(prev, next) : structuredClone(next))
  }
  writeUpdate(data: Data) {
    this.store.writeCount++
    const c = this.store.col(this.collection)
    const prev = c.get(this.id)
    if (!prev) throw new FirestoreError(5, `NOT_FOUND: ${this.path}`)
    c.set(this.id, { ...prev, ...structuredClone(clean(data)) })
  }
  writeCreate(data: Data) {
    this.store.writeCount++
    const c = this.store.col(this.collection)
    if (c.has(this.id)) throw new FirestoreError(6, `ALREADY_EXISTS: ${this.path}`)
    c.set(this.id, structuredClone(clean(data)))
  }
  writeDelete() { this.store.writeCount++; this.store.col(this.collection).delete(this.id) }
  async set(data: Data, opts?: { merge?: boolean }) { this.writeSet(data, opts) }
  async update(data: Data) { this.writeUpdate(data) }
  async create(data: Data) { this.writeCreate(data) }
  async delete() { this.writeDelete() }
}

interface QueryState {
  filters: Filter[]
  order: { field: string; dir: 'asc' | 'desc' } | null
  max: number | null
  /** startAfter(snapshot): the cursor document's order value and id (Firestore breaks ties by document id). */
  after: { value: unknown; id: string } | null
  /** select(...fields): projected fields, or null for whole documents. */
  fields: string[] | null
}

class Query {
  protected state: QueryState
  constructor(protected store: Store, protected name: string, state?: Partial<QueryState>) {
    this.state = { filters: [], order: null, max: null, after: null, fields: null, ...state }
  }
  private with(patch: Partial<QueryState>) {
    return new Query(this.store, this.name, { ...this.state, ...patch })
  }
  where(field: string, op: Op, value: unknown) {
    return this.with({ filters: [...this.state.filters, { field, op, value }] })
  }
  orderBy(field: string, dir: 'asc' | 'desc' = 'asc') {
    return this.with({ order: { field, dir } })
  }
  limit(n: number) {
    return this.with({ max: n })
  }
  /** Only the snapshot form is supported; it requires a previous orderBy, as in Firestore. */
  startAfter(snapshot: DocSnapshot) {
    if (!this.state.order) throw new FirestoreError(3, 'INVALID_ARGUMENT: startAfter requiere orderBy.')
    return this.with({ after: { value: snapshot.get(this.state.order.field), id: snapshot.id } })
  }
  select(...fields: string[]) {
    return this.with({ fields })
  }
  private run() {
    const { filters, order, max, after } = this.state
    let rows = [...this.store.col(this.name).entries()].filter(([, d]) => filters.every((f) => matches(d, f)))
    if (order) {
      const { field, dir } = order
      const sign = dir === 'desc' ? -1 : 1
      // Same order Firestore uses: the field, then the document id in the same direction
      const cmp = (a: [string, Data], b: [string, Data]) => (compare(a[1][field], b[1][field]) || compare(a[0], b[0])) * sign
      rows = rows.filter(([, d]) => d[field] !== undefined)
      rows.sort(cmp)
      if (after) rows = rows.filter((r) => cmp(r, [after.id, { [field]: after.value }]) > 0)
    }
    if (max !== null) rows = rows.slice(0, max)
    return rows
  }
  read(): QuerySnapshot {
    const rows = this.run()
    this.store.readCount += Math.max(1, rows.length) // Firestore bills at least one read per query
    const { fields } = this.state
    const project = (d: Data) => (fields ? Object.fromEntries(fields.filter((f) => d[f] !== undefined).map((f) => [f, d[f]])) : d)
    return new QuerySnapshot(rows.map(([id, d]) => new DocSnapshot(new DocRef(this.store, this.name, id), project(d))))
  }
  async get() { return this.read() }
  count() {
    return {
      get: async () => {
        this.store.readCount++
        const n = this.run().length
        return { data: () => ({ count: n }) }
      },
    }
  }
}

class CollectionRef extends Query {
  doc(id: string) { return new DocRef(this.store, this.name, id) }
  get id() { return this.name }
}

type PendingWrite = () => void

class WriteBatch {
  private writes: PendingWrite[] = []
  set(ref: DocRef, data: Data, opts?: { merge?: boolean }) { this.writes.push(() => ref.writeSet(data, opts)); return this }
  update(ref: DocRef, data: Data) { this.writes.push(() => ref.writeUpdate(data)); return this }
  create(ref: DocRef, data: Data) { this.writes.push(() => ref.writeCreate(data)); return this }
  delete(ref: DocRef) { this.writes.push(() => ref.writeDelete()); return this }
  async commit() {
    if (this.writes.length > 500) throw new FirestoreError(3, 'INVALID_ARGUMENT: un WriteBatch admite máximo 500 escrituras.')
    for (const w of this.writes) w()
    this.writes = []
  }
}

class Transaction {
  writes: PendingWrite[] = []
  async get(target: DocRef | Query) { return target.read() }
  async getAll(...refs: DocRef[]) { return refs.map((r) => r.read()) }
  set(ref: DocRef, data: Data, opts?: { merge?: boolean }) { this.writes.push(() => ref.writeSet(data, opts)); return this }
  update(ref: DocRef, data: Data) { this.writes.push(() => ref.writeUpdate(data)); return this }
  create(ref: DocRef, data: Data) { this.writes.push(() => ref.writeCreate(data)); return this }
  delete(ref: DocRef) { this.writes.push(() => ref.writeDelete()); return this }
}

export class MemoryFirestore {
  readonly store = new Store()
  collection(name: string) { return new CollectionRef(this.store, name) }
  batch() { return new WriteBatch() }
  async getAll(...refs: DocRef[]) { return refs.map((r) => r.read()) }
  runTransaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
    return this.store.serialize(async () => {
      const tx = new Transaction()
      const result = await fn(tx)
      // Apply all writes atomically: validate on a snapshot first so a failing write leaves no partial state
      const snapshot = new Map([...this.store.collections].map(([k, v]) => [k, new Map(v)]))
      try {
        for (const w of tx.writes) w()
      } catch (err) {
        this.store.collections = snapshot
        throw err
      }
      return result
    })
  }
  /** Document reads performed so far (Firestore billing semantics). */
  get readCount() { return this.store.readCount }
  /** Document writes performed so far (set/update/create/delete, each billed as one write). */
  get writeCount() { return this.store.writeCount }
  /** Drops every collection (tests only). */
  clear() { this.store.collections.clear() }
  settings() {}
  async terminate() {}
}

export function createMemoryFirestore(): Firestore {
  return new MemoryFirestore() as unknown as Firestore
}
