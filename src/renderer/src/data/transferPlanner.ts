import { withDepartureWarnings } from '../../../shared/ticketPlanner'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { RecordData, Value } from '../../../shared/office'
import { officeClient } from './officeClient'
import type { AreaRoute, RouteConnection, RouteStation } from '../../../shared/routes'
import { initialAreas, initialStations } from './routePlanner'
import starterRoutes from './starterRoutes.json'
import { parseRouteCache, type RouteCache } from '../../../shared/routeFile'
import {
  defaultGeneralSettings,
  type GeneralSettings,
  defaultTrainerSettings,
  type TrainerSettings,
  type TicketBatch
} from '../../../shared/tickets'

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
  { id: 'title', label: 'Elder/Sister' },
  { id: 'firstName', label: 'First name' },
  { id: 'lastName', label: 'Last name' },
  { id: 'currentCompanion', label: 'Current companion' },
  { id: 'secondCurrentCompanion', label: 'Second current companion' },
  { id: 'currentArea', label: 'Current area' },
  { id: 'newCompanion', label: 'New companion' },
  { id: 'secondNewCompanion', label: 'Second new companion' },
  { id: 'newArea', label: 'New area' },
  { id: 'training', label: 'Training' },
  { id: 'preferredDepartureRange', label: 'Preferred departure range' }
]
const storageKey = 'transfer-planner:v1'
const routeCacheKey = 'transfer-planner:route-cache:v1'
const isRoute = (record: { kind: string }): boolean => record.kind.startsWith('route-')
function routeRecords(
  kind: RecordData['kind'],
  items: (RouteStation | AreaRoute | RouteConnection)[]
): RecordData[] {
  return items.map((value) => ({ id: kind + ':' + value.id, kind, value, revision: 0 }))
}
const legacyRoutes = [
  ...routeRecords('route-station', initialStations),
  ...routeRecords('route-area', initialAreas)
]
const starter = [
  ...routeRecords('route-station', starterRoutes.stations as RouteStation[]),
  ...routeRecords('route-connection', starterRoutes.connections as RouteConnection[]),
  ...routeRecords('route-area', starterRoutes.areas as AreaRoute[])
]
// Retire old suggestions absent from this network when saving it for the first time.
const retired = legacyRoutes.filter((old) => !starter.some((r) => r.id === old.id))
const isTestScenario = (column: PlannerColumn): boolean =>
  column.id === 'testScenario' || column.label.replace(/\s+/g, '').toLowerCase() === 'testscenario'

