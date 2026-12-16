const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { randomUUID } = require('node:crypto')
const software = (id, name = id) => ({
  id: 'software:' + id,
  kind: 'software',
  value: { id, name, category: 'Office', description: '', url: 'https://example.com' },
  base: 0
})
const operation = (...changes) => ({ id: randomUUID(), changes })

test('shared attachments accept App-content references without allowing nested paths', async () => {
  const { filename, tutorial } = await import('../out-server/shared/office.js')
  for (const value of ['image.png', 'App-content/image.png', 'App-content/video.webm']) {
    assert.equal(filename(value), true, value)
  }
  for (const value of [
    '../image.png',
    'App-content/../image.png',
    'App-content/sub/image.png',
    'other/image.png'
  ]) {
    assert.equal(filename(value), false, value)
  }
  assert.equal(
    tutorial({
      id: 'media',
      title: 'Media',
      category: 'Test',
      summary: '',
      estimatedMinutes: 1,
      videoFile: 'App-content/video.webm',
      steps: [{ title: 'Step', body: 'Instructions', imageFiles: ['App-content/image.png'] }]
    }),
    true
  )
})

test('node information and tutorial files sync safely alongside legacy data', async () => {
  const { validValue } = await import('../out-server/shared/office.js')
  const check = (information) =>
    validValue('node', { id: 'x', label: 'X', children: [], information })
  const file = { name: 'Meeting notes.pdf', stored: randomUUID() + '.pdf' }
  const blocks = [
    { kind: 'text', value: 'Hello' },
    { kind: 'file', value: file }
  ]
  const info = { format: 'information', title: '', blocks }
  assert.ok(check(info))
  assert.ok(
    check({
      format: 'timeline',
      steps: ['Hello', { body: 'World', links: ['https://example.com'] }]
    })
  )
  assert.ok(
    check({
      format: 'tutorial',
      tutorial: {
        id: 'x',
        title: 'Guide',
        category: 'Test',
        summary: '',
        estimatedMinutes: 2,
        files: [file],
        steps: [{ title: 'Custom', body: 'Body', files: [file] }]
      }
    })
  )
  assert.equal(check({ ...info, blocks: [{ kind: 'link', value: 'file:///private' }] }), false)
  file.stored = '../private'
  assert.equal(check(info), false)
})

test('ordered tutorial blocks and optional titles validate with legacy fields and zero minutes', async () => {
  const { tutorial, validBlocks } = await import('../out-server/shared/office.js')
  const blocks = [
    { kind: 'text', title: 'Reminder', value: 'Check the cable' },
    { kind: 'image', title: '', value: 'image.png' },
    { kind: 'link', title: 'Guide', value: 'https://example.com' },
    { kind: 'video', value: 'App-content/video.webm' },
    {
      kind: 'file',
      title: 'Spreadsheet',
      value: { name: 'data.csv', stored: randomUUID() + '.csv' }
    }
  ]
  const saved = {
    id: 'x',
    title: 'Guide',
    category: 'Test',
    summary: '',
    estimatedMinutes: 0,
    steps: [{ title: 'Step 1', body: 'Instructions', links: ['https://example.com/old'], blocks }]
  }
  assert.equal(tutorial(saved), true)
  assert.equal(tutorial({ ...saved, estimatedMinutes: -1 }), false)
  assert.equal(validBlocks([{ kind: 'text', value: 'Note', title: 42 }]), false)
  assert.equal(validBlocks([{ kind: 'link', value: 'file:///private' }]), false)
  assert.equal(validBlocks([{ kind: 'image', value: '../private.png' }]), false)
  assert.equal(
    tutorial({
      ...saved,
      steps: [
        {
          ...saved.steps[0],
          blocks: [{ kind: 'file', value: { name: 'file.csv', stored: '../private' } }]
        }
      ]
    }),
    false
  )
})

