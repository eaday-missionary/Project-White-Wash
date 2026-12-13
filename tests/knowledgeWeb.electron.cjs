/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Hidden Electron integration test. */
const assert = require('node:assert/strict')
const path = require('node:path')
const fs = require('node:fs')
const os = require('node:os')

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
  app.commandLine.appendSwitch('force-device-scale-factor', '1')
  const timer = setTimeout(() => app.exit(1), 60000)
  app
    .whenReady()
    .then(async () => {
      let snapshot = { officeId: 'web-test', cursor: 0, records: [] }
      ipcMain.handle('office:settings', () => ({
        mode: 'office',
        address: 'https://web-' + crypto.randomUUID()
      }))
      ipcMain.handle('office:request', (_event, route, op) => {
        if (route === '/snapshot') return { status: 200, body: snapshot }
        assert.equal(route, '/commit')
        const [record] = op.changes
        assert.equal(record.id, 'web:graph')
        assert.equal(record.base, snapshot.cursor)
        snapshot = {
          ...snapshot,
          cursor: snapshot.cursor + 1,
          records: [{ ...record, revision: snapshot.cursor + 1 }]
        }
        return { status: 200, body: snapshot }
      })
      ipcMain.handle('content:load', () => null)
      ipcMain.handle('window:is-maximized', () => false)
      const win = new BrowserWindow({
        show: false,
        width: 1200,
        height: 850,
        webPreferences: {
          partition: 'web-integration',
          preload: path.resolve('out/preload/index.js'),
          sandbox: false,
          backgroundThrottling: false,
          offscreen: true
        }
      })
      const errors = []
      win.webContents.on('console-message', (_event, _level, message) => {
        if (/error|violat|refused/i.test(message) && !/Electron Security Warning/.test(message))
          errors.push(message)
      })
      const run = (script) => win.webContents.executeJavaScript(script)
      const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      const wait = async (script) => {
        for (let i = 0; i < 200; i++) {
          if (await run(script)) return
          await pause(50)
        }
        throw new Error(`Timed out: ${script}; ${errors.join('\n')}`)
      }
      const click = (x, y) => {
        win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
        win.webContents.sendInputEvent({ type: 'mouseDown', x, y, button: 'left', clickCount: 1 })
        win.webContents.sendInputEvent({ type: 'mouseUp', x, y, button: 'left', clickCount: 1 })
      }
      const navigate = async (name) => {
        await run(
          `document.querySelector('.sidebar-toggle').click(); [...document.querySelectorAll('.nav-button')].find(b => b.textContent.endsWith(${JSON.stringify(name)})).click(); document.querySelector('.sidebar-toggle').click()`
        )
      }
      try {
        await win.loadFile(path.resolve('out/renderer/index.html'))
        await wait(`!!document.querySelector('.radial-menu')`)
        assert.equal(await run(`document.body.textContent.includes('The Vault')`), false)
        await navigate('The Web')
        await wait("!!document.querySelector('.knowledge-web__empty')")
        assert.equal(snapshot.cursor, 0)
        await run("document.querySelector('.knowledge-web__empty').click()")
        await wait(
          `!!document.querySelector('.knowledge-web canvas') && !document.querySelector('.knowledge-web__selection').textContent`
        )
        await pause(1000)
        const ready = async () => {
          await pause(100)
          await wait(
            `document.querySelector('.knowledge-web').getAttribute('aria-busy') === 'false'`
          )
          assert.equal(
            await run(
              `document.querySelector('.knowledge-web__selection').textContent.includes('Unable')`
            ),
            false
          )
        }
        const homeNode = async () => {
          await run(
            `document.querySelector('.knowledge-web canvas').dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))`
          )
          await pause(1500)
        }
        const selectedId = () =>
          run(`document.querySelector('.knowledge-web__node-tools')?.dataset.nodeId`)
        const label = () => run(`document.querySelector('.knowledge-web__selection').textContent`)
        const key = (key) =>
          run(
            `window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true }))`
          )
        const menuPosition = () =>
          run(
            `(() => { const menu = document.querySelector('.knowledge-web__node-tools'); const r = document.querySelector('canvas').getBoundingClientRect(); return { x: r.x + Number(menu.dataset.nodeX), y: r.y + Number(menu.dataset.nodeY) } })()`
          )
        const saveEdit = async (name, color) => {
          await run(`document.querySelector('[title="Edit node name and color"]').click()`)
          await wait(`!!document.querySelector('input[aria-label="Node color"]')`)
          await run(`(() => {
            const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
            for (const [label, value] of [['Node name', ${JSON.stringify(name)}], ['Node color', ${JSON.stringify(color)}]]) {
              const input = document.querySelector('input[aria-label="' + label + '"]');
              set.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true }));
              input.dispatchEvent(new Event('change', { bubbles: true }));
            }
          })()`)
          // Arrow keys in the editor must leave selection and camera navigation alone.
          const before = await selectedId()
          await run(
            `document.querySelector('input[aria-label="Node name"]').dispatchEvent(new KeyboardEvent('keydown', {key:'ArrowRight', bubbles:true}))`
          )
          assert.equal(await selectedId(), before)
          await run(`document.querySelector('[aria-label="Save node name"]').click()`)
          await ready()
        }
        await homeNode()
        const rootId = await selectedId()
        assert.ok(rootId)
        assert.equal(await run(`document.querySelectorAll('.knowledge-web__navigate').length`), 2)
        await saveEdit('My starting topic', '#ff3020')
        assert.equal(await label(), 'My starting topic')
        for (let i = 0; i < 4; i++) {
          await run(`document.querySelector('[title="Add connected node"]').click()`)
          await ready()
        }
        // Selecting a hub establishes a circular navigation ring through its direct neighbors.
        await homeNode()
        const visited = []
        for (let i = 0; i < 4; i++) {
          await key('ArrowRight')
          visited.push(await selectedId())
          await pause(100)
        }
        assert.equal(new Set(visited).size, 4, 'Every direct connection appears once in the ring')
        assert.ok(!visited.includes(rootId))
        await run(`document.querySelector('[aria-label="Next connected node"]').click()`)
        assert.equal(await selectedId(), rootId, 'Completing the ring returns to the original node')
        await key('ArrowRight')
        assert.equal(
          await selectedId(),
          visited[0],
          'The next cycle starts with the first neighbor'
        )
        await key('ArrowLeft')
        assert.equal(
          await selectedId(),
          rootId,
          'Left navigation also returns to the original node'
        )
        await run(`document.querySelector('[aria-label="Previous connected node"]').click()`)
        assert.equal(await selectedId(), visited[3], 'Left button reverses the ring')
        await key('ArrowLeft')
        assert.equal(await selectedId(), visited[2], 'Left key matches the left button')
        assert.equal(await label(), 'New node')
        await pause(1500)
        await saveEdit('Colored neighbor', '#20ff60')
        assert.equal(await label(), 'Colored neighbor')
        await run(`document.querySelector('.knowledge-web__header button').click()`)
        await pause(1600)
        assert.equal(await selectedId(), rootId, 'Reset selects the center node')
        assert.equal(await label(), 'My starting topic')
        await run(`document.querySelector('[title="Edit node name and color"]').click()`)
        assert.equal(
          await run(`document.querySelector('input[aria-label="Node color"]').value`),
          '#ff3020',
          'Edited color survives graph rebuilds'
        )
        await run(`document.querySelector('[aria-label="Cancel rename"]').click()`)
        await wait(`!document.querySelector('input[aria-label="Node color"]')`)
        await pause(100) // Let the closed editor reach the captured frame.
        // The focused center should stay large even with distant connected nodes.
        const image = await win.webContents.capturePage()
        fs.writeFileSync(path.join(os.tmpdir(), 'white-wash-the-web-colors.png'), image.toPNG())
        const pixels = image.toBitmap()
        const { width, height } = image.getSize()
        const toolsRect = await run(
          `(() => { const r = document.querySelector('.knowledge-web__node-tools').getBoundingClientRect(); return { left:r.left, right:r.right, top:r.top, bottom:r.bottom, visible:getComputedStyle(document.querySelector('.knowledge-web__node-tools')).visibility } })()`
        )
        assert.equal(toolsRect.visible, 'visible')
        let redMinX = Infinity,
          redMinY = Infinity,
          redMaxX = -Infinity,
          redMaxY = -Infinity
        let red = 0,
          redX = 0,
          redY = 0
        for (let y = 180; y < height - 90; y++)
          for (let x = 180; x < width - 90; x++) {
            const k = (y * width + x) * 4
            if (
              pixels[k + 2] > 70 &&
              pixels[k + 2] > pixels[k + 1] + 40 &&
              pixels[k + 2] > pixels[k] + 40
            ) {
              redMinX = Math.min(redMinX, x)
              redMaxX = Math.max(redMaxX, x)
              redMinY = Math.min(redMinY, y)
              redMaxY = Math.max(redMaxY, y)
              red++
              redX += x
              redY += y
            }
          }
        assert.ok(
          toolsRect.right < redMinX ||
            toolsRect.left > redMaxX ||
            toolsRect.bottom < redMinY ||
            toolsRect.top > redMaxY,
          'Popup sits completely outside the visible node'
        )
        assert.ok(red > 3000, `Focused red translucent node remains large: ${red} pixels`)
        const rect = await run(
          `(() => { const r = document.querySelector('canvas').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2} })()`
        )
        assert.ok(
          Math.hypot(redX / red - rect.x, redY / red - rect.y) < 60,
          'Reset centers the starting node'
        )
        // Holding a node moves it in the view plane without orbiting or triggering focus.
        // No canvas replacement or lost WebGL context is allowed when a drag commits.
        await run(
          `window.dragCanvas = document.querySelector('.knowledge-web canvas'); window.dragContextLost = false; window.dragCanvas.addEventListener('webglcontextlost', () => { window.dragContextLost = true }); window.dragCanvasRemovals = 0; window.dragObserver = new MutationObserver(records => { for (const r of records) for (const n of r.removedNodes) if (n === window.dragCanvas) window.dragCanvasRemovals++ }); window.dragObserver.observe(window.dragCanvas.parentNode, { childList: true })`
        )
        const beforeDrag = await menuPosition()
        const dragX = Math.round(beforeDrag.x),
          dragY = Math.round(beforeDrag.y)
        win.webContents.sendInputEvent({ type: 'mouseMove', x: dragX, y: dragY })
        win.webContents.sendInputEvent({ type: 'mouseDown', x: dragX, y: dragY, button: 'left' })
        for (let step = 1; step <= 10; step++) {
          win.webContents.sendInputEvent({
            type: 'mouseMove',
            x: dragX + step * 8,
            y: dragY + step * 4,
            button: 'left'
          })
          await pause(40)
        }
        win.webContents.sendInputEvent({
          type: 'mouseUp',
          x: dragX + 80,
          y: dragY + 40,
          button: 'left'
        })
        await ready()
        await pause(400)
        assert.equal(
          await run(
            `window.dragCanvas === document.querySelector('.knowledge-web canvas') && !window.dragContextLost && window.dragCanvasRemovals === 0`
          ),
          true,
          'Dropping a node reuses the live canvas without a black flash'
        )
        await run(`window.dragObserver.disconnect()`)
        const afterDrag = await menuPosition()
        assert.ok(
          Math.abs(afterDrag.x - beforeDrag.x - 80) < 8 &&
            Math.abs(afterDrag.y - beforeDrag.y - 40) < 8,
          'Node follows the drag without moving the camera'
        )
        assert.equal(
          await label(),
          'My starting topic',
          'Dragging retains selection without refocusing'
        )
        // A later graph rebuild must keep the authored position and the unchanged camera.
        await saveEdit('My starting topic', '#ff3020')
        const afterDragEdit = await menuPosition()
        assert.ok(
          Math.hypot(afterDragEdit.x - afterDrag.x, afterDragEdit.y - afterDrag.y) < 2,
          'Dragged position survives an edit'
        )
        await homeNode()
        // Retained keyboard focus on popup controls must not reserve invisible canvas space.
        await run(
          `document.querySelector('[title="Edit node name and color"]').focus(); window.nodeCanvasDowns = 0; document.querySelector('canvas').addEventListener('pointerdown', () => window.nodeCanvasDowns++)`
        )
        // Zoom out while the popup is visible: its former invisible bridge covered tiny nodes.
        for (let i = 0; i < 9; i++) {
          win.webContents.sendInputEvent({
            type: 'mouseWheel',
            x: Math.round(rect.x),
            y: Math.round(rect.y),
            deltaY: -120,
            deltaX: 0
          })
          await pause(30)
        }
        await pause(600)
        const popup = await menuPosition()
        click(Math.round(popup.x), Math.round(popup.y))
        await pause(150)
        assert.equal(
          await run(`window.nodeCanvasDowns`),
          1,
          'Clicks on the node reach the canvas despite the focused popup'
        )
        assert.equal(
          await selectedId(),
          rootId,
          'The zoomed-out node remains clickable beside its popup'
        )
        // Clicking empty space deselects and dismisses tools immediately.
        click(250, 650)
        await pause(100)
        assert.equal(await label(), '')
        assert.equal(await run(`document.querySelector('.knowledge-web__node-tools')`), null)
        assert.equal(await run(`document.querySelectorAll('.knowledge-web__navigate').length`), 0)
        await homeNode()
        // Actual pointer clicking selects the node and actual dragging never changes selection.
        click(Math.round(rect.x), Math.round(rect.y))
        await pause(200)
        assert.equal(await selectedId(), rootId)
        for (const button of ['left', 'right']) {
          win.webContents.sendInputEvent({ type: 'mouseDown', x: 850, y: 650, button })
          for (let x = 850; x > 740; x -= 10)
            win.webContents.sendInputEvent({ type: 'mouseMove', x, y: 650, button })
          win.webContents.sendInputEvent({ type: 'mouseUp', x: 750, y: 650, button })
          await pause(500)
          assert.equal(await label(), 'My starting topic')
        }
        // Editing a graph preserves the current panned camera.
        await homeNode()
        win.webContents.sendInputEvent({ type: 'mouseMove', x: 1000, y: 650 })
        win.webContents.sendInputEvent({ type: 'mouseDown', x: 1000, y: 650, button: 'right' })
        for (let x = 1000; x > 950; x -= 5)
          win.webContents.sendInputEvent({ type: 'mouseMove', x, y: 650, button: 'right' })
        win.webContents.sendInputEvent({ type: 'mouseUp', x: 955, y: 650, button: 'right' })
        await pause(700)
        // Re-expose controls by hovering the node without invoking focus again.
        const center = await menuPosition()
        win.webContents.sendInputEvent({
          type: 'mouseMove',
          x: Math.round(center.x),
          y: Math.round(center.y)
        })
        await pause(200)
        const beforeAdd = await menuPosition()
        await run(`document.querySelector('[title="Add connected node"]').click()`)
        await ready()
        const afterAdd = await menuPosition()
        assert.ok(
          Math.hypot(beforeAdd.x - afterAdd.x, beforeAdd.y - afterAdd.y) < 2,
          'Adding preserves camera position'
        )
        win.webContents.sendInputEvent({
          type: 'mouseWheel',
          x: 650,
          y: 500,
          deltaY: -120,
          deltaX: 0
        })
        await pause(250)
        win.setSize(900, 700)
        await pause(300)
        assert.equal(
          await run(
            `document.querySelector('canvas').clientWidth === document.querySelector('main').clientWidth`
          ),
          true
        )
        await homeNode()
        await run(`document.querySelector('[title="Delete node"]').click()`)
        await ready()
        assert.equal(await run(`document.querySelectorAll('.knowledge-web__navigate').length`), 0)
        await run(
          `window.webContextLost=false; document.querySelector('canvas').addEventListener('webglcontextlost',()=>{window.webContextLost=true}); document.querySelector('.sidebar-home').click()`
        )
        await wait(`!document.querySelector('.knowledge-web') && window.webContextLost`)
        await navigate('The Web')
        await ready()
        assert.equal(await run(`document.querySelectorAll('.knowledge-web canvas').length`), 1)
        assert.ok(snapshot.cursor >= 3)
        const record = snapshot.records[0]
        assert.ok(record.value.nodes.every((n) => n.position?.length === 3))
        assert.ok(
          record.value.links.every(
            (l) =>
              record.value.nodes.some((n) => n.id === l.target) &&
              record.value.nodes.some((n) => n.id === l.source)
          )
        )
        snapshot = {
          ...snapshot,
          cursor: snapshot.cursor + 1,
          records: [
            {
              ...record,
              revision: record.revision + 1,
              value: { id: 'graph', nodes: [], links: [] }
            }
          ]
        }
        win.webContents.send('office:changed')
        await wait("!!document.querySelector('.knowledge-web__empty')")
        assert.deepEqual(errors, [])
        console.log(
          'The Web: colors/editing, selection, circular keys/buttons, focused reset, non-obscuring menus, flicker-free node dragging, pointer controls, camera preservation, resize, delete and cleanup passed.'
        )
      } finally {
        clearTimeout(timer)
        win.destroy()
        app.quit()
      }
    })
    .catch((error) => {
      console.error(error)
      app.exit(1)
    })
}
