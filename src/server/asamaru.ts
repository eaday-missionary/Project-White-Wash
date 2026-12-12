import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { load } from 'cheerio/slim'
import robotsParser from 'robots-parser'
import type {
  TransportDeparture,
  TransportProvider,
  TransportResult,
  TransportStation
} from '../shared/transport.js'
import { TransportCache } from './transportCache.js'
import { TransportError } from './transportError.js'

type Mode = Exclude<TransportProvider, 'subway'>
type Station = TransportStation & { url: string; timetableUrl: string }
type Catalog = Record<Mode, Station[]>
type Timetable = {
  updatedAt: string | null
  routes: Record<string, TransportDeparture[]>
  unavailable: Record<string, number>
}
const BUS = 'https://transportation.asamaru.net'
const TRAIN = 'https://train.asamaru.net'
const AGENT = 'WhiteWashTransferPlanner/1.0'
const ROBOT_AGENT = 'WhiteWashTransferPlanner'
const modes: Mode[] = ['intercity', 'express', 'train']
const busPaths = { intercity: '시외버스', express: '고속버스' }
const tidy = (text: string): string => text.replace(/\s+/g, ' ').trim().normalize('NFC')

function sourceUrl(href: string, base: string): URL | null {
  try {
    const url = new URL(href, base)
    if (![BUS, TRAIN].includes(url.origin) || url.username || url.password || url.search)
      return null
    url.hash = ''
    return url
  } catch {
    return null
  }
}
function path(url: string): string[] {
  return decodeURIComponent(new URL(url).pathname).split('/').filter(Boolean)
}
function stationId(mode: Mode, url: string): string {
  return `AS-${mode.slice(0, 1).toUpperCase()}-${createHash('sha256').update(decodeURIComponent(url)).digest('hex').slice(0, 16)}`
}
function busStation(value: unknown, mode: Mode): Station | null {
  if (typeof value !== 'string' || mode === 'train') return null
  const url = sourceUrl(value, BUS)
  if (!url || url.origin !== BUS) return null
  const parts = path(url.href)
  if (parts.length !== 3 || parts[0] !== busPaths[mode] || parts[1] !== '터미널') return null
  const canonical = new URL(`/${parts[0]}/터미널/${encodeURIComponent(parts[2])}/`, BUS)
  return {
    id: stationId(mode, canonical.href),
    name: parts[2],
    url: canonical.href,
    timetableUrl: new URL(`/${parts[0]}/시간표/${encodeURIComponent(parts[2])}/`, BUS).href
  }
}
function directRouteStations(
  value: string
): { mode: 'intercity' | 'express'; origin: Station; destination: Station } | null {
  const url = sourceUrl(value, BUS)
  if (!url || url.origin !== BUS) return null
  const parts = path(url.href)
  const mode = parts[0] === '시외버스' ? 'intercity' : parts[0] === '고속버스' ? 'express' : null
  if (
    !mode ||
    parts.length !== 6 ||
    parts[1] !== '시간표' ||
    parts[3] !== '출발' ||
    parts[5] !== '도착'
  )
    return null
  const terminal = (slug: string): Station =>
    busStation(new URL(`/${parts[0]}/터미널/${encodeURIComponent(slug)}/`, BUS).href, mode)!
  return { mode, origin: terminal(parts[2]), destination: terminal(parts[4]) }
}

// Discover every terminal link in the published directory, retaining same-name stations.
export function parseCatalog(html: string, base: string): Catalog {
  const $ = load(html)
  const catalogs: Catalog = { intercity: [], express: [], train: [] }
  $('a[href]').each((_index, element) => {
    const link = $(element)
    const url = sourceUrl(link.attr('href')!, base)
    if (!url || url.origin !== new URL(base).origin) return
    const parts = path(url.href)
    const mode =
      parts[0] === '시외버스'
        ? 'intercity'
        : parts[0] === '고속버스'
          ? 'express'
          : parts[0] === '열차역'
            ? 'train'
            : null
    if (
      !mode ||
      (mode === 'train' ? parts.length !== 2 : parts.length !== 3 || parts[1] !== '터미널')
    )
      return
    const name = tidy(link.parent().children('span').first().text())
    if (!name)
      throw new TransportError(
        502,
        'The website terminal directory format has changed. No partial list was loaded.'
      )
    const timetableUrl = new URL(
      mode === 'train' ? `/시간표/${parts[1]}/` : `/${parts[0]}/시간표/${parts[2]}/`,
      base
    ).href
    catalogs[mode].push({ id: stationId(mode, url.href), name, url: url.href, timetableUrl })
  })
  for (const mode of modes)
    catalogs[mode] = [...new Map(catalogs[mode].map((s) => [s.id, s])).values()].sort(
      (a, b) => a.name.localeCompare(b.name, 'ko') || a.id.localeCompare(b.id)
    )
  if (
    base.startsWith(BUS)
      ? !catalogs.intercity.length || !catalogs.express.length
      : !catalogs.train.length
  )
    throw new TransportError(
      502,
      'The website terminal directory was not recognized. Try again later.'
    )
  return catalogs
}

