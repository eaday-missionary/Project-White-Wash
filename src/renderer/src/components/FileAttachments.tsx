import { useState, type JSX } from 'react'
import type { FileAttachment } from '../../../shared/office'
import Button from './ui/Button'

export function DownloadFile({ file }: { file: FileAttachment }): JSX.Element {
  const [error, setError] = useState('')
  async function download(): Promise<void> {
    setError('')
    try {
      await window.api.content.downloadFile(file)
    } catch {
      setError('Could not save the file. Check OneDrive sync and the download location.')
    }
  }
  return (
    <div>
      <Button variant="secondary" onClick={() => void download()}>
        Download {file.name}
      </Button>
      {error && <p role="alert">{error}</p>}
    </div>
  )
}

export function FileFields({
  files = [],
  onChange,
  onBusyChange
}: {
  files?: FileAttachment[]
  onChange: (files: FileAttachment[]) => void
  onBusyChange: (busy: boolean) => void
}): JSX.Element {
  const [error, setError] = useState('')
  async function attach(): Promise<void> {
    onBusyChange(true)
    setError('')
    try {
      const file = await window.api.content.importFile()
      if (file) onChange([...files, file])
    } catch {
      setError('Could not import the file. Check OneDrive and try again.')
    } finally {
      onBusyChange(false)
    }
  }
  return (
    <fieldset className="editor-form media-fields">
      <legend>Files</legend>
      {files.map((file, index) => (
        <div key={file.stored} className="ui-inline-actions">
          <DownloadFile file={file} />
          <Button variant="danger" onClick={() => onChange(files.filter((_, i) => i !== index))}>
            Remove file
          </Button>
        </div>
      ))}
      <Button variant="secondary" onClick={() => void attach()}>
        Attach file
      </Button>
      {error && <p role="alert">{error}</p>}
    </fieldset>
  )
}
