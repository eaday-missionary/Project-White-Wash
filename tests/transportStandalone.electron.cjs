/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Electron integration test. */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
if (!process.versions.electron) {
  const { spawn } = require('node:child_process')
  const env = { ...process.env }
  delete env.ELECTRON_RUN_AS_NODE
  const child = spawn(require('electron'), [__filename], {
    env,
    stdio: 'inherit',
    windowsHide: true
  })
  child.on('exit', (code) => {
    process.exitCode = code ?? 1
  })
} else {
  const { app, BrowserWindow, ipcMain } = require('electron')
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-standalone-'))
  app.setPath('userData', temp)
  app
    .whenReady()
    .then(async () => {
      // Load the real TypeScript bridge and provider without starting the main app.
      const Module = require('node:module')
      const resolveModule = Module._resolveFilename
      Module._resolveFilename = function (request, parent, ...rest) {
        if (request.startsWith('.') && request.endsWith('.js') && parent) {
          const candidate = path.resolve(
            path.dirname(parent.filename),
            request.replace(/\.js$/, '.ts')
          )
          if (fs.existsSync(candidate)) request = candidate
        }
        return resolveModule.call(this, request, parent, ...rest)
      }
      require.extensions['.ts'] = (loaded, filename) => {
        const compiled = require('typescript').transpileModule(fs.readFileSync(filename, 'utf8'), {
          compilerOptions: { target: 9, module: 1, esModuleInterop: true }
        }).outputText
        loaded._compile(compiled, filename)
      }
      const bridge = require(path.resolve('src/main/officeBridge.ts'))
      let fetches = 0
      const savedFetch = global.fetch
      global.fetch = async (url) => {
        fetches++
        if (new URL(url).pathname === '/robots.txt') return new Response('User-agent: *\nAllow: /')
        if (new URL(url).pathname === '/')
          return new Response(
            '<ul>' +
              ['전주시외버스공용터미널', '군산시외버스터미널']
                .map((n) => `<li><span>${n}</span><a href="/시외버스/터미널/${n}/">안내</a></li>`)
                .join('') +
              '<li><span>고속</span><a href="/고속버스/터미널/고속/">안내</a></li></ul>'
          )
        return new Response(fs.readFileSync(path.resolve('tests/fixtures/asamaru.html'), 'utf8'))
      }
      const win = new BrowserWindow({
        show: false,
        webPreferences: { preload: path.resolve('out/preload/index.js'), sandbox: false }
      })
      const call = (route, input) =>
        win.webContents.executeJavaScript(
          `window.api.office.transport(${JSON.stringify(route)}, ${JSON.stringify(input) ?? 'undefined'})`
        )
      try {
        await bridge.registerOfficeBridge()
        await win.loadURL('data:text/html,<html><body>Local transport test</body></html>')
        const routeCache = {
          version: 1,
          records: [
            {
              id: 'route-station:file-test',
              kind: 'route-station',
              revision: 0,
              value: { id: 'file-test', name: '파일저장시험역', mode: 'subway', notes: '' }
            }
          ],
          pending: [],
          officeId: '',
          savedAt: Date.now()
        }
        assert.equal(
          await win.webContents.executeJavaScript(`window.api.office.routeCache('load')`),
          null
        )
        await win.webContents.executeJavaScript(
          `window.api.office.routeCache('save', ${JSON.stringify(routeCache)})`
        )
        assert.deepEqual(
          JSON.parse(fs.readFileSync(path.join(temp, 'route-planner-records.json'), 'utf8')),
          routeCache
        )
        assert.deepEqual(
          await win.webContents.executeJavaScript(`window.api.office.routeCache('load')`),
          routeCache
        )
        const status = await call('status')
        assert.equal(status.status, 200)
        assert.equal(status.body.providers.filter((p) => p.configured).length, 3)
        const catalog = await call('stations', { provider: 'intercity' })
        assert.equal(catalog.status, 200)
        const origin = catalog.body.stations.find((s) => s.name === '전주시외버스공용터미널').id
        const destination = catalog.body.stations.find((s) => s.name === '군산시외버스터미널').id
        const query = { provider: 'intercity', origin, destination }
        const first = await call('search', query)
        assert.equal(first.status, 200)
        assert.equal(first.body.departures.length, 4)
        assert.equal(fetches, 3)
        await call('search', query)
        assert.equal(fetches, 3, 'Standalone searches reuse the local disk cache')
        await call('search', { ...query, refresh: true })
        assert.equal(fetches, 4, 'Manual refresh bypasses local timetable cache')
        assert.equal((await call('search', null)).status, 400)
        assert.equal((await call('stations', { provider: 'subway' })).status, 501)
        assert.ok(fs.readdirSync(path.join(temp, 'transport-cache')).length >= 3)
        const configuration = {
          mode: 'office',
          address: 'https://127.0.0.1:1',
          token: '',
          mediaFolder: temp
        }
        await win.webContents.executeJavaScript(
          `window.api.office.configure(${JSON.stringify(configuration)})`
        )
        await assert.rejects(call('search', query), /office server|connection|reach/i)
        assert.equal(fetches, 4, 'Office failures never bypass the server with local scraping')
        configuration.mode = 'standalone'
        await win.webContents.executeJavaScript(
          `window.api.office.configure(${JSON.stringify(configuration)})`
        )
        assert.equal((await call('search', query)).status, 200)
        assert.equal(fetches, 4, 'Returning to standalone retains the local cache')
        ipcMain.handle('content:load', () => null)
        ipcMain.handle('content:save', () => {})
        ipcMain.handle('window:is-maximized', () => false)
        await win.loadFile(path.resolve('out/renderer/index.html'))
        const evaluate = (script) => win.webContents.executeJavaScript(script)
        const waitFor = async (script) => {
          for (let i = 0; i < 150; i++) {
            if (await evaluate(script)) return
            await new Promise((resolve) => setTimeout(resolve, 30))
          }
          throw Error('Timed out: ' + script)
        }
        await waitFor(`!!document.querySelector('.radial-segment-path')`)
        await evaluate(
          `document.querySelector('.radial-segment-path').dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
        await waitFor(`!!document.querySelector('.planner-bar--schedules')`)
        await evaluate(`document.querySelector('.planner-bar--schedules').click()`)
        await waitFor(
          `!!document.querySelector('.planner-terminal-input input') && !document.querySelector('.planner-terminal-input input').disabled`
        )
        assert.ok(
          await evaluate(
            `document.querySelector('.planner-search').textContent.includes('Standalone mode')`
          )
        )
        for (const [label, name] of [
          ['Departure terminal / station', '전주시외버스공용터미널'],
          ['Arrival terminal / station', '군산시외버스터미널']
        ]) {
          await evaluate(
            `(() => { const input = document.querySelector('input[aria-label="${label}"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(name)}); input.dispatchEvent(new Event('input', {bubbles:true})); })()`
          )
        }
        await evaluate(`document.querySelector('.planner-search form').requestSubmit()`)
        await waitFor(
          `document.querySelector('.planner-search').textContent.includes('4 departures found')`
        )
        await evaluate(
          `[...document.querySelectorAll('.planner-search button')].find(b => b.textContent.includes('Add results to saved schedules')).click()`
        )
        await waitFor(
          `document.querySelectorAll('.planner-services .planner-service').length === 1`
        )
        assert.equal(fetches, 4, 'Standalone menu uses the existing local cache without a server')
        console.log(
          'Standalone menu search and local saving; real bridge cache, refresh, validation, office routing and mode switching passed.'
        )
      } finally {
        global.fetch = savedFetch
        win.destroy()
      }
    })
    .then(() => app.exit(0))
    .catch((error) => {
      console.error(error)
      app.exit(1)
    })
}
