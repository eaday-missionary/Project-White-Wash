import { app, BrowserWindow, dialog, ipcMain, safeStorage } from 'electron'
import { readFile, writeFile, mkdir, rename } from 'node:fs/promises'
import { join } from 'node:path'
import { officeRequest, watchOffice } from './officeNetwork'
import { defaultMediaFolder, type OfficeSettings } from '../shared/office'

let settings: OfficeSettings = {
  mode: 'standalone',
  address: '',
  token: '',
  mediaFolder: defaultMediaFolder
}
export const officeSettings = (): OfficeSettings => settings
const path = (): string => join(app.getPath('userData'), 'office-settings.json')
export async function registerOfficeBridge(): Promise<void> {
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
    if (settings.mode !== 'office' || !['/snapshot', '/commit'].includes(route))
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