function minutes(text: string): number | null {
  const match = /^(\d{1,2}):([0-5]\d)$/.exec(text)
  return match && Number(match[1]) < 48 ? Number(match[1]) * 60 + Number(match[2]) : null
}
function clock(value: number): string {
  return `${String(Math.floor(value / 60) % 24).padStart(2, '0')}:${String(value % 60).padStart(2, '0')}`
}
function validDate(text: string): string | undefined {
  const match = /\b\d{4}-\d{2}-\d{2}\b/.exec(text)?.[0]
  return match &&
    !Number.isNaN(Date.parse(match)) &&
    new Date(match).toISOString().slice(0, 10) === match
    ? match
    : undefined
}

// A bus page contains a table per destination. Train pages also contain multiple dates;
// import only the site's default (first) date for each destination, never mix days.
export function parseTimetable(html: string, mode: Mode, pageUrl: string): Timetable {
  const $ = load(html)
  const updated = $('time.updated[datetime], time[itemprop="dateModified"]')
    .first()
    .attr('datetime')
  const updatedAt =
    updated && Number.isFinite(Date.parse(updated)) ? new Date(updated).toISOString() : null
  const routes: Timetable['routes'] = {}
  const unavailable: Record<string, number> = {}
  const parts = path(pageUrl)
  const originSlug = parts[mode === 'train' ? 1 : 2]
  const direct = mode === 'train' ? null : directRouteStations(pageUrl)
  let recognized = 0
  $('table').each((_index, element) => {
    const table = $(element)
    if (!table.find('th.departure').length || !table.find('th.arrival').length) return
    const box = table.closest(
      direct ? 'main, article, .entry-content' : mode === 'train' ? 'li.cSchedulesBox' : 'li.ft-box'
    )
    if (!box.length)
      throw new TransportError(
        502,
        'The departure timetable layout has changed. No partial schedule was imported.'
      )
    if (
      mode === 'train' &&
      table.closest('.cDateSection')[0] !== box.find('.cDateSection').first()[0]
    )
      return
    let destinationUrl: string | undefined = direct?.destination.url
    if (!direct)
      box.find('a[href]').each((_i, anchor) => {
        const url = sourceUrl($(anchor).attr('href')!, pageUrl)
        if (!url || url.origin !== new URL(pageUrl).origin) return
        const route = path(url.href)
        const expected =
          mode === 'train'
            ? ['시간표', originSlug, '출발']
            : [busPaths[mode], '시간표', originSlug, '출발']
        if (
          route.length !== expected.length + 2 ||
          !expected.every((p, i) => route[i] === p) ||
          route.at(-1) !== '도착'
        )
          return
        const slug = route.at(-2)!
        destinationUrl = new URL(
          mode === 'train' ? `/열차역/${slug}/` : `/${busPaths[mode]}/터미널/${slug}/`,
          pageUrl
        ).href
      })
    if (!destinationUrl)
      throw new TransportError(
        502,
        'A timetable destination could not be identified. No partial schedule was imported.'
      )
    recognized++
    const id = stationId(mode, destinationUrl)
    const departures = routes[id] ?? []
    table.find('tbody tr').each((_i, rowElement) => {
      const row = $(rowElement)
      if (!row.find('td.departure').length) {
        if (row.find('td[colspan]').length && /없|운행하지/.test(row.text())) return
        throw new TransportError(
          502,
          'A timetable row was not recognized. No partial schedule was imported.'
        )
      }
      const departureCell = row.find('td.departure')
      const arrivalCell = row.find('td.arrival')
      const textOnly = (cell: ReturnType<typeof $>): string =>
        tidy(cell.clone().children().remove().end().text())
      const depText = textOnly(departureCell)
      if (/^[-–—:]+$/.test(depText)) {
        unavailable[id] = (unavailable[id] ?? 0) + 1
        return
      }
      const dep = minutes(depText)
      const arrText = textOnly(arrivalCell)
      const arr = minutes(arrText)
      const service = tidy(row.find(mode === 'train' ? 'td.train' : 'td.grade').text())
      if (
        dep === null ||
        dep >= 1440 ||
        (arrText && arr === null && !/^[-–—:]+$/.test(arrText)) ||
        !service
      )
        throw new TransportError(
          502,
          'A published timetable time or service could not be read. No partial schedule was imported.'
        )
      const departureDate = validDate(departureCell.find('span').first().text())
      const arrivalDate = validDate(arrivalCell.find('span').first().text())
      let arrivalDayOffset =
        arr !== null && (arr >= 1440 || arr < dep) ? Math.max(1, Math.floor(arr / 1440)) : 0
      if (departureDate && arrivalDate) {
        arrivalDayOffset = Math.round(
          (Date.parse(arrivalDate) - Date.parse(departureDate)) / 86400000
        )
        if (arrivalDayOffset < 0 || arrivalDayOffset > 2)
          throw new TransportError(502, 'The website returned inconsistent timetable dates.')
      }
      const fareText = textOnly(row.find('td.fare'))
      const fareMatch = fareText.match(/\d[\d,]*/)
      const durationText = tidy(row.find('td.duration').text())
      departures.push({
        service,
        departure: clock(dep),
        arrival: arr === null ? null : clock(arr),
        arrivalDayOffset,
        ...(departureDate ? { departureDate } : {}),
        ...(arrivalDate ? { arrivalDate } : {}),
        fare: fareMatch ? Number(fareMatch[0].replaceAll(',', '')) : null,
        duration: minutes(durationText) !== null ? durationText : null
      })
    })
    // Preserve simultaneous services with different classes, fares, arrivals or train numbers.
    routes[id] = [...new Map(departures.map((d) => [JSON.stringify(d), d])).values()].sort(
      (a, b) => a.departure.localeCompare(b.departure) || a.service.localeCompare(b.service, 'ko')
    )
  })
  if (
    !recognized &&
    !(
      mode !== 'train' &&
      !direct &&
      !$('table').length &&
      $('h1').text().includes(originSlug) &&
      $('h1').text().includes('시간표')
    ) &&
    !/운행(?:정보|노선|시간표).{0,30}없|운행하지 않습니다/.test(
      tidy($('main, article, .entry-content').text())
    )
  )
    throw new TransportError(
      502,
      'The website timetable format was not recognized. Try again later.'
    )
  return { updatedAt, routes, unavailable }
}

