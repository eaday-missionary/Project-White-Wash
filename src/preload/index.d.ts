import type { ElectronAPI } from '@electron-toolkit/preload'
import type { AppContent } from '../renderer/src/types/resources'

declare global {
  interface Window {
    electron: ElectronAPI

    api: {
      office: {
        routeCache: (
          action: 'load' | 'save',
          data?: import('../shared/routeFile').RouteCache
        ) => Promise<import('../shared/routeFile').RouteCache | null>
        transport: (
          route: 'status' | 'stations' | 'search',
          body?: unknown
        ) => Promise<{ status: number; body: unknown }>
        settings: () => Promise<import('../shared/office').OfficeSettings>
        configure: (value: import('../shared/office').OfficeSettings) => Promise<void>
        folder: () => Promise<string | null>
        request: (
          route: string,
          body?: unknown
        ) => Promise<{
          status: number
          body: import('../shared/office').Snapshot & {
            message: string
            latest: import('../shared/office').Snapshot
          }
        }>
        export: (data: unknown) => Promise<boolean>
        onChanged: (callback: () => void) => () => void
      }
      windowControls: {
        minimize: () => void
        toggleMaximize: () => void
        close: () => void
        isMaximized: () => Promise<boolean>
        onMaximizeChange: (callback: (isMaximized: boolean) => void) => () => void
      }

      content: {
        mediaCheck: (kind: string, filename: string) => Promise<'ready' | 'missing' | 'pending'>
        migrateMedia: (data: unknown) => Promise<unknown>
        importVideo: () => Promise<string | null>
        importImage: () => Promise<string | null>
        load: () => Promise<AppContent | null>
        save: (content: AppContent) => Promise<void>
      }
    }
  }
}

export {}
