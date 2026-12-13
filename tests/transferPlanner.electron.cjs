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
      let snapshot = {
        cursor: 0,
        officeId: 'planner-test',
        records: [
          { id: 'route-area:initial-legacy', kind: 'route-area', value: null, revision: 1 },
          {
            id: 'planner-column:notes',
            kind: 'planner-column',
            revision: 1,
            value: { id: 'notes', label: 'Notes' }
          },
          {
            id: 'planner-column:testScenario',
            kind: 'planner-column',
            revision: 1,
            value: { id: 'testScenario', label: 'Test scenario' }
          }
        ]
      }
      let officeMode = 'office'
      let routeDisk = null
      let workbookCsv = null
      let exportedWorkbook = null
      ipcMain.handle('workbook:export', (_event, csv) => {
        exportedWorkbook = csv
        return true
      })
      ipcMain.handle('workbook:import', () => workbookCsv)
      const scheduleRequests = []
      ipcMain.handle('office:settings', () => ({
        mode: officeMode,
        address: 'https://planner-test'
      }))
      ipcMain.handle('window:is-maximized', () => false)
      ipcMain.handle('content:load', () => null)
      ipcMain.handle('content:save', () => {})
      ipcMain.handle('office:route-cache', (_event, action, cache) => {
        if (action === 'save') routeDisk = structuredClone(cache)
        return action === 'load' ? routeDisk : null
      })
      ipcMain.handle('office:request', (_event, route, operation) => {
        if (route === '/snapshot') return { status: 200, body: snapshot }
        if (route === '/transport/status')
          return {
            status: 200,
            body: {
              providers: ['intercity', 'express', 'train', 'subway'].map((id) => ({
                id,
                configured: true,
                supported: id !== 'subway'
              }))
            }
          }
        if (route === '/transport/stations')
          return {
            status: 200,
            body: {
              stations: [
                { id: 'A', name: '출발터미널' },
                { id: 'A2', name: '출발터미널' },
                { id: 'B', name: '도착터미널' },
                ...(operation.provider === 'train' ? [{ id: 'C', name: '연결시험역' }] : [])
              ]
            }
          }
        if (route === '/transport/search') {
          scheduleRequests.push(operation)
          assert.equal(operation.provider, 'intercity')
          assert.equal(operation.origin, 'A2')
          assert.equal(operation.destination, 'B')
          return {
            status: 200,
            body: {
              fetchedAt: '2026-12-08T00:00:00Z',
              source: 'transportation.asamaru.net',
              sourceUrl: 'https://transportation.asamaru.net/',
              sourceUpdatedAt: '2026-12-06T00:41:40+09:00',
              origin: '출발터미널',
              destination: '도착터미널',
              departures: [
                {
                  service: '우등',
                  departure: '23:00',
                  arrival: '01:00',
                  arrivalDayOffset: 1,
                  fare: 9300,
                  duration: '02:00'
                },
                {
                  service: '일반',
                  departure: '23:30',
                  arrival: null,
                  arrivalDayOffset: 0,
                  fare: null,
                  duration: null
                }
              ]
            }
          }
        }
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
          `(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); })()`
        )
      }
      try {
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`document.querySelectorAll('.radial-segment-path').length > 0`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`document.querySelectorAll('.planner-bar').length === 4`)
        await evaluate(`document.querySelector('.planner-bar--workbook').click()`)
        await click('+ Add missionary')
        await waitFor(`document.querySelectorAll('tbody tr').length === 1`)
        await input('[aria-label="First name, row 1"]', '민수')
        await input('[aria-label="Current companion, row 1"]', 'Kim')
        await input('[aria-label="New area, row 1"]', '수지')
        await waitFor(`!!document.querySelector('[aria-label="Notes, row 1"]')`)
        await input('[aria-label="Notes, row 1"]', 'Travel together')
        assert.deepEqual(
          await evaluate(
            `[...document.querySelectorAll('[role="tablist"][aria-label="Workbook view"] [role="tab"]')].map(t=>t.textContent)`
          ),
          ['Detailed view', 'Full view']
        )
        const longNote = 'Travel together with the other missionaries. '.repeat(8)
        await input('[aria-label="Notes, row 1"]', longNote)
        await click('Full view')
        await waitFor(`!!document.querySelector('.planner-sheet--full')`)
        win.setSize(900, 950)
        await evaluate(`new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))`)
        const compact = await evaluate(`(() => {
          const sheet=document.querySelector('.planner-sheet--full'), input=sheet.querySelector('[aria-label="Notes, row 1"]');
          return { fits:sheet.scrollWidth<=sheet.clientWidth+1,
            lastVisible:sheet.querySelector('thead th:last-child').getBoundingClientRect().right<=sheet.getBoundingClientRect().right+1,
            width:input.getBoundingClientRect().width, overflow:getComputedStyle(input).textOverflow,
            value:input.value, title:input.title,
            columns:sheet.querySelectorAll('thead th').length,
            selected:document.querySelector('#workbook-full-tab').getAttribute('aria-selected') }
        })()`)
        assert.equal(compact.fits, true, 'Full view must fit without horizontal scrolling')
        assert.equal(compact.lastVisible, true, 'The Actions column must remain visible')
        assert.ok(compact.width < 175)
        assert.equal(compact.overflow, 'ellipsis')
        assert.equal(compact.value, longNote)
        assert.equal(compact.title, longNote)
        assert.equal(compact.columns, 14)
        assert.equal(compact.selected, 'true')
        await evaluate(
          `document.querySelector('#workbook-full-tab').dispatchEvent(new KeyboardEvent('keydown',{key:'Home',bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-sheet--detailed')`)
        assert.equal(
          await evaluate(`document.querySelector('[aria-label="Notes, row 1"]').value`),
          longNote
        )
        await evaluate(
          `document.querySelector('#workbook-detailed-tab').dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-sheet--full')`)
        await input('[aria-label="Notes, row 1"]', 'Travel together')
        win.setSize(1400, 950)
        await click('Scheduler')
        await click('+ Add service')
        await waitFor(
          `document.querySelectorAll('.planner-services .planner-service').length === 1`
        )
        for (const [field, value] of [
          [2, '시외 버스'],
          [3, '공주종합버스터미널'],
          [4, '평택지제역']
        ]) {
          await evaluate(
            `(() => { const select = document.querySelector('.planner-services .planner-route-fields label:nth-child(${field}) select'); select.value = ${JSON.stringify(value)}; select.dispatchEvent(new Event('change', { bubbles: true })); })()`
          )
        }
        assert.deepEqual(
          await evaluate(
            `[...document.querySelectorAll('.planner-services .planner-route-fields label:nth-child(3) optgroup')].map(g => [g.label, g.children.length])`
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
        await click('Tickets')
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
          false
        )
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        assert.equal(snapshot.records.filter((r) => r.value).length, 3)
        assert.equal(
          snapshot.records.find((r) => r.id === 'planner-column:testScenario').value,
          null
        )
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
                  value: {
                    ...record.value,
                    cells: {
                      ...record.value.cells,
                      newArea: '대전2',
                      testScenario: 'Old sample metadata'
                    }
                  }
                }
              : record
          )
        }
        win.webContents.send('office:changed')
        await waitFor(`document.querySelector('.planner-tickets').textContent.includes('대전')`)
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        assert.equal(
          'testScenario' in snapshot.records.find((r) => r.kind === 'missionary').value.cells,
          false
        )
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
        assert.equal(await evaluate(`!!document.querySelector('.planner-sheet--full')`), true)
        await click('Detailed view')
        await waitFor(`!!document.querySelector('.planner-sheet--detailed')`)
        assert.ok(
          await evaluate(
            `document.querySelector('[aria-label="Notes, row 1"]').getBoundingClientRect().width>=175`
          )
        )
        await click('Delete')
        await waitFor(`document.querySelectorAll('tbody tr').length === 0`)
        await click('Scheduler')
        await click('Remove time')
        await waitFor(`document.querySelectorAll('.planner-time').length === 1`)
        await click('Delete service')
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        assert.equal(snapshot.records.find((r) => r.kind === 'missionary').value, null)
        assert.equal(snapshot.records.find((r) => r.kind === 'schedule').value, null)
        await waitFor(`!document.querySelector('.planner-terminal-input button').disabled`)
        await evaluate(`document.querySelector('.planner-terminal-input button').click()`)
        await waitFor(
          `document.querySelectorAll('.planner-terminal-options [role="option"]').length === 3`
        )
        assert.deepEqual(
          await evaluate(
            `(() => { const style = getComputedStyle(document.querySelector('.planner-terminal-options')); return [style.overflowY, style.maxHeight, style.backgroundColor] })()`
          ),
          ['auto', '260px', 'rgb(32, 32, 32)']
        )
        assert.equal(
          await evaluate(`document.querySelectorAll('.planner-search select').length`),
          1
        )
        assert.deepEqual(
          await evaluate(
            `[...document.querySelectorAll('.planner-terminal-options [role="option"]')].map(o => o.textContent)`
          ),
          ['도착터미널(시외)', '출발터미널(시외)', '출발터미널(시외)']
        )
        await input('.planner-search input[aria-label="Departure terminal / station"]', '출발')
        await waitFor(
          `document.querySelectorAll('.planner-terminal-options [role="option"]').length === 2`
        )
        await evaluate(
          `document.querySelectorAll('.planner-terminal-options [role="option"]')[1].click()`
        )
        await waitFor(
          `document.querySelector('.planner-search input[aria-label="Departure terminal / station"]').value === '출발터미널(시외)'`
        )
        await input('.planner-search input[aria-label="Arrival terminal / station"]', '도착터미널')
        await click('Find departure times')
        await waitFor(
          `document.querySelector('.planner-search').textContent.includes('2 departures found')`
        )
        assert.ok(
          await evaluate(
            `document.querySelector('.planner-search').textContent.includes('Not provided')`
          )
        )
        assert.equal(
          await evaluate(`document.querySelector('.planner-search input[type="date"]')`),
          null
        )
        assert.ok(
          await evaluate(
            `document.querySelector('.planner-search').textContent.includes('9,300 원')`
          )
        )
        assert.ok(
          await evaluate(
            `document.querySelector('.planner-search').textContent.includes('Last updated:')`
          )
        )
        await click('Refresh from website')
        await waitFor(`!document.querySelector('.planner-search-actions button').disabled`)
        assert.equal(scheduleRequests.at(-1).refresh, true)
        await click('Add results to saved schedules')
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        const imported = snapshot.records.find((r) => r.kind === 'schedule' && r.value).value
        assert.equal(imported.origin, '출발터미널')
        assert.equal(imported.times[0].nextDay, true)
        assert.equal(imported.times[1].arrival, '')
        assert.ok(imported.notes.includes('01:00 (+1 day)'))
        assert.ok(imported.notes.includes('A2 → B'))
        assert.ok(imported.notes.includes('transportation.asamaru.net'))
        assert.equal(
          await evaluate(
            `document.querySelector('.planner-services .planner-route-fields label:nth-child(3) select').value`
          ),
          '출발터미널'
        )
        await evaluate(
          `(() => { const select = document.querySelector('.planner-search select'); select.value = 'train'; select.dispatchEvent(new Event('change', {bubbles:true})); })()`
        )
        await waitFor(
          `document.querySelector('.planner-search input[aria-label="Departure terminal / station"]').value === ''`
        )
        assert.equal(
          await evaluate(
            `document.querySelector('.planner-search input[aria-label="Arrival terminal / station"]').value`
          ),
          ''
        )
        assert.equal(
          await evaluate(`document.querySelectorAll('.planner-search tbody tr').length`),
          0
        )
        await evaluate(`document.querySelector('.planner-terminal-input button').click()`)
        await waitFor(
          `document.querySelector('.planner-terminal-options')?.textContent.includes('출발터미널(기차)')`
        )
        await evaluate(
          `(() => { const select = document.querySelector('.planner-search select'); select.value = 'express'; select.dispatchEvent(new Event('change', {bubbles:true})); })()`
        )
        await waitFor(`!document.querySelector('.planner-terminal-input button').disabled`)
        await evaluate(`document.querySelector('.planner-terminal-input button').click()`)
        await waitFor(
          `document.querySelector('.planner-terminal-options')?.textContent.includes('출발터미널(고속)')`
        )
        await evaluate(
          `(() => { const select = document.querySelector('.planner-search select'); select.value = 'subway'; select.dispatchEvent(new Event('change', {bubbles:true})); })()`
        )
        await waitFor(
          `document.querySelector('.planner-search').textContent.includes('Subway schedules are not connected yet')`
        )
        assert.equal(
          await evaluate(
            `document.querySelector('.planner-search input[aria-label="Departure terminal / station"]').disabled`
          ),
          true
        )
        await click('← Main menu')
        await waitFor(`document.querySelectorAll('.planner-bar').length === 4`)
        assert.deepEqual(
          await evaluate(
            `[...document.querySelectorAll('.planner-bar-copy strong')].map(el => el.textContent)`
          ),
          ['Missionary workbook', 'Route Planner', 'Scheduler', 'Tickets']
        )
        await evaluate(`document.querySelector('.planner-bar--routes').click()`)
        await waitFor(`!!document.querySelector('[aria-label="Station directory"]')`)
        const byLabel = async (label) =>
          evaluate(`document.querySelector('[aria-label=${JSON.stringify(label)}]').click()`)
        const choose = async (label, name) => {
          await input(`[aria-label="${label}"]`, name)
          await waitFor(
            `document.querySelector('[aria-label=${JSON.stringify(label)}]').value.includes(${JSON.stringify(name)})`
          )
        }
        await click('+ Add station')
        await evaluate(
          `(() => { const select = document.querySelector('[aria-label="Add directory station"] select'); select.value='train'; select.dispatchEvent(new Event('change',{bubbles:true})); })()`
        )
        await waitFor(`!document.querySelector('[aria-label="Directory station"]').disabled`)
        await input('[aria-label="Directory station"]', 'Custom terminal')
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Add directory station"] button[type="submit"]').disabled`
          ),
          true
        )
        await input('[aria-label="Directory station"]', '연결시험역')
        await click('Add selected station')
        await waitFor(`!!document.querySelector('[aria-label="Delete station 연결시험역"]')`)
        assert.equal(
          await evaluate(`document.querySelectorAll('button[aria-label^="Edit station "]').length`),
          0
        )
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="In person ticket for 연결시험역"]').checked`
          ),
          false
        )
        await byLabel('In person ticket for 연결시험역')
        await click('+ Add connection')
        await choose('Connection station A', '수지구청역')
        await choose('Connection station B', '연결시험역')
        await click('Save connection')
        await waitFor(`document.querySelectorAll('[aria-label="Station connection"]').length === 2`)
        assert.equal(
          await evaluate(
            `[...document.querySelectorAll('.route-station-group')].every(el => !el.open)`
          ),
          true
        )
        await evaluate(`document.querySelector('.route-station-group > summary').click()`)
        const connectionOrigin = await evaluate(
          `document.querySelector('.route-station-group > summary').textContent`
        )
        await evaluate(`document.querySelector('.route-station-group > button').click()`)
        await waitFor(
          `document.activeElement === document.querySelector('[aria-label="Connection editor"]')`
        )
        assert.ok(
          (
            await evaluate(`document.querySelector('[aria-label="Connection station A"]').value`)
          ).includes(connectionOrigin)
        )
        assert.equal(
          await evaluate(`document.querySelector('[aria-label="Connection station B"]').value`),
          ''
        )
        await click('Cancel')
        await click('Edit connection')
        await waitFor(
          `document.activeElement === document.querySelector('[aria-label="Connection editor"]')`
        )
        await input('[aria-label="Connection editor"] input[type="number"]', '25')
        await click('Save connection')
        await waitFor(
          `document.querySelector('[aria-label="Station connection"]').textContent.includes('25 min')`
        )
        // Reversed endpoints are the same connection, so duplicate reverse links are rejected.
        await click('+ Add connection')
        await choose('Connection station A', '연결시험역')
        await choose('Connection station B', '수지구청역')
        await click('Save connection')
        await waitFor(
          `document.querySelector('.route-planner').textContent.includes('already have a connection')`
        )
        await click('Cancel')
        await click('Area routes')
        await click('+ Add area')
        await input('[aria-label="Area editor"] label input', '시험지역')
        await input('[aria-label="Zone"]', '전주')
        await input('[aria-label="Connect an area"]', 'initial-수지')
        await choose('Available station', '연결시험역')
        await click('+ Add to area')
        await click('Save area')
        await waitFor(`!!document.querySelector('[aria-label="Area 시험지역"]')`)
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Area 시험지역"]').closest('section').querySelector('.planner-zone').textContent`
          ),
          '전주'
        )
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Area 수지"]').textContent.includes('Direct meetup · 시험지역')`
          ),
          true
        )
        await byLabel('Edit area 시험지역')
        await evaluate(
          `document.querySelector('[aria-label="Area editor"] .route-access-list:last-of-type button').click()`
        )
        await waitFor(
          `document.activeElement === document.querySelector('[aria-label="Area editor"]')`
        )
        await input('[aria-label="Area editor"] label input', '수정지역')
        await click('Save area')
        await waitFor(`!!document.querySelector('[aria-label="Area 수정지역"]')`)
        await click('Route connectivity')
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="In person ticket for 연결시험역"]').checked`
          ),
          true
        )
        await waitFor(
          `document.querySelector('.route-connection-sections').textContent.includes('연결시험역')`
        )
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        const savedConnection = snapshot.records.find(
          (r) => r.kind === 'route-connection' && r.value
        )
        assert.equal(savedConnection.value.bidirectional, true)
        assert.equal(savedConnection.value.minutes, 25)
        assert.equal(
          snapshot.records.find((r) => r.kind === 'route-station' && r.value?.name === '연결시험역')
            .value.inPersonTicket,
          true
        )
        assert.equal(
          routeDisk.records.find(
            (r) => r.kind === 'route-station' && r.value?.name === '연결시험역'
          ).value.inPersonTicket,
          true
        )
        assert.equal(
          snapshot.records.find((r) => r.kind === 'route-area' && r.value?.name === '수정지역')
            .value.stations[0],
          savedConnection.value.destination
        )
        assert.equal(
          await evaluate(
            `[...document.querySelectorAll('.route-planner button')].some(button => button.textContent.includes('Load website'))`
          ),
          false
        )
        assert.equal(
          await evaluate(
            `document.querySelectorAll('[aria-label="Edit station 출발터미널"]').length`
          ),
          0
        )
        await byLabel('Delete station 연결시험역')
        await waitFor(`!!document.querySelector('dialog[open][role="alertdialog"]')`)
        assert.match(await evaluate(`document.querySelector('dialog').textContent`), /연결시험역/)
        assert.equal(
          await evaluate(`document.querySelectorAll('[aria-label="Station connection"]').length`),
          2
        )
        await click('Cancel')
        await waitFor(`!document.querySelector('dialog[open]')`)
        assert.ok(
          await evaluate(`!!document.querySelector('[aria-label="Delete station 연결시험역"]')`)
        )
        assert.equal(
          await evaluate(`document.querySelectorAll('[aria-label="Station connection"]').length`),
          2
        )
        await byLabel('Delete station 연결시험역')
        await click('Delete station and links')
        await waitFor(`document.querySelectorAll('[aria-label="Station connection"]').length === 0`)
        // Deleting an implicit starting station/area must also survive reload.
        await byLabel('Delete station 공주종합버스터미널')
        await click('Delete station and links')
        await click('Area routes')
        await waitFor(
          `document.querySelector('[aria-label="Area 수정지역"]').textContent.includes('No stations assigned')`
        )
        await byLabel('Delete area 신풍')
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        assert.equal(snapshot.records.find((r) => r.id === savedConnection.id).value, null)
        assert.deepEqual(
          snapshot.records.find((r) => r.id === 'route-area:initial-공주').value.stations,
          []
        )
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`document.querySelectorAll('.radial-segment-path').length > 0`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--routes')`)
        await evaluate(`document.querySelector('.planner-bar--routes').click()`)
        await waitFor(`!!document.querySelector('[aria-label="Station directory"]')`)
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Delete station 공주종합버스터미널"]') === null`
          ),
          true
        )
        assert.equal(
          await evaluate(
            `document.querySelectorAll('[aria-label="Edit station 출발터미널"]').length`
          ),
          0
        )
        await click('Area routes')
        assert.equal(
          await evaluate(`document.querySelector('[aria-label="Area 신풍"]') === null`),
          true
        )
        await byLabel('Delete area 수정지역')
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        // Standalone keeps its manually managed station list across reloads.
        routeDisk = null
        await evaluate(
          `localStorage.removeItem('transfer-planner:v1'); localStorage.removeItem('transfer-planner:route-cache:v1')`
        )
        officeMode = 'standalone'
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`document.querySelectorAll('.radial-segment-path').length > 0`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--routes')`)
        await evaluate(`document.querySelector('.planner-bar--routes').click()`)
        await waitFor(`!!document.querySelector('[aria-label="Station directory"]')`)
        assert.equal(
          await evaluate(
            `[...document.querySelectorAll('.route-planner button')].some(button => button.textContent.includes('Load website'))`
          ),
          false
        )
        assert.equal(
          await evaluate(
            `JSON.parse(localStorage.getItem('transfer-planner:v1')).filter(r => r.kind === 'route-station').length`
          ),
          0
        )
        assert.equal(await evaluate("document.querySelectorAll('.route-directory-row').length"), 0)
        // Load a legacy override to exercise the old implicit directory migration.
        await evaluate(
          `localStorage.setItem('transfer-planner:v1',JSON.stringify([{id:'route-area:initial-legacy',kind:'route-area',value:null,revision:1}])) ; localStorage.removeItem('transfer-planner:route-cache:v1')`
        )
        routeDisk = null
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor("!!document.querySelector('.radial-segment-path')")
        await evaluate(
          "document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click',{bubbles:true}))"
        )
        await waitFor("!!document.querySelector('.planner-bar--routes')")
        await evaluate("document.querySelector('.planner-bar--routes').click()")
        await waitFor("!!document.querySelector('.route-directory-row')")
        await byLabel('Delete station 공주종합버스터미널')
        await click('Delete station and links')
        await byLabel('In person ticket for 수지구청역')
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`document.querySelectorAll('.radial-segment-path').length > 0`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--routes')`)
        await evaluate(`document.querySelector('.planner-bar--routes').click()`)
        await waitFor(`!!document.querySelector('[aria-label="Station directory"]')`)
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Delete station 공주종합버스터미널"]') === null`
          ),
          true
        )
        assert.equal(
          await evaluate(
            `document.querySelectorAll('[aria-label="Edit station 출발터미널"]').length`
          ),
          0
        )
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="In person ticket for 수지구청역"]').checked`
          ),
          true
        )
        const userRoutes = require('./routeFixture.cjs').file
        await evaluate(`(() => {
          const transfer = new DataTransfer();
          transfer.items.add(new File([${JSON.stringify(JSON.stringify(userRoutes))}], 'routes.json', {type:'application/json'}));
          const input = document.querySelector('[aria-label="Import Route Planner file"]');
          input.files = transfer.files; input.dispatchEvent(new Event('change', {bubbles:true}));
        })()`)
        await waitFor(
          `document.querySelectorAll('[aria-label="Station connection"]').length === 264`
        )
        assert.equal(
          await evaluate(`(() => {
            const labels = [...document.querySelectorAll('.route-station-group > summary')].map(el => el.textContent);
            return labels.includes('수원역 (고속철도)/(지하철)') &&
              labels.includes('김제역 (고속철도)') &&
              labels.every(label => !label.includes('(기차)') && !label.includes('(고속철도) (고속철도)'));
          })()`),
          true
        )
        assert.deepEqual(
          await evaluate(
            `[...document.querySelectorAll('.route-connection-section')].map(section => [section.getAttribute('aria-label'), section.querySelectorAll('[aria-label="Station connection"]').length])`
          ),
          [
            ['Intercity Bus Terminal', 194],
            ['Train Station', 16],
            ['Subway Station', 42],
            ['Within Walking/Bus Distance', 12]
          ]
        )
        assert.equal(
          await evaluate(`[...document.querySelectorAll('.route-connection-section')].every(section => {
          const names = [...section.querySelectorAll('.route-station-group > summary')].map(el => el.textContent);
          return names.length === new Set(names).size && JSON.stringify(names) === JSON.stringify([...names].sort((a,b)=>a.localeCompare(b,'ko')));
        })`),
          true
        )
        await evaluate(`document.querySelector('.route-connection-section summary').click()`)
        assert.equal(
          await evaluate(`document.querySelector('.route-connection-section').open`),
          false
        )
        await evaluate(`document.querySelector('.route-connection-section summary').click()`)
        await evaluate(
          `document.querySelector('[aria-label="Station connection"] .planner-delete').click()`
        )
        await waitFor(
          `document.querySelectorAll('[aria-label="Station connection"]').length === 262`
        )
        assert.equal(
          routeDisk.records.filter((r) => r.kind === 'route-connection' && r.value).length,
          131
        )
        assert.ok(routeDisk.pending.length > 0)
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`!!document.querySelector('.radial-segment-path')`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--routes')`)
        await evaluate(`document.querySelector('.planner-bar--routes').click()`)
        await waitFor(
          `document.querySelectorAll('[aria-label="Station connection"]').length === 262`
        )
        // A previously linked library resumes pending edits only for the same office.
        routeDisk.officeId = 'planner-test'
        routeDisk.savedAt = Date.now() + 1000
        snapshot = {
          officeId: 'planner-test',
          cursor: 100,
          records: [
            {
              id: 'planner-column:csv-notes',
              kind: 'planner-column',
              revision: 1,
              value: { id: 'csv-notes', label: 'CSV Notes' }
            }
          ]
        }
        await evaluate(`localStorage.removeItem('office-draft:v1:https://planner-test')`)
        officeMode = 'office'
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`!!document.querySelector('.radial-segment-path')`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--routes')`)
        await evaluate(`document.querySelector('.planner-bar--routes').click()`)
        await waitFor(
          `document.querySelectorAll('[aria-label="Station connection"]').length === 262`
        )
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        assert.equal(
          snapshot.records.filter((r) => r.kind === 'route-connection' && r.value).length,
          131
        )
        assert.equal(routeDisk.pending.length, 0)
        assert.equal(
          snapshot.records.find((r) => r.kind === 'route-station' && r.value?.name === '수지구청역')
            .value.inPersonTicket,
          true
        )
        // CSV imports use normal saved records in office and standalone modes.
        await click('Missionary workbook')
        await click('+ Add missionary')
        await waitFor(`document.querySelectorAll('.planner-sheet tbody tr').length === 1`)
        await evaluate(`document.querySelector('[aria-label="Elder/Sister, row 1"]').click()`)
        await input('[aria-label="First name, row 1"]', '김민수')
        await input('[aria-label="Current area, row 1"]', '수지')
        await input('[aria-label="New area, row 1"]', '수지')
        await input('[aria-label="From departure, row 1"]', '08:45')
        await input('[aria-label="Until departure, row 1"]', '18:00')
        await waitFor(`!!document.querySelector('[aria-label="CSV Notes, row 1"]')`)
        await input('[aria-label="CSV Notes, row 1"]', '함께, "travel"')
        await click('Export workbook')
        await waitFor(
          `document.querySelector('.workbook-files [role="status"]')?.textContent === 'Workbook exported.'`
        )
        assert.ok(
          exportedWorkbook.includes('Preferred departure from,Preferred departure until,CSV Notes')
        )
        assert.ok(exportedWorkbook.includes('Sister,김민수'))
        assert.ok(exportedWorkbook.includes('08:45,18:00'))
        assert.equal(exportedWorkbook.includes('Test scenario'), false)
        assert.ok(exportedWorkbook.includes('"함께, ""travel"""'))
        workbookCsv = exportedWorkbook
        await click('Import workbook')
        await waitFor(`!!document.querySelector('.workbook-import-dialog[open]')`)
        assert.equal(
          await evaluate(
            `document.querySelector('[name="workbook-import-mode"][value="append"]').checked`
          ),
          true
        )
        await click('Cancel')
        await waitFor(`!document.querySelector('.workbook-import-dialog')`)
        await click('Import workbook')
        await click('Append from CSV')
        await waitFor(`document.querySelectorAll('.planner-sheet tbody tr').length === 2`)
        await click('Import workbook')
        await evaluate(
          `document.querySelector('[name="workbook-import-mode"][value="replace"]').click()`
        )
        workbookCsv = exportedWorkbook.replace('First name,', 'Wrong header,')
        await click('Replace from CSV')
        await waitFor(
          `document.querySelector('.workbook-files [role="alert"]')?.textContent.includes('exactly match')`
        )
        assert.equal(
          await evaluate(`document.querySelectorAll('.planner-sheet tbody tr').length`),
          2
        )
        workbookCsv = null
        await click('Import workbook')
        await click('Append from CSV')
        await waitFor(`!document.querySelector('.workbook-files button').disabled`)
        assert.equal(
          await evaluate(`document.querySelectorAll('.planner-sheet tbody tr').length`),
          2
        )
        workbookCsv = exportedWorkbook
        await click('Import workbook')
        await evaluate(
          `document.querySelector('[name="workbook-import-mode"][value="replace"]').click()`
        )
        await click('Replace from CSV')
        await waitFor(`document.querySelectorAll('.planner-sheet tbody tr').length === 1`)
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]').textContent.includes('Office shared Saved')`
        )
        assert.equal(snapshot.records.filter((r) => r.kind === 'missionary' && r.value).length, 1)
        assert.equal(
          snapshot.records.filter((r) => r.kind === 'route-connection' && r.value).length,
          131
        )
        assert.equal(
          snapshot.records.find((r) => r.kind === 'missionary' && r.value).value.cells
            .preferredDepartureStart,
          '08:45'
        )

        officeMode = 'standalone'
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`!!document.querySelector('.radial-segment-path')`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--workbook')`)
        await evaluate(`document.querySelector('.planner-bar--workbook').click()`)
        // Standalone has a separate workbook and therefore uses its own export template.
        await click('+ Add missionary')
        await waitFor(`document.querySelectorAll('.planner-sheet tbody tr').length === 1`)
        await input('[aria-label="First name, row 1"]', 'Standalone CSV')
        await input('[aria-label="Current area, row 1"]', '수지')
        await input('[aria-label="New area, row 1"]', '수지')
        await click('Export workbook')
        await waitFor(
          `document.querySelector('.workbook-files [role="status"]')?.textContent === 'Workbook exported.'`
        )
        workbookCsv = exportedWorkbook
        const beforeImport = await evaluate(
          `document.querySelectorAll('.planner-sheet tbody tr').length`
        )
        await click('Import workbook')
        await click('Append from CSV')
        await waitFor(
          `document.querySelectorAll('.planner-sheet tbody tr').length === ${beforeImport * 2}`
        )
        await click('Import workbook')
        await evaluate(
          `document.querySelector('[name="workbook-import-mode"][value="replace"]').click()`
        )
        await click('Replace from CSV')
        await waitFor(
          `document.querySelectorAll('.planner-sheet tbody tr').length === ${beforeImport}`
        )
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await waitFor(`!!document.querySelector('.radial-segment-path')`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--workbook')`)
        await evaluate(`document.querySelector('.planner-bar--workbook').click()`)
        await waitFor(
          `document.querySelectorAll('.planner-sheet tbody tr').length === ${beforeImport}`
        )
        assert.equal(
          await evaluate(`document.querySelector('[aria-label="First name, row 1"]').value`),
          'Standalone CSV'
        )
        console.log(
          'Transfer Planner: workbook CSV export, append/replace imports, schedules, tickets, route CRUD, bidirectional connections, deletion cleanup, office and standalone persistence passed.'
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
