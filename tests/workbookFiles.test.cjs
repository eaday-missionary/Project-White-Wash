/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Native file dialogs are mocked; all file operations use a temporary directory. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const syncFs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const Module = require('node:module')
const ts = require('typescript')
const handlers = new Map()
const frame = {}
const sender = { mainFrame: frame }
const event = { sender, senderFrame: frame }
const window = { webContents: sender }
let saveResult, openResult, saveOptions, openOptions
const electron = {
  BrowserWindow: { fromWebContents: (source) => (source === sender ? window : null) },
  ipcMain: { handle: (name, callback) => handlers.set(name, callback) },
  dialog: {
    showSaveDialog: async (owner, options) => {
      assert.equal(owner, window)
      saveOptions = options
      return saveResult
    },
    showOpenDialog: async (owner, options) => {
      assert.equal(owner, window)
      openOptions = options
      return openResult
    }
  }
}
function load(entry) {
  entry = path.resolve(entry)
  const mod = new Module(entry, module)
  const original = mod.require.bind(mod)
  mod.require = (name) =>
    name === 'electron'
      ? electron
      : name.startsWith('.')
        ? load(path.resolve(path.dirname(entry), name) + '.ts')
        : original(name)
  mod._compile(
    ts.transpileModule(syncFs.readFileSync(entry, 'utf8'), {
      compilerOptions: { module: ts.ModuleKind.CommonJS }
    }).outputText,
    entry
  )
  return mod.exports
}
load('src/main/workbookFiles.ts').registerWorkbookFiles()

test('native save dialog chooses the CSV location and cancellation writes nothing', async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'white-wash-csv-save-'))
  t.after(() => fs.rm(temp, { recursive: true, force: true }))
  const target = path.join(temp, 'Chosen workbook.csv')
  saveResult = { canceled: false, filePath: target }
  const csv = '\uFEFFFirst name\r\n김민수\r\n'
  assert.equal(await handlers.get('workbook:export')(event, csv), true)
  assert.equal(await fs.readFile(target, 'utf8'), csv)
  assert.equal(saveOptions.defaultPath, 'missionary-workbook.csv')
  assert.deepEqual(saveOptions.filters[0].extensions, ['csv'])
  saveResult = { canceled: true, filePath: path.join(temp, 'Cancelled.csv') }
  assert.equal(await handlers.get('workbook:export')(event, csv), false)
  assert.deepEqual(await fs.readdir(temp), ['Chosen workbook.csv'])
  await assert.rejects(handlers.get('workbook:export')(event, {}), /CSV/)
})

test('native open dialog reads only CSV UTF-8 and cancellation returns no workbook', async (t) => {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'white-wash-csv-open-'))
  t.after(() => fs.rm(temp, { recursive: true, force: true }))
  const target = path.join(temp, 'Workbook.CSV')
  await fs.writeFile(target, '\uFEFFFirst name\n김민수')
  openResult = { canceled: false, filePaths: [target] }
  // The decoder consumes the optional BOM; both variants are accepted by the CSV parser.
  assert.equal(await handlers.get('workbook:import')(event), 'First name\n김민수')
  assert.deepEqual(openOptions.properties, ['openFile'])
  assert.deepEqual(openOptions.filters[0].extensions, ['csv'])
  await fs.writeFile(target, Buffer.from([0xff, 0xfe, 0x41]))
  await assert.rejects(handlers.get('workbook:import')(event), /CSV UTF-8/)
  openResult = { canceled: false, filePaths: [path.join(temp, 'not-csv.txt')] }
  await assert.rejects(handlers.get('workbook:import')(event), /\.csv/)
  openResult = { canceled: true, filePaths: [] }
  assert.equal(await handlers.get('workbook:import')(event), null)
})

test('workbook file handlers reject subframes and unknown windows', async () => {
  for (const badEvent of [
    { sender, senderFrame: {} },
    { sender: {}, senderFrame: frame }
  ]) {
    await assert.rejects(handlers.get('workbook:export')(badEvent, 'CSV'), /unavailable/)
    await assert.rejects(handlers.get('workbook:import')(badEvent), /unavailable/)
  }
})
