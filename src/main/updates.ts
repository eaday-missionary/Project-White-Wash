import { app, BrowserWindow, ipcMain, shell } from 'electron'
import { pathToFileURL } from 'node:url'
import { join } from 'node:path'
import { autoUpdater } from 'electron-updater'
import { backupDirectory, backupProfile } from './profile'
import type { UpdateState } from '../shared/updates'

export function registerUpdates(): void {
  const enabled = app.isPackaged && process.platform === 'win32'
  const current = app.getVersion()
  const root = app.getPath('userData')
  let state: UpdateState = { current, phase: enabled ? 'idle' : 'disabled' }
  const publish = (next: UpdateState): void => {
    state = next
    for (const win of BrowserWindow.getAllWindows()) win.webContents.send('updates:state', state)
  }
  function fail(): void {
    if (state.phase === 'installing')
      publish({
        ...state,
        phase: 'ready',
        error:
          'Could not back up your data or start the installer. Check free space and folder permissions, then retry.'
      })
    else
      publish({
        current,
        phase: 'error',
        error: 'Could not reach or verify the release. Check your connection and try again.'
      })
  }
  async function check(): Promise<void> {
    if (!['idle', 'error', 'current', 'available'].includes(state.phase)) return
    publish({ current, phase: 'checking' })
    try {
      const result = await autoUpdater.checkForUpdates()
      if (!result) return fail()
      if (!result.isUpdateAvailable) return publish({ current, phase: 'current' })
      const { version, releaseNotes } = result.updateInfo
      const notes =
        typeof releaseNotes === 'string'
          ? releaseNotes
          : releaseNotes?.map((n) => n.note).join('\n')
      publish({
        current,
        phase: 'available',
        version,
        notes: notes?.replace(/<[^>]*>/g, ' ').trim()
      })
    } catch {
      fail()
    }
  }
  if (enabled) {
    autoUpdater.disableWebInstaller = true
    autoUpdater.autoDownload = false
    autoUpdater.autoInstallOnAppQuit = false
    autoUpdater.allowPrerelease = false
    autoUpdater.allowDowngrade = false
    autoUpdater.on('error', () => {
      if (state.phase === 'installing') fail()
    })
    autoUpdater.on('download-progress', ({ percent }) => {
      if (state.phase === 'downloading') publish({ ...state, percent: Math.round(percent) })
    })
    setTimeout(() => void check(), 5000)
    setInterval(() => void check(), 6 * 60 * 60 * 1000).unref()
  }
  const renderer = pathToFileURL(join(__dirname, '../renderer/index.html')).href
  ipcMain.handle(
    'updates:action',
    async (event, action: string, storage?: Record<string, string>) => {
      if (
        !BrowserWindow.fromWebContents(event.sender) ||
        event.senderFrame !== event.sender.mainFrame ||
        (app.isPackaged && event.senderFrame.url !== renderer)
      )
        throw Error('Invalid update request.')
      if (action === 'state') return state
      if (!enabled) return
      if (action === 'backups') {
        const error = await shell.openPath(backupDirectory(root))
        if (error) throw Error(error)
        return
      }
      if (action === 'check') return check()
      if (action === 'download' && state.phase === 'available') {
        publish({ ...state, phase: 'downloading', percent: 0 })
        try {
          const files = await autoUpdater.downloadUpdate()
          if (!files.length) return fail()
          publish({ ...state, phase: 'ready', percent: 100 })
        } catch {
          fail()
        }
        return
      }
      if (action === 'install' && state.phase === 'ready' && storage) {
        const win = BrowserWindow.fromWebContents(event.sender)
        if (!win) return
        const preventClose = (e: Electron.Event): void => e.preventDefault()
        win.on('close', preventClose)
        publish({ ...state, phase: 'installing', error: undefined })
        try {
          event.sender.session.flushStorageData()
          await backupProfile(root, current, storage)
          if (event.sender.isDestroyed()) return fail()
          autoUpdater.quitAndInstall(false, true)
        } catch {
          fail()
        } finally {
          win.removeListener('close', preventClose)
        }
      }
    }
  )
}