test('transfer planner records share, validate, delete and reject concurrent overwrites', async () => {
  const db = await database()
  const row = {
    id: 'missionary:a',
    kind: 'missionary',
    value: { id: 'a', cells: { firstName: '민수', currentCompanion: 'Kim', newArea: '수지' } },
    base: 0
  }
  const column = {
    id: 'planner-column:notes',
    kind: 'planner-column',
    value: { id: 'notes', label: 'Notes' },
    base: 0
  }
  const schedule = {
    id: 'schedule:bus',
    kind: 'schedule',
    value: {
      id: 'bus',
      mode: 'bus',
      name: 'Intercity',
      origin: 'Seoul',
      destination: 'Suwon',
      notes: '',
      times: [{ id: 'morning', departure: '08:00', arrival: '09:00', nextDay: false }]
    },
    base: 0
  }
  try {
    assert.equal(db.commit(operation(row, column, schedule)).status, 200)
    assert.equal(db.snapshot().records.length, 3)
    assert.equal(
      db.commit(
        operation({
          ...row,
          base: 1,
          value: { ...row.value, cells: { ...row.value.cells, newArea: '대전' } }
        })
      ).status,
      200
    )
    assert.equal(db.commit(operation({ ...row, base: 1 })).status, 409)
    for (const mode of ['train', 'subway']) {
      const id = `schedule:${mode}`
      assert.equal(
        db.commit(operation({ ...schedule, id, value: { ...schedule.value, id: mode, mode } }))
          .status,
        200
      )
    }
    for (const times of [
      [{ id: 'bad', departure: '25:00', arrival: '', nextDay: false }],
      [{ id: 'bad', departure: '', arrival: '12:80', nextDay: false }],
      [schedule.value.times[0], schedule.value.times[0]]
    ]) {
      assert.equal(
        db.commit(operation({ ...schedule, base: 1, value: { ...schedule.value, times } })).status,
        400
      )
    }
    assert.equal(
      db.commit(operation({ ...row, base: 2, value: { id: 'a', cells: { firstName: 42 } } }))
        .status,
      400
    )
    assert.equal(
      db.commit(operation({ ...row, base: 2, value: null }, { ...schedule, base: 1, value: null }))
        .status,
      200
    )
    assert.equal(db.snapshot().records.find((r) => r.id === row.id).value, null)
    assert.equal(db.snapshot().records.find((r) => r.id === column.id).value.label, 'Notes')
  } finally {
    db.db.close()
  }
})
test('in-person ticket preferences validate, persist and survive route-file/cache round trips', async () => {
  const db = await database()
  const station = {
    id: 'route-station:terminal',
    kind: 'route-station',
    base: 0,
    value: {
      id: 'terminal',
      name: '전주시외버스공용터미널',
      mode: 'intercity',
      notes: '',
      inPersonTicket: true
    }
  }
  try {
    assert.equal(db.commit(operation(station)).status, 200)
    const { parseRouteCache, parseRouteFile } = await import('../out-server/shared/routeFile.js')
    const snapshot = db.snapshot()
    const cache = parseRouteCache(
      JSON.parse(
        JSON.stringify({
          version: 1,
          records: snapshot.records,
          pending: [],
          officeId: snapshot.officeId,
          savedAt: Date.now()
        })
      )
    )
    assert.equal(cache.records[0].value.inPersonTicket, true)
    assert.equal(
      parseRouteFile(
        JSON.parse(
          JSON.stringify({
            format: 'white-wash-route-planner',
            version: 1,
            stations: [cache.records[0].value],
            connections: []
          })
        )
      ).stations[0].inPersonTicket,
      true
    )
    for (const inPersonTicket of [null, 0, 1, 'true', 'false'])
      assert.equal(
        db.commit(operation({ ...station, base: 1, value: { ...station.value, inPersonTicket } }))
          .status,
        400
      )
    assert.equal(
      db.commit(
        operation({ ...station, base: 1, value: { ...station.value, inPersonTicket: false } })
      ).status,
      200
    )
    assert.equal(db.snapshot().records[0].value.inPersonTicket, false)
  } finally {
    db.db.close()
  }
})
async function database() {
  const { OfficeDatabase } = await import('../out-server/server/database/store.js')
  return new OfficeDatabase(':memory:')
}
test('office excludes local preferences and saves linked areas without requiring terminals', async () => {
  const db = await database()
  const { defaultGeneralSettings } = await import('../out-server/shared/tickets.js')
  const area = (id, name, linked) => ({
    id: 'route-area:' + id,
    kind: 'route-area',
    base: 0,
    value: { id, name, notes: '', zone: '경기', connectedAreas: [linked], stations: [] }
  })
  const settings = {
    id: 'planner-settings:general',
    kind: 'planner-settings',
    base: 0,
    value: { ...defaultGeneralSettings, zoneBy: 'newArea' }
  }
  try {
    const a = area('a', '수지', 'b'),
      b = area('b', '분당', 'a')
    assert.equal(db.commit(operation({ ...a, value: { ...a.value, zone: 'Invalid' } })).status, 400)
    assert.equal(db.commit(operation(area('a', '수지', 'a'))).status, 400)
    assert.equal(db.commit(operation(settings)).status, 400)
    assert.equal(db.commit(operation(a, b)).status, 200)
    const records = db.snapshot().records
    assert.deepEqual(records.find((r) => r.id === a.id).value, a.value)
    assert.ok(!records.some((r) => r.kind === 'planner-settings'))
  } finally {
    db.db.close()
  }
})
test('route planner records validate, reject one-way links and save cleanup as one transaction', async () => {
  const db = await database()
  const station = {
    id: 'route-station:a',
    kind: 'route-station',
    base: 0,
    value: { id: 'a', name: '수지구청역', mode: 'subway', notes: '' }
  }
  const connection = {
    id: 'route-connection:c',
    kind: 'route-connection',
    base: 0,
    value: {
      id: 'c',
      origin: 'a',
      destination: 'b',
      method: 'subway',
      bidirectional: true,
      minutes: 25,
      notes: ''
    }
  }
  const area = {
    id: 'route-area:s',
    kind: 'route-area',
    base: 0,
    value: { id: 's', name: '수지', stations: ['a'], notes: '' }
  }
  try {
    assert.equal(db.commit(operation(station, connection, area)).status, 200)
    for (const value of [
      { ...connection.value, bidirectional: false },
      { ...connection.value, origin: 'b' },
      { ...connection.value, minutes: -1 },
      { ...connection.value, minutes: 2.5 },
      { ...connection.value, method: 'invalid' }
    ])
      assert.equal(db.commit(operation({ ...connection, base: 1, value })).status, 400)
    assert.equal(
      db.commit(operation({ ...area, base: 1, value: { ...area.value, stations: ['a', 'a'] } }))
        .status,
      400
    )
    assert.equal(
      db.commit(operation({ ...station, base: 1, value: { ...station.value, mode: 'plane' } }))
        .status,
      400
    )
    assert.equal(
      db.commit(operation({ ...station, base: 1, value: { ...station.value, name: '수지구청' } }))
        .status,
      200
    )
    // A stale station deletion cannot partially remove its connections or area access.
    const cleanup = [
      { ...station, base: 1, value: null },
      { ...connection, base: 1, value: null },
      { ...area, base: 1, value: { ...area.value, stations: [] } }
    ]
    assert.equal(db.commit(operation(...cleanup)).status, 409)
    assert.ok(db.snapshot().records.find((r) => r.id === connection.id).value)
    assert.equal(db.commit(operation({ ...cleanup[0], base: 2 }, ...cleanup.slice(1))).status, 200)
    assert.equal(db.snapshot().records.find((r) => r.id === connection.id).value, null)
    assert.deepEqual(db.snapshot().records.find((r) => r.id === area.id).value.stations, [])
  } finally {
    db.db.close()
  }
})
function loadTS(filename, globals = {}) {
  const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText
  const module = { exports: {} }
  const customRequire = (id) =>
    id.endsWith('shared/office')
      ? loadTS('src/shared/office.ts')
      : ['./tickets.js', './routes.js'].includes(id)
        ? loadTS('src/shared/' + path.basename(id, '.js') + '.ts')
        : require(id)
  vm.runInNewContext(
    source,
    {
      module,
      exports: module.exports,
      require: customRequire,
      console,
      crypto: { randomUUID },
      URL,
      structuredClone,
      ...globals
    },
    { filename }
  )
  return module.exports
}
test('local route queues sync on office enable, survive offline saves, and preserve conflict baselines', async () => {
  const db = await database()
  const saved = new Map()
  let online = true
  const { OfficeClient } = loadTS('src/renderer/src/data/officeClient.ts', {
    localStorage: {
      getItem: (key) => saved.get(key) ?? null,
      setItem: (key, value) => saved.set(key, value)
    },
    window: {
      api: {
        office: {
          request: async (_route, operation) => {
            if (!online) throw Error('Offline')
            return db.commit(operation)
          }
        }
      }
    }
  })
  const record = {
    id: 'route-station:local',
    kind: 'route-station',
    revision: 0,
    value: { id: 'local', name: '안성종합', mode: 'intercity', notes: '' }
  }
  const cache = {
    version: 1,
    records: [record],
    pending: [{ id: record.id, kind: record.kind, value: record.value, base: 0 }],
    officeId: '',
    savedAt: Date.now()
  }
  try {
    const client = new OfficeClient('route-test')
    assert.equal(client.restoreRouteChanges(cache), false)
    client.snapshot = db.snapshot()
    assert.equal(client.restoreRouteChanges(cache), true)
    online = false
    await assert.rejects(client.save(), /Offline/)
    assert.equal(client.pending.length, 1)
    const reopened = new OfficeClient('route-test')
    assert.equal(reopened.pending.length, 1)
    online = true
    await reopened.save()
    assert.equal(reopened.pending.length, 0)
    assert.equal(db.snapshot().records[0].value.name, '안성종합')
    assert.equal(reopened.restoreRouteChanges(cache), true)
    assert.equal(
      reopened.pending.length,
      0,
      'Already synced local records must not be uploaded again'
    )
    db.commit(
      operation({
        id: record.id,
        kind: record.kind,
        base: 1,
        value: { ...record.value, notes: 'Remote update' }
      })
    )
    const dirty = {
      ...cache,
      officeId: db.snapshot().officeId,
      pending: [{ ...cache.pending[0], base: 1, value: { ...record.value, notes: 'Local update' } }]
    }
    reopened.snapshot = db.snapshot()
    reopened.restoreRouteChanges(dirty)
    assert.equal(reopened.pending[0].base, 1)
    await assert.rejects(reopened.save(), /Another person/)
    assert.equal(db.snapshot().records[0].value.notes, 'Remote update')
    assert.equal(reopened.pending.length, 1)
    assert.throws(
      () => reopened.restoreRouteChanges({ ...dirty, officeId: 'different-office' }),
      /different office/
    )
  } finally {
    db.db.close()
  }
})
test('standalone changes replace an older queued local edit while retaining the original conflict baseline', () => {
  const { OfficeClient } = loadTS('src/renderer/src/data/officeClient.ts', {
    localStorage: { getItem: () => null, setItem: () => {} }
  })
  const client = new OfficeClient('route-pending-test')
  client.snapshot = { officeId: 'same-office', cursor: 1, records: [] }
  const older = {
    id: 'route-area:local',
    kind: 'route-area',
    base: 0,
    value: { id: 'local', name: 'Local area', stations: [], notes: 'Older offline office edit' }
  }
  client.pending = [older]
  const newer = { ...older, value: { ...older.value, notes: 'Newer standalone edit' } }
  client.restoreRouteChanges({
    version: 1,
    records: [],
    pending: [newer],
    officeId: 'same-office',
    savedAt: 1
  })
  assert.equal(client.pending.length, 1)
  assert.equal(client.pending[0].value.notes, 'Newer standalone edit')
  assert.equal(client.pending[0].base, 0)
  assert.throws(
    () =>
      client.restoreRouteChanges({
        version: 1,
        records: [],
        pending: [{ ...older, base: 2 }],
        officeId: 'same-office',
        savedAt: 2
      }),
    /different office revisions/
  )
  assert.equal(client.pending[0].value.notes, 'Newer standalone edit')
})

