import { app } from 'electron'
import { join } from 'node:path'
import { officeSettings } from './officeBridge'

import {
  repositoryCollections,
  resolveRepositoryRoot,
  validFolderName
} from './mediaRepositoryFiles'

export function getMediaRoot(): string {
  return (
    process.env.WHITE_WASH_MEDIA_ROOT ||
    resolveRepositoryRoot(
      officeSettings().mediaFolder,
      app.getPath('home'),
      process.env.OneDriveCommercial
    )
  )
}

export async function getMediaDirectory(kind: 'images' | 'videos'): Promise<string> {
  const root = getMediaRoot()
  const folder = (await repositoryCollections(root))[kind]
  if (!validFolderName(folder)) throw Error('Media collection is unavailable.')
  return join(root, folder)
}

export async function getImportDirectory(kind: 'images' | 'videos'): Promise<string> {
  return join(await getMediaDirectory(kind), 'App-content')
}
