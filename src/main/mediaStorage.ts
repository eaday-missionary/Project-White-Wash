import { app } from 'electron'
import { join } from 'node:path'

export function getMediaRoot(): string {
  return (
    process.env.WHITE_WASH_MEDIA_ROOT ||
    join(
      app.getPath('home'),
      'OneDrive - Church of Jesus Christ',
      'Korea Seoul South Mission - 서울 남 선교부 B_Hive',
      '5 Tech & Social Media Specialist',
      'Project White Wash Media'
    )
  )
}

export function getMediaDirectory(kind: 'images' | 'videos'): string {
  return join(getMediaRoot(), kind)
}

export function getImportDirectory(kind: 'images' | 'videos'): string {
  return join(getMediaDirectory(kind), 'App-content')
}