test('independent saves, same-record conflict, idempotent retry and rejected ID reuse', async () => {
  const db = await database()
  try {
    const first = operation(software('a'))
    assert.equal(db.commit(first).status, 200)
    assert.equal(db.commit(first).body.cursor, 1)
    assert.equal(db.commit({ ...first, changes: [software('b')] }).status, 400)
    assert.equal(db.commit(operation(software('b'))).status, 200)
    assert.equal(db.commit(operation({ ...software('a', 'new'), base: 1 })).status, 200)
    const conflict = db.commit(operation({ ...software('a', 'stale'), base: 1 }))
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.latest.records.find((r) => r.id === 'software:a').value.name, 'new')
  } finally {
    db.db.close()
  }
})
test('validation, transactional graph moves/deletions and concurrent child creation', async () => {
  const db = await database()
  const node = (id, children = [], base = 0) => ({
    id: 'node:' + id,
    kind: 'node',
    value: { id, label: id, children },
    base
  })
  const roots = (children, base = 0) => ({
    id: 'roots:tree',
    kind: 'roots',
    value: { children },
    base
  })
  try {
    assert.equal(
      db.commit(
        operation({
          ...software('bad'),
          value: { ...software('bad').value, url: 'javascript:bad' }
        })
      ).status,
      400
    )
    assert.equal(
      db.commit(operation({ ...node('bad'), value: { id: 'bad', label: '', children: [] } }))
        .status,
      400
    )
    assert.equal(
      db.commit(operation(roots(['node:a']), node('a', ['node:b']), node('b'))).status,
      200
    )
    const before = db.snapshot()
    assert.throws(() => db.commit(operation(node('b', ['node:a'], 1))), /cycle|duplicate/)
    assert.deepEqual(db.snapshot(), before)
    // Another client creates a child under b; stale ancestor deletion must conflict.
    assert.equal(db.commit(operation(node('b', ['node:c'], 1), node('c'))).status, 200)
    assert.equal(
      db.commit(
        operation(
          roots([], 1),
          { ...node('a'), value: null, base: 1 },
          { ...node('b'), value: null, base: 1 }
        )
      ).status,
      409
    )
    assert.equal(db.commit(operation(roots(['node:a', 'node:b'], 1), node('a', [], 1))).status, 200)
    assert.equal(db.snapshot().records.find((r) => r.id === 'node:b').value.children[0], 'node:c')
  } finally {
    db.db.close()
  }
})
test('migration initializes once, consistent backups restore revisions and receipts', async () => {
  const { OfficeDatabase } = await import('../out-server/server/database/store.js')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-backup-'))
  const db = await database()
  let restored
  try {
    const op = { ...operation(software('seed')), initialize: true }
    assert.equal(db.commit(op).status, 200)
    assert.equal(db.commit(op).status, 200)
    assert.equal(db.commit({ ...operation(software('other')), initialize: true }).status, 409)
    await db.backup(dir, 2)
    await db.backup(dir, 2)
    await db.backup(dir, 2)
    const backups = fs.readdirSync(dir)
    assert.equal(backups.length, 2)
    restored = new OfficeDatabase(path.join(dir, backups[0]))
    assert.deepEqual(restored.snapshot(), db.snapshot())
    assert.equal(restored.commit(op).body.cursor, 1)
  } finally {
    restored?.db.close()
    db.db.close()
    fs.rmSync(dir, { recursive: true, force: true })
  }
})
test('database write failure never acknowledges or partially commits', async () => {
  const db = await database()
  try {
    db.commit(operation(software('a')))
    db.db.exec('PRAGMA query_only=ON')
    assert.throws(() => db.commit(operation(software('b'))))
    assert.equal(db.snapshot().cursor, 1)
    assert.equal(db.snapshot().records.length, 1)
  } finally {
    db.db.close()
  }
})
function clientHarness() {
  const storage = new Map()
  let request = async () => {
    throw Error('offline')
  }
  const exports = loadTS('src/renderer/src/data/officeClient.ts', {
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    window: { api: { office: { request: (...args) => request(...args) } } }
  })
  return {
    ...exports,
    setRequest: (fn) => {
      request = fn
    },
    storage
  }
}

