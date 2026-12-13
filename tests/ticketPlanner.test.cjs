/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Isolated routing/coordination fixtures; no website requests or user data. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const modules = new Map()
function load(entry) {
  entry = path.resolve(entry)
  if (modules.has(entry)) return modules.get(entry).exports
  const ts = require('typescript')
  const output = ts.transpileModule(fs.readFileSync(entry, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })
  const mod = new Module(entry, module)
  mod.paths = module.paths
  const original = mod.require.bind(mod)
  mod.require = (id) => {
    const source = path.resolve(path.dirname(entry), id).replace(/\.js$/, '.ts')
    return id.startsWith('.') && fs.existsSync(source) ? load(source) : original(id)
  }
  modules.set(entry, mod)
  mod._compile(output.outputText, entry)
  return mod.exports
}
const { generateTickets, ticketInputKey, selectTicketPlan } = load('src/shared/ticketPlanner.ts')
const { validTicketBatch } = load('src/shared/tickets.ts')
const station = (id, mode = 'intercity', name = id) => ({
  id,
  name,
  mode,
  sourceId: `${mode}-${id}`,
  notes: ''
})
const edge = (a, b, method = 'intercity', minutes = null) => ({
  id: `${a}-${b}-${method}`,
  origin: a,
  destination: b,
  method,
  minutes,
  bidirectional: true,
  notes: ''
})
const area = (name, ...stations) => ({ id: name, name, stations, notes: '' })
const person = (id, from, to, extra = {}) => ({
  id,
  cells: { firstName: id, currentArea: from, newArea: to, ...extra }
})
const row = (departure, arrival, extra = {}) => ({
  departure,
  arrival,
  arrivalDayOffset: 0,
  service: '일반',
  fare: 1000,
  duration: null,
  ...extra
})
function fixture(stations, connections, areas, missionaries, tables = {}) {
  const calls = []
  const input = { stations, connections, areas, missionaries }
  const adapter = {
    stations: async (provider) =>
      stations.filter((s) => s.mode === provider).map((s) => ({ id: s.sourceId, name: s.name })),
    search: async (provider, origin, destination) => {
      calls.push({ provider, origin, destination })
      const rows = tables[`${origin}>${destination}`] ?? []
      if (rows instanceof Error) throw rows
      return {
        origin,
        destination,
        source: 'transportation.asamaru.net',
        sourceUrl: 'https://transportation.asamaru.net/test/',
        fetchedAt: '2026-12-09T00:00:00Z',
        sourceUpdatedAt: null,
        departures: rows
      }
    }
  }
  return { input, adapter, calls, run: (options) => generateTickets(input, adapter, options) }
}

test('departure window applies to every scheduled leg; earliest class wins; late arrivals are accepted', async () => {
  const f = fixture(
    [station('A'), station('B'), station('C')],
    [edge('A', 'B'), edge('B', 'C')],
    [area('Home', 'A'), area('New', 'C')],
    [person('Kim', 'Home', 'New')],
    {
      'intercity-A>intercity-B': [
        row('08:00', '09:00'),
        row('09:00', '10:00'),
        row('09:00', '10:00', { service: '우등' })
      ],
      'intercity-B>intercity-C': [
        row('10:15', '11:00'),
        row('10:30', '20:00'),
        row('19:01', '20:00')
      ]
    }
  )
  const t = (await f.run()).tickets[0]
  assert.equal(t.legs[0].departure, 540)
  assert.equal(t.legs[0].service, '일반')
  assert.equal(t.legs[1].departure, 630)
  assert.equal(t.legs[1].arrival, 1200)
  const batch = await f.run()
  assert.equal(validTicketBatch(batch), true)
  assert.deepEqual(
    t.presence.find((p) => p.reason === 'transfer'),
    { station: 'B', start: 600, end: 630, leg: 1, reason: 'transfer' }
  )
})

test('in-person ticket flags apply to departures only, survive alternatives, and invalidate saved tickets when changed', async () => {
  const f = fixture(
    [
      station('A'),
      { ...station('B'), inPersonTicket: true },
      { ...station('C'), inPersonTicket: true }
    ],
    [edge('A', 'B'), edge('B', 'C')],
    [area('Home', 'A'), area('New', 'C')],
    [person('Forward', 'Home', 'New'), person('Reverse', 'New', 'Home')],
    {
      'intercity-A>intercity-B': [row('09:00', '10:00'), row('12:00', '13:00')],
      'intercity-B>intercity-C': [row('10:30', '11:30'), row('13:30', '14:30')],
      'intercity-C>intercity-B': [row('09:00', '10:00')],
      'intercity-B>intercity-A': [row('10:30', '11:30')]
    }
  )
  const batch = await f.run(),
    forward = batch.choices.find((c) => c.missionaryId === 'Forward')
  assert.ok(forward.plans.length > 1)
  for (const plan of forward.plans) {
    assert.equal(plan.legs.length, 2)
    assert.equal(plan.legs[0].inPersonTicket, undefined, 'Arrival at B must not warn about B')
    assert.equal(plan.legs[1].inPersonTicket, true, 'Departure from B must warn')
  }
  const reverse = batch.tickets.find((t) => t.id === 'Reverse')
  assert.equal(reverse.legs[0].inPersonTicket, true)
  assert.equal(reverse.legs[1].inPersonTicket, true)
  const switched = selectTicketPlan(f.input, batch, 'Forward', 1)
  assert.equal(switched.tickets[0].legs[1].inPersonTicket, true)
  assert.equal(validTicketBatch(JSON.parse(JSON.stringify(switched))), true)
  const malformed = structuredClone(switched)
  malformed.tickets[0].legs[1].inPersonTicket = 'yes'
  assert.equal(validTicketBatch(malformed), false)
  const before = ticketInputKey(f.input, 30)
  f.input.stations[1].inPersonTicket = false
  assert.notEqual(ticketInputKey(f.input, 30), before)
  const regenerated = await f.run()
  assert.ok(regenerated.tickets[0].legs.every((l) => !l.inPersonTicket))
  assert.equal(regenerated.tickets[1].legs[0].inPersonTicket, true)
  assert.equal(regenerated.tickets[1].legs[1].inPersonTicket, undefined)
})

