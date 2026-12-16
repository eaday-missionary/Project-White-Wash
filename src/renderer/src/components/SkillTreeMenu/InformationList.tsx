import { useRef, useState, type JSX } from 'react'
import useListDrag from '../editor/useListDrag'
import { SharedImage, SharedVideo } from '../SharedMedia'
import { DownloadFile } from '../FileAttachments'
import Button from '../ui/Button'
import TextField from '../ui/TextField'
import { imageSource, videoSource } from '../../utils/resources'
import type { Information, InformationBlock } from './skillTreeGraph'

type Props = {
  information: Information
  onChange?: (next: Information) => void
  onBusyChange?: (busy: boolean) => void
  hideTitle?: boolean
  allowEmpty?: boolean
  textLabel?: string
}

const labels = { text: 'Text', link: 'Link', image: 'Image', video: 'Video', file: 'File' }

function reorder<T>(items: T[], from: number, to: number): T[] {
  const result = items.slice()
  result.splice(to, 0, ...result.splice(from, 1))
  return result
}

export default function InformationList({
  information,
  onChange,
  onBusyChange,
  hideTitle = false,
  allowEmpty = false,
  textLabel = 'text'
}: Props): JSX.Element {
  const { title, blocks } = information
  const [keys, setKeys] = useState(() => blocks.map(() => crypto.randomUUID()))
  const [collapsed, setCollapsed] = useState(new Set<string>())
  const [error, setError] = useState('')
  const list = useRef<HTMLOListElement>(null)
  const { startDrag, cancelDrag } = useListDrag(list, move)

  function update(next: InformationBlock[]): void {
    onChange?.({ ...information, blocks: next })
  }
  function move(from: number, to: number): void {
    if (to < 0 || to >= blocks.length || from === to) return
    setKeys(reorder(keys, from, to))
    update(reorder(blocks, from, to))
  }

  async function add(kind: InformationBlock['kind']): Promise<void> {
    setError('')
    onBusyChange?.(true)
    try {
      let block: InformationBlock
      if (kind === 'file') {
        const value = await window.api.content.importFile()
        if (!value) return
        block = { kind, value }
      } else {
        const value =
          kind === 'image'
            ? await window.api.content.importImage()
            : kind === 'video'
              ? await window.api.content.importVideo()
              : ''
        if (value === null) return
        block = { kind, value }
      }
      setKeys([...keys, crypto.randomUUID()])
      update([...blocks, block])
      requestAnimationFrame(() => {
        const last = list.current?.lastElementChild
        last?.scrollIntoView({ block: 'nearest' })
        last?.querySelector<HTMLElement>('input,textarea')?.focus()
      })
    } catch {
      setError(`Could not import the ${kind}. Check the shared folder and try again.`)
    } finally {
      onBusyChange?.(false)
    }
  }

  function renderBlock(block: InformationBlock, index: number): JSX.Element {
    const { kind, value } = block
    if (kind === 'file') return <DownloadFile file={value} />
    if (kind === 'image')
      return (
        <SharedImage expandable className="tutorial-image" src={imageSource(value)} alt={value} />
      )
    if (kind === 'video')
      return (
        <SharedVideo
          expandable
          className="tutorial-video"
          src={videoSource(value)}
          controls
          preload="metadata"
        />
      )
    if (!onChange)
      return kind === 'link' ? (
        <a className="resource-action" href={value} target="_blank" rel="noopener noreferrer">
          {value}
        </a>
      ) : (
        <div className="information-text">{value}</div>
      )
    const change = (next: string): void => {
      update(blocks.map((item, i) => (i === index ? { ...block, kind, value: next } : item)))
    }
    return kind === 'link' ? (
      <TextField
        label="URL"
        type="url"
        required
        value={value}
        onChange={(e) => change(e.target.value)}
      />
    ) : (
      <label className="editor-field">
        Text
        <textarea rows={6} value={value} onChange={(e) => change(e.target.value)} />
      </label>
    )
  }

  return (
    <>
      {!hideTitle &&
        (onChange ? (
          <TextField
            label="Title (optional)"
            value={title}
            onChange={(e) => onChange({ ...information, title: e.target.value })}
          />
        ) : (
          title && <h3>{title}</h3>
        ))}
      <ol className="information-list" ref={list}>
        {blocks.map((block, index) => {
          const key = keys[index] ?? String(index)
          const hidden = collapsed.has(key)
          const label =
            block.title?.trim() ||
            (block.kind === 'text' && textLabel === 'note' ? 'Note' : labels[block.kind])
          return (
            <li key={key}>
              <div className="information-toolbar">
                {onChange && (
                  <button
                    type="button"
                    className="information-handle"
                    title="Drag to reorder or use the up and down arrows"
                    aria-label={`Move ${label} ${index + 1}`}
                    onPointerDown={(e) => startDrag(e, index)}
                    onKeyDown={(e) => {
                      if (cancelDrag.current) return
                      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                        e.preventDefault()
                        move(index, index + (e.key === 'ArrowUp' ? -1 : 1))
                      }
                    }}
                  >
                    ☰
                  </button>
                )}
                <button
                  type="button"
                  className="information-toggle"
                  aria-expanded={!hidden}
                  onClick={() => {
                    const next = new Set(collapsed)
                    if (hidden) next.delete(key)
                    else next.add(key)
                    setCollapsed(next)
                  }}
                >
                  {hidden ? '▸' : '▾'} {label}
                  {hidden &&
                    !block.title?.trim() &&
                    ' · ' + (block.kind === 'file' ? block.value.name : block.value.slice(0, 80))}
                </button>
                {onChange && (
                  <Button
                    variant="danger"
                    disabled={!allowEmpty && blocks.length === 1}
                    onClick={() => {
                      setKeys(keys.filter((_, i) => i !== index))
                      update(blocks.filter((_, i) => i !== index))
                    }}
                  >
                    Remove
                  </Button>
                )}
              </div>
              {!hidden && (
                <div className="information-block-body">
                  {onChange && (
                    <TextField
                      label="Container title (optional)"
                      value={block.title ?? ''}
                      onChange={(e) =>
                        update(
                          blocks.map((item, i) =>
                            i === index ? { ...item, title: e.target.value } : item
                          )
                        )
                      }
                    />
                  )}
                  {renderBlock(block, index)}
                </div>
              )}
            </li>
          )
        })}
      </ol>
      {onChange && (
        <div className="ui-inline-actions">
          {(['text', 'image', 'video', 'link', 'file'] as const).map((kind) => (
            <Button key={kind} variant="secondary" onClick={() => void add(kind)}>
              Add {kind === 'text' ? textLabel : kind}
            </Button>
          ))}
        </div>
      )}
      {error && <p role="alert">{error}</p>}
    </>
  )
}
