import { cp, mkdir, readFile, rename, writeFile, lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { defaultMediaFolder, object } from '../shared/office'

const schema = 1
const marker = 'profile-version.json'
export const backupDirectory = (root: string): string => join(root, 'update-backups')

async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return undefined
  }
}

async function atomicJson(path: string, value: unknown): Promise<void> {
  const temp = path + '.' + randomUUID() + '.tmp'
  await writeFile(temp, JSON.stringify(value, null, 2), { flag: 'wx', flush: true })
  await rename(temp, path)
}

// Before opening Chromium, copy the closed database. While running, capture a
// logical snapshot instead of copying live LevelDB files across compactions.
export async function backupProfile(
  root: string,
  version: string,
  storage?: Record<string, string>
): Promise<string> {
  const id = new Date().toISOString().replaceAll(':', '-') + '-' + randomUUID()
  const destination = join(backupDirectory(root), id)
  const staging = destination + '.partial'
  await mkdir(staging, { recursive: true })
  const files = [
    marker,
    'Local State',
    'office-settings.json',
    'route-planner-records.json',
    'white-wash-data',
    'images',
    'videos'
  ]
  if (!storage) files.push('Local Storage')
  for (const name of files) {
    const source = join(root, name)
    try {
      await lstat(source)
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') continue
      throw e
    }
    await cp(source, join(staging, name), {
      recursive: true,
      filter: async (path) => {
        if ((await lstat(path)).isSymbolicLink())
          throw Error('Cannot back up linked profile files.')
        return true
      }
    })
  }
  if (storage) await atomicJson(join(staging, 'local-storage.json'), storage)
  await atomicJson(join(staging, 'backup.json'), {
    version,
    kind: storage ? 'before-install' : 'before-start'
  })
  await rename(staging, destination)
  return destination
}

export async function prepareProfile(root: string, version: string): Promise<void> {
  const path = join(root, marker)
  const previous = await readJson(path)
  if (
    previous !== undefined &&
    (!object(previous) || previous.schema !== schema || typeof previous.version !== 'string')
  )
    throw Error(
      'Unsupported or damaged profile version. Use a compatible release or restore a backup.'
    )
  if (object(previous) && previous.version === version) return
  await backupProfile(root, version)
  // Unversioned 1.0.x profiles. Keep all existing settings including the
  // encrypted token. Each step must be safe to repeat after a power loss.
  if (previous === undefined) {
    const settingsPath = join(root, 'office-settings.json')
    const saved = await readJson(settingsPath)
    if (saved !== undefined) {
      if (!object(saved) || !['office', 'standalone'].includes(String(saved.mode)))
        throw Error('Invalid office settings.')
      if (saved.mediaFolder === undefined)
        await atomicJson(settingsPath, { ...saved, mediaFolder: defaultMediaFolder })
    }
  }
  await atomicJson(path, { schema, version })
}
