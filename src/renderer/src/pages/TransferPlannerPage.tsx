import VerticalSwitch from '../components/VerticalSwitch'
import { useMemo, useState, type JSX } from 'react'
import { useTransferPlanner, type Schedule } from '../data/transferPlanner'
import { serviceNames, stationGroups } from '../data/transportOptions'
import '../assets/TransferPlannerPage.css'
import TransportSearch from '../components/TransportSearch'
import RoutePlanner from '../components/RoutePlanner'
import TicketGenerator from '../components/TicketGenerator'
import WorkbookFiles from '../components/WorkbookFiles'
import FinalOutput from '../components/FinalOutput'
import GeneralSettings from '../components/GeneralSettings'
import { finalTicketOutput, ticketList } from '../../../shared/ticketOutput'

type Menu = 'workbook' | 'routes' | 'schedules' | 'tickets'
type WorkbookView = 'detailed' | 'full'

const stationNames = stationGroups.flatMap((group) => group.stations)

function TrainingTerminals({
  initial,
  stations
}: {
  initial: string[]
  stations: { id: string; name: string }[]
}): JSX.Element {
  const [ids, setIds] = useState(initial)
  return (
    <div className="planner-training-terminals">
      <strong>Training arrival terminals</strong>
      {ids.map((id, index) => (
        <div key={index}>
          <select
            name="location"
            required
            aria-label={`Training arrival terminal ${index + 1}`}
            value={stations.some((s) => s.id === id) ? id : ''}
            onChange={(e) => setIds(ids.map((value, i) => (i === index ? e.target.value : value)))}
          >
            <option value="">Select a terminal / station</option>
            {stations
              .filter((s) => s.id === id || !ids.includes(s.id))
              .map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
          </select>
          {ids.length > 1 && (
            <button type="button" onClick={() => setIds(ids.filter((_, i) => i !== index))}>
              Remove
            </button>
          )}
        </div>
      ))}
      <button
        type="button"
        disabled={ids.includes('') || ids.length >= stations.length}
        onClick={() => setIds([...ids, ''])}
      >
        Add terminal
      </button>
    </div>
  )
}

function StationOptions(): JSX.Element {
  return (
    <>
      <option value="">Select a terminal / station</option>
      {stationGroups.map((group) => (
        <optgroup key={group.label} label={group.label}>
          {group.stations.map((station) => (
            <option key={station} value={station}>
              {station}
            </option>
          ))}
        </optgroup>
      ))}
    </>
  )
}
const menus: { id: Menu; title: string; description: string }[] = [
  { id: 'workbook', title: 'Missionary workbook', description: 'People, companions, and areas' },
  { id: 'routes', title: 'Route Planner', description: 'Station connections and area access' },
  { id: 'schedules', title: 'Scheduler', description: 'Bus, train, and subway services' },
  { id: 'tickets', title: 'Tickets', description: 'Individual travel plans' }
]

export default function TransferPlannerPage(): JSX.Element {
  const [menu, setMenu] = useState<Menu | null>(null)
  const [settingsError, setSettingsError] = useState('')
  const [workbookView, setWorkbookView] = useState<WorkbookView>(() =>
    localStorage.getItem('transfer-planner:workbook-view') === 'full' ? 'full' : 'detailed'
  )
  const planner = useTransferPlanner()
  const [tab, setTab] = useState('Travel plans')
  const general = planner.generalSettings
  const finalText = useMemo(
    () =>
      finalTicketOutput(
        planner.ticketBatch,
        planner.stations,
        planner.missionaries,
        general.stayingMessage,
        planner.areas,
        general.zoneBy
      ),
    [
      planner.ticketBatch,
      planner.stations,
      planner.missionaries,
      general.stayingMessage,
      planner.areas,
      general.zoneBy
    ]
  )
  const { columns, missionaries, schedules, shared, error, write } = planner
  const title = menus.find((item) => item.id === menu)?.title

  function updateSchedule(schedule: Schedule, patch: Partial<Schedule>): void {
    write('schedule', schedule.id, { ...schedule, ...patch })
  }

  return (
    <div className={`planner-page${menu === null ? ' planner-page--menu' : ''}`}>
      {menu !== null && (
        <nav className="planner-nav" aria-label="Planner navigation">
          <button onClick={() => setMenu(null)}>← Main menu</button>
          {menus.map((item) => (
            <button
              key={item.id}
              aria-current={menu === item.id ? 'page' : undefined}
              onClick={() => setMenu(item.id)}
            >
              {item.title}
            </button>
          ))}
        </nav>
      )}
      <header className="planner-header">
        <p className="eyebrow">SOUTH KOREA · TRANSFERS</p>
        <h1>Transfer Planner</h1>
        <p className="page-description">
          Plan transfers and keep companions together throughout the journey.
        </p>
        <p className="planner-storage">
          {shared ? 'Office shared · Save all to sync' : 'Standalone · Saved on this computer'}
        </p>
      </header>
      {error && <p role="alert">{error}</p>}

      {menu === null ? (
        <nav className="planner-bars" aria-label="Transfer Planner menus">
          {menus.map((item, index) => (
            <button
              key={item.id}
              className={`planner-bar planner-bar--${item.id}`}
              onClick={() => setMenu(item.id)}
            >
              <span className="planner-bar-content">
                <span className="planner-bar-number">0{index + 1}</span>
                <span className="planner-bar-copy">
                  <strong>{item.title}</strong>
                  <span>{item.description}</span>
                </span>
              </span>
              <span className="planner-bar-arrow" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  width="28"
                  height="28"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.6"
                >
                  <path d="M5 19 19 5M5 5h14v14" />
                </svg>
              </span>
            </button>
          ))}
        </nav>
      ) : (
        <>
          <section aria-label={title}>
            <div className="planner-section-heading">
              <h2>{title}</h2>
            </div>

            {menu === 'workbook' && (
              <>
                <div className="planner-toolbar">
                  <button
                    className="planner-primary"
                    onClick={() => {
                      const id = crypto.randomUUID()
                      write('missionary', id, { id, cells: {} })
                    }}
                  >
                    + Add missionary
                  </button>
                  <span>{missionaries.length} missionaries</span>
                </div>
                <WorkbookFiles planner={planner} />
                <div className="planner-workbook-tabs" role="tablist" aria-label="Workbook view">
                  {(['detailed', 'full'] as const).map((view) => (
                    <button
                      key={view}
                      id={`workbook-${view}-tab`}
                      role="tab"
                      aria-selected={workbookView === view}
                      aria-controls="missionary-workbook-panel"
                      tabIndex={workbookView === view ? 0 : -1}
                      onClick={() => {
                        setWorkbookView(view)
                        localStorage.setItem('transfer-planner:workbook-view', view)
                      }}
                      onKeyDown={(e) => {
                        const next =
                          e.key === 'Home'
                            ? 'detailed'
                            : e.key === 'End'
                              ? 'full'
                              : e.key === 'ArrowLeft' || e.key === 'ArrowRight'
                                ? view === 'detailed'
                                  ? 'full'
                                  : 'detailed'
                                : null
                        if (!next) return
                        e.preventDefault()
                        const tab = document.getElementById(`workbook-${next}-tab`)
                        tab?.click()
                        tab?.focus()
                      }}
                    >
                      {view === 'detailed' ? 'Detailed view' : 'Full view'}
                    </button>
                  ))}
                </div>
                <p className="planner-hint">
                  Edit any cell directly. Use Tab to move between cells. Use full workbook names for
                  companions. Use the second companion columns for trios. Default departures:
                  {general.from}–{general.until}, or 06:00–{planner.trainerSettings.arrivalBy}{' '}
                  before training.
                </p>
                <div
                  className={`planner-sheet planner-sheet--${workbookView}`}
                  id="missionary-workbook-panel"
                  tabIndex={0}
                  role="tabpanel"
                  aria-labelledby={`workbook-${workbookView}-tab`}
                >
                  <table>
                    <colgroup>
                      <col className="workbook-number-column" />
                      {columns.map((column) => (
                        <col key={column.id} className={`workbook-column--${column.id}`} />
                      ))}
                      <col className="workbook-actions-column" />
                    </colgroup>
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        {columns.map((column) => (
                          <th scope="col" key={column.id} title={column.label}>
                            {column.label}
                          </th>
                        ))}
                        <th scope="col">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {missionaries.map((missionary, index) => (
                        <tr key={missionary.id}>
                          <th scope="row">{index + 1}</th>
                          {columns.map((column) => (
                            <td key={column.id}>
                              {column.id === 'title' ? (
                                <VerticalSwitch
                                  label={'Elder/Sister, row ' + (index + 1)}
                                  up="Elder"
                                  down="Sister"
                                  checked={missionary.cells.title === 'Sister'}
                                  onChange={(sister) =>
                                    write('missionary', missionary.id, {
                                      ...missionary,
                                      cells: {
                                        ...missionary.cells,
                                        title: sister ? 'Sister' : 'Elder'
                                      }
                                    })
                                  }
                                />
                              ) : column.id === 'currentArea' || column.id === 'newArea' ? (
                                <select
                                  aria-label={`${column.label}, row ${index + 1}`}
                                  title={missionary.cells[column.id] || 'Select an area'}
                                  value={missionary.cells[column.id] ?? ''}
                                  onChange={(e) =>
                                    write('missionary', missionary.id, {
                                      ...missionary,
                                      cells: { ...missionary.cells, [column.id]: e.target.value }
                                    })
                                  }
                                >
                                  <option value="">Select an area</option>
                                  {missionary.cells[column.id] &&
                                    !planner.areas.some(
                                      (area) => area.name === missionary.cells[column.id]
                                    ) && (
                                      <option value={missionary.cells[column.id]} disabled>
                                        {missionary.cells[column.id]} (choose a valid area)
                                      </option>
                                    )}
                                  {[...new Set(planner.areas.map((area) => area.name))]
                                    .sort((a, b) => a.localeCompare(b, 'ko'))
                                    .map((name) => (
                                      <option key={name} value={name}>
                                        {name}
                                      </option>
                                    ))}
                                </select>
                              ) : column.id === 'training' ? (
                                <input
                                  type="checkbox"
                                  aria-label={`Training, row ${index + 1}`}
                                  checked={missionary.cells.training === 'true'}
                                  onChange={(e) =>
                                    write('missionary', missionary.id, {
                                      ...missionary,
                                      cells: {
                                        ...missionary.cells,
                                        training: String(e.target.checked)
                                      }
                                    })
                                  }
                                />
                              ) : column.id === 'preferredDepartureRange' ? (
                                <div className="planner-preferred-range">
                                  {[
                                    [
                                      'preferredDepartureStart',
                                      'From',
                                      missionary.cells.training === 'true' ? '06:00' : general.from
                                    ],
                                    [
                                      'preferredDepartureEnd',
                                      'Until',
                                      missionary.cells.training === 'true'
                                        ? planner.trainerSettings.arrivalBy
                                        : general.until
                                    ]
                                  ].map(([key, label, fallback]) => (
                                    <label key={key}>
                                      {label}
                                      <input
                                        type="time"
                                        aria-label={`${label} departure, row ${index + 1}`}
                                        value={missionary.cells[key] ?? ''}
                                        onChange={(e) =>
                                          write('missionary', missionary.id, {
                                            ...missionary,
                                            cells: { ...missionary.cells, [key]: e.target.value }
                                          })
                                        }
                                      />
                                      <small>Default {fallback}</small>
                                    </label>
                                  ))}
                                </div>
                              ) : (
                                <input
                                  aria-label={`${column.label}, row ${index + 1}`}
                                  title={missionary.cells[column.id] || column.label}
                                  value={missionary.cells[column.id] ?? ''}
                                  onChange={(e) =>
                                    write('missionary', missionary.id, {
                                      ...missionary,
                                      cells: { ...missionary.cells, [column.id]: e.target.value }
                                    })
                                  }
                                />
                              )}
                            </td>
                          ))}
                          <td>
                            <button
                              className="planner-delete"
                              aria-label={`Delete missionary row ${index + 1}`}
                              onClick={() => write('missionary', missionary.id, null)}
                            >
                              Delete
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {!missionaries.length && (
                    <p className="planner-empty">
                      Your workbook is empty. Add a missionary to begin.
                    </p>
                  )}
                </div>
                <details className="planner-general-settings">
                  <summary>General settings</summary>
                  <p className="planner-hint">Saved on this computer only.</p>
                  <GeneralSettings
                    settings={general}
                    save={(value) => write('planner-settings', 'general', value)}
                  />
                </details>
                <details className="planner-trainer-settings">
                  <summary>Trainer settings</summary>
                  <p className="planner-hint">Saved on this computer only.</p>
                  {settingsError && <p role="alert">{settingsError}</p>}
                  <form
                    key={JSON.stringify(planner.trainerSettings)}
                    onSubmit={(e) => {
                      e.preventDefault()
                      const data = new FormData(e.currentTarget)
                      const [location, ...additionalLocations] = data.getAll('location').map(String)
                      const arrivalBy = String(data.get('arrivalBy')),
                        trainingEnds = String(data.get('trainingEnds'))
                      if (arrivalBy >= trainingEnds) {
                        setSettingsError('Training must end after the arrival deadline.')
                        return
                      }
                      if (
                        write('planner-settings', 'trainers', {
                          id: 'trainers',
                          arrivalBy,
                          trainingEnds,
                          location,
                          ...(additionalLocations.length ? { additionalLocations } : {})
                        })
                      )
                        setSettingsError('')
                    }}
                  >
                    <TrainingTerminals
                      stations={planner.stations}
                      initial={[
                        planner.trainerSettings.location,
                        ...(planner.trainerSettings.additionalLocations ?? [])
                      ]}
                    />
                    <label>
                      Arrive by
                      <input
                        type="time"
                        name="arrivalBy"
                        required
                        defaultValue={planner.trainerSettings.arrivalBy}
                      />
                    </label>
                    <label>
                      Training ends
                      <input
                        type="time"
                        name="trainingEnds"
                        required
                        defaultValue={planner.trainerSettings.trainingEnds}
                      />
                    </label>
                    <p className="planner-hint">
                      The planner chooses the fewest legs to training. After training, any selected
                      terminal can be used to arrive sooner. Onward departures start 45 minutes
                      after training ends.
                    </p>
                    <button type="submit">Save trainer settings</button>
                  </form>
                </details>
              </>
            )}

            {menu === 'routes' &&
              (planner.ready ? (
                <RoutePlanner planner={planner} />
              ) : (
                <p>Loading saved route records…</p>
              ))}

            {menu === 'schedules' && (
              <>
                <TransportSearch
                  shared={shared}
                  save={(schedule) => write('schedule', schedule.id, schedule)}
                />
                <h3>Saved schedules</h3>
                <div className="planner-toolbar">
                  <button
                    className="planner-primary"
                    onClick={() => {
                      const id = crypto.randomUUID()
                      write('schedule', id, {
                        id,
                        mode: 'bus',
                        name: '',
                        origin: '',
                        destination: '',
                        notes: '',
                        times: []
                      })
                    }}
                  >
                    + Add service
                  </button>
                  <span>{schedules.length} services</span>
                </div>
                <p className="planner-hint">
                  Keep retrieved routes here or enter a service manually. Saved schedules do not
                  refresh automatically. All times are Korea time.
                </p>
                {!schedules.length && (
                  <p className="planner-empty">
                    No services yet. Add a bus, train, or subway route.
                  </p>
                )}
                <div className="planner-services">
                  {schedules.map((schedule, index) => (
                    <article
                      className="planner-service"
                      key={schedule.id}
                      aria-label={`Service ${index + 1}`}
                    >
                      <div className="planner-service-heading">
                        <h3>Service {index + 1}</h3>
                        <button
                          className="planner-delete"
                          onClick={() => write('schedule', schedule.id, null)}
                        >
                          Delete service
                        </button>
                      </div>
                      <div className="planner-route-fields">
                        <label>
                          Transport
                          <select
                            value={schedule.mode}
                            onChange={(e) =>
                              updateSchedule(schedule, { mode: e.target.value as Schedule['mode'] })
                            }
                          >
                            <option value="bus">Bus</option>
                            <option value="train">Train</option>
                            <option value="subway">Subway</option>
                          </select>
                        </label>
                        <label>
                          Service / route name
                          <select
                            value={schedule.name}
                            onChange={(e) => updateSchedule(schedule, { name: e.target.value })}
                          >
                            <option value="">Select a service</option>
                            {schedule.name && !serviceNames.includes(schedule.name) && (
                              <option value={schedule.name}>{schedule.name}</option>
                            )}
                            {serviceNames.map((name) => (
                              <option key={name} value={name}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Departure terminal / station
                          <select
                            value={schedule.origin}
                            onChange={(e) => updateSchedule(schedule, { origin: e.target.value })}
                          >
                            <StationOptions />
                            {schedule.origin && !stationNames.includes(schedule.origin) && (
                              <option value={schedule.origin}>{schedule.origin}</option>
                            )}
                          </select>
                        </label>
                        <label>
                          Arrival terminal / station
                          <select
                            value={schedule.destination}
                            onChange={(e) =>
                              updateSchedule(schedule, { destination: e.target.value })
                            }
                          >
                            <StationOptions />
                            {schedule.destination &&
                              !stationNames.includes(schedule.destination) && (
                                <option value={schedule.destination}>{schedule.destination}</option>
                              )}
                          </select>
                        </label>
                      </div>
                      <div className="planner-departures">
                        {schedule.times.map((time, timeIndex) => {
                          const updateTime = (patch: Partial<typeof time>): void =>
                            updateSchedule(schedule, {
                              times: schedule.times.map((item) =>
                                item.id === time.id ? { ...item, ...patch } : item
                              )
                            })
                          return (
                            <div className="planner-time" key={time.id}>
                              <label>
                                Departure {timeIndex + 1}
                                <input
                                  type="time"
                                  value={time.departure}
                                  onChange={(e) => updateTime({ departure: e.target.value })}
                                />
                              </label>
                              <label>
                                Arrival {timeIndex + 1}
                                <input
                                  type="time"
                                  value={time.arrival}
                                  onChange={(e) => updateTime({ arrival: e.target.value })}
                                />
                              </label>
                              <label className="planner-checkbox">
                                <input
                                  type="checkbox"
                                  checked={time.nextDay}
                                  onChange={(e) => updateTime({ nextDay: e.target.checked })}
                                />
                                Arrives next day
                              </label>
                              <button
                                aria-label={`Remove departure ${timeIndex + 1}`}
                                onClick={() =>
                                  updateSchedule(schedule, {
                                    times: schedule.times.filter((item) => item.id !== time.id)
                                  })
                                }
                              >
                                Remove time
                              </button>
                            </div>
                          )
                        })}
                        <button
                          onClick={() =>
                            updateSchedule(schedule, {
                              times: [
                                ...schedule.times,
                                {
                                  id: crypto.randomUUID(),
                                  departure: '',
                                  arrival: '',
                                  nextDay: false
                                }
                              ]
                            })
                          }
                        >
                          + Add departure time
                        </button>
                      </div>
                      <label className="planner-notes">
                        Notes
                        <textarea
                          rows={2}
                          value={schedule.notes}
                          onChange={(e) => updateSchedule(schedule, { notes: e.target.value })}
                        />
                      </label>
                    </article>
                  ))}
                </div>
              </>
            )}

            {menu === 'tickets' && (
              <>
                <div className="planner-workbook-tabs" role="tablist" aria-label="Ticket view">
                  {['Travel plans', 'Final Output', 'Ticket text'].map((name) => (
                    <button
                      key={name}
                      role="tab"
                      aria-selected={tab === name}
                      onClick={() => setTab(name)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
                <div hidden={tab !== 'Travel plans'}>
                  <TicketGenerator planner={planner} />
                </div>
                {tab === 'Final Output' && <FinalOutput text={finalText} />}
                {tab === 'Ticket text' && (
                  <FinalOutput
                    label="Ticket text"
                    text={ticketList(planner.ticketBatch, planner.stations)}
                    empty={
                      planner.ticketBatch
                        ? 'No intercity bus or train tickets.'
                        : 'Generate tickets to see ticket text.'
                    }
                  />
                )}
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}
