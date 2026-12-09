import { useCallback, useEffect, useRef, useState } from 'react'
import type { RecordData, Value } from '../../../shared/office'
import { officeClient } from './officeClient'
import type { AreaRoute, RouteConnection, RouteStation } from '../../../shared/routes'
import { initialAreas, initialStations } from './routePlanner'
import { parseRouteCache, type RouteCache } from '../../../shared/routeFile'

export type PlannerEdit = { kind: RecordData['kind']; id: string; value: Value | null }

export type PlannerColumn = { id: string; label: string }
export type Missionary = { id: string; cells: Record<string, string> }
export type Departure = { id: string; departure: string; arrival: string; nextDay: boolean }
export type Schedule = {
  id: string
  mode: 'bus' | 'train' | 'subway'
  name: string
  origin: string
  destination: string
  notes: string
  times: Departure[]
}

export const standardColumns: PlannerColumn[] = [
  { id: 'firstName', label: 'First name' },
  { id: 'lastName', label: 'Last name' },
  { id: 'currentCompanion', label: 'Current companion' },
  { id: 'currentArea', label: 'Current area' },
  { id: 'newCompanion', label: 'New companion' },
  { id: 'newArea', label: 'New area' }
]
const storageKey = 'transfer-planner:v1'
const routeCacheKey = 'transfer-planner:route-cache:v1'
const isRoute = (record: { kind: string }): boolean => record.kind.startsWith('route-')