test('30-minute scheduled-ride buffer includes time already spent walking; reverse links query real reverse timetables', async () => {
  const f = fixture(
    ['A', 'B', 'C', 'D'].map((s) => station(s)),
    [edge('B', 'A'), edge('B', 'C', 'walk', 10), edge('C', 'D')],
    [area('Home', 'A'), area('New', 'D')],
    [person('Kim', 'Home', 'New')],
    {
      'intercity-A>intercity-B': [row('09:00', '10:00')],
      'intercity-C>intercity-D': [row('10:15', '11:00'), row('10:30', '11:30')]
    }
  )
  const t = (await f.run()).tickets[0]
  assert.equal(t.legs.length, 3)
  assert.equal(t.legs[1].arrival, 610)
  assert.equal(t.legs[2].departure, 630)
  assert.ok(f.calls.some((c) => c.origin === 'intercity-A' && c.destination === 'intercity-B'))
})

test('fewest legs first; buses then subway then train on equal length routes', async () => {
  const stations = [station('A'), station('B'), station('C'), station('S', 'subway')]
  const f = fixture(
    stations,
    [edge('A', 'B'), edge('B', 'C'), edge('A', 'S', 'subway', 40), edge('S', 'C', 'subway', 50)],
    [area('Home', 'A'), area('New', 'C')],
    [person('Kim', 'Home', 'New')],
    {
      'intercity-A>intercity-B': [row('08:30', '09:00')],
      'intercity-B>intercity-C': [row('09:30', '10:00')]
    }
  )
  assert.deepEqual(
    (await f.run()).tickets[0].legs.map((l) => l.method),
    ['intercity', 'intercity']
  )
  f.input.connections.push(edge('A', 'C'))
  f.adapter.search = async () => ({
    origin: 'A',
    destination: 'C',
    source: 'transportation.asamaru.net',
    sourceUrl: 'https://transportation.asamaru.net/',
    fetchedAt: '2026-12-09T00:00:00Z',
    sourceUpdatedAt: null,
    departures: [row('09:00', '10:00')]
  })
  assert.equal((await f.run()).tickets[0].legs.length, 1)
  const train = fixture(
    [station('A', 'train'), station('B', 'train')],
    [edge('A', 'B', 'train')],
    [area('Home', 'A'), area('New', 'B')],
    [person('Kim', 'Home', 'New')],
    {
      'train-A>train-B': [row('09:00', '10:00')]
    }
  )
  assert.equal((await train.run()).tickets[0].legs[0].method, 'train')
  assert.equal(train.calls[0].provider, 'train')
})

test('a later first departure is considered if the earlier slow service misses the connection', async () => {
  const f = fixture(
    ['A', 'B', 'C'].map((s) => station(s)),
    [edge('A', 'B'), edge('B', 'C')],
    [area('Home', 'A'), area('New', 'C')],
    [person('Kim', 'Home', 'New')],
    {
      'intercity-A>intercity-B': [row('08:30', '12:00'), row('09:00', '10:00')],
      'intercity-B>intercity-C': [row('10:30', '11:00')]
    }
  )
  assert.equal((await f.run()).tickets[0].legs[0].departure, 540)
})

test('missing local duration leaves downstream departures unselected and no fabricated arrival or meetup', async () => {
  const f = fixture(
    [station('S', 'subway'), station('B'), station('C')],
    [edge('S', 'B', 'subway'), edge('B', 'C')],
    [area('Home', 'S'), area('New', 'C')],
    [person('Kim', 'Home', 'New')],
    { 'intercity-B>intercity-C': [row('09:00', '10:00')] }
  )
  const t = (await f.run()).tickets[0]
  assert.equal(t.status, 'review')
  assert.equal(t.legs.length, 2)
  assert.equal(t.legs[0].arrival, null)
  assert.equal(t.legs[1].departure, null)
  assert.equal(t.legs[1].arrival, null)
  assert.ok(t.legs[1].source)
  assert.equal(t.presence.filter((p) => p.station !== 'S').length, 0)
})

