import { byZone, type AreaRoute, type RouteStation } from './routes.js'
import type { TicketBatch, TicketLeg, TravelTicket, TicketPerson } from './tickets'
import { departureWarning, ticketTime } from './ticketPlanner'

const normalize = (name: string): string => name.normalize('NFC').replace(/\s+/g, '').toLowerCase()
const compare = (a: string, b: string): number => a.localeCompare(b, 'ko')
const methods = {
  intercity: '시외버스',
  express: '고속버스',
  train: '고속철도',
  subway: '지하철',
  walk: 'Walk / local transfer',
  other: 'Local transfer'
}

// Keep each current companionship (including trios) together within its starting area.
function companionOrder(tickets: TravelTicket[]): TravelTicket[] {
  const sorted = [...tickets].sort((a, b) => compare(a.name, b.name) || compare(a.id, b.id))
  const byName = new Map<string, TravelTicket[]>()
  const neighbors = new Map(sorted.map((ticket) => [ticket.id, new Set<string>()]))
  for (const ticket of sorted) {
    const key = normalize(ticket.name)
    byName.set(key, [...(byName.get(key) ?? []), ticket])
  }
  for (const ticket of sorted)
    for (const name of ticket.currentCompanions) {
      const matches = byName.get(normalize(name))
      if (matches?.length !== 1) continue
      neighbors.get(ticket.id)!.add(matches[0].id)
      neighbors.get(matches[0].id)!.add(ticket.id)
    }
  const byId = new Map(sorted.map((ticket) => [ticket.id, ticket]))
  const seen = new Set<string>()
  const ordered: TravelTicket[] = []
  for (const ticket of sorted) {
    if (seen.has(ticket.id)) continue
    const group: TravelTicket[] = []
    const queue = [ticket.id]
    for (let i = 0; i < queue.length; i++) {
      const id = queue[i]
      if (seen.has(id)) continue
      seen.add(id)
      group.push(byId.get(id)!)
      queue.push(...neighbors.get(id)!)
    }
    ordered.push(...group.sort((a, b) => compare(a.name, b.name) || compare(a.id, b.id)))
  }
  return ordered
}

// Coordination text may append review notices; these belong only in the generator.
function travelText(notes: string[]): string[] {
  return [
    ...new Set(
      notes.flatMap((note) => {
        const sentences = note
          .split(/(?<=[.!?])\s+/)
          .filter(
            (sentence) =>
              !/\breview\b|published|timetable|workbook|has a different new area/i.test(sentence)
          )
        const text = sentences.join(' ').trim()
        return text ? [text] : []
      })
    )
  ]
}