// Shared edits use the same durable pending queue and revision checks as other office records.
export function useTransferPlanner(): {
  columns: PlannerColumn[]
  missionaries: Missionary[]
  schedules: Schedule[]
  stations: RouteStation[]
  removedStationIds: string[]
  connections: RouteConnection[]
  areas: AreaRoute[]
  ready: boolean
  shared: boolean
  error: string
  write: (kind: RecordData['kind'], id: string, value: Value | null) => boolean
  writeMany: (edits: PlannerEdit[]) => boolean
} {
  const [local, setLocal] = useState<RecordData[]>(() => {
    return JSON.parse(localStorage.getItem(storageKey) ?? '[]')
  })
  const [, refresh] = useState(0)
  const localRef = useRef(local)
  const [error, setError] = useState('')
  const [ready, setReady] = useState(false)
  const routeCache = useRef<RouteCache>({
    version: 1,
    records: [],
    pending: [],
    officeId: '',
    savedAt: 0
  })
  const persistRoutes = useCallback((cache: RouteCache): void => {
    localStorage.setItem(routeCacheKey, JSON.stringify(cache))
    const next = [...localRef.current.filter((record) => !isRoute(record)), ...cache.records]
    localStorage.setItem(storageKey, JSON.stringify(next))
    localRef.current = next
    routeCache.current = cache
    setLocal(next)
    void window.api.office
      .routeCache('save', cache)
      .catch((e) =>
        setError(
          `Local draft is preserved, but the route records file could not be updated: ${(e as Error).message}`
        )
      )
  }, [])
  useEffect(() => {
    const client = officeClient
    let active = true
    let loaded = false
    let restored = false
    let blocked = false
    const update = (): void => {
      if (!active) return
      refresh((n) => n + 1)
      if (!loaded || !client || blocked) return
      try {
        if (!restored) {
          // Set the guard before restoring: persist() notifies these listeners synchronously.
          restored = true
          if (!client.restoreRouteChanges(routeCache.current)) {
            restored = false
            return
          }
          if (client.pending.some(isRoute)) void client.save().catch(() => {})
        }
        persistRoutes({
          version: 1,
          records: client.records.filter(isRoute),
          pending: client.pending.filter(isRoute),
          officeId: client.snapshot.officeId,
          savedAt: Date.now()
        })
      } catch (e) {
        blocked = true
        setError((e as Error).message)
      }
    }
    client?.listeners.add(update)
    void (async () => {
      try {
        const disk = await window.api.office.routeCache('load')
        if (!active) return
        const saved = localStorage.getItem(routeCacheKey)
        const browser = saved ? parseRouteCache(JSON.parse(saved)) : null
        let cache = disk && (!browser || disk.savedAt >= browser.savedAt) ? disk : browser
        if (disk && !browser) {
          const legacy = localRef.current.filter(isRoute)
          cache = {
            ...disk,
            records: [
              ...new Map([...disk.records, ...legacy].map((record) => [record.id, record])).values()
            ],
            pending: [
              ...new Map(
                [
                  ...disk.pending,
                  ...legacy.map((record) => ({
                    id: record.id,
                    kind: record.kind,
                    value: record.value,
                    base: record.revision
                  }))
                ].map((change) => [change.id, change])
              ).values()
            ]
          }
        }
        routeCache.current = cache ?? {
          version: 1,
          records: localRef.current.filter(isRoute),
          pending: [],
          officeId: '',
          savedAt: Date.now()
        }
        const next = [
          ...localRef.current.filter((record) => !isRoute(record)),
          ...routeCache.current.records
        ]
        localRef.current = next
        localStorage.setItem(storageKey, JSON.stringify(next))
        setLocal(next)
        loaded = true
        if (client) update()
        else persistRoutes(routeCache.current)
        setReady(true)
      } catch (e) {
        if (active) setError(`Unable to load local route records: ${(e as Error).message}`)
      }
    })()
    return () => {
      active = false
      client?.listeners.delete(update)
    }
  }, [persistRoutes])

  const records = officeClient
    ? [...(!officeClient.snapshot.officeId ? local.filter(isRoute) : []), ...officeClient.records]
    : local
  const defaults: RecordData[] = [
    ...initialStations.map((value) => ({
      id: `route-station:${value.id}`,
      kind: 'route-station' as const,
      value,
      revision: 0
    })),
    ...initialAreas.map((value) => ({
      id: `route-area:${value.id}`,
      kind: 'route-area' as const,
      value,
      revision: 0
    }))
  ]
  const effective = new Map([...defaults, ...records].map((record) => [record.id, record]))
  function values<T>(kind: RecordData['kind']): T[] {
    return [...effective.values()]
      .filter((r) => r.kind === kind && r.value)
      .map((r) => r.value as T)
  }
  function writeMany(edits: PlannerEdit[]): boolean {
    try {
      const changed = edits.map(({ kind, id, value }) => ({
        id: `${kind}:${id}`,
        kind,
        value,
        revision: 0
      }))
      if (officeClient) {
        // Include implicit defaults so their deletion creates a durable tombstone.
        const before = changed.flatMap((r) => (effective.has(r.id) ? [effective.get(r.id)!] : []))
        officeClient.stage(before, changed)
      } else {
        const old = localRef.current
        const next = [
          ...new Map(
            [...localRef.current, ...changed].map((record) => [record.id, record])
          ).values()
        ]
        localStorage.setItem(storageKey, JSON.stringify(next))
        localRef.current = next
        setLocal(next)
        const routes = changed.filter(isRoute)
        if (routes.length) {
          const pending = new Map(routeCache.current.pending.map((change) => [change.id, change]))
          for (const record of routes)
            pending.set(record.id, {
              id: record.id,
              kind: record.kind,
              value: record.value,
              base:
                pending.get(record.id)?.base ??
                old.find((item) => item.id === record.id)?.revision ??
                0
            })
          persistRoutes({
            ...routeCache.current,
            records: next.filter(isRoute),
            pending: [...pending.values()],
            // eslint-disable-next-line react-hooks/purity -- This function is called by edit handlers, never during render.
            savedAt: Date.now()
          })
        }
      }
      setError('')
      return true
    } catch (e) {
      setError(`Unable to preserve this edit: ${(e as Error).message}`)
      return false
    }
  }
  function write(kind: RecordData['kind'], id: string, value: Value | null): boolean {
    return writeMany([{ kind, id, value }])
  }
  return {
    columns: [...standardColumns, ...values<PlannerColumn>('planner-column')],
    missionaries: values<Missionary>('missionary'),
    schedules: values<Schedule>('schedule'),
    stations: values<RouteStation>('route-station'),
    removedStationIds: records
      .filter((record) => record.kind === 'route-station' && record.value === null)
      .map((record) => record.id.slice('route-station:'.length)),
    connections: values<RouteConnection>('route-connection'),
    areas: values<AreaRoute>('route-area'),
    ready,
    shared: !!officeClient,
    error,
    write,
    writeMany
  }
}
