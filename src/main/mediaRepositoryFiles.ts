import { constants } from 'node:fs'
import {
  access,
  copyFile,
  mkdir,
  readdir,
  realpath,
  readFile,
  writeFile,
  rename
} from 'node:fs/promises'
import { basename, extname, isAbsolute, join, relative } from 'node:path'
import { isImageFilename } from '../shared/imageFiles'
import type { MediaEntry, MediaLocation } from '../shared/mediaRepository'
import { defaultMediaFolder } from '../shared/office'

export async function repositoryCollections(
  root: string
): Promise<Record<MediaLocation['kind'], string | null>> {
  try {
    return {
      files: 'Files',
      ...JSON.parse(await readFile(join(root, '.repository-collections.json'), 'utf8'))
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
    return { images: 'images', videos: 'videos', files: 'Files' }
  }
}

export async function repositoryEntryPath(
  root: string,
  location: MediaLocation,
  entry?: MediaEntry
): Promise<string> {
  if (!entry) return repositoryPath(root, location)
  if (!validFolderName(entry.name) || !['file', 'folder'].includes(entry.type))
    throw Error('Invalid item.')
  return entry.type === 'folder'
    ? repositoryPath(root, { ...location, folders: [...location.folders, entry.name] })
    : repositoryPath(root, location, entry.name)
}

export async function renameRepositoryEntry(
  root: string,
  location: MediaLocation,
  entry: MediaEntry | undefined,
  name: string
): Promise<void> {
  if (!validFolderName(name) || (entry?.type === 'file' && !validMediaFile(location.kind, name)))
    throw Error('Use a valid name and keep a file type supported by this collection.')
  const source = await repositoryEntryPath(root, location, entry)
  const target = join(source, '..', name)
  if (source === target) return
  try {
    await access(target)
    throw Error('An item with that name already exists.')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  await rename(source, target)
  if (!entry && !location.folders.length) {
    try {
      const collections = await repositoryCollections(root)
      collections[location.kind] = name
      await writeFile(join(root, '.repository-collections.json'), JSON.stringify(collections))
    } catch (error) {
      await rename(target, source)
      throw error
    }
  }
}

export async function markCollectionDeleted(
  root: string,
  kind: MediaLocation['kind']
): Promise<void> {
  const collections = await repositoryCollections(root)
  collections[kind] = null
  await writeFile(join(root, '.repository-collections.json'), JSON.stringify(collections))
}

export function resolveRepositoryRoot(configured: string, home: string, oneDrive?: string): string {
  if (configured && configured !== defaultMediaFolder) return configured
  const [, sharedPath] = defaultMediaFolder.split('OneDrive - Church of Jesus Christ\\')
  return join(oneDrive || join(home, 'OneDrive - Church of Jesus Christ'), sharedPath)
}

export function validFolderName(name: unknown): name is string {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    name.length <= 120 &&
    name === name.trim() &&
    !/[. ]$/.test(name) &&
    // eslint-disable-next-line no-control-regex -- Windows path validation.
    !/[<>:"/\\|?*\x00-\x1f]/.test(name) &&
    !/^(temp|con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name) &&
    name !== '.' &&
    name !== '..'
  )
}

export function validMediaFile(kind: MediaLocation['kind'], name: string): boolean {
  if (kind === 'files')
    return (
      validFolderName(name) && !isImageFilename(name) && !/\.(mp4|webm|mov|m4v|ogv)$/i.test(name)
    )
  return kind === 'images'
    ? isImageFilename(name)
    : /^[^<>:"/\\|?*]+\.(mp4|webm|mov|m4v|ogv)$/i.test(name)
}

export async function repositoryPath(
  root: string,
  location: MediaLocation,
  file?: string
): Promise<string> {
  if (
    !location ||
    !['images', 'videos', 'files'].includes(location.kind) ||
    !Array.isArray(location.folders) ||
    !location.folders.every(validFolderName) ||
    (file !== undefined && (!validFolderName(file) || !validMediaFile(location.kind, file)))
  )
    throw Error('Invalid repository path.')
  const collection = (await repositoryCollections(root))[location.kind]
  if (!validFolderName(collection)) throw Error('Collection is unavailable.')
  const base = await realpath(join(root, collection))
  const target = await realpath(join(base, ...location.folders, ...(file ? [file] : [])))
  const rel = relative(base, target)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..\\`) || rel.startsWith('../'))
    throw Error('Media must stay inside its collection.')
  // Reject collection links that escape the selected media root too.
  const rootRel = relative(await realpath(root), base)
  if (
    isAbsolute(rootRel) ||
    rootRel === '..' ||
    rootRel.startsWith('..\\') ||
    rootRel.startsWith('../')
  )
    throw Error('Collection must stay inside the media repository.')
  return target
}

export async function listRepository(root: string, location: MediaLocation): Promise<MediaEntry[]> {
  const directory = await repositoryPath(root, location)
  const entries = await readdir(directory, { withFileTypes: true })
  return entries
    .flatMap((entry): MediaEntry[] => {
      if (!validFolderName(entry.name) || entry.isSymbolicLink()) return []
      if (entry.isDirectory()) return [{ name: entry.name, type: 'folder' }]
      return entry.isFile() && validMediaFile(location.kind, entry.name)
        ? [{ name: entry.name, type: 'file' }]
        : []
    })
    .sort((a, b) =>
      a.type === b.type
        ? a.name.localeCompare(b.name, undefined, { numeric: true })
        : a.type === 'folder'
          ? -1
          : 1
    )
}

export async function createRepositoryFolder(
  root: string,
  location: MediaLocation,
  name: string
): Promise<void> {
  if (!validFolderName(name))
    throw Error('Use a valid folder name. Temp and reserved Windows names are not allowed.')
  await mkdir(join(await repositoryPath(root, location), name))
}

export async function copyRepositoryFile(
  root: string,
  location: MediaLocation,
  source: string
): Promise<void> {
  const name = basename(source)
  if (!validFolderName(name) || !validMediaFile(location.kind, name))
    throw Error('Choose a file type supported by this collection.')
  const directory = await repositoryPath(root, location)
  const extension = extname(name)
  const stem = extension ? name.slice(0, -extension.length) : name
  for (let index = 0; index < 10000; index++) {
    const target = index ? `${stem} (${index})${extension}` : name
    try {
      await copyFile(source, join(directory, target), constants.COPYFILE_EXCL)
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
    }
  }
  throw Error('Too many files have the same name.')
}
