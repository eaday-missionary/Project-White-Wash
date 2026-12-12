import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { officeRequest, watchOffice } from './officeNetwork'
import { defaultMediaFolder, type OfficeSettings } from '../shared/office'
import { AsamaruTransport, TransportError } from '../server/transport'
import { parseRouteCache } from '../shared/routeFile'

let settings: OfficeSettings = {
  mode: 'standalone',
  address: '',
  token: '',
  mediaFolder: defaultMediaFolder
}
export const officeSettings = (): OfficeSettings => settings
const path = (): string => join(app.getPath('userData'), 'office-settings.json')
export async function registerOfficeBridge(): Promise<void> {
  // One provider per desktop process: all windows share the local cache and queue.
  const localTransport = new AsamaruTransport(join(app.getPath('userData'), 'transport-cache'))
  try {
    const saved = JSON.parse(await readFile(path(), 'utf8'))
    settings = {
      ...saved,
      token: saved.token ? safeStorage.decryptString(Buffer.from(saved.token, 'base64')) : ''
    }
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'ENOENT')
      throw Error(
        'Cannot read office settings. Restore or review office-settings.json in app data.',
        { cause: e }
      )
  }
  let stopEvents = (): void => {}
  function watch(): void {
    stopEvents()
    if (settings.mode !== 'office') return
    stopEvents = watchOffice(settings.address, settings.token, () => {
      for (const w of BrowserWindow.getAllWindows()) w.webContents.send('office:changed')
    })
  }

  const check = (event: Electron.IpcMainInvokeEvent): void => {
    const w = BrowserWindow.fromWebContents(event.sender)
    if (!w || event.senderFrame !== w.webContents.mainFrame)
      throw Error('Office access is unavailable here.')
  }
  ipcMain.handle('office:settings', (event) => {
    check(event)
    return { ...settings, token: settings.token ? '********' : '' }
  })
  const routeCachePath = join(app.getPath('userData'), 'route-planner-records.json')
  let savingRoutes = Promise.resolve()
  ipcMain.handle('office:route-cache', async (event, action: string, input?: unknown) => {
    check(event)
    if (action === 'load') {
      await savingRoutes
      try {
        return parseRouteCache(JSON.parse(await readFile(routeCachePath, 'utf8')))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
        throw error
      }
    }
    if (action !== 'save') throw Error('Unknown Route Planner storage action.')
    const cache = parseRouteCache(input)
    const next = savingRoutes.then(async () => {
      await mkdir(app.getPath('userData'), { recursive: true })
      await writeFile(routeCachePath + '.tmp', JSON.stringify(cache, null, 2))
      await rename(routeCachePath + '.tmp', routeCachePath)
    })
    savingRoutes = next.catch(() => {})
    await next
    return null
  })
  ipcMain.handle('office:configure', async (event, next: OfficeSettings) => {
    check(event)
    if (
      !next ||
      !['office', 'standalone'].includes(next.mode) ||
      typeof next.mediaFolder !== 'string' ||
      typeof next.address !== 'string' ||
      typeof next.token !== 'string'
    )
      throw Error('Invalid settings.')
    if (next.mode === 'office') {
      const url = new URL(next.address)
      if (
        url.protocol !== 'https:' ||
        url.username ||
        url.password ||
        url.pathname !== '/' ||
        url.search ||
        url.hash ||
        !next.mediaFolder
      )
        throw Error('Use an HTTPS office address and select your shared media folder.')
    }
    const token = next.token === '********' ? settings.token : next.token
    if (token && !safeStorage.isEncryptionAvailable())
      throw Error('Windows credential encryption is unavailable.')
    await mkdir(app.getPath('userData'), { recursive: true })
    await writeFile(
      path() + '.tmp',
      JSON.stringify({
        ...next,
        token: token ? safeStorage.encryptString(token).toString('base64') : ''
      })
    )
    await rename(path() + '.tmp', path())
    settings = { ...next, token }
    watch()
  })
  ipcMain.handle('office:folder', async (event) => {
    check(event)
    return (await dialog.showOpenDialog({ properties: ['openDirectory'] })).filePaths[0] ?? null
  })
  ipcMain.handle('office:request', async (event, route: string, body?: unknown) => {
    check(event)
    if (
      settings.mode === 'standalone' &&
      ['/transport/status', '/transport/stations', '/transport/search'].includes(route)
    ) {
      try {
        if (route === '/transport/status') return { status: 200, body: localTransport.status() }
        if (
          !body ||
          typeof body !== 'object' ||
          Array.isArray(body) ||
          Buffer.byteLength(JSON.stringify(body)) > 4096
        )
          return { status: 400, body: { message: 'Invalid schedule request.' } }
        const input = body as Record<string, unknown>
        return {
          status: 200,
          body:
            route === '/transport/stations'
              ? { stations: await localTransport.stations(input.provider, input.refresh === true) }
              : await localTransport.search(input)
        }
      } catch (error) {
        return {
          status: error instanceof TransportError ? error.status : 502,
          body: {
            message:
              error instanceof TransportError
                ? error.message
                : 'The schedule search could not be completed.'
          }
        }
      }
    }
    if (
      settings.mode !== 'office' ||
      ![
        '/snapshot',
        '/commit',
        '/transport/status',
        '/transport/stations',
        '/transport/search'
      ].includes(route)
    )
      throw Error('Office connection is not configured.')
    return officeRequest(settings.address, settings.token, route, body)
  })
  ipcMain.handle('office:export', async (event, data: unknown) => {
    check(event)
    const result = await dialog.showSaveDialog({
      title: 'Back up or export this computer for review',
      defaultPath: 'white-wash-export.json',
      filters: [{ name: 'JSON', extensions: ['json'] }]
    })
    if (result.canceled || !result.filePath) return false
    await writeFile(result.filePath, JSON.stringify(data, null, 2))
    return true
  })
  watch()
}