export function finalTicketOutput(
  batch: TicketBatch | undefined,
  stations: RouteStation[],
  people: TicketPerson[] = [],
  stayingMessage = '화이팅!',
  routes: AreaRoute[] = [],
  zoneBy: 'currentArea' | 'newArea' = 'currentArea'
): string {
  if (!batch) return ''
  const directory = new Map(stations.map((station) => [station.id, station]))
  const stationName = (id: string): string => directory.get(id)?.name ?? 'Removed station'
  const subway = (leg: TicketLeg): boolean =>
    leg.method === 'subway' ||
    (leg.untimed &&
      [leg.origin, leg.destination].some((id) => directory.get(id)?.mode === 'subway'))
  const rows = new Map(people.map((p) => [p.id, p.cells]))
  const names = new Map<string, string>()
  const displayName = (ticket: TravelTicket): string => {
    const cells = rows.get(ticket.id)
    return cells?.lastName?.trim()
      ? (cells.title === 'Sister' ? 'Sister' : 'Elder') + ' ' + cells.lastName.trim()
      : ticket.name
  }
  for (const ticket of batch.tickets) {
    const name = displayName(ticket)
    names.set(
      ticket.name,
      names.has(ticket.name) && names.get(ticket.name) !== name ? ticket.name : name
    )
  }
  const pattern = [...names.keys()]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length)
    .map((n) => n.replace(/[.*+?^$()|[\]\\]/g, '\\$&'))
    .join('|')
  const references = new RegExp('(?<![\\p{L}\\p{N}])(?:' + pattern + ')(?![\\p{L}\\p{N}])', 'gu')
  const dialogue = (notes: string[]): string[] =>
    travelText(notes).map((line) => line.replace(references, (n) => names.get(n) ?? n))
  function ticketText(ticket: TravelTicket): string {
    const sections = [displayName(ticket)]
    if (ticket.legs.some((leg) => leg.method === 'subway'))
      sections[0] += '\nWARNING! Please make sure your bus card is charged before you travel!'
    if (ticket.status === 'fighting') return [...sections, stayingMessage].join('\n\n')
    sections.push(...dialogue(ticket.instructions))
    function training(index: number): void {
      if (ticket.training?.afterLeg !== index) return
      sections.push(
        [
          'Missionary training',
          `Travel to the 수지 church building before ${ticketTime(ticket.training.arrivalBy + 45)}.`,
          `Training until ${ticketTime(ticket.training.ends)}.`,
          ...(index < ticket.legs.length
            ? [`Go to ${stationName(ticket.legs[index].origin)} for onward travel.`]
            : ticket.training.departureLocation
              ? [`Go to ${stationName(ticket.training.departureLocation)} after training.`]
              : [])
        ].join('\n')
      )
    }
    ticket.legs.forEach((leg, index) => {
      training(index)
      const lines: string[] = []
      if (ticket.legs.length > 1) lines.push(`Leg ${index + 1} · ${methods[leg.method]}`)
      else lines.push(methods[leg.method])
      if (leg.inPersonTicket)
        lines.push(`WARNING! You must purchase tickets in person at ${stationName(leg.origin)}`)
      lines.push(`Departure location: ${stationName(leg.origin)}`)
      if (!subway(leg))
        lines.push(`Departure time: ${ticketTime(leg.departure)}${leg.untimed ? ' (planned)' : ''}`)
      lines.push(`Arrival location: ${stationName(leg.destination)}`)
      if (!subway(leg))
        lines.push(`Arrival time: ${ticketTime(leg.arrival)}${leg.untimed ? ' (planned)' : ''}`)
      sections.push(lines.join('\n'))
    })
    training(ticket.legs.length)
    if (ticket.status === 'blocked' && !ticket.legs.length)
      sections.push('Travel schedule unavailable.')
    sections.push(...dialogue(ticket.reunion))
    // Retain travel instructions from warnings, without copying diagnostic/review messages.
    sections.push(
      ...dialogue(
        ticket.issues.filter(
          (issue) =>
            issue === departureWarning ||
            issue.startsWith('Drop-off and pickup are at different terminals.')
        )
      )
    )
    return sections.join('\n\n')
  }
  return byZone(batch.tickets, routes, (t) => t[zoneBy])
    .map(({ zone, items }) => {
      const areas = new Map<string, { name: string; tickets: TravelTicket[] }>()
      for (const ticket of items) {
        const name = ticket[zoneBy].trim() || 'Unassigned area'
        const key = normalize(name)
        const area = areas.get(key) ?? { name, tickets: [] }
        area.tickets.push(ticket)
        areas.set(key, area)
      }
      return (
        '========== ' +
        zone +
        ' ==========' +
        '\n\n' +
        [...areas.values()]
          .sort((a, b) => compare(a.name, b.name))
          .map(
            (area) =>
              `------------------------- ${area.name} -------------------------\n\n` +
              companionOrder(area.tickets).map(ticketText).join('\n\n---------------\n\n')
          )
          .join('\n\n\n')
      )
    })
    .join('\n\n\n')
}

export function ticketList(batch: TicketBatch | undefined, stations: RouteStation[]): string {
  if (!batch) return ''
  const directory = new Map(stations.map((s) => [s.id, s.name]))
  const groups = new Map<string, { leg: TicketLeg; count: number }>()
  for (const ticket of batch.tickets)
    for (const leg of ticket.legs) {
      if (leg.method !== 'intercity' && leg.method !== 'train') continue
      const key = JSON.stringify([
        leg.method,
        leg.origin,
        leg.departure,
        leg.destination,
        leg.arrival
      ])
      const group = groups.get(key)
      if (group) group.count++
      else groups.set(key, { leg, count: 1 })
    }
  const name = (id: string): string => directory.get(id) ?? 'Removed station'
  return ['intercity', 'train']
    .map((mode) => {
      const lines = [...groups.values()]
        .filter((g) => g.leg.method === mode)
        .sort(
          ({ leg: a }, { leg: b }) =>
            (a.departure ?? Infinity) - (b.departure ?? Infinity) ||
            compare(name(a.origin), name(b.origin)) ||
            compare(name(a.destination), name(b.destination)) ||
            (a.arrival ?? Infinity) - (b.arrival ?? Infinity)
        )
        .map(
          ({ leg, count }) =>
            ticketTime(leg.departure) +
            '  ' +
            name(leg.origin) +
            '  →  ' +
            ticketTime(leg.arrival) +
            '  ' +
            name(leg.destination) +
            (count > 1 ? '  × ' + count : '')
        )
      return lines.length ? [mode === 'train' ? 'Train' : 'Intercity Bus', ...lines].join('\n') : ''
    })
    .filter(Boolean)
    .join('\n\n')
}