test('different preferred windows, no-service paths, missing arrivals, and network failures are surfaced', async () => {
  const f = fixture(
    ['A', 'B'].map((s) => station(s)),
    [edge('A', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [
      person('Kim', 'Home', 'New', {
        preferredDepartureStart: '11:00',
        preferredDepartureEnd: '12:00'
      })
    ],
    { 'intercity-A>intercity-B': [row('09:00', '10:00')] }
  )
  assert.equal((await f.run()).tickets[0].status, 'blocked')
  f.input.missionaries[0].cells.preferredDepartureStart = '20:00'
  assert.match((await f.run()).tickets[0].issues.join(' '), /departure time range/)
  f.input.missionaries[0].cells.preferredDepartureStart = '08:30'
  f.adapter.search = async () => {
    throw Error('Website unavailable')
  }
  assert.match((await f.run()).tickets[0].issues.join(' '), /Website unavailable/)
  f.adapter.search = async () => ({
    origin: 'A',
    destination: 'B',
    source: 'transportation.asamaru.net',
    sourceUrl: 'https://transportation.asamaru.net/',
    fetchedAt: '2026-12-09T00:00:00Z',
    sourceUpdatedAt: null,
    departures: [row('09:00', null)]
  })
  const t = (await f.run()).tickets[0]
  assert.equal(t.status, 'review')
  assert.equal(t.legs[0].arrival, null)
  assert.match(t.legs[0].notes.join(' '), /Arrival time unavailable/)
})

test('express IDs are never sent to intercity searches; matched express services keep their correct label', async () => {
  const f = fixture(
    [station('A', 'express'), station('B', 'express')],
    [edge('A', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [person('Kim', 'Home', 'New')],
    { 'express-A>express-B': [row('09:00', '10:00', { service: '프리미엄' })] }
  )
  const t = (await f.run()).tickets[0]
  assert.equal(t.legs[0].method, 'express')
  assert.deepEqual(f.calls, [
    { provider: 'express', origin: 'express-A', destination: 'express-B' }
  ])
})

test('each person shares timetable requests with other people, and cancellation stops generation', async () => {
  const f = fixture(
    ['A', 'B'].map((s) => station(s)),
    [edge('A', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [person('Kim', 'Home', 'New'), person('Lee', 'Home', 'New')],
    { 'intercity-A>intercity-B': [row('09:00', '10:00'), row('09:00', '10:00')] }
  )
  const batch = await f.run()
  assert.equal(batch.tickets.length, 2)
  assert.equal(f.calls.length, 1)
  const abort = new AbortController()
  abort.abort()
  await assert.rejects(() => f.run({ signal: abort.signal }), /cancelled/)
})

test('three incoming companions wait for each other; names and overlap intervals are attached to the proper final leg', async () => {
  const f = fixture(
    ['A', 'B', 'C', 'D'].map((s) => station(s)),
    [edge('A', 'D'), edge('B', 'D'), edge('C', 'D')],
    [area('A', 'A'), area('B', 'B'), area('C', 'C'), area('New', 'D')],
    [
      person('Kim', 'A', 'New', { newCompanion: 'Lee', secondNewCompanion: 'Park' }),
      person('Lee', 'B', 'New', { newCompanion: 'Kim', secondNewCompanion: 'Park' }),
      person('Park', 'C', 'New', { newCompanion: 'Kim', secondNewCompanion: 'Lee' })
    ],
    {
      'intercity-A>intercity-D': [row('09:00', '10:00')],
      'intercity-B>intercity-D': [row('09:00', '11:00')],
      'intercity-C>intercity-D': [row('09:00', '10:30')]
    }
  )
  const [kim, lee, park] = (await f.run()).tickets
  assert.deepEqual(kim.newCompanions, ['Lee', 'Park'])
  assert.notEqual(
    ticketInputKey(f.input, 30),
    ticketInputKey(
      {
        ...f.input,
        missionaries: f.input.missionaries.map((p) => ({
          ...p,
          cells: { ...p.cells, secondNewCompanion: '' }
        }))
      },
      30
    )
  )
  assert.match(kim.reunion.join(' '), /Wait.*Lee.*11:00/)
  assert.match(lee.reunion.join(' '), /Kim.*waiting/)
  assert.match(park.reunion.join(' '), /Kim.*waiting/)
  assert.ok(
    kim.meetups.some((m) => m.name === 'Park' && m.start === 630 && m.end === 660 && m.leg === 0)
  )
  assert.ok(lee.meetups.some((m) => m.name === 'Kim' && m.waiting))
})

test('stationary companion drops off old companion and waits for the incoming companion at the same terminal', async () => {
  const f = fixture(
    ['A', 'B', 'C'].map((s) => station(s)),
    [edge('A', 'B'), edge('C', 'A')],
    [area('Home', 'A'), area('New', 'B'), area('Other', 'C')],
    [
      person('Outgoing', 'Home', 'New', { currentCompanion: 'Staying' }),
      person('Staying', 'Home', 'Home', { currentCompanion: 'Outgoing', newCompanion: 'Incoming' }),
      person('Incoming', 'Other', 'Home', { newCompanion: 'Staying' })
    ],
    {
      'intercity-A>intercity-B': [row('09:00', '10:00')],
      'intercity-C>intercity-A': [row('10:00', '11:00')]
    }
  )
  const [outgoing, staying, incoming] = (await f.run()).tickets
  assert.match(outgoing.instructions.join(' '), /Staying.*A/)
  assert.match(staying.instructions.join(' '), /Outgoing.*A/)
  assert.match(staying.reunion.join(' '), /Incoming.*11:00/)
  assert.match(incoming.reunion.join(' '), /Staying.*waiting/)
  assert.ok(incoming.meetups.some((m) => m.name === 'Staying' && m.start === 660))
})

test('stationary companion cannot promise pickups that require unknown travel between different terminals', async () => {
  const f = fixture(
    ['A', 'B', 'C', 'D'].map((s) => station(s)),
    [edge('A', 'B'), edge('C', 'D')],
    [area('Home', 'A', 'D'), area('New', 'B'), area('Other', 'C')],
    [
      person('Outgoing', 'Home', 'New', { currentCompanion: 'Staying' }),
      person('Staying', 'Home', 'Home', { currentCompanion: 'Outgoing', newCompanion: 'Incoming' }),
      person('Incoming', 'Other', 'Home', { newCompanion: 'Staying' })
    ],
    {
      'intercity-A>intercity-B': [row('09:00', '10:00')],
      'intercity-C>intercity-D': [row('10:00', '11:00')]
    }
  )
  const [, staying, incoming] = (await f.run()).tickets
  assert.match(staying.issues.join(' '), /Cannot confirm pickup/)
  assert.match(incoming.reunion.join(' '), /Arrange pickup/)
  assert.equal(
    incoming.meetups.some((m) => m.name === 'Staying'),
    false
  )
})

test('whole stationary companionships and trios get only 화이팅; ambiguous names never create a false meetup', async () => {
  const f = fixture(
    [],
    [],
    [],
    [
      person('Kim', 'Home', 'Home', { currentCompanion: 'Lee, Park' }),
      person('Lee', 'Home', 'Home', { currentCompanion: 'Kim, Park' }),
      person('Park', 'Home', 'Home', { currentCompanion: 'Kim, Lee' })
    ]
  )
  assert.ok(
    (await f.run()).tickets.every(
      (t) => t.status === 'fighting' && !t.instructions.length && !t.issues.length
    )
  )
  f.input.missionaries.push(person('duplicate', 'Home', 'Home', { firstName: 'Lee' }))
  const kim = (await f.run()).tickets[0]
  assert.notEqual(kim.status, 'fighting')
  assert.match(kim.issues.join(' '), /Companion not found/)
})

test('changing relevant workbook or route inputs invalidates a batch; record ordering does not', async () => {
  const f = fixture(
    [station('A'), station('B')],
    [edge('A', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [person('Kim', 'Home', 'New')]
  )
  const key = ticketInputKey(f.input, 30)
  f.input.stations.reverse()
  assert.equal(ticketInputKey(f.input, 30), key)
  f.input.missionaries[0].cells.preferredDepartureEnd = '18:00'
  assert.notEqual(ticketInputKey(f.input, 30), key)
})

test('initial subway travel may start before the bus departure window', async () => {
  const f = fixture(
    [station('S', 'subway'), station('A'), station('B')],
    [edge('S', 'A', 'subway', 25), edge('A', 'B')],
    [area('Home', 'S'), area('New', 'B')],
    [person('Kim', 'Home', 'New')],
    { 'intercity-A>intercity-B': [row('08:30', '09:30'), row('09:30', '10:30')] }
  )
  const t = (await f.run()).tickets[0]
  assert.equal(t.legs[0].departure, 485)
  assert.equal(t.legs[0].arrival, 510)
  assert.equal(t.legs[1].departure, 510)
})

test('수지 to 천안 compares mixed subway/walk/bus against five subway legs, with missing transfers flagged', async () => {
  const stations = [
    station('수지', 'subway'),
    station('야탑', 'subway'),
    station('성남'),
    station('천안'),
    ...['S1', 'S2', 'S3', 'S4'].map((s) => station(s, 'subway'))
  ]
  const connections = [
    edge('수지', '야탑', 'subway', 60),
    edge('야탑', '성남', 'walk', 5),
    edge('성남', '천안'),
    ...['수지', 'S1', 'S2', 'S3', 'S4'].map((s, i) =>
      edge(s, ['S1', 'S2', 'S3', 'S4', '천안'][i], 'subway', 60)
    )
  ]
  const f = fixture(
    stations,
    connections,
    [area('수지', '수지'), area('천안', '천안')],
    [person('Kim', '수지', '천안')],
    { 'intercity-성남>intercity-천안': [row('10:00', '11:00')] }
  )
  let ticket = (await f.run()).tickets[0]
  assert.deepEqual(
    ticket.legs.map((l) => l.method),
    ['subway', 'walk', 'intercity']
  )
  assert.equal(ticket.legs.at(-1).arrival - ticket.legs[0].departure, 125)
  connections[1].minutes = null
  ticket = (await f.run()).tickets[0]
  assert.equal(ticket.legs.length, 5)
  assert.match(ticket.issues.join(' '), /Save travel durations.*야탑.*성남/)
  connections[1].minutes = 5
  // A direct route wins even when its travel duration is longer.
  connections.push(edge('수지', '천안', 'subway', 200))
  ticket = (await f.run()).tickets[0]
  assert.deepEqual(
    ticket.legs.map((l) => l.method),
    ['subway']
  )
})

test('published train dates are not mixed across connections or companion meetups', async () => {
  const f = fixture(
    ['A', 'B', 'C', 'D'].map((s) => station(s, 'train')),
    [edge('A', 'B', 'train'), edge('B', 'D', 'train'), edge('C', 'D', 'train')],
    [area('Home', 'A'), area('Other', 'C'), area('New', 'D')],
    [
      person('Kim', 'Home', 'New', { newCompanion: 'Lee' }),
      person('Lee', 'Other', 'New', { newCompanion: 'Kim' })
    ],
    {
      'train-A>train-B': [row('09:00', '10:00', { departureDate: '2026-12-09' })],
      'train-B>train-D': [
        row('10:30', '11:30', { departureDate: '2026-12-10' }),
        row('11:00', '12:00', { departureDate: '2026-12-09' })
      ],
      'train-C>train-D': [row('09:00', '11:00', { departureDate: '2026-12-10' })]
    }
  )
  const [kim, lee] = (await f.run()).tickets
  assert.equal(kim.legs[1].departure, 660)
  assert.match(kim.reunion.join(' '), /same-day reunion is not confirmed/)
  assert.equal(
    kim.meetups.some((m) => m.name === 'Lee'),
    false
  )
  assert.equal(
    lee.meetups.some((m) => m.name === 'Kim'),
    false
  )
})

test('off-vehicle overlap at an interchange creates notes; being in transit does not', async () => {
  const f = fixture(
    ['A', 'B', 'C', 'D', 'E'].map((s) => station(s)),
    [edge('A', 'C'), edge('B', 'C'), edge('C', 'D'), edge('A', 'E')],
    [area('A', 'A'), area('B', 'B'), area('New', 'D'), area('Elsewhere', 'E')],
    [person('Kim', 'A', 'New'), person('Lee', 'B', 'New'), person('Park', 'A', 'Elsewhere')],
    {
      'intercity-A>intercity-C': [row('09:00', '10:00')],
      'intercity-B>intercity-C': [row('09:10', '10:15')],
      'intercity-C>intercity-D': [row('11:00', '12:00')],
      'intercity-A>intercity-E': [row('09:00', '11:00')]
    }
  )
  const [kim] = (await f.run()).tickets
  assert.ok(
    kim.meetups.some(
      (m) =>
        m.name === 'Lee' && m.station === 'C' && m.start === 615 && m.end === 660 && m.leg === 1
    )
  )
  assert.equal(
    kim.meetups.some((m) => m.name === 'Park' && m.station === 'C'),
    false
  )
})

test('generated tickets persist as office records and reject malformed ticket payloads', async () => {
  const { OfficeDatabase } = load('src/server/database/store.ts')
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'white-wash-ticket-db-'))
  const file = path.join(folder, 'office.sqlite')
  let db = new OfficeDatabase(file)
  try {
    const f = fixture(
      [],
      [],
      [],
      [
        person('Kim', 'Home', 'Home', { currentCompanion: 'Lee' }),
        person('Lee', 'Home', 'Home', { currentCompanion: 'Kim' })
      ]
    )
    const batch = await f.run()
    const response = db.commit({
      id: 'tickets',
      changes: [{ id: 'planner-tickets:current', kind: 'planner-tickets', value: batch, base: 0 }]
    })
    assert.equal(response.status, 200)
    db.db.close()
    db = new OfficeDatabase(file)
    assert.deepEqual(db.snapshot().records[0].value, batch)
    const invalid = structuredClone(batch)
    invalid.tickets[0].presence = [{ station: 'A', start: 600, end: 500, leg: 0 }]
    assert.equal(
      db.commit({
        id: 'invalid',
        changes: [
          { id: 'planner-tickets:current', kind: 'planner-tickets', value: invalid, base: 1 }
        ]
      }).status,
      400
    )
  } finally {
    db.db.close()
    fs.rmSync(folder, { recursive: true, force: true })
  }
})

test('three alternatives persist; selecting one rebuilds every waiting timeline without fetching', async () => {
  const f = fixture(
    [station('A'), station('B')],
    [edge('A', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [
      person('Move', 'Home', 'New', { currentCompanion: 'Stay', newCompanion: 'Pick' }),
      person('Stay', 'Home', 'Home', { currentCompanion: 'Move', newCompanion: 'Other' }),
      person('Pick', 'New', 'New', { currentCompanion: 'Other', newCompanion: 'Move' })
    ],
    {
      'intercity-A>intercity-B': [
        row('09:00', '10:00'),
        row('11:00', '12:00'),
        row('14:00', '15:00')
      ]
    }
  )
  const batch = await f.run()
  assert.equal(batch.choices[0].plans.length, 3)
  const next = selectTicketPlan(f.input, batch, 'Move', 2)
  assert.equal(next.tickets[0].legs[0].departure, 840)
  assert.match(next.tickets.find((t) => t.id === 'Pick').reunion.join(' '), /15:00/)
  assert.ok(next.tickets.find((t) => t.id === 'Stay').presence.some((p) => p.end === 840))
  assert.equal(batch.tickets[0].legs[0].departure, 540)
  assert.equal(validTicketBatch(next), true)
  assert.throws(() => selectTicketPlan(f.input, batch, 'Move', 8))
  next.choices[0].selected = 9
  assert.equal(validTicketBatch(next), false)
})

test('direct area connections work both ways without stations, times or timetable calls', async () => {
  const home = { ...area('Home'), connectedAreas: ['New'], zone: '경기' }
  const f = fixture(
    [],
    [],
    [home, area('New')],
    [
      person('One', 'Home', 'New', { currentCompanion: 'Two', newCompanion: 'Three' }),
      person('Two', 'New', 'Home', { currentCompanion: 'One', newCompanion: 'Four' }),
      person('Three', 'New', 'New', { currentCompanion: 'Two', newCompanion: 'One' }),
      person('Four', 'Home', 'Home', { currentCompanion: 'One', newCompanion: 'Two' })
    ]
  )
  const batch = await f.run()
  assert.equal(validTicketBatch(batch), true)
  assert.equal(f.calls.length, 0)
  assert.deepEqual(batch.tickets[0].instructions, ['Meet Three in New.'])
  assert.deepEqual(batch.tickets[1].instructions, ['Meet Four in Home.'])
  assert.deepEqual(batch.tickets[2].reunion, ['Meet One in New.'])
  assert.ok(batch.tickets.every((t) => !t.legs.length && !t.presence.length))
  assert.deepEqual(
    selectTicketPlan(f.input, batch).tickets[0].instructions,
    batch.tickets[0].instructions
  )
  home.zone = '수원'
  assert.equal(ticketInputKey(f.input, 30), batch.inputKey)
  home.connectedAreas = []
  assert.notEqual(ticketInputKey(f.input, 30), batch.inputKey)
})

test('training uses fewest inbound legs and can depart from a faster different terminal', async () => {
  const f = fixture(
    ['A', 'X', 'T', 'U', 'Y', 'B'].map((id) => station(id)),
    [
      edge('A', 'X', 'walk', 5),
      edge('X', 'T', 'walk', 5),
      edge('T', 'B', 'walk', 5),
      edge('A', 'U', 'walk', 60),
      edge('U', 'Y', 'walk', 20),
      edge('Y', 'B', 'walk', 20)
    ],
    [area('Home', 'A'), area('New', 'B')],
    [person('Trainer', 'Home', 'New', { training: 'true' })]
  )
  f.input.trainerSettings = {
    id: 'trainers',
    location: 'T',
    additionalLocations: ['U'],
    arrivalBy: '10:00',
    trainingEnds: '15:00'
  }
  f.input.generalSettings = {
    ...load('src/shared/tickets.ts').defaultGeneralSettings,
    shortest: true
  }
  const batch = await f.run()
  const t = batch.tickets[0]
  assert.equal(t.training.location, 'U')
  assert.equal(t.training.afterLeg, 1)
  assert.equal(t.legs[1].origin, 'T')
  assert.equal(t.legs[1].arrival, 950)
  assert.ok(t.presence.some((p) => p.station === 'T' && p.start === 945))
  assert.equal(t.legs[1].departure, 945)
  f.input.trainerSettings.arrivalBy = '06:30'
  const other = (await f.run()).tickets[0]
  assert.equal(other.training.location, 'T')
  assert.equal(other.training.afterLeg, 2)
  f.input.areas[1].stations = ['U']
  const local = (await f.run()).tickets[0]
  assert.equal(local.training.departureLocation, 'U')
  assert.equal(local.presence.at(-1).station, 'U')
  assert.equal(local.presence.at(-1).start, 945)
})

test('trainers arrive by deadline, take an offsite gap, then depart at least 45 minutes after training', async () => {
  const f = fixture(
    [station('A'), station('T'), station('B')],
    [edge('A', 'T'), edge('T', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [person('Trainer', 'Home', 'New', { training: 'true' })],
    {
      'intercity-A>intercity-T': [row('06:00', '09:30'), row('09:00', '10:01')],
      'intercity-T>intercity-B': [
        row('15:30', '16:30'),
        row('15:45', '16:45'),
        row('16:00', '17:00')
      ]
    }
  )
  f.input.trainerSettings = {
    id: 'trainers',
    location: 'T',
    arrivalBy: '10:00',
    trainingEnds: '15:00'
  }
  let batch = await f.run(),
    t = batch.tickets[0]
  f.input.areas[0].connectedAreas = ['New']
  const linked = await f.run()
  assert.deepEqual(linked.tickets[0].legs, t.legs)
  assert.equal(t.legs[0].arrival, 570)
  assert.equal(t.legs[1].departure, 945)
  assert.equal(t.training.afterLeg, 1)
  assert.equal(t.training.ends, 900)
  assert.ok(!t.presence.some((p) => p.start < 900 && p.end > 600))
  assert.equal(validTicketBatch(batch), true)
  f.input.trainerSettings.arrivalBy = '09:00'
  batch = await f.run()
  assert.equal(batch.tickets[0].status, 'blocked')
})

test('second current companion is included and trainer staying in the same area still travels', async () => {
  const f = fixture(
    [station('A'), station('T')],
    [edge('A', 'T')],
    [area('Home', 'A')],
    [
      person('Trainer', 'Home', 'Home', {
        training: 'true',
        currentCompanion: 'One',
        secondCurrentCompanion: 'Two',
        newCompanion: 'One, Two'
      }),
      person('One', 'Home', 'Home', {
        currentCompanion: 'Trainer',
        secondCurrentCompanion: 'Two',
        newCompanion: 'Trainer, Two'
      }),
      person('Two', 'Home', 'Home', {
        currentCompanion: 'Trainer',
        secondCurrentCompanion: 'One',
        newCompanion: 'Trainer, One'
      })
    ],
    {
      'intercity-A>intercity-T': [row('07:00', '08:00')],
      'intercity-T>intercity-A': [row('16:00', '17:00')]
    }
  )
  f.input.trainerSettings = {
    id: 'trainers',
    location: 'T',
    arrivalBy: '10:00',
    trainingEnds: '15:00'
  }
  const t = (await f.run()).tickets[0]
  assert.deepEqual(t.currentCompanions, ['One', 'Two'])
  assert.equal(t.legs.length, 2)
  assert.notEqual(t.status, 'fighting')
})

test('incoming companion uses slower alternate arrival terminal to match stationary drop-off', async () => {
  const f = fixture(
    ['A', 'B', 'C', 'D'].map((s) => station(s)),
    [edge('A', 'B'), edge('C', 'A'), edge('C', 'D')],
    [area('Home', 'A', 'D'), area('Away', 'B'), area('Other', 'C')],
    [
      person('Stay', 'Home', 'Home', { currentCompanion: 'Leave', newCompanion: 'Arrive' }),
      person('Leave', 'Home', 'Away', { currentCompanion: 'Stay', newCompanion: 'Other' }),
      person('Arrive', 'Other', 'Home', { currentCompanion: 'Other', newCompanion: 'Stay' })
    ],
    {
      'intercity-A>intercity-B': [row('09:00', '10:00')],
      'intercity-C>intercity-D': [
        row('09:00', '10:00'),
        row('10:00', '11:00'),
        row('11:00', '12:00')
      ],
      'intercity-C>intercity-A': [row('11:00', '14:00')]
    }
  )
  const batch = await f.run()
  assert.equal(batch.tickets.find((t) => t.id === 'Arrive').legs.at(-1).destination, 'A')
  assert.ok(
    !batch.tickets
      .find((t) => t.id === 'Stay')
      .issues.some((s) => s.includes('different terminals'))
  )
})

test('linked drop-offs and pickups agree at both ends regardless of workbook order', async () => {
  const people = [
    person('HomeStay', 'Home', 'Home', { currentCompanion: 'Move', newCompanion: 'In' }),
    person('AwayStay', 'Away', 'Away', { currentCompanion: 'Out', newCompanion: 'Move' }),
    person('Move', 'Home', 'Away', { currentCompanion: 'HomeStay', newCompanion: 'AwayStay' }),
    person('In', 'Start', 'Home', { newCompanion: 'HomeStay' }),
    person('Out', 'Away', 'End', { currentCompanion: 'AwayStay' })
  ]
  for (const order of [people, [...people].reverse()]) {
    const f = fixture(
      ['S', 'A', 'B', 'X', 'Y', 'E'].map((id) => station(id)),
      [edge('S', 'B'), edge('A', 'X'), edge('B', 'Y'), edge('X', 'E'), edge('Y', 'E')],
      [area('Start', 'S'), area('Home', 'A', 'B'), area('Away', 'X', 'Y'), area('End', 'E')],
      order,
      {
        'intercity-S>intercity-B': [row('09:00', '10:00')],
        'intercity-A>intercity-X': [row('09:00', '10:00')],
        'intercity-B>intercity-Y': [row('10:00', '11:00')],
        'intercity-X>intercity-E': [row('09:00', '10:00')],
        'intercity-Y>intercity-E': [row('10:00', '11:00')]
      }
    )
    const batch = await f.run()
    const stops = (saved, id) =>
      saved.tickets.find((t) => t.id === id).presence.map((e) => e.station)
    assert.deepEqual(stops(batch, 'HomeStay'), ['B', 'B'])
    assert.deepEqual(stops(batch, 'AwayStay'), ['Y', 'Y'])
    const calls = f.calls.length
    const manual = selectTicketPlan(f.input, batch, 'Move', 0)
    assert.deepEqual(stops(manual, 'Move'), ['A', 'X'])
    assert.deepEqual(stops(manual, 'AwayStay'), ['X', 'X'])
    assert.match(
      manual.tickets.find((t) => t.id === 'HomeStay').issues.join(' '),
      /different terminals/
    )
    assert.equal(f.calls.length, calls)
  }
})

test('switching alternatives removes obsolete stationary-duty warnings', async () => {
  const f = fixture(
    ['A', 'B', 'C', 'D'].map((s) => station(s)),
    [edge('A', 'B'), edge('C', 'A'), edge('C', 'D')],
    [area('Home', 'A', 'D'), area('Away', 'B'), area('Other', 'C')],
    [
      person('Stay', 'Home', 'Home', { currentCompanion: 'Leave', newCompanion: 'Arrive' }),
      person('Leave', 'Home', 'Away', { currentCompanion: 'Stay', newCompanion: 'Other' }),
      person('Arrive', 'Other', 'Home', { currentCompanion: 'Other', newCompanion: 'Stay' })
    ],
    {
      'intercity-A>intercity-B': [row('09:00', '10:00')],
      'intercity-C>intercity-D': [row('10:00', '11:00')],
      'intercity-C>intercity-A': [row('11:00', '12:00')]
    }
  )
  const batch = await f.run(),
    c = batch.choices.find((c) => c.missionaryId === 'Arrive')
  const bad = c.plans.findIndex((p) => p.legs.at(-1).destination === 'D'),
    good = c.plans.findIndex((p) => p.legs.at(-1).destination === 'A')
  let next = selectTicketPlan(f.input, batch, 'Arrive', bad)
  assert.ok(
    next.tickets.find((t) => t.id === 'Stay').issues.some((s) => s.includes('different terminals'))
  )
  next = selectTicketPlan(f.input, next, 'Arrive', good)
  assert.ok(
    !next.tickets.find((t) => t.id === 'Stay').issues.some((s) => s.includes('different terminals'))
  )
})

test('trainer settings save and reload through the office database with field validation', () => {
  const { OfficeDatabase } = load('src/server/database/store.ts')
  const file = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'trainer-settings-')),
    'office.sqlite'
  )
  let db = new OfficeDatabase(file)
  const settings = { id: 'trainers', location: 'T', arrivalBy: '10:00', trainingEnds: '15:00' }
  const op = (value) => ({
    id: require('node:crypto').randomUUID(),
    changes: [{ id: 'planner-settings:trainers', kind: 'planner-settings', base: 0, value }]
  })
  assert.equal(db.commit(op({ ...settings, arrivalBy: '25:00' })).status, 400)
  assert.equal(db.commit(op({ ...settings, trainingEnds: '09:00' })).status, 400)
  assert.equal(db.commit(op({ ...settings, additionalLocations: ['T'] })).status, 400)
  settings.additionalLocations = ['U']
  assert.equal(db.commit(op(settings)).status, 200)
  db.db.close()
  db = new OfficeDatabase(file)
  assert.deepEqual(db.snapshot().records.find((r) => r.kind === 'planner-settings').value, settings)
  db.db.close()
})

test('numbered trainees join trainers without workbook rows, lookup errors or separate tickets', async () => {
  const f = fixture(
    ['A', 'T', 'B'].map((s) => station(s)),
    [edge('A', 'T'), edge('T', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [
      person('Trainer', 'Home', 'New', {
        training: 'true',
        currentCompanion: 'Other',
        newCompanion: 'Trainee1'
      }),
      person('Other', 'Home', 'New', {
        training: 'true',
        currentCompanion: 'Trainer',
        newCompanion: 'Trainee[2]'
      })
    ],
    {
      'intercity-A>intercity-T': [row('07:00', '08:00')],
      'intercity-T>intercity-B': [row('16:00', '17:00')]
    }
  )
  f.input.trainerSettings = {
    id: 'trainers',
    location: 'T',
    arrivalBy: '10:00',
    trainingEnds: '15:00'
  }
  const batch = await f.run()
  assert.equal(batch.inputKey, ticketInputKey(f.input, 30))
  assert.equal(batch.tickets.length, 2)
  assert.equal(batch.choices.length, 2)
  for (const t of batch.tickets) {
    assert.ok(t.reunion.some((s) => /Meet Trainee.*missionary training/.test(s)))
    assert.ok(!t.issues.some((s) => /Trainee|Manual review/.test(s)))
    assert.equal(t.legs.length, 2)
  }
  const next = selectTicketPlan(f.input, batch, 'Trainer', 0)
  assert.deepEqual(
    next.tickets.map((t) => t.reunion),
    batch.tickets.map((t) => t.reunion)
  )
  f.input.missionaries[0].cells.newCompanion = 'Unknown Person'
  assert.ok(
    (await f.run()).tickets[0].issues.some((s) => s.includes('Companion not found: Unknown Person'))
  )
})

test('new trios with one trainer require review on both existing missionaries and persist across plan switches', async () => {
  const f = fixture(
    ['A', 'T', 'B'].map((s) => station(s)),
    [edge('A', 'T'), edge('T', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [
      person('Trainer', 'Home', 'New', {
        training: 'true',
        currentCompanion: 'Other',
        newCompanion: 'Trainee1',
        secondNewCompanion: 'Other'
      }),
      person('Other', 'Home', 'New', {
        currentCompanion: 'Trainer',
        newCompanion: 'Trainer',
        secondNewCompanion: 'Trainee1'
      })
    ],
    {
      'intercity-T>intercity-B': [row('16:00', '17:00')],
      'intercity-A>intercity-T': [row('07:00', '08:00'), row('08:30', '09:30')]
    }
  )
  f.input.trainerSettings = {
    id: 'trainers',
    location: 'T',
    arrivalBy: '10:00',
    trainingEnds: '15:00'
  }
  const batch = await f.run()
  const assertReview = (b) => {
    assert.equal(b.tickets.length, 2)
    for (const t of b.tickets) {
      assert.ok(
        t.issues.includes('Manual review required: only one missionary in this trio is training.')
      )
      assert.ok(!t.issues.some((s) => s.includes('Companion not found: Trainee')))
      assert.notEqual(t.status, 'fighting')
    }
  }
  assertReview(batch)
  assertReview(selectTicketPlan(f.input, batch, 'Trainer', 1))
  f.input.missionaries[1].cells.training = 'true'
  assert.ok(
    (await f.run()).tickets.every((t) => !t.issues.some((s) => s.includes('only one missionary')))
  )
})

test('current trios with exactly one trainer also require manual review for every member', async () => {
  const f = fixture(
    [station('T')],
    [],
    [area('Home', 'T')],
    [
      person('Trainer', 'Home', 'Home', {
        training: 'true',
        currentCompanion: 'B',
        secondCurrentCompanion: 'C',
        newCompanion: 'Trainee1'
      }),
      person('B', 'Home', 'Home', {
        currentCompanion: 'Trainer',
        secondCurrentCompanion: 'C',
        newCompanion: 'C'
      }),
      person('C', 'Home', 'Home', {
        currentCompanion: 'Trainer',
        secondCurrentCompanion: 'B',
        newCompanion: 'B'
      })
    ]
  )
  f.input.trainerSettings = {
    id: 'trainers',
    location: 'T',
    arrivalBy: '10:00',
    trainingEnds: '15:00'
  }
  const batch = await f.run()
  for (const t of batch.tickets)
    assert.ok(t.issues.some((s) => s.includes('only one missionary in this trio')))
})

test('companions moving together share the intersection of departure windows and switch plans together', async () => {
  const f = fixture(
    ['A', 'B', 'C'].map((s) => station(s)),
    [edge('A', 'B'), edge('B', 'C')],
    [area('Home', 'A'), area('New', 'C')],
    [
      person('Early', 'Home', 'New', {
        currentCompanion: 'Later',
        newCompanion: 'Later',
        preferredDepartureStart: '08:30'
      }),
      person('Later', 'Home', 'New', {
        currentCompanion: 'Early',
        newCompanion: 'Early',
        preferredDepartureStart: '09:00'
      })
    ],
    {
      'intercity-A>intercity-B': [
        row('08:35', '09:00'),
        row('08:40', '09:05'),
        row('08:45', '09:10'),
        row('09:15', '10:00'),
        row('11:00', '12:00'),
        row('13:00', '14:00')
      ],
      'intercity-B>intercity-C': [
        row('10:30', '11:30'),
        row('12:30', '13:30'),
        row('14:30', '15:30')
      ]
    }
  )
  const batch = await f.run()
  assert.deepEqual(batch.tickets[0].legs, batch.tickets[1].legs)
  assert.equal(batch.tickets[0].legs[0].departure, 555)
  assert.equal(batch.choices[0].plans.length, 3)
  const calls = f.calls.length
  const next = selectTicketPlan(f.input, batch, 'Later', 2)
  assert.deepEqual(next.tickets[0].legs, next.tickets[1].legs)
  assert.equal(next.tickets[0].legs[1].departure, 870)
  assert.ok(next.tickets.every((t) => !t.issues.some((s) => s.includes('your times differ'))))
  assert.equal(f.calls.length, calls)
})

test('travelling trios use all departure windows without forcing incompatible windows or training duties', async () => {
  const f = fixture(
    [station('A'), station('B')],
    [edge('A', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [
      person('One', 'Home', 'New', {
        currentCompanion: 'Two',
        secondCurrentCompanion: 'Three',
        preferredDepartureStart: '08:30'
      }),
      person('Two', 'Home', 'New', {
        currentCompanion: 'One',
        secondCurrentCompanion: 'Three',
        preferredDepartureStart: '09:00'
      }),
      person('Three', 'Home', 'New', {
        currentCompanion: 'One',
        secondCurrentCompanion: 'Two',
        preferredDepartureStart: '10:00'
      })
    ],
    {
      'intercity-A>intercity-B': [
        row('08:30', '09:30'),
        row('09:30', '10:30'),
        row('10:30', '11:30')
      ]
    }
  )
  let batch = await f.run()
  assert.ok(batch.tickets.every((t) => t.legs[0].departure === 630))
  f.input.missionaries[0].cells.preferredDepartureEnd = '09:00'
  batch = await f.run()
  assert.equal(batch.tickets[0].legs[0].departure, 510)
  assert.equal(batch.tickets[2].legs[0].departure, 630)
  const changed = selectTicketPlan(f.input, batch, 'Three', 0)
  assert.equal(changed.tickets[0].legs[0].departure, 510)
})

test('each train alternative owns its notes; published dates and source warnings do not accumulate', async () => {
  const f = fixture(
    [station('A', 'train'), station('B', 'train')],
    [edge('A', 'B', 'train')],
    [area('Home', 'A'), area('New', 'B')],
    [person('Kim', 'Home', 'New')],
    {
      'train-A>train-B': Array.from({ length: 8 }, (_, i) =>
        row('09:00', '10:00', {
          service: 'KTX ' + i,
          departureDate: `2026-12-${String(10 + i).padStart(2, '0')}`
        })
      )
    }
  )
  const batch = await f.run()
  for (const p of batch.choices[0].plans) {
    assert.deepEqual(p.legs[0].notes, [`Published travel date: ${p.travelDate}.`])
  }
  const saved = structuredClone(batch)
  saved.choices[0].plans[0].legs[0].notes.push(...saved.choices[0].plans[0].legs[0].notes)
  assert.equal(selectTicketPlan(f.input, saved).tickets[0].legs[0].notes.length, 1)
})

test('trainers retain individual feasible inbound trips when the shared window has no service', async () => {
  const f = fixture(
    ['A', 'T', 'B'].map((s) => station(s)),
    [edge('A', 'T'), edge('T', 'B')],
    [area('Home', 'A'), area('New', 'B')],
    [
      person('Early', 'Home', 'New', {
        training: 'true',
        currentCompanion: 'Later',
        newCompanion: 'Trainee1',
        preferredDepartureStart: '06:00',
        preferredDepartureEnd: '07:00'
      }),
      person('Later', 'Home', 'New', {
        training: 'true',
        currentCompanion: 'Early',
        newCompanion: 'Trainee2',
        preferredDepartureStart: '07:00',
        preferredDepartureEnd: '09:00'
      })
    ],
    {
      'intercity-A>intercity-T': [row('06:30', '07:00'), row('08:30', '09:00')],
      'intercity-T>intercity-B': [row('16:00', '17:00')]
    }
  )
  f.input.trainerSettings = {
    id: 'trainers',
    location: 'T',
    arrivalBy: '10:00',
    trainingEnds: '15:00'
  }
  const batch = await f.run()
  assert.equal(batch.tickets[0].legs[0].departure, 390)
  assert.equal(batch.tickets[1].legs[0].departure, 510)
})

test('settings reorder travel modes, minimize elapsed time and respect individual windows', async () => {
  const f = fixture(
    [station('A'), station('B'), station('S', 'subway')],
    [edge('A', 'B'), edge('A', 'S', 'subway', 10), edge('S', 'B', 'subway', 10)],
    [area('Home', 'A'), area('New', 'B')],
    [person('Kim', 'Home', 'New')],
    {
      'intercity-A>intercity-B': [
        row('09:00', '11:00'),
        row('10:00', '11:00'),
        row('11:00', '13:00'),
        row('12:00', '12:10')
      ]
    }
  )
  const settings = (f.input.generalSettings = {
    ...load('src/shared/tickets.ts').defaultGeneralSettings,
    from: '10:00',
    until: '11:00'
  })
  const legs = async () => (await f.run()).tickets[0].legs
  assert.equal((await legs())[0].departure, 600)
  settings.shortest = true
  assert.equal((await legs()).length, 2)
  f.input.missionaries[0].cells.preferredDepartureEnd = '13:00'
  assert.equal((await legs())[0].departure, 720)
  settings.shortest = false
  f.input.connections.push(edge('A', 'B', 'subway', 120))
  settings.priority = ['subway', 'intercity', 'train']
  assert.equal((await legs())[0].method, 'subway')
})

test('departure warnings require the whole companionship to leave at known, differing times', () => {
  const { withDepartureWarnings, departureWarning } = load('src/shared/ticketPlanner.ts')
  const group = (times) => ({
    tickets: times.map((time, i) => ({
      name: String(i),
      currentCompanions: times.map((_, j) => String(j)).filter((n) => n !== String(i)),
      legs: time === undefined ? [] : [{ origin: String(i), departure: time, arrival: 600 }],
      issues: [],
      status: 'ready'
    }))
  })
  const saved = withDepartureWarnings(group([540, 541, 540]))
  assert.ok(saved.tickets.every((t) => t.issues.includes(departureWarning)))
  const hidden = withDepartureWarnings(saved, false)
  assert.ok(hidden.tickets.every((t) => !t.issues.length && t.status === 'ready'))
  assert.deepEqual(withDepartureWarnings(hidden), saved)
  for (const times of [
    [540, 540],
    [540, 541, undefined],
    [540, null]
  ])
    assert.ok(withDepartureWarnings(group(times)).tickets.every((t) => !t.issues.length))
})
