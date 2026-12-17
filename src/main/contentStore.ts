import {
  app,
  BrowserWindow,
  dialog,
  ipcMain,
  net,
  protocol,
  type IpcMainInvokeEvent
} from 'electron'

import { randomUUID } from 'node:crypto'
import { constants } from 'node:fs'
import {
  defaultMediaFolder,
  validFile,
  validFiles,
  validBlocks,
  type FileAttachment
} from '../shared/office'
import {
  copyFile,
  access,
  mkdir,
  readFile,
  realpath,
  rename,
  stat,
  writeFile
} from 'node:fs/promises'
import { createReadStream } from 'node:fs'
import { importMediaFile } from './mediaFiles'
import { Readable } from 'node:stream'
import { pathToFileURL } from 'node:url'

import { officeSettings } from './officeBridge'
import { basename, dirname, extname, join, relative, resolve, isAbsolute } from 'node:path'
import { imageExtensions, isImageFilename } from '../shared/imageFiles'
import { isImageReference, isVideoFilename, isVideoReference } from '../shared/mediaFiles'
import { getMediaRoot, getMediaDirectory, getImportDirectory } from './mediaStorage'
const isWebsite = (value: string): boolean => {
  try {
    return ['http:', 'https:'].includes(new URL(value).protocol)
  } catch {
    return false
  }
}

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app-video',
    privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true }
  },
  {
    scheme: 'app-image',
    privileges: { standard: true, secure: true, supportFetchAPI: true }
  }
])

function getImageDirectory(): Promise<string> {
  return getMediaDirectory('images')
}

async function containedMediaPath(directory: string, filename = ''): Promise<string> {
  const target = join(directory, filename)
  const root = await realpath(getMediaRoot())
  const resolved = await realpath(target)
  const rel = relative(root, resolved)
  if (isAbsolute(rel) || rel.startsWith('..') || resolve(root, rel) !== resolved)
    throw Error('Media must stay inside the shared folder.')
  return target
}

function getVideoDirectory(): Promise<string> {
  return getMediaDirectory('videos')
}

function isList(value: unknown, validate: (item: string) => boolean): boolean {
  return (
    value === undefined ||
    (Array.isArray(value) &&
      value.length <= 10 &&
      value.every((item) => typeof item === 'string' && validate(item)))
  )
}

