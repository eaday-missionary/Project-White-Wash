import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  protocol,
  shell,
  type IpcMainInvokeEvent
} from 'electron'
import { spawn } from 'node:child_process'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import { extname } from 'node:path'
import { Readable } from 'node:stream'
import { officeSettings } from './officeBridge'
import { imageExtensions } from '../shared/imageFiles'
import type { MediaEntry, MediaLocation } from '../shared/mediaRepository'
import {
  copyRepositoryFile,
  createRepositoryFolder,
  listRepository,
  repositoryPath,
  resolveRepositoryRoot,
  repositoryCollections,
  repositoryEntryPath,
  renameRepositoryEntry,
  markCollectionDeleted
} from './mediaRepositoryFiles'

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'repository-media',
    privileges: {
      standard: true,
      secure: true,
      stream: true,
      supportFetchAPI: true
    }
  }
])

export function registerMediaRepository(): void {
  const root = (): string =>
    resolveRepositoryRoot(
      officeSettings().mediaFolder,
      app.getPath('home'),
      process.env.OneDriveCommercial
    )
  const check = (event: IpcMainInvokeEvent): BrowserWindow => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || event.senderFrame !== window.webContents.mainFrame)
      throw Error('Repository access is unavailable here.')
    return window
  }
  ipcMain.handle('repository:list', async (event, location: MediaLocation) => {
    check(event)
    return listRepository(root(), location)
  })
  ipcMain.handle('repository:collections', async (event) => {
    check(event)
    return repositoryCollections(root())
  })
  ipcMain.handle('repository:open', async (event, location: MediaLocation, name: string) => {
    check(event)
    if (location?.kind !== 'files') throw Error('Only the Files collection opens externally.')
    const target = await repositoryPath(root(), location, name)
    if (!(await stat(target)).isFile()) throw Error('Choose a file to open.')
    const error = await shell.openPath(target)
    if (error) throw Error(error)
  })
  ipcMain.handle(
    'repository:rename',
    async (event, location: MediaLocation, entry: MediaEntry | undefined, name: string) => {
      check(event)
      await renameRepositoryEntry(root(), location, entry, name)
    }
  )
  ipcMain.handle(
    'repository:delete',
    async (event, location: MediaLocation, entry?: MediaEntry) => {
      const window = check(event)
      const target = await repositoryEntryPath(root(), location, entry)
      const result = await dialog.showMessageBox(window, {
        type: 'warning',
        buttons: ['Cancel', 'Delete'],
        defaultId: 0,
        cancelId: 0,
        message: `Delete ${entry?.name || location.folders.at(-1) || location.kind}?`,
        detail:
          'This moves the item and its contents to the Recycle Bin. OneDrive will sync the deletion to other users.'
      })
      if (result.response !== 1) return false
      await shell.trashItem(target)
      if (!entry && !location.folders.length) await markCollectionDeleted(root(), location.kind)
      return true
    }
  )
  ipcMain.handle(
    'repository:reveal',
    async (event, location: MediaLocation, entry?: MediaEntry) => {
      check(event)
      const target = await repositoryEntryPath(root(), location, entry)
      if (process.platform === 'win32')
        await new Promise<void>((resolve, reject) => {
          const explorer = spawn('explorer.exe', ['/n,', '/select,', target], { detached: true })
          explorer.once('error', reject)
          explorer.once('spawn', () => {
            explorer.unref()
            resolve()
          })
        })
      else shell.showItemInFolder(target)
    }
  )
  ipcMain.handle(
    'repository:create-folder',
    async (event, location: MediaLocation, name: string) => {
      check(event)
      await createRepositoryFolder(root(), location, name)
    }
  )
  ipcMain.handle('repository:import', async (event, location: MediaLocation) => {
    const window = check(event)
    await repositoryPath(root(), location)
    const result = await dialog.showOpenDialog(window, {
      properties: ['openFile', 'multiSelections'],
      filters: [
        {
          name:
            location.kind === 'images' ? 'Images' : location.kind === 'files' ? 'Files' : 'Videos',
          extensions:
            location.kind === 'files'
              ? ['*']
              : location.kind === 'images'
                ? imageExtensions
                : ['mp4', 'webm', 'mov', 'm4v', 'ogv']
        }
      ]
    })
    if (result.canceled) return 0
    let count = 0
    for (const source of result.filePaths) {
      try {
        await copyRepositoryFile(root(), location, source)
        count++
      } catch (error) {
        throw Error(`${count} file(s) imported before an error: ${(error as Error).message}`, {
          cause: error
        })
      }
    }
    return count
  })
  protocol.handle('repository-media', async (request) => {
    try {
      const url = new URL(request.url)
      if (url.host !== 'local') return new Response(null, { status: 400 })
      const [kind, ...parts] = url.pathname.slice(1).split('/').map(decodeURIComponent)
      if (kind !== 'images' && kind !== 'videos') return new Response(null, { status: 400 })
      const name = parts.pop()
      if (!name) return new Response(null, { status: 400 })
      const path = await repositoryPath(root(), { kind, folders: parts } as MediaLocation, name)
      const { size } = await stat(path)
      const extension = extname(name).toLowerCase()
      const mime =
        {
          '.png': 'image/png',
          '.jpg': 'image/jpeg',
          '.jpeg': 'image/jpeg',
          '.gif': 'image/gif',
          '.webp': 'image/webp',
          '.bmp': 'image/bmp',
          '.avif': 'image/avif',
          '.mp4': 'video/mp4',
          '.m4v': 'video/mp4',
          '.webm': 'video/webm',
          '.mov': 'video/quicktime',
          '.ogv': 'video/ogg'
        }[extension] || 'application/octet-stream'
      const headers = new Headers({
        'Content-Type': mime,
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store'
      })
      let start = 0
      let end = size - 1
      const range = request.headers.get('Range')
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (!match || (!match[1] && !match[2])) start = size
        else {
          start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
          end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
        }
        if (start > end || start >= size) {
          headers.set('Content-Range', `bytes */${size}`)
          return new Response(null, { status: 416, headers })
        }
        headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
      }
      headers.set('Content-Length', String(Math.max(0, end - start + 1)))
      return new Response(
        request.method === 'HEAD' || !size
          ? null
          : (Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream),
        { status: range ? 206 : 200, headers }
      )
    } catch {
      return new Response(null, { status: 404 })
    }
  })
}
