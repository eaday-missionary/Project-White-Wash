import { BrowserWindow, dialog, ipcMain } from 'electron'
import { readFile, stat, writeFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { workbookCsvMaxBytes } from '../shared/workbookCsv'

export function registerWorkbookFiles(): void {
  const owner = (event: Electron.IpcMainInvokeEvent): BrowserWindow => {
    const window = BrowserWindow.fromWebContents(event.sender)
    if (!window || event.senderFrame !== window.webContents.mainFrame)
      throw Error('Workbook file access is unavailable here.')
    return window
  }
  ipcMain.handle('workbook:export', async (event, csv: unknown) => {
    const window = owner(event)
    if (typeof csv !== 'string' || Buffer.byteLength(csv) > workbookCsvMaxBytes)
      throw Error('The workbook CSV must be smaller than 10 MB.')
    const result = await dialog.showSaveDialog(window, {
      title: 'Export missionary workbook',
      defaultPath: 'missionary-workbook.csv',
      filters: [{ name: 'CSV workbook', extensions: ['csv'] }]
    })
    if (result.canceled || !result.filePath) return false
    const target = /\.csv$/i.test(result.filePath) ? result.filePath : result.filePath + '.csv'
    await writeFile(target, csv, 'utf8')
    return true
  })
  ipcMain.handle('workbook:import', async (event) => {
    const result = await dialog.showOpenDialog(owner(event), {
      title: 'Import missionary workbook',
      filters: [{ name: 'CSV workbook', extensions: ['csv'] }],
      properties: ['openFile']
    })
    const file = result.filePaths[0]
    if (result.canceled || !file) return null
    if (extname(file).toLowerCase() !== '.csv') throw Error('Choose a .csv workbook file.')
    if ((await stat(file)).size > workbookCsvMaxBytes)
      throw Error('Choose a CSV file smaller than 10 MB.')
    const bytes = await readFile(file)
    if (bytes.length > workbookCsvMaxBytes) throw Error('Choose a CSV file smaller than 10 MB.')
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {
      throw Error('Save the workbook as CSV UTF-8 before importing it.')
    }
  })
}
