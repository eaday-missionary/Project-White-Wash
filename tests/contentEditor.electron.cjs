/* eslint-disable @typescript-eslint/explicit-function-return-type, @typescript-eslint/no-require-imports -- Electron integration test. */
const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const path = require('node:path')
const os = require('node:os')

if (!process.versions.electron) {
  const temp = require('node:fs').mkdtempSync(path.join(os.tmpdir(), 'white-wash-content-test-'))
  const env = {
    ...process.env,
    WHITE_WASH_TEST_DATA: temp,
    WHITE_WASH_MEDIA_ROOT: path.join(temp, 'media')
  }
  delete env.ELECTRON_RUN_AS_NODE
  const child = require('node:child_process').spawn(require('electron'), [__filename], {
    env,
    stdio: 'inherit'
  })
  child.on('exit', async (code) => {
    if (path.resolve(temp).startsWith(path.resolve(os.tmpdir()) + path.sep))
      await fs.rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    process.exitCode = code ?? 1
  })
} else {
  const { app, BrowserWindow, dialog, ipcMain, net } = require('electron')
  app.on('window-all-closed', () => {})
  const temp = process.env.WHITE_WASH_TEST_DATA
  process.env.WHITE_WASH_MEDIA_ROOT = path.join(temp, 'media')
  app.setPath('userData', temp)
  require('./registerTypescript.cjs')
  const root = path.resolve(__dirname, '..')
  const { registerContentHandlers } = require('../src/main/contentStore.ts')
  app.getAppPath = () => temp
  let win
  app
    .whenReady()
    .then(async () => {
      const videoDirectory = path.join(temp, 'media/videos/App-content')
      const source = path.join(temp, 'test-video.webm')
      let selectedFile = source
      const destination = path.join(videoDirectory, 'test-video.webm')
      await fs.mkdir(videoDirectory, { recursive: true })
      const fixture =
        process.env.WHITE_WASH_VIDEO_FIXTURE ??
        path.join(root, 'src/renderer/public/videos/How to Send Mass Text.mp4')
      try {
        await fs.copyFile(fixture, source)
      } catch (e) {
        if (e.code !== 'ENOENT' || process.env.WHITE_WASH_VIDEO_FIXTURE) throw e
        const generator = new BrowserWindow({
          show: false,
          webPreferences: { backgroundThrottling: false }
        })
        await generator.loadURL('about:blank')
        const bytes = await generator.webContents.executeJavaScript(`(async () => {
          const canvas = document.createElement('canvas'); canvas.width = 64; canvas.height = 64
          const ctx = canvas.getContext('2d'); const stream = canvas.captureStream(10)
          const recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8' })
          const chunks = []; recorder.ondataavailable = e => chunks.push(e.data)
          const done = new Promise(resolve => recorder.onstop = resolve)
          recorder.start(); const timer = setInterval(() => { ctx.fillStyle = 'red'; ctx.fillRect(0,0,64,64) }, 50)
          await new Promise(resolve => setTimeout(resolve, 3000)); recorder.stop(); await done; clearInterval(timer); stream.getTracks().forEach(t => t.stop())
          return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()))
        })()`)
        generator.destroy()
        await fs.writeFile(source, Buffer.from(bytes))
      }
      await fs.copyFile(source, destination)
      await require(path.join(root, 'src/main/officeBridge.ts')).registerOfficeBridge()
      registerContentHandlers()
      ipcMain.handle('updates:action', () => ({ current: 'test', phase: 'disabled' }))
      ipcMain.handle('window:is-maximized', () => false)
      dialog.showOpenDialog = async () => ({
        canceled: false,
        filePaths: [selectedFile]
      })
      win = new BrowserWindow({
        show: false,
        width: 1200,
        height: 800,
        webPreferences: {
          preload: path.join(root, 'out/preload/index.js'),
          sandbox: false,
          autoplayPolicy: 'no-user-gesture-required'
        }
      })
      const evaluate = async (script) => {
        try {
          return await win.webContents.executeJavaScript(script)
        } catch (error) {
          console.error('Failed renderer check:', script)
          throw error
        }
      }
      const waitFor = async (script) => {
        for (let i = 0; i < 200; i++) {
          if (await evaluate(script)) return
          await new Promise((resolve) => setTimeout(resolve, 30))
        }
        throw new Error(`Timed out: ${script}`)
      }
      const click = async (text, scope = 'main') => {
        await evaluate(
          `(() => { const button = [...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(b => b.textContent.trim().endsWith(${JSON.stringify(text)})); if (!button || button.disabled) throw new Error('Missing/enabled button: ' + ${JSON.stringify(text)}); button.click() })()`
        )
      }
      const field = async (label, value) => {
        await evaluate(
          `(() => { const label = [...document.querySelectorAll('.editor-form label')].find(l => l.textContent.trim() === ${JSON.stringify(label)}); const input = label.control || label.querySelector('textarea'); const proto = input.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(input, ${JSON.stringify(value)}); input.dispatchEvent(new Event('input', { bubbles: true })) })()`
        )
      }
      try {
        await win.loadFile(path.join(root, 'out/renderer/index.html'))
        const imageDirectory = path.join(temp, 'media/images/App-content')
        selectedFile = path.join(root, 'src/renderer/program_media/brush1.png')
        const importImage = () =>
          win.webContents.executeJavaScript('window.api.content.importImage()')
        const importedImage = await importImage()
        assert.match(importedImage, /^App-content\/[a-f0-9]{64}\.png$/)
        assert.equal(await importImage(), importedImage)
        await fs.copyFile(
          path.join(imageDirectory, path.basename(importedImage)),
          path.join(imageDirectory, 'brush1.png')
        )
        selectedFile = path.join(temp, 'renamed.png')
        await fs.copyFile(path.join(imageDirectory, 'brush1.png'), selectedFile)
        assert.ok([importedImage, 'App-content/brush1.png'].includes(await importImage()))
        assert.equal((await fs.readdir(imageDirectory)).length, 2)
        assert.deepEqual(
          Buffer.from(
            await (await net.fetch('app-image://local/App-content%2Fbrush1.png')).arrayBuffer()
          ),
          await fs.readFile(path.join(imageDirectory, 'brush1.png'))
        )
        assert.ok(
          await evaluate(`(async () => {
            const image = new Image()
            image.src = 'app-image://local/App-content%2Fbrush1.png'
            await image.decode()
            return image.naturalWidth
          })()`)
        )
        const originalImage = await fs.readFile(path.join(imageDirectory, 'brush1.png'))
        selectedFile = path.join(temp, 'brush1.png')
        await fs.writeFile(selectedFile, 'different contents')
        assert.notEqual(await importImage(), 'App-content/brush1.png')
        assert.deepEqual(await fs.readFile(path.join(imageDirectory, 'brush1.png')), originalImage)
        selectedFile = path.join(temp, 'renamed-video.webm')
        await fs.copyFile(source, selectedFile)
        assert.equal(
          await evaluate('window.api.content.importVideo()'),
          'App-content/test-video.webm'
        )
        assert.deepEqual(await fs.readdir(videoDirectory), ['test-video.webm'])
        await fs.mkdir(path.join(temp, 'other-video'))
        selectedFile = path.join(temp, 'other-video/test-video.webm')
        await fs.writeFile(selectedFile, 'different video contents')
        assert.notEqual(
          await evaluate('window.api.content.importVideo()'),
          'App-content/test-video.webm'
        )
        assert.deepEqual(await fs.readFile(destination), await fs.readFile(source))
        selectedFile = source
        await waitFor(`document.querySelectorAll('.radial-segment-path').length === 6`)
        await evaluate(
          `document.querySelector('[data-item-id="tree-of-wisdom"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`
        )
        await waitFor(`!!document.querySelector('[role=tablist]')`)
        await click('All Tree Items')
        await click('Add Node')
        await win.webContents.insertText('Test category')
        await click('Save', '.skill-tree-menu__form')
        await waitFor(
          `[...document.querySelectorAll('.tree-items__category > summary')].some(s => s.textContent === 'Test category')`
        )
        await click('Close', '.tree-items__modal')
        await evaluate(
          `[...document.querySelectorAll('.tree-items__category')].find(c => c.querySelector('summary').textContent === 'Test category').querySelector('button').click()`
        )
        await waitFor(`!!document.querySelector('.skill-tree-menu__form input')`)
        await win.webContents.insertText('Test tutorial')
        await click('Save', '.skill-tree-menu__form')
        await click('Add content', '.tree-items__modal')
        await waitFor(`!!document.querySelector('.editor-step')`)
        assert.equal(
          await evaluate(
            `document.activeElement === document.querySelector('.editor-form select') || document.activeElement === document.querySelector('.editor-form input')`
          ),
          true
        )
        assert.equal(
          await evaluate(
            `getComputedStyle(document.querySelector('.editor-new-video')).borderWidth`
          ),
          '0px'
        )
        await field('Title', 'Test tutorial')
        await field('Category', 'Test category')
        await field('Estimated minutes', '')
        assert.equal(await evaluate(`document.querySelector('input[type=number]').value`), '')
        await field('Estimated minutes', '12')
        assert.equal(await evaluate(`document.querySelector('input[type=number]').value`), '12')
        await field('Estimated minutes', '')

        assert.equal(await evaluate(`document.querySelector('.editor-step input').value`), 'Step 1')
        await field('Step title', 'Test step')
        await field('Instructions', 'Do the thing.')
        assert.equal(
          await evaluate(`document.querySelector('.editor-step input').value`),
          'Test step'
        )
        selectedFile = path.join(temp, 'notes.csv')
        await fs.writeFile(selectedFile, 'column,value')
        await click('Attach file', '.editor-form')
        await waitFor(
          `document.querySelector('.editor-form').textContent.includes('Download notes.csv')`
        )
        await click('Add file', '.editor-step')
        await waitFor(
          `document.querySelector('.editor-step').textContent.includes('Download notes.csv')`
        )
        selectedFile = source
        await click('New video', '.editor-form > fieldset > fieldset')
        await waitFor(`document.querySelector('.editor-form video')?.readyState >= 1`)
        await click('Add video', '.editor-step')
        await waitFor(`document.querySelector('.editor-step video')?.readyState >= 1`)
        const imageFile = path.join(temp, 'preview.png')
        await fs.writeFile(
          imageFile,
          Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aM1kAAAAASUVORK5CYII=',
            'base64'
          )
        )
        selectedFile = imageFile
        await click('Add image', '.editor-step')
        await waitFor(`document.querySelector('.editor-step img')?.complete`)
        selectedFile = source
        // Check range responses and playback after seeking, not just metadata availability.
        const response = await net.fetch('app-video://local/App-content%2Ftest-video.webm', {
          headers: { Range: 'bytes=100-199' }
        })
        const range = {
          status: response.status,
          range: response.headers.get('Content-Range'),
          bytes: Array.from(new Uint8Array(await response.arrayBuffer()))
        }
        assert.equal(range.status, 206)
        const videoSize = (await fs.stat(source)).size
        assert.equal(range.range, `bytes 100-199/${videoSize}`)
        assert.deepEqual(range.bytes, Array.from((await fs.readFile(source)).subarray(100, 200)))
        assert.equal(
          (
            await net.fetch('app-video://local/App-content%2Ftest-video.webm', {
              headers: { Range: `bytes=${videoSize}-` }
            })
          ).status,
          416
        )
        await evaluate(
          `(() => { const video = document.querySelector('.editor-step video'); video.currentTime = Math.min(1, video.duration / 2); return video.play() })()`
        )
        await waitFor(
          `document.querySelector('.editor-step video').currentTime > 1.2 && !document.querySelector('.editor-step video').error`
        )
        await click('Add link', '.editor-step')
        await field('URL', 'https://example.com/step')
        await click('Save Tutorial')
        await waitFor(`!document.querySelector('.editor-form')`)
        await waitFor(`!!document.querySelector('.tutorial-step img')`)
        await evaluate(`document.querySelector('.tutorial-step img').click()`)
        await waitFor(`document.querySelector('.media-viewer:modal img')?.naturalWidth > 0`)
        assert.equal(
          await evaluate(`(() => {
          const box=document.querySelector('.media-viewer').getBoundingClientRect()
          const close=document.querySelector('.media-viewer-close').getBoundingClientRect()
          return Math.abs(box.width-innerWidth)<1 && Math.abs(box.height-innerHeight)<1 && close.right>innerWidth-30 && close.top<30
        })()`),
          true
        )
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Escape' })
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Escape' })
        await waitFor(
          `!document.querySelector('.media-viewer') && !!document.querySelector('.tree-items__modal .skill-tree-menu__content:modal')`
        )
        await evaluate(
          `document.querySelector('.tutorial-step video').currentTime = 0.5; document.querySelector('.tutorial-step video').click()`
        )
        await waitFor(`document.querySelector('.media-viewer:modal video')?.readyState >= 2`)
        assert.equal(await evaluate(`document.querySelector('.media-viewer video').controls`), true)
        await waitFor(`document.querySelector('.media-viewer video').currentTime >= .5`)
        await click('× Close', '.media-viewer')
        await waitFor(`!document.querySelector('.media-viewer')`)
        assert.equal(await evaluate(`document.querySelector('.tutorial-step video').paused`), true)
        let tree = await evaluate(`JSON.parse(localStorage.getItem('tree-of-wisdom:nodes'))`)
        let tutorial = tree.find((n) => n.label === 'Test category').children[0].information
          .tutorial
        let saved = { tutorials: [tutorial], software: [] }
        assert.equal(tutorial.estimatedMinutes, 0)
        assert.notEqual(
          tutorial.files[0].stored,
          tutorial.steps[0].blocks.find((b) => b.kind === 'file').value.stored
        )
        assert.equal(
          await fs.readFile(path.join(temp, 'media', 'Files', tutorial.files[0].stored), 'utf8'),
          'column,value'
        )
        const output = path.join(temp, 'download.csv')
        dialog.showSaveDialog = async () => ({ canceled: false, filePath: output })
        await evaluate(
          `window.api.content.downloadFile(${JSON.stringify(tutorial.steps[0].blocks.find((b) => b.kind === 'file').value)})`
        )
        assert.equal(await fs.readFile(output, 'utf8'), 'column,value')
        assert.equal(tutorial.steps[0].blocks.filter((b) => b.kind === 'link').length, 1)
        assert.equal(tutorial.steps[0].blocks.filter((b) => b.kind === 'video').length, 1)
        assert.equal(tutorial.videoFile, 'App-content/test-video.webm')
        assert.equal(
          tutorial.steps[0].blocks.find((b) => b.kind === 'video').value,
          'App-content/test-video.webm'
        )
        assert.deepEqual(await fs.readFile(destination), await fs.readFile(source))
        // Importing a file already in the destination directory is safe.
        dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [destination] })
        // Seed maximum attachments through the real persistence boundary, then check UI limits.
        // Simulate reopening an older tutorial with no attachment fields after an upgrade.
        delete tutorial.files
        delete tutorial.steps[0].files
        delete tutorial.steps[0].blocks
        tutorial.steps[0].links = Array(10).fill('https://example.com/step')
        tutorial.steps[0].videoFiles = Array(10).fill(tutorial.videoFile)
        await evaluate(
          `localStorage.setItem('tree-of-wisdom:nodes', ${JSON.stringify(JSON.stringify(tree))})`
        )
        const invalid = structuredClone(saved)
        invalid.tutorials
          .find((t) => t.id === tutorial.id)
          .steps[0].videoFiles.push(tutorial.videoFile)
        assert.equal(
          await evaluate(
            `window.api.content.save(${JSON.stringify(invalid)}).then(() => false, () => true)`
          ),
          true
        )
        win.webContents.reload()
        await waitFor(`document.querySelectorAll('.radial-segment-path').length === 6`)
        await evaluate(
          `document.querySelector('[data-item-id="tree-of-wisdom"]').dispatchEvent(new MouseEvent('click', { bubbles: true }))`
        )
        await waitFor(`!!document.querySelector('[role="tablist"]')`)
        await click('All Tree Items')
        await evaluate(
          `[...document.querySelectorAll('.tutorial-option')].find(b => b.textContent.includes('Test tutorial')).click()`
        )
        await click('Edit content')
        assert.equal(
          await evaluate(
            `document.activeElement === document.querySelector('.editor-form select') || document.activeElement === document.querySelector('.editor-form input')`
          ),
          true
        )
        await waitFor(`document.querySelectorAll('.editor-step video').length === 10`)
        assert.equal(
          await evaluate(`document.querySelectorAll('.editor-step .information-list > li').length`),
          20
        )
        // Save without editing any container. Legacy data must survive byte-for-byte.
        await click('Save Tutorial')
        await waitFor(`!document.querySelector('.editor-form')`)
        const reopened = await evaluate(
          `JSON.parse(localStorage.getItem('tree-of-wisdom:nodes')).find(n=>n.label==='Test category').children[0].information.tutorial`
        )
        assert.deepEqual(reopened, tutorial)
        await click('Edit content')
        await click('Add note', '.editor-step')
        await field('Container title (optional)', 'Legacy link')
        await evaluate(`(() => {
          const box = document.querySelector('.editor-step .information-list > li:last-child textarea')
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'A useful note')
          box.dispatchEvent(new Event('input', {bubbles:true}))
          document.querySelector('.editor-step .information-list > li:last-child .information-handle').focus()
        })()`)
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Up' })
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Up' })
        await click('Save Tutorial')
        await waitFor(`!document.querySelector('.editor-form')`)
        const updated = await evaluate(
          `JSON.parse(localStorage.getItem('tree-of-wisdom:nodes')).find(n=>n.label==='Test category').children[0].information.tutorial`
        )
        assert.equal(updated.steps[0].blocks[0].title, 'Legacy link')
        assert.equal(updated.steps[0].blocks[19].value, 'A useful note')
        assert.deepEqual(updated.steps[0].links, tutorial.steps[0].links)
        assert.deepEqual(updated.steps[0].videoFiles, tutorial.steps[0].videoFiles)
        // Reordering whole steps must preserve their nested containers and legacy fields.
        await click('Edit content')
        await click('+ Add Step')
        await evaluate(`(() => {
          const box = document.querySelectorAll('.editor-step')[1].querySelector('textarea')
          Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(box, 'Second step instructions')
          box.dispatchEvent(new Event('input', { bubbles: true }))
        })()`)
        await evaluate(`document.querySelectorAll('.tutorial-step-handle')[1].focus()`)
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Up' })
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Up' })
        await waitFor(`document.querySelector('.editor-step input').value === 'Step 2'`)
        await click('Save Tutorial')
        await waitFor(`!document.querySelector('.editor-form')`)
        const reordered = await evaluate(
          `JSON.parse(localStorage.getItem('tree-of-wisdom:nodes')).find(n=>n.label==='Test category').children[0].information.tutorial`
        )
        assert.equal(reordered.steps[0].title, 'Step 2')
        assert.deepEqual(reordered.steps[1], updated.steps[0])
        await click('Edit content')
        await waitFor(`document.querySelectorAll('.editor-step').length === 2`)
        assert.equal(await evaluate(`document.querySelector('.editor-step input').value`), 'Step 2')
        assert.equal(
          await evaluate(
            `document.querySelectorAll('.editor-step')[1].querySelectorAll('.information-list > li').length`
          ),
          21
        )
        await click('Cancel', '.editor-form')
        await click('Close', '.tree-items__modal')
        await evaluate(`document.querySelector('.sidebar-toggle').click()`)
        await click('Software', '.nav-list')
        await waitFor(`document.querySelector('h1')?.textContent === 'Useful Software'`)
        await click('Add software')
        await field('Name', 'Test software')
        await field('Category', 'Test software category')
        await field('Website URL 1', 'https://example.com/one')
        for (let i = 2; i <= 10; i++) {
          await click('Add link', '.editor-form')
          await field(`Website URL ${i}`, `https://example.com/${i}`)
        }
        assert.equal(
          await evaluate(
            `[...document.querySelectorAll('.editor-form button')].find(b => b.textContent === 'Add link').disabled`
          ),
          true
        )
        await click('Save Software')
        await waitFor(`!document.querySelector('.editor-form')`)
        await click('Test software category')
        assert.equal(await evaluate(`document.querySelectorAll('.software-grid a').length`), 10)
        await click('Edit')
        await field('Name', 'Updated software')
        await click('Save Software')
        await waitFor(`!document.querySelector('.editor-form')`)
        saved = await evaluate(`window.api.content.load()`)
        assert.equal(saved.software.find((s) => s.name === 'Updated software').links.length, 10)
        await click('Edit')
        await click('Delete item')
        await click('Confirm delete')
        await waitFor(`!document.querySelector('.editor-form')`)
        saved = await evaluate(`window.api.content.load()`)
        assert.equal(
          saved.software.some((s) => s.name === 'Updated software'),
          false
        )
        console.log(
          'Content editor checks passed: inline add/edit/delete, category tabs, video copy/playback/swap/removal, attachment limits, validation, save and reload.'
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
