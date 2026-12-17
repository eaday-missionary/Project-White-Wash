import { useCallback, useEffect, useRef, useState, type JSX } from 'react'
import type { MediaEntry, MediaKind, MediaLocation } from '../../../shared/mediaRepository'
import '../assets/MediaRepositoryPage.css'
import Modal from '../components/ui/Modal'

type Action = 'rename' | 'delete' | 'reveal'
type ActionHandler = (action: Action, location: MediaLocation, entry?: MediaEntry) => void
function ItemActions({
  onAction,
  icons = false
}: {
  onAction: (action: Action) => void
  icons?: boolean
}): JSX.Element {
  return (
    <div className={`repository-item-actions${icons ? ' repository-hover-actions' : ''}`}>
      {(['rename', 'delete', 'reveal'] as Action[]).map((action, index) => (
        <button
          key={action}
          type="button"
          aria-label={
            action === 'reveal' ? 'File location' : action === 'rename' ? 'Rename' : 'Delete'
          }
          title={action === 'reveal' ? 'File location' : action === 'rename' ? 'Rename' : 'Delete'}
          onClick={(event) => {
            event.stopPropagation()
            onAction(action)
          }}
        >
          {icons ? (
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              aria-hidden="true"
            >
              <path
                d={
                  [
                    'm4 16 12-12 4 4L8 20H4v-4Zm9-9 4 4',
                    'M3 6h18M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
                    'M3 7h7l2 2h9v11H3V7Zm0 0V4h8l2 3M12 16l4-4m-4 0h4v4'
                  ][index]
                }
              />
            </svg>
          ) : (
            ['Rename', 'Delete', 'File location'][index]
          )}
        </button>
      ))}
    </div>
  )
}

function MediaIcon({
  video = false,
  file = false
}: {
  video?: boolean
  file?: boolean
}): JSX.Element {
  return (
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
      {file ? (
        <path d="M12 5h16l10 10v28H12V5Zm16 0v12h10M18 25h14M18 32h14" />
      ) : (
        <rect x="7" y="9" width="34" height="30" rx="7" />
      )}
      {file ? null : video ? (
        <path d="m20 17 12 7-12 7Z" />
      ) : (
        <>
          <circle cx="18" cy="19" r="3" />
          <path d="m8 32 10-8 7 6 6-5 10 9" />
        </>
      )}
    </svg>
  )
}

function mediaUrl(location: MediaLocation, name: string): string {
  return `repository-media://local/${[location.kind, ...location.folders, name].map(encodeURIComponent).join('/')}`
}

function MediaViewer({
  src,
  name,
  video,
  onClose,
  onAction
}: {
  src: string
  name: string
  video: boolean
  onClose: () => void
  onAction: (action: Action) => void
}): JSX.Element {
  const ref = useRef<HTMLDialogElement>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    ref.current?.showModal()
  }, [])
  function closeViewer(): void {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {})
    onClose()
  }
  return (
    <dialog
      ref={ref}
      className="repository-viewer"
      aria-label={name}
      onCancel={(event) => {
        event.preventDefault()
        closeViewer()
      }}
    >
      <header>
        <div>
          <span>{video ? 'VIDEO' : 'IMAGE'}</span>
          <h2>{name}</h2>
        </div>
        <div className="repository-actions">
          <ItemActions onAction={onAction} />
          <button type="button" onClick={closeViewer} aria-label="Close media viewer">
            Close ×
          </button>
        </div>
      </header>
      <div className="repository-viewer-stage">
        {video ? (
          <video
            src={src}
            controls
            autoPlay
            playsInline
            onLoadedData={() => setLoading(false)}
            onError={() =>
              setError(
                'This video could not be played. Check that the file is synced and its format is supported.'
              )
            }
          />
        ) : (
          <img
            src={src}
            alt={name}
            onLoad={() => setLoading(false)}
            onError={() =>
              setError('This image could not be loaded. Check that the file has finished syncing.')
            }
          />
        )}
      </div>
      {loading && !error && <p role="status">Loading media from OneDrive…</p>}
      {error && <p role="alert">{error}</p>}
    </dialog>
  )
}

