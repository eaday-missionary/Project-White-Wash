import { linkedAreas } from './routes.js'
import type { AreaRoute, RouteConnection, RouteStation } from './routes'
import type {
  TransportDeparture,
  TransportProvider,
  TransportResult,
  TransportStation
} from './transport'
import { defaultGeneralSettings } from './tickets.js'
import type { TicketBatch, TicketLeg, TicketPerson, TravelTicket, TrainerSettings } from './tickets'

export type TicketInputs = {
  generalSettings?: import('./tickets').GeneralSettings
  trainerSettings?: TrainerSettings
  missionaries: TicketPerson[]
  stations: RouteStation[]
  connections: RouteConnection[]
  areas: AreaRoute[]
}
export type TicketTransport = {
  stations: (provider: TransportProvider) => Promise<TransportStation[]>
  search: (
    provider: TransportProvider,
    origin: string,
    destination: string,
    sources?: { originUrl?: string; destinationUrl?: string }
  ) => Promise<TransportResult>
}
type Edge = RouteConnection & { origin: string; destination: string }
type State = {
  node: string
  legs: TicketLeg[]
  ready: number | null
  training?: TravelTicket['training']
  scheduledArrival: number
  penalty: number
  date: string | null
}
const normalize = (v: string): string => v.normalize('NFC').replace(/\s+/g, '').toLowerCase()
const isTrainee = (name: string): boolean => /^trainee(?:\d+|\[\d+\])$/i.test(name.trim())
const railName = (v: string): string => normalize(v.replace(/\s*\((고속철도|기차|지하철)\)/g, ''))
export const personName = (p: TicketPerson): string =>
  [p.cells.firstName, p.cells.lastName].filter(Boolean).join(' ').trim() || 'Unnamed missionary'
export function timeMinutes(value: string): number | null {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value)
  return m ? Number(m[1]) * 60 + Number(m[2]) : null
}
export function ticketTime(value: number | null): string {
  if (value === null) return 'TBD'
  const day = Math.floor(value / 1440)
  return `${String(Math.floor(value / 60) % 24).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}${day ? ` (+${day} day)` : ''}`
}
function departureWindow(person: TicketPerson, input: TicketInputs): [number, number] | null {
  const trainer = person.cells.training === 'true'
  const from = timeMinutes(
    person.cells.preferredDepartureStart ||
      (trainer ? '06:00' : (input.generalSettings?.from ?? defaultGeneralSettings.from))
  )
  const until = timeMinutes(
    person.cells.preferredDepartureEnd ||
      (trainer
        ? input.trainerSettings?.arrivalBy || '10:00'
        : (input.generalSettings?.until ?? defaultGeneralSettings.until))
  )
  return from === null || until === null || from > until ? null : [from, until]
}
// Only current companions with the same start, destination and training duties travel as a group.
function travelGroups(input: TicketInputs): TicketPerson[][] {
  const names = new Map<string, TicketPerson[]>()
  for (const p of input.missionaries) {
    const key = normalize(personName(p))
    names.set(key, [...(names.get(key) || []), p])
  }
  const companions = (p: TicketPerson): string[] =>
    [p.cells.currentCompanion, p.cells.secondCurrentCompanion]
      .filter(Boolean)
      .flatMap((s) => s.split(/[,;\n/&]+/).map(normalize))
  const seen = new Set<string>(),
    groups: TicketPerson[][] = []
  for (const person of input.missionaries) {
    if (seen.has(person.id)) continue
    const group = [person]
    seen.add(person.id)
    for (let i = 0; i < group.length; i++)
      for (const name of companions(group[i])) {
        const matches = names.get(name) || []
        if (matches.length !== 1) continue
        const p = matches[0]
        if (
          seen.has(p.id) ||
          !companions(p).includes(normalize(personName(group[i]))) ||
          !person.cells.currentArea ||
          !person.cells.newArea ||
          normalize(p.cells.currentArea || '') !== normalize(person.cells.currentArea) ||
          normalize(p.cells.newArea || '') !== normalize(person.cells.newArea) ||
          (p.cells.training === 'true') !== (person.cells.training === 'true')
        )
          continue
        group.push(p)
        seen.add(p.id)
      }
    if (group.length > 1) groups.push(group)
  }
  return groups
}
function sharedWindow(group: TicketPerson[], input: TicketInputs): [number, number] | null {
  const windows = group.map((p) => departureWindow(p, input))
  if (windows.some((w) => !w)) return null
  const from = Math.max(...windows.map((w) => w![0]))
  const until = Math.min(...windows.map((w) => w![1]))
  return from <= until ? [from, until] : null
}
// Local preferences are not part of the office ticket snapshot.
export function localRuleKey(input: TicketInputs): string {
  return JSON.stringify({
    routing:
      input.generalSettings &&
      (input.generalSettings.shortest ||
        input.generalSettings.priority.join() !== defaultGeneralSettings.priority.join() ||
        input.generalSettings.from !== defaultGeneralSettings.from ||
        input.generalSettings.until !== defaultGeneralSettings.until)
        ? [
            input.generalSettings.priority,
            input.generalSettings.shortest,
            input.generalSettings.from,
            input.generalSettings.until
          ]
        : undefined,
    trainerSettings: input.trainerSettings
  })
}
export function ticketInputKey(input: TicketInputs, bufferMinutes: number): string {
  const sorted = <T extends { id: string }>(values: T[]): T[] =>
    [...values].sort((a, b) => a.id.localeCompare(b.id))
  // Store the exact input snapshot, avoiding hash collisions and array-order false positives.
  return JSON.stringify({
    version: 6,
    bufferMinutes,
    missionaries: sorted(input.missionaries).map((p) => ({
      id: p.id,
      cells: Object.fromEntries(
        [
          'firstName',
          'lastName',
          'currentCompanion',
          'secondCurrentCompanion',
          'training',
          'currentArea',
          'newCompanion',
          'secondNewCompanion',
          'newArea',
          'preferredDepartureStart',
          'preferredDepartureEnd'
        ].map((key) => [key, p.cells[key] ?? ''])
      )
    })),
    stations: sorted(input.stations),
    connections: sorted(input.connections),
    areas: sorted(input.areas).map((area) => ({
      ...area,
      zone: undefined,
      connectedAreas: area.connectedAreas?.length ? [...area.connectedAreas].sort() : undefined
    }))
  })
}
function compareTimes(a: State, b: State): number {
  for (let i = 0; i < Math.min(a.legs.length, b.legs.length); i++) {
    const d = (a.legs[i].departure ?? Infinity) - (b.legs[i].departure ?? Infinity)
    if (d && Number.isFinite(d)) return d
  }
  return (a.ready ?? Infinity) - (b.ready ?? Infinity) || 0
}
const untimed = (edge: Edge, stations: Map<string, RouteStation>): boolean =>
  ['subway', 'walk', 'other'].includes(edge.method) ||
  stations.get(edge.origin)?.mode === 'subway' ||
  stations.get(edge.destination)?.mode === 'subway'

