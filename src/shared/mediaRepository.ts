export type MediaKind = 'images' | 'videos'
export type MediaEntry = { name: string; type: 'folder' | 'file' }
export type MediaLocation = { kind: MediaKind; folders: string[] }
