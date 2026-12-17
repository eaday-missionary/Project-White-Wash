/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Hidden Electron integration test with isolated data. */
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')
if (!process.versions.electron) {
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = require('node:child_process').spawn(require('electron'), [__filename], {
    env,
    stdio: 'inherit'
  })
  child.on('exit', (code) => {
    process.exitCode = code ?? 1
  })
} else {
  const { app, BrowserWindow, ipcMain } = require('electron')
  app.setPath('userData', fs.mkdtempSync(path.join(os.tmpdir(), 'white-wash-tickets-ui-')))
  app
    .whenReady()
    .then(async () => {
      const record = (kind, value) => ({ id: `${kind}:${value.id}`, kind, value, revision: 1 })
      const stations = [
        { id: 'test-S', name: '출발지하철역', mode: 'subway', notes: '' },
        {
          id: 'test-A',
          name: '출발터미널',
          mode: 'intercity',
          sourceId: 'source-A',
          notes: '',
          inPersonTicket: true
        },
        {
          id: 'test-B',
          name: '도착터미널',
          mode: 'intercity',
          sourceId: 'source-B',
          notes: '',
          inPersonTicket: true
        }
      ]
      let snapshot = {
        officeId: 'tickets-ui',
        cursor: 1,
        records: [
          ...stations.map((s) => record('route-station', s)),
          { id: 'route-area:initial-전주', kind: 'route-area', value: null, revision: 1 },
          { id: 'route-area:initial-수원', kind: 'route-area', value: null, revision: 1 },
          record('route-connection', {
            id: 'local',
            origin: 'test-S',
            destination: 'test-A',
            method: 'subway',
            bidirectional: true,
            minutes: 20,
            notes: ''
          }),
          record('route-connection', {
            id: 'bus',
            origin: 'test-A',
            destination: 'test-B',
            method: 'intercity',
            bidirectional: true,
            minutes: null,
            notes: ''
          }),
          record('route-area', {
            id: 'home',
            name: 'Test Home',
            zone: '경기',
            stations: ['test-S'],
            notes: ''
          }),
          record('route-area', {
            id: 'new',
            name: 'Test New',
            zone: '수원',
            stations: ['test-B'],
            notes: ''
          }),
          record('missionary', {
            id: 'kim',
            cells: {
              firstName: 'Kim',
              title: 'Sister',
              lastName: 'Test',
              currentArea: 'Test Home',
              newArea: 'Test New',
              currentCompanion: 'Lee Test',
              newCompanion: 'Park Test'
            }
          }),
          record('missionary', {
            id: 'lee',
            cells: {
              firstName: 'Lee',
              lastName: 'Test',
              currentArea: 'Test Home',
              newArea: 'Test Home',
              currentCompanion: 'Kim Test',
              newCompanion: 'Other'
            }
          }),
          record('missionary', {
            id: 'park',
            cells: {
              firstName: 'Park',
              lastName: 'Test',
              currentArea: 'Test New',
              newArea: 'Test New',
              currentCompanion: 'Other',
              newCompanion: 'Kim Test'
            }
          })
        ]
      }
      let routeCache = null
      let officeMode = 'office'
      let commits = 0
      const requests = []
      ipcMain.handle('office:settings', () => ({
        mode: officeMode,
        address: 'https://tickets-test'
      }))
      ipcMain.handle('window:is-maximized', () => false)
      ipcMain.handle('content:load', () => null)
      ipcMain.handle('content:save', () => {})
      ipcMain.handle('office:route-cache', (_e, action, value) => {
        if (action === 'save') routeCache = value
        return action === 'load' ? routeCache : null
      })
      ipcMain.handle('office:request', (_e, route, body) => {
        if (route === '/snapshot') return { status: 200, body: snapshot }
        if (route === '/transport/stations')
          return {
            status: 200,
            body: {
              stations:
                body.provider === 'intercity'
                  ? stations
                      .filter((s) => s.mode === 'intercity')
                      .map((s) => ({ id: s.sourceId, name: s.name }))
                  : []
            }
          }
        if (route === '/transport/search') {
          requests.push(body)
          assert.equal(body.provider, 'intercity')
          assert.equal(body.origin, 'source-A')
          assert.equal(body.destination, 'source-B')
          return {
            status: 200,
            body: {
              origin: '출발터미널',
              destination: '도착터미널',
              fetchedAt: '2026-12-09T00:00:00Z',
              source: 'transportation.asamaru.net',
              sourceUrl: 'https://transportation.asamaru.net/test/',
              sourceUpdatedAt: '2026-12-08T00:00:00Z',
              departures: [
                {
                  departure: '09:00',
                  arrival: '10:00',
                  service: '일반',
                  arrivalDayOffset: 0,
                  fare: 1000,
                  duration: '01:00'
                },
                ...['11:00', '14:00'].map((departure) => ({
                  departure,
                  arrival: departure === '11:00' ? '12:00' : '15:00',
                  service: '일반',
                  arrivalDayOffset: 0,
                  fare: 1000,
                  duration: '01:00'
                }))
              ]
            }
          }
        }
        assert.equal(route, '/commit')
        assert.equal(officeMode, 'office')
        commits++
        const records = new Map(snapshot.records.map((r) => [r.id, r]))
        for (const change of body.changes)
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
        width: 1500,
        height: 1100,
        webPreferences: {
          preload: path.resolve('out/preload/index.js'),
          sandbox: false,
          offscreen: true
        }
      })
      const evaluate = (script) => win.webContents.executeJavaScript(script)
      const waitFor = async (script) => {
        for (let i = 0; i < 200; i++) {
          if (await evaluate(script)) return
          await new Promise((r) => setTimeout(r, 30))
        }
        throw Error('Timed out: ' + script)
      }
      const click = (text) =>
        evaluate(
          `(() => {const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(text)});if(!b)throw Error('Button missing');b.click()})()`
        )
      const enterPlanner = async () => {
        await waitFor(`!!document.querySelector('.radial-segment-path')`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click',{bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--tickets')`)
        await evaluate(`document.querySelector('.planner-bar--tickets').click()`)
      }
      try {
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await enterPlanner()
        await waitFor(
          `!!document.querySelector('.ticket-generator .planner-toolbar button:not(:disabled)')`
        )
        await click('Final Output')
        await waitFor(
          `document.querySelector('.planner-empty')?.textContent.includes('Generate tickets')`
        )
        await click('Travel plans')
        await click('Generate tickets')
        await waitFor(`document.querySelectorAll('.ticket-legs > li').length === 2`)
        assert.equal(
          await evaluate(`!!document.querySelector('.ticket-generator [role="alert"]')`),
          false
        )
        const first = await evaluate(`document.querySelector('.planner-ticket').innerText`)
        assert.match(first, /Kim Test/)
        assert.match(first, /Leg 1/)
        assert.match(first, /Leg 2/)
        assert.match(first, /Depart 09:00/)
        assert.match(first, /Arrive 10:00/)
        assert.match(first, /Park Test will be waiting/)
        assert.doesNotMatch(first, /일반|우등|1,000|01:00/)
        assert.equal(
          await evaluate(
            `document.querySelector('.ticket-legs > li:first-child .ticket-purchase-warning')`
          ),
          null
        )
        assert.deepEqual(
          await evaluate(
            `[...document.querySelectorAll('.planner-ticket:first-child .ticket-purchase-warning')].map(p=>p.textContent)`
          ),
          ['WARNING! You must purchase tickets in person at 출발터미널']
        )
        assert.equal(
          await evaluate(
            `(() => {const leg=document.querySelectorAll('.ticket-legs > li')[1]; return !!(leg.querySelector('.ticket-purchase-warning').compareDocumentPosition(leg.querySelector('h4')) & Node.DOCUMENT_POSITION_FOLLOWING)})()`
          ),
          true
        )
        assert.equal(
          await evaluate(
            `document.querySelector('.ticket-legs > li').innerText.includes('Depart')`
          ),
          false
        )
        assert.equal(requests.length, 1)
        await click('Final Output')
        await waitFor(`!!document.querySelector('[aria-label="Final ticket output"]')`)
        const plain = await evaluate(
          `document.querySelector('[aria-label="Final ticket output"]').value`
        )
        assert.match(
          plain,
          /Sister Test\nWARNING! Please make sure your bus card is charged before you travel!/
        )
        assert.match(plain, /=== 경기 ===.*Sister Test.*=== 수원 ===/s)
        assert.match(plain, /Departure time: 09:00/)
        assert.match(plain, /Elder Test will be waiting/)
        assert.match(plain, /WARNING! You must purchase tickets in person at 출발터미널/)
        assert.ok(plain.indexOf('Sister Test\n') < plain.indexOf('Elder Test\n'))
        assert.doesNotMatch(
          plain,
          /Needs review|Current companion|New companion|Timetable source|asamaru|우등|일반/
        )
        await click('Ticket text')
        await waitFor(
          `document.querySelector('textarea[aria-label="Ticket text"]')?.value.includes('09:00')`
        )
        await click('Travel plans')
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Travel plan for Kim Test"]').disabled`
          ),
          false
        )
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Travel plan for Kim Test"]').options.length`
          ),
          3
        )
        await evaluate(
          `(()=>{const s=document.querySelector('[aria-label="Travel plan for Kim Test"]');s.value='2';s.dispatchEvent(new Event('change',{bubbles:true}))})()`
        )
        await waitFor(
          `document.querySelector('.planner-ticket').textContent.includes('Depart 14:00')`
        )
        assert.equal(
          await evaluate(
            `document.querySelector('.planner-ticket .ticket-purchase-warning').textContent`
          ),
          'WARNING! You must purchase tickets in person at 출발터미널'
        )
        assert.match(
          await evaluate(`document.querySelectorAll('.planner-ticket')[2].textContent`),
          /15:00/
        )
        assert.equal(requests.length, 1)
        await click('Final Output')
        await waitFor(
          `document.querySelector('[aria-label="Final ticket output"]')?.value.includes('Departure time: 14:00')`
        )
        assert.match(
          await evaluate(`document.querySelector('[aria-label="Final ticket output"]').value`),
          /15:00/
        )
        assert.equal(
          requests.length,
          1,
          'Final Output reuses the selected tickets without requests'
        )
        await click('Travel plans')
        await evaluate(
          `(()=>{const s=document.querySelector('[aria-label="Travel plan for Kim Test"]');s.value='0';s.dispatchEvent(new Event('change',{bubbles:true}))})()`
        )
        await waitFor(
          `document.querySelector('.planner-ticket').textContent.includes('Depart 09:00')`
        )

        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]')?.textContent.includes('Office shared Saved')`
        )
        assert.ok(snapshot.records.some((r) => r.kind === 'planner-tickets'))
        // Exercise saved meetup panels, including both companion columns and a visitor.
        const saved = snapshot.records.find((r) => r.kind === 'planner-tickets').value
        const kim = saved.tickets.find((t) => t.id === 'kim')
        kim.currentCompanions.push('Second Current')
        kim.newCompanions.push('Second New')
        kim.meetups = [...kim.currentCompanions, ...kim.newCompanions, 'Visiting Test'].map(
          (name, i) => ({
            missionaryId: `meeting-${i}`,
            name,
            station: 'test-A',
            start: 520,
            end: 540,
            leg: 1,
            waiting: true
          })
        )
        const lee = saved.tickets.find((t) => t.id === 'lee')
        lee.meetups = [{ ...kim.meetups[0], name: 'Kim Test', missionaryId: 'kim', leg: 0 }]
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await enterPlanner()
        await waitFor(`document.querySelectorAll('.ticket-legs > li').length === 2`)
        assert.equal(
          await evaluate(`!!document.querySelector('.ticket-generator [role="alert"]')`),
          false
        )
        assert.equal(await evaluate(`document.querySelectorAll('.ticket-meetups').length`), 1)
        await click('Final Output')
        await waitFor(`!!document.querySelector('[aria-label="Final ticket output"]')`)
        assert.doesNotMatch(
          await evaluate(`document.querySelector('[aria-label="Final ticket output"]').value`),
          /Visiting Test|missionary meetups|Timetable source|review/i
        )
        await click('Travel plans')
        assert.equal(await evaluate(`document.querySelector('.ticket-meetups').open`), false)
        assert.equal(
          await evaluate(`document.querySelector('.ticket-meetups summary').textContent`),
          'missionary meetups'
        )
        await evaluate(`document.querySelector('.ticket-meetups summary').click()`)
        assert.equal(await evaluate(`document.querySelector('.ticket-meetups').open`), true)
        assert.equal(
          await evaluate(`document.querySelector('.ticket-meetups ul').innerText.trim()`),
          'Meet Visiting Test at 출발터미널, 08:40.'
        )
        await click('Missionary workbook')
        await waitFor(`!!document.querySelector('[aria-label="Until departure, row 1"]')`)
        assert.equal(
          await evaluate(`document.querySelector('[aria-label="Current area, row 1"]').tagName`),
          'SELECT'
        )
        assert.equal(
          await evaluate(`document.querySelector('[aria-label="New area, row 1"]').tagName`),
          'SELECT'
        )
        const areaOptions = await evaluate(
          `[...document.querySelector('[aria-label="Current area, row 1"]').options].map(o=>o.value)`
        )
        assert.ok(
          await evaluate(`!!document.querySelector('[aria-label="Second new companion, row 1"]')`)
        )
        assert.ok(areaOptions.includes('Test Home'))
        assert.ok(areaOptions.includes('Test New'))
        assert.ok(!areaOptions.includes('전주'))
        assert.ok(!areaOptions.includes('수원'))

        assert.ok(
          await evaluate(
            `!!document.querySelector('[aria-label="Second current companion, row 1"]')`
          )
        )
        assert.ok(
          await evaluate(
            `document.querySelector('[aria-label="Training, row 1"]').type==='checkbox'`
          )
        )
        assert.equal(
          await evaluate(`document.querySelector('.planner-general-settings').open`),
          false
        )
        await evaluate(`document.querySelector('.planner-general-settings').open=true`)
        await evaluate(
          `document.querySelector('[aria-label="Zone organization preference"]').click()`
        )
        await click('Tickets')
        await waitFor(
          `document.querySelectorAll('.ticket-generator .planner-zone')[1]?.closest('section').textContent.includes('Kim Test')`
        )
        assert.equal(
          await evaluate(`!!document.querySelector('.ticket-generator [role="alert"]')`),
          false
        )
        await click('Final Output')
        await waitFor(
          `/=== 수원 ===.*Sister Test/s.test(document.querySelector('[aria-label="Final ticket output"]')?.value)`
        )
        await click('Travel plans')
        await click('Missionary workbook')
        await evaluate(`document.querySelector('.planner-general-settings').open=true`)
        await evaluate(`document.querySelector('[aria-label="Move Subway up"]').click()`)
        await click('Save general settings')
        await evaluate(`document.querySelector('.planner-trainer-settings').open=true`)
        await evaluate(
          `(()=>{const form=document.querySelector('.planner-trainer-settings form');const s=form.querySelector('select');s.value='test-A';s.dispatchEvent(new Event('change',{bubbles:true}))})()`
        )
        await click('Add terminal')
        await evaluate(
          `(()=>{const s=document.querySelectorAll('.planner-training-terminals select')[1];s.value='test-B';s.dispatchEvent(new Event('change',{bubbles:true}))})()`
        )
        await click('Save trainer settings')
        await click('Save all')
        await waitFor(
          `document.querySelector('[role="status"]')?.textContent.includes('Office shared Saved')`
        )
        assert.ok(!snapshot.records.some((r) => r.kind === 'planner-settings'))
        const localRules = await evaluate(
          `JSON.parse(localStorage.getItem('transfer-planner:v1')).filter(r=>r.kind==='planner-settings').map(r=>r.value)`
        )
        assert.ok(
          localRules.some((r) => r.location === 'test-A' && r.additionalLocations?.[0] === 'test-B')
        )
        assert.ok(localRules.some((r) => r.priority?.[0] === 'subway'))
        await click('Tickets')
        await waitFor(`!!document.querySelector('.ticket-generator [role="alert"]')`)
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Travel plan for Kim Test"]').disabled`
          ),
          true
        )
        assert.match(
          await evaluate(`document.querySelector('[aria-label="Travel plan for Kim Test"]').title`),
          /Regenerate tickets/
        )
        await click('Update travel plans')
        await waitFor(
          `!document.querySelector('.ticket-generator [role="alert"]') && document.querySelector('[aria-label="Travel plan for Kim Test"]')?.disabled===false`
        )
        assert.equal(
          await evaluate(
            `document.querySelector('[aria-label="Travel plan for Kim Test"]').options.length`
          ),
          3
        )
        await click('Missionary workbook')
        await waitFor(`!!document.querySelector('[aria-label="Until departure, row 1"]')`)

        await evaluate(
          `(() => {const el=document.querySelector('[aria-label="Until departure, row 1"]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,'08:45');el.dispatchEvent(new Event('input',{bubbles:true}))})()`
        )
        await click('Tickets')
        await waitFor(
          `document.querySelector('.ticket-generator [role="alert"]')?.textContent.includes('out of date')`
        )
        await click('Regenerate tickets')
        await waitFor(
          `document.querySelector('[aria-label="Travel plan for Kim Test"]')?.closest('.planner-ticket').textContent.includes('ROUTE NOT FOUND')`
        )
        assert.equal(await evaluate(`document.querySelectorAll('.ticket-legs > li').length`), 0)
        assert.equal(
          await evaluate(`!!document.querySelector('.ticket-generator [role="alert"]')`),
          false
        )
        const standalone = snapshot.records
          .filter((r) => r.kind !== 'planner-tickets')
          .map((r) =>
            r.kind === 'missionary'
              ? {
                  ...r,
                  value: { ...r.value, cells: { ...r.value.cells, preferredDepartureEnd: '' } }
                }
              : r
          )
        await evaluate(
          `localStorage.setItem('transfer-planner:v1', ${JSON.stringify(JSON.stringify(standalone))})`
        )
        officeMode = 'standalone'
        const before = commits
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await enterPlanner()
        await waitFor(
          `!!document.querySelector('.ticket-generator .planner-toolbar button:not(:disabled)')`
        )
        await click('Generate tickets')
        await waitFor(`document.querySelectorAll('.ticket-legs > li').length === 2`)
        assert.equal(
          await evaluate(
            `JSON.parse(localStorage.getItem('transfer-planner:v1')).filter(r=>r.kind==='planner-tickets').length`
          ),
          1
        )
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await enterPlanner()
        await waitFor(`document.querySelectorAll('.ticket-legs > li').length === 2`)
        assert.equal(commits, before)
        console.log(
          'Ticket generator: concise collapsed meetups excluding companions, hidden fare/class/duration, multi-leg UI, pickup notes, office/standalone persistence and stale-ticket detection passed.'
        )
        win.destroy()
        app.quit()
      } catch (e) {
        console.error(e)
        win.destroy()
        app.exit(1)
      }
    })
    .catch((e) => {
      console.error(e)
      app.exit(1)
    })
}