/** Pure planning engine. The injected adapter uses the same office/standalone scraper and cache. */
export async function generateTickets(
  input: TicketInputs,
  transport: TicketTransport,
  options: {
    bufferMinutes?: number
    signal?: AbortSignal
    progress?: (message: string) => void
  } = {}
): Promise<TicketBatch> {
  const buffer = options.bufferMinutes ?? 30
  const groups = travelGroups(input)
  if (!Number.isInteger(buffer) || buffer < 0 || buffer > 240)
    throw Error('Invalid connection buffer.')
  const check = (): void => {
    if (options.signal?.aborted) throw Error('Ticket generation cancelled.')
  }
  const stations = new Map(input.stations.map((s) => [s.id, s]))
  const graph = new Map<string, Edge[]>()
  for (const c of input.connections) {
    if (!stations.has(c.origin) || !stations.has(c.destination)) continue
    for (const [origin, destination] of [
      [c.origin, c.destination],
      [c.destination, c.origin]
    ]) {
      const edges = graph.get(origin) ?? []
      edges.push({ ...c, origin, destination })
      graph.set(origin, edges)
    }
  }
  const catalog = new Map<TransportProvider, Promise<TransportStation[]>>()
  const results = new Map<string, Promise<TransportResult>>()
  const failures = new Map<string, string[]>()
  const edgeResults = new Map<string, Promise<TransportResult[]>>()
  const resultProviders = new WeakMap<TransportResult, TransportProvider>()
  const currentFailures = new Set<string>()
  const stationName = (id: string): string => stations.get(id)?.name ?? 'Removed station'
  const catalogs = (provider: TransportProvider): Promise<TransportStation[]> => {
    check()
    if (!catalog.has(provider)) catalog.set(provider, transport.stations(provider))
    return catalog.get(provider)!
  }
  function match(
    station: RouteStation,
    list: TransportStation[],
    mode: TransportProvider
  ): string | null {
    // IDs belong to a specific provider. Never send a train/express ID to the intercity API.
    if (station.mode === mode && list.some((s) => s.id === station.sourceId))
      return station.sourceId!
    const exact = list.filter((s) => normalize(s.name) === normalize(station.name))
    if (exact.length === 1) return exact[0].id
    if (mode === 'train') {
      const names = list.filter((s) => railName(s.name) === railName(station.name))
      if (names.length === 1) return names[0].id
    }
    if (mode === station.mode && station.sourceId && station.sourceUrl) return station.sourceId
    return null
  }
  function published(edge: Edge): Promise<TransportResult[]> {
    const key = `${edge.id}:${edge.origin}:${edge.destination}`
    if (!edgeResults.has(key))
      edgeResults.set(
        key,
        (async () => {
          const found: TransportResult[] = []
          const problems: string[] = []
          const providers: TransportProvider[] =
            edge.method === 'intercity'
              ? ['intercity', 'express']
              : [edge.method as TransportProvider]
          for (const provider of providers) {
            check()
            try {
              const list = await catalogs(provider)
              check()
              const origin = match(stations.get(edge.origin)!, list, provider)
              const destination = match(stations.get(edge.destination)!, list, provider)
              if (!origin || !destination || origin === destination) continue
              const requestKey = `${provider}:${origin}:${destination}`
              if (!results.has(requestKey)) {
                options.progress?.(
                  `Reading ${stationName(edge.origin)} → ${stationName(edge.destination)}`
                )
                results.set(
                  requestKey,
                  transport.search(provider, origin, destination, {
                    originUrl:
                      stations.get(edge.origin)?.mode === provider
                        ? stations.get(edge.origin)?.sourceUrl
                        : undefined,
                    destinationUrl:
                      stations.get(edge.destination)?.mode === provider
                        ? stations.get(edge.destination)?.sourceUrl
                        : undefined
                  })
                )
              }
              const result = await results.get(requestKey)!
              check()
              resultProviders.set(result, provider)
              found.push(result)
            } catch (error) {
              check()
              problems.push((error as Error).message)
            }
          }
          if (!found.length && !problems.length)
            problems.push(
              `Check directory links: ${stationName(edge.origin)} → ${stationName(edge.destination)}.`
            )
          if (problems.length) failures.set(key, problems)
          return found
        })()
      )
    return edgeResults.get(key)!
  }
  const onwardEnd = timeMinutes(input.generalSettings?.until ?? defaultGeneralSettings.until)!
  const priority = input.generalSettings?.priority ?? defaultGeneralSettings.priority
  const shortest = input.generalSettings?.shortest
  const penalty = (e: Edge): number => {
    if (e.method === 'walk' || e.method === 'other') return 0
    const mode = e.method === 'train' ? 'train' : untimed(e, stations) ? 'subway' : 'intercity'
    return [0, 1, 1000][priority.indexOf(mode)]
  }
  // Elapsed time is a lower bound for every continuation, including local
  // prefixes shifted backwards from the first available service.
  const elapsed = (state: State): number =>
    state.ready === null
      ? Infinity
      : state.legs.length
        ? state.ready - (state.legs[0].departure ?? 0)
        : 0
  const durationOrder = (a: State, b: State): number => (shortest ? elapsed(a) - elapsed(b) : 0)

  async function searchRoutes(
    starts: string[],
    ends: string[],
    from: number,
    until: number,
    allowTrain: boolean,
    review: boolean,
    initialTime = 0,
    arrivalLimit = Infinity,
    order: 'default' | 'fewest' | 'arrival' = 'default'
  ): Promise<State[]> {
    const targets = new Set(ends)
    const distance = new Map(ends.map((id) => [id, 0]))
    const breadth = [...ends]
    for (let i = 0; i < breadth.length; i++)
      for (const e of graph.get(breadth[i]) ?? []) {
        if ((!allowTrain && e.method === 'train') || distance.has(e.destination)) continue
        distance.set(e.destination, distance.get(breadth[i])! + 1)
        breadth.push(e.destination)
      }
    const frontier: State[] = starts
      .filter((id) => distance.has(id))
      .map((node) => ({
        node,
        legs: [],
        ready: initialTime,
        scheduledArrival: -Infinity,
        penalty: 0,
        date: null
      }))
    const reached = new Map<string, State[]>()
    const goals: State[] = []
    function add(state: State): void {
      if (state.ready !== null && state.ready > arrivalLimit) return
      const key = `${state.node}:${state.date ?? ''}:${state.ready === null}`
      const prior = reached.get(key) ?? []
      const signature = (s: State): string =>
        JSON.stringify(
          s.legs.map((l) => [
            l.connectionId,
            l.origin,
            l.destination,
            l.departure,
            l.arrival,
            l.service
          ])
        )
      if (prior.some((p) => signature(p) === signature(state))) return
      const dominates = (a: State, b: State): boolean =>
        (order !== 'default' ||
          !shortest ||
          ((a.legs[0].departure ?? 0) >= (b.legs[0].departure ?? 0) && elapsed(a) <= elapsed(b))) &&
        a.legs.length <= b.legs.length &&
        a.penalty <= b.penalty &&
        (a.ready ?? Infinity) <= (b.ready ?? Infinity) &&
        a.scheduledArrival <= b.scheduledArrival &&
        a.legs.every((l) => b.legs.some((other) => other.origin === l.origin))
      if (prior.filter((p) => dominates(p, state)).length >= 3) return
      reached.set(key, [...prior, state])
      frontier.push(state)
    }
    while (frontier.length) {
      check()
      frontier.sort(
        (a, b) =>
          (order === 'arrival'
            ? (a.ready ?? Infinity) - (b.ready ?? Infinity)
            : order === 'fewest'
              ? 0
              : durationOrder(a, b)) ||
          a.legs.length + distance.get(a.node)! - b.legs.length - distance.get(b.node)! ||
          a.penalty - b.penalty ||
          a.legs.length - b.legs.length ||
          compareTimes(a, b) ||
          a.node.localeCompare(b.node, 'ko')
      )
      const state = frontier.shift()!

      if (targets.has(state.node)) {
        // An all-local journey starts at the preferred lower bound. For a journey
        // with a scheduled ride, its initial local legs were anchored backwards
        // from that ride; they may start before the bus/train departure window.
        let goal = state
        if (!state.legs.some((l) => !l.untimed && l.departure !== null) && !initialTime) {
          goal = {
            ...state,
            ready: state.ready === null ? null : state.ready + from,
            legs: state.legs.map((l) => ({
              ...l,
              departure: l.departure === null ? null : l.departure + from,
              arrival: l.arrival === null ? null : l.arrival + from
            }))
          }
        }
        if (goal.ready !== null && goal.ready > arrivalLimit) continue
        goals.push(goal)
        if (goals.length === 3) return goals
        continue
      }
      const outgoing = [...(graph.get(state.node) ?? [])].sort(
        (a, b) =>
          (distance.get(a.destination) ?? Infinity) - (distance.get(b.destination) ?? Infinity) ||
          penalty(a) - penalty(b) ||
          a.destination.localeCompare(b.destination, 'ko')
      )
      for (const edge of outgoing) {
        if (
          (!allowTrain && edge.method === 'train') ||
          !distance.has(edge.destination) ||
          state.legs.some((l) => l.origin === edge.destination)
        )
          continue
        const base: TicketLeg = {
          connectionId: edge.id,
          origin: edge.origin,
          destination: edge.destination,
          method: edge.method,
          departure: null,
          arrival: null,
          untimed: untimed(edge, stations),
          ...(stations.get(edge.origin)?.inPersonTicket ? { inPersonTicket: true } : {}),
          notes: []
        }
        if (base.untimed) {
          if (edge.minutes === null && !review) continue
          base.departure = state.ready
          base.arrival =
            state.ready !== null && edge.minutes !== null ? state.ready + edge.minutes : null
          if (edge.minutes === null)
            base.notes.push(
              'Set a travel duration for this connection in Route Planner. Following connections and meetups cannot be timed yet.'
            )
          else
            base.notes.push(
              `Allow ${edge.minutes} minutes, using the duration saved in Route Planner. Local travel times are planning estimates.`
            )
          add({
            ...state,
            node: edge.destination,
            legs: [...state.legs, base],
            penalty: state.penalty + penalty(edge),
            ready: base.arrival
          })
          continue
        }
        const timetables = await published(edge)
        for (const issue of failures.get(`${edge.id}:${edge.origin}:${edge.destination}`) ?? [])
          currentFailures.add(issue)
        check()
        const earliest = Math.max(
          from,
          state.ready ?? from,
          state.scheduledArrival === -Infinity ? from : state.scheduledArrival + buffer
        )
        type Choice = {
          departure: number
          arrival: number | null
          row: TransportDeparture
          result: TransportResult
        }
        const choices: Choice[] = []
        const duplicates = new Set<string>()
        for (const result of timetables)
          for (const row of result.departures) {
            const departure = timeMinutes(row.departure)
            const clock = row.arrival === null ? null : timeMinutes(row.arrival)
            const arrival = clock === null ? null : clock + 1440 * row.arrivalDayOffset
            if (
              departure === null ||
              departure < earliest ||
              departure > until ||
              (arrival !== null && arrival < departure) ||
              (!review && arrival === null) ||
              (state.date && row.departureDate && state.date !== row.departureDate)
            )
              continue
            const id = JSON.stringify([departure, arrival, row.service, row.departureDate])
            if (duplicates.has(id)) continue
            duplicates.add(id)
            choices.push({ departure, arrival, row, result })
          }
        choices.sort(
          (a, b) => a.departure - b.departure || (a.arrival ?? Infinity) - (b.arrival ?? Infinity)
        )
        for (const choice of choices) {
          const source = { ...choice.result }
          Reflect.deleteProperty(source, 'departures')
          const leg: TicketLeg = {
            ...base,
            notes: [...base.notes],
            source,
            service: choice.row.service,
            method: resultProviders.get(choice.result) ?? base.method,
            fare: choice.row.fare,
            duration: choice.row.duration
          }
          if (state.ready === null) {
            if (!review) continue
            leg.notes.push(
              `Set the previous local travel duration to choose from ${choices.length} departures.`
            )
          } else {
            leg.departure = choice.departure
            leg.arrival = choice.arrival
            if (choice.arrival === null)
              leg.notes.push('Arrival time unavailable. Check later connections.')
          }
          if (choice.row.departureDate)
            leg.notes.push(`Published travel date: ${choice.row.departureDate}.`)
          if (choice.result.warning) leg.notes.push(choice.result.warning)
          const initialLocal =
            state.legs.length > 0 &&
            !initialTime &&
            state.legs.every((l) => l.untimed) &&
            state.ready !== null &&
            leg.departure !== null
          const shift = initialLocal ? choice.departure - state.ready! : 0
          const prefix = initialLocal
            ? state.legs.map((l) => ({
                ...l,
                departure: l.departure === null ? null : l.departure + shift,
                arrival: l.arrival === null ? null : l.arrival + shift
              }))
            : state.legs
          add({
            node: edge.destination,
            legs: [...prefix, leg],
            ready: leg.arrival,
            scheduledArrival: leg.arrival ?? state.scheduledArrival,
            penalty: state.penalty + penalty(edge),
            date: state.date ?? choice.row.departureDate ?? null
          })
          if (state.ready === null) break
        }
      }
    }
    return goals
  }

  const routeCache = new Map<string, Promise<State[]>>()
  function route(...args: Parameters<typeof searchRoutes>): Promise<State[]> {
    const key = JSON.stringify(args)
    if (!routeCache.has(key)) routeCache.set(key, searchRoutes(...args))
    return routeCache.get(key)!.then((states) => structuredClone(states))
  }
  const setting = input.trainerSettings
  const locations = [
    ...new Set([
      setting?.location || input.stations.find((s) => s.name.includes('성남종합버스터미널'))?.id,
      ...(setting?.additionalLocations ?? [])
    ])
  ].filter((id): id is string => !!id && stations.has(id))

  async function trainingPlans(
    starts: string[],
    ends: string[],
    from: number,
    until: number,
    arrivalBy: number,
    trainingEnds: number,
    review: boolean
  ): Promise<State[]> {
    const plans: State[] = []
    const resume = trainingEnds + 45
    let outbound: State[] | undefined
    for (const location of locations) {
      const inbound = await route(
        starts,
        [location],
        from,
        Math.min(until, arrivalBy),
        true,
        false,
        0,
        arrivalBy,
        'fewest'
      )
      if (!inbound.length) continue
      // Training is offsite. All selected stations are available again after the gap.
      outbound ??= await route(
        locations,
        ends,
        resume,
        onwardEnd,
        true,
        review,
        resume,
        Infinity,
        locations.length > 1 ? 'arrival' : 'default'
      )
      if (!outbound.length) break
      for (const before of inbound)
        for (const after of outbound) {
          if (
            before.ready === null ||
            before.ready > arrivalBy ||
            (before.date && after.date && before.date !== after.date)
          )
            continue
          plans.push({
            ...after,
            date: before.date || after.date,
            legs: [...before.legs, ...after.legs],
            penalty: before.penalty + after.penalty,
            training: {
              location,
              arrivalBy,
              ends: trainingEnds,
              afterLeg: before.legs.length,
              departureLocation: after.legs[0]?.origin ?? after.node
            }
          })
        }
    }
    return plans
      .sort(
        (a, b) =>
          a.training!.afterLeg - b.training!.afterLeg ||
          (locations.length > 1 && (a.ready ?? Infinity) - (b.ready ?? Infinity)) ||
          durationOrder(a, b) ||
          a.legs.length - b.legs.length ||
          a.penalty - b.penalty ||
          compareTimes(a, b)
      )
      .slice(0, 3)
  }
  const tickets: TravelTicket[] = []
  const choices: NonNullable<TicketBatch['choices']> = []
  for (const person of input.missionaries) {
    check()
    currentFailures.clear()
    options.progress?.(
      `Planning ${personName(person)} (${tickets.length + 1}/${input.missionaries.length})`
    )
    const t: TravelTicket = {
      id: person.id,
      name: personName(person),
      currentArea: person.cells.currentArea?.trim() ?? '',
      newArea: person.cells.newArea?.trim() ?? '',
      currentCompanions: [],
      newCompanions: [],
      status: 'blocked',
      legs: [],
      presence: [],
      meetups: [],
      instructions: [],
      reunion: [],
      issues: []
    }
    tickets.push(t)
    if (!t.currentArea || !t.newArea) {
      t.issues.push('Enter current and new areas.')
      continue
    }
    const trainer = person.cells.training === 'true'
    if (!trainer && normalize(t.currentArea) === normalize(t.newArea)) {
      t.status = 'staying'
      continue
    }
    const findArea = (name: string): AreaRoute | undefined => {
      const found = input.areas.filter((a) => normalize(a.name) === normalize(name))
      return found.length === 1 ? found[0] : undefined
    }
    const start = findArea(t.currentArea)
    const end = findArea(t.newArea)
    if (!start || !end) {
      t.issues.push('Check area names in Route Planner.')
      continue
    }
    if (!trainer && linkedAreas(start, end)) {
      t.directArea = true
      t.status = 'ready'
      continue
    }
    const starts = start.stations.filter((id) => stations.has(id))
    const ends = end.stations.filter((id) => stations.has(id))
    if (!starts.length || !ends.length) {
      t.issues.push('Assign a terminal to each area in Route Planner.')
      continue
    }
    const ownWindow = departureWindow(person, input)
    if (!ownWindow) {
      t.issues.push('Check the departure time range.')
      continue
    }
    const group = groups.find((g) => g.some((p) => p.id === person.id))
    let [from, until] = (group && sharedWindow(group, input)) || ownWindow
    async function candidates(
      origins: string[],
      destinations: string[],
      lower: number,
      upper: number,
      initial = 0,
      deadline = Infinity
    ): Promise<State[]> {
      const timed = await route(origins, destinations, lower, upper, true, false, initial, deadline)
      return timed.length
        ? timed
        : route(origins, destinations, lower, upper, true, true, initial, deadline)
    }
    let plans: State[] = []
    if (trainer) {
      const deadline = timeMinutes(setting?.arrivalBy || '10:00')
      const trainingEnd = timeMinutes(setting?.trainingEnds || '15:00')
      if (
        !locations.length ||
        deadline === null ||
        trainingEnd === null ||
        deadline >= trainingEnd ||
        trainingEnd + 45 > 1439
      ) {
        t.issues.push('Check trainer location and training times.')
        continue
      }
      for (const review of [false, true]) {
        plans = await trainingPlans(starts, ends, from, until, deadline, trainingEnd, review)
        if (!plans.length && (from !== ownWindow[0] || until !== ownWindow[1]))
          plans = await trainingPlans(
            starts,
            ends,
            ownWindow[0],
            ownWindow[1],
            deadline,
            trainingEnd,
            review
          )
        if (plans.length) break
      }
      t.training = plans[0]?.training
    } else {
      plans = await candidates(starts, ends, from, until)
      if (!plans.length && (from !== ownWindow[0] || until !== ownWindow[1])) {
        ;[from, until] = ownWindow
        plans = await candidates(starts, ends, from, until)
      }
    }
    const planned = plans[0]
    if (!planned) {
      t.issues.push(
        trainer
          ? 'No confirmed route reaches training on time and continues to the new area.'
          : 'No schedule found. Check routes and departure range.'
      )
      t.issues.push(...[...currentFailures].slice(0, 6))
      continue
    }
    if (planned.ready !== null && !trainer) {
      const unresolved = (await route(starts, ends, from, until, true, true))[0]
      if (unresolved && unresolved.ready === null && unresolved.legs.length < planned.legs.length) {
        const missing = unresolved.legs.filter(
          (l) =>
            l.untimed && input.connections.find((c) => c.id === l.connectionId)?.minutes === null
        )
        if (missing.length)
          t.issues.push(
            `Shorter route needs review. Save travel durations: ${missing.map((l) => `${stationName(l.origin)} ↔ ${stationName(l.destination)}`).join(', ')}.`
          )
      }
    }
    t.legs = planned.legs
    if (planned.date) t.travelDate = planned.date
    t.status =
      t.issues.length || t.legs.some((l) => l.departure === null || l.arrival === null)
        ? 'review'
        : 'ready'
    if (!t.legs.length) {
      t.status = 'review'
      t.issues.push('Shared terminal. Confirm local drop-off and pickup.')
    }
    const variants = plans.map((plan) => ({
      ...structuredClone(t),
      legs: plan.legs,
      status:
        t.issues.length || plan.legs.some((l) => l.departure === null || l.arrival === null)
          ? ('review' as const)
          : t.status,
      travelDate: plan.date || undefined,
      training: plan.training
    }))
    choices.push({ missionaryId: t.id, selected: 0, plans: variants })
  }
  for (const t of tickets)
    if (!choices.some((c) => c.missionaryId === t.id))
      choices.push({ missionaryId: t.id, selected: 0, plans: [structuredClone(t)] })
  const batch: TicketBatch = {
    id: 'current',
    inputKey: ticketInputKey(input, buffer),
    generatedAt: new Date().toISOString(),
    bufferMinutes: buffer,
    tickets,
    choices
  }

  const unresolved = matchTerminals(input, choices, groups)
  // Only expand endpoints for linked trips that the saved alternatives cannot solve.
  for (const [c, endsNeeded] of unresolved) {
    const person = input.missionaries.find((p) => p.id === c.missionaryId)!
    const start = input.areas.find((a) => normalize(a.name) === normalize(person.cells.currentArea))
    const end = input.areas.find((a) => normalize(a.name) === normalize(person.cells.newArea))
    const group = groups.find((g) => g.includes(person))
    const window = (group && sharedWindow(group, input)) || departureWindow(person, input)
    if (!start || !end || !window) continue
    const [from, until] = window
    const trainer = c.plans[0].training
    for (const origin of endsNeeded.has(true) ? start.stations : [undefined]) {
      for (const destination of endsNeeded.has(false) ? end.stations : [undefined]) {
        check()
        if (
          c.plans.some(
            (p) =>
              (!origin || p.legs[0]?.origin === origin) &&
              (!destination || finalArrival(p)?.destination === destination)
          )
        )
          continue
        const starts = origin ? [origin] : start.stations
        const ends = destination ? [destination] : end.stations
        let planned: State | undefined,
          training = trainer
        if (trainer) {
          planned = (
            await trainingPlans(starts, ends, from, until, trainer.arrivalBy, trainer.ends, false)
          )[0]
          training = planned?.training
        } else planned = (await route(starts, ends, from, until, true, false))[0]

        if (!planned?.legs.length) continue
        c.plans.push({
          ...structuredClone(c.plans[0]),
          legs: planned.legs,
          travelDate: planned.date || undefined,
          training
        })
      }
    }
  }
  if (unresolved.size) {
    matchTerminals(input, choices, groups)
    for (const c of unresolved.keys()) {
      if (c.selected >= 3) {
        c.plans[2] = c.plans[c.selected]
        c.selected = 2
      }
      c.plans.length = Math.min(3, c.plans.length)
    }
  }
  return selectTicketPlan(input, batch)
}

