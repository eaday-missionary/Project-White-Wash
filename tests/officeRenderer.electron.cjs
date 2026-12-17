/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Hidden Electron integration test. */
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const { execFileSync, spawn } = require('node:child_process')
if (!process.versions.electron) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-office-ui-'))
  const env = { ...process.env, WHITE_WASH_OFFICE_TEST: temp }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(require('electron'), [__filename], { env, stdio: 'inherit' })
  child.on('exit', (code) => {
    if (path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep))
      fs.rmSync(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
    process.exitCode = code ?? 1
  })
} else {
  const { app, BrowserWindow, ipcMain } = require('electron')
  ipcMain.handle('updates:action', () => ({ current: 'test', phase: 'disabled' }))
  const temp = process.env.WHITE_WASH_OFFICE_TEST
  app.setPath('userData', temp)
  setTimeout(() => {
    console.error('Office UI test exceeded 120 seconds')
    app.exit(1)
  }, 120000).unref()
  const root = path.resolve(__dirname, '..')
  const storeUrl = require('node:url').pathToFileURL(
    path.join(root, 'out-server/server/database/store.js')
  ).href
  function database(route, operation) {
    const script = `import { OfficeDatabase } from ${JSON.stringify(storeUrl)}; const db = new OfficeDatabase(process.argv[1]); try { console.log(JSON.stringify(process.argv[2] === '/snapshot' ? {status:200,body:db.snapshot()} : db.commit(JSON.parse(process.argv[3])))) } finally { db.db.close() }`
    return JSON.parse(
      execFileSync(
        'node',
        [
          '--input-type=module',
          '-e',
          script,
          path.join(temp, 'office.sqlite'),
          route,
          JSON.stringify(operation ?? {})
        ],
        { encoding: 'utf8', windowsHide: true }
      )
    )
  }
  let online = true
  ipcMain.handle('office:settings', () => ({
    mode: 'office',
    address: 'https://office-test:47831',
    token: '********',
    mediaFolder: temp
  }))
  ipcMain.handle('office:request', (_event, route, op) => {
    if (!online) throw Error('Test server offline')
    return database(route, op)
  })
  ipcMain.handle('window:is-maximized', () => false)
  let win
  app
    .whenReady()
    .then(async () => {
      win = new BrowserWindow({
        show: false,
        width: 1200,
        height: 800,
        webPreferences: { preload: path.join(root, 'out/preload/index.js'), sandbox: false }
      })
      const run = async (code) => {
        try {
          return await win.webContents.executeJavaScript(code)
        } catch (e) {
          console.error('Failed renderer code:', code)
          throw e
        }
      }
      const wait = async (code, timeout = 10000) => {
        const deadline = Date.now() + timeout
        while (Date.now() < deadline) {
          if (await run(code)) return
          await new Promise((resolve) => setTimeout(resolve, 30))
        }
        throw Error('Timed out: ' + code)
      }
      const click = (text, scope = 'body') =>
        run(
          `(() => { const b = [...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(b => b.textContent.trim().endsWith(${JSON.stringify(text)})); if (!b || b.disabled) throw Error('Missing button: ' + ${JSON.stringify(text)}); b.click() })()`
        )
      const field = (label, value) =>
        run(
          `(() => { const l = [...document.querySelectorAll('.editor-form label')].find(l => l.textContent.trim() === ${JSON.stringify(label)}); const input = l.control || l.querySelector('input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(input,${JSON.stringify(value)}); input.dispatchEvent(new Event('input',{bubbles:true})) })()`
        )
      const softwarePage = async () => {
        await wait(`document.querySelectorAll('.radial-segment-path').length === 6`)
        await run(`document.querySelector('.sidebar-toggle').click()`)
        await click('Software', '.nav-list')
        await wait(`document.querySelector('h1')?.textContent === 'Useful Software'`)
      }
      console.log('Office UI: window ready')
      await win.loadFile(path.join(root, 'out/renderer/index.html'))
      console.log('Office UI: loading software')
      await softwarePage()
      assert.equal(
        database('/snapshot').body.records.length,
        0,
        'old standalone/default data must not auto-upload'
      )
      console.log('Office UI: editing')
      await click('Add software')
      await field('Name', 'Office resource')
      await click('Save all')
      await wait(`document.body.textContent.includes('incomplete fields')`)
      assert.equal(database('/snapshot').body.cursor, 0)
      await field('Category', 'Office')
      await field('Website URL 1', 'https://example.com/office')
      await click('Save all')
      await wait(`document.body.textContent.includes('Autosave confirmed by server')`)
      assert.equal(database('/snapshot').body.cursor, 1)
      await field('Name', 'Autosaved office resource')
      if (process.env.WHITE_WASH_FAST_TEST) await click('Save all')
      console.log('Office UI: waiting for the real 60-second autosave interval')
      await wait(
        `(async () => (await window.api.office.request('/snapshot')).body.records.some(r => r.value?.name === 'Autosaved office resource'))()`,
        70000
      )
      console.log('Office UI: autosave confirmed')
      const current = database('/snapshot').body.records[0]
      database('/commit', {
        id: 'external-edit',
        changes: [
          {
            id: current.id,
            kind: current.kind,
            base: current.revision,
            value: { ...current.value, name: 'Other computer version' }
          }
        ]
      })
      assert.equal(
        await run(`!!document.querySelector('[aria-label="Office connection settings"]')`),
        false,
        'manual refresh is available with office settings collapsed'
      )
      await click('Refresh')
      await wait(`document.body.textContent.includes('Refreshed from server. Office revision 3.')`)
      assert.ok(
        await run(`Object.values(localStorage).some(v => v.includes('Other computer version'))`),
        'manual refresh persists the latest server content'
      )
      assert.equal(
        await run(`document.querySelector('.editor-form input').value`),
        'Autosaved office resource',
        'remote refresh preserves open editor text'
      )
      await field('Name', 'My conflict version')
      await click('Save Software')
      await new Promise((resolve) => setTimeout(resolve, 500))
      await wait(`!!document.querySelector('[aria-label="Resolve save conflict"]')`)
      assert.ok(
        await run(
          `document.body.textContent.includes('Other computer version') && document.body.textContent.includes('My conflict version')`
        )
      )
      await click('Keep my reviewed edits pending')
      await click('Save all')
      await wait(
        `!document.querySelector('[aria-label="Resolve save conflict"]') && document.body.textContent.includes('Autosave confirmed by server')`
      )
      assert.equal(database('/snapshot').body.records[0].value.name, 'My conflict version')
      console.log('Office UI: conflict resolved')
      online = false
      await field('Name', 'Offline retained work')
      await click('Refresh')
      await wait(`document.body.textContent.includes('Refresh failed.')`)
      assert.equal(
        await run(`document.querySelector('.editor-form input').value`),
        'Offline retained work',
        'failed manual refresh preserves unsaved editor text'
      )
      await click('Save all')
      await wait(`document.body.textContent.includes('Test server offline')`)
      win.webContents.reload()
      await softwarePage()
      assert.ok(
        await run(
          `document.body.textContent.includes('Office shared') && document.body.textContent.includes('Offline retained work')`
        )
      )
      online = true
      await click('Save all')
      await wait(
        `(async () => (await window.api.office.request('/snapshot')).body.records.some(r => r.value?.name === 'Offline retained work'))()`
      )
      assert.equal(database('/snapshot').body.records.length, 1)
      console.log(
        'Office renderer checks passed: empty-office isolation, Save all, invalid drafts, 60-second autosave, remote refresh, conflict review, offline restart and retry against real SQLite.'
      )
    })
    .then(() => {
      win?.destroy()
      app.exit(0)
    })
    .catch((error) => {
      console.error(error)
      win?.destroy()
      app.exit(1)
    })
}
