import type { AppContent } from '../types/resources'
import type { SkillTreeNode } from '../components/SkillTreeMenu/skillTreeGraph'
import type { RouteCache } from '../../../shared/routeFile'
import {
  validValue,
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
export class OfficeClient {
  snapshot: Snapshot = { cursor: 0, officeId: '', records: [] }
  pending: Change[] = []
  inFlight?: Operation
  conflict?: Snapshot
  status = 'Server unavailable'
  lastSaved = ''
  acknowledged: Record<string, number> = {}
  listeners = new Set<() => void>()
  private running?: Promise<void>
  private pulling?: Promise<void>
  private baseOverride?: RecordData[]
  constructor(public key: string) {
    const saved = localStorage.getItem(key)
    if (saved) {
      const v = JSON.parse(saved)
      this.snapshot = v.snapshot
      this.pending = v.pending
      this.inFlight = v.inFlight
      this.lastSaved = v.lastSaved
      this.conflict = v.conflict
      this.acknowledged = v.acknowledged ?? {}
    }
  }
  notify = (): void => {
    for (const listener of this.listeners) listener()
  }
  persist(): void {
    localStorage.setItem(
      this.key,
      JSON.stringify({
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
    const changes = cache.pending.filter(
      (change) =>
        !equal(this.records.find((record) => record.id === change.id)?.value ?? null, change.value)
    )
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
    const next = new Map(after.map((r) => [r.id, r]))
    const pending = new Map(this.pending.map((c) => [c.id, c]))
    for (const id of new Set([...old.keys(), ...next.keys()])) {
      const a = old.get(id),
        b = next.get(id)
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
    this.pending = [...pending.values()]
    this.status = 'Unsaved changes'
    this.persist()
  }
  async pull(): Promise<void> {
    if (this.pulling) return this.pulling
    this.pulling = (async () => {
      try {
        const r = await window.api.office.request('/snapshot')
        if (r.status !== 200) throw Error(r.body.message)
        if (this.snapshot.officeId && this.snapshot.officeId !== r.body.officeId)
          throw Error(
            'This is a different office database. Export pending work before changing offices.'
          )
        // Ignore snapshots overtaken by a commit response.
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
    if (this.conflict) throw Error('Review the conflict before saving.')
    if (!this.pending.length && !this.inFlight) return
    // Resources are independent transactions; tree changes are one graph transaction.
    if (!this.inFlight) {
      const first = this.pending[0]
      const changes = initialize
        ? [...this.pending]
        : this.pending.filter((c) =>
            first.kind === 'node' || first.kind === 'roots'
              ? c.kind === 'node' || c.kind === 'roots'
              : first.kind.startsWith('route-')
                ? c.kind.startsWith('route-')
                : c.id === first.id
          )
      if (changes.some((c) => !validValue(c.kind, c.value)))
        throw Error(
          'Incomplete edits remain as local drafts. Fill in required fields before saving.'
        )
      this.inFlight = {
        id: crypto.randomUUID(),
        changes: structuredClone(changes),
        ...(initialize ? { initialize: true } : {})
      }
      this.persist() // Persist retry identity BEFORE sending.
    }
    const sent = this.inFlight
    this.status = 'Saving…'
    this.notify()
    try {
      const r = await window.api.office.request('/commit', sent)
      if (r.status === 409) {
        this.conflict = r.body.latest
        this.inFlight = undefined
        this.status = 'Conflict'
        this.persist()
        throw Error(r.body.message)
      }
      if (r.status !== 200) {
        this.inFlight = undefined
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
    this.snapshot = this.conflict
    if (useMine)
      this.pending = this.pending.map((c) => ({
        ...c,
        base: this.snapshot.records.find((r) => r.id === c.id)?.revision ?? 0
      }))
    else this.pending = []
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
    if (!this.pending.length) this.conflict = undefined
    this.status = this.conflict ? 'Conflict' : this.pending.length ? 'Unsaved changes' : 'Saved'
    this.persist()
  }
}
export let officeClient: OfficeClient | undefined
export function connectOffice(address: string): OfficeClient {
  officeClient = new OfficeClient(`office-draft:v1:${address}`)
  return officeClient
}