function companionLookup(input: TicketInputs): (token: string) => string | null | undefined {
  const names = new Map<string, string | null>()
  const partial = new Map<string, string | null>()
  for (const p of input.missionaries) {
    const index = (map: typeof names, value: string): void => {
      const key = normalize(value)
      map.set(key, map.has(key) && map.get(key) !== p.id ? null : p.id)
    }
    index(names, personName(p))
    for (const token of [p.cells.firstName, p.cells.lastName]) if (token) index(partial, token)
  }
  return (key) => (names.has(key) ? names.get(key) : partial.get(key))
}

type PlanChoice = NonNullable<TicketBatch['choices']>[number]
type Duty = { choice: PlanChoice; departure: boolean }
function finalArrival(t: TravelTicket): Pick<TicketLeg, 'destination' | 'arrival'> | undefined {
  const training = t.training
  if (training?.departureLocation && training.afterLeg === t.legs.length)
    return { destination: training.departureLocation, arrival: training.ends + 45 }
  return t.legs.at(-1)
}
const terminal = (plan: TravelTicket, departure: boolean): string | undefined =>
  departure ? plan.legs[0]?.origin : finalArrival(plan)?.destination

// A traveller links the escort at one end to the escort at the other. Solve only
// connected sets of duties together, keeping the selected plan on ties.
function matchTerminals(
  input: TicketInputs,
  choices: PlanChoice[],
  groups: TicketPerson[][],
  pinned?: string
): Map<PlanChoice, Set<boolean>> {
  const byId = new Map(choices.map((c) => [c.missionaryId, c]))
  for (const group of groups) {
    if (!sharedWindow(group, input)) continue
    const leader = byId.get(group.find((p) => p.id === pinned)?.id ?? group[0].id)
    if (leader?.plans[leader.selected].legs.length)
      for (const member of group) byId.set(member.id, leader)
  }
  const lookup = companionLookup(input)
  const escorts = new Map<string, Duty[]>()
  for (const person of input.missionaries) {
    const choice = byId.get(person.id)
    if (!choice?.plans[choice.selected].legs.length) continue
    for (const departure of [true, false]) {
      const fields = departure
        ? ['currentCompanion', 'secondCurrentCompanion']
        : ['newCompanion', 'secondNewCompanion']
      for (const token of fields
        .map((k) => person.cells[k])
        .join(',')
        .split(/[,;\n/&]+/)
        .map(normalize)) {
        if (!token || (!departure && isTrainee(token))) continue
        const id = lookup(token)
        if (!id) continue
        const escort = byId.get(id)?.plans[0]
        if (
          escort?.status !== 'staying' ||
          normalize(escort.currentArea) !==
            normalize(departure ? person.cells.currentArea || '' : person.cells.newArea || '')
        )
          continue
        const duties = escorts.get(id) ?? []
        if (!duties.some((d) => d.choice === choice && d.departure === departure))
          duties.push({ choice, departure })
        escorts.set(id, duties)
      }
    }
  }
  const links = new Map<PlanChoice, Duty[][]>()
  for (const duties of escorts.values())
    if (duties.length > 1)
      for (const { choice } of duties) links.set(choice, [...(links.get(choice) ?? []), duties])
  const unresolved = new Map<PlanChoice, Set<boolean>>()
  for (const first of links.keys()) {
    const component = new Set<Duty[]>()
    const members = new Set([first])
    for (const c of members) {
      for (const duties of links.get(c) ?? []) {
        component.add(duties)
        for (const d of duties) members.add(d.choice)
      }
      links.delete(c)
    }
    if (
      pinned &&
      first.missionaryId !== pinned &&
      ![...members].some((c) => c.missionaryId === pinned)
    )
      continue
    const pending = [...component]
    const conflicts = (): number =>
      pending.filter(
        (ds) =>
          new Set(ds.map((d) => terminal(d.choice.plans[d.choice.selected], d.departure))).size > 1
      ).length
    if (!conflicts()) continue
    const options = new Map<PlanChoice, number[]>()
    for (const c of members) {
      const order = [c.selected]
      if (c.missionaryId !== pinned)
        c.plans.forEach((p, i) => {
          if (
            i !== c.selected &&
            p.legs.length &&
            p.legs.every((l) => l.departure !== null && l.arrival !== null)
          )
            order.push(i)
        })
      options.set(c, order)
    }
    // Restrict each traveller's feasible plans at both ends before committing
    // any selections. Prune branches that cannot improve the current result.
    const weight = members.size + 1
    let best = conflicts() * weight
    let result = new Map<PlanChoice, number>()
    // First try every duty together. Bound work on unusually large, tangled groups.
    let allowTransfers = false
    let budget = 50000
    function search(i: number, cost: number): void {
      if (cost >= best || --budget < 0) return
      if (i === pending.length) {
        best = cost
        result = new Map([...options].map(([c, ids]) => [c, ids[0]]))
        return
      }
      const duties = pending[i]
      const first = duties[0]
      const targets = new Set(
        options.get(first.choice)!.map((j) => terminal(first.choice.plans[j], first.departure))
      )
      for (const target of targets) {
        const restore = new Map<PlanChoice, number[]>()
        let score = cost
        for (const { choice, departure } of duties) {
          const ids = options.get(choice)!
          const matching = ids.filter((j) => terminal(choice.plans[j], departure) === target)
          if (!matching.length) {
            score = Infinity
            break
          }
          if (ids[0] === choice.selected && matching[0] !== choice.selected) score++
          if (!restore.has(choice)) restore.set(choice, ids)
          options.set(choice, matching)
        }
        if (score < best) search(i + 1, score)
        for (const [c, ids] of restore) options.set(c, ids)
      }
      if (allowTransfers) search(i + 1, cost + weight)
    }
    search(0, 0)
    if (best >= weight) {
      allowTransfers = true
      budget = 50000
      search(0, 0)
    }
    for (const [c, index] of result) c.selected = index
    if (conflicts())
      for (const duties of pending)
        for (const { choice, departure } of duties) {
          const ends = unresolved.get(choice) ?? new Set<boolean>()
          ends.add(departure)
          unresolved.set(choice, ends)
        }
  }
  return unresolved
}

