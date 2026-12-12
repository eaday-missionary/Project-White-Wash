/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Route data and sync tests. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { spawnSync } = require('node:child_process')

test('train station links ignore line suffixes and leave ambiguous names unresolved', async () => {
  const { matchTrainStation } = await import('../out-server/shared/stationMatching.js')
  const station = { id: 'existing', name: '수원역', mode: 'train', notes: 'Keep' }
  const match = matchTrainStation(station, [{ id: 'AS-T-test', name: '수원역 (고속철도)' }])
  assert.deepEqual(match, { ...station, sourceId: 'AS-T-test' })
  assert.equal(
    matchTrainStation({ ...station, name: '판교역' }, [
      { id: 'one', name: '판교역 (고속철도)' },
      { id: 'two', name: '판교역 장항선' }
    ]),
    null
  )
})

test('saved user route file preserves every exact line, station name, type and both directions', async () => {
  const { parseRouteFile, routeFileRecords } = await import('../out-server/shared/routeFile.js')
  const { connectionSection } = await import('../out-server/shared/routes.js')
  const file = parseRouteFile(
    JSON.parse(fs.readFileSync('data/route-planner-connections.json', 'utf8'))
  )
  const lines = fs.readFileSync('data/route-connections.txt', 'utf8').split(/\r?\n/).filter(Boolean)
  assert.deepEqual(
    file.connections.map((c) => c.name),
    lines
  )
  assert.equal(file.stations.length, 52)
  assert.equal(file.connections.length, 132)
  const stations = new Map(file.stations.map((station) => [station.id, station.name]))
  const counts = { intercity: 0, train: 0, subway: 0, walk: 0 }
  const symbols = { intercity: '-', train: '#', subway: '+', walk: '=' }
  for (const connection of file.connections) {
    assert.equal(connection.bidirectional, true)
    assert.equal(
      connection.name,
      stations.get(connection.origin) +
        symbols[connection.method] +
        stations.get(connection.destination)
    )
    counts[connectionSection(connection.method)]++
  }
  assert.deepEqual(counts, { intercity: 97, train: 8, subway: 21, walk: 6 })
  assert.ok(file.stations.some((station) => station.name === '안성종합'))
  assert.ok(!file.stations.some((station) => station.name === '안성종합버스터미널'))
  const saved = routeFileRecords(file, [])
  assert.equal(saved.length, 184)
  assert.deepEqual(routeFileRecords(file, saved), [])
  assert.throws(() => parseRouteFile({ ...file, stations: [] }), /missing stations/)
  assert.throws(
    () =>
      parseRouteFile({ ...file, connections: [{ ...file.connections[0], bidirectional: false }] }),
    /Invalid/
  )
})

test('file merges reuse exact existing station names without mutating records or adding reverse duplicates', async () => {
  const { parseRouteFile, routeFileRecords } = await import('../out-server/shared/routeFile.js')
  const file = parseRouteFile(
    JSON.parse(fs.readFileSync('data/route-planner-connections.json', 'utf8'))
  )
  const first = file.connections[0]
  const origin = file.stations.find((station) => station.id === first.origin)
  const existing = [
    {
      id: 'route-station:custom',
      kind: 'route-station',
      revision: 3,
      value: { ...origin, id: 'custom', notes: 'Keep this note' }
    },
    {
      id: 'route-connection:reverse',
      kind: 'route-connection',
      revision: 2,
      value: {
        ...first,
        id: 'reverse',
        name: undefined,
        origin: first.destination,
        destination: 'custom'
      }
    }
  ]
  const before = JSON.stringify(existing)
  const records = routeFileRecords(file, existing)
  assert.equal(JSON.stringify(existing), before)
  assert.ok(!records.some((record) => record.id === `route-station:${origin.id}`))
  const merged = records.find((record) => record.id === 'route-connection:reverse').value
  assert.equal(merged.name, first.name)
  assert.equal(merged.destination, 'custom')
})

test('one-time local import saves normal editable records and a durable pending sync queue', () => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-route-import-'))
  const args = [
    'scripts/import-route-planner.cjs',
    'data/route-planner-connections.json',
    '--local-profile',
    profile
  ]
  const run = (...extra) => spawnSync(process.execPath, [...args, ...extra], { encoding: 'utf8' })
  assert.equal(run().status, 0)
  assert.equal(fs.existsSync(path.join(profile, 'route-planner-records.json')), false)
  assert.equal(run('--apply').status, 0)
  const cache = JSON.parse(
    fs.readFileSync(path.join(profile, 'route-planner-records.json'), 'utf8')
  )
  assert.equal(cache.records.length, 184)
  assert.equal(cache.pending.length, 184)
  assert.equal(
    cache.pending.every((change) => change.base === 0),
    true
  )
  assert.equal(run('--apply').status, 0)
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(profile, 'route-planner-records.json'), 'utf8')),
    cache
  )
})

test('office import backs up and saves matching local revisions without queuing duplicate creates', async () => {
  const { OfficeDatabase } = await import('../out-server/server/database/store.js')
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-route-office-'))
  const config = { database: path.join(root, 'office.sqlite'), backups: path.join(root, 'backups') }
  const configPath = path.join(root, 'config.json')
  const profile = path.join(root, 'profile')
  fs.writeFileSync(configPath, JSON.stringify(config))
  const db = new OfficeDatabase(config.database)
  try {
    const run = spawnSync(
      process.execPath,
      [
        'scripts/import-route-planner.cjs',
        'data/route-planner-connections.json',
        configPath,
        '--apply',
        '--local-profile',
        profile
      ],
      { encoding: 'utf8' }
    )
    assert.equal(run.status, 0, run.stderr)
    const cache = JSON.parse(
      fs.readFileSync(path.join(profile, 'route-planner-records.json'), 'utf8')
    )
    assert.equal(cache.records.length, 184)
    assert.equal(
      cache.records.every((record) => record.revision === 1),
      true
    )
    assert.deepEqual(cache.pending, [])
    assert.equal(cache.officeId, db.snapshot().officeId)
    assert.deepEqual(cache.records, db.snapshot().records)
    assert.equal(fs.readdirSync(config.backups).length, 1)
  } finally {
    db.db.close()
  }
})