function MediaTile({
  entry,
  location,
  onOpen,
  onAction
}: {
  entry: MediaEntry
  location: MediaLocation
  onOpen: () => void
  onAction: ActionHandler
}): JSX.Element {
  const [failed, setFailed] = useState(false)
  const [preview, setPreview] = useState(false)
  const video = location.kind === 'videos'
  const file = location.kind === 'files'
  return (
    <div className="repository-item">
      <button
        type="button"
        className="repository-tile repository-glass"
        onClick={onOpen}
        onPointerEnter={() => {
          if (!file) setPreview(true)
        }}
        onFocus={() => {
          if (!file) setPreview(true)
        }}
        aria-label={`Open ${entry.name}`}
      >
        <div className="repository-thumbnail">
          {file || !preview ? (
            <span className="repository-preview-placeholder">
              <MediaIcon video={video} file={file} />
              <span>{file ? 'Open in default app' : 'Hover to preview'}</span>
            </span>
          ) : failed ? (
            <span className="repository-unavailable">Preview unavailable</span>
          ) : video ? (
            <video
              src={mediaUrl(location, entry.name)}
              preload="metadata"
              muted
              onError={() => setFailed(true)}
            />
          ) : (
            <img
              src={mediaUrl(location, entry.name)}
              alt=""
              loading="lazy"
              onError={() => setFailed(true)}
            />
          )}
          <span className="repository-preview-mark" aria-hidden="true">
            {video ? '▶' : '↗'}
          </span>
        </div>
        <span className="repository-tile-name" title={entry.name}>
          {entry.name}
        </span>
        <span className="repository-file-type">
          {entry.name.includes('.') ? entry.name.split('.').pop()?.toUpperCase() : 'FILE'} ·{' '}
          {file ? 'Open file' : video ? 'Play video' : 'View image'}
        </span>
      </button>
      <ItemActions icons onAction={(action) => onAction(action, location, entry)} />
    </div>
  )
}

