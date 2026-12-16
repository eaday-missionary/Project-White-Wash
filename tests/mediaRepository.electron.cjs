/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Electron integration test. */
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')

if (!process.versions.electron) {
  const testDirectory = require('node:fs').mkdtempSync(
    path.join(os.tmpdir(), 'white-wash-repository-ui-')
  )
  const env = { ...process.env, WHITE_WASH_REPOSITORY_TEST: testDirectory }
  delete env.ELECTRON_RUN_AS_NODE
  const child = require('node:child_process').spawn(require('electron'), [__filename], {
    env,
    stdio: 'inherit'
  })
  child.on('exit', async (code) => {
    await fs.rm(testDirectory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    process.exitCode = code ?? 1
  })
} else {
  const { app, BrowserWindow, dialog, ipcMain, net, shell } = require('electron')
  let revealed
  let opened
  shell.openPath = async (target) => {
    opened = target
    return ''
  }
  const realSpawn = require('node:child_process').spawn
  require('node:child_process').spawn = (command, args, options) => {
    if (command !== 'explorer.exe') return realSpawn(command, args, options)
    revealed = args
    const child = new (require('node:events').EventEmitter)()
    child.unref = () => {}
    queueMicrotask(() => child.emit('spawn'))
    return child
  }
  app.setPath('userData', process.env.WHITE_WASH_REPOSITORY_TEST)
  const ts = require('typescript')
  require.extensions['.ts'] = (mod, filename) =>
    mod._compile(
      ts.transpileModule(require('node:fs').readFileSync(filename, 'utf8'), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
      }).outputText,
      filename
    )
  const { registerContentHandlers } = require('../src/main/contentStore.ts')
  const { registerMediaRepository } = require('../src/main/mediaRepository.ts')
  const { registerOfficeBridge } = require('../src/main/officeBridge.ts')
  let directory, win
  app.on('window-all-closed', () => {})
  app
    .whenReady()
    .then(async () => {
      directory = process.env.WHITE_WASH_REPOSITORY_TEST
      const media = path.join(directory, 'media')
      await fs.mkdir(path.join(media, 'images', 'Events'), { recursive: true })
      await fs.mkdir(path.join(media, 'images', 'Temp'))
      await fs.mkdir(path.join(media, 'videos'), { recursive: true })
      await fs.mkdir(path.join(media, 'Files', 'Documents'), { recursive: true })
      await fs.writeFile(path.join(media, 'Files', 'guide.txt'), 'Shared guide')
      await fs.writeFile(
        path.join(media, '.repository-collections.json'),
        JSON.stringify({ images: 'images', videos: 'videos' })
      )
      const png = Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
        'base64'
      )
      await fs.writeFile(path.join(media, 'images', 'sample.png'), png)
      const source = path.join(directory, 'import.png')
      await fs.writeFile(source, png)
      await fs.writeFile(
        path.join(directory, 'office-settings.json'),
        JSON.stringify({ mode: 'standalone', address: '', token: '', mediaFolder: media })
      )
      await registerOfficeBridge()
      registerContentHandlers()
      registerMediaRepository()
      ipcMain.handle('window:is-maximized', () => false)
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [source] })
      win = new BrowserWindow({
        show: false,
        width: 1400,
        height: 950,
        webPreferences: {
          offscreen: !!process.env.WHITE_WASH_MEDIA_SCREENSHOT,
          preload: path.resolve('out/preload/index.js'),
          sandbox: false,
          backgroundThrottling: false,
          autoplayPolicy: 'no-user-gesture-required'
        }
      })
      const run = (code) => win.webContents.executeJavaScript(code, true)
      const wait = async (code) => {
        const deadline = Date.now() + 15000
        while (!(await run(code))) {
          if (Date.now() > deadline) throw Error(`Timed out: ${code}`)
          await new Promise((resolve) => setTimeout(resolve, 100))
        }
      }
      const click = async (text) => {
        const ok = await run(
          `(() => { const button = [...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)}); if (!button) return false; button.click(); return true })()`
        )
        assert.ok(ok, `Button exists: ${text}`)
      }
      await win.loadFile(path.resolve('out/renderer/index.html'))
      await wait(
        `!!document.querySelector('[aria-label="Open navigation menu"]') && !document.body.textContent.includes('Loading content...')`
      )
      await run(`document.querySelector('[aria-label="Open navigation menu"]').click()`)
      await run(
        `[...document.querySelectorAll('.nav-button')].find(b => b.textContent.includes('Media Repository')).click(); document.querySelector('[aria-label="Close navigation menu"]').click()`
      )
      await wait(`document.querySelectorAll('.repository-collection').length === 3`)
      await run(`document.querySelector('.repository-collection--files').click()`)
      await wait(`document.querySelectorAll('.repository-tile').length === 1`)
      await run(`document.querySelector('.repository-tile').focus()`)
      assert.equal(
        await run(
          `document.querySelector('.repository-page img, .repository-page video, .repository-page iframe, .repository-page object, .repository-page embed') === null`
        ),
        true,
        'Files never renders previews even on focus'
      )
      await run(`document.querySelector('.repository-tile').click()`)
      await new Promise((resolve) => setTimeout(resolve, 200))
      assert.equal(opened, await fs.realpath(path.join(media, 'Files', 'guide.txt')))
      assert.equal(await run(`document.querySelector('.repository-viewer') === null`), true)
      const documentResponse = await net.fetch('repository-media://local/files/guide.txt')
      assert.equal(
        documentResponse.status,
        400,
        'Documents cannot be displayed through the media protocol'
      )
      await run(
        `document.querySelector('.repository-tile').parentElement.querySelector('[aria-label="File location"]').click()`
      )
      await new Promise((resolve) => setTimeout(resolve, 200))
      if (process.platform === 'win32') assert.deepEqual(revealed, ['/n,', '/select,', opened])
      await run(`document.querySelector('.repository-subfolder').click()`)
      await wait(`!!document.querySelector('.repository-empty')`)
      await click('Media Repository')
      if (process.env.WHITE_WASH_MEDIA_SCREENSHOT)
        await fs.writeFile(
          process.env.WHITE_WASH_MEDIA_SCREENSHOT,
          await win.webContents.capturePage().then((image) => image.toPNG())
        )
      await run(`document.querySelector('.repository-collection--images').click()`)
      await wait(`document.querySelectorAll('.repository-tile').length === 1`)
      assert.equal(
        await run(`document.querySelector('.repository-tile img') === null`),
        true,
        'Listing cloud files does not download image data before interaction'
      )
      assert.equal(
        await run(
          `!![...document.querySelectorAll('.repository-subfolder')].find(b => b.textContent.includes('Temp'))`
        ),
        false
      )
      await click('+ New folder')
      await run(
        `(() => { const input = document.querySelector('.repository-folder-form input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'New collection'); input.dispatchEvent(new Event('input', { bubbles: true })) })()`
      )
      await click('Create folder')
      await wait(
        `!![...document.querySelectorAll('.repository-subfolder')].find(b => b.textContent.includes('New collection'))`
      )
      assert.ok((await fs.stat(path.join(media, 'images', 'New collection'))).isDirectory())
      await run(
        `[...document.querySelectorAll('.repository-subfolder')].find(b => b.textContent.includes('New collection')).click()`
      )
      await wait(`!!document.querySelector('.repository-empty')`)
      await click('+ Add images')
      await wait(`document.querySelectorAll('.repository-tile').length === 1`)
      assert.deepEqual(
        await fs.readFile(path.join(media, 'images', 'New collection', 'import.png')),
        png
      )
      await run(`document.querySelector('.repository-tile').click()`)
      await wait(
        `document.querySelector('.repository-viewer')?.open && document.querySelector('.repository-viewer img')?.naturalWidth === 1`
      )
      await click('Close ×')
      await wait(`!document.querySelector('.repository-viewer')`)
      // Generate a playable video to verify autoplay, controls, and range streaming.
      const bytes = await run(
        `(async () => { const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64; const ctx = canvas.getContext('2d'); const stream = canvas.captureStream(10); const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' }); const chunks = []; recorder.ondataavailable = e => chunks.push(e.data); const done = new Promise(resolve => recorder.onstop = resolve); recorder.start(); const timer = setInterval(() => { ctx.fillStyle = 'red'; ctx.fillRect(0,0,64,64) }, 50); await new Promise(resolve => setTimeout(resolve, 1500)); recorder.stop(); await done; clearInterval(timer); stream.getTracks().forEach(t => t.stop()); return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer())) })()`
      )
      await fs.writeFile(path.join(media, 'videos', 'sample.webm'), Buffer.from(bytes))
      await click('Media Repository')
      await run(`document.querySelector('.repository-collection--videos').click()`)
      await wait(`document.querySelectorAll('.repository-tile').length === 1`)
      await run(`document.querySelector('.repository-tile').click()`)
      await wait(`document.querySelector('.repository-viewer video')?.currentTime > 0`)
      assert.equal(await run(`document.querySelector('.repository-viewer video').controls`), true)
      const range = await net.fetch('repository-media://local/videos/sample.webm', {
        headers: { Range: 'bytes=0-9' }
      })
      assert.equal(range.status, 206)
      assert.equal((await range.arrayBuffer()).byteLength, 10)
      assert.equal(
        await run(
          `[...document.querySelectorAll('.repository-viewer button')].some(b => b.textContent.trim() === 'Fullscreen')`
        ),
        false
      )
      await run(`document.querySelector('.repository-viewer [aria-label="File location"]').click()`)
      await wait(`!document.querySelector('.repository-action-error')`)
      await new Promise((resolve) => setTimeout(resolve, 200))
      if (process.platform === 'win32')
        assert.deepEqual(revealed, [
          '/n,',
          '/select,',
          await fs.realpath(path.join(media, 'videos', 'sample.webm'))
        ])
      await run(`document.querySelector('.repository-viewer [aria-label="Rename"]').click()`)
      await wait(`!!document.querySelector('.ui-modal input')`)
      await run(
        `(() => { const input = document.querySelector('.ui-modal input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'renamed.webm'); input.dispatchEvent(new Event('input', { bubbles: true })) })()`
      )
      await run(`document.querySelector('.ui-modal form').requestSubmit()`)
      await wait(`document.querySelector('.repository-viewer h2')?.textContent === 'renamed.webm'`)
      assert.ok((await fs.stat(path.join(media, 'videos', 'renamed.webm'))).isFile())
      dialog.showMessageBox = async () => ({ response: 0 })
      await run(`document.querySelector('.repository-viewer [aria-label="Delete"]').click()`)
      await new Promise((resolve) => setTimeout(resolve, 100))
      assert.ok((await fs.stat(path.join(media, 'videos', 'renamed.webm'))).isFile())
      dialog.showMessageBox = async () => ({ response: 1 })
      shell.trashItem = async (target) => fs.rename(target, path.join(directory, 'trashed.webm'))
      await run(`document.querySelector('.repository-viewer [aria-label="Delete"]').click()`)
      await wait(
        `!document.querySelector('.repository-viewer') && !!document.querySelector('.repository-empty')`
      )
      assert.ok((await fs.stat(path.join(directory, 'trashed.webm'))).isFile())
      console.log(
        'Media repository UI: navigation, real folders, imports, image viewer, video autoplay and streaming passed.'
      )
    })
    .catch((error) => {
      console.error(error)
      process.exitCode = 1
    })
    .finally(() => {
      win?.destroy()
      app.exit(process.exitCode || 0)
    })
}