// Shared edits use the same durable pending queue and revision checks as other office records.
export function useTransferPlanner(): {
  columns: PlannerColumn[]
  missionaries: Missionary[]
  schedules: Schedule[]
  stations: RouteStation[]
  removedStationIds: string[]
  connections: RouteConnection[]
  areas: AreaRoute[]
  generalSettings: GeneralSettings
  trainerSettings: TrainerSettings
  ticketBatch: TicketBatch | undefined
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
          // An unbound standalone library must never seed a new office on page load.
          // Leave it intact locally. Explicit imports are available in Route Planner.
          if (!routeCache.current.officeId && routeCache.current.pending.length) return
          // Set the guard before restoring: persist() notifies these listeners synchronously.
          restored = true
          if (!client.restoreRouteChanges(routeCache.current)) {
            restored = false
            return
          }
          if (client.pending.some(isRoute)) void client.save().catch(() => {})
        }
        const records = client.records.filter(isRoute)
        const pending = client.pending.filter(isRoute)
        const previous = routeCache.current
        if (
          previous.officeId === client.snapshot.officeId &&
          JSON.stringify(previous.records) === JSON.stringify(records) &&
          JSON.stringify(previous.pending) === JSON.stringify(pending)
        )
          return
        persistRoutes({
          version: 1,
          records,
          pending,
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
    ? [
        ...officeClient.records.filter((r) => r.kind !== 'planner-settings'),
        ...local.filter((r) => r.kind === 'planner-settings')
      ]
    : local
  // Older workbooks stored only overrides for their original built-in area list.
  const fresh = !records.some(isRoute)
  const legacy = records.some(
    (r) => r.id.startsWith('route-area:initial-') || r.id.startsWith('route-station:initial-')
  )
  const defaults = fresh ? starter : legacy ? legacyRoutes : []
  const effective = new Map([...defaults, ...records].map((record) => [record.id, record]))
  function values<T>(kind: RecordData['kind']): T[] {
    return [...effective.values()]
      .filter((r) => r.kind === kind && r.value)
      .map((r) => r.value as T)
  }
  function writeMany(edits: PlannerEdit[]): boolean {
    try {
      const allowedAreas = new Set(values<AreaRoute>('route-area').map((area) => area.name))
      for (const edit of edits) {
        if (edit.kind !== 'missionary' || !edit.value) continue
        const cells = (edit.value as Missionary).cells
        for (const key of ['currentArea', 'newArea']) {
          if (cells[key] && !allowedAreas.has(cells[key]))
            throw Error('Choose current and new areas from Route Planner’s Area routes list.')
        }
      }
      let changed: RecordData[] = edits.map(({ kind, id, value }) => ({
        id: `${kind}:${id}`,
        kind,
        value,
        revision: 0
      }))
      // Save the entire network with the first route edit. Opening an empty office
      // leaves initialization available and creates no pending changes.
      const firstEdit = fresh && changed.some(isRoute)
      if (firstEdit) {
        const network = new Map(starter.map((r) => [r.id, r]))
        for (const r of retired) network.set(r.id, { ...r, value: null })
        for (const r of changed) network.set(r.id, r)
        changed = [...network.values()]
      }
      if (officeClient && changed.some((r) => r.kind !== 'planner-settings')) {
        // Include implicit defaults so their deletion creates a durable tombstone.
        const before = firstEdit
          ? [...retired, ...starter].filter((r) => changed.some((c) => c.id === r.id && !c.value))
          : changed.flatMap((r) => (effective.has(r.id) ? [effective.get(r.id)!] : []))
        officeClient.withBase(records, () => officeClient!.stage(before, changed))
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
  useEffect(() => {
    if (!ready) return
    const removed = values<PlannerColumn>('planner-column').filter(isTestScenario)
    const keys = new Set(['testScenario', ...removed.map((column) => column.id)])
    const edits: PlannerEdit[] = removed.map((column) => ({
      kind: 'planner-column',
      id: column.id,
      value: null
    }))
    for (const person of values<Missionary>('missionary')) {
      if (!Object.keys(person.cells).some((key) => keys.has(key))) continue
      const cells = Object.fromEntries(
        Object.entries(person.cells).filter(([key]) => !keys.has(key))
      )
      edits.push({ kind: 'missionary', id: person.id, value: { ...person, cells } })
    }
    // Retire old sample metadata through the normal local/office persistence path.
    if (edits.length) writeMany(edits)
  }, [ready, values, writeMany])
  const generalSettings =
    values<GeneralSettings>('planner-settings').find((s) => s.id === 'general') ??
    defaultGeneralSettings
  const batch = values<TicketBatch>('planner-tickets').find((b) => b.id === 'current')
  return {
    columns: [
      ...standardColumns,
      ...values<PlannerColumn>('planner-column').filter((column) => !isTestScenario(column))
    ],
    missionaries: values<Missionary>('missionary'),
    schedules: values<Schedule>('schedule'),
    stations: values<RouteStation>('route-station'),
    removedStationIds: records
      .filter((record) => record.kind === 'route-station' && record.value === null)
      .map((record) => record.id.slice('route-station:'.length)),
    connections: values<RouteConnection>('route-connection'),
    areas: values<AreaRoute>('route-area'),
    generalSettings,
    trainerSettings: values<TrainerSettings>('planner-settings').find(
      (s) => s.id === 'trainers'
    ) ?? {
      ...defaultTrainerSettings,
      location:
        values<RouteStation>('route-station').find((s) => s.name.includes('성남종합버스터미널'))
          ?.id ?? ''
    },
    ticketBatch: batch && withDepartureWarnings(batch, generalSettings.departureWarnings),
    ready,
    shared: !!officeClient,
    error,
    write,
    writeMany
  }
}
