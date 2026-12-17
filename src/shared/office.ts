import { zones } from './routes.js'
import { validTicketBatch } from './tickets.js'

export type Value = Record<string, unknown>
export interface RecordData {
  id: string
  kind:
    | 'web'
    | 'node'
    | 'roots'
    | 'software'
    | 'tutorial'
    | 'missionary'
    | 'planner-column'
    | 'schedule'
    | 'planner-settings'
    | 'planner-tickets'
    | 'route-station'
    | 'route-connection'
    | 'route-area'
  value: Value | null
  revision: number
}
export interface Change {
  id: string
  kind: RecordData['kind']
  value: Value | null
  base: number
}
export interface Operation {
  officeId?: string
  id: string
  changes: Change[]
  initialize?: boolean
}
export interface Snapshot {
  protocol?: number
  treeContentVersion?: number
  cursor: number
  records: RecordData[]
  officeId: string
}
// Older batches embedded the generating computer's settings in the input key.
// Preserve the generated itinerary while comparing only shared inputs.
export function sharedRecord<T extends RecordData | Change>(record: T): T {
  if (record.kind !== 'planner-tickets' || typeof record.value?.inputKey !== 'string') return record
  const key = record.value.inputKey
  if (!key.includes('"trainerSettings":') && !key.includes('"routing":')) return record
  try {
    const data = JSON.parse(key)
    delete data.trainerSettings
    delete data.routing
    return { ...record, value: { ...record.value, inputKey: JSON.stringify(data) } }
  } catch {
    return record
  }
}
export interface OfficeSettings {
  mode: 'standalone' | 'office'
  address: string
  token: string
  mediaFolder: string
}
export const defaultMediaFolder =
  'C:\\Users\\KoreaSeoulSouthMissi\\OneDrive - Church of Jesus Christ\\Korea Seoul South Mission - 서울 남 선교부 B_Hive\\5 Tech & Social Media Specialist\\Project White Wash Media'
export const object = (v: unknown): v is Value => !!v && typeof v === 'object' && !Array.isArray(v)
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 200000
const required = (v: unknown): boolean => text(v) && !!v.trim()
export const filename = (v: unknown): v is string =>
  typeof v === 'string' &&
  v.length < 240 &&
  // eslint-disable-next-line no-control-regex -- reject unsafe media filenames
  /^[^<>:"/\\|?*\x00-\x1f]+\.(png|jpg|jpeg|gif|webp|bmp|avif|svg|mp4|webm|mov|m4v|ogv)$/i.test(
    v.startsWith('App-content/') ? v.slice('App-content/'.length) : v
  )
export interface FileAttachment {
  name: string
  stored: string
}

export function validFile(v: unknown): v is FileAttachment {
  return (
    object(v) &&
    typeof v.name === 'string' &&
    v.name.length <= 255 &&
    // eslint-disable-next-line no-control-regex -- Only a plain Windows filename may be suggested.
    /^[^<>:"/\\|?*\x00-\x1f]+$/.test(v.name) &&
    !/[. ]$/.test(v.name) &&
    !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(v.name) &&
    typeof v.stored === 'string' &&
    /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}(\.[a-z0-9]{1,24})?$/i.test(v.stored)
  )
}

export type ContentBlock = (
  | { kind: 'text' | 'link' | 'image' | 'video'; value: string }
  | { kind: 'file'; value: FileAttachment }
) & { title?: string }

export function validBlocks(v: unknown): boolean {
  return (
    Array.isArray(v) &&
    v.every(
      (b) =>
        object(b) &&
        (b.title === undefined || text(b.title)) &&
        ((b.kind === 'text' && text(b.value)) ||
          (b.kind === 'link' && website(b.value)) ||
          (b.kind === 'image' &&
            filename(b.value) &&
            /\.(png|jpg|jpeg|gif|webp|bmp|avif|svg)$/i.test(b.value)) ||
          (b.kind === 'video' && filename(b.value) && /\.(mp4|webm|mov|m4v|ogv)$/i.test(b.value)) ||
          (b.kind === 'file' && validFile(b.value)))
    )
  )
}

export function validFiles(v: unknown): boolean {
  return v === undefined || (Array.isArray(v) && v.every(validFile))
}

