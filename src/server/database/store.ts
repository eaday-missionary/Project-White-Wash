import { DatabaseSync, backup } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { mkdir, readdir, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  object,
  validValue,
  sharedRecord,
  validateGraph,
  type Operation,
  type RecordData,
  type Snapshot
} from '../../shared/office.js'

export class OfficeDatabase {
  db: DatabaseSync
  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, kind TEXT NOT NULL, value TEXT, revision INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS operations(id TEXT PRIMARY KEY, request TEXT NOT NULL, response TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS meta(id INTEGER PRIMARY KEY CHECK(id=1), cursor INTEGER NOT NULL, office TEXT NOT NULL);`)
    this.db.prepare('INSERT OR IGNORE INTO meta VALUES(1,0,?)').run(randomUUID())
  }
  snapshot(): Snapshot {
    const meta = this.db.prepare('SELECT * FROM meta').get()!
    return {
      treeContentVersion: 1,
      cursor: Number(meta.cursor),
      officeId: String(meta.office),
      records: this.db
        .prepare("SELECT * FROM records WHERE kind != 'planner-settings' ORDER BY rowid")
        .all()
        .map((r) => ({
          id: String(r.id),
          kind: r.kind as RecordData['kind'],
          value: r.value === null ? null : JSON.parse(String(r.value)),
          revision: Number(r.revision)
        }))
        .map((r) => sharedRecord(r))
    }
  }
  commit(input: unknown): { status: number; body: unknown } {
    if (
      !object(input) ||
      typeof input.id !== 'string' ||
      input.id.length > 100 ||
      !Array.isArray(input.changes) ||
      input.changes.length < 1 ||
      input.changes.length > 10000
    )
      return { status: 400, body: { message: 'Invalid operation.' } }
    const op = input as unknown as Operation
    if (op.officeId && op.officeId !== this.db.prepare('SELECT office FROM meta').get()!.office)
      return { status: 400, body: { message: 'This draft belongs to another office database.' } }
    const request = JSON.stringify(op)
    const previous = this.db.prepare('SELECT * FROM operations WHERE id=?').get(op.id)
    if (previous) {
      if (previous.request !== request)
        return { status: 400, body: { message: 'Operation ID was reused.' } }
      const body: Snapshot = JSON.parse(String(previous.response))
      body.records = body.records.filter((r) => r.kind !== 'planner-settings').map(sharedRecord)
      return { status: 200, body }
    }
    const ids = new Set<string>()
    for (const c of op.changes) {
      if (
        !object(c) ||
        typeof c.id !== 'string' ||
        c.id.length > 200 ||
        !Number.isSafeInteger(c.base) ||
        c.base < 0 ||
        ids.has(c.id) ||
        ![
          'node',
          'roots',
          'software',
          'tutorial',
          'missionary',
          'planner-column',
          'schedule',
          'planner-tickets',
          'web',
          'route-station',
          'route-connection',
          'route-area'
        ].includes(c.kind) ||
        !c.id.startsWith(c.kind + ':') ||
        (c.kind === 'web' && c.id !== 'web:graph') ||
        (c.kind === 'roots' && c.id !== 'roots:tree') ||
        !validValue(c.kind, c.value) ||
        (c.value && c.kind !== 'roots' && c.id !== c.kind + ':' + c.value.id)
      )
        return {
          status: 400,
          body: { message: 'Invalid record; check required fields, links and attachments.' }
        }
      ids.add(c.id)
    }
    this.db.exec('BEGIN IMMEDIATE')
    try {
      const snapshot = this.snapshot()
      if (op.initialize && snapshot.cursor !== 0) {
        this.db.exec('ROLLBACK')
        return {
          status: 409,
          body: {
            message: 'Office already initialized. Export this computer for review.',
            latest: snapshot
          }
        }
      }
      const current = new Map(snapshot.records.map((r) => [r.id, r]))
      const conflicts = op.changes.filter((c) => (current.get(c.id)?.revision ?? 0) !== c.base)
      if (conflicts.length) {
        this.db.exec('ROLLBACK')
        return {
          status: 409,
          body: {
            message: 'Another person changed these records.',
            latest: snapshot,
            conflicts: conflicts.map((c) => c.id)
          }
        }
      }
      for (const c of op.changes)
        current.set(c.id, { id: c.id, kind: c.kind, value: c.value, revision: c.base + 1 })
      validateGraph([...current.values()])
      const write = this.db.prepare(
        'INSERT INTO records VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value, revision=excluded.revision'
      )
      for (const c of op.changes)
        write.run(c.id, c.kind, c.value === null ? null : JSON.stringify(c.value), c.base + 1)
      this.db.exec('UPDATE meta SET cursor=cursor+1 WHERE id=1')
      const result = this.snapshot()
      this.db
        .prepare('INSERT INTO operations VALUES(?,?,?)')
        .run(op.id, request, JSON.stringify(result))
      this.db.exec('COMMIT')
      return { status: 200, body: result }
    } catch (e) {
      this.db.exec('ROLLBACK')
      throw e
    }
  }
  async backup(directory: string, retention: number): Promise<void> {
    await mkdir(directory, { recursive: true })
    await backup(this.db, join(directory, `office-${Date.now()}-${randomUUID()}.sqlite`))
    const files = (await readdir(directory))
      .filter((f) => /^office-\d+-[\da-f-]+\.sqlite$/.test(f))
      .sort()
      .reverse()
    for (const file of files.slice(retention)) await unlink(join(directory, file))
  }
}