export function selectTicketPlan(
  input: TicketInputs,
  saved: TicketBatch,
  missionaryId?: string,
  selected?: number
): TicketBatch {
  const batch = structuredClone(saved)
  const choice = batch.choices?.find((c) => c.missionaryId === missionaryId)
  if (choice && selected !== undefined) {
    if (!Number.isInteger(selected) || !choice.plans[selected]) throw Error('Unknown travel plan.')
    choice.selected = selected
  }
  // Switching one group member's alternative switches everyone travelling with them.
  const groups = travelGroups(input)
  if (choice && batch.choices) matchTerminals(input, batch.choices, groups, missionaryId)
  for (const group of groups) {
    const window = sharedWindow(group, input)
    if (!window) continue
    const leader = batch.choices?.find(
      (c) => c.missionaryId === (group.find((p) => p.id === missionaryId)?.id || group[0].id)
    )
    const plan = leader?.plans[leader.selected]
    if (
      !plan?.legs.length ||
      plan.legs.some(
        (l, i) =>
          !l.untimed &&
          l.departure !== null &&
          (!plan.training || i < plan.training.afterLeg) &&
          (l.departure < window[0] || l.departure > window[1])
      )
    )
      continue
    const signature = (p: TravelTicket): string =>
      JSON.stringify([
        p.travelDate,
        p.training,
        p.legs.map((l) => [
          l.connectionId,
          l.origin,
          l.destination,
          l.method,
          l.departure,
          l.arrival,
          l.service
        ])
      ])
    for (const member of group) {
      const c = batch.choices?.find((c) => c.missionaryId === member.id)
      if (!c || !c.plans[0].legs.length) continue
      let index = c.plans.findIndex((p) => signature(p) === signature(plan))
      if (index < 0) {
        const replacement = {
          ...structuredClone(c.plans[0]),
          legs: structuredClone(plan.legs),
          travelDate: plan.travelDate,
          training: structuredClone(plan.training)
        }
        c.plans = c.plans.slice(0, 2).concat(replacement)
        index = c.plans.length - 1
      }
      c.selected = index
    }
  }
  batch.tickets = batch.tickets.map((t) =>
    structuredClone(
      batch.choices?.find((c) => c.missionaryId === t.id)?.plans[
        batch.choices.find((c) => c.missionaryId === t.id)!.selected
      ] || t
    )
  )
  const graph = new Map<string, Edge[]>()
  for (const c of input.connections)
    for (const [origin, destination] of [
      [c.origin, c.destination],
      [c.destination, c.origin]
    ])
      graph.set(origin, [...(graph.get(origin) || []), { ...c, origin, destination }])
  for (const t of batch.tickets) {
    for (const leg of t.legs) leg.notes = [...new Set(leg.notes)]
    t.presence = []
    t.meetups = []
    t.instructions = []
    t.reunion = []
    for (let i = 0; i < t.legs.length; i++) {
      const leg = t.legs[i]
      const previous = i
        ? t.legs[i - 1].arrival
        : leg.departure === null
          ? null
          : Math.max(0, leg.departure - batch.bufferMinutes)
      // Training is offsite: do not claim presence at the bus terminal during training.
      const start =
        t.training?.afterLeg === i && leg.departure !== null
          ? Math.max(t.training.ends + 45, leg.departure - batch.bufferMinutes)
          : previous
      if (start !== null && leg.departure !== null)
        t.presence.push({
          station: leg.origin,
          start,
          end: leg.departure,
          leg: i,
          reason: i ? 'transfer' : 'dropoff'
        })
    }
    if (t.training && t.training.afterLeg > 0) {
      const inbound = t.legs[t.training.afterLeg - 1]
      if (inbound?.arrival !== null && inbound?.arrival !== undefined)
        t.presence.push({
          station: t.training.location,
          start: inbound.arrival,
          end: inbound.arrival,
          leg: t.training.afterLeg - 1,
          reason: 'transfer'
        })
    }
    const last = finalArrival(t)
    if (last?.arrival !== null && last?.arrival !== undefined)
      t.presence.push({
        station: last.destination,
        start: last.arrival,
        end: last.arrival,
        leg: Math.max(0, t.legs.length - 1),
        reason: 'arrival'
      })
  }
  coordinateCompanions(input, batch.tickets, graph, batch.bufferMinutes)
  return withDepartureWarnings(batch, input.generalSettings?.departureWarnings)
}