export class AsamaruTransport {
  private cache: TransportCache
  private queue: Promise<unknown> = Promise.resolve()
  private queued = 0
  private nextRequest = 0
  private interval = 2000
  private cooldown = 0
  private discovered?: Promise<Station[]>
  private discoveryWrite: Promise<void> = Promise.resolve()

  constructor(
    private directory: string,
    private fetcher: typeof fetch = fetch
  ) {
    this.cache = new TransportCache(directory)
  }
  private discoveredStations(): Promise<Station[]> {
    this.discovered ??= readFile(join(this.directory, 'discovered-bus-stations.json'), 'utf8')
      .then((text) => {
        const values: unknown = JSON.parse(text)
        if (!Array.isArray(values)) return []
        return values.flatMap((value) => {
          const station = busStation(value?.url, 'intercity') || busStation(value?.url, 'express')
          return station && station.id === value.id ? [station] : []
        })
      })
      .catch(() => [])
    return this.discovered
  }
  // Retain verified published endpoints even when the website omits them from its home directory.
  private async rememberStations(stations: Station[]): Promise<void> {
    const save = this.discoveryWrite.then(async () => {
      const before = await this.discoveredStations()
      const next = [...new Map([...before, ...stations].map((s) => [s.id, s])).values()]
      if (next.length === before.length) return
      await mkdir(this.directory, { recursive: true })
      const file = join(this.directory, 'discovered-bus-stations.json')
      await writeFile(file + '.tmp', JSON.stringify(next), 'utf8')
      await rename(file + '.tmp', file)
      this.discovered = Promise.resolve(next)
    })
    this.discoveryWrite = save.catch(() => {})
    return save
  }
  async discoverRoute(value: string, refresh = false): Promise<TransportStation[]> {
    const route = directRouteStations(value)
    if (!route) throw new TransportError(400, 'Choose a published bus timetable URL.')
    const url = new URL(value).href
    const page = await this.cache.get(
      'route-v1:' + url,
      async () => {
        let html: string
        try {
          html = await this.html(url)
        } catch (error) {
          // Remember a missing route for the same 24-hour period as a timetable.
          if (error instanceof TransportError && error.status === 404)
            return { updatedAt: null, routes: {}, unavailable: {} } as Timetable
          throw error
        }
        const $ = load(html)
        // Verify both terminal links on the published page; do not invent terminal aliases.
        const links = new Set(
          $('a[href]')
            .toArray()
            .flatMap((a) => {
              const link = sourceUrl($(a).attr('href')!, url)
              return link ? [decodeURI(link.href)] : []
            })
        )
        if (![route.origin, route.destination].every((s) => links.has(decodeURI(s.url))))
          throw new TransportError(502, 'The timetable does not identify both requested terminals.')
        return parseTimetable(html, route.mode, url)
      },
      refresh
    )
    if (!page.value.routes[route.destination.id]?.length)
      throw new TransportError(404, 'No timed services are published on this route page.')
    await this.rememberStations([route.origin, route.destination])
    return [route.origin, route.destination].map(({ id, name, url }) => ({ id, name, url }))
  }

