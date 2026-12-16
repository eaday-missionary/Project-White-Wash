export type UpdateState = {
  current: string
  phase:
    | 'disabled'
    | 'idle'
    | 'checking'
    | 'current'
    | 'available'
    | 'downloading'
    | 'ready'
    | 'installing'
    | 'error'
  version?: string
  notes?: string
  percent?: number
  error?: string
}

export interface UpdateApi {
  state: () => Promise<UpdateState>
  check: () => Promise<void>
  download: () => Promise<void>
  install: (storage: Record<string, string>) => Promise<void>
  backups: () => Promise<void>
  subscribe: (callback: (state: UpdateState) => void) => () => void
}
