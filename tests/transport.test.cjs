/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Node tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')
const { pathToFileURL } = require('node:url')
const modulePromise = import('../out-server/server/asamaru.js')
const cachePromise = import('../out-server/server/transportCache.js')
const errorPromise = import('../out-server/server/transportError.js')
const busPage = 'https://transportation.asamaru.net/시외버스/시간표/전주시외버스공용터미널/'
const trainPage = 'https://train.asamaru.net/시간표/전주역-전라선-고속철도/'
const terminal = (name, slug = name, mode = '시외버스') =>
  `<li><span>${name}</span><a href="/${mode}/터미널/${slug}/">안내</a></li>`
const directory =
  '<ul>' +
  terminal('전주시외버스공용터미널') +
  terminal('군산시외버스터미널') +
  terminal('대전복합') +
  terminal('동명이름', '동명1') +
  terminal('동명이름', '동명2') +
  terminal('고속터미널', '고속터미널', '고속버스') +
  '</ul>'
const fixture = () => fs.readFile(path.join(__dirname, 'fixtures/asamaru.html'), 'utf8')
async function temporary(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'white-wash-transport-'))
  t.after(() => fs.rm(dir, { recursive: true, force: true }))
  return dir
}

test('portable server includes all scraper dependencies outside the project node_modules', async (t) => {
  const dir = await temporary(t)
  const app = path.join(dir, 'app')
  await fs.cp(path.resolve('office-server/app'), app, { recursive: true })
  const { AsamaruTransport } = await import(pathToFileURL(path.join(app, 'server/asamaru.js')).href)
  const api = new AsamaruTransport(path.join(dir, 'cache'))
  assert.equal(api.status().providers.filter((p) => p.configured).length, 3)
})

test('directory discovery keeps all same-name URLs and separates transportation types', async () => {
  const { parseCatalog } = await modulePromise
  const result = parseCatalog(
    directory +
      terminal('군산시외버스터미널') +
      '<a href="https://evil.test/시외버스/터미널/x/">ignore</a>',
    'https://transportation.asamaru.net'
  )
  assert.equal(result.intercity.length, 5)
  assert.equal(result.express.length, 1)
  assert.equal(result.train.length, 0)
  const same = result.intercity.filter((s) => s.name === '동명이름')
  assert.notEqual(same[0].id, same[1].id)
  assert.ok(result.intercity.every((s) => decodeURI(s.timetableUrl).includes('/시간표/')))
  assert.throws(
    () => parseCatalog('<html>layout changed</html>', 'https://transportation.asamaru.net'),
    /not recognized/
  )
})

test('all classes, adult fare, duration, overnight, placeholders and exact duplicate handling', async () => {
  const { parseCatalog, parseTimetable } = await modulePromise
  const catalog = parseCatalog(directory, 'https://transportation.asamaru.net').intercity
  const gunsan = catalog.find((s) => s.name === '군산시외버스터미널').id
  const daejeon = catalog.find((s) => s.name === '대전복합').id
  const parsed = parseTimetable(await fixture(), 'intercity', busPage)
  assert.equal(parsed.updatedAt, '2026-12-05T15:41:40.000Z')
  assert.equal(parsed.routes[gunsan].length, 4)
  assert.deepEqual(
    new Set(parsed.routes[gunsan].map((d) => d.service)),
    new Set(['일반', '우등', '심야일반', '프리미엄'])
  )
  assert.equal(parsed.unavailable[gunsan], 1)
  assert.ok(parsed.routes[gunsan].some((d) => d.fare === 9300 && d.duration === '00:55'))
  assert.equal(parsed.routes[gunsan][2].arrival, '00:13')
  assert.equal(parsed.routes[gunsan][2].arrivalDayOffset, 1)
  assert.equal(parsed.routes[gunsan][3].arrivalDayOffset, 1)
  assert.equal(parsed.routes[gunsan][3].fare, null)
  assert.equal(parsed.routes[daejeon][0].arrival, null)
  assert.equal(parsed.routes[daejeon][0].fare, 5000)
})

