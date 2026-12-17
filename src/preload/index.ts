import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import { electronAPI } from '@electron-toolkit/preload'

// Custom APIs for renderer

const updates: import('../shared/updates').UpdateApi = {
  state: () => ipcRenderer.invoke('updates:action', 'state'),
  check: () => ipcRenderer.invoke('updates:action', 'check'),
  download: () => ipcRenderer.invoke('updates:action', 'download'),
  install: (storage) => ipcRenderer.invoke('updates:action', 'install', storage),
  backups: () => ipcRenderer.invoke('updates:action', 'backups'),
  subscribe: (callback) => {
    const listener = (
      _event: IpcRendererEvent,
      state: import('../shared/updates').UpdateState
    ): void => callback(state)
    ipcRenderer.on('updates:state', listener)
    return () => {
      ipcRenderer.removeListener('updates:state', listener)
    }
  }
}
const api = {
  updates,
  workbook: {
    exportCsv: (csv: string): Promise<boolean> => ipcRenderer.invoke('workbook:export', csv),
    importCsv: (): Promise<string | null> => ipcRenderer.invoke('workbook:import')
  },
  repository: {
    open: (location: import('../shared/mediaRepository').MediaLocation, name: string) =>
      ipcRenderer.invoke('repository:open', location, name),
    collections: () => ipcRenderer.invoke('repository:collections'),
    rename: (
      location: import('../shared/mediaRepository').MediaLocation,
      entry: import('../shared/mediaRepository').MediaEntry | undefined,
      name: string
    ) => ipcRenderer.invoke('repository:rename', location, entry, name),
    delete: (
      location: import('../shared/mediaRepository').MediaLocation,
      entry?: import('../shared/mediaRepository').MediaEntry
    ) => ipcRenderer.invoke('repository:delete', location, entry),
    reveal: (
      location: import('../shared/mediaRepository').MediaLocation,
      entry?: import('../shared/mediaRepository').MediaEntry
    ) => ipcRenderer.invoke('repository:reveal', location, entry),
    list: (location: import('../shared/mediaRepository').MediaLocation) =>
      ipcRenderer.invoke('repository:list', location),
    createFolder: (location: import('../shared/mediaRepository').MediaLocation, name: string) =>
      ipcRenderer.invoke('repository:create-folder', location, name),
    import: (location: import('../shared/mediaRepository').MediaLocation) =>
      ipcRenderer.invoke('repository:import', location)
  },
  office: {
    routeCache: (action: 'load' | 'save', data?: unknown) =>
      ipcRenderer.invoke('office:route-cache', action, data),
    transport: (route: 'status' | 'stations' | 'search', body?: unknown) =>
      ipcRenderer.invoke('office:request', `/transport/${route}`, body),
    settings: () => ipcRenderer.invoke('office:settings'),
    configure: (value: unknown) => ipcRenderer.invoke('office:configure', value),
    folder: () => ipcRenderer.invoke('office:folder'),
    request: (route: string, body?: unknown) => ipcRenderer.invoke('office:request', route, body),
    export: (data: unknown) => ipcRenderer.invoke('office:export', data),
    onChanged: (callback: () => void) => {
      ipcRenderer.on('office:changed', callback)
      return () => {
        ipcRenderer.removeListener('office:changed', callback)
      }
    }
  },
  windowControls: {
    minimize: (): void => {
      ipcRenderer.send('window:minimize')
    },

    toggleMaximize: (): void => {
      ipcRenderer.send('window:toggle-maximize')
    },

    close: (): void => {
      ipcRenderer.send('window:close')
    },

    isMaximized: (): Promise<boolean> => {
      return ipcRenderer.invoke('window:is-maximized')
    },

    onMaximizeChange: (callback: (isMaximized: boolean) => void): (() => void) => {
      const listener = (_event: IpcRendererEvent, isMaximized: boolean): void => {
        callback(isMaximized)
      }

      ipcRenderer.on('window:maximized-change', listener)

      return (): void => {
        ipcRenderer.removeListener('window:maximized-change', listener)
      }
    }
  },
  content: {
    mediaCheck: (kind: string, filename: string) =>
      ipcRenderer.invoke('content:media-check', kind, filename),
    migrateMedia: (data: unknown) => ipcRenderer.invoke('content:migrate-media', data),
    importFile: (): Promise<import('../shared/office').FileAttachment | null> =>
      ipcRenderer.invoke('content:import-file'),
    downloadFile: (file: import('../shared/office').FileAttachment): Promise<void> =>
      ipcRenderer.invoke('content:download-file', file),
    importVideo: (): Promise<string | null> => ipcRenderer.invoke('content:import-video'),
    importImage: (): Promise<string | null> => ipcRenderer.invoke('content:import-image'),
    load: (): Promise<unknown> => {
      return ipcRenderer.invoke('content:load')
    },

    save: (content: unknown): Promise<void> => {
      return ipcRenderer.invoke('content:save', content)
    }
  }
}

// Use `contextBridge` APIs to expose Electron APIs to
// renderer only if context isolation is enabled, otherwise
// just add to the DOM global.
if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