function attachments(v: Value): boolean {
  return (
    validFiles(v.files) &&
    ['imageFiles', 'videoFiles', 'links'].every(
      (k) =>
        v[k] === undefined ||
        (Array.isArray(v[k]) &&
          v[k].length <= 10 &&
          v[k].every((x) => (k === 'links' ? website(x) : filename(x))))
    ) &&
    (v.videoFile === undefined || filename(v.videoFile))
  )
}
function website(v: unknown): boolean {
  try {
    return typeof v === 'string' && ['https:', 'http:'].includes(new URL(v).protocol)
  } catch {
    return false
  }
}
export function tutorial(v: unknown): boolean {
  return (
    object(v) &&
    required(v.id) &&
    required(v.title) &&
    required(v.category) &&
    text(v.summary) &&
    typeof v.estimatedMinutes === 'number' &&
    Number.isFinite(v.estimatedMinutes) &&
    v.estimatedMinutes >= 0 &&
    attachments(v) &&
    Array.isArray(v.steps) &&
    v.steps.length > 0 &&
    v.steps.every(
      (s) =>
        object(s) &&
        required(s.title) &&
        required(s.body) &&
        attachments(s) &&
        (s.blocks === undefined || validBlocks(s.blocks))
    )
  )
}
export function validValue(kind: RecordData['kind'], v: unknown): boolean {
  if (v === null) return true
  if (!object(v)) return false
  if (kind === 'web') {
    if (v.id !== 'graph' || !Array.isArray(v.nodes) || !Array.isArray(v.links)) return false
    const ids = new Set<string>()
    const vector = (a: unknown): boolean =>
      a === undefined || (Array.isArray(a) && a.length === 3 && a.every(Number.isFinite))
    for (const node of v.nodes) {
      if (
        !object(node) ||
        !text(node.id) ||
        !node.id.trim() ||
        ids.has(node.id) ||
        !required(node.name) ||
        !Number.isFinite(node.importance) ||
        !vector(node.position) ||
        !vector(node.connectionDirection) ||
        (node.color !== undefined && (!text(node.color) || !/^#[a-f0-9]{6}$/i.test(node.color))) ||
        (node.information !== undefined &&
          (!object(node.information) ||
            node.information.format !== 'information' ||
            !text(node.information.title) ||
            !Array.isArray(node.information.blocks) ||
            node.information.blocks.length === 0 ||
            !validBlocks(node.information.blocks)))
      )
        return false
      ids.add(node.id)
    }
    return v.links.every(
      (l) =>
        object(l) &&
        typeof l.source === 'string' &&
        typeof l.target === 'string' &&
        l.source !== l.target &&
        ids.has(l.source) &&
        ids.has(l.target) &&
        (l.decorative === undefined || typeof l.decorative === 'boolean')
    )
  }
  if (kind === 'planner-settings' && v.id === 'general') {
    const modes = v.priority
    return (
      Array.isArray(modes) &&
      modes.length === 3 &&
      ['intercity', 'subway', 'train'].every((mode) => modes.includes(mode)) &&
      (v.zoneBy === undefined || v.zoneBy === 'currentArea' || v.zoneBy === 'newArea') &&
      (v.departureWarnings === undefined || typeof v.departureWarnings === 'boolean') &&
      typeof v.shortest === 'boolean' &&
      required(v.stayingMessage) &&
      [v.from, v.until].every(
        (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
      ) &&
      String(v.from) <= String(v.until)
    )
  }
  if (kind === 'planner-settings')
    return (
      required(v.id) &&
      required(v.location) &&
      (v.additionalLocations === undefined ||
        (Array.isArray(v.additionalLocations) &&
          v.additionalLocations.every(required) &&
          new Set([v.location, ...v.additionalLocations]).size ===
            v.additionalLocations.length + 1)) &&
      [v.arrivalBy, v.trainingEnds].every(
        (t) => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)
      ) &&
      String(v.arrivalBy) < String(v.trainingEnds)
    )
  if (kind === 'planner-tickets') return validTicketBatch(v)
  if (kind === 'route-station')
    return (
      required(v.id) &&
      required(v.name) &&
      ['intercity', 'express', 'train', 'subway'].includes(v.mode as string) &&
      text(v.notes) &&
      (v.inPersonTicket === undefined || typeof v.inPersonTicket === 'boolean') &&
      (v.sourceId === undefined || required(v.sourceId)) &&
      (v.sourceUrl === undefined || website(v.sourceUrl))
    )
  if (kind === 'route-connection')
    return (
      required(v.id) &&
      (v.name === undefined || required(v.name)) &&
      required(v.origin) &&
      required(v.destination) &&
      v.origin !== v.destination &&
      ['intercity', 'express', 'train', 'subway', 'walk', 'other'].includes(v.method as string) &&
      v.bidirectional === true &&
      (v.minutes === null ||
        (typeof v.minutes === 'number' &&
          Number.isInteger(v.minutes) &&
          v.minutes >= 0 &&
          v.minutes <= 10080)) &&
      text(v.notes)
    )
  if (kind === 'route-area')
    return (
      required(v.id) &&
      required(v.name) &&
      text(v.notes) &&
      (v.zone === undefined || zones.some((z) => z === v.zone)) &&
      (v.connectedAreas === undefined ||
        (Array.isArray(v.connectedAreas) &&
          v.connectedAreas.length <= 2000 &&
          v.connectedAreas.every(required) &&
          !v.connectedAreas.includes(v.id) &&
          new Set(v.connectedAreas).size === v.connectedAreas.length)) &&
      Array.isArray(v.stations) &&
      v.stations.length <= 2000 &&
      v.stations.every(required) &&
      new Set(v.stations).size === v.stations.length
    )
  if (kind === 'planner-column') return required(v.id) && required(v.label)
  if (kind === 'missionary')
    return required(v.id) && object(v.cells) && Object.values(v.cells).every(text)
  if (kind === 'schedule')
    return (
      required(v.id) &&
      ['bus', 'train', 'subway'].includes(v.mode as string) &&
      ['name', 'origin', 'destination', 'notes'].every((key) => text(v[key])) &&
      Array.isArray(v.times) &&
      v.times.length <= 1000 &&
      new Set(v.times.map((time) => (object(time) ? time.id : undefined))).size ===
        v.times.length &&
      v.times.every(
        (time) =>
          object(time) &&
          required(time.id) &&
          ['departure', 'arrival'].every(
            (key) =>
              time[key] === '' ||
              (typeof time[key] === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time[key]))
          ) &&
          typeof time.nextDay === 'boolean'
      )
    )
  if (kind === 'roots') return Array.isArray(v.children) && v.children.every(required)
  if (kind === 'software')
    return (
      required(v.id) &&
      required(v.name) &&
      required(v.category) &&
      text(v.description) &&
      website(v.url) &&
      attachments(v)
    )
  if (kind === 'tutorial') return tutorial(v)
  if (
    kind !== 'node' ||
    !required(v.id) ||
    !required(v.label) ||
    !Array.isArray(v.children) ||
    !v.children.every(required)
  )
    return false
  const i = v.information
  return (
    i === undefined ||
    (object(i) &&
      (i.format === 'tutorial'
        ? tutorial(i.tutorial)
        : i.format === 'information'
          ? text(i.title) && Array.isArray(i.blocks) && i.blocks.length > 0 && validBlocks(i.blocks)
          : i.format === 'timeline' &&
            Array.isArray(i.steps) &&
            i.steps.length > 0 &&
            i.steps.every((s) =>
              typeof s === 'string'
                ? required(s)
                : object(s) &&
                  required(s.body) &&
                  attachments(s) &&
                  (s.blocks === undefined || validBlocks(s.blocks))
            )))
  )
}
export function validateGraph(records: RecordData[]): void {
  const nodes = new Map(
    records.filter((r) => r.kind === 'node' && r.value).map((r) => [r.id, r.value!])
  )
  const roots = records.find((r) => r.kind === 'roots' && r.value)?.value?.children as
    string[] | undefined
  const seen = new Set<string>()
  function visit(ids: string[], depth = 0): void {
    if (depth > 100) throw Error('Tree is too deep.')
    for (const id of ids) {
      if (seen.has(id) || !nodes.has(id))
        throw Error(
          'Tree contains a cycle, duplicate, or missing node. Review concurrent moves/deletions.'
        )
      seen.add(id)
      visit(nodes.get(id)!.children as string[], depth + 1)
    }
  }
  visit(roots ?? [])
  if (seen.size !== nodes.size)
    throw Error('Tree contains detached nodes. Refresh and review the move or deletion.')
}