  status(): { providers: { id: TransportProvider; configured: boolean; supported: boolean }[] } {
    return {
      providers: [...modes, 'subway' as const].map((id) => ({
        id,
        configured: id !== 'subway',
        supported: id !== 'subway'
      }))
    }
  }
  private mode(value: unknown): Mode {
    if (value === 'subway') throw new TransportError(501, 'Subway schedules are not connected yet.')
    if (!modes.includes(value as Mode)) throw new TransportError(400, 'Choose a transport service.')
    return value as Mode
  }

  // All clients and both source hosts share one conservative request queue.
  private async fetchText(url: string): Promise<string> {
    if (this.queued >= 12)
      throw new TransportError(429, 'Schedule requests are busy. Please try again shortly.', true)
    this.queued++
    const task = this.queue.then(async () => {
      if (Date.now() < this.cooldown)
        throw new TransportError(
          429,
          'The website requested a pause. Please try again later.',
          true
        )
      const delay = Math.max(0, this.nextRequest - Date.now())
      if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
      this.nextRequest = Date.now() + this.interval
      try {
        const response = await this.fetcher(url, {
          headers: { 'User-Agent': AGENT, Accept: 'text/html,text/plain;q=0.9' },
          signal: AbortSignal.timeout(20000),
          redirect: 'error'
        })
        if (response.status === 429 || response.status === 503) {
          const retry = response.headers.get('retry-after')
          const pause =
            retry && /^\d+$/.test(retry)
              ? Number(retry) * 1000
              : retry
                ? Date.parse(retry) - Date.now()
                : 60000
          this.cooldown = Date.now() + Math.max(60000, Number.isFinite(pause) ? pause : 60000)
          throw new TransportError(
            429,
            'The website requested a pause. Please try again later.',
            true
          )
        }
        if (response.status === 403)
          throw new TransportError(503, 'The website does not currently allow this request.')
        if (response.status === 404)
          throw new TransportError(
            404,
            'This published timetable page is no longer available. Refresh the terminal list.'
          )
        if (!response.ok)
          throw new TransportError(
            502,
            'The timetable website returned an error. Please try again later.',
            true
          )
        if (!response.body)
          throw new TransportError(502, 'The timetable website returned an empty response.', true)
        const reader = response.body.getReader()
        const chunks: Uint8Array[] = []
        let size = 0
        try {
          for (;;) {
            const { done, value } = await reader.read()
            if (done) break
            size += value.length
            if (size > 32 * 1024 * 1024)
              throw new TransportError(502, 'The timetable page is too large to import safely.')
            chunks.push(value)
          }
        } finally {
          await reader.cancel().catch(() => {})
        }
        return Buffer.concat(chunks).toString('utf8')
      } catch (error) {
        if (error instanceof TransportError) throw error
        throw new TransportError(
          502,
          'The timetable website could not be reached or timed out. Please try again.',
          true
        )
      }
    })
    this.queue = task.catch(() => {})
    try {
      return await task
    } finally {
      this.queued--
    }
  }
  private async html(url: string): Promise<string> {
    const origin = new URL(url).origin
    const robotsUrl = origin + '/robots.txt'
    // Fail closed when policies cannot be checked. Never fall back to expired policies.
    const robots = await this.cache.get('robots:' + robotsUrl, async () => {
      try {
        return await this.fetchText(robotsUrl)
      } catch (error) {
        if (error instanceof TransportError && error.status === 404) return ''
        throw new TransportError(
          503,
          'Automated-access policies could not be checked. Please try again later.'
        )
      }
    })
    const policy = robotsParser(robotsUrl, robots.value)
    if (policy.isAllowed(url, ROBOT_AGENT) === false)
      throw new TransportError(
        503,
        'The website automated-access policy does not allow this timetable to be fetched.'
      )
    const seconds = policy.getCrawlDelay(ROBOT_AGENT)
    if (seconds && seconds > 30)
      throw new TransportError(
        503,
        'The website requires a longer crawl delay than interactive lookup supports.'
      )
    if (seconds && seconds * 1000 > this.interval) {
      this.interval = seconds * 1000
      this.nextRequest = Math.max(this.nextRequest, Date.now() + this.interval)
    }
    return this.fetchText(url)
  }