export default function MediaRepositoryPage(): JSX.Element {
  const [location, setLocation] = useState<MediaLocation | null>(null)
  const [entries, setEntries] = useState<MediaEntry[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [folderForm, setFolderForm] = useState(false)
  const [folderName, setFolderName] = useState('')
  const [selected, setSelected] = useState<string | null>(null)
  const [collections, setCollections] = useState<Record<MediaKind, string | null>>({
    images: 'Images',
    videos: 'Videos',
    files: 'Files'
  })
  const [renameTarget, setRenameTarget] = useState<{
    location: MediaLocation
    entry?: MediaEntry
  } | null>(null)
  const [newName, setNewName] = useState('')
  const [actionError, setActionError] = useState('')
  async function openFile(target: MediaLocation, name: string): Promise<void> {
    if (target.kind !== 'files') {
      setSelected(name)
      return
    }
    setActionError('')
    try {
      await window.api.repository.open(target, name)
    } catch (e) {
      setActionError(`Could not open file. ${(e as Error).message}`)
    }
  }
  const requestId = useRef(0)
  const refreshing = useRef(false)
  const refresh = useCallback(
    async (background = false): Promise<void> => {
      if (background && refreshing.current) return
      const id = ++requestId.current
      refreshing.current = true
      if (!background) setLoading(!!location)
      try {
        const folders = await window.api.repository.collections()
        if (id !== requestId.current) return
        setCollections(folders)
        const next = location ? await window.api.repository.list(location) : []
        if (id !== requestId.current) return
        setEntries(next)
        setError('')
        if (background)
          setSelected((current) =>
            next.some((e) => e.type === 'file' && e.name === current) ? current : null
          )
      } catch (e) {
        if (id === requestId.current) {
          if (!background) setEntries([])
          setError(
            `Unable to open this folder. Check that the shared media directory is available. ${(e as Error).message}`
          )
        }
      } finally {
        if (id === requestId.current) {
          refreshing.current = false
          setLoading(false)
        }
      }
    },
    [location]
  )
  const itemAction: ActionHandler = (action, target, entry) => {
    setActionError('')
    if (action === 'rename') {
      setRenameTarget({ location: target, entry })
      setNewName(entry?.name || target.folders.at(-1) || collections[target.kind] || target.kind)
      return
    }
    void (async () => {
      try {
        if (action === 'reveal') await window.api.repository.reveal(target, entry)
        else if (await window.api.repository.delete(target, entry)) {
          setSelected(null)
          if (!entry)
            navigate(
              target.folders.length ? { ...target, folders: target.folders.slice(0, -1) } : null
            )
          await refresh()
          setCollections(await window.api.repository.collections())
        }
      } catch (e) {
        setActionError((e as Error).message)
      }
    })()
  }
  async function renameItem(): Promise<void> {
    if (!renameTarget) return
    try {
      await window.api.repository.rename(renameTarget.location, renameTarget.entry, newName)
      if (renameTarget.entry?.type === 'file' && selected === renameTarget.entry.name)
        setSelected(newName)
      if (!renameTarget.entry && renameTarget.location.folders.length)
        navigate({
          ...renameTarget.location,
          folders: [...renameTarget.location.folders.slice(0, -1), newName]
        })
      setRenameTarget(null)
      await refresh()
      setCollections(await window.api.repository.collections())
    } catch (e) {
      setActionError((e as Error).message)
    }
  }
  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) void refresh()
    })
    return () => {
      active = false
    }
  }, [refresh])
  useEffect(() => {
    const onFocus = (): void => {
      void refresh()
    }
    const timer = setInterval(() => {
      if (!document.hidden && !busy && !renameTarget && !folderForm) void refresh(true)
    }, 10000)
    window.addEventListener('focus', onFocus)
    return () => {
      clearInterval(timer)
      window.removeEventListener('focus', onFocus)
    }
  }, [refresh, busy, renameTarget, folderForm])

  const navigate = useCallback((next: MediaLocation | null): void => {
    setLocation(next)
    setEntries([])
    setQuery('')
    setError('')
    setNotice('')
    setFolderForm(false)
    setSelected(null)
  }, [])
  async function importFiles(): Promise<void> {
    if (!location) return
    setBusy(true)
    setError('')
    setNotice('')
    let failure = ''
    try {
      const count = await window.api.repository.import(location)
      if (count) setNotice(`${count} ${count === 1 ? 'file' : 'files'} added to this folder.`)
    } catch (e) {
      failure = (e as Error).message
    }
    await refresh()
    if (failure) setError(failure)
    setBusy(false)
  }
  async function createFolder(): Promise<void> {
    if (!location) return
    setBusy(true)
    setError('')
    try {
      await window.api.repository.createFolder(location, folderName)
      setFolderForm(false)
      setFolderName('')
      setNotice('Folder created in the shared media directory.')
      await refresh()
    } catch (e) {
      setError(`Could not create folder. ${(e as Error).message}`)
    } finally {
      setBusy(false)
    }
  }
  const visible = entries.filter((entry) => entry.name.toLowerCase().includes(query.toLowerCase()))
  const folders = visible.filter((entry) => entry.type === 'folder')
  const files = visible.filter((entry) => entry.type === 'file')
  const title = location
    ? location.folders.at(-1) || collections[location.kind] || location.kind
    : 'Media Repository'
  return (
    <div className="repository-page">
      <div className="repository-eyebrow">PROJECT WHITE WASH / MEDIA LIBRARY</div>
      <header className="repository-heading">
        <div>
          <h1>{title}</h1>
          <p>
            {location
              ? location.kind === 'files'
                ? 'Shared documents and files. Open a file in its default application.'
                : 'A shared space for your media. Open a file to take a closer look.'
              : 'Your images, videos, and files. One shared space.'}
          </p>
        </div>
        <span className="repository-shared">
          <i /> Shared media directory
        </span>
      </header>
      <nav className="repository-breadcrumbs" aria-label="Media folder path">
        <button type="button" disabled={busy || !location} onClick={() => navigate(null)}>
          Media Repository
        </button>
        {location &&
          [collections[location.kind] || location.kind, ...location.folders].map(
            (part, index, parts) => (
              <span key={index}>
                <span aria-hidden="true">/</span>
                <button
                  type="button"
                  disabled={busy || index === parts.length - 1}
                  aria-current={index === parts.length - 1 ? 'page' : undefined}
                  onClick={() => {
                    navigate({ kind: location.kind, folders: location.folders.slice(0, index) })
                  }}
                >
                  {part}
                </button>
              </span>
            )
          )}
      </nav>
      {!location ? (
        <>
          <div className="repository-section-label">
            YOUR COLLECTIONS{' '}
            <span>
              {String(Object.values(collections).filter(Boolean).length).padStart(2, '0')}
            </span>
          </div>
          <div className="repository-collections">
            {(['images', 'videos', 'files'] as MediaKind[])
              .filter((kind) => collections[kind])
              .map((kind, index) => (
                <div className="repository-item" key={kind}>
                  <button
                    type="button"
                    className={`repository-collection repository-glass repository-collection--${kind}`}
                    key={kind}
                    onClick={() => navigate({ kind, folders: [] })}
                  >
                    <span className="repository-lights" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                    <span className="repository-collection-top">
                      <span>COLLECTION 0{index + 1}</span>
                      <span>↗</span>
                    </span>
                    <span className="repository-collection-icon">
                      <MediaIcon video={kind === 'videos'} file={kind === 'files'} />
                    </span>
                    <span className="repository-collection-title">{collections[kind]}</span>
                    <span className="repository-collection-description">
                      {kind === 'images'
                        ? 'The stills, details, and moments worth keeping.'
                        : kind === 'files'
                          ? 'Documents and other files, ready to open.'
                          : 'Stories in motion, ready when you need them.'}
                    </span>
                    <span className="repository-collection-footer">
                      Explore collection <span>→</span>
                    </span>
                  </button>
                  <ItemActions
                    icons
                    onAction={(action) => itemAction(action, { kind, folders: [] })}
                  />
                </div>
              ))}
          </div>
          <p className="repository-footnote">
            Connected to Project White Wash Media. Your folders and files stay in sync with File
            Explorer.
          </p>
        </>
      ) : (
        <>
          <div className="repository-toolbar">
            <label className="repository-search">
              <span>Search this folder</span>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Find a folder or file…"
              />
            </label>
            <div className="repository-actions">
              <ItemActions onAction={(action) => itemAction(action, location)} />
              <button type="button" disabled={busy || loading} onClick={() => void refresh()}>
                Refresh
              </button>
              <button
                type="button"
                disabled={busy || loading || !!error}
                onClick={() => {
                  setFolderForm((value) => !value)
                  setFolderName('')
                }}
              >
                + New folder
              </button>
              <button
                type="button"
                className="repository-primary"
                disabled={busy || loading || !!error}
                onClick={() => void importFiles()}
              >
                {busy ? 'Working…' : `+ Add ${location.kind}`}
              </button>
            </div>
          </div>
          {folderForm && (
            <form
              className="repository-folder-form repository-glass"
              onSubmit={(event) => {
                event.preventDefault()
                void createFolder()
              }}
            >
              <label>
                Folder name
                <input
                  autoFocus
                  required
                  maxLength={120}
                  value={folderName}
                  onChange={(event) => setFolderName(event.target.value)}
                  disabled={busy}
                  placeholder="e.g. Mission events"
                />
              </label>
              <button type="submit" disabled={busy || !folderName.trim()}>
                Create folder
              </button>
              <button type="button" disabled={busy} onClick={() => setFolderForm(false)}>
                Cancel
              </button>
            </form>
          )}
          {error && (
            <p className="repository-error" role="alert">
              {error}
            </p>
          )}
          {notice && (
            <p role="status" className="repository-notice">
              {notice}
            </p>
          )}
          {loading ? (
            <p role="status">Opening folder…</p>
          ) : (
            <>
              <div className="repository-section-label">
                {visible.length} {visible.length === 1 ? 'ITEM' : 'ITEMS'}
                <span>{location.kind.toUpperCase()}</span>
              </div>
              {folders.length > 0 && (
                <div className="repository-folder-grid">
                  {folders.map((entry) => (
                    <div className="repository-item" key={entry.name}>
                      <button
                        type="button"
                        disabled={busy}
                        className="repository-subfolder repository-glass"
                        key={entry.name}
                        onClick={() =>
                          navigate({ ...location, folders: [...location.folders, entry.name] })
                        }
                      >
                        <span className="repository-lights" aria-hidden="true">
                          <i />
                          <i />
                          <i />
                        </span>
                        <span className="repository-subfolder-symbol" aria-hidden="true">
                          ▦
                        </span>
                        <strong>{entry.name}</strong>
                        <span aria-hidden="true">↗</span>
                      </button>
                      <ItemActions
                        icons
                        onAction={(action) => itemAction(action, location, entry)}
                      />
                    </div>
                  ))}
                </div>
              )}
              <div className="repository-media-grid">
                {files.map((entry) => (
                  <MediaTile
                    key={[...location.folders, entry.name].join('/')}
                    entry={entry}
                    location={location}
                    onOpen={() => void openFile(location, entry.name)}
                    onAction={itemAction}
                  />
                ))}
              </div>
              {!visible.length && !error && (
                <div className="repository-empty repository-glass">
                  <MediaIcon video={location.kind === 'videos'} file={location.kind === 'files'} />
                  <h2>{query ? 'No matches in this folder' : 'Room for something great'}</h2>
                  <p>
                    {query
                      ? 'Try another name or explore a different folder.'
                      : `Add ${location.kind} or create a folder to start your collection.`}
                  </p>
                </div>
              )}
            </>
          )}
        </>
      )}
      {selected && location && location.kind !== 'files' && (
        <MediaViewer
          key={selected}
          src={mediaUrl(location, selected)}
          name={selected}
          video={location.kind === 'videos'}
          onClose={() => setSelected(null)}
          onAction={(action) => itemAction(action, location, { name: selected, type: 'file' })}
        />
      )}
      {actionError && !renameTarget && (
        <div className="repository-action-error" role="alert" onClick={() => setActionError('')}>
          {actionError}
        </div>
      )}
      {renameTarget && (
        <Modal open title="Rename item" onClose={() => setRenameTarget(null)}>
          <form
            onSubmit={(event) => {
              event.preventDefault()
              void renameItem()
            }}
          >
            <label>
              New name
              <input
                autoFocus
                required
                value={newName}
                onChange={(event) => setNewName(event.target.value)}
              />
            </label>
            {actionError && <p role="alert">{actionError}</p>}
            <div className="repository-actions">
              <button type="submit">Rename</button>
              <button type="button" onClick={() => setRenameTarget(null)}>
                Cancel
              </button>
            </div>
          </form>
        </Modal>
      )}
    </div>
  )
}
