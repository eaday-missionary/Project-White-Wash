/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Pure output fixtures; no real planner data or website requests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const Module = require('node:module')
const fs = require('node:fs')
const path = require('node:path')
const ts = require('typescript')
function load(entry) {
  entry = path.resolve(entry)
  const mod = new Module(entry, module)
  mod.paths = module.paths
  const original = mod.require.bind(mod)
  mod.require = (id) =>
    id.startsWith('.')
      ? load(path.resolve(path.dirname(entry), id).replace(/\.js$/, '') + '.ts')
      : original(id)
  mod._compile(
    ts.transpileModule(fs.readFileSync(entry, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
    }).outputText,
    entry
  )
  return mod.exports
}
const { finalTicketOutput, ticketList } = load('src/shared/ticketOutput.ts')
const stations = [
  { id: 'a', name: '출발터미널', mode: 'intercity' },
  { id: 'b', name: '도착터미널', mode: 'intercity' },
  { id: 's', name: '출발지하철역', mode: 'subway' },
  { id: 'r', name: '수원역 (고속철도)/(지하철)', mode: 'train' }
]
const leg = (patch = {}) => ({
  connectionId: 'ab',
  origin: 'a',
  destination: 'b',
  method: 'intercity',
  departure: 540,
  arrival: 600,
  untimed: false,
  notes: [],
  ...patch
})
const ticket = (name, patch = {}) => ({
  id: name,
  name,
  currentArea: '수지',
  newArea: '천안',
  currentCompanions: [],
  newCompanions: [],
  status: 'ready',
  legs: [leg()],
  presence: [],
  meetups: [],
  instructions: [],
  reunion: [],
  issues: [],
  ...patch
})
const batch = (...tickets) => ({ id: 'current', tickets })
const warning = 'WARNING! Please make sure your bus card is charged before you travel!'

test('zone preference regroups the same tickets live, including custom areas', () => {
  const saved = batch(
    ticket('One'),
    ticket('Two', { currentArea: 'Custom', newArea: '정읍' }),
    ticket('Three', { currentArea: 'Outside', newArea: 'Unknown' })
  )
  const areas = [{ name: 'Custom', zone: '대전' }]
  const current = finalTicketOutput(saved, stations, [], undefined, areas)
  assert.match(
    current,
    /=== 경기 ===.*수지.*One.*=== 대전 ===.*Custom.*Two.*=== Unassigned ===.*Three/s
  )
  const next = finalTicketOutput(saved, stations, [], undefined, areas, 'newArea')
  assert.match(next, /=== 청주 ===.*천안.*One.*=== 전주 ===.*정읍.*Two.*=== Unassigned ===.*Three/s)
  assert.doesNotMatch(next, /=== 경기 ===/)
})
test('groups by zone then Korean starting-area order, keeping current pairs and trios adjacent', () => {
  const output = finalTicketOutput(
    batch(
      ticket('Y', { currentCompanions: ['C', 'A'] }),
      ticket('B'),
      ticket('Other area', { currentArea: '공주' }),
      ticket('C', { currentCompanions: ['A', 'Y'] }),
      ticket('A', { currentCompanions: ['C', 'Y'] }),
      ticket('Another pair 2', { currentCompanions: ['Another pair 1'] }),
      ticket('Another pair 1')
    ),
    stations
  )
  const names = output
    .split('\n')
    .filter((line) =>
      ['A', 'B', 'C', 'Y', 'Other area', 'Another pair 1', 'Another pair 2'].includes(line)
    )
  assert.deepEqual(names, ['A', 'C', 'Y', 'Another pair 1', 'Another pair 2', 'B', 'Other area'])
  assert.equal(
    (output.match(/------------------------- 수지 -------------------------/g) || []).length,
    1
  )
  assert.ok(!output.includes('------------------------- 천안'))
})

test('prints travel, purchase warnings and reunion details without summaries, sources, meetups or review notices', () => {
  const output = finalTicketOutput(
    batch(
      ticket('Kim Test', {
        legs: [
          leg({
            inPersonTicket: true,
            service: '우등',
            fare: 9000,
            duration: '01:00',
            notes: ['Published travel date: 2026-12-11.', 'Timetable warning'],
            source: { sourceUrl: 'https://transportation.asamaru.net/', fetchedAt: 'SECRET SOURCE' }
          })
        ],
        instructions: ['Travel to 출발터미널 with Lee Test.', 'Arrive by 08:30.'],
        reunion: ['Meet Park Test at 도착터미널 at 10:00. Pickup needs review.'],
        meetups: [{ name: 'Visiting Test' }],
        issues: [
          'Manual review required: only one missionary in this trio is training.',
          'departure time is different from your current companion'
        ]
      })
    ),
    stations
  )
  assert.match(output, /Kim Test\n\nTravel to 출발터미널 with Lee Test\./)
  assert.match(output, /WARNING! You must purchase tickets in person at 출발터미널/)
  assert.match(output, /Departure location: 출발터미널\nDeparture time: 09:00/)
  assert.match(output, /Arrival location: 도착터미널\nArrival time: 10:00/)
  assert.match(output, /Meet Park Test at 도착터미널 at 10:00\./)
  assert.match(output, /departure time is different from your current companion/)
  assert.doesNotMatch(
    output,
    /review|published|timetable|SECRET SOURCE|Visiting Test|우등|9000|01:00|Current companions?:|New companions?:|천안/i
  )
})