export const departureWarning = 'departure time is different from your current companion'

// Use selected legs so saved tickets follow the switch without fetching timetables.
export function withDepartureWarnings(batch: TicketBatch, enabled = true): TicketBatch {
  const byName = new Map<string, TravelTicket | undefined>()
  for (const t of batch.tickets) {
    const key = normalize(t.name)
    byName.set(key, byName.has(key) ? undefined : t)
  }
  const tickets = batch.tickets.map((ticket): TravelTicket => {
    const group = [ticket, ...ticket.currentCompanions.map((name) => byName.get(normalize(name)))]
    const departures = group.map((member) => member?.legs[0]?.departure)
    const warn = enabled && departures.every((time) => time != null) && new Set(departures).size > 1
    if (warn === ticket.issues.includes(departureWarning)) return ticket
    const issues = ticket.issues.filter((issue) => issue !== departureWarning)
    let status = ticket.status
    if (warn) {
      issues.push(departureWarning)
      if (status === 'ready') status = 'review'
    } else if (
      !issues.length &&
      status === 'review' &&
      ticket.legs.length &&
      ticket.legs.every((leg) => leg.departure !== null && leg.arrival !== null)
    ) {
      status = 'ready'
    }
    return { ...ticket, issues, status }
  })
  return { ...batch, tickets }
}