test('text-only Information saves, syncs and deletes without losing the node or branches', async () => {
  const db = await database()
  const h = clientHarness()
  const a = new h.OfficeClient('information-a')
  const b = new h.OfficeClient('information-b')
  h.setRequest(async (route, op) =>
    route === '/snapshot' ? { status: 200, body: db.snapshot() } : db.commit(op)
  )
  try {
    await a.pull()
    const content = { software: [], tutorials: [] }
    const tree = [{ id: 'notes', label: 'Notes', children: [{ id: 'child', label: 'Child' }] }]
    a.stage([], h.recordsFrom(content, tree))
    await a.save()
    const edited = structuredClone(tree)
    edited[0].information = {
      format: 'information',
      title: '',
      blocks: [{ kind: 'text', value: 'Just text, with no title or attachments.' }]
    }
    a.stage(h.recordsFrom(content, tree), h.recordsFrom(content, edited))
    await a.save()
    await b.pull()
    assert.equal(b.snapshot.treeContentVersion, 1)
    assert.deepEqual(
      JSON.parse(JSON.stringify(h.contentFrom(b.records).roots[0].information)),
      edited[0].information
    )
    b.stage(h.recordsFrom(content, edited), h.recordsFrom(content, tree))
    await b.save()
    await a.pull()
    assert.equal(h.contentFrom(a.records).roots[0].information, undefined)
    assert.equal(h.contentFrom(a.records).roots[0].label, 'Notes')
    assert.equal(h.contentFrom(a.records).roots[0].children[0].id, 'child')
  } finally {
    db.db.close()
  }
})

