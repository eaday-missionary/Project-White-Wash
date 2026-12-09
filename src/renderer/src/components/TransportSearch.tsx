import { useEffect, useId, useRef, useState, type JSX } from 'react'
import type {
  TransportProvider,
  TransportStation,
  TransportResult
} from '../../../shared/transport'
import type { Schedule } from '../data/transferPlanner'
const labels: Record<TransportProvider, string> = {
  intercity: '시외버스',
  express: '고속버스',
  train: '기차',
  subway: '지하철'
}
// Classify by the source directory, not by guessing from the terminal name.
const terminalTypes: Record<TransportProvider, string> = {
  intercity: '시외',
  express: '고속',
  train: '기차',
  subway: '지하철'
}
async function request<T>(route: 'status' | 'stations' | 'search', body?: unknown): Promise<T> {
  const r = await window.api.office.transport(route, body)
  if (r.status !== 200) throw Error((r.body as { message: string }).message)
  return r.body as T
}
export function TerminalPicker({
  label,
  value,
  stations,
  transport,
  disabled,
  change,
  formatStation,
  required = true
}: {
  label: string
  value: string
  stations: TransportStation[]
  transport: TransportProvider
  disabled: boolean
  change: (value: string) => void
  formatStation?: (station: TransportStation) => string
  required?: boolean
}): JSX.Element {
  const id = useId()
  const [open, setOpen] = useState(false)
  const [browse, setBrowse] = useState(true)
  const [active, setActive] = useState(-1)
  const displayName = (station: TransportStation): string =>
    formatStation?.(station) ?? `${station.name}(${terminalTypes[transport]})`
  const selected = stations.find((station) => station.id === value)
  const options = browse
    ? stations
    : stations.filter((station) =>
        displayName(station)
          .normalize('NFC')
          .includes((selected ? selected.name : value).trim().normalize('NFC'))
      )
  useEffect(() => {
    if (open && active >= 0)
      document.getElementById(`${id}-${active}`)?.scrollIntoView({ block: 'nearest' })
  }, [active, open, id])
  const choose = (station: TransportStation): void => {
    change(station.id)
    setOpen(false)
    setActive(-1)
  }
  return (
    <div
      className="planner-terminal-picker"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false)
      }}
    >
      <label htmlFor={id}>{label}</label>
      <div className="planner-terminal-input">
        <input
          id={id}
          aria-label={label}
          role="combobox"
          aria-expanded={open}
          aria-controls={`${id}-options`}
          aria-autocomplete="list"
          aria-activedescendant={open && active >= 0 ? `${id}-${active}` : undefined}
          autoComplete="off"
          placeholder="Select or search terminals / stations"
          required={required}
          disabled={disabled}
          value={selected ? displayName(selected) : value}
          onFocus={() => {
            setOpen(true)
            setBrowse(true)
            setActive(-1)
          }}
          onChange={(e) => {
            const typed = e.target.value
            const displayed = stations.filter((station) => displayName(station) === typed)
            const exact = displayed.length === 1 ? displayed[0] : undefined
            const named = stations.filter((station) => station.name === typed)
            change(exact?.id ?? (named.length === 1 ? named[0].id : typed))
            setBrowse(false)
            setOpen(true)
            setActive(-1)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Escape') {
              setOpen(false)
              return
            }
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault()
              setOpen(true)
              setActive((index) =>
                Math.max(0, Math.min(options.length - 1, index + (e.key === 'ArrowDown' ? 1 : -1)))
              )
            }
            if (e.key === 'Enter' && open && active >= 0 && options[active]) {
              e.preventDefault()
              choose(options[active])
            }
          }}
        />
        <button
          type="button"
          aria-label={`Show ${label} options`}
          aria-expanded={open}
          aria-controls={`${id}-options`}
          disabled={disabled}
          onClick={() => {
            setBrowse(true)
            setActive(-1)
            setOpen(!open)
          }}
        >
          ▾
        </button>
      </div>
      {open && !disabled && (
        <ul
          className="planner-terminal-options"
          id={`${id}-options`}
          role="listbox"
          aria-label={label}
        >
          {options.map((station, index) => (
            <li
              key={station.id}
              id={`${id}-${index}`}
              role="option"
              aria-selected={active === index}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(station)}
            >
              {displayName(station)}
            </li>
          ))}
          {!options.length && <li role="presentation">No matching terminals / stations</li>}
        </ul>
      )}
    </div>
  )
}
export default function TransportSearch({
  shared,
  save
}: {
  shared: boolean
  save: (schedule: Schedule) => void
}): JSX.Element {
  const [provider, setProvider] = useState<TransportProvider>('intercity')
  const [refreshCatalog, setRefreshCatalog] = useState(0)
  const [catalogState, setCatalogState] = useState<{
    key: string
    stations: TransportStation[]
    message: string
  }>()
  const catalogKey = `${shared}-${provider}-${refreshCatalog}`
  const ready = catalogState?.key === catalogKey
  const stations = [...(ready ? catalogState.stations : [])].sort(
    (a, b) => a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id)
  )
  const catalogMessage = ready ? catalogState.message : ''
  const forceCatalog = useRef(false)
  const [origin, setOrigin] = useState('')
  const [destination, setDestination] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<TransportResult>()
  const [message, setMessage] = useState('')
  const [saved, setSaved] = useState(false)
  const rows = result?.departures ?? []
  const reset = (): void => {
    setResult(undefined)
    setMessage('')
    setSaved(false)
  }
  const valid =
    ready &&
    provider !== 'subway' &&
    stations.some((s) => s.id === origin) &&
    stations.some((s) => s.id === destination) &&
    origin !== destination
  useEffect(() => {
    let active = true
    const refresh = forceCatalog.current
    forceCatalog.current = false
    {
      const loading =
        provider === 'subway'
          ? Promise.resolve({
              stations: [] as TransportStation[],
              message: 'Subway schedules are not connected yet.'
            })
          : request<{ stations: TransportStation[] }>('stations', { provider, refresh }).then(
              (data) => ({ ...data, message: '' })
            )
      loading
        .then((data) => {
          if (active) setCatalogState({ ...data, key: catalogKey })
        })
        .catch((error: Error) => {
          if (active) setCatalogState({ key: catalogKey, stations: [], message: error.message })
        })
    }
    return () => {
      active = false
    }
  }, [shared, provider, catalogKey])
  const search = async (refresh = false): Promise<void> => {
    if (!valid || busy) return
    setBusy(true)
    setMessage('')
    setSaved(false)
    try {
      const data = await request<TransportResult>('search', {
        provider,
        origin,
        destination,
        refresh
      })
      setResult(data)
    } catch (error) {
      setMessage(
        (error as Error).message + (result ? ' The previous results are still shown below.' : '')
      )
    } finally {
      setBusy(false)
    }
  }
  return (
    <article className="planner-service planner-search" aria-label="Find route schedules">
      <h3>Find route schedules</h3>
      <p className="planner-hint">
        Choose a transportation method. Type a Korean terminal or station name, or choose a
        suggestion. All times are Korea time.
      </p>
      <p className="planner-hint">
        {shared
          ? 'Office mode · Cache and request limits are shared through the office server.'
          : 'Standalone mode · Cache and request limits are managed on this computer.'}
      </p>
      {catalogMessage && (
        <p className="planner-hint" role="status">
          {catalogMessage}
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault()
          void search()
        }}
      >
        <div className="planner-route-fields">
          <label>
            Transportation
            <select
              aria-label="Transportation"
              value={provider}
              disabled={busy || !ready}
              onChange={(e) => {
                setProvider(e.target.value as TransportProvider)
                setOrigin('')
                setDestination('')
                reset()
              }}
            >
              <option value="intercity">Intercity bus · 시외버스</option>
              <option value="express">Express bus · 고속버스</option>
              <option value="train">Train · 기차</option>
              <option value="subway">Subway · 지하철</option>
            </select>
          </label>
          {[
            { label: 'Departure terminal / station', value: origin, set: setOrigin },
            { label: 'Arrival terminal / station', value: destination, set: setDestination }
          ].map((f) => (
            <TerminalPicker
              key={`${provider}-${f.label}`}
              label={f.label}
              value={f.value}
              stations={stations}
              transport={provider}
              disabled={busy || !ready || !stations.length}
              change={(value) => {
                f.set(value)
                reset()
              }}
            />
          ))}
        </div>
        <div className="planner-search-actions">
          <button className="planner-primary" type="submit" disabled={busy || !valid}>
            {busy || !ready ? 'Loading…' : 'Find departure times'}
          </button>
          <button type="button" disabled={busy || !valid} onClick={() => void search(true)}>
            Refresh from website
          </button>
          <button
            type="button"
            disabled={busy || !ready || provider === 'subway'}
            onClick={() => {
              forceCatalog.current = true
              setRefreshCatalog((n) => n + 1)
              reset()
            }}
          >
            Refresh terminal list
          </button>
        </div>
      </form>
      <p className="planner-hint">
        Current published timetables · Cached for 24 hours. Published weekday schedules may differ
        from actual daily operations; confirm with the terminal or operator before travel.
      </p>
      {message && (
        <p className="planner-hint" role="alert">
          {message}
        </p>
      )}
      {result && (
        <div aria-live="polite">
          <p>
            {rows.length
              ? rows.length + ' departures found'
              : 'No direct timetable was published for this route.'}
          </p>
          <p className="planner-hint">
            {result.origin} → {result.destination}
            <br />
            Source:{' '}
            <a href={result.sourceUrl} target="_blank" rel="noreferrer">
              {result.source}
            </a>
            {' · Last updated: '}
            {result.sourceUpdatedAt
              ? new Date(result.sourceUpdatedAt).toLocaleString('en-GB', {
                  timeZone: 'Asia/Seoul'
                }) + ' KST'
              : 'Not provided'}
            {' · Retrieved: '}
            {new Date(result.fetchedAt).toLocaleString('en-GB', { timeZone: 'Asia/Seoul' })} KST
          </p>
          {result.warning && (
            <p className="planner-hint" role="status">
              {result.warning}
            </p>
          )}
          {!!rows.length && (
            <>
              <div className="planner-sheet">
                <table>
                  <thead>
                    <tr>
                      <th>Transport</th>
                      <th>Service</th>
                      <th>Departure (KST)</th>
                      <th>Arrival (KST)</th>
                      <th>Adult fare</th>
                      <th>Duration</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, i) => (
                      <tr key={i}>
                        <td>{labels[provider]}</td>
                        <td>{r.service}</td>
                        <td>
                          {r.departureDate ? r.departureDate + ' ' : ''}
                          {r.departure}
                        </td>
                        <td>
                          {r.arrivalDate ? r.arrivalDate + ' ' : ''}
                          {r.arrival ?? 'Not provided'}
                          {!r.arrivalDate && r.arrivalDayOffset > 0
                            ? ` (+${r.arrivalDayOffset} day)`
                            : ''}
                        </td>
                        <td>
                          {r.fare === null
                            ? 'Not provided'
                            : r.fare.toLocaleString('ko-KR') + ' 원'}
                        </td>
                        <td>{r.duration ?? 'Not provided'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="planner-hint">
                Saved times are a snapshot of this published timetable. Use Refresh from website to
                bypass the cache.
              </p>
              <button
                disabled={saved || busy}
                onClick={() => {
                  save({
                    id: crypto.randomUUID(),
                    mode: provider === 'train' ? 'train' : 'bus',
                    name: labels[provider],
                    origin: result.origin,
                    destination: result.destination,
                    notes:
                      `${result.source} · ${result.sourceUrl}\nLast updated: ${result.sourceUpdatedAt ?? 'Not provided'} · Retrieved: ${result.fetchedAt}\nTerminal IDs: ${origin} → ${destination}\nPublished schedules may differ from actual daily operations.\n${result.warning ?? ''}\n` +
                      rows
                        .map(
                          (d) =>
                            `${d.service}: ${d.departureDate ?? ''} ${d.departure} → ${d.arrivalDate ?? ''} ${d.arrival ?? 'Arrival not provided'}${d.arrivalDayOffset ? ` (+${d.arrivalDayOffset} day)` : ''} · Fare: ${d.fare ?? 'Not provided'} KRW · Duration: ${d.duration ?? 'Not provided'}`
                        )
                        .join('\n'),
                    times: rows.map((d) => ({
                      id: crypto.randomUUID(),
                      departure: d.departure,
                      arrival: d.arrival ?? '',
                      nextDay: d.arrivalDayOffset > 0
                    }))
                  })
                  setSaved(true)
                }}
              >
                {saved ? 'Added to saved schedules' : 'Add results to saved schedules'}
              </button>
            </>
          )}
        </div>
      )}
    </article>
  )
}