function coordinateCompanions(
  input: TicketInputs,
  tickets: TravelTicket[],
  graph: Map<string, Edge[]>,
  buffer: number
): void {
  input = {
    ...input,
    missionaries: input.missionaries.map((p) => ({
      ...p,
      cells: {
        ...p.cells,
        currentCompanion: [p.cells.currentCompanion, p.cells.secondCurrentCompanion]
          .filter(Boolean)
          .join(', '),
        newCompanion: [p.cells.newCompanion, p.cells.secondNewCompanion].filter(Boolean).join(', ')
      }
    }))
  }
  const byId = new Map(tickets.map((t) => [t.id, t]))
  const names = (id: string): string =>
    input.stations.find((s) => s.id === id)?.name ?? 'Removed station'
  const references = new Map<string, { current: string[]; next: string[] }>()
  const lookup = companionLookup(input)
  function companions(person: TicketPerson, key: 'currentCompanion' | 'newCompanion'): string[] {
    const ticket = byId.get(person.id)!
    const raw = (person.cells[key] ?? '').trim()
    if (!raw) {
      ticket.issues.push(`Enter ${key === 'currentCompanion' ? 'current' : 'new'} companion names.`)
      return []
    }
    const tokens = raw
      .split(/[,;\n/&]+/)
      .map((v) => v.trim())
      .filter(Boolean)
    const ids: string[] = []
    for (const token of tokens) {
      // Trainees are labels in the new companionship, never workbook rows or separate tickets.
      if (key === 'newCompanion' && isTrainee(token)) continue
      const id = lookup(normalize(token))
      if (id && id !== person.id) ids.push(id)
      else ticket.issues.push(`Companion not found: ${token}. Use their full name.`)
    }
    return [...new Set(ids)]
  }
  for (const person of input.missionaries) {
    const current = companions(person, 'currentCompanion')
    const next = companions(person, 'newCompanion')
    references.set(person.id, { current, next })
    const t = byId.get(person.id)!
    const display = (raw: string, ids: string[]): string[] =>
      raw
        .split(/[,;\n/&]+/)
        .map((token) => token.trim())
        .filter(Boolean)
        .map((token) => {
          const match = input.missionaries.find(
            (p) =>
              ids.includes(p.id) &&
              [personName(p), p.cells.firstName, p.cells.lastName].some(
                (name) => name && normalize(name) === normalize(token)
              )
          )
          return match ? personName(match) : token
        })
    t.currentCompanions = display(person.cells.currentCompanion ?? '', current)
    t.newCompanions = display(person.cells.newCompanion ?? '', next)
    if (t.directArea) {
      t.instructions.push(
        'Meet ' + (t.newCompanions.join(' and ') || 'your new companion') + ' in ' + t.newArea + '.'
      )
      continue
    }
    const trainees = t.newCompanions.filter(isTrainee)
    if (trainees.length)
      t.reunion.push(
        person.cells.training === 'true'
          ? `Meet ${trainees.join(' and ')} at missionary training, then travel to ${t.newArea} together.`
          : `${trainees.join(' and ')} will join your companionship after training. Confirm pickup with the trainer.`
      )
    else if (person.cells.training === 'true' && next.length < 2)
      t.issues.push('Enter a numbered trainee as your new companion (for example, Trainee1).')
  }
  const stays = (t: TravelTicket): boolean =>
    !t.training &&
    !!t.currentArea &&
    !!t.newArea &&
    normalize(t.currentArea) === normalize(t.newArea)
  for (const t of tickets) {
    const current = references.get(t.id)!.current
    const raw = input.missionaries.find((p) => p.id === t.id)!.cells.currentCompanion ?? ''
    const complete = current.length === raw.split(/[,;\n/&]+/).filter((v) => v.trim()).length
    if (
      stays(t) &&
      complete &&
      current.length &&
      current.every(
        (id) =>
          stays(byId.get(id)!) &&
          normalize(byId.get(id)!.currentArea) === normalize(t.currentArea) &&
          references.get(id)!.current.includes(t.id)
      )
    ) {
      t.status = 'fighting'
      t.issues = []
    }
  }
  // Stationary missionaries accompany their outgoing companions and collect incoming ones.
  type Appointment = {
    station: string
    start: number
    end: number
    reason: 'dropoff' | 'pickup'
    text: string
    date?: string
  }
  const appointments = new Map<string, Appointment[]>()
  const add = (id: string, appointment: Appointment): void => {
    appointments.set(id, [...(appointments.get(id) ?? []), appointment])
  }
  for (const t of tickets) {
    if (!t.legs.length) continue
    const first = t.legs[0]
    const companions = references.get(t.id)!.current
    t.instructions.push(
      `Travel to ${names(first.origin)} with ${t.currentCompanions.join(' and ') || 'your companion'}.`
    )
    if (!first.untimed && first.departure !== null)
      t.instructions.push(`Arrive by ${ticketTime(Math.max(0, first.departure - buffer))}.`)
    for (const id of companions) {
      const comp = byId.get(id)!
      if (stays(comp) && comp.status !== 'fighting' && first.departure !== null) {
        add(id, {
          station: first.origin,
          start: Math.max(0, first.departure - buffer),
          end: first.departure,
          reason: 'dropoff',
          date: t.travelDate,
          text: `Drop off ${t.name} at ${names(first.origin)}${first.untimed ? '.' : ` by ${ticketTime(Math.max(0, first.departure - buffer))}. Stay until ${ticketTime(first.departure)}.`}`
        })
      } else if (stays(comp) && first.departure === null)
        comp.issues.push(`Drop-off time for ${t.name} at ${names(first.origin)} needs review.`)
    }
  }
  for (const t of tickets) {
    if (t.status === 'fighting') continue
    const next = references.get(t.id)!.next
    const last = finalArrival(t)
    if (!last) continue
    for (const id of next) {
      const comp = byId.get(id)!
      const arrival = finalArrival(comp)
      if (normalize(comp.newArea) !== normalize(t.newArea)) {
        t.reunion.push(
          `${comp.name} has a different new area. Confirm the companionship in the workbook.`
        )
        t.issues.push(`New area differs from ${comp.name}.`)
      } else if (stays(comp) && comp.status !== 'fighting' && last.arrival !== null) {
        add(id, {
          station: last.destination,
          start: last.arrival,
          end: last.arrival,
          reason: 'pickup',
          date: t.travelDate,
          text: `Meet ${t.name} at ${names(last.destination)} at ${ticketTime(last.arrival)}.`
        })
      } else if (comp.directArea) {
        t.reunion.push('Meet ' + comp.name + ' in ' + t.newArea + '.')
      } else if (!arrival || arrival.arrival === null || last.arrival === null) {
        t.reunion.push(`${comp.name}'s arrival/waiting time is not confirmed yet.`)
        t.issues.push(`Reunion time with ${comp.name} needs review.`)
      } else if (t.travelDate && comp.travelDate && t.travelDate !== comp.travelDate) {
        t.reunion.push(
          `${comp.name}'s published train date is ${comp.travelDate}; yours is ${t.travelDate}. A same-day reunion is not confirmed.`
        )
        t.issues.push(`Published travel dates differ from ${comp.name}.`)
      } else if (arrival.destination !== last.destination) {
        t.reunion.push(
          `${comp.name} arrives at ${names(arrival.destination)}, ${ticketTime(arrival.arrival)}. Travel there to meet them; your terminals differ.`
        )
        t.issues.push(`A final local connection to ${comp.name} is not planned.`)
      } else {
        const later = Math.max(arrival.arrival, last.arrival)
        const presence = t.presence.find((p) => p.reason === 'arrival')
        if (presence) presence.end = Math.max(presence.end, later)
        t.reunion.push(
          arrival.arrival <= last.arrival
            ? `${comp.name} ${arrival.arrival < last.arrival ? 'will be waiting' : 'arrives with you'} at ${names(last.destination)}, ${ticketTime(last.arrival)}.`
            : `Wait at ${names(last.destination)} for ${comp.name}, expected at ${ticketTime(arrival.arrival)}.`
        )
      }
    }
  }
  // Only local links with saved durations can prove that a stationary escort can get to a pickup.
  function localMinutes(origin: string, destination: string): number | null {
    const queue = [{ id: origin, minutes: 0 }]
    const visited = new Set<string>()
    while (queue.length) {
      queue.sort((a, b) => a.minutes - b.minutes)
      const current = queue.shift()!
      if (visited.has(current.id)) continue
      if (current.id === destination) return current.minutes
      visited.add(current.id)
      for (const e of graph.get(current.id) ?? [])
        if (['walk', 'subway'].includes(e.method) && e.minutes !== null)
          queue.push({ id: e.destination, minutes: current.minutes + e.minutes })
    }
    return null
  }
  for (const t of tickets) {
    if (!stays(t) || t.status === 'fighting') continue
    const events = (appointments.get(t.id) ?? []).sort((a, b) => a.start - b.start || a.end - b.end)
    const dates = [...new Set(events.flatMap((e) => (e.date ? [e.date] : [])))]
    const sameDate = dates.length <= 1
    if (dates.length === 1) t.travelDate = dates[0]
    if (!sameDate)
      t.issues.push(
        'Companion duties use different published train dates. Same-day drop-off and pickup attendance cannot be confirmed.'
      )
    let previous: Appointment | undefined
    for (const e of events) {
      const transfer = previous ? localMinutes(previous.station, e.station) : 0
      const reachable =
        !previous ||
        (transfer !== null && previous.end + transfer <= e.start) ||
        (previous.station === e.station && e.start <= previous.end)
      const feasible = sameDate && reachable
      if (!feasible) {
        if (!reachable)
          t.issues.push(
            `Cannot confirm ${e.reason === 'pickup' ? 'pickup' : 'drop-off'} at ${names(e.station)} at ${ticketTime(e.start)} after ${names(previous!.station)}. Check overlapping duties and local travel durations.`
          )
      } else {
        t.presence.push({
          station: e.station,
          start: e.start,
          end: e.end,
          leg: 0,
          reason: e.reason
        })
        if (previous && previous.station === e.station) {
          const presence = t.presence.find(
            (p) => p.station === e.station && p.end === previous!.end
          )
          if (presence) presence.end = Math.max(presence.end, e.end)
        }
      }
      if (e.reason === 'dropoff') t.instructions.push(e.text)
      else t.reunion.push(e.text + (feasible ? ' Wait there.' : ' Pickup needs review.'))
      if (feasible && (!previous || e.end > previous.end)) previous = e
    }
    if (new Set(events.map((e) => e.station)).size > 1)
      t.issues.push(
        'Drop-off and pickup are at different terminals. Travel between them to meet your new companion.'
      )
    const local = references
      .get(t.id)!
      .next.map((id) => byId.get(id)!)
      .filter((comp) => comp.directArea && normalize(comp.newArea) === normalize(t.newArea))
    if (local.length)
      t.reunion.push('Meet ' + local.map((c) => c.name).join(' and ') + ' in ' + t.newArea + '.')
    if (!events.length && !local.length)
      t.instructions.push('Stay in your area. Confirm companion pickup and drop-off.')
  }
  // Confirm waiting companions only from their actual planned presence, not merely their home area.
  for (const t of tickets) {
    if (!t.legs.length) continue
    const last = finalArrival(t)!
    for (const id of references.get(t.id)!.next) {
      const comp = byId.get(id)!
      if (
        !stays(comp) ||
        comp.status === 'fighting' ||
        last.arrival === null ||
        normalize(comp.newArea) !== normalize(t.newArea)
      )
        continue
      const waiting =
        comp.presence.some(
          (p) =>
            p.station === last.destination && p.start <= last.arrival! && p.end >= last.arrival!
        ) && !(t.travelDate && comp.travelDate && t.travelDate !== comp.travelDate)
      t.reunion.push(
        waiting
          ? `${comp.name} will be waiting at ${names(last.destination)} at ${ticketTime(last.arrival)}.`
          : `Arrange pickup with ${comp.name} at ${names(last.destination)}, ${ticketTime(last.arrival)}.`
      )
      if (!waiting) t.issues.push(`Pickup by ${comp.name} needs review.`)
    }
  }
  // Match off-vehicle intervals only. An instant arrival may meet a person already waiting.
  for (let i = 0; i < tickets.length; i++)
    for (let j = i + 1; j < tickets.length; j++) {
      const a = tickets[i],
        b = tickets[j]
      if (
        a.status === 'fighting' ||
        b.status === 'fighting' ||
        (a.travelDate && b.travelDate && a.travelDate !== b.travelDate)
      )
        continue
      const seen = new Set<string>()
      for (const pa of a.presence)
        for (const pb of b.presence) {
          if (pa.station !== pb.station) continue
          const start = Math.max(pa.start, pb.start),
            end = Math.min(pa.end, pb.end)
          if (
            end < start ||
            (end === start &&
              pa.end === start &&
              pb.end === start &&
              pa.reason !== 'arrival' &&
              pb.reason !== 'arrival' &&
              pa.reason !== 'pickup' &&
              pb.reason !== 'pickup')
          )
            continue
          const key = `${pa.station}:${start}:${end}:${pa.leg}:${pb.leg}`
          if (seen.has(key)) continue
          seen.add(key)
          a.meetups.push({
            missionaryId: b.id,
            name: b.name,
            station: pa.station,
            start,
            end,
            leg: pa.leg,
            waiting: pb.start < pa.start
          })
          b.meetups.push({
            missionaryId: a.id,
            name: a.name,
            station: pb.station,
            start,
            end,
            leg: pb.leg,
            waiting: pa.start < pb.start
          })
        }
    }
  // Review both current and new trios when only one workbook missionary is training.
  for (const person of input.missionaries) {
    const refs = references.get(person.id)!
    for (const [key, ids] of [
      ['currentCompanion', refs.current],
      ['newCompanion', refs.next]
    ] as const) {
      const labels = (person.cells[key] || '')
        .split(/[,;\n/&]+/)
        .map((name) => normalize(name))
        .filter(Boolean)
      if (new Set([normalize(personName(person)), ...labels]).size !== 3) continue
      const members = input.missionaries.filter((p) => p.id === person.id || ids.includes(p.id))
      if (members.filter((p) => p.cells.training === 'true').length !== 1) continue
      for (const member of members) {
        const ticket = byId.get(member.id)!
        ticket.issues.push('Manual review required: only one missionary in this trio is training.')
        if (['ready', 'staying', 'fighting'].includes(ticket.status)) ticket.status = 'review'
      }
    }
  }
  for (const t of tickets) {
    t.issues = [...new Set(t.issues)]
    if (t.issues.length && t.status === 'ready') t.status = 'review'
    t.meetups.sort(
      (a, b) => a.leg - b.leg || a.start - b.start || a.name.localeCompare(b.name, 'ko')
    )
  }
}
