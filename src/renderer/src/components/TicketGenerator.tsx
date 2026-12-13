import { useEffect, useRef, useState, type JSX } from 'react'
import type { useTransferPlanner } from '../data/transferPlanner'
import {
  generateTickets,
  personName,
  selectTicketPlan,
  ticketInputKey,
  localRuleKey,
  ticketTime
} from '../../../shared/ticketPlanner'
import { byZone } from '../../../shared/routes'
import type { TicketMeetup } from '../../../shared/tickets'
import type { TransportResult, TransportStation } from '../../../shared/transport'

const methods = {
  intercity: '시외버스',
  express: '고속버스',
  train: '고속철도',
  subway: '지하철',
  walk: 'Walk / local transfer',
  other: 'Local transfer'
}
async function request<T>(route: 'stations' | 'search', body: unknown): Promise<T> {
  const response = await window.api.office.transport(route, body)
  if (response.status !== 200)
    throw Error(
      (response.body as { message?: string }).message ?? 'Unable to read published schedules.'
    )
  return response.body as T
}

export default function TicketGenerator({
  planner
}: {
  planner: ReturnType<typeof useTransferPlanner>
}): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const operation = useRef<AbortController | null>(null)
  const zoneBy = planner.generalSettings.zoneBy ?? 'currentArea'
  const batch = planner.ticketBatch
  const key = ticketInputKey(planner, 30)
  const ruleStorage =
    'transfer-planner:generated-rules:' + (planner.shared ? 'office' : 'standalone')
  const localRules = localStorage.getItem(ruleStorage)
  const changedRules =
    batch &&
    localRules?.startsWith(batch.generatedAt + '|') &&
    localRules !== batch.generatedAt + '|' + localRuleKey(planner)
  const stale = !!batch && (batch.inputKey !== key || !!changedRules)
  const stationName = (id: string): string =>
    planner.stations.find((s) => s.id === id)?.name ?? 'Removed station'
  useEffect(() => () => operation.current?.abort(), [])

  async function generate(): Promise<void> {
    if (busy) return
    const controller = new AbortController()
    operation.current = controller
    setBusy(true)
    setMessage('Reading workbook and route connections…')
    try {
      const next = await generateTickets(
        planner,
        {
          stations: async (provider) =>
            (await request<{ stations: TransportStation[] }>('stations', { provider })).stations,
          search: (provider, origin, destination, sources) =>
            request<TransportResult>('search', { provider, origin, destination, ...sources })
        },
        { bufferMinutes: 30, signal: controller.signal, progress: setMessage }
      )
      if (!controller.signal.aborted) {
        if (planner.write('planner-tickets', next.id, next)) {
          localStorage.setItem(ruleStorage, next.generatedAt + '|' + localRuleKey(planner))
          setMessage(
            planner.shared
              ? 'Tickets generated. Check Office status for save confirmation.'
              : 'Tickets generated and saved. Review any timing or companionship issues below.'
          )
        } else setMessage('Tickets could not be saved. Check the storage/office error above.')
      }
    } catch (error) {
      if (!controller.signal.aborted) setMessage((error as Error).message)
    } finally {
      if (operation.current === controller) {
        operation.current = null
        setBusy(false)
        if (controller.signal.aborted)
          setMessage('Generation cancelled. Previously saved tickets are unchanged.')
      }
    }
  }
  function meetups(rows: TicketMeetup[], companions: string[]): JSX.Element | null {
    const normalize = (name: string): string =>
      name.normalize('NFC').replace(/\s+/g, '').toLowerCase()
    const excluded = new Set(companions.map(normalize))
    const meetings = rows.filter((meeting) => !excluded.has(normalize(meeting.name)))
    if (!meetings.length) return null
    return (
      <details className="ticket-meetups">
        <summary>missionary meetups</summary>
        <ul>
          {meetings.map((meeting, i) => (
            <li key={i}>
              Meet {meeting.name} at {stationName(meeting.station)}, {ticketTime(meeting.start)}.
            </li>
          ))}
        </ul>
      </details>
    )
  }
  return (
    <div className="ticket-generator">
      <p className="planner-hint">
        Fewest legs first; bus → subway → train. Mixed transport is supported. Allow 30 minutes
        between scheduled rides.
      </p>
      <div className="planner-toolbar">
        <button
          className="planner-primary"
          disabled={busy || !planner.ready || !planner.missionaries.length}
          onClick={() => void generate()}
        >
          {busy ? 'Generating…' : batch ? 'Regenerate tickets' : 'Generate tickets'}
        </button>
        {busy && <button onClick={() => operation.current?.abort()}>Cancel generation</button>}
        <span>{planner.missionaries.length} missionaries</span>
        <span>
          {planner.schedules.length} saved services ·{' '}
          {planner.schedules.reduce((n, s) => n + s.times.length, 0)} departure times
        </span>
      </div>
      <p className="planner-hint">
        {planner.shared
          ? 'Office mode · Published timetable cache and request limits are shared.'
          : 'Standalone mode · Uses this computer’s timetable cache.'}{' '}
        Generated tickets save with your planner records. Published weekday schedules may differ
        from actual daily operations. All times are Korea time.
      </p>
      {message && <p role="status">{message}</p>}
      {stale && (
        <p className="ticket-warning" role="alert">
          {changedRules ? 'Local planning rules have changed.' : 'Workbook or routes have changed.'}{' '}
          These saved tickets are out of date. Regenerate before using them.
        </p>
      )}
      {batch && (
        <p className="planner-hint">
          Generated:{' '}
          {new Date(batch.generatedAt).toLocaleString('en-GB', { timeZone: 'Asia/Seoul' })} KST
        </p>
      )}
      {!planner.missionaries.length && (
        <p className="planner-empty">Add missionaries in the workbook to begin.</p>
      )}
      {!batch &&
        byZone(planner.missionaries, planner.areas, (p) => p.cells[zoneBy] || '').map(
          ({ zone, items }) => (
            <section key={zone}>
              <h2 className="planner-zone">{zone}</h2>
              <div className="planner-tickets">
                {items.map((person) => (
                  <article className="planner-ticket" key={person.id}>
                    <p className="eyebrow">TRAVEL PLAN · NOT GENERATED</p>
                    <h3>{personName(person)}</h3>
                    <p>
                      {person.cells.currentArea || 'Area needed'} →{' '}
                      {person.cells.newArea || 'Area needed'}
                    </p>
                    <p>
                      Current companions:{' '}
                      {[person.cells.currentCompanion, person.cells.secondCurrentCompanion]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </p>
                    <p>
                      New companion(s):{' '}
                      {[person.cells.newCompanion, person.cells.secondNewCompanion]
                        .filter(Boolean)
                        .join(', ') || '—'}
                    </p>
                  </article>
                ))}
              </div>
            </section>
          )
        )}
      {batch &&
        byZone(batch.tickets, planner.areas, (t) => t[zoneBy]).map(({ zone, items }) => (
          <section key={zone}>
            <h2 className="planner-zone">{zone}</h2>
            <div className="planner-tickets">
              {items.map((ticket) => (
                <article className={`planner-ticket ticket--${ticket.status}`} key={ticket.id}>
                  <h3>{ticket.name}</h3>
                  {!ticket.directArea &&
                    !!batch.choices?.find((c) => c.missionaryId === ticket.id)?.plans.length && (
                      <div className="ticket-plan-choice">
                        <label>
                          Travel plan{' '}
                          <select
                            disabled={busy || stale}
                            title={
                              stale
                                ? 'Regenerate tickets to update the available plans.'
                                : undefined
                            }
                            aria-label={`Travel plan for ${ticket.name}`}
                            value={
                              batch.choices.find((c) => c.missionaryId === ticket.id)!.selected
                            }
                            onChange={(e) => {
                              const next = selectTicketPlan(
                                planner,
                                batch,
                                ticket.id,
                                Number(e.target.value)
                              )
                              if (planner.write('planner-tickets', next.id, next))
                                setMessage('Plan changed. All companion and waiting notes updated.')
                            }}
                          >
                            {batch.choices
                              .find((c) => c.missionaryId === ticket.id)!
                              .plans.map((p, i) => (
                                <option key={i} value={i}>
                                  Plan {i + 1} · {p.legs.length} legs
                                  {p.legs[0]?.departure !== null &&
                                  p.legs[0]?.departure !== undefined
                                    ? ` · ${ticketTime(p.legs[0].departure)}`
                                    : ''}
                                </option>
                              ))}
                          </select>
                        </label>
                        {stale && (
                          <p className="planner-hint">
                            Workbook or routes changed.{' '}
                            <button
                              disabled={busy || !planner.ready}
                              onClick={() => void generate()}
                            >
                              Update travel plans
                            </button>
                          </p>
                        )}
                      </div>
                    )}
                  {ticket.directArea ? (
                    <>
                      {ticket.instructions.map((note) => (
                        <p key={note}>{note}</p>
                      ))}
                      {ticket.issues.map((note) => (
                        <p className="ticket-warning" key={note}>
                          {note}
                        </p>
                      ))}
                    </>
                  ) : ticket.status === 'fighting' ? (
                    <p className="ticket-fighting">화이팅!</p>
                  ) : (
                    <>
                      <p className="eyebrow">
                        {ticket.status === 'ready'
                          ? 'TRAVEL PLAN'
                          : ticket.status === 'staying'
                            ? 'STAYING IN AREA'
                            : ticket.status === 'blocked'
                              ? 'ROUTE NOT FOUND'
                              : 'NEEDS REVIEW'}
                      </p>
                      <p>
                        {ticket.currentArea || 'Area needed'} → {ticket.newArea || 'Area needed'}
                      </p>
                      <dl>
                        <dt>Current companion(s)</dt>
                        <dd>{ticket.currentCompanions.join(', ') || '—'}</dd>
                        <dt>New companion(s)</dt>
                        <dd>{ticket.newCompanions.join(', ') || '—'}</dd>
                      </dl>
                      {ticket.instructions.map((note, i) => (
                        <p key={i}>{note}</p>
                      ))}
                      <ol className="ticket-legs">
                        {ticket.legs.map((leg, index) => (
                          <li key={`${leg.connectionId}-${index}`}>
                            {ticket.training?.afterLeg === index && (
                              <div className="ticket-training">
                                <h4>Missionary training</h4>
                                <p>
                                  Travel to the 수지 church building before{' '}
                                  {ticketTime(ticket.training.arrivalBy + 45)}.
                                </p>
                                <p>
                                  Training until {ticketTime(ticket.training.ends)}. Go to{' '}
                                  {stationName(leg.origin)} for onward travel.
                                </p>
                              </div>
                            )}
                            {leg.inPersonTicket && (
                              <p className="ticket-purchase-warning">
                                WARNING! You must purchase tickets in person at{' '}
                                {stationName(leg.origin)}
                              </p>
                            )}
                            <h4>
                              {ticket.legs.length > 1 ? `Leg ${index + 1} · ` : ''}
                              {methods[leg.method]}
                            </h4>
                            <p>
                              {stationName(leg.origin)} → {stationName(leg.destination)}
                            </p>
                            {leg.untimed ? (
                              <p className="planner-hint">
                                {leg.method === 'subway' ||
                                planner.stations.some(
                                  (s) =>
                                    [leg.origin, leg.destination].includes(s.id) &&
                                    s.mode === 'subway'
                                )
                                  ? 'Take the subway.'
                                  : `${ticketTime(leg.departure)} → ${ticketTime(leg.arrival)} (planned local transfer)`}
                              </p>
                            ) : (
                              <p>
                                <strong>Depart {ticketTime(leg.departure)}</strong>
                                <br />
                                Arrive {ticketTime(leg.arrival)}
                              </p>
                            )}
                            {leg.notes.map((note, i) => (
                              <p className="planner-hint" key={i}>
                                {note}
                              </p>
                            ))}
                            {leg.source && (
                              <details className="planner-hint">
                                <summary>Timetable source</summary>
                                <p>
                                  Source:{' '}
                                  <a href={leg.source.sourceUrl} target="_blank" rel="noreferrer">
                                    {leg.source.source}
                                  </a>
                                  <br />
                                  Last updated:{' '}
                                  {leg.source.sourceUpdatedAt
                                    ? new Date(leg.source.sourceUpdatedAt).toLocaleString('en-GB', {
                                        timeZone: 'Asia/Seoul'
                                      })
                                    : 'Not provided'}
                                  <br />
                                  Retrieved:{' '}
                                  {new Date(leg.source.fetchedAt).toLocaleString('en-GB', {
                                    timeZone: 'Asia/Seoul'
                                  })}{' '}
                                  KST
                                </p>
                              </details>
                            )}
                            {meetups(
                              ticket.meetups.filter((m) => m.leg === index),
                              [...ticket.currentCompanions, ...ticket.newCompanions]
                            )}
                          </li>
                        ))}
                      </ol>
                      {ticket.training && ticket.training.afterLeg === ticket.legs.length && (
                        <div className="ticket-training">
                          <h4>Missionary training</h4>
                          <p>
                            Travel to the 수지 church building before{' '}
                            {ticketTime(ticket.training.arrivalBy + 45)}.
                          </p>
                          <p>Training until {ticketTime(ticket.training.ends)}.</p>
                          {ticket.training.departureLocation && (
                            <p>
                              Go to {stationName(ticket.training.departureLocation)} after training.
                            </p>
                          )}
                        </div>
                      )}
                      {!ticket.legs.length &&
                        meetups(ticket.meetups, [
                          ...ticket.currentCompanions,
                          ...ticket.newCompanions
                        ])}
                      {!!ticket.reunion.length && (
                        <div className="ticket-reunion">
                          <h4>Meet your new companion(s)</h4>
                          {ticket.reunion.map((note, i) => (
                            <p key={i}>{note}</p>
                          ))}
                        </div>
                      )}
                      {!!ticket.issues.length && (
                        <div className="ticket-warning">
                          <strong>Needs review</strong>
                          <ul>
                            {ticket.issues.map((issue, i) => (
                              <li key={i}>{issue}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </article>
              ))}
            </div>
          </section>
        ))}
    </div>
  )
}