function getContentPath(): string {
  return join(app.getPath('userData'), 'white-wash-data', 'content.json')
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isTutorial(value: unknown): boolean {
  if (!isObject(value)) return false

  return (
    typeof value.id === 'string' &&
    typeof value.title === 'string' &&
    typeof value.category === 'string' &&
    typeof value.summary === 'string' &&
    typeof value.estimatedMinutes === 'number' &&
    Number.isFinite(value.estimatedMinutes) &&
    value.estimatedMinutes >= 0 &&
    Array.isArray(value.steps) &&
    value.steps.every(
      (step: unknown) =>
        isObject(step) &&
        typeof step.title === 'string' &&
        typeof step.body === 'string' &&
        validFiles(step.files) &&
        (step.blocks === undefined || validBlocks(step.blocks)) &&
        isList(step.videoFiles, isVideoReference) &&
        isList(step.imageFiles, isImageReference) &&
        isList(step.links, isWebsite)
    ) &&
    validFiles(value.files) &&
    isList(value.imageFiles, isImageReference) &&
    (value.videoFile === undefined ||
      (typeof value.videoFile === 'string' && isVideoReference(value.videoFile)))
  )
}

function isSoftware(value: unknown): boolean {
  if (!isObject(value)) return false

  return (
    typeof value.id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.category === 'string' &&
    typeof value.description === 'string' &&
    typeof value.url === 'string' &&
    isWebsite(value.url) &&
    isList(value.links, isWebsite)
  )
}

function isValidContent(value: unknown): boolean {
  if (!isObject(value)) return false

  return (
    Array.isArray(value.tutorials) &&
    value.tutorials.every(isTutorial) &&
    Array.isArray(value.software) &&
    value.software.every(isSoftware)
  )
}

function checkSender(event: IpcMainInvokeEvent): void {
  const requestWindow = BrowserWindow.fromWebContents(event.sender)

  if (!requestWindow || event.senderFrame !== requestWindow.webContents.mainFrame) {
    throw new Error('Content access is not available here.')
  }
}

export function registerContentHandlers(): void {
  let mediaImportQueue = Promise.resolve()
  function importMedia(
    source: string,
    directory: string,
    validate: (filename: string) => boolean
  ): Promise<string> {
    const result = mediaImportQueue.then(async () => {
      await mkdir(directory, { recursive: true })
      await containedMediaPath(directory)
      return importMediaFile(source, directory, validate)
    })
    mediaImportQueue = result.then(
      () => {},
      () => {}
    )
    return result
  }
  protocol.handle('app-image', async (request) => {
    const url = new URL(request.url)
    try {
      const filename = decodeURIComponent(url.pathname.slice(1))
      if (url.host !== 'local' || !isImageReference(filename))
        return new Response(null, { status: 400 })
      return await net.fetch(
        pathToFileURL(await containedMediaPath(await getImageDirectory(), filename)).href
      )
    } catch {
      return new Response(null, { status: 404 })
    }
  })

  protocol.handle('app-video', async (request) => {
    let filename: string
    try {
      const url = new URL(request.url)
      filename = decodeURIComponent(url.pathname.slice(1))
      if (url.host !== 'local' || !isVideoReference(filename))
        return new Response(null, { status: 400 })
    } catch {
      return new Response(null, { status: 400 })
    }
    let filePath: string
    try {
      filePath = await containedMediaPath(await getVideoDirectory(), filename)
    } catch {
      return new Response(null, { status: 404 })
    }
    try {
      const { size } = await stat(filePath)
      const headers = new Headers({
        'Accept-Ranges': 'bytes',
        'Cache-Control': 'no-store',
        'Content-Type':
          { '.webm': 'video/webm', '.mov': 'video/quicktime', '.ogv': 'video/ogg' }[
            extname(filename).toLowerCase()
          ] ?? 'video/mp4'
      })
      let start = 0
      let end = size - 1
      const range = request.headers.get('Range')
      if (range) {
        const match = /^bytes=(\d*)-(\d*)$/.exec(range)
        if (match && (match[1] || match[2])) {
          start = match[1] ? Number(match[1]) : Math.max(0, size - Number(match[2]))
          end = match[1] && match[2] ? Math.min(Number(match[2]), size - 1) : size - 1
        } else start = size
        if (start > end || start >= size) {
          headers.set('Content-Range', `bytes */${size}`)
          return new Response(null, { status: 416, headers })
        }
        headers.set('Content-Range', `bytes ${start}-${end}/${size}`)
      }
      headers.set('Content-Length', String(Math.max(0, end - start + 1)))
      const body =
        request.method === 'HEAD' || !size
          ? null
          : (Readable.toWeb(createReadStream(filePath, { start, end })) as ReadableStream)
      return new Response(body, { status: range ? 206 : 200, headers })
    } catch {
      return new Response(null, { status: 404 })
    }
  })

  // Documents use the same shared Files directory across standalone and office installations.
  const filesDirectory = join(process.env.WHITE_WASH_MEDIA_ROOT || defaultMediaFolder, 'Files')
  async function attachmentDirectory(name: string): Promise<string> {
    if (isImageFilename(name)) return getImportDirectory('images')
    if (isVideoFilename(name)) return getImportDirectory('videos')
    return filesDirectory
  }
  ipcMain.handle('content:import-file', async (event): Promise<FileAttachment | null> => {
    checkSender(event)
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
      properties: ['openFile']
    })
    const source = result.filePaths[0]
    if (result.canceled || !source) return null
    const name = basename(source)
    const ext = extname(name)
    const stored = randomUUID() + (/^\.[a-z0-9]{1,24}$/i.test(ext) ? ext : '')
    const file = { name, stored }
    if (!validFile(file)) throw Error('Invalid attachment name.')
    const directory = await attachmentDirectory(name)
    await mkdir(directory, { recursive: true })
    await copyFile(source, join(directory, stored), constants.COPYFILE_EXCL)
    return file
  })

  ipcMain.handle('content:download-file', async (event, file: unknown) => {
    checkSender(event)
    if (!validFile(file)) throw Error('Invalid attachment.')
    const directory = await attachmentDirectory(file.name)
    const source = await realpath(join(directory, file.stored))
    if (dirname(source) !== (await realpath(directory))) throw Error('Invalid attachment path.')
    const result = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender)!, {
      defaultPath: file.name
    })
    if (!result.canceled && result.filePath) await copyFile(source, result.filePath)
  })

  ipcMain.handle('content:import-video', async (event) => {
    checkSender(event)
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
      properties: ['openFile'],
      filters: [{ name: 'Videos', extensions: ['mp4', 'webm', 'mov', 'm4v', 'ogv'] }]
    })
    if (result.canceled || !result.filePaths[0]) return null
    const source = result.filePaths[0]
    const filename = basename(source)
    if (!isVideoFilename(filename)) throw new Error('Choose a supported video file.')
    return `App-content/${await importMedia(source, await getImportDirectory('videos'), isVideoFilename)}`
  })

  ipcMain.handle('content:import-image', async (event) => {
    checkSender(event)
    const result = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender)!, {
      properties: ['openFile'],
      filters: [{ name: 'Images', extensions: imageExtensions }]
    })
    const source = result.filePaths[0]
    if (result.canceled || !source) return null
    const filename = basename(source)
    if (!isImageFilename(filename)) throw new Error('Choose a supported image file.')
    return `App-content/${await importMedia(source, await getImportDirectory('images'), isImageFilename)}`
  })

  ipcMain.handle('content:media-check', async (event, kind: string, filename: string) => {
    checkSender(event)
    if (
      !(kind === 'image'
        ? isImageReference(filename)
        : kind === 'video' && isVideoReference(filename))
    )
      throw Error('Invalid media reference.')
    try {
      const path = await containedMediaPath(
        await getMediaDirectory(kind === 'image' ? 'images' : 'videos'),
        filename
      )
      const handle = await import('node:fs/promises').then((fs) => fs.open(path, 'r'))
      try {
        await handle.read(Buffer.alloc(1), 0, 1, 0)
      } finally {
        await handle.close()
      }
      return 'ready'
    } catch (e) {
      return (e as NodeJS.ErrnoException).code === 'ENOENT' ? 'missing' : 'pending'
    }
  })

  ipcMain.handle('content:migrate-media', async (event, data: unknown) => {
    checkSender(event)
    if (officeSettings().mode !== 'office') throw Error('Configure office mode first.')
    async function visit(v: unknown): Promise<unknown> {
      if (Array.isArray(v)) return Promise.all(v.map(visit))
      if (!isObject(v)) return v
      const result = { ...v }
      for (const [key, value] of Object.entries(v)) {
        if (['videoFile', 'videoFiles', 'imageFiles'].includes(key) && value !== undefined) {
          const image = key === 'imageFiles'
          const oldDirectory = app.isPackaged
            ? join(app.getPath('userData'), image ? 'images' : 'videos')
            : join(app.getAppPath(), 'src/renderer/public', image ? 'images' : 'videos')
          const convert = async (name: string): Promise<string> => {
            if (
              typeof name === 'string' &&
              name.startsWith('App-content/') &&
              (image ? isImageReference(name) : isVideoReference(name))
            )
              return name
            if (!(image ? isImageFilename(name) : isVideoFilename(name)))
              throw Error('Invalid legacy media name.')
            const shared = await getMediaDirectory(image ? 'images' : 'videos')
            try {
              await containedMediaPath(shared, name)
              return name
            } catch (error) {
              if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
            }
            let source = join(oldDirectory, name)
            try {
              await access(source)
            } catch {
              if (app.isPackaged)
                source = join(__dirname, '../renderer', image ? 'images' : 'videos', name)
            }
            return `App-content/${await importMedia(
              source,
              await getImportDirectory(image ? 'images' : 'videos'),
              image ? isImageFilename : isVideoFilename
            )}`
          }
          result[key] = Array.isArray(value)
            ? await Promise.all(value.map(convert))
            : await convert(value as string)
        } else result[key] = await visit(value)
      }
      return result
    }
    return visit(data)
  })

  ipcMain.handle('content:load', async (event) => {
    checkSender(event)

    try {
      const fileText = await readFile(getContentPath(), 'utf8')

      const content: unknown = JSON.parse(fileText)

      if (!isValidContent(content)) {
        throw new Error('Saved content has an invalid format.')
      }

      return content
    } catch (error) {
      if (
        error !== null &&
        typeof error === 'object' &&
        'code' in error &&
        error.code === 'ENOENT'
      ) {
        return null
      }

      throw error
    }
  })

  ipcMain.handle('content:save', async (event, content: unknown): Promise<void> => {
    checkSender(event)

    if (!isValidContent(content)) {
      throw new Error('Cannot save invalid content.')
    }

    const filePath = getContentPath()
    const temporaryPath = `${filePath}.tmp`

    await mkdir(dirname(filePath), {
      recursive: true
    })

    await writeFile(temporaryPath, JSON.stringify(content, null, 2), 'utf8')

    await rename(temporaryPath, filePath)
  })
}