test('express bus tables use their own terminal IDs and preserve premium classes', async () => {
  const { parseCatalog, parseTimetable } = await modulePromise
  const html = (await fixture()).replaceAll('시외버스', '고속버스')
  const result = parseTimetable(html, 'express', busPage.replaceAll('시외버스', '고속버스'))
  const catalog = parseCatalog(
    directory + terminal('군산고속버스터미널', '군산고속버스터미널', '고속버스'),
    'https://transportation.asamaru.net'
  )
  const id = catalog.express.find((s) => s.name === '군산고속버스터미널').id
  assert.ok(result.routes[id].some((d) => d.service === '프리미엄'))
})

test('train default date only, explicit overnight dates, train numbers and adult fare without detail prices', async () => {
  const { parseCatalog, parseTimetable } = await modulePromise
  const catalog = parseCatalog(
    '<dd><span>수원역 (고속철도)</span><a href="/열차역/수원역-경부선-고속철도/">안내</a></dd>',
    'https://train.asamaru.net'
  )
  const parsed = parseTimetable(
    await fs.readFile(path.join(__dirname, 'fixtures/asamaru-train.html'), 'utf8'),
    'train',
    trainPage
  )
  const rows = parsed.routes[catalog.train[0].id]
  assert.equal(rows.length, 2)
  assert.deepEqual(
    rows.map((d) => d.service),
    ['KTX 123', 'KTX 125']
  )
  assert.equal(rows[0].fare, 20000)
  assert.equal(rows[0].departureDate, '2026-12-08')
  assert.equal(rows[0].arrivalDate, '2026-12-09')
  assert.equal(rows[0].arrivalDayOffset, 1)
})

test('unknown layouts and invalid rows fail clearly instead of producing empty/partial schedules', async () => {
  const { parseTimetable } = await modulePromise
  const html = await fixture()
  assert.throws(
    () => parseTimetable('<html>unavailable</html>', 'intercity', busPage),
    /not recognized/
  )
  assert.throws(
    () => parseTimetable(html.replace('06:00', '99:00'), 'intercity', busPage),
    /could not be read/
  )
  assert.throws(
    () => parseTimetable(html.replaceAll('li class="ft-box"', 'li'), 'intercity', busPage),
    /layout has changed/
  )
  assert.deepEqual(
    parseTimetable('<main>운행정보가 없습니다</main>', 'intercity', busPage).routes,
    {}
  )
})

test('disk cache lasts 24 hours, coalesces concurrent loads, survives restart, refreshes and labels stale fallback', async (t) => {
  const { TransportCache, CACHE_TTL } = await cachePromise
  const { TransportError } = await errorPromise
  const dir = await temporary(t)
  const cache = new TransportCache(dir)
  let calls = 0
  const load = async () => ++calls
  const [a, b] = await Promise.all([cache.get('page', load), cache.get('page', load)])
  assert.equal(calls, 1)
  assert.equal(a.value, b.value)
  const restarted = new TransportCache(dir)
  assert.equal((await restarted.get('page', load)).value, 1)
  assert.equal(calls, 1)
  assert.equal((await restarted.get('page', load, true)).value, 2)
  const file = path.join(dir, (await fs.readdir(dir))[0])
  const entry = JSON.parse(await fs.readFile(file, 'utf8'))
  entry.fetchedAt = new Date(Date.now() - CACHE_TTL - 1000).toISOString()
  await fs.writeFile(file, JSON.stringify(entry))
  const stale = await restarted.get('page', async () => {
    throw new TransportError(502, 'offline', true)
  })
  assert.equal(stale.value, 2)
  assert.equal(stale.stale, true)
  assert.match(stale.warning, /last cached/)
  assert.equal(stale.fetchedAt, entry.fetchedAt)
  await assert.rejects(
    restarted.get('page', async () => {
      throw new TransportError(503, 'policy denied')
    }),
    /policy denied/
  )
  assert.equal((await restarted.get('page', load)).value, 3)
})

