/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Isolated Electron test. */
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const assert = require('node:assert/strict')
if (!process.versions.electron) {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'whitewash-update-'))
  const env = { ...process.env, UPDATE_TEST_ROOT: temp }
  delete env.ELECTRON_RUN_AS_NODE
  const result = require('node:child_process').spawnSync(require('electron'), [__filename], {
    env,
    stdio: 'inherit',
    timeout: 45000
  })
  fs.rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  process.exitCode = result.status ?? 1
} else {
  const { app, dialog } = require('electron')
  const temp = process.env.UPDATE_TEST_ROOT
  app.setPath('userData', temp)
  app.getVersion = () => '1.0.2'
  Object.defineProperty(app, 'isPackaged', { value: true })
  dialog.showErrorBox = (_, error) => {
    console.error(error)
    app.exit(1)
  }
  const { autoUpdater } = require('electron-updater')
  const payload = Buffer.from('Inert test payload')
  const sha512 = require('node:crypto').createHash('sha512').update(payload).digest('base64')
  let install = false
  autoUpdater.quitAndInstall = () => {
    install = true
  }
  autoUpdater.disableDifferentialDownload = true
  Object.defineProperty(autoUpdater.app, 'baseCachePath', { value: temp })
  let version = '1.0.2'
  const server = require('node:http').createServer((req, res) => {
    if (req.url.startsWith('/latest.yml'))
      res.end(
        JSON.stringify({
          version,
          files: [{ url: 'test.exe', sha512, size: payload.length }],
          path: 'test.exe',
          sha512,
          releaseNotes: 'Update test'
        })
      )
    else res.end(payload)
  })
  server.listen(0, '127.0.0.1', () => {
    const config = path.join(temp, 'app-update.yml')
    fs.writeFileSync(
      config,
      JSON.stringify({
        provider: 'generic',
        url: 'http://127.0.0.1:' + server.address().port,
        updaterCacheDirName: 'cache-test'
      })
    )
    autoUpdater.updateConfigPath = config
    app.once('browser-window-created', (_, win) => {
      win.show = () => {}
      win.webContents.once('did-finish-load', async () => {
        const run = (code) => win.webContents.executeJavaScript(code)
        async function wait(code) {
          for (let i = 0; i < 100; i++) {
            if (await run(code)) return
            await new Promise((resolve) => setTimeout(resolve, 60))
          }
          throw Error(
            'Timeout: ' + code + ' ' + (await run('document.body.innerText.slice(0,450)'))
          )
        }
        const click = (label) =>
          run(
            `Array.from(document.querySelectorAll('button')).find(b=>b.textContent===${JSON.stringify(label)}).click()`
          )
        try {
          assert.equal(autoUpdater.autoDownload, false)
          assert.equal(autoUpdater.autoInstallOnAppQuit, false)
          await wait("document.body.innerText.includes('Updates')")
          await click('Updates')
          await click('Check for updates')
          await wait("document.body.innerText.includes('up to date')")
          version = '1.0.3'
          await click('Check for updates')
          await wait("document.body.innerText.includes('Download update')")
          await click('Remind me later')
          assert.equal(install, false)
          await click('Update available')
          await click('Download update')
          await wait("document.body.innerText.includes('Restart and update')")
          await click('Remind me later')
          await click('Office settings')
          await click('Update ready')
          assert.equal(
            await run(
              "Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Restart and update').disabled"
            ),
            true
          )
          await click('Remind me later')
          await click('Office settings')
          await click('Update ready')
          await run("localStorage.setItem('test','saved')")
          const blocked = path.join(temp, 'update-backups')
          fs.renameSync(blocked, blocked + '-old')
          fs.writeFileSync(blocked, 'blocked')
          await click('Restart and update')
          await wait("document.body.innerText.includes('Could not back up')")
          assert.equal(install, false)
          fs.unlinkSync(blocked)
          fs.renameSync(blocked + '-old', blocked)
          await click('Restart and update')
          await wait("document.body.innerText.includes('Backing up')")
          for (let i = 0; i < 100 && !install; i++)
            await new Promise((resolve) => setTimeout(resolve, 30))
          assert.equal(install, true)
          const backups = path.join(temp, 'update-backups')
          const saved = fs
            .readdirSync(backups)
            .map((d) => path.join(backups, d, 'local-storage.json'))
            .find((p) => fs.existsSync(p))
          assert.equal(JSON.parse(fs.readFileSync(saved)).test, 'saved')
          console.log('Electron updater integration passed')
          app.exit(0)
        } catch (e) {
          console.error(e)
          app.exit(1)
        }
      })
    })
    require('../out/main/index.js')
  })
}
