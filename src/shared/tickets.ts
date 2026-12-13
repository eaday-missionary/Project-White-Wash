import type { RouteConnection } from './routes'
import type { TransportResult } from './transport'

export type TravelMode = 'intercity' | 'subway' | 'train'
export type GeneralSettings = {
  id: 'general'
  stayingMessage: string
  priority: TravelMode[]
  zoneBy?: 'currentArea' | 'newArea'
  departureWarnings?: boolean
  shortest: boolean
  from: string
  until: string
}
export const defaultGeneralSettings: GeneralSettings = {
  id: 'general',
  stayingMessage: '화이팅!',
  priority: ['intercity', 'subway', 'train'],
  zoneBy: 'currentArea',
  departureWarnings: true,
  shortest: false,
  from: '08:30',
  until: '19:00'
}

export type TrainerSettings = {
  id: string
  arrivalBy: string
  trainingEnds: string
  location: string
  additionalLocations?: string[]
}
export const defaultTrainerSettings: TrainerSettings = {
  id: 'trainers',
  arrivalBy: '10:00',
  trainingEnds: '15:00',
  location: ''
}
export type TicketPerson = { id: string; cells: Record<string, string> }
export type TicketLeg = {
  connectionId: string
  origin: string
  destination: string
  method: RouteConnection['method']
  departure: number | null
  arrival: number | null
  // Subway and local-transfer times are planning times, never published departures.
  untimed: boolean
  inPersonTicket?: boolean
  service?: string
  fare?: number | null
  duration?: string | null
  source?: Omit<TransportResult, 'departures'>
  notes: string[]
}
export type TicketPresence = {
  station: string
  start: number
  end: number
  leg: number
  reason: 'dropoff' | 'transfer' | 'arrival' | 'pickup'
}
export type TicketMeetup = {
  missionaryId: string
  name: string
  station: string
  start: number
  end: number
  leg: number
  waiting: boolean
}
export type TravelTicket = {
  id: string
  name: string
  currentArea: string
  newArea: string
  training?: {
    afterLeg: number
    arrivalBy: number
    ends: number
    location: string
    departureLocation?: string
  }
  travelDate?: string
  directArea?: boolean
  currentCompanions: string[]
  newCompanions: string[]
  status: 'ready' | 'review' | 'blocked' | 'staying' | 'fighting'
  legs: TicketLeg[]
  presence: TicketPresence[]
  meetups: TicketMeetup[]
  instructions: string[]
  reunion: string[]
  issues: string[]
}
export type TicketBatch = {
  id: string
  inputKey: string
  generatedAt: string
  bufferMinutes: number
  tickets: TravelTicket[]
  choices?: { missionaryId: string; selected: number; plans: TravelTicket[] }[]
}

// Tickets are shared office records. Validate nested data before accepting an import/commit.
export function validTicketBatch(value: unknown): value is TicketBatch {
  const obj = (v: unknown): v is Record<string, unknown> =>
    !!v && typeof v === 'object' && !Array.isArray(v)
  const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 200000
  const texts = (v: unknown): boolean => Array.isArray(v) && v.every(text)
  const minute = (v: unknown): v is number =>
    typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 20160
  const index = (v: unknown): boolean => Number.isInteger(v) && (v as number) >= 0
  const interval = (v: unknown): boolean =>
    obj(v) &&
    text(v.station) &&
    minute(v.start) &&
    minute(v.end) &&
    v.end >= v.start &&
    index(v.leg)
  const source = (v: unknown): boolean =>
    obj(v) &&
    ['fetchedAt', 'source', 'sourceUrl', 'origin', 'destination'].every((key) => text(v[key])) &&
    (v.sourceUpdatedAt === null || text(v.sourceUpdatedAt)) &&
    /^https:\/\/(transportation|train)\.asamaru\.net\//.test(v.sourceUrl as string)
  return (
    obj(value) &&
    text(value.id) &&
    text(value.inputKey) &&
    text(value.generatedAt) &&
    Number.isFinite(Date.parse(value.generatedAt)) &&
    index(value.bufferMinutes) &&
    (value.bufferMinutes as number) <= 240 &&
    Array.isArray(value.tickets) &&
    value.tickets.length <= 2000 &&
    (value.choices === undefined ||
      (Array.isArray(value.choices) &&
        value.choices.length <= 2000 &&
        value.choices.every(
          (c) =>
            obj(c) &&
            text(c.missionaryId) &&
            Array.isArray(c.plans) &&
            c.plans.length >= 1 &&
            c.plans.length <= 3 &&
            index(c.selected) &&
            (c.selected as number) < c.plans.length &&
            c.plans.every((p) => obj(p) && p.id === c.missionaryId) &&
            validTicketBatch({
              id: 'plans',
              inputKey: '',
              generatedAt: value.generatedAt,
              bufferMinutes: value.bufferMinutes,
              tickets: c.plans
            })
        ))) &&
    value.tickets.every(
      (t) =>
        obj(t) &&
        ['id', 'name', 'currentArea', 'newArea'].every((key) => text(t[key])) &&
        (t.training === undefined ||
          (obj(t.training) &&
            index(t.training.afterLeg) &&
            minute(t.training.arrivalBy) &&
            minute(t.training.ends) &&
            text(t.training.location) &&
            (t.training.departureLocation === undefined || text(t.training.departureLocation)))) &&
        (t.travelDate === undefined || text(t.travelDate)) &&
        ['currentCompanions', 'newCompanions', 'instructions', 'reunion', 'issues'].every((key) =>
          texts(t[key])
        ) &&
        ['ready', 'review', 'blocked', 'staying', 'fighting'].includes(t.status as string) &&
        (t.directArea === undefined || typeof t.directArea === 'boolean') &&
        Array.isArray(t.legs) &&
        t.legs.every(
          (l) =>
            obj(l) &&
            ['connectionId', 'origin', 'destination'].every((key) => text(l[key])) &&
            ['intercity', 'express', 'train', 'subway', 'walk', 'other'].includes(
              l.method as string
            ) &&
            (l.departure === null || minute(l.departure)) &&
            (l.arrival === null || minute(l.arrival)) &&
            typeof l.untimed === 'boolean' &&
            (l.inPersonTicket === undefined || typeof l.inPersonTicket === 'boolean') &&
            texts(l.notes) &&
            (l.service === undefined || text(l.service)) &&
            (l.duration === undefined || l.duration === null || text(l.duration)) &&
            (l.fare === undefined ||
              l.fare === null ||
              (typeof l.fare === 'number' && Number.isFinite(l.fare) && l.fare >= 0)) &&
            (l.source === undefined || source(l.source))
        ) &&
        Array.isArray(t.presence) &&
        t.presence.every(
          (p) =>
            interval(p) && ['dropoff', 'transfer', 'arrival', 'pickup'].includes(p.reason as string)
        ) &&
        Array.isArray(t.meetups) &&
        t.meetups.every(
          (m) =>
            interval(m) && text(m.missionaryId) && text(m.name) && typeof m.waiting === 'boolean'
        )
    )
  )
}
