export type MediaKind = 'images' | 'videos' | 'files'
export type MediaEntry = { name: string; type: 'folder' | 'file' }
export type MediaLocation = { kind: MediaKind; folders: string[] }