test('scraper fetches one entire departure page, reuses it across destinations and never calls a route endpoint', async (t) => {
  const { AsamaruTransport } = await modulePromise
  const html = await fixture()
  const calls = []
  const api = new AsamaruTransport(await temporary(t), async (url, options) => {
    calls.push({ url: decodeURI(url), at: Date.now() })
    assert.equal(options.redirect, 'error')
    assert.match(options.headers['User-Agent'], /WhiteWashTransferPlanner/)
    const u = new URL(url)
    if (u.pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /\n')
    if (u.pathname === '/') return new Response(directory)
    assert.equal(decodeURI(url), busPage)
    return new Response(html)
  })
  const stations = await api.stations('intercity')
  const origin = stations.find((s) => s.name === '전주시외버스공용터미널').id
  const destination = stations.find((s) => s.name === '군산시외버스터미널').id
  const input = { provider: 'intercity', origin, destination }
  const [a, b] = await Promise.all([api.search(input), api.search(input)])
  assert.deepEqual(a, b)
  assert.equal(a.departures.length, 4)
  assert.equal(a.origin, '전주시외버스공용터미널')
  assert.match(a.warning, /1 published services/)
  await api.search({ ...input, destination: stations.find((s) => s.name === '대전복합').id })
  await api.stations('express')
  assert.equal(calls.length, 3)
  for (let i = 1; i < calls.length; i++) assert.ok(calls[i].at - calls[i - 1].at >= 1900)
  await api.search({ ...input, refresh: true })
  assert.equal(calls.length, 4)
  const missing = await api.search({
    ...input,
    destination: stations.find((s) => s.name === '동명이름').id
  })
  assert.equal(missing.departures.length, 0)
  assert.match(missing.warning, /No timed direct services/)
  await assert.rejects(
    api.search({ ...input, origin: 'https://evil.test' }),
    (e) => e.status === 400
  )
  await assert.rejects(api.search({ provider: 'subway' }), (e) => e.status === 501)
  assert.ok(api.status().providers.find((p) => p.id === 'train').configured)
})

test('robots policy blocks fetching, failed policy checks fail closed, and unsupported modes never fetch', async (t) => {
  const { AsamaruTransport } = await modulePromise
  for (const robot of ['User-agent: *\nDisallow: /', null]) {
    let calls = 0
    const api = new AsamaruTransport(await temporary(t), async (url) => {
      calls++
      assert.equal(new URL(url).pathname, '/robots.txt')
      if (robot === null) throw Error('network unavailable')
      return new Response(robot)
    })
    await assert.rejects(api.stations('intercity'), (e) => e.status === 503)
    assert.equal(calls, 1)
    await assert.rejects(api.stations('__proto__'), (e) => e.status === 400)
    await assert.rejects(api.stations('subway'), (e) => e.status === 501)
    assert.equal(calls, 1)
  }
})

test('Retry-After pauses later requests without retry storms', async (t) => {
  const { AsamaruTransport } = await modulePromise
  let calls = 0
  const api = new AsamaruTransport(await temporary(t), async (url) => {
    calls++
    if (new URL(url).pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /')
    return new Response('slow down', { status: 429, headers: { 'Retry-After': '120' } })
  })
  await assert.rejects(api.stations('intercity'), (e) => e.status === 429)
  await assert.rejects(api.stations('express'), (e) => e.status === 429)
  assert.equal(calls, 2)
})

test('blocked, missing and offline timetable pages return clear errors; cached network fallback keeps retrieval time', async (t) => {
  const { AsamaruTransport } = await modulePromise
  const html = await fixture()
  let failure = ''
  const api = new AsamaruTransport(await temporary(t), async (url) => {
    if (new URL(url).pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /')
    if (new URL(url).pathname === '/') return new Response(directory)
    if (failure === 'offline') throw Error('private low-level network details')
    if (failure) return new Response('missing or blocked', { status: Number(failure) })
    return new Response(html)
  })
  const stations = await api.stations('intercity')
  const input = {
    provider: 'intercity',
    origin: stations.find((s) => s.name === '전주시외버스공용터미널').id,
    destination: stations.find((s) => s.name === '군산시외버스터미널').id,
    refresh: true
  }
  const first = await api.search(input)
  failure = 'offline'
  const cached = await api.search(input)
  assert.equal(cached.fetchedAt, first.fetchedAt)
  assert.match(cached.warning, /last cached timetable/)
  assert.ok(!cached.warning.includes('private'))
  failure = '403'
  await assert.rejects(
    api.search(input),
    (e) => e.status === 503 && /does not currently allow/.test(e.message)
  )
  failure = '404'
  await assert.rejects(
    api.search(input),
    (e) => e.status === 404 && /no longer available/.test(e.message)
  )
})

test('an unsupported crawl delay stops HTML access before fetching the directory', async (t) => {
  const { AsamaruTransport } = await modulePromise
  let calls = 0
  const api = new AsamaruTransport(await temporary(t), async (url) => {
    calls++
    assert.equal(new URL(url).pathname, '/robots.txt')
    return new Response('User-agent: *\nAllow: /\nCrawl-delay: 31')
  })
  await assert.rejects(
    api.stations('intercity'),
    (e) => e.status === 503 && /crawl delay/.test(e.message)
  )
  assert.equal(calls, 1)
})

test('verified route pages discover omitted terminals without merging renamed terminals; archived routes remain cached and labelled', async (t) => {
  const { AsamaruTransport } = await modulePromise
  const dir = await temporary(t),
    calls = []
  const url = new URL(
    'https://transportation.asamaru.net/시외버스/시간표/유성시외버스정류소/출발/서산공용버스터미널/도착/'
  ).href
  const html = await fs.readFile(path.join(__dirname, 'fixtures/asamaru-archived-bus.html'), 'utf8')
  const home = directory + terminal('유성복합터미널') + terminal('서산공용버스터미널')
  const fake = async (value) => {
    const u = String(value)
    calls.push(u)
    if (u.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /')
    if (u === 'https://transportation.asamaru.net/') return new Response(home)
    if (u === url) return new Response(html)
    if (decodeURI(u).endsWith('/시간표/유성시외버스정류소/'))
      return new Response('<main><h1>유성시외버스정류소 시외버스 시간표</h1></main>')
    throw Error('Unexpected fetch: ' + u)
  }
  let api = new AsamaruTransport(dir, fake)
  const endpoints = await api.discoverRoute(url)
  let list = await api.stations('intercity')
  assert.ok(list.some((s) => s.name === '유성시외버스정류소'))
  assert.ok(list.some((s) => s.name === '유성복합터미널'))
  const old = list.find((s) => s.name === '유성시외버스정류소'),
    newTerminal = list.find((s) => s.name === '유성복합터미널')
  assert.notEqual(old.id, newTerminal.id)
  let result = await api.search({
    provider: 'intercity',
    origin: endpoints[0].id,
    destination: endpoints[1].id
  })
  assert.equal(result.departures.length, 5)
  assert.equal(result.sourceUrl, url)
  assert.match(result.warning, /may be outdated/)
  assert.equal(result.departures[1].departure, '13:17')
  const fetched = calls.length
  api = new AsamaruTransport(dir, fake)
  list = await api.stations('intercity')
  assert.ok(list.some((s) => s.id === old.id))
  result = await api.search({ provider: 'intercity', origin: old.id, destination: endpoints[1].id })
  assert.equal(result.departures.length, 5)
  assert.equal(calls.length, fetched)
  await assert.rejects(() => api.discoverRoute('https://evil.test/시외버스/시간표/x/출발/y/도착/'))
  await assert.rejects(
    () =>
      api.search({
        provider: 'intercity',
        origin: 'fake-id',
        originUrl: old.url,
        destination: endpoints[1].id
      }),
    /current website directory/
  )
  assert.equal(calls.length, fetched)
  const bare = new AsamaruTransport(await temporary(t), fake)
  const recovered = await bare.search({
    provider: 'intercity',
    origin: old.id,
    originUrl: old.url,
    destination: endpoints[1].id
  })
  assert.equal(recovered.departures.length, 5)
  assert.ok((await bare.stations('intercity')).some((s) => s.id === old.id))
})