test('puts the exact bus-card warning below the name for any subway leg and omits subway times', () => {
  const output = finalTicketOutput(
    batch(
      ticket('Subway Traveler', {
        legs: [
          leg(),
          leg({
            method: 'subway',
            origin: 'b',
            destination: 's',
            untimed: true,
            departure: 630,
            arrival: 650
          })
        ]
      })
    ),
    stations
  )
  assert.ok(output.includes(`Subway Traveler\n${warning}\n\n`))
  assert.equal(output.split(warning).length - 1, 1)
  const subway = output.split('Leg 2')[1]
  assert.match(subway, /Departure location: 도착터미널\nArrival location: 출발지하철역/)
  assert.doesNotMatch(subway, /Departure time|Arrival time|10:30|10:50/)
  const train = finalTicketOutput(
    batch(
      ticket('Train Traveler', {
        legs: [leg({ origin: 'r', method: 'train' })]
      })
    ),
    stations
  )
  assert.ok(!train.includes(warning), 'A train using a dual-mode station is not a subway ride')
  assert.match(train, /Departure time: 09:00/)
  const walk = finalTicketOutput(
    batch(
      ticket('Walking Traveler', {
        legs: [leg({ origin: 's', method: 'walk', untimed: true })]
      })
    ),
    stations
  )
  assert.ok(!walk.includes(warning), 'Walking from a subway station is not a subway ride')
})

test('places training between inbound and outbound legs and keeps trainee reunion text', () => {
  const output = finalTicketOutput(
    batch(
      ticket('Trainer', {
        training: { afterLeg: 1, arrivalBy: 600, ends: 900, location: 'b' },
        legs: [leg(), leg({ origin: 'b', destination: 'a', departure: 945, arrival: 1020 })],
        reunion: ['Meet Trainee1 at missionary training, then travel to 천안 together.'],
        issues: ['Manual review required.']
      })
    ),
    stations
  )
  assert.ok(output.indexOf('Leg 1') < output.indexOf('Missionary training'))
  assert.ok(output.indexOf('Missionary training') < output.indexOf('Leg 2'))
  assert.match(output, /수지 church building before 10:45/)
  assert.match(output, /Training until 15:00/)
  assert.match(output, /Departure time: 15:45/)
  assert.match(output, /Meet Trainee1/)
  assert.doesNotMatch(output, /review/i)
})

test('handles stationary companionships, blocked tickets and unknown arrival times without invented details', () => {
  assert.equal(finalTicketOutput(undefined, stations), '')
  assert.equal(finalTicketOutput(batch(), stations), '')
  const output = finalTicketOutput(
    batch(
      ticket('Staying', {
        status: 'fighting',
        legs: [],
        instructions: ['Do not print'],
        issues: ['Review']
      }),
      ticket('Blocked', { status: 'blocked', legs: [], issues: ['Mandatory review'] }),
      ticket('Unknown arrival', { legs: [leg({ arrival: null })] })
    ),
    stations
  )
  assert.match(output, /Staying\n\n화이팅!/)
  assert.match(output, /Blocked\n\nTravel schedule unavailable\./)
  assert.match(output, /Arrival time: TBD/)
  assert.doesNotMatch(output, /review|Do not print/i)
})

test('reflects changed selected tickets and companion pickup notes, without mutating saved records', () => {
  const saved = batch(
    ticket('Traveler'),
    ticket('Escort', {
      legs: [],
      reunion: ['Meet Traveler at 도착터미널 at 10:00.']
    })
  )
  const before = structuredClone(saved)
  const first = finalTicketOutput(saved, stations)
  assert.deepEqual(saved, before)
  saved.tickets[0].legs[0].departure = 840
  saved.tickets[0].legs[0].arrival = 900
  saved.tickets[1].reunion = ['Meet Traveler at 도착터미널 at 15:00.']
  const next = finalTicketOutput(saved, stations)
  assert.notEqual(next, first)
  assert.match(next, /Departure time: 14:00/)
  assert.match(next, /Meet Traveler at 도착터미널 at 15:00\./)
  assert.doesNotMatch(next, /10:00/)
})

test('ticket list counts selected rides across legs and excludes other travel', () => {
  const list = ticketList(
    batch(
      ticket('A', { legs: [leg(), leg({ method: 'train' }), leg({ method: 'subway' })] }),
      ticket('B')
    ),
    stations
  )
  assert.equal(
    list,
    'Intercity Bus\n09:00  출발터미널  →  10:00  도착터미널  × 2\n\nTrain\n09:00  출발터미널  →  10:00  도착터미널'
  )
})
test('titles apply to headings and pickup notes, with custom staying message', () => {
  const text = finalTicketOutput(
    batch(
      ticket('Ann Lane', { reunion: ['Meet Ethan Day.'] }),
      ticket('Ethan Day', { status: 'fighting' })
    ),
    stations,
    [
      { id: 'Ann Lane', cells: { title: 'Sister', lastName: 'Lane' } },
      { id: 'Ethan Day', cells: { lastName: 'Day' } }
    ],
    'Stay here!'
  )
  assert.match(text, /Sister Lane/)
  assert.match(text, /Meet Elder Day/)
  assert.match(text, /Elder Day\n\nStay here!/)
})
