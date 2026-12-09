import { useState, type JSX } from 'react'
import { useTransferPlanner, type Schedule } from '../data/transferPlanner'
import { serviceNames, stationGroups } from '../data/transportOptions'
import '../assets/TransferPlannerPage.css'
import TransportSearch from '../components/TransportSearch'
import RoutePlanner from '../components/RoutePlanner'

type Menu = 'workbook' | 'routes' | 'schedules' | 'tickets'

const stationNames = stationGroups.flatMap((group) => group.stations)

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
  { id: 'schedules', title: 'Ticket schedules', description: 'Bus, train, and subway services' },
  { id: 'tickets', title: 'Ticket generator', description: 'Individual travel plans' }
]

export default function TransferPlannerPage(): JSX.Element {
  const [menu, setMenu] = useState<Menu | null>(null)
  const [columnName, setColumnName] = useState('')
  const [columnError, setColumnError] = useState('')
  const planner = useTransferPlanner()
  const { columns, missionaries, schedules, shared, error, write } = planner
  const title = menus.find((item) => item.id === menu)?.title

  function updateSchedule(schedule: Schedule, patch: Partial<Schedule>): void {
    write('schedule', schedule.id, { ...schedule, ...patch })
  }

  return (
    <div className={`planner-page${menu === null ? ' planner-page--menu' : ''}`}>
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
          <nav className="planner-nav" aria-label="Planner navigation">
            <button onClick={() => setMenu(null)}>← Planner menu</button>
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
                  <form
                    onSubmit={(event) => {
                      event.preventDefault()
                      const label = columnName.trim()
                      if (!label) {
                        setColumnError('Enter a column name.')
                        return
                      }
                      if (
                        columns.some((column) => column.label.toLowerCase() === label.toLowerCase())
                      ) {
                        setColumnError('A column with that name already exists.')
                        return
                      }
                      const id = crypto.randomUUID()
                      write('planner-column', id, { id, label })
                      setColumnName('')
                      setColumnError('')
                    }}
                  >
                    <input
                      aria-label="New column name"
                      placeholder="New column name"
                      value={columnName}
                      onChange={(e) => setColumnName(e.target.value)}
                    />
                    <button type="submit">+ Add column</button>
                  </form>
                  <span>{missionaries.length} missionaries</span>
                </div>
                {columnError && <p role="alert">{columnError}</p>}
                <p className="planner-hint">
                  Edit any cell directly. Use Tab to move between cells.
                </p>
                <div
                  className="planner-sheet"
                  tabIndex={0}
                  role="region"
                  aria-label="Missionary spreadsheet"
                >
                  <table>
                    <thead>
                      <tr>
                        <th scope="col">#</th>
                        {columns.map((column) => (
                          <th scope="col" key={column.id}>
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
                              <input
                                aria-label={`${column.label}, row ${index + 1}`}
                                value={missionary.cells[column.id] ?? ''}
                                onChange={(e) =>
                                  write('missionary', missionary.id, {
                                    ...missionary,
                                    cells: { ...missionary.cells, [column.id]: e.target.value }
                                  })
                                }
                              />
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
                <p className="planner-hint">
                  This workspace reflects your workbook and schedules. Ticket generation will be
                  added in a future update.
                </p>
                <div className="planner-toolbar">
                  <span>{missionaries.length} missionaries</span>
                  <span>{schedules.length} services</span>
                  <span>
                    {schedules.reduce((total, schedule) => total + schedule.times.length, 0)}{' '}
                    departure times
                  </span>
                  <button disabled>Generate tickets (coming later)</button>
                </div>
                {!missionaries.length && (
                  <p className="planner-empty">
                    Add missionaries in the workbook to see their ticket placeholders here.
                  </p>
                )}
                <div className="planner-tickets">
                  {missionaries.map((missionary, index) => (
                    <article className="planner-ticket" key={missionary.id}>
                      <p className="eyebrow">TRAVEL PLAN · NOT GENERATED</p>
                      <h3>
                        {[missionary.cells.firstName, missionary.cells.lastName]
                          .filter(Boolean)
                          .join(' ') || `Missionary ${index + 1}`}
                      </h3>
                      <dl>
                        <dt>Current area</dt>
                        <dd>{missionary.cells.currentArea || '—'}</dd>
                        <dt>Current companion</dt>
                        <dd>{missionary.cells.currentCompanion || '—'}</dd>
                        <dt>New area</dt>
                        <dd>{missionary.cells.newArea || '—'}</dd>
                        <dt>New companion</dt>
                        <dd>{missionary.cells.newCompanion || '—'}</dd>
                        <dt>Departure terminal / time</dt>
                        <dd>Not planned</dd>
                        <dt>Arrival terminal / time</dt>
                        <dd>Not planned</dd>
                        <dt>Companion waiting on arrival</dt>
                        <dd>Not determined</dd>
                      </dl>
                    </article>
                  ))}
                </div>
              </>
            )}
          </section>
        </>
      )}
    </div>
  )
}
