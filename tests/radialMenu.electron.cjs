/* eslint-disable @typescript-eslint/explicit-function-return-type -- This test entry point is JavaScript. */
/* eslint-disable @typescript-eslint/no-require-imports -- Node/Electron CommonJS test entry point. */
// Run after npm run build. A hidden Electron window exercises the real renderer.
// Pass --tree-only to stop after the Tree of Wisdom interaction checks.
const assert = require('node:assert/strict')
const path = require('node:path')

if (!process.versions.electron) {
  ;(async () => {
    const { createServer } = await import('vite')
    const { default: react } = await import('@vitejs/plugin-react')
    const server = await createServer({
      configFile: false,
      root: path.resolve('src/renderer'),
      plugins: [react()],
      server: { host: '127.0.0.1', port: 0 }
    })
    await server.listen()
    const { spawn } = require('node:child_process')
    const env = { ...process.env }
    delete env.ELECTRON_RUN_AS_NODE
    const child = spawn(
      require('electron'),
      [__filename, server.resolvedUrls.local[0], ...process.argv.slice(2)],
      {
        env,
        stdio: 'inherit'
      }
    )
    child.on('exit', async (code) => {
      await server.close()
      process.exitCode = code ?? 1
    })
  })().catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
} else {
  const { app, BrowserWindow, ipcMain } = require('electron')
  app
    .whenReady()
    .then(async () => {
      ipcMain.handle('office:settings', () => ({ mode: 'standalone' }))
      ipcMain.handle('updates:action', () => ({ current: 'test', phase: 'disabled' }))
      let routeCache = null
      ipcMain.handle('office:route-cache', (_event, action, input) => {
        if (action === 'save') routeCache = input
        return action === 'load' ? routeCache : null
      })
      ipcMain.handle('content:media-check', () => 'ready')
      ipcMain.handle('content:load', () => null)
      ipcMain.handle('repository:collections', () => ({ images: null, videos: null }))
      ipcMain.handle('content:import-video', () => 'tree-test.mp4')
      ipcMain.handle('content:import-file', () => ({
        name: 'worksheet.xlsx',
        stored: '11111111-1111-4111-8111-111111111111.xlsx'
      }))
      let imageNumber = 0
      ipcMain.handle('content:import-image', () => `tree-image-${++imageNumber}.png`)
      ipcMain.handle('window:is-maximized', () => false)
      const win = new BrowserWindow({
        show: false,
        frame: false,
        width: 1200,
        height: 800,
        webPreferences: {
          partition: 'radial-menu-test',
          preload: path.resolve('out/preload/index.js'),
          sandbox: false,
          offscreen: true
        }
      })
      const evaluate = async (script) => {
        try {
          return await win.webContents.executeJavaScript(script)
        } catch (e) {
          console.error('Failed renderer check:', script)
          throw e
        }
      }
      const clickNamed = (scope, label) =>
        evaluate(
          `[...document.querySelectorAll(${JSON.stringify(`${scope} button`)})].find(button => button.textContent.trim() === ${JSON.stringify(label)}).click()`
        )
      const waitFor = async (script) => {
        for (let i = 0; i < 100; i++) {
          if (await evaluate(script)) return
          await new Promise((resolve) => setTimeout(resolve, 30))
        }
        console.error(
          await evaluate(
            `(() => { const e=document.querySelector('.skill-tree-menu__add button'); if (!e) return 'no add button'; const r=e.getBoundingClientRect(); return {hover:e.matches(':hover'),rect:r.toJSON(),point:document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.outerHTML,tooltip:getComputedStyle(e,'::after').content,opacity:getComputedStyle(e,'::after').opacity} })()`
          )
        )
        throw new Error(`Timed out: ${script}`)
      }
      const paths = 'document.querySelectorAll(".radial-segment-path")'
      const click = async (selector) => {
        if (
          selector === '.nav-button' &&
          (await evaluate(`document.querySelector('.sidebar').hidden`))
        ) {
          await evaluate(`document.querySelector('.sidebar-toggle').click()`)
          await waitFor(`!document.querySelector('.sidebar').hidden`)
        }
        return evaluate(
          `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new MouseEvent('click', {bubbles:true}))`
        )
      }
      const key = async (name) => {
        win.webContents.sendInputEvent({ type: 'keyDown', keyCode: name })
        win.webContents.sendInputEvent({ type: 'keyUp', keyCode: name })
      }
      try {
        // New profiles start empty. Seed only this isolated renderer with the sample tree.
        require('./registerTypescript.cjs')
        const { treeOfWisdom } = require('../src/renderer/src/data/treeOfWisdom.ts')
        await win.loadURL(process.argv[2] + 'index.html')
        await evaluate(
          `localStorage.setItem('tree-of-wisdom:nodes', ${JSON.stringify(JSON.stringify(treeOfWisdom.roots))})`
        )
        await win.loadURL(process.argv[2])
        // The hidden window needs focus emulation for native input focus/blur events.
        win.webContents.debugger.attach('1.3')
        await win.webContents.debugger.sendCommand('Emulation.setFocusEmulationEnabled', {
          enabled: true
        })
        await waitFor(`${paths}.length === 8`)
        assert.equal(await evaluate(`document.querySelector('.sidebar').hidden`), true)
        await click('.sidebar-toggle')
        await waitFor(`!document.querySelector('.sidebar').hidden`)
        await click('.nav-button:nth-child(2)')
        await waitFor(`document.querySelector('main h1')?.textContent === 'Transfer Planner'`)
        assert.equal(await evaluate(`document.querySelector('.sidebar').hidden`), false)
        assert.equal(
          await evaluate(`(() => {
            const toggle = document.querySelector('.sidebar-toggle');
            const home = document.querySelector('.sidebar-home');
            const rect = toggle.getBoundingClientRect();
            return home.getBoundingClientRect().left >= rect.right &&
              document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)?.closest('button') === toggle;
          })()`),
          true
        )
        await click('.sidebar-home')
        await waitFor(`${paths}.length === 8`)
        assert.equal(await evaluate(`document.querySelector('.sidebar').hidden`), false)
        await click('.sidebar-toggle')
        await waitFor(`document.querySelector('.sidebar').hidden`)
        assert.equal(await evaluate(`document.querySelector('.sidebar-home')`), null)
        const closedWidth = await evaluate(`document.querySelector('main').clientWidth`)
        await click('.sidebar-toggle')
        await waitFor(`document.querySelector('.sidebar-toggle').ariaExpanded === 'true'`)
        assert.ok(await evaluate(`document.querySelector('main').clientWidth < ${closedWidth}`))
        assert.equal(
          await evaluate(
            `document.querySelector('main').getBoundingClientRect().left >= document.querySelector('.sidebar').getBoundingClientRect().right`
          ),
          true
        )
        await evaluate(`document.querySelector('.sidebar-toggle').focus()`)
        await key('Escape')
        await waitFor(`document.querySelector('.sidebar').hidden`)
        await click('.sidebar-toggle')
        await click('.sidebar-toggle')
        await waitFor(`document.querySelector('.sidebar').hidden`)
        const dimensions = await evaluate(
          `({menu:document.querySelector('.radial-menu').getBoundingClientRect().toJSON(),main:document.querySelector('main').getBoundingClientRect().toJSON()})`
        )
        assert.equal(dimensions.menu.width, dimensions.main.width)
        assert.equal(dimensions.menu.height, dimensions.main.height)
        for (const [id, title] of [
          ['planner', 'Transfer Planner'],
          ['software', 'Useful Software'],
          ['playground', 'UI Playground'],
          ['tree-of-wisdom', 'Tree of Wisdom'],
          ['the-web', 'The Web'],
          ['tech-support', 'Tech Support'],
          ['media-repository', 'Media Repository'],
          ['secret-scrolls', 'Secret Scrolls']
        ]) {
          await click(`[data-item-id="${id}"]`)
          await waitFor(
            id === 'tree-of-wisdom'
              ? `!!document.querySelector('.skill-tree-menu__canvas')`
              : `document.querySelector('main h1')?.textContent === ${JSON.stringify(title)}`
          )
          await waitFor(`!!document.querySelector('.sidebar-home')`)
          if (id === 'tree-of-wisdom') {
            assert.ok(
              await evaluate(`(() => {
              const tab = document.querySelector('[role=tab]');
              const home = document.querySelector('.sidebar-home');
              const a = tab.getBoundingClientRect(), b = home.getBoundingClientRect();
              return a.left >= b.right || a.top >= b.bottom;
            })()`)
            )
            const canvas = '.skill-tree-menu__canvas'
            const current = '.skill-tree-menu__path [aria-current]'
            const nodes = '.skill-tree-menu__nodes button[data-tree-node]'
            const dropdown = '.skill-tree-menu__current-nodes'
            const clickListedNode = async (position) => {
              await evaluate(
                `if (!document.querySelector('${dropdown}').open) document.querySelector('${dropdown} summary').click()`
              )
              await evaluate(
                `[...document.querySelectorAll('${nodes}')].at(${position === 'first' ? 0 : -1}).click()`
              )
            }
            const waitForBranch = (label) =>
              waitFor(
                `document.querySelector('${current}')?.textContent === ${JSON.stringify(label)}`
              )

            // Use the rendered label to aim a real pointer click at the canvas node.
            const canvasNode = (label) =>
              evaluate(`new Promise((resolve, reject) => {
                const canvas = document.querySelector('${canvas}');
                const ctx = canvas.getContext('2d');
                const fillText = ctx.fillText;
                const arc = ctx.arc;
                const stroke = ctx.stroke;
                const fill = ctx.fill;
                const connections = [];
                let labelShadow;
                const drawImage = ctx.drawImage;
                const artwork = [];
                let nodeCenter;
                let nodeArtwork;
                let nodeGlow;
                let cameraPanX;
                let renderedLabel = [];
                const label = ${JSON.stringify(label)};
                const restore = () => {
                  ctx.fillText = fillText;
                  ctx.arc = arc;
                  ctx.stroke = stroke;
                  ctx.fill = fill;
                  ctx.drawImage = drawImage;
                };
                const timeout = setTimeout(() => {
                  restore();
                  reject(new Error(label + ' canvas label did not render'));
                }, 3000);
                ctx.arc = function(x, y, radius, ...rest) {
                  arc.call(this, x, y, radius, ...rest);
                };
                ctx.stroke = function(...args) {
                  if (this.strokeStyle === '#ffffff' && this.lineWidth === 5)
                    connections.push({glow: this.shadowBlur});
                  stroke.apply(this, args);
                };
                ctx.fill = function(...args) {
                  labelShadow = this.shadowBlur;
                  fill.apply(this, args);
                };
                ctx.drawImage = function(image, ...args) {
                  artwork.push(image.src.split('/').pop());
                  if (image.src.split('/').pop().startsWith('Tree')) cameraPanX = this.getTransform().e;
                  if (image.naturalWidth === 1254) {
                    nodeCenter = {x: args[4] + args[6] / 2, y: args[5] + args[7] / 2};
                    nodeArtwork = image.src;
                    nodeGlow = this.shadowBlur;
                    renderedLabel = [];
                  }
                  drawImage.call(this, image, ...args);
                };
                ctx.fillText = function(text, x, y, ...rest) {
                  fillText.call(this, text, x, y, ...rest);
                  renderedLabel.push(text);
                  if (renderedLabel.join(' ') !== label || !nodeCenter) return;
                  clearTimeout(timeout);
                  restore();
                  const r = canvas.getBoundingClientRect();
                  const transform = this.getTransform();
                  const p = transform.transformPoint(nodeCenter);
                  const starRadius = label === 'Setup order' ? 24 : 20;
                  const offset = this.textBaseline === 'top'
                    ? starRadius * transform.d * r.height / canvas.height + 4
                    : 0;
                  resolve({x: Math.round(r.x + p.x * r.width / canvas.width),
                           y: Math.round(r.y + p.y * r.height / canvas.height - offset),
                           panX: cameraPanX * r.width / canvas.width,
                           zoom: transform.a * r.width / canvas.width,
                           nodeGlow, labelShadow, connections, nodeArtwork, artwork, renderedLabel});
                };
              })`)
            const clickPoint = ({ x, y }) => {
              for (const type of ['mouseDown', 'mouseUp']) {
                win.webContents.sendInputEvent({ type, button: 'left', clickCount: 1, x, y })
              }
            }
            const clickCanvasNode = async (label) => {
              let previous = await canvasNode(label)
              for (let i = 0; i < 20; i++) {
                await new Promise((resolve) => setTimeout(resolve, 30))
                const next = await canvasNode(label)
                if (Math.hypot(next.x - previous.x, next.y - previous.y) < 2) {
                  clickPoint(next)
                  return
                }
                previous = next
              }
              clickPoint(previous)
            }
            assert.equal(await evaluate(`document.querySelector('${dropdown}').open`), false)
            await click(`${dropdown} summary`)
            await waitFor(`document.querySelector('${dropdown}').open`)
            await click(`${dropdown} summary`)
            await waitFor(`!document.querySelector('${dropdown}').open`)
            let rootNode = await canvasNode('Foundations')
            const deadline = Date.now() + 3000
            while (
              Date.now() < deadline &&
              !rootNode.artwork.some((name) => name.startsWith('Tree'))
            ) {
              rootNode = await canvasNode('Foundations')
            }
            assert.ok(rootNode.artwork.some((name) => name.startsWith('Tree')))
            assert.equal(rootNode.artwork.filter((name) => /^vines[1-5]/.test(name)).length, 0)
            assert.ok(rootNode.nodeArtwork)
            await evaluate(
              'new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve(true))))'
            )
            await require('node:fs/promises').writeFile(
              path.join(require('node:os').tmpdir(), 'white-wash-tree-roots.png'),
              (await win.webContents.capturePage()).toPNG()
            )
            win.webContents.sendInputEvent({ type: 'mouseMove', x: rootNode.x, y: rootNode.y })
            await new Promise((resolve) => setTimeout(resolve, 250))
            assert.ok((await canvasNode('Foundations')).zoom > rootNode.zoom * 1.06)
            win.webContents.sendInputEvent({ type: 'mouseMove', x: 10, y: 20 })
            await new Promise((resolve) => setTimeout(resolve, 250))
            assert.ok(Math.abs((await canvasNode('Foundations')).zoom - rootNode.zoom) < 0.01)
            await evaluate(`(() => {
              const canvas = document.querySelector('.skill-tree-menu__canvas');
              for (let i = 0; i < 12; i++) canvas.dispatchEvent(new WheelEvent('wheel', {
                deltaY: -100, clientX: ${rootNode.x}, clientY: ${rootNode.y}, bubbles: true, cancelable: true
              }));
            })()`)
            await new Promise((resolve) => setTimeout(resolve, 800))
            assert.ok((await canvasNode('Foundations')).zoom > 2.5)
            await waitForBranch('Starting nodes')
            const searchNode = async (value) => {
              await evaluate(`(() => {
                const input = document.querySelector('.skill-tree-menu__search input');
                input.focus();
                Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
                input.dispatchEvent(new Event('input', {bubbles: true}));
              })()`)
              if (value)
                await waitFor(`!!document.querySelector('.skill-tree-menu__search-preview')`)
            }
            await searchNode('Name lookup')
            await waitForBranch('DNS')
            await waitFor(`!document.querySelector('.skill-tree-menu__topbar h1')`)
            assert.ok(
              await evaluate(
                `document.querySelector('.skill-tree-menu__search-preview').textContent.includes('Level 4')`
              )
            )
            assert.ok(
              await evaluate(
                `document.querySelector('.skill-tree-menu__mini-tree').textContent.includes('Foundations')`
              )
            )
            await searchNode('Foundations')
            await waitForBranch('Starting nodes')
            await waitFor(`!document.querySelector('.skill-tree-menu__topbar h1')`)
            assert.ok(
              await evaluate(
                `(() => {
                  const tabs = document.querySelector('.ui-tabs-list').getBoundingClientRect();
                  const path = document.querySelector('.skill-tree-menu__path').getBoundingClientRect();
                  const canvas = document.querySelector('.skill-tree-menu__canvas').getBoundingClientRect();
                  return path.left >= tabs.right && Math.abs(canvas.top - tabs.bottom) < 2;
                })()`
              )
            )
            assert.ok(
              await evaluate(
                `document.querySelector('.skill-tree-menu__mini-tree').textContent.includes('Networking')`
              )
            )
            assert.ok(
              await evaluate(
                `!document.querySelector('.skill-tree-menu__mini-tree').textContent.includes('DNS')`
              )
            )
            await evaluate(`document.querySelector('.skill-tree-menu__stage').dispatchEvent(
              new PointerEvent('pointerdown', {bubbles: true})
            )`)
            await waitFor(`!document.querySelector('.skill-tree-menu__search-preview') &&
              document.activeElement !== document.querySelector('.skill-tree-menu__search input')`)
            await evaluate(`document.querySelector('.skill-tree-menu__search input').focus()`)
            await waitFor(`!!document.querySelector('.skill-tree-menu__search-preview')`)
            await key('Escape')
            await waitFor(`!document.querySelector('.skill-tree-menu__search-preview') &&
              document.activeElement !== document.querySelector('.skill-tree-menu__search input')`)
            await searchNode('no matching node')
            await waitFor(
              `document.querySelector('.skill-tree-menu__search-preview').textContent.includes('No nodes match')`
            )
            await searchNode('')
            await evaluate(`(() => {
              const canvas = document.querySelector('.skill-tree-menu__canvas');
              const rect = canvas.getBoundingClientRect();
              for (let i = 0; i < 60; i++) canvas.dispatchEvent(new WheelEvent('wheel', {
                deltaY: 100, clientX: rect.x + rect.width / 2,
                clientY: rect.y + rect.height / 2, bubbles: true, cancelable: true
              }));
            })()`)
            await new Promise((resolve) => setTimeout(resolve, 400))
            assert.ok((await canvasNode('Foundations')).zoom >= 0.449)
            await searchNode('Foundations')
            await searchNode('')
            await clickCanvasNode('Foundations')
            await waitForBranch('Foundations')
            const workstation = await canvasNode('Workstation')
            assert.ok(workstation.nodeArtwork)
            assert.equal(
              workstation.artwork.some((name) => name.startsWith('Tree')),
              false
            )
            assert.equal(workstation.artwork.filter((name) => /^vines[1-5]/.test(name)).length, 0)
            assert.equal(workstation.connections.length, 2)
            assert.equal(workstation.labelShadow, workstation.nodeGlow)
            const parentPosition = await canvasNode('Foundations')
            const networking = await canvasNode('Networking')
            assert.ok(Math.abs(workstation.x - parentPosition.x) < 2)
            assert.ok(workstation.y < parentPosition.y - 60)
            assert.ok(networking.y > parentPosition.y + 60)
            win.webContents.sendInputEvent({
              type: 'mouseMove',
              x: workstation.x,
              y: workstation.y
            })
            await new Promise((resolve) => setTimeout(resolve, 100))
            assert.equal(
              (await canvasNode('Workstation')).connections.filter((line) => line.glow > 0).length,
              1
            )
            win.webContents.sendInputEvent({ type: 'mouseMove', x: 0, y: 0 })
            await new Promise((resolve) => setTimeout(resolve, 100))
            assert.ok(
              (await canvasNode('Workstation')).connections.every((line) => line.glow === 0)
            )
            await new Promise((resolve) => setTimeout(resolve, 600))
            await require('node:fs/promises').writeFile(
              path.join(require('node:os').tmpdir(), 'white-wash-tree-branch.png'),
              (await win.webContents.capturePage()).toPNG()
            )
            assert.equal((await canvasNode('Foundations')).nodeArtwork, rootNode.nodeArtwork)
            assert.deepEqual(
              await evaluate(
                `[...document.querySelectorAll('${nodes}')].map(node => node.textContent)`
              ),
              ['Workstation', 'Networking']
            )
            await clickCanvasNode('Foundations')
            await waitForBranch('Starting nodes')
            await clickListedNode('first')
            await waitForBranch('Foundations')
            await clickListedNode('last')
            await waitForBranch('Networking')
            await clickListedNode('last')
            await waitForBranch('DNS')
            await clickListedNode('first')
            await waitForBranch('Name lookup')
            assert.equal(await evaluate(`document.querySelectorAll('${nodes}').length`), 0)
            await clickCanvasNode('Name lookup')
            await waitForBranch('DNS')
            const { x, y } = await canvasNode('Name lookup')
            win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
            const plus = '.skill-tree-menu__add button'
            await waitFor(
              `document.querySelector('${plus}')?.ariaLabel === 'Add branch to Name lookup'`
            )
            for (let i = 0; i < 20; i++) {
              const point = await evaluate(
                `(() => { const r=document.querySelector('${plus}').getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+r.height/2)} })()`
              )
              win.webContents.sendInputEvent({ type: 'mouseMove', ...point })
              await new Promise((resolve) => setTimeout(resolve, 30))
              if (
                await evaluate(
                  `getComputedStyle(document.querySelector('${plus}'),'::after').opacity === '1'`
                )
              )
                break
            }
            await waitFor(
              `getComputedStyle(document.querySelector('${plus}'), '::after').opacity === '1' &&
               getComputedStyle(document.querySelector('${plus}'), '::after').content === '"add new"'`
            )
            await click(plus)
            const form = '.skill-tree-menu__form'
            await waitFor(`document.activeElement === document.querySelector('${form} input')`)
            assert.equal(
              await evaluate(`(() => {
              const dialog = document.querySelector('${form}').closest('dialog')
              const r = dialog.getBoundingClientRect()
              return dialog.matches(':modal') && Math.abs(r.top+r.height/2-innerHeight/2)<2
            })()`),
              true
            )

            await win.webContents.insertText('Resolver settings')
            await waitFor(`document.querySelector('${form} input')?.value === 'Resolver settings'`)
            await waitFor(`!document.querySelector('${form} button[type=submit]').disabled`)
            await key('Enter')
            await waitForBranch('Name lookup')
            await waitFor(`document.querySelector('${nodes}')?.textContent === 'Resolver settings'`)
            assert.equal(
              await evaluate(`document.querySelectorAll('.skill-tree-menu__path button').length`),
              4
            )
            await clickListedNode('first')
            await waitForBranch('Resolver settings')
            await click('.skill-tree-menu__actions button:first-child')
            await win.webContents.insertText('Test branch')
            await click(`${form} button[type=submit]`)
            await waitFor(`document.querySelector('${nodes}')?.textContent === 'Test branch'`)
            await click('.skill-tree-menu__actions button:last-child')
            await click(`${form} button[aria-label='Delete Test branch']`)
            await click(`${form} .skill-tree-menu__actions button:last-child`)
            await waitFor(`document.querySelector('${nodes}')?.textContent === 'Test branch'`)
            await click('.skill-tree-menu__actions button:last-child')
            await evaluate(`document.querySelector('${form} input').select()`)
            const longName = 'TroubleshootingWorkstations and network settings!!'
            assert.equal(longName.length, 50)
            await win.webContents.insertText(longName + ' excess')
            assert.equal(await evaluate(`document.querySelector('${form} input').value`), longName)
            await click(`${form} button[type=submit]`)
            await waitFor(`document.querySelector('${nodes}')?.textContent === '${longName}'`)
            const longLabel = await canvasNode(longName)
            assert.equal(longLabel.renderedLabel[0], 'TroubleshootingWorkstations')
            assert.ok(longLabel.renderedLabel.length >= 3)
            assert.ok(
              await evaluate(`localStorage.getItem('tree-of-wisdom:nodes').includes('${longName}')`)
            )
            await click('.skill-tree-menu__actions button:last-child')
            await click(`${form} button[aria-label='Delete ${longName}']`)
            await click(`${form} button[type=submit]`)
            await waitFor(
              `document.querySelector('.skill-tree-menu__nodes p')?.textContent === 'No further branches.'`
            )
            await click('.skill-tree-menu__path button:first-child')
            await waitForBranch('Starting nodes')

            const rect = await evaluate(
              `document.querySelector('${canvas}').getBoundingClientRect().toJSON()`
            )
            const from = { x: Math.round(rect.x + 24), y: Math.round(rect.y + 24) }
            const to = { x: from.x + Math.round(rect.width * 0.65), y: from.y }
            win.webContents.sendInputEvent({
              type: 'mouseDown',
              button: 'left',
              clickCount: 1,
              ...from
            })
            win.webContents.sendInputEvent({
              type: 'mouseMove',
              modifiers: ['leftButtonDown'],
              ...to
            })
            const duringDrag = await canvasNode('Foundations')
            assert.ok(duringDrag.panX > rect.width * 0.7 && duringDrag.panX < rect.width * 0.86)
            win.webContents.sendInputEvent({
              type: 'mouseUp',
              button: 'left',
              clickCount: 1,
              ...to
            })
            for (let attempts = 0; attempts < 30; attempts++) {
              const { panX } = await canvasNode('Foundations')
              if (Math.abs(panX - rect.width / 2) <= 1) break
              assert.ok(attempts < 29, 'Camera did not return to the center')
            }

            const pane = '.skill-tree-menu__content'
            const setField = (selector, value) =>
              evaluate(`(() => {
              const field = document.querySelector(${JSON.stringify(selector)});
              Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value').set.call(field, ${JSON.stringify(value)});
              field.dispatchEvent(new Event(field.tagName === 'SELECT' ? 'change' : 'input', {bubbles: true}));
            })()`)
            const checkDragScroll = async (listSelector) => {
              await evaluate(
                `document.querySelector('${listSelector} .information-handle').scrollIntoView({block:'center'})`
              )
              const point = await evaluate(`(() => {
                const list = document.querySelector('${listSelector}')
                const handle = list.querySelector('.information-handle').getBoundingClientRect()
                const panel = list.closest('dialog')
                const box = panel.getBoundingClientRect()
                return {x:Math.round(handle.left+10), y:Math.round(handle.top+10),
                  bottom:Math.round(box.bottom-16), top:Math.round(box.top+96), scroll:panel.scrollTop}
              })()`)
              win.webContents.sendInputEvent({ type: 'mouseMove', x: point.x, y: point.y })
              win.webContents.sendInputEvent({
                type: 'mouseDown',
                button: 'left',
                clickCount: 1,
                x: point.x,
                y: point.y
              })
              win.webContents.sendInputEvent({
                type: 'mouseMove',
                modifiers: ['leftButtonDown'],
                x: point.x,
                y: point.bottom
              })
              await waitFor(
                `document.querySelector('${listSelector}').closest('dialog').scrollTop > ${point.scroll + 100}`
              )
              const lower = await evaluate(
                `document.querySelector('${listSelector}').closest('dialog').scrollTop`
              )
              assert.equal(
                await evaluate(
                  `document.querySelectorAll('${listSelector} > li.is-dragging').length`
                ),
                1
              )
              win.webContents.sendInputEvent({
                type: 'mouseMove',
                modifiers: ['leftButtonDown'],
                x: point.x,
                y: point.top
              })
              await waitFor(
                `document.querySelector('${listSelector}').closest('dialog').scrollTop < ${lower - 60}`
              )
              // Cancelling a drag must leave the saved order intact.
              await evaluate(
                `document.querySelector('${listSelector} .information-handle').dispatchEvent(new PointerEvent('pointercancel'))`
              )
              win.webContents.sendInputEvent({
                type: 'mouseUp',
                button: 'left',
                clickCount: 1,
                x: point.x,
                y: point.top
              })
              assert.equal(
                await evaluate(
                  `document.querySelectorAll('${listSelector} > li.is-dragging').length`
                ),
                0
              )
            }
            const addNode = async (
              name,
              trigger = '.skill-tree-menu__actions button:first-child'
            ) => {
              await click(trigger)
              await setField(`${form} input`, name)
              await click(`${form} button[type=submit]`)
            }
            const hoverAction = async (label, action) => {
              const selector = `.skill-tree-menu__add button[aria-label="${action} ${label}"]`
              for (
                let i = 0;
                i < 20 && !(await evaluate(`!!document.querySelector('${selector}')`));
                i++
              ) {
                const { x, y } = await canvasNode(label)
                win.webContents.sendInputEvent({ type: 'mouseMove', x, y: y + (i % 2) })
              }
              await waitFor(`!!document.querySelector('${selector}')`)
              return selector
            }
            await clickListedNode('first')
            await waitForBranch('Foundations')
            await addNode('Disposable node')
            await click(await hoverAction('Disposable node', 'Add info to'))
            await clickNamed(pane, 'Add content')
            await setField(`${pane} select`, 'information')
            await setField(`${pane} textarea`, 'Text-only notes')
            await clickNamed(pane, 'Save Information')
            await waitFor(
              `document.querySelector('${pane} .information-text')?.textContent === 'Text-only notes'`
            )
            await clickNamed(pane, 'Delete information')
            await clickNamed('[aria-label="Confirm information deletion"]', 'Cancel')
            assert.equal(
              await evaluate(`document.querySelector('${pane} .information-text').textContent`),
              'Text-only notes'
            )
            await clickNamed(pane, 'Delete information')
            await clickNamed('[aria-label="Confirm information deletion"]', 'Delete information')
            await waitFor(
              `document.querySelector('${pane}')?.textContent.includes('No content yet.')`
            )
            await clickNamed(pane, 'Close')
            assert.equal(
              await evaluate(
                `JSON.parse(localStorage.getItem('tree-of-wisdom:nodes')).flatMap(n => n.children || []).find(n => n.label === 'Disposable node').information`
              ),
              undefined
            )
            await click(await hoverAction('Disposable node', 'Delete'))
            await waitFor(
              `document.querySelector('.ui-modal:modal')?.textContent.includes('Delete Disposable node?')`
            )
            await clickNamed('.ui-modal', 'Cancel')
            assert.ok(await canvasNode('Disposable node'))
            await click(await hoverAction('Disposable node', 'Delete'))
            await clickNamed('.ui-modal', 'Delete node')
            await waitFor(
              `!JSON.parse(localStorage.getItem('tree-of-wisdom:nodes')).some(n => JSON.stringify(n).includes('Disposable node'))`
            )
            await addNode('Setup order')
            const addInfo = await hoverAction('Setup order', 'Add info to')
            assert.equal(
              await evaluate(`document.querySelector('${addInfo}').dataset.tooltip`),
              'add info'
            )
            const editPath = await evaluate(
              `document.querySelector('${addInfo} path').getAttribute('d')`
            )
            await click(addInfo)
            await waitFor(`document.querySelector('${pane} h2')?.textContent === 'Setup order'`)
            await clickNamed(pane, 'Add content')
            await setField(`${pane} select`, 'information')
            await setField(`${pane} textarea`, 'Connect the workstation')
            await setField(
              `${pane} .information-list > li:first-child input`,
              'Connection checklist'
            )

            await clickNamed(pane, 'Add text')
            await setField(`${pane} li:nth-child(2) textarea`, 'Verify the connection')
            await evaluate(
              `new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))`
            )
            await evaluate(
              `document.querySelector('.information-handle').scrollIntoView({block:'center'})`
            )
            {
              const { x, y, end } = await evaluate(`(() => {
              const first = document.querySelector('.information-handle').getBoundingClientRect()
              const second = document.querySelector('.information-list li:nth-child(2)').getBoundingClientRect()
              return {x: Math.round(first.left+10),y: Math.round(first.top+10),end: Math.round(Math.min(second.top+28, document.querySelector('.skill-tree-menu__content').getBoundingClientRect().bottom-16))}
            })()`)
              win.webContents.sendInputEvent({ type: 'mouseMove', x, y })
              win.webContents.sendInputEvent({
                type: 'mouseDown',
                button: 'left',
                clickCount: 1,
                x,
                y
              })
              win.webContents.sendInputEvent({
                type: 'mouseMove',
                modifiers: ['leftButtonDown'],
                x,
                y: end
              })
              await waitFor(
                `document.querySelector('.information-list li:nth-child(2)').style.transform.includes('-')`
              )
              assert.equal(
                await evaluate(`document.querySelector('.information-list textarea').value`),
                'Connect the workstation'
              )
              win.webContents.sendInputEvent({
                type: 'mouseUp',
                button: 'left',
                clickCount: 1,
                x,
                y: end
              })
              await waitFor(
                `document.querySelector('.information-list textarea').value === 'Verify the connection'`
              )
            }
            await clickNamed(pane, 'Add link')
            await setField(`${pane} input[type=url]`, 'https://example.com/guide')
            await clickNamed(pane, 'Add video')
            await waitFor(`!!document.querySelector('${pane} video')`)
            await clickNamed(pane, 'Add image')
            await waitFor(`!!document.querySelector('${pane} img')`)
            await clickNamed(pane, 'Add file')
            await waitFor(
              `document.querySelector('.information-list').textContent.includes('Download worksheet.xlsx')`
            )
            await checkDragScroll('.skill-tree-menu__content .information-list')
            await clickNamed(pane, 'Save Information')
            await waitFor(
              `document.querySelectorAll('${pane} ol li').length === 6 && !!document.querySelector('${pane} ol img') && !!document.querySelector('${pane} ol video') && document.querySelector('${pane} ol a')?.href === 'https://example.com/guide'`
            )
            await require('node:fs/promises').writeFile(
              path.join(require('node:os').tmpdir(), 'white-wash-information.png'),
              (await win.webContents.capturePage()).toPNG()
            )
            imageNumber = 0
            await waitFor(
              `document.querySelector('${pane}:modal')?.offsetHeight > innerHeight * .9 && !document.querySelector('${pane}').textContent.includes('Full screen')`
            )
            assert.equal(
              await evaluate(
                `document.querySelector('${pane} li:nth-child(2) .information-toggle').textContent.includes('Connection checklist')`
              ),
              true
            )
            await evaluate(`document.querySelector('${pane} img').click()`)
            await waitFor(`!!document.querySelector('.media-viewer:modal')`)
            await click('.media-viewer-close')
            await waitFor(`!document.querySelector('.media-viewer')`)
            await click(`${pane} .information-toggle`)
            await waitFor(`!document.querySelector('${pane} li:first-child .information-text')`)
            await clickNamed(pane, 'Close')
            const setupDoc = '.skill-tree-menu__info[aria-label="View info for Setup order"]'
            await waitFor(
              `getComputedStyle(document.querySelector('${setupDoc}')).visibility === 'visible'`
            )
            await new Promise((resolve) => setTimeout(resolve, 300))
            await clickCanvasNode('Setup order')
            await waitFor(
              `document.querySelector('${pane} ol')?.textContent.includes('Verify the connection')`
            )
            await waitForBranch('Foundations')
            await new Promise((resolve) => setTimeout(resolve, 300))
            assert.equal((await canvasNode('Setup order')).nodeGlow, 12)
            await clickNamed(pane, 'Close')
            await waitFor(`!document.querySelector('${pane}')`)
            assert.equal((await canvasNode('Setup order')).nodeGlow, 3)
            await new Promise((resolve) => setTimeout(resolve, 300))
            await clickCanvasNode('Setup order')
            await waitFor(`!!document.querySelector('${pane}')`)
            await new Promise((resolve) => setTimeout(resolve, 300))
            await key('Escape')
            await waitFor(`!document.querySelector('${pane}')`)
            await addNode('More setup steps', await hoverAction('Setup order', 'Add branch to'))
            await waitForBranch('Setup order')
            await click('.skill-tree-menu__path button:nth-child(2)')
            await waitForBranch('Foundations')

            await addNode('Reference guide')
            await addNode('More resources', await hoverAction('Reference guide', 'Add branch to'))
            await waitForBranch('Reference guide')
            await click('.skill-tree-menu__path button:nth-child(2)')
            await click(await hoverAction('Reference guide', 'Add info to'))
            await waitFor(`document.querySelector('${pane} h2')?.textContent === 'Reference guide'`)
            await clickNamed(pane, 'Add content')
            await setField(`${pane} textarea`, 'A reference for workstation setup')
            await setField(`${pane} .editor-step input`, 'Check the network')
            await setField(`${pane} .editor-step textarea`, 'Review the network settings.')
            await clickNamed(`${pane} .editor-step`, 'Add link')
            await setField(`${pane} .editor-step input[type=url]`, 'https://example.com/network')
            await clickNamed(`${pane} .editor-step`, 'Add video')
            await waitFor(`!!document.querySelector('${pane} .editor-step video')`)
            await clickNamed(`${pane} .media-fields:has(.editor-new-image)`, 'New image')
            await waitFor(`!!document.querySelector('${pane} img[alt="tree-image-1.png"]')`)
            await clickNamed(`${pane} .editor-step`, 'Add image')
            await waitFor(
              `!!document.querySelector('${pane} .editor-step img[alt="tree-image-2.png"]')`
            )
            await clickNamed(`${pane} .editor-step`, 'Add note')
            await setField(
              `${pane} .editor-step li:last-child textarea`,
              'Keep this reference nearby.'
            )
            await setField(`${pane} .editor-step li:last-child input`, 'Helpful note')
            await evaluate(
              `new Promise(resolve => requestAnimationFrame(() => {
                document.querySelector('${pane} .editor-step li:last-child .information-handle').focus()
                requestAnimationFrame(resolve)
              }))`
            )
            await key('Up')
            await waitFor(
              `document.querySelector('${pane} .editor-step li:nth-child(3) input').value === 'Helpful note'`
            )
            assert.equal(
              await evaluate(
                `document.querySelector('${pane} .editor-step li:nth-child(3) input').value`
              ),
              'Helpful note'
            )
            await checkDragScroll('.skill-tree-menu__content .editor-step .information-list')
            await clickNamed(pane, 'Save Tutorial')
            await waitFor(
              `document.querySelector('${pane} .tutorial-step[open]')?.textContent.includes('Review the network settings.')`
            )
            assert.equal(
              await evaluate(`document.querySelector('${pane} .tutorial-step a').href`),
              'https://example.com/network'
            )
            assert.equal(
              await evaluate(`document.querySelector('${pane} .tutorial-step video').src`),
              'app-video://local/tree-test.mp4'
            )
            assert.equal(
              await evaluate(
                `document.querySelector('${pane} .tutorial-step li:nth-child(3) .information-toggle').textContent.includes('Helpful note')`
              ),
              true
            )
            await clickNamed(pane, 'Close')
            const doc = '.skill-tree-menu__info[aria-label="View info for Reference guide"]'
            await waitFor(
              `getComputedStyle(document.querySelector('${doc}')).visibility === 'visible'`
            )
            assert.notEqual(
              await evaluate(`document.querySelector('${doc} path').getAttribute('d')`),
              editPath
            )
            await evaluate(`document.querySelector('${doc}').focus()`)
            await waitFor(
              `getComputedStyle(document.querySelector('${doc}'), '::after').content === '"view info"'`
            )
            await click(doc)
            await waitFor(
              `document.querySelector('${pane} .tutorial-step')?.textContent.includes('Check the network')`
            )
            await clickNamed(pane, 'Close')
            await new Promise((resolve) => setTimeout(resolve, 300))
            await clickCanvasNode('Reference guide')
            await waitForBranch('Reference guide')
            await waitFor(`document.querySelector('${nodes}')?.textContent === 'More resources'`)
          }
          if (
            [
              'tree-of-wisdom',
              'the-web',
              'tech-support',
              'media-repository',
              'secret-scrolls'
            ].includes(id)
          ) {
            if (id === 'tree-of-wisdom' || id === 'the-web' || id === 'media-repository') {
              if (id === 'the-web')
                await waitFor(`!!document.querySelector('.knowledge-web canvas')`)
              await click('.sidebar-home')
            } else {
              assert.equal(
                await evaluate(`document.querySelector('.placeholder-card h2')?.textContent`),
                'Coming Soon'
              )
              await click('.placeholder-card button')
            }
            await waitFor(`${paths}.length === 8`)
            await click('.sidebar-toggle')
            await evaluate(
              `[...document.querySelectorAll('.nav-button')].find(button => button.textContent.endsWith(${JSON.stringify(title)})).click()`
            )
            await waitFor(
              id === 'tree-of-wisdom'
                ? `!!document.querySelector('.skill-tree-menu__canvas')`
                : `document.querySelector('main h1')?.textContent === ${JSON.stringify(title)}`
            )
            if (id === 'tree-of-wisdom') {
              await click('.skill-tree-menu__current-nodes summary')
              for (const label of ['Foundations', 'Networking', 'DNS', 'Name lookup']) {
                const button = `[...document.querySelectorAll('.skill-tree-menu__nodes button')].find(button => button.textContent === ${JSON.stringify(label)})`
                await waitFor(`!!(${button})`)
                await evaluate(`(${button}).click()`)
              }
              await waitFor(
                `document.querySelector('.skill-tree-menu__nodes button')?.textContent === 'Resolver settings'`
              )
              await click('.skill-tree-menu__path button:nth-child(2)')
              await waitFor(
                `document.querySelectorAll('.skill-tree-menu__nodes button:not([data-tree-node])').length === 0`
              )
              await click('.skill-tree-menu__info[aria-label="View info for Setup order"]')
              await waitFor(
                `document.querySelector('.information-list')?.textContent.includes('Verify the connection')`
              )
              await clickNamed('.skill-tree-menu__content', 'Close')
              await click('.skill-tree-menu__info[aria-label="View info for Reference guide"]')
              await waitFor(
                `document.querySelector('.skill-tree-menu__content .tutorial-step')?.textContent.includes('Check the network')`
              )
              await waitFor(
                `document.querySelector('.tutorial-content > div > img')?.src === 'app-image://local/tree-image-1.png' &&
                 document.querySelector('.tutorial-step img')?.src === 'app-image://local/tree-image-2.png'`
              )
              await clickNamed('.skill-tree-menu__content', 'Close')
              await evaluate(
                `[...document.querySelectorAll('[role=tab]')].find(tab => tab.textContent === 'All Tree Items').click()`
              )
              await waitFor(`!!document.querySelector('.tree-items__category')`)
              assert.ok(
                await evaluate(`(() => {
                  const nodes = [...document.querySelectorAll('.tree-items label')].find(label => label.textContent === 'Nodes');
                  return nodes && document.getElementById(nodes.htmlFor).selectedOptions[0].textContent === 'All Nodes' &&
                    document.querySelector('.tree-items__toolbar button').textContent.trim() === 'Add Node' &&
                    !document.querySelector('.tree-items__sticky-filters').textContent.includes('Sort');
                })()`)
              )
              assert.ok(
                await evaluate(`(() => {
                  const categories = [...document.querySelectorAll('.tree-items__category')];
                  return categories.every(category => !category.open);
                })()`)
              )
              assert.ok(
                await evaluate(`(() => {
                const layout = document.querySelector('.tree-items__layout').getBoundingClientRect();
                const list = document.querySelector('.tree-items__categories').getBoundingClientRect();
                return Math.abs(layout.width - list.width) < 2;
              })()`)
              )
              const pickNode = async (label) => {
                await evaluate(`(() => {
                  const select = document.querySelector('.tree-items__node-picker select');
                  select.value = [...select.options].find(option => option.textContent.endsWith(${JSON.stringify(label)})).value;
                  select.dispatchEvent(new Event('change', {bubbles: true}));
                })()`)
              }
              assert.ok(
                await evaluate(`(() => {
                  const options = [...document.querySelector('.tree-items__node-picker select').options];
                  return options.some(option => option.textContent.includes('Name lookup')) &&
                    options.some(option => option.textContent.includes(String.fromCharCode(0x251c))) &&
                    !options.some(option => option.textContent.includes(String.fromCharCode(0x21b3))) &&
                    options.every(option => !option.textContent.includes(' / '));
                })()`)
              )
              await pickNode('DNS')
              await waitFor(
                `document.querySelector('.tree-items__categories > .tree-items__category > summary')?.textContent.trim() === 'DNS'`
              )
              assert.ok(
                await evaluate(`![...document.querySelectorAll('.tree-items__categories summary')]
                  .some(summary => ['Foundations', 'Networking'].includes(summary.textContent.trim()))`)
              )
              await pickNode('More resources')
              await waitFor(
                `document.querySelector('.tree-items__categories > .tree-items__category > summary')?.textContent.trim() === 'More resources'`
              )
              await pickNode('All Nodes')
              await evaluate(`[...document.querySelectorAll('.tree-items__category > summary')]
                .find(summary => summary.textContent.trim() === 'Foundations').click()`)
              await evaluate(`[...document.querySelectorAll('.tree-items__category > summary')]
                .find(summary => summary.textContent.trim() === 'Reference guide').click()`)
              await evaluate(
                `[...document.querySelectorAll('.tutorial-option')].find(button => button.textContent.includes('Reference guide')).click()`
              )
              await waitFor(
                `document.querySelector('.tree-items__modal .tutorial-step')?.textContent.includes('Check the network')`
              )
              await waitFor(
                `document.querySelector('.tree-items__modal dialog:modal')?.offsetWidth > innerWidth * .9 && !document.querySelector('.tree-items--split')`
              )
              await clickNamed('.tree-items__modal', 'Close')
              const searchLibrary = async (value) => {
                await evaluate(`(() => {
                  const input = document.querySelector('.tree-items input[type=search]');
                  input.focus();
                  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(value)});
                  input.dispatchEvent(new Event('input', {bubbles:true}));
                })()`)
              }
              await searchLibrary('Name lookup')
              await waitFor(`(() => {
                const target = document.querySelector('[data-search-match]');
                if (!target) return false;
                const rect = target.getBoundingClientRect();
                const list = document.querySelector('.tree-items__categories').getBoundingClientRect();
                return rect.height > 0 && rect.top >= list.top &&
                  rect.bottom <= Math.min(list.bottom, innerHeight) + 1;
              })()`)
              assert.ok(
                await evaluate(`(() => {
                  const preview = document.querySelector('.skill-tree-menu__search-preview');
                  return preview.textContent.includes('Level 4') &&
                    ['Tree of Wisdom', 'Foundations', 'Networking', 'DNS', 'Name lookup']
                      .every(label => preview.textContent.includes(label));
                })()`)
              )
              await searchLibrary('Networking')
              await waitFor(
                `document.querySelector('.skill-tree-menu__mini-tree [aria-current]')?.textContent.trim() === 'Networking'`
              )
              assert.ok(
                await evaluate(`(() => {
                  const preview = document.querySelector('.skill-tree-menu__mini-tree');
                  return preview.textContent.includes('Foundations') && preview.textContent.includes('DNS') &&
                    !preview.textContent.includes('Name lookup');
                })()`)
              )
              await searchLibrary('')

              await waitFor(`!document.querySelector('.skill-tree-menu__search-preview')`)
              assert.ok(
                await evaluate(`[...document.querySelectorAll('.tree-items__category')]
                  .filter(category => category.parentElement.closest('.tree-items__category'))
                  .every(category => category.open === (category.querySelector('summary').textContent.trim() === 'Reference guide'))`)
              )
              await evaluate(`[...document.querySelectorAll('.tree-items__category > summary')]
                .find(summary => summary.textContent.trim() === 'Networking').click()`)
              await waitFor(`[...document.querySelectorAll('.tree-items__category')]
                .find(category => category.querySelector('summary').textContent.trim() === 'Networking').open`)
              await evaluate(`[...document.querySelectorAll('.tree-items__category > summary')]
                .find(summary => summary.textContent.trim() === 'Networking').click()`)
              await searchLibrary('workstation setup')
              await waitFor(`document.querySelectorAll('.tutorial-option').length === 1`)
              await waitFor(
                `document.querySelector('.tutorial-option[data-search-match]')?.getBoundingClientRect().height > 0`
              )
              await evaluate(`document.querySelector('.tree-items h1').dispatchEvent(
                new PointerEvent('pointerdown', {bubbles:true})
              )`)
              await waitFor(`!document.querySelector('.skill-tree-menu__search-preview') &&
                document.activeElement !== document.querySelector('.tree-items input[type=search]')`)
              await evaluate(`document.querySelector('.tree-items input[type=search]').focus()`)
              await waitFor(`!!document.querySelector('.skill-tree-menu__search-preview')`)
              await evaluate(`document.querySelector('.tree-items__toolbar select').focus()`)
              await waitFor(`!document.querySelector('.skill-tree-menu__search-preview')`)
              await searchLibrary('no matching items')
              await waitFor(
                `document.querySelector('.tree-items__categories').textContent.includes('No tree items match')`
              )
              await searchLibrary('')
              assert.ok(
                await evaluate(`[...document.querySelectorAll('.tree-items__categories, .tree-items__children, .tree-items__detail .skill-tree-menu__content')]
                  .every(element => !['auto', 'scroll'].includes(getComputedStyle(element).overflowY))`)
              )
              await evaluate(
                `document.querySelector('.tree-items').closest('.ui-tabs-panel').scrollTop = 0`
              )
              const pagePoint = await evaluate(`(() => {
                const panel = document.querySelector('.tree-items').closest('.ui-tabs-panel').getBoundingClientRect();
                return {x: Math.round(panel.right - 16), y: Math.round(panel.top + panel.height / 2)};
              })()`)
              win.webContents.sendInputEvent({
                type: 'mouseWheel',
                ...pagePoint,
                deltaX: 0,
                deltaY: -180
              })
              await waitFor(
                `document.querySelector('.tree-items').closest('.ui-tabs-panel').scrollTop > 0`
              )
              await evaluate(`(() => {
                const panel = document.querySelector('.tree-items').closest('.ui-tabs-panel');
                panel.scrollTop = panel.scrollHeight;
              })()`)
              await waitFor(`(() => {
                const panel = document.querySelector('.tree-items').closest('.ui-tabs-panel');
                const filters = document.querySelector('.tree-items__sticky-filters');
                return panel.scrollTop > 0 &&
                  Math.abs(filters.getBoundingClientRect().top - panel.getBoundingClientRect().top) < 1;
              })()`)
              assert.ok(
                await evaluate(`document.querySelector('.tree-items__toolbar').getBoundingClientRect().top <
                  document.querySelector('.tree-items__sticky-filters').getBoundingClientRect().bottom`)
              )
              await evaluate(
                `[...document.querySelectorAll('.tutorial-option')].find(button => button.textContent.includes('Setup order')).click()`
              )
              await waitFor(
                `document.querySelector('.tree-items__modal .information-list')?.textContent.includes('Verify the connection')`
              )
              await clickNamed('.tree-items__modal', 'Close')
              await evaluate(
                `[...document.querySelectorAll('.tree-items__category')].find(category => category.querySelector('summary')?.textContent === 'Foundations').querySelector('button').click()`
              )
              await waitFor(`!!document.querySelector('.skill-tree-menu__form input')`)
              assert.ok(
                await evaluate(`!!document.querySelector('.tree-items__detail .skill-tree-menu__form') &&
                  !document.querySelector('.tree-items > .skill-tree-menu__form')`)
              )
              await evaluate(
                `(() => { const input = document.querySelector('.skill-tree-menu__form input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, 'Library category'); input.dispatchEvent(new Event('input', {bubbles:true})); })()`
              )
              await click('.skill-tree-menu__form button[type=submit]')
              await waitFor(
                `[...document.querySelectorAll('.tree-items__category > summary')].some(summary => summary.textContent === 'Library category')`
              )
              const nodeAction = async (label, action) => {
                await evaluate(`(() => {
                  const node = [...document.querySelectorAll('.tree-items__category')]
                    .find(category => category.querySelector('summary').textContent.trim() === ${JSON.stringify(label)});
                  [...node.querySelectorAll(':scope > .tree-items__category-body > .ui-inline-actions > button')]
                    .find(button => button.textContent.trim() === ${JSON.stringify(action)}).click();
                })()`)
              }
              const setNodeName = async (label) => {
                await evaluate(`(() => {
                  const input = document.querySelector('.tree-items__detail .skill-tree-menu__form input');
                  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(input, ${JSON.stringify(label)});
                  input.dispatchEvent(new Event('input', {bubbles:true}));
                })()`)
              }
              await nodeAction('Library category', 'Add Node')
              await waitFor(
                `!!document.querySelector('.tree-items__detail .skill-tree-menu__form input')`
              )
              await setNodeName('Temporary node')
              await click('.tree-items__detail .skill-tree-menu__form button[type=submit]')
              await nodeAction('Temporary node', 'Add content')
              await evaluate(`(() => {
                const field = document.querySelector('.tree-items__modal select');
                Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(field, 'information');
                field.dispatchEvent(new Event('change', {bubbles:true}));
              })()`)
              await waitFor(`!!document.querySelector('.tree-items__modal textarea')`)
              await evaluate(`(() => {
                const field = document.querySelector('.tree-items__modal textarea');
                Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(field, 'Library notes');
                field.dispatchEvent(new Event('input', {bubbles:true}));
              })()`)
              await clickNamed('.tree-items__modal', 'Save Information')
              await waitFor(
                `document.querySelector('.tree-items__modal .information-text')?.textContent === 'Library notes'`
              )
              await clickNamed('.tree-items__modal', 'Delete information')
              await clickNamed('[aria-label="Confirm information deletion"]', 'Delete information')
              await waitFor(
                `document.querySelector('.tree-items__modal')?.textContent.includes('No content yet.')`
              )
              await clickNamed('.tree-items__modal', 'Close')
              await nodeAction('Temporary node', 'Edit Node')
              await waitFor(
                `document.querySelector('.tree-items__detail .skill-tree-menu__form input')?.value === 'Temporary node'`
              )
              await setNodeName('Temporary renamed')
              await click('.tree-items__detail .skill-tree-menu__form button[type=submit]')
              await waitFor(
                `localStorage.getItem('tree-of-wisdom:nodes').includes('Temporary renamed')`
              )
              await nodeAction('Temporary renamed', 'Edit Node')
              await waitFor(
                `!!document.querySelector('.tree-items__detail .skill-tree-menu__form input')`
              )
              await click('.tree-items__detail button[aria-label="Delete Temporary renamed"]')
              await click('.tree-items__detail .skill-tree-menu__form button[type=submit]')
              await waitFor(`!localStorage.getItem('tree-of-wisdom:nodes').includes('Temporary renamed') &&
                !document.querySelector('.tree-items__detail')`)
              await evaluate(
                `[...document.querySelectorAll('[role=tab]')].find(tab => tab.textContent === 'Tree').click()`
              )
              await click('.skill-tree-menu__current-nodes summary')
              await evaluate(
                `[...document.querySelectorAll('[data-tree-node]')].find(button => button.textContent === 'Foundations').click()`
              )
              await waitFor(
                `[...document.querySelectorAll('[data-tree-node]')].some(button => button.textContent === 'Library category')`
              )
              if (process.argv.includes('--tree-only')) {
                console.log(
                  'Tree of Wisdom checks passed: artwork, canopy and branch layouts, navigation, search, zoom, pan, editing, drag sorting and modal dialogs.'
                )
                win.destroy()
                app.exit(0)
                return
              }
            }
            await click('.sidebar-toggle')
          }
          await click('.sidebar-home')
          await waitFor(`${paths}.length === 8`)
        }
        await evaluate(`${paths}[0].focus()`)
        await key('Right')
        await waitFor(`document.activeElement?.dataset.itemId === 'software'`)
        await key('Return')
        await waitFor(`document.querySelector('main h1')?.textContent === 'Useful Software'`)
        await click('.nav-button')
        await waitFor(`${paths}.length === 8`)
        await click('.sidebar-toggle')
        await waitFor(`document.querySelector('.sidebar').hidden`)
        await new Promise((resolve) => setTimeout(resolve, 250))
        const originals = await evaluate(`Array.from(${paths}, p => p.getAttribute('d'))`)
        const point = await evaluate(
          `(() => { const r=document.querySelector('.radial-menu').getBoundingClientRect(); return {x:Math.round(r.x+r.width/2),y:Math.round(r.y+30)} })()`
        )
        win.webContents.sendInputEvent({ type: 'mouseMove', ...point })
        await waitFor(`document.querySelector('.radial-menu').dataset.hoveredItemId === 'planner'`)
        await new Promise((resolve) => setTimeout(resolve, 160))
        assert.equal(await evaluate(`getComputedStyle(${paths}[0]).fill`), 'rgb(53, 53, 53)')
        assert.equal(await evaluate(`document.querySelectorAll('.radial-label-brush').length`), 1)
        assert.equal(
          await evaluate(`getComputedStyle(document.querySelector('.radial-label-brush')).opacity`),
          '0.1'
        )
        assert.equal(await evaluate(`getComputedStyle(${paths}[0]).stroke`), 'none')
        assert.equal(
          await evaluate(
            `Array.from(${paths}).every(path => getComputedStyle(path).stroke === 'none')`
          ),
          true
        )
        assert.deepEqual(
          await evaluate(`Array.from(${paths}, p => p.getAttribute('d'))`),
          originals
        )
        await waitFor(`document.querySelector('.radial-effects').dataset.ready === 'true'`)
        const brushState = await evaluate(`(() => {
          const canvas=document.querySelector('.radial-effects');
          const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
          let painted=0;
          for(let i=3;i<data.length;i+=4) if(data[i]>0) painted++;
          return {count:Number(canvas.dataset.brushCount),id:canvas.dataset.activeItemId,
            painted,pointerEvents:getComputedStyle(canvas).pointerEvents,url:canvas.toDataURL()};
        })()`)
        assert.ok([4, 5].includes(brushState.count))
        assert.equal(brushState.id, 'planner')
        assert.ok(
          Number(await evaluate(`document.querySelector('.radial-effects').dataset.strokeCount`)) >=
            25
        )
        assert.equal(brushState.pointerEvents, 'none')
        assert.ok(brushState.painted > 100)
        const layering = await evaluate(`(() => {
          const canvas=document.querySelector('.radial-effects');
          const svg=document.querySelector('.radial-background');
          const path=svg.querySelector('.radial-segment-path');
          const data=canvas.getContext('2d').getImageData(0,0,canvas.width,canvas.height).data;
          const scale=canvas.width/svg.clientWidth;
          let bleed=false;
          for(let y=0;y<canvas.height&&!bleed;y+=4) for(let x=0;x<canvas.width;x+=4) {
            if(data[(y*canvas.width+x)*4+3]>0 && !path.isPointInFill(new DOMPoint(x/scale,y/scale))) { bleed=true;break; }
          }
          return {bleed,behind:Number(getComputedStyle(canvas).zIndex)<Number(getComputedStyle(svg).zIndex)};
        })()`)
        assert.equal(layering.bleed, true)
        assert.equal(layering.behind, true)
        const hiddenPixels = await evaluate(`(() => {
          const c=document.querySelector('.radial-effects'),ctx=c.getContext('2d');
          const p=new Path2D(${paths}[0].getAttribute('d'));
          const data=ctx.getImageData(0,0,c.width,c.height).data;
          const ratio=c.width/document.querySelector('.radial-background').clientWidth;
          let hidden=0;
          ctx.save();ctx.resetTransform();
          for(let y=0;y<c.height;y+=4) for(let x=0;x<c.width;x+=4) {
            if(!data[(y*c.width+x)*4+3]) continue;
            const px=x/ratio,py=y/ratio;
            if([[0,0],[-3,0],[3,0],[0,-3],[0,3]].every(([dx,dy])=>
              ctx.isPointInPath(p,px+dx,py+dy))) hidden++;
          }
          ctx.restore();return hidden;
        })()`)
        assert.equal(hiddenPixels, 0, 'brush textures must contain no hidden segment interior')

        await new Promise((resolve) => setTimeout(resolve, 100))
        assert.equal(
          await evaluate(`document.querySelector('.radial-effects').toDataURL()`),
          brushState.url
        )
        await require('node:fs/promises').writeFile(
          path.join(require('node:os').tmpdir(), 'white-wash-brush-hover.png'),
          (await win.webContents.capturePage()).toPNG()
        )
        // Switching segments must discard the previous texture before the next paint.
        const switched = await evaluate(`new Promise(resolve => {
          ${paths}[1].dispatchEvent(new PointerEvent('pointerover', {bubbles:true}));
          requestAnimationFrame(() => {
            const c=document.querySelector('.radial-effects');
            resolve({id:c.dataset.activeItemId,url:c.toDataURL()});
          });
        })`)
        assert.notEqual(switched.id, 'planner')
        assert.notEqual(switched.url, brushState.url)
        await evaluate(`document.activeElement?.blur()`)
        win.webContents.sendInputEvent({ type: 'mouseMove', x: 10, y: 20 })
        await waitFor(`!document.querySelector('.radial-effects').dataset.activeItemId`)
        const clear = await evaluate(
          `(() => {const c=document.querySelector('.radial-effects');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.every(v=>v===0)})()`
        )
        assert.equal(clear, true)
        await waitFor(`document.querySelector('.radial-hub-effects')?.dataset.ready === 'true'`)
        assert.equal(
          await evaluate(`document.querySelector('.radial-hub-effects').dataset.strokeCount`),
          '14'
        )
        const hubSize = await evaluate(`(() => {
          const menu=document.querySelector('.radial-menu').getBoundingClientRect();
          return {actual:document.querySelector('.radial-hub').getBoundingClientRect().width,
            expected:Math.min(160, Math.min(menu.width,menu.height)*0.22)*2*0.7};
        })()`)
        assert.ok(Math.abs(hubSize.actual - hubSize.expected) < 1)
        await click('.dashboard-brush-toggle')
        await waitFor(`!document.querySelector('.radial-hub-effects')`)
        assert.equal(
          await evaluate(`document.querySelector('.dashboard-brush-toggle').ariaPressed`),
          'false'
        )
        win.webContents.sendInputEvent({ type: 'mouseMove', ...point })
        await waitFor(`document.querySelector('.radial-effects').dataset.ready === 'true'`)
        assert.equal(
          await evaluate(`document.querySelector('.radial-effects').dataset.activeItemId`),
          'planner'
        )
        await click('.dashboard-brush-toggle')
        await waitFor(`document.querySelector('.radial-hub-effects')?.dataset.ready === 'true'`)
        for (const [width, height] of [
          [900, 600],
          [1600, 600],
          [700, 1100],
          [1000, 1000]
        ]) {
          win.setContentSize(width, height)
          await new Promise((resolve) => setTimeout(resolve, 150))
          await waitFor(
            `document.querySelector('.radial-background').getAttribute('width') === String(document.querySelector('main').clientWidth)`
          )
          assert.equal(await evaluate(`${paths}.length`), 8)
        }
        win.setContentSize(1200, 800)
        await waitFor(
          `document.querySelector('.radial-background').getAttribute('width') === String(document.querySelector('main').clientWidth)`
        )
        await new Promise((resolve) => setTimeout(resolve, 250))
        await require('node:fs/promises').writeFile(
          path.join(require('node:os').tmpdir(), 'white-wash-radial.png'),
          (await win.webContents.capturePage()).toPNG()
        )
        await win.loadURL(process.argv[2] + '?radial-playground')
        await waitFor(`document.querySelector('.radial-playground') && ${paths}.length === 3`)
        const control = (text) =>
          evaluate(
            `Array.from(document.querySelectorAll('.radial-playground-controls button')).find(b=>b.textContent===${JSON.stringify(text)}).click()`
          )
        for (let count = 4; count <= 12; count++) {
          await control('Add')
          await waitFor(`${paths}.length === ${count}`)
        }
        await control('Reorder')
        await waitFor(`${paths}[0].dataset.itemId === '2'`)
        await click('.radial-playground-controls input')
        await waitFor(`${paths}[0].getAttribute('aria-disabled') === 'true'`)
        await evaluate(`${paths}[1].focus()`)
        await key('Home')
        assert.equal(await evaluate('document.activeElement.dataset.itemId'), '3')
        await evaluate(`document.querySelectorAll('.radial-playground-controls input')[1].click()`)
        await waitFor(`${paths}.length === 11`)
        await control('Reset')
        await waitFor(`${paths}.length === 3 && ${paths}[0].dataset.itemId === '1'`)
        await control('Add')
        await waitFor(`${paths}.length === 4`)
        await control('Remove')
        await waitFor(`${paths}.length === 3`)
        console.log(
          'Electron checks passed: navigation, keyboard, hover, resize, registration, reorder, disabled/hidden items, reset.'
        )
        win.destroy()
        app.exit(0)
      } catch (error) {
        console.error(error)
        win.destroy()
        app.exit(1)
      }
    })
    .catch((error) => {
      console.error(error)
      app.exit(1)
    })
}