test('a legacy server rejection explains the server update and retains Information for retry', async () => {
  const db = await database()
  const h = clientHarness()
  const client = new h.OfficeClient('legacy-information')
  const tree = [
    {
      id: 'notes',
      label: 'Notes',
      information: {
        format: 'information',
        title: '',
        blocks: [{ kind: 'text', value: 'Keep my notes' }]
      }
    }
  ]
  const records = h.recordsFrom({ software: [], tutorials: [] }, tree)
  client.stage([], records)
  h.setRequest(async () => ({
    status: 400,
    body: { message: 'Invalid record; check required fields, links and attachments.' }
  }))
  await assert.rejects(client.save(), /Update the office server/)
  assert.equal(client.pending.length, records.length)
  assert.equal(client.inFlight, undefined)
  const restored = new h.OfficeClient('legacy-information')
  h.setRequest(async (_route, op) => db.commit(op))
  try {
    await restored.save()
    assert.equal(restored.pending.length, 0)
    assert.equal(
      db.snapshot().records.find((r) => r.kind === 'node').value.information.blocks[0].value,
      'Keep my notes'
    )
  } finally {
    db.db.close()
  }
})
test('incompatible office protocol blocks writes until a supported snapshot arrives', async () => {
  const h = clientHarness()
  const client = new h.OfficeClient('protocol-test')
  const snapshot = { officeId: 'office', cursor: 1, records: [] }
  h.setRequest(async () => ({ status: 200, body: { ...snapshot, protocol: 2 } }))
  await client.pull()
  assert.match(client.status, /Incompatible/)
  assert.equal(client.snapshot.cursor, 0)
  await assert.rejects(client.save(), /Incompatible/)
  h.setRequest(async () => ({ status: 200, body: snapshot }))
  await client.pull()
  assert.equal(client.snapshot.cursor, 1)
  await client.save()
})
test('lost response survives restart and retry, edits during save remain pending', async () => {
  const db = await database(),
    h = clientHarness()
  try {
    let client = new h.OfficeClient('office-test')
    client.stage([], [{ ...software('a'), revision: 0 }])
    let respond
    h.setRequest(
      (_route, op) =>
        new Promise((resolve) => {
          respond = () => {
            const r = db.commit(op)
            resolve(r)
          }
        })
    )
    const saving = client.save()
    client.stage(client.records, [{ ...software('a', 'during'), revision: 0 }])
    respond()
    await saving
    assert.equal(client.pending.length, 1)
    assert.equal(client.pending[0].base, 1)
    h.setRequest(async (_route, op) => {
      db.commit(op)
      throw Error('response lost')
    })
    await assert.rejects(client.save())
    const retryId = client.inFlight.id
    client = new h.OfficeClient('office-test')
    assert.equal(client.inFlight.id, retryId)
    h.setRequest(async (_route, op) => db.commit(op))
    await client.save()
    assert.equal(db.snapshot().cursor, 2)
    assert.equal(client.pending.length, 0)
    assert.equal(client.status, 'Saved')
  } finally {
    db.db.close()
  }
})
test('serialized manual/autosave, conflict review, offline queue, invalid rejection', async () => {
  const db = await database(),
    h = clientHarness()
  try {
    const c = new h.OfficeClient('test')
    h.setRequest(async (route, op) =>
      route === '/snapshot' ? { status: 200, body: db.snapshot() } : db.commit(op)
    )
    c.stage([], [{ ...software('a'), revision: 0 }])
    await Promise.all([c.save(), c.save(), c.save()])
    assert.equal(db.snapshot().cursor, 1)
    const original = structuredClone(c.records)
    db.commit(operation({ ...software('a', 'theirs'), base: 1 }))
    await c.pull()
    c.withBase(original, () => c.stage(original, [{ ...software('a', 'mine'), revision: 1 }]))
    await assert.rejects(c.save())
    assert.equal(c.status, 'Conflict')
    assert.equal(c.pending[0].value.name, 'mine')
    c.resolve(true)
    await c.save()
    assert.equal(db.snapshot().records[0].value.name, 'mine')
    const invalid = { ...software('b'), value: { ...software('b').value, name: '' }, revision: 0 }
    c.stage(c.records, [...c.records, invalid])
    await assert.rejects(c.save(), /Incomplete/)
    assert.equal(c.pending.length, 1)
  } finally {
    db.db.close()
  }
})
test('media hash reuse, different same-name bytes, repeated import and path-free references', async () => {
  const { importMediaFile } = loadTS('src/main/mediaFiles.ts')
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-media-'))
  try {
    const a = path.join(dir, 'a'),
      b = path.join(dir, 'b'),
      media = path.join(dir, 'OneDrive', 'images')
    fs.mkdirSync(a)
    fs.mkdirSync(b)
    fs.writeFileSync(path.join(a, 'photo.png'), 'same')
    fs.writeFileSync(path.join(b, 'renamed.png'), 'same')
    fs.writeFileSync(path.join(b, 'photo.png'), 'different')
    const valid = (name) => name.endsWith('.png')
    const first = await importMediaFile(path.join(a, 'photo.png'), media, valid)
    assert.equal(await importMediaFile(path.join(b, 'renamed.png'), media, valid), first)
    assert.equal(await importMediaFile(path.join(a, 'photo.png'), media, valid), first)
    const second = await importMediaFile(path.join(b, 'photo.png'), media, valid)
    assert.notEqual(first, second)
    assert.match(first, /^[a-f0-9]{64}\.png$/)
    assert.equal(fs.readdirSync(media).length, 2)
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
})

test('new editor retains its creation baseline after autosave and remote changes', async () => {
  const db = await database(),
    h = clientHarness()
  try {
    const c = new h.OfficeClient('new-editor')
    h.setRequest(async (route, op) =>
      route === '/snapshot' ? { status: 200, body: db.snapshot() } : db.commit(op)
    )
    c.withBase([], () => c.stage([], [{ ...software('new'), revision: 0 }]))
    await c.save()
    db.commit(operation({ ...software('new', 'someone else'), base: 1 }))
    await c.pull()
    c.withBase([], () =>
      c.stage(c.records, [{ ...software('new', 'my second edit'), revision: 1 }])
    )
    assert.equal(c.pending[0].base, 1)
    await assert.rejects(c.save())
    assert.equal(c.status, 'Conflict')
    assert.equal(db.snapshot().records[0].value.name, 'someone else')
  } finally {
    db.db.close()
  }
})

test('two office clients share the web, nested tree items and software without sharing settings', async () => {
  const db = await database(),
    h = clientHarness()
  const a = new h.OfficeClient('a'),
    b = new h.OfficeClient('b')
  h.setRequest(async (route, op) =>
    route === '/snapshot' ? { status: 200, body: db.snapshot() } : db.commit(op)
  )
  try {
    await Promise.all([a.pull(), b.pull()])
    const tree = [
      {
        id: 'parent',
        label: 'Parent',
        information: {
          format: 'timeline',
          steps: [
            { body: 'Watch', videoFiles: ['App-content/clip.webm'], links: ['https://example.com'] }
          ]
        },
        children: [
          {
            id: 'child',
            label: 'Child',
            information: {
              format: 'tutorial',
              tutorial: {
                id: 'guide',
                category: 'training',
                title: 'Guide',
                summary: '',
                estimatedMinutes: 4,
                steps: [{ title: 'Start', body: 'First', imageFiles: ['App-content/image.png'] }]
              }
            },
            children: []
          }
        ]
      }
    ]
    const content = { software: [software('app').value], tutorials: [] }
    const graph = {
      id: 'web:graph',
      kind: 'web',
      revision: 0,
      value: {
        id: 'graph',
        nodes: [
          {
            id: 'a',
            name: 'A',
            importance: 2,
            position: [1, 2, 3],
            color: '#abcdef',
            information: {
              format: 'information',
              title: 'Web attachments',
              blocks: [
                { kind: 'text', value: 'Notes attached to this node.' },
                { kind: 'link', value: 'https://example.com' },
                { kind: 'image', value: 'App-content/image.png' },
                { kind: 'video', value: 'App-content/video.webm' },
                {
                  kind: 'file',
                  value: {
                    name: 'Reference.pdf',
                    stored: '12345678-1234-1234-1234-123456789012.pdf'
                  }
                }
              ]
            }
          },
          { id: 'b', name: 'B', importance: 2, position: [3, 2, 1] }
        ],
        links: [{ source: 'a', target: 'b' }]
      }
    }
    a.stage(
      [],
      [
        ...h.recordsFrom(content, tree),
        graph,
        { id: 'planner-settings:general', kind: 'planner-settings', value: { id: 'general' } }
      ]
    )
    await a.save()
    await b.pull()
    assert.deepEqual(JSON.parse(JSON.stringify(h.contentFrom(b.records))), { content, roots: tree })
    assert.equal(
      b.records.some((r) => r.kind === 'planner-settings'),
      false
    )
    assert.deepEqual(b.records.find((r) => r.kind === 'web').value, graph.value)
    const moved = structuredClone(graph)
    moved.value.nodes[1].position = [5, 6, 7]
    b.stage([graph], [moved])
    await b.save()
    await a.pull()
    assert.deepEqual(a.records.find((r) => r.kind === 'web').value, moved.value)
    for (const information of [
      { format: 'tutorial', tutorial: tree[0].children[0].information.tutorial },
      { format: 'information', title: '', blocks: [] },
      {
        format: 'information',
        title: '',
        blocks: [{ kind: 'link', value: 'javascript:alert(1)' }]
      },
      { format: 'information', title: '', blocks: [{ kind: 'image', value: '../image.png' }] },
      {
        format: 'information',
        title: '',
        blocks: [{ kind: 'file', value: { name: 'bad', stored: '../file' } }]
      }
    ]) {
      const invalid = structuredClone(moved)
      invalid.value.nodes[0].information = information
      assert.equal(db.commit(operation({ ...invalid, base: 2 })).status, 400)
    }
    assert.equal(
      db.commit(operation({ ...moved, base: 2, value: { ...moved.value, nodes: [] } })).status,
      400
    )
    assert.equal(db.commit({ ...operation(software('other')), officeId: 'wrong' }).status, 400)
    const reduced = [{ ...tree[0], children: [] }]
    a.stage(h.recordsFrom(content, tree), h.recordsFrom({ software: [], tutorials: [] }, reduced))
    await a.save()
    await b.pull()
    assert.equal(h.contentFrom(b.records).roots[0].children.length, 0)
    assert.equal(h.contentFrom(b.records).content.software.length, 0)
  } finally {
    db.db.close()
  }
})

test('large workbook edits survive reload and commit together; unrelated conflicts preserve them', async () => {
  const db = await database(),
    h = clientHarness()
  h.setRequest(async (route, op) =>
    route === '/snapshot' ? { status: 200, body: db.snapshot() } : db.commit(op)
  )
  try {
    const a = new h.OfficeClient('a')
    await a.pull()
    db.commit(operation(software('s')))
    const workbook = Array.from({ length: 101 }, (_, i) => ({
      kind: 'missionary',
      id: 'missionary:' + i,
      revision: 0,
      value: { id: String(i), cells: { firstName: '이름' + i, notes: '한글'.repeat(450) } }
    }))
    a.stage([], [software('s', 'mine'), ...workbook])
    assert.ok(h.storage.get('a').startsWith('deflate:'))
    const restored = new h.OfficeClient('a')
    await assert.rejects(restored.save())
    restored.resolve(false)
    assert.equal(restored.pending.length, 101)
    await restored.save()
    assert.equal(db.snapshot().cursor, 2)
    assert.deepEqual(db.snapshot().records.at(-1).value, workbook.at(-1).value)
    assert.equal(db.snapshot().records[0].value.name, 's')
  } finally {
    db.db.close()
  }
})
