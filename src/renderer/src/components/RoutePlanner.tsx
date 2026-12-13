import { useEffect, useRef, useState, type JSX } from 'react'
import { matchTrainStation } from '../../../shared/stationMatching'
import type { AreaRoute, RouteConnection, RouteStation } from '../../../shared/routes'
import {
  zones,
  zoneFor,
  byZone,
  linkedAreas,
  type Zone,
  connectionName,
  connectionSection,
  routeSections
} from '../../../shared/routes'
import { parseRouteFile, routeFileRecords } from '../../../shared/routeFile'
import { officeClient } from '../data/officeClient'
import type { TransportProvider, TransportStation } from '../../../shared/transport'
import type { PlannerEdit, useTransferPlanner } from '../data/transferPlanner'
import { initialStations, routeModes } from '../data/routePlanner'
import { TerminalPicker } from './TransportSearch'

type Planner = ReturnType<typeof useTransferPlanner>
const normalized = (name: string): string => name.trim().normalize('NFC').toLocaleLowerCase()
const matches = (value: string, query: string): boolean =>
  normalized(value).includes(normalized(query))

export default function RoutePlanner({ planner }: { planner: Planner }): JSX.Element {
  const { stations, connections, areas, missionaries, write, writeMany } = planner
  const [section, setSection] = useState<'connections' | 'areas'>('connections')
  const [query, setQuery] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [addMode, setAddMode] = useState<TransportProvider>('intercity')
  const [addStation, setAddStation] = useState('')
  const [directory, setAddCatalog] = useState<{
    mode: TransportProvider
    stations: TransportStation[]
    error: string
  }>()
  useEffect(() => {
    if (!addOpen || addMode === 'subway') return
    let active = true
    void window.api.office
      .transport('stations', { provider: addMode })
      .then((response) => {
        if (!active) return
        if (response.status !== 200) throw Error((response.body as { message: string }).message)
        setAddCatalog({
          mode: addMode,
          stations: (response.body as { stations: TransportStation[] }).stations,
          error: ''
        })
      })
      .catch((error) => {
        if (active) setAddCatalog({ mode: addMode, stations: [], error: (error as Error).message })
      })
    return () => {
      active = false
    }
  }, [addOpen, addMode, planner.shared])
  const addCatalog =
    addMode === 'subway'
      ? {
          mode: addMode,
          error: '',
          stations: initialStations
            .filter((s) => s.mode === 'subway')
            .map(({ name, id }): TransportStation => ({ name, id }))
        }
      : directory
  const [connectionDraft, setConnectionDraft] = useState<RouteConnection | null>(null)
  const connectionEditor = useRef<HTMLFormElement>(null)
  const [editorRequest, setEditorRequest] = useState(0)
  useEffect(() => {
    if (!editorRequest) return
    connectionEditor.current?.focus({ preventScroll: true })
    connectionEditor.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [editorRequest])
  function editConnection(draft: RouteConnection): void {
    setMessage('')
    setConnectionDraft(draft)
    setEditorRequest((request) => request + 1)
  }
  function addConnection(origin = '', method: RouteConnection['method'] = 'intercity'): void {
    editConnection({
      id: crypto.randomUUID(),
      origin,
      destination: '',
      method,
      bidirectional: true,
      minutes: null,
      notes: ''
    })
  }
  const [areaDraft, setAreaDraft] = useState<AreaRoute | null>(null)
  const areaEditor = useRef<HTMLFormElement>(null)
  const [areaEditorRequest, setAreaEditorRequest] = useState(0)
  useEffect(() => {
    if (!areaEditorRequest) return
    areaEditor.current?.focus({ preventScroll: true })
    areaEditor.current?.scrollIntoView({ block: 'start', behavior: 'smooth' })
  }, [areaEditorRequest])
  const [areaStation, setAreaStation] = useState('')
  const [message, setMessage] = useState('')
  const [deleteStation, setDeleteStation] = useState<string | null>(null)
  const deleteDialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = deleteDialog.current
    if (deleteStation && dialog && !dialog.open) {
      dialog.showModal()
      dialog.querySelector<HTMLButtonElement>('[data-delete-cancel]')?.focus()
    } else if (!deleteStation && dialog?.open) dialog.close()
  }, [deleteStation])
  const importInput = useRef<HTMLInputElement>(null)
  const latestPlanner = useRef(planner)
  useEffect(() => {
    latestPlanner.current = planner
  }, [planner])
  useEffect(() => {
    if (!planner.stations.length) return
    let active = true
    void window.api.office
      .transport('stations', { provider: 'train' })
      .then((response) => {
        if (!active || response.status !== 200) return
        const catalog = (
          response.body as { stations: import('../../../shared/transport').TransportStation[] }
        ).stations
        const current = latestPlanner.current
        const trainStops = new Set(
          current.connections
            .filter((connection) => connectionSection(connection.method) === 'train')
            .flatMap((connection) => [connection.origin, connection.destination])
        )
        const edits: PlannerEdit[] = current.stations.flatMap((station) => {
          if (!station.name.endsWith('역') && !trainStops.has(station.id)) return []
          const value = matchTrainStation(station, catalog)
          return value ? [{ kind: 'route-station', id: station.id, value }] : []
        })
        if (edits.length) current.writeMany(edits)
      })
      .catch(() => {
        /* A directory lookup failure leaves existing station links intact. */
      })
    return () => {
      active = false
    }
  }, [planner.shared, planner.stations.length])
  const sortedStations = [...stations].sort(
    (a, b) => a.name.localeCompare(b.name, 'ko') || a.mode.localeCompare(b.mode)
  )
  const stationMap = new Map(stations.map((station) => [station.id, station]))
  const trainStations = new Set(
    connections
      .filter((connection) => connection.method === 'train')
      .flatMap((connection) => [connection.origin, connection.destination])
  )
  const subwayStations = new Set(
    connections
      .filter((connection) => connection.method === 'subway')
      .flatMap((connection) => [connection.origin, connection.destination])
  )
  const stationName = (station: RouteStation): string => {
    const train = station.mode === 'train' || trainStations.has(station.id)
    const subway = station.mode === 'subway' || subwayStations.has(station.id)
    if (!train && !subway) return station.name
    const base = station.name.replace(/\s*\((고속철도|기차|지하철)\)\s*\/?/g, '').trim()
    return `${base} ${[train && '(고속철도)', subway && '(지하철)'].filter(Boolean).join('/')}`
  }
  const stationLabel = (id: string): string => {
    const station = stationMap.get(id)
    if (!station) return 'Removed station'
    const name = stationName(station)
    return trainStations.has(id) ||
      subwayStations.has(id) ||
      station.mode === 'train' ||
      station.mode === 'subway'
      ? name
      : `${name} (${routeModes[station.mode]})`
  }
  const plannerFile = { format: 'white-wash-route-planner', version: 1, stations, connections }
  async function importRoutes(file: File): Promise<void> {
    setMessage('')
    try {
      if (file.size > 8 * 1024 * 1024) throw Error('Choose a Route Planner file smaller than 8 MB.')
      const imported = parseRouteFile(JSON.parse(await file.text()))
      const current = [
        ...stations.map((value) => ({
          id: `route-station:${value.id}`,
          kind: 'route-station' as const,
          value,
          revision: 0
        })),
        ...connections.map((value) => ({
          id: `route-connection:${value.id}`,
          kind: 'route-connection' as const,
          value,
          revision: 0
        }))
      ]
      const edits = routeFileRecords(imported, current)
      if (!edits.length) {
        setMessage('These routes are already saved.')
        return
      }
      if (
        !writeMany(
          edits.map((record) => ({
            kind: record.kind,
            id: record.value!.id as string,
            value: record.value
          }))
        )
      )
        return
      setMessage(
        `Imported ${imported.connections.length} routes. Saved on this computer${planner.shared ? '; syncing with the office server…' : '.'}`
      )
      if (officeClient) {
        await officeClient.save()
        setMessage(
          `Imported ${imported.connections.length} routes. Saved locally and synced with the office server.`
        )
      }
    } catch (error) {
      setMessage((error as Error).message)
    }
  }
  const picker = (
    label: string,
    value: string,
    change: (id: string) => void,
    required = true
  ): JSX.Element => (
    <TerminalPicker
      label={label}
      value={value}
      change={change}
      stations={sortedStations}
      transport="intercity"
      disabled={false}
      required={required}
      formatStation={(station) => stationLabel(station.id)}
    />
  )
  function removeStation(id: string): void {
    const edits: PlannerEdit[] = [{ kind: 'route-station', id, value: null }]
    for (const connection of connections)
      if (connection.origin === id || connection.destination === id)
        edits.push({ kind: 'route-connection', id: connection.id, value: null })
    for (const area of areas)
      if (area.stations.includes(id))
        edits.push({
          kind: 'route-area',
          id: area.id,
          value: { ...area, stations: area.stations.filter((station) => station !== id) }
        })
    if (writeMany(edits)) {
      setDeleteStation(null)
      setConnectionDraft(null)
      setAreaDraft(null)
    }
  }
  const sortedAreas = [...areas].sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  function saveArea(id: string, value: AreaRoute | null): void {
    const edits: PlannerEdit[] = [{ kind: 'route-area', id, value }]
    for (const other of areas) {
      if (other.id === id) continue
      const links = other.connectedAreas ?? []
      const connected = !!value?.connectedAreas?.includes(other.id)
      if (connected !== links.includes(id))
        edits.push({
          kind: 'route-area',
          id: other.id,
          value: {
            ...other,
            connectedAreas: connected ? [...links, id] : links.filter((key) => key !== id)
          }
        })
    }
    if (writeMany(edits)) setAreaDraft(null)
  }
  const usedAreaNames = [
    ...new Set(
      missionaries.flatMap((missionary) =>
        [missionary.cells.currentArea, missionary.cells.newArea].filter(Boolean)
      )
    )
  ].filter((name) => !areas.some((area) => normalized(area.name) === normalized(name)))

  return (
    <div className="route-planner">
      {deleteStation && (
        <dialog
          ref={deleteDialog}
          className="route-delete-dialog"
          role="alertdialog"
          aria-labelledby="route-delete-title"
          aria-describedby="route-delete-description"
          onCancel={(event) => {
            event.preventDefault()
            setDeleteStation(null)
          }}
          onClose={() => setDeleteStation(null)}
        >
          <h3 id="route-delete-title">
            Delete {stationMap.get(deleteStation ?? '')?.name || 'terminal/station'}?
          </h3>
          <p id="route-delete-description">
            This will also delete its connections and remove it from all area routes.
          </p>
          <div className="planner-toolbar">
            <button data-delete-cancel onClick={() => setDeleteStation(null)}>
              Cancel
            </button>
            <button
              className="planner-delete"
              onClick={() => {
                if (deleteStation) removeStation(deleteStation)
              }}
            >
              Delete station and links
            </button>
          </div>
        </dialog>
      )}
      <p className="planner-hint">
        Define which stations connect and where each area can start or finish a journey. Every
        connection works in both directions. These settings prepare the route network for future
        ticket generation.
      </p>
      <nav className="planner-nav" aria-label="Route Planner sections">
        <button
          aria-current={section === 'connections' ? 'page' : undefined}
          onClick={() => {
            setSection('connections')
            setQuery('')
            setMessage('')
          }}
        >
          Route connectivity
        </button>
        <button
          aria-current={section === 'areas' ? 'page' : undefined}
          onClick={() => {
            setSection('areas')
            setQuery('')
            setMessage('')
          }}
        >
          Area routes
        </button>
      </nav>
      <label className="route-filter">
        Search {section === 'connections' ? 'stations and connections' : 'areas'}
        <input type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
      </label>
      {message && (
        <p role="status" className="planner-hint">
          {message}
        </p>
      )}

      {section === 'connections' ? (
        <>
          <div className="planner-service-heading">
            <h3>Terminals &amp; stations ({stations.length})</h3>
            <div className="planner-toolbar">
              <button
                onClick={() => {
                  setMessage('')
                  setAddStation('')
                  setAddCatalog(undefined)
                  setAddOpen(true)
                }}
              >
                + Add station
              </button>
            </div>
          </div>
          <p className="planner-hint">
            Add stations from the schedule directory so their names and IDs match. Choose subway
            stops from the local list.
          </p>
          {addOpen && (
            <form
              className="planner-service route-editor"
              aria-label="Add directory station"
              onSubmit={(event) => {
                event.preventDefault()
                const source =
                  addCatalog?.mode === addMode
                    ? addCatalog.stations.find((station) => station.id === addStation)
                    : undefined
                if (!source) return
                if (
                  stations.some(
                    (station) =>
                      station.sourceId === source.id ||
                      (station.mode === addMode && station.name === source.name)
                  )
                ) {
                  setMessage('This station is already in your planning network.')
                  return
                }
                const id = crypto.randomUUID()
                if (
                  write('route-station', id, {
                    id,
                    name: source.name,
                    mode: addMode,
                    notes: '',
                    inPersonTicket: false,
                    ...(addMode === 'subway' ? {} : { sourceId: source.id }),
                    ...(source.url ? { sourceUrl: source.url } : {})
                  })
                )
                  setAddOpen(false)
              }}
            >
              <h4>Add station from directory</h4>
              <label>
                Directory transport
                <select
                  value={addMode}
                  onChange={(event) => {
                    setAddMode(event.target.value as TransportProvider)
                    setAddStation('')
                  }}
                >
                  {(['intercity', 'express', 'train', 'subway'] as const).map((mode) => (
                    <option key={mode} value={mode}>
                      {routeModes[mode]}
                    </option>
                  ))}
                </select>
              </label>
              <TerminalPicker
                label="Directory station"
                value={addStation}
                stations={
                  addCatalog?.mode === addMode
                    ? [...addCatalog.stations].sort((a, b) => a.name.localeCompare(b.name, 'ko'))
                    : []
                }
                transport={addMode}
                disabled={addCatalog?.mode !== addMode}
                change={setAddStation}
                formatStation={
                  addMode === 'train'
                    ? (station) => stationName({ ...station, mode: 'train', notes: '' })
                    : undefined
                }
              />
              {addCatalog?.mode !== addMode && <p role="status">Loading directory…</p>}
              {addCatalog?.mode === addMode && addCatalog.error && (
                <p role="alert">{addCatalog.error}</p>
              )}
              <div className="planner-toolbar">
                <button
                  type="submit"
                  className="planner-primary"
                  disabled={
                    addCatalog?.mode !== addMode ||
                    !addCatalog?.stations.some((station) => station.id === addStation)
                  }
                >
                  Add selected station
                </button>
                <button type="button" onClick={() => setAddOpen(false)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div
            className="route-directory"
            role="region"
            aria-label="Station directory"
            tabIndex={0}
          >
            {sortedStations
              .filter((station) =>
                matches(
                  `${station.name} ${routeModes[station.mode]} ${station.sourceId ?? ''}`,
                  query
                )
              )
              .map((station) => (
                <article key={station.id} className="route-directory-row">
                  <div>
                    <strong>{stationLabel(station.id)}</strong>
                    {station.sourceId && <small>{station.sourceId}</small>}
                    {station.notes && <p>{station.notes}</p>}
                  </div>
                  <div className="planner-toolbar">
                    <label className="route-in-person-ticket">
                      <input
                        type="checkbox"
                        aria-label={`In person ticket for ${station.name}`}
                        checked={station.inPersonTicket === true}
                        onChange={(event) =>
                          write('route-station', station.id, {
                            ...station,
                            inPersonTicket: event.target.checked
                          })
                        }
                      />
                      in person ticket
                    </label>
                    <button onClick={() => addConnection(station.id, station.mode)}>
                      Add connection
                    </button>
                    <button
                      className="planner-delete"
                      aria-label={`Delete station ${station.name}`}
                      onClick={() => setDeleteStation(station.id)}
                    >
                      Delete
                    </button>
                  </div>
                </article>
              ))}
            {!sortedStations.some((station) =>
              matches(
                `${station.name} ${routeModes[station.mode]} ${station.sourceId ?? ''}`,
                query
              )
            ) && <p className="planner-empty">No matching stations.</p>}
          </div>

          <div className="planner-service-heading route-heading">
            <h3>Route connections ({connections.length})</h3>
            <div className="planner-toolbar">
              <input
                ref={importInput}
                className="route-import-input"
                type="file"
                accept="application/json,.json"
                aria-label="Import Route Planner file"
                onChange={(event) => {
                  const file = event.target.files?.[0]
                  event.target.value = ''
                  if (file) void importRoutes(file)
                }}
              />
              <button onClick={() => importInput.current?.click()}>Import routes</button>
              <button onClick={() => void window.api.office.export(plannerFile)}>
                Export routes
              </button>
              <button onClick={() => addConnection()}>+ Add connection</button>
            </div>
          </div>
          {connectionDraft && (
            <form
              ref={connectionEditor}
              tabIndex={-1}
              className="planner-service route-editor"
              aria-label="Connection editor"
              onSubmit={(event) => {
                event.preventDefault()
                const draft = connectionDraft
                if (
                  !stationMap.has(draft.origin) ||
                  !stationMap.has(draft.destination) ||
                  draft.origin === draft.destination
                ) {
                  setMessage('Select two different stations from the list.')
                  return
                }
                if (
                  connections.some(
                    (connection) =>
                      connection.id !== draft.id &&
                      connectionSection(connection.method) === connectionSection(draft.method) &&
                      ((connection.origin === draft.origin &&
                        connection.destination === draft.destination) ||
                        (connection.origin === draft.destination &&
                          connection.destination === draft.origin))
                  )
                ) {
                  setMessage('These stations already have a connection for this travel method.')
                  return
                }
                if (
                  write('route-connection', draft.id, {
                    ...draft,
                    name: connectionName(draft, stations)
                  })
                )
                  setConnectionDraft(null)
              }}
            >
              <h4>
                {connections.some((connection) => connection.id === connectionDraft.id)
                  ? 'Edit connection'
                  : 'New connection'}{' '}
                · Both directions
              </h4>
              <div className="planner-route-fields">
                {picker('Connection station A', connectionDraft.origin, (origin) =>
                  setConnectionDraft({ ...connectionDraft, origin, name: undefined })
                )}
                {picker('Connection station B', connectionDraft.destination, (destination) =>
                  setConnectionDraft({ ...connectionDraft, destination, name: undefined })
                )}
                <label>
                  Travel method
                  <select
                    value={connectionSection(connectionDraft.method)}
                    onChange={(event) =>
                      setConnectionDraft({
                        ...connectionDraft,
                        method: event.target.value as RouteConnection['method'],
                        name: undefined
                      })
                    }
                  >
                    {routeSections.map(({ method, title }) => (
                      <option key={method} value={method}>
                        {title}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Travel time (minutes, optional)
                  <input
                    type="number"
                    min="0"
                    max="10080"
                    step="1"
                    value={connectionDraft.minutes ?? ''}
                    onChange={(event) =>
                      setConnectionDraft({
                        ...connectionDraft,
                        minutes: event.target.value === '' ? null : Number(event.target.value)
                      })
                    }
                  />
                </label>
              </div>
              <label>
                Connection notes
                <textarea
                  value={connectionDraft.notes}
                  onChange={(event) =>
                    setConnectionDraft({ ...connectionDraft, notes: event.target.value })
                  }
                />
              </label>
              <div className="planner-toolbar">
                <button type="submit" className="planner-primary">
                  Save connection
                </button>
                <button type="button" onClick={() => setConnectionDraft(null)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          <div className="route-connection-sections">
            {routeSections.map((group) => {
              const grouped = connections.filter(
                (connection) => connectionSection(connection.method) === group.method
              )
              const byStation = new Map<
                string,
                { connection: RouteConnection; destination: string }[]
              >()
              for (const connection of grouped) {
                for (const [origin, destination] of [
                  [connection.origin, connection.destination],
                  [connection.destination, connection.origin]
                ]) {
                  const entries = byStation.get(origin) ?? []
                  entries.push({ connection, destination })
                  byStation.set(origin, entries)
                }
              }
              const name = (id: string): string => {
                const station = stationMap.get(id)
                return station ? stationName(station) : 'Removed station'
              }
              const ordered = [...byStation.entries()].sort(
                ([a], [b]) => name(a).localeCompare(name(b), 'ko') || a.localeCompare(b)
              )
              const visible = ordered
                .map(([id, entries]) => ({
                  id,
                  entries: entries
                    .filter(({ connection, destination }) =>
                      matches(`${name(id)} ${name(destination)} ${connection.notes}`, query)
                    )
                    .sort(
                      (a, b) =>
                        name(a.destination).localeCompare(name(b.destination), 'ko') ||
                        a.connection.id.localeCompare(b.connection.id)
                    )
                }))
                .filter((item) => item.entries.length)
              return (
                <details
                  className="route-connection-section"
                  key={group.method}
                  aria-label={group.title}
                  open
                >
                  <summary>
                    {group.title} ({grouped.length})
                  </summary>
                  <div className="planner-services">
                    {visible.map(({ id, entries }) => (
                      <details
                        className="planner-service route-station-group"
                        key={id}
                        aria-label={`Connections from ${name(id)}`}
                      >
                        <summary>{name(id)}</summary>
                        <button onClick={() => addConnection(id, group.method)}>
                          Add connection
                        </button>
                        <ul className="route-station-connections">
                          {entries.map(({ connection, destination }) => (
                            <li
                              key={connection.id}
                              aria-label="Station connection"
                              data-connection-id={connection.id}
                            >
                              <div>
                                <strong>{name(destination)}</strong>
                                {connection.minutes !== null && (
                                  <span className="planner-hint"> · {connection.minutes} min</span>
                                )}
                                {connection.notes && (
                                  <p className="planner-hint">{connection.notes}</p>
                                )}
                              </div>
                              <div className="planner-toolbar">
                                <button onClick={() => editConnection({ ...connection })}>
                                  Edit connection
                                </button>
                                <button
                                  className="planner-delete"
                                  onClick={() => write('route-connection', connection.id, null)}
                                >
                                  Delete connection
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </details>
                    ))}
                    {!visible.length && (
                      <p className="planner-empty">
                        {grouped.length
                          ? 'No matching connections.'
                          : 'No connections in this section yet.'}
                      </p>
                    )}
                  </div>
                </details>
              )
            })}
          </div>
        </>
      ) : (
        <>
          <div className="planner-service-heading">
            <h3>Area routes ({areas.length})</h3>
            <button
              onClick={() => {
                setMessage('')
                setAreaStation('')
                setAreaDraft({ id: crypto.randomUUID(), name: '', stations: [], notes: '' })
              }}
            >
              + Add area
            </button>
          </div>
          <p className="planner-hint">
            Assign stations for travel or connect nearby areas for a direct meetup. Area connections
            work both ways.
          </p>
          {!!usedAreaNames.length && (
            <p className="planner-hint">
              Workbook areas without routes: {usedAreaNames.join(', ')}
            </p>
          )}
          {areaDraft && (
            <form
              ref={areaEditor}
              tabIndex={-1}
              className="planner-service route-editor"
              aria-label="Area editor"
              onSubmit={(event) => {
                event.preventDefault()
                const name = areaDraft.name.trim()
                if (!name) return
                if (
                  areas.some(
                    (area) => area.id !== areaDraft.id && normalized(area.name) === normalized(name)
                  )
                ) {
                  setMessage('An area with this name already exists.')
                  return
                }
                if (
                  (!areaDraft.stations.length && !areaDraft.connectedAreas?.length) ||
                  !areaDraft.stations.every((id) => stationMap.has(id))
                ) {
                  setMessage('Add an available station or a connected area.')
                  return
                }
                saveArea(areaDraft.id, {
                  ...areaDraft,
                  name,
                  zone: areaDraft.zone ?? zoneFor(name)
                })
              }}
            >
              <h4>{areas.some((area) => area.id === areaDraft.id) ? 'Edit area' : 'New area'}</h4>
              <label>
                Area name
                <input
                  required
                  value={areaDraft.name}
                  onChange={(event) => setAreaDraft({ ...areaDraft, name: event.target.value })}
                />
              </label>
              <label>
                Zone
                <select
                  aria-label="Zone"
                  value={areaDraft.zone ?? zoneFor(areaDraft.name) ?? ''}
                  onChange={(e) =>
                    setAreaDraft({ ...areaDraft, zone: (e.target.value as Zone) || undefined })
                  }
                >
                  <option value="">Unassigned</option>
                  {zones.map((zone) => (
                    <option key={zone}>{zone}</option>
                  ))}
                </select>
              </label>
              <div className="route-access-picker">
                {picker('Available station', areaStation, setAreaStation, false)}
                <button
                  type="button"
                  disabled={
                    !stationMap.has(areaStation) || areaDraft.stations.includes(areaStation)
                  }
                  onClick={() => {
                    setAreaDraft({ ...areaDraft, stations: [...areaDraft.stations, areaStation] })
                    setAreaStation('')
                  }}
                >
                  + Add to area
                </button>
              </div>
              <ul className="route-access-list">
                {areaDraft.stations.map((id) => (
                  <li key={id}>
                    {stationLabel(id)}{' '}
                    <button
                      type="button"
                      aria-label={`Remove ${stationLabel(id)} from area`}
                      onClick={() =>
                        setAreaDraft({
                          ...areaDraft,
                          stations: areaDraft.stations.filter((station) => station !== id)
                        })
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <label>
                Connect an area
                <select
                  aria-label="Connect an area"
                  value=""
                  onChange={(e) => {
                    if (e.target.value)
                      setAreaDraft({
                        ...areaDraft,
                        connectedAreas: [...(areaDraft.connectedAreas ?? []), e.target.value]
                      })
                  }}
                >
                  <option value="">Choose an area…</option>
                  {sortedAreas
                    .filter(
                      (a) => a.id !== areaDraft.id && !areaDraft.connectedAreas?.includes(a.id)
                    )
                    .map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                </select>
              </label>
              <ul className="route-access-list">
                {areaDraft.connectedAreas?.map((id) => (
                  <li key={id}>
                    {areas.find((a) => a.id === id)?.name}{' '}
                    <button
                      type="button"
                      onClick={() =>
                        setAreaDraft({
                          ...areaDraft,
                          connectedAreas: areaDraft.connectedAreas?.filter((key) => key !== id)
                        })
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
              <label>
                Area notes
                <textarea
                  value={areaDraft.notes}
                  onChange={(event) => setAreaDraft({ ...areaDraft, notes: event.target.value })}
                />
              </label>
              <div className="planner-toolbar">
                <button type="submit" className="planner-primary">
                  Save area
                </button>
                <button type="button" onClick={() => setAreaDraft(null)}>
                  Cancel
                </button>
              </div>
            </form>
          )}
          {byZone(
            sortedAreas.filter((area) =>
              matches(
                [
                  area.name,
                  area.zone ?? zoneFor(area.name),
                  ...area.stations.map(stationLabel),
                  ...areas.filter((a) => linkedAreas(area, a)).map((a) => a.name)
                ].join(' '),
                query
              )
            ),
            areas,
            (a) => a.name
          ).map(({ zone, items }) => (
            <section key={zone}>
              <h3 className="planner-zone">{zone}</h3>
              <div className="planner-tickets">
                {items.map((area) => (
                  <article
                    className="planner-service"
                    key={area.id}
                    aria-label={`Area ${area.name}`}
                  >
                    <div className="planner-service-heading">
                      <h4>{area.name}</h4>
                      <div className="planner-toolbar">
                        <button
                          aria-label={`Edit area ${area.name}`}
                          onClick={() => {
                            setMessage('')
                            setAreaDraft({
                              ...area,
                              stations: [...area.stations],
                              connectedAreas: sortedAreas
                                .filter((a) => linkedAreas(area, a))
                                .map((a) => a.id)
                            })
                            setAreaStation('')
                            setAreaEditorRequest((request) => request + 1)
                          }}
                        >
                          Edit
                        </button>
                        <button
                          className="planner-delete"
                          aria-label={`Delete area ${area.name}`}
                          onClick={() => saveArea(area.id, null)}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                    <ul>
                      {area.stations.map((id) => (
                        <li key={id}>{stationLabel(id)}</li>
                      ))}
                    </ul>
                    {sortedAreas
                      .filter((a) => linkedAreas(area, a))
                      .map((a) => (
                        <p key={a.id}>Direct meetup · {a.name}</p>
                      ))}
                    {!area.stations.length && !areas.some((a) => linkedAreas(area, a)) && (
                      <p role="status">No stations assigned. Edit this area to add access.</p>
                    )}
                    {area.notes && <p className="planner-hint">{area.notes}</p>}
                  </article>
                ))}
              </div>
            </section>
          ))}
          {!areas.length && (
            <p className="planner-empty">
              No areas yet. Add an area and select its available stations.
            </p>
          )}
        </>
      )}
    </div>
  )
}
