import { SharedImage, SharedVideo } from '../SharedMedia'
import { useState, type JSX } from 'react'
import Button from '../ui/Button'
import { imageSource, videoSource } from '../../utils/resources'

type Props = {
  kind: 'video' | 'image'
  files: string[]
  onChange: (files: string[]) => void
  max: number
  onBusyChange: (busy: boolean) => void
}

export default function MediaFields({
  kind,
  files,
  onChange,
  max,
  onBusyChange
}: Props): JSX.Element {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [revision, setRevision] = useState(0)
  async function importFile(index?: number): Promise<void> {
    setBusy(true)
    onBusyChange(true)
    setError('')
    try {
      const filename = await (kind === 'image'
        ? window.api.content.importImage()
        : window.api.content.importVideo())
      if (filename) {
        setRevision((value) => value + 1)
        onChange(
          index === undefined
            ? [...files, filename]
            : files.map((file, i) => (i === index ? filename : file))
        )
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : `Could not import the ${kind}.`)
    } finally {
      setBusy(false)
      onBusyChange(false)
    }
  }
  return (
    <fieldset className="editor-form media-fields" disabled={busy}>
      <legend>{kind === 'image' ? 'Images' : 'Videos'}</legend>
      {files.map((file, index) => (
        <div className="editor-form" key={`${file}-${index}`}>
          {kind === 'image' ? (
            <SharedImage expandable className="tutorial-image" src={imageSource(file)} alt={file} />
          ) : (
            <SharedVideo
              expandable
              key={revision}
              className="tutorial-video"
              src={`${videoSource(file)}?revision=${revision}`}
              controls
              preload="metadata"
            />
          )}
          <div className="ui-inline-actions">
            <Button variant="secondary" onClick={() => void importFile(index)}>
              Swap {kind}
            </Button>
            <Button variant="danger" onClick={() => onChange(files.filter((_, i) => i !== index))}>
              Delete {kind}
            </Button>
          </div>
        </div>
      ))}
      {files.length < max && (
        <Button
          className={`editor-new-${kind}`}
          variant="secondary"
          onClick={() => void importFile()}
        >
          New {kind}
        </Button>
      )}
      {busy && <p role="status">Importing {kind}…</p>}
      {error && <p role="alert">{error}</p>}
    </fieldset>
  )
}
