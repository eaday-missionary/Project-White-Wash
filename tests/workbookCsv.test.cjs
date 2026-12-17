/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- CSV fixtures run without touching application data. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const ts = require('typescript')
const Module = require('node:module')
const path = require('node:path')
const entry = path.resolve('src/shared/workbookCsv.ts')
const mod = new Module(entry, module)
mod._compile(
  ts.transpileModule(fs.readFileSync(entry, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS }
  }).outputText,
  entry
)
const { exportWorkbookCsv, importWorkbookCsv } = mod.exports
const columns = [
  { id: 'firstName', label: 'First name' },
  { id: 'currentArea', label: 'Current area' },
  { id: 'newArea', label: 'New area' },
  { id: 'training', label: 'Training' },
  { id: 'preferredDepartureRange', label: 'Preferred departure range' },
  { id: 'notes', label: 'Custom, "notes"' }
]
const cells = {
  firstName: '김민수',
  currentArea: '수지',
  newArea: '천안',
  training: 'true',
  preferredDepartureStart: '06:00',
  preferredDepartureEnd: '10:00',
  notes: 'Meet "Kim", then travel.\r\n함께 가요'
}
const areas = ['수지', '천안']
const csv = exportWorkbookCsv(columns, [{ cells }])

test('CSV round-trip preserves Korean, column order, custom fields, commas, quotes and newlines', () => {
  assert.ok(csv.startsWith('\uFEFF'))
  assert.ok(csv.includes('Training,Preferred departure from,Preferred departure until,'))
  assert.ok(!csv.includes('Preferred departure range'))
  assert.deepEqual(importWorkbookCsv(csv, columns, areas), [{ cells }])
  assert.deepEqual(importWorkbookCsv(csv.slice(1), columns, areas), [{ cells }])
})

test('Training imports normalize Excel and mixed-case booleans', () => {
  for (const value of ['TRUE', 'FALSE', 'True', 'fAlSe']) {
    const input = csv.replace(',true,', ',' + value + ',')
    assert.equal(importWorkbookCsv(input, columns, areas)[0].cells.training, value.toLowerCase())
  }
})

test('blank departure preferences stay blank and unchecked training exports false', () => {
  const result = importWorkbookCsv(exportWorkbookCsv(columns, [{ cells: {} }]), columns, areas)[0]
  assert.equal(result.cells.training, 'false')
  assert.equal(result.cells.preferredDepartureStart, '')
  assert.equal(result.cells.preferredDepartureEnd, '')
})

test('header-only exports represent an empty workbook, with LF and no final newline accepted', () => {
  const empty = exportWorkbookCsv(columns, [])
  assert.deepEqual(importWorkbookCsv(empty, columns, areas), [])
  assert.deepEqual(importWorkbookCsv(empty.replace(/\r\n$/, ''), columns, areas), [])
  const simple = [{ id: 'firstName', label: 'First name' }]
  assert.deepEqual(importWorkbookCsv('First name\nA\nB', simple, []), [
    { cells: { firstName: 'A' } },
    { cells: { firstName: 'B' } }
  ])
})

test('imports reject missing, reordered, extra or differently named columns', () => {
  for (const input of [
    '',
    csv.replace('First name,Current area', 'Current area,First name'),
    csv.replace('First name,', ''),
    csv.replace('First name', 'First name,Extra'),
    csv.replace('First name', 'first name')
  ])
    assert.throws(() => importWorkbookCsv(input, columns, areas), /exactly match/)
  assert.throws(() => importWorkbookCsv(csv, columns.slice(0, -1), areas), /exactly match/)
})

test('malformed quoting and inconsistent row widths are rejected', () => {
  const simple = [{ id: 'notes', label: 'Notes' }]
  for (const input of ['Notes\n"unclosed', 'Notes\n"closed"extra', 'Notes\ninside"quote'])
    assert.throws(() => importWorkbookCsv(input, simple, []), /Invalid CSV/)
  assert.throws(() => importWorkbookCsv('Notes\nA,B', simple, []), /wrong number/)
})

test('invalid values reject the whole file, including errors after a valid first row', () => {
  for (const [patch, message] of [
    [{ training: 'yes' }, /Training must/],
    [{ preferredDepartureStart: '8:30' }, /HH:mm/],
    [{ preferredDepartureEnd: '25:00' }, /HH:mm/],
    [{ currentArea: 'Unknown' }, /Area routes/]
  ]) {
    const invalid = exportWorkbookCsv(columns, [{ cells }, { cells: { ...cells, ...patch } }])
    // Export normalizes checkboxes, so inject malformed CSV text to model a hand-edited file.
    const input = patch.training ? csv.replace(',true,', ',yes,') : invalid
    assert.throws(() => importWorkbookCsv(input, columns, areas), message)
  }
})

test('ambiguous column headers are rejected rather than silently losing data', () => {
  const duplicates = [...columns, { id: 'other', label: 'First name' }]
  assert.throws(() => exportWorkbookCsv(duplicates, []), /unique/)
  assert.throws(() => importWorkbookCsv(csv, duplicates, areas), /unique/)
})

test('Elder/Sister column defaults to Elder and round trips', () => {
  const fields = [{ id: 'title', label: 'Elder/Sister' }]
  const csv = exportWorkbookCsv(fields, [{ cells: {} }, { cells: { title: 'Sister' } }])
  assert.deepEqual(
    importWorkbookCsv(csv, fields, []).map((r) => r.cells.title),
    ['Elder', 'Sister']
  )
  assert.throws(() =>
    importWorkbookCsv(csv.replace('Sister\r\nElder', 'Sister\r\nOther'), fields, [])
  )
})
