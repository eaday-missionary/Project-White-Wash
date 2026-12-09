import { object, validValue, type RecordData, type Change } from './office.js'
import { connectionSection, type RouteConnection, type RouteStation } from './routes.js'

export type RouteCache = {
  version: 1
  records: RecordData[]
  pending: Change[]
  officeId: string
  savedAt: number
}
export function parseRouteCache(input: unknown): RouteCache {
  if (
    !object(input) ||
    input.version !== 1 ||
    !Array.isArray(input.records) ||
    !Array.isArray(input.pending) ||
    typeof input.officeId !== 'string' ||
    typeof input.savedAt !== 'number' ||
    !Number.isFinite(input.savedAt) ||
    input.records.length > 10000 ||
    input.pending.length > 10000 ||
    ![...input.records, ...input.pending].every(
      (record) =>
        object(record) &&
        ['route-station', 'route-connection', 'route-area'].includes(record.kind as string) &&
        typeof record.id === 'string' &&
        record.id.startsWith(record.kind + ':') &&
        validValue(record.kind as RecordData['kind'], record.value) &&
        (record.value === null ||
          (object(record.value) && record.id === record.kind + ':' + record.value.id))
    ) ||
    !input.records.every(
      (record) => Number.isSafeInteger(record.revision) && record.revision >= 0
    ) ||
    !input.pending.every((record) => Number.isSafeInteger(record.base) && record.base >= 0)
  )
    throw Error('Invalid local Route Planner records. Restore the saved file before editing.')
  return input as unknown as RouteCache
}

export type RouteFile = {
  format: 'white-wash-route-planner'
  version: 1
  stations: RouteStation[]
  connections: RouteConnection[]
}

export function parseRouteFile(input: unknown): RouteFile {
  if (
    !object(input) ||
    input.format !== 'white-wash-route-planner' ||
    input.version !== 1 ||
    !Array.isArray(input.stations) ||
    !Array.isArray(input.connections) ||
    input.stations.length + input.connections.length > 10000 ||
    !input.stations.every((station) => validValue('route-station', station) && station !== null) ||
    !input.connections.every(
      (connection) => validValue('route-connection', connection) && connection !== null
    )
  )
    throw Error('Invalid Route Planner file. No changes were imported.')
  const file = input as unknown as RouteFile
  const ids = new Set(file.stations.map((station) => station.id))
  if (
    ids.size !== file.stations.length ||
    new Set(file.connections.map((connection) => connection.id)).size !== file.connections.length ||
    file.connections.some(
      (connection) => !ids.has(connection.origin) || !ids.has(connection.destination)
    )
  )
    throw Error(
      'The file has duplicate IDs or connections to missing stations. No changes were imported.'
    )
  return file
}

// Merge exact names only. Never resolve aliases or change the supplied route names.
// Existing records retain their IDs, metadata and edits; importing twice adds no duplicates.
export function routeFileRecords(file: RouteFile, current: RecordData[]): RecordData[] {
  const stations = current
    .filter((record) => record.kind === 'route-station' && record.value)
    .map((record) => record.value as RouteStation)
  const connections = current
    .filter((record) => record.kind === 'route-connection' && record.value)
    .map((record) => ({ ...record.value }) as RouteConnection)
  const mapping = new Map<string, string>()
  const additions: RecordData[] = []
  for (const station of file.stations) {
    const match =
      stations.find((existing) => existing.id === station.id) ??
      stations.find((existing) => existing.name === station.name)
    mapping.set(station.id, match?.id ?? station.id)
    if (!match) {
      stations.push(station)
      additions.push({
        id: `route-station:${station.id}`,
        kind: 'route-station',
        value: station,
        revision: 0
      })
    }
  }
  for (const connection of file.connections) {
    const value = {
      ...connection,
      origin: mapping.get(connection.origin)!,
      destination: mapping.get(connection.destination)!
    }
    const match = connections.find(
      (existing) =>
        existing.id === value.id ||
        (connectionSection(existing.method) === connectionSection(value.method) &&
          ((existing.origin === value.origin && existing.destination === value.destination) ||
            (existing.origin === value.destination && existing.destination === value.origin)))
    )
    if (match) {
      // Keep an explicit imported name even when this edge was originally created without one.
      if (match.name === undefined && value.name !== undefined) {
        const updated = { ...match, name: value.name }
        additions.push({
          id: `route-connection:${match.id}`,
          kind: 'route-connection',
          value: updated,
          revision: 0
        })
        Object.assign(match, updated)
      }
      continue
    }
    connections.push(value)
    additions.push({
      id: `route-connection:${value.id}`,
      kind: 'route-connection',
      value,
      revision: 0
    })
  }
  return additions
}