  private async catalog(mode: Mode, refresh = false): Promise<Station[]> {
    const base = mode === 'train' ? TRAIN : BUS
    const page = await this.cache.get(
      'catalog-v1:' + base,
      async () => parseCatalog(await this.html(base + '/'), base),
      refresh
    )
    // A stale list is still safe for ID selection; the search result exposes timetable staleness.
    const observed = (await this.discoveredStations()).filter((s) => !!busStation(s.url, mode))
    return [...new Map([...observed, ...page.value[mode]].map((s) => [s.id, s])).values()]
  }
  async stations(value: unknown, refresh = false): Promise<TransportStation[]> {
    return (await this.catalog(this.mode(value), refresh)).map(({ id, name, url }) => ({
      id,
      name,
      url
    }))
  }
  async search(input: Record<string, unknown>): Promise<TransportResult> {
    const mode = this.mode(input.provider)
    if (
      typeof input.origin !== 'string' ||
      typeof input.destination !== 'string' ||
      input.origin === input.destination
    )
      throw new TransportError(400, 'Choose different departure and arrival stations.')
    const stations = await this.catalog(mode)
    const savedStation = (id: unknown, url: unknown): Station | undefined => {
      const station = busStation(url, mode)
      return station && station.id === id ? station : undefined
    }
    const origin =
      stations.find((s) => s.id === input.origin) || savedStation(input.origin, input.originUrl)
    const destination =
      stations.find((s) => s.id === input.destination) ||
      savedStation(input.destination, input.destinationUrl)
    if (!origin || !destination)
      throw new TransportError(400, 'Choose terminals from the current website directory.')
    let url = origin.timetableUrl
    let page = await this.cache.get(
      'timetable-v1:' + url,
      async () => parseTimetable(await this.html(url), mode, url),
      input.refresh === true
    )
    let legacy = false
    // An archived terminal can have working route pages but an empty departure overview.
    const onHomePage =
      mode === 'train'
        ? stations
        : (
            await this.cache.get('catalog-v1:' + BUS, async () =>
              parseCatalog(await this.html(BUS + '/'), BUS)
            )
          ).value[mode]
    if (
      mode !== 'train' &&
      !page.value.routes[destination.id]?.length &&
      (!onHomePage.some((s) => s.id === origin.id) ||
        !onHomePage.some((s) => s.id === destination.id))
    ) {
      url = new URL(
        origin.timetableUrl + '출발/' + encodeURIComponent(path(destination.url)[2]) + '/도착/'
      ).href
      try {
        await this.discoverRoute(url, input.refresh === true)
        page = await this.cache.get('route-v1:' + url, async () =>
          parseTimetable(await this.html(url), mode, url)
        )
        legacy = true
      } catch (error) {
        if (!(error instanceof TransportError) || error.status !== 404) throw error
        url = origin.timetableUrl
      }
    }
    const departures = page.value.routes[destination.id] ?? []
    return {
      departures,
      fetchedAt: page.fetchedAt,
      source: new URL(url).hostname,
      sourceUrl: url,
      sourceUpdatedAt: page.value.updatedAt,
      origin: origin.name,
      destination: destination.name,
      warning:
        [
          page.warning,
          legacy
            ? 'This route is missing from the current terminal overview and may be outdated. Confirm with the terminal before travel.'
            : '',
          page.value.unavailable[destination.id]
            ? `${page.value.unavailable[destination.id]} published services have no departure time and cannot be listed.`
            : '',
          !departures.length
            ? 'No timed direct services for this destination were published on the departure-terminal page.'
            : ''
        ]
          .filter(Boolean)
          .join(' ') || undefined
    }
  }
}
