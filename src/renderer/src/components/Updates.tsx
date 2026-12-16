import { useEffect, useRef, useState, type JSX } from 'react'
import type { UpdateState } from '../../../shared/updates'
import { dirtyDrafts } from '../data/editors'
import { officeClient } from '../data/officeClient'

function pending(): boolean {
  return Boolean(
    dirtyDrafts.size ||
    officeClient?.pending.length ||
    officeClient?.conflict ||
    officeClient?.inFlight
  )
}
export default function Updates({
  canRestart,
  settingsChanged,
  saveAll
}: {
  settingsChanged: boolean
  canRestart: boolean
  saveAll: () => Promise<void>
}): JSX.Element | null {
  const [state, setState] = useState<UpdateState>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const dialog = useRef<HTMLDialogElement>(null)
  const api = window.api.updates
  useEffect(() => {
    if (!api) return
    const stop = api.subscribe(setState)
    void api
      .state()
      .then(setState)
      .catch(() => {})
    return stop
  }, [api])
  useEffect(() => {
    const guard = (e: BeforeUnloadEvent): void => {
      if (pending() || settingsChanged || document.querySelector('[data-unsaved="true"]'))
        e.preventDefault()
    }
    window.addEventListener('beforeunload', guard)
    return () => window.removeEventListener('beforeunload', guard)
  }, [settingsChanged])
  useEffect(() => {
    if (state?.phase === 'available' || state?.phase === 'ready') dialog.current?.showModal()
    if (state?.phase !== 'ready') return
    const reminder = setInterval(() => dialog.current?.showModal(), 6 * 60 * 60 * 1000)
    return () => clearInterval(reminder)
  }, [state?.phase])
  if (!state) return null
  const { phase, version, notes, percent, error } = state
  const installing = phase === 'installing'
  async function install(): Promise<void> {
    setBusy(true)
    setMessage('')
    try {
      await saveAll()
      if (pending())
        throw Error('Finish or discard your drafts and resolve pending office changes first.')
      if (officeClient) {
        await officeClient.pull()
        if (officeClient.status.startsWith('Server unavailable')) throw Error(officeClient.status)
      }
      if (pending()) throw Error('Save pending changes before restarting.')
      await api.install(Object.fromEntries(Object.entries(localStorage)))
    } catch (e) {
      setMessage((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const status = {
    idle: 'Check GitHub for a newer version.',
    disabled: 'Updates are available in the installed Windows app.',
    checking: 'Checking for updates…',
    current: 'You’re up to date.',
    available: 'Version ' + version + ' is available.',
    downloading: 'Downloading ' + version + ' · ' + percent + '%',
    ready: 'Version ' + version + ' is ready to install.',
    installing: 'Backing up your local data and restarting…',
    error: 'Update check or download failed.'
  }[phase]
  return (
    <>
      <button
        onClick={() => {
          setMessage('')
          dialog.current?.showModal()
        }}
      >
        {phase === 'available'
          ? 'Update available'
          : phase === 'ready'
            ? 'Update ready'
            : phase === 'downloading'
              ? 'Updating ' + percent + '%'
              : 'Updates'}
      </button>
      <dialog
        className="update-dialog"
        ref={dialog}
        aria-labelledby="updates-heading"
        onCancel={(e) => {
          if (installing || busy) e.preventDefault()
        }}
      >
        <small>Project White Wash · Installed v{state.current}</small>
        <h2 id="updates-heading">Software updates</h2>
        <p role="status">{status}</p>
        {phase === 'downloading' && <progress max={100} value={percent} />}
        {notes && <pre>{notes}</pre>}
        {phase === 'ready' && (
          <p>
            {canRestart
              ? 'White Wash will save your work and back up local data before restarting.'
              : 'Finish editing, apply or discard Office settings, close settings and return to the Dashboard to restart.'}
          </p>
        )}
        {(message || error) && <p role="alert">{message || error}</p>}
        <footer>
          {['idle', 'current', 'error'].includes(phase) && (
            <button
              onClick={() => {
                setMessage('')
                void api.check()
              }}
            >
              Check for updates
            </button>
          )}
          {phase === 'available' && (
            <button onClick={() => void api.download()}>Download update</button>
          )}
          {phase === 'ready' && (
            <button disabled={busy || !canRestart} onClick={() => void install()}>
              Restart and update
            </button>
          )}
          {phase !== 'disabled' && (
            <button
              disabled={busy || installing}
              onClick={() =>
                void api.backups().catch(() => setMessage('Unable to open the backup folder.'))
              }
            >
              Open backups
            </button>
          )}
          <button disabled={busy || installing} onClick={() => dialog.current?.close()}>
            {phase === 'available' || phase === 'ready' ? 'Remind me later' : 'Close'}
          </button>
        </footer>
      </dialog>
    </>
  )
}
