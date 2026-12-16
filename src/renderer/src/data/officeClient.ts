import { deflateSync, inflateSync, strToU8, strFromU8 } from 'fflate'
import type { AppContent } from '../types/resources'
import type { SkillTreeNode } from '../components/SkillTreeMenu/skillTreeGraph'
import type { RouteCache } from '../../../shared/routeFile'
import {
  validValue,
  sharedRecord,
  type Change,
  type Operation,
  type RecordData,
  type Snapshot,
  type Value
} from '../../../shared/office'

export function recordsFrom(content: AppContent, roots: readonly SkillTreeNode[]): RecordData[] {
  const records: RecordData[] = []
  for (const kind of ['software', 'tutorial'] as const)
    for (const item of kind === 'software' ? content.software : content.tutorials)
      records.push({ id: `${kind}:${item.id}`, kind, value: item as unknown as Value, revision: 0 })
  function visit(nodes: readonly SkillTreeNode[]): void {
    for (const { children = [], ...node } of nodes) {
      records.push({
        id: `node:${node.id}`,
        kind: 'node',
        value: { ...node, children: children.map((n) => `node:${n.id}`) },
        revision: 0
      })
      visit(children)
    }
  }
  visit(roots)
  records.push({
    id: 'roots:tree',
    kind: 'roots',
    value: { children: roots.map((n) => `node:${n.id}`) },
    revision: 0
  })
  return records
}
export function contentFrom(records: RecordData[]): {
  content: AppContent
  roots: SkillTreeNode[]
} {
  const map = new Map(records.map((r) => [r.id, r]))
  function nodes(ids: string[]): SkillTreeNode[] {
    return ids.flatMap((id) => {
      const r = map.get(id)
      return r?.value
        ? [
            {
              ...r.value,
              children: nodes(r.value.children as string[])
            } as unknown as SkillTreeNode
          ]
        : []
    })
  }
  return {
    content: {
      software: records
        .filter((r) => r.kind === 'software' && r.value)
        .map((r) => r.value) as unknown as AppContent['software'],
      tutorials: records
        .filter((r) => r.kind === 'tutorial' && r.value)
        .map((r) => r.value) as unknown as AppContent['tutorials']
    },
    roots: nodes((map.get('roots:tree')?.value?.children ?? []) as string[])
  }
}
const equal = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b)
// A generated batch contains the alternatives for every traveler. Keep the durable
// pending queue and retry identity together without exhausting browser storage.
function encodeDraft(data: unknown): string {
  const json = JSON.stringify(data)
  return json.length < 64000
    ? json
    : 'deflate:' + strFromU8(deflateSync(strToU8(json), { level: 1 }), true)
}
function transaction(c: Change): string {
  if (c.kind === 'node' || c.kind === 'roots') return 'tree'
  if (
    c.kind.startsWith('route-') ||
    ['missionary', 'schedule', 'planner-column', 'planner-tickets'].includes(c.kind)
  )
    return 'planner'
  return c.id
}
export class OfficeClient {
  snapshot: Snapshot = { cursor: 0, officeId: '', records: [] }
  pending: Change[] = []
  inFlight?: Operation
  conflict?: Snapshot
  conflictIds: string[] = []
  status = 'Server unavailable'
  lastSaved = ''
  acknowledged: Record<string, number> = {}
  listeners = new Set<() => void>()
  private incompatible = false
  private running?: Promise<void>
  private pulling?: Promise<void>
  private baseOverride?: RecordData[]
  constructor(public key: string) {
    const saved = localStorage.getItem(key)
    if (saved) {
      const v = JSON.parse(
        saved.startsWith('deflate:') ? strFromU8(inflateSync(strToU8(saved.slice(8), true))) : saved
      )
      this.snapshot = v.snapshot
      this.snapshot.records = this.snapshot.records
        .filter((r) => r.kind !== 'planner-settings')
        .map(sharedRecord)
      // Retire queued settings from older clients without sending preferences.
      const preferences: Change[] = v.pending.filter((c: Change) => c.kind === 'planner-settings')
      if (preferences.length) {
        const key = 'transfer-planner:v1'
        const local: RecordData[] = JSON.parse(localStorage.getItem(key) ?? '[]')
        const records = new Map(local.map((r) => [r.id, r]))
        for (const c of preferences)
          records.set(c.id, { id: c.id, kind: c.kind, value: c.value, revision: 0 })
        localStorage.setItem(key, JSON.stringify([...records.values()]))
      }
      this.pending = v.pending
        .filter((c: Change) => c.kind !== 'planner-settings')
        .map(sharedRecord)
      this.inFlight = v.inFlight?.changes.some((c: Change) => c.kind === 'planner-settings')
        ? undefined
        : v.inFlight
      this.conflictIds = v.conflictIds ?? []
      this.lastSaved = v.lastSaved
      this.conflict = this.pending.length ? v.conflict : undefined
      this.acknowledged = v.acknowledged ?? {}
    }
  }
  notify = (): void => {
    for (const listener of this.listeners) listener()
  }
  persist(): void {
    localStorage.setItem(
      this.key,
      encodeDraft({
        conflictIds: this.conflictIds,
        snapshot: this.snapshot,
        pending: this.pending,
        inFlight: this.inFlight,
        lastSaved: this.lastSaved,
        conflict: this.conflict,
        acknowledged: this.acknowledged
      })
    )
    this.notify()
  }
  get records(): RecordData[] {
    const map = new Map(this.snapshot.records.map((r) => [r.id, r]))
    for (const c of this.pending)
      map.set(c.id, { id: c.id, kind: c.kind, value: c.value, revision: c.base })
    return [...map.values()]
  }
  restoreRouteChanges(cache: RouteCache): boolean {
    if (!this.snapshot.officeId) return false
    if (cache.pending.length && cache.officeId && cache.officeId !== this.snapshot.officeId)
      throw Error(
        'Local route edits belong to a different office. Export them before changing offices.'
      )
    const pending = new Map(this.pending.map((change) => [change.id, change]))
    const remote = new Map(this.records.map((r) => [r.id, r.value]))
    // A deletion of a built-in area or station must reach the office even when
    // it has no saved row yet. An absent row is different from a tombstone.
    const changes = cache.pending.filter((c) => !equal(remote.get(c.id), c.value))
    if (changes.length) {
      for (const change of changes) {
        const before = pending.get(change.id)
        if (before && before.base !== change.base)
          throw Error(
            'Local route drafts have different office revisions. Export them for review before syncing.'
          )
      }
      for (const change of changes) pending.set(change.id, structuredClone(change))
      this.pending = [...pending.values()]
      this.status = 'Unsaved changes'
      this.persist()
    }
    return true
  }
  withBase(base: RecordData[], action: () => void): void {
    this.baseOverride = base
    try {
      action()
    } finally {
      this.baseOverride = undefined
    }
  }
  stage(before: RecordData[], after: RecordData[]): void {
    const old = new Map(before.map((r) => [r.id, r]))
    const next = new Map(after.map((r) => [r.id, sharedRecord(r)]))
    const pending = new Map(this.pending.map((c) => [c.id, c]))
    for (const id of new Set([...old.keys(), ...next.keys()])) {
      const a = old.get(id),
        b = next.get(id)
      if ((b ?? a)?.kind === 'planner-settings') continue
      if (equal(a?.value ?? null, b?.value ?? null)) continue
      const base = this.baseOverride
        ? this.baseOverride.find((r) => r.id === id)
        : this.snapshot.records.find((r) => r.id === id)
      pending.set(id, {
        id,
        kind: (b ?? a)!.kind,
        value: b?.value ?? null,
        base: pending.get(id)?.base ?? Math.max(base?.revision ?? 0, this.acknowledged[id] ?? 0)
      })
    }
    const previous = this.pending
    this.pending = [...pending.values()]
    this.status = 'Unsaved changes'
    try {
      this.persist()
    } catch (error) {
      this.pending = previous
      throw error
    }
  }
  async pull(): Promise<void> {
    if (this.pulling) return this.pulling
    this.pulling = (async () => {
      try {
        const r = await window.api.office.request('/snapshot')
        if (r.status !== 200) throw Error(r.body.message)
        // Servers through 1.0.2 sent the same snapshot without a protocol field.
        this.incompatible =
          (r.body?.protocol ?? 1) !== 1 ||
          typeof r.body?.officeId !== 'string' ||
          !Number.isSafeInteger(r.body.cursor) ||
          !Array.isArray(r.body.records)
        if (this.incompatible)
          throw Error('Incompatible office server. Check the desktop and server versions.')
        if (this.snapshot.officeId && this.snapshot.officeId !== r.body.officeId)
          throw Error(
            'This is a different office database. Export pending work before changing offices.'
          )
        // Ignore snapshots overtaken by a commit response.
        if (
          this.snapshot.officeId &&
          r.body.cursor === this.snapshot.cursor &&
          this.status === 'Saved' &&
          !this.pending.length
        )
          return
        if (r.body.cursor >= this.snapshot.cursor) this.snapshot = r.body
        this.status = this.conflict ? 'Conflict' : this.pending.length ? 'Unsaved changes' : 'Saved'
        this.persist()
      } catch (e) {
        this.status = `Server unavailable: ${(e as Error).message}`
        this.notify()
      }
    })().finally(() => {
      this.pulling = undefined
    })
    return this.pulling
  }
  async save(initialize = false): Promise<void> {
    if (this.running) {
      await this.running
      if (this.pending.length && !this.conflict) return this.save()
      return
    }
    this.running = this.flush(initialize).finally(() => {
      this.running = undefined
    })
    return this.running
  }
  private async flush(initialize: boolean): Promise<void> {
    if (this.incompatible)
      throw Error('Incompatible office server. Check the desktop and server versions.')
    if (this.conflict) throw Error('Review the conflict before saving.')
    if (!this.pending.length && !this.inFlight) return
    // Resources are independent transactions; tree changes are one graph transaction.
    if (!this.inFlight) {
      const first = this.pending[0]
      const changes = initialize
        ? [...this.pending]
        : this.pending.filter((c) => transaction(c) === transaction(first))
      if (changes.some((c) => !validValue(c.kind, c.value)))
        throw Error(
          'Incomplete edits remain as local drafts. Fill in required fields before saving.'
        )
      this.inFlight = {
        id: crypto.randomUUID(),
        ...(this.snapshot.officeId ? { officeId: this.snapshot.officeId } : {}),
        changes: structuredClone(changes),
        ...(initialize ? { initialize: true } : {})
      }
      try {
        this.persist()
      } catch (error) {
        this.inFlight = undefined
        throw error
      } // Persist retry identity BEFORE sending.
    }
    const sent = this.inFlight
    this.status = 'Saving…'
    this.notify()
    try {
      const r = await window.api.office.request('/commit', sent)
      if (r.status === 409) {
        this.conflictIds = sent.changes.map((c) => c.id)
        this.conflict = r.body.latest
        this.inFlight = undefined
        this.status = 'Conflict'
        this.persist()
        throw Error(r.body.message)
      }
      if (r.status !== 200) {
        this.inFlight = undefined
        if (
          r.status === 400 &&
          (this.snapshot.treeContentVersion ?? 0) < 1 &&
          r.body.message === 'Invalid record; check required fields, links and attachments.' &&
          sent.changes.some((c) => c.kind === 'node' && c.value?.information) &&
          sent.changes.every((c) => validValue(c.kind, c.value))
        )
          throw Error(
            'The office server rejected tree content supported by this app. Update the office server using the matching office-server package, then retry Save. Your edits are kept locally.'
          )
        throw Error(r.body.message)
      }
      if (r.body.cursor >= this.snapshot.cursor) this.snapshot = r.body
      for (const c of sent.changes) this.acknowledged[c.id] = c.base + 1
      this.pending = this.pending.flatMap((c) => {
        const original = sent.changes.find((s) => s.id === c.id)
        if (!original) return [c]
        return equal(original.value, c.value) ? [] : [{ ...c, base: original.base + 1 }]
      })
      this.inFlight = undefined
      this.lastSaved = new Date().toLocaleString()
      this.status = this.pending.length ? 'Unsaved changes' : 'Saved'
      this.persist()
      // Save remaining independent records, but leave edits made during this save for the next cycle.
      if (this.pending.some((c) => !sent.changes.some((s) => s.id === c.id)))
        await this.flush(false)
    } catch (e) {
      if (!this.conflict)
        this.status = `Server unavailable or save rejected: ${(e as Error).message}`
      this.persist()
      throw e
    }
  }
  resolve(useMine: boolean): void {
    if (!this.conflict) return
    const reviewed = this.conflict
    if (reviewed.cursor >= this.snapshot.cursor) this.snapshot = reviewed
    const ids = new Set(this.conflictIds.length ? this.conflictIds : this.pending.map((c) => c.id))
    this.pending = this.pending.flatMap((c) => {
      if (!ids.has(c.id)) return [c]
      return useMine
        ? [{ ...c, base: reviewed.records.find((r) => r.id === c.id)?.revision ?? 0 }]
        : []
    })
    this.conflictIds = []
    this.conflict = undefined
    this.inFlight = undefined
    this.status = this.pending.length ? 'Unsaved changes' : 'Saved'
    this.persist()
  }

  discard(ids: string[]): void {
    if (this.inFlight?.changes.some((c) => ids.includes(c.id)))
      throw Error(
        'This save was already sent and its outcome is not known yet. Reconnect to confirm it before discarding. Your editor is still preserved.'
      )
    this.pending = this.pending.filter((c) => !ids.includes(c.id))
    if (
      !this.pending.length ||
      (this.conflictIds.length && !this.pending.some((c) => this.conflictIds.includes(c.id)))
    ) {
      this.conflict = undefined
      this.conflictIds = []
    }
    this.status = this.conflict ? 'Conflict' : this.pending.length ? 'Unsaved changes' : 'Saved'
    this.persist()
  }
}
export let officeClient: OfficeClient | undefined
export function connectOffice(address: string): OfficeClient {
  officeClient = new OfficeClient(`office-draft:v1:${address}`)
  return officeClient
}
