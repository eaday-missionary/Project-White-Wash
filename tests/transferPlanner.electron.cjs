/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/no-require-imports -- Electron test entry point. */
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

if (!process.versions.electron) {
  const { spawn } = require('node:child_process')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(require('electron'), [__filename], { env, stdio: 'inherit' })
  child.on('exit', (code) => {
    process.exitCode = code ?? 1
  })
} else {
  const { app, BrowserWindow, ipcMain } = require('electron')
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'white-wash-planner-')))
  app
    .whenReady()
    .then(async () => {
      let snapshot = { cursor: 0, officeId: 'planner-test', records: [] }
      ipcMain.handle('office:settings', () => ({ mode: 'office', address: 'https://planner-test' }))
      ipcMain.handle('window:is-maximized', () => false)
      ipcMain.handle('office:request', (_event, route, operation) => {
        if (route === '/snapshot') return { status: 200, body: snapshot }
        assert.equal(route, '/commit')
        const records = new Map(snapshot.records.map((r) => [r.id, r]))
        for (const change of operation.changes)
          records.set(change.id, {
            id: change.id,
            kind: change.kind,
            value: change.value,
            revision: change.base + 1
          })
        snapshot = { ...snapshot, cursor: snapshot.cursor + 1, records: [...records.values()] }
        return { status: 200, body: snapshot }
      })
      const win = new BrowserWindow({
        show: false,
        width: 1400,
        height: 950,
        webPreferences: {
          preload: path.resolve('out/preload/index.js'),
          sandbox: false,
          offscreen: true
        }
      })
      const evaluate = (script) => win.webContents.executeJavaScript(script)
      const waitFor = async (script) => {
        for (let i = 0; i < 100; i++) {
          if (await evaluate(script)) return
          await new Promise((resolve) => setTimeout(resolve, 30))
        }
        throw Error(`Timed out: ${script}`)
      }
      const click = async (label) => {
        await evaluate(
          `(() => { const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(label)}); if (!button) throw Error('Missing button: ' + ${JSON.stringify(label)}); button.click() })()`
        )
      }
      const input = async (selector, value) => {
        await evaluate(
          `(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`
        )
      }
      try {
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`document.querySelectorAll('.radial-segment-path').length > 0`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`document.querySelectorAll('.planner-bar').length === 3`)
        await evaluate(`document.querySelector('.planner-bar--workbook').click()`)
        await click('+ Add missionary')
        await waitFor(`document.querySelectorAll('tbody tr').length === 1`)
        await input('[aria-label="First name, row 1"]', '민수')
        await input('[aria-label="Current companion, row 1"]', 'Kim')
        await input('[aria-label="New area, row 1"]', '수지')
        await input('[aria-label="New column name"]', 'Notes')
        await evaluate(`document.querySelector('.planner-toolbar form').requestSubmit()`)
        await waitFor(`!!document.querySelector('[aria-label="Notes, row 1"]')`)
        await input('[aria-label="Notes, row 1"]', 'Travel together')
        await click('Ticket schedules')
        await click('+ Add service')
        await waitFor(`document.querySelectorAll('.planner-service').length === 1`)
        for (const [field, value] of [
          [2, '시외 버스'],
          [3, '공주종합버스터미널'],
          [4, '평택지제역']
        ]) {
          await evaluate(
            `(() => { const select = document.querySelector('.planner-route-fields label:nth-child(${field}) select'); select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`
          )
        }
        assert.deepEqual(
          await evaluate(
            `[...document.querySelectorAll('.planner-route-fields label:nth-child(3) optgroup')].map(g => [g.label, g.children.length])`
          ),
          [
            ['bus', 27],
            ['subway', 12],
            ['train', 14]
          ]
        )
        await click('+ Add departure time')
        await waitFor(`document.querySelectorAll('.planner-time').length === 1`)
        await input('input[type="time"]', '08:00')
        await click('+ Add departure time')
        await click('Ticket generator')
        await waitFor(`document.querySelector('.planner-ticket h3')?.textContent === '민수'`)
        assert.equal(
          await evaluate(`document.querySelector('.planner-tickets').textContent.includes('수지')`),
          true
        )
        assert.equal(
          await evaluate(
            `document.querySelector('.planner-toolbar').textContent.includes('2 departure times')`
          ),
          true
        )
        assert.equal(
          await evaluate(`document.querySelector('.planner-toolbar button').disabled`),
          true
        )
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        assert.equal(snapshot.records.filter((r) => r.value).length, 3)
        const savedSchedule = snapshot.records.find((r) => r.kind === 'schedule').value
        assert.equal(savedSchedule.name, '시외 버스')
        assert.equal(savedSchedule.origin, '공주종합버스터미널')
        assert.equal(savedSchedule.destination, '평택지제역')
        assert.equal(
          snapshot.records.find((r) => r.kind === 'missionary').value.cells.firstName,
          '민수'
        )
        // A server change from another editor refreshes the open ticket workspace.
        snapshot = {
          ...snapshot,
          cursor: snapshot.cursor + 1,
          records: snapshot.records.map((record) =>
            record.kind === 'missionary'
              ? {
                  ...record,
                  revision: record.revision + 1,
                  value: { ...record.value, cells: { ...record.value.cells, newArea: '대전' } }
                }
              : record
          )
        }
        win.webContents.send('office:changed')
        await waitFor(`document.querySelector('.planner-tickets').textContent.includes('대전')`)
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`document.querySelectorAll('.radial-segment-path').length > 0`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--workbook')`)
        await evaluate(`document.querySelector('.planner-bar--workbook').click()`)
        await waitFor(
          `document.querySelector('[aria-label="Notes, row 1"]')?.value === 'Travel together'`
        )
        await click('Delete')
        await waitFor(`document.querySelectorAll('tbody tr').length === 0`)
        await click('Ticket schedules')
        await click('Remove time')
        await waitFor(`document.querySelectorAll('.planner-time').length === 1`)
        await click('Delete service')
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        assert.equal(snapshot.records.find((r) => r.kind === 'missionary').value, null)
        assert.equal(snapshot.records.find((r) => r.kind === 'schedule').value, null)
        await click('← Planner menu')
        await waitFor(`document.querySelectorAll('.planner-bar').length === 3`)
        console.log(
          'Transfer Planner: dashboard navigation, workbook, schedules, ticket placeholders, office saving and reload passed.'
        )
      } finally {
        win.destroy()
      }
    })
    .then(() => app.exit(0))
    .catch((error) => {
      console.error(error)
      app.exit(1)
    })
}
