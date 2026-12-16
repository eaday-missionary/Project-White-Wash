import Updates from './Updates'
import { useEffect, useState, type JSX } from 'react'
import type { OfficeSettings, RecordData } from '../../../shared/office'
import { draftEvents, dirtyDrafts } from '../data/editors'
import { officeClient, recordsFrom } from '../data/officeClient'

export default function OfficeBar({
  canRestart,
  saveAll,
  error
}: {
  canRestart: boolean
  saveAll: () => Promise<void>
  error: string
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [settings, setSettings] = useState<OfficeSettings>()
  const [original, setOriginal] = useState<OfficeSettings>()
  const changed = JSON.stringify(original) !== JSON.stringify(settings)
  const [message, setMessage] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  useEffect(() => {
    void window.api.office.settings().then((value) => {
      setSettings(value)
      setOriginal(value)
    })
  }, [])
  const [, render] = useState(0)
  useEffect(() => {
    const refresh = (): void => render((n) => n + 1)
    draftEvents.addEventListener('change', refresh)
    return () => draftEvents.removeEventListener('change', refresh)
  }, [])
  const client = officeClient
  async function refreshOffice(): Promise<void> {
    if (!client || refreshing) return
    setRefreshing(true)
    setMessage('')
    try {
      await client.pull()
      setMessage(
        client.status.startsWith('Server unavailable')
          ? `Refresh failed. ${client.status}. Your local edits are preserved.`
          : `Refreshed from server. Office revision ${client.snapshot.cursor}. Your local edits are preserved; use Save all to send them.`
      )
    } catch (e) {
      setMessage(`Refresh failed: ${(e as Error).message}. Your local edits are preserved.`)
    } finally {
      setRefreshing(false)
    }
  }
  function standalonePlanner(): RecordData[] {
    const saved: RecordData[] = JSON.parse(localStorage.getItem('transfer-planner:v1') ?? '[]')
    return saved.filter(
      (r) =>
        ['missionary', 'schedule', 'planner-column', 'planner-tickets'].includes(r.kind) && r.value
    )
  }
  async function migrate(): Promise<void> {
    try {
      if (!client)
        throw Error('Configure office mode, then reopen settings to initialize the office.')
      const content = (await window.api.content.load()) ?? {
        tutorials: [],
        software: []
      }
      const roots = JSON.parse(localStorage.getItem('tree-of-wisdom:nodes') ?? 'null') ?? []
      const planner = standalonePlanner()
      if (
        !(await window.api.office.export({
          content,
          roots,
          planner,
          exportedAt: new Date().toISOString()
        }))
      )
        return
      await client.pull()
      if (!client.snapshot.officeId || client.status.startsWith('Server unavailable'))
        throw Error('Connect to the office before initializing.')
      if (client.snapshot.cursor !== 0 || client.pending.length || client.inFlight)
        throw Error(
          'Office is already initialized or has pending edits. Export this computer for review instead.'
        )
      const migrated = (await window.api.content.migrateMedia({ content, roots })) as {
        content: typeof content
        roots: typeof roots
      }
      client.stage([], [...recordsFrom(migrated.content, migrated.roots), ...planner])
      await client.save(true)
      setMessage(
        'Initial office dataset committed. The original local content remains available in standalone mode.'
      )
    } catch (e) {
      setMessage((e as Error).message)
    }
  }
  return (
    <div className="office-bar">
      <span role="status">
        {client
          ? `Office shared ${client.status}`
          : settings?.mode === 'office'
            ? 'Office shared: local working copy unavailable'
            : 'Standalone: local storage'}
        {client?.lastSaved ? ` • Last server save: ${client.lastSaved}` : ''}
      </span>
      {dirtyDrafts.size > 0 && (
        <span> | Locally preserved editor drafts (Save all to validate)</span>
      )}{' '}
      <button
        onClick={() => {
          setMessage('')
          void saveAll().catch((e) => setMessage(e.message))
        }}
      >
        Save all
      </button>{' '}
      <button onClick={() => setOpen(!open)}>Office settings{changed ? ' *' : ''}</button>{' '}
      <Updates
        settingsChanged={changed}
        canRestart={
          canRestart && !changed && !open && (settings?.mode === 'standalone' || !!client)
        }
        saveAll={saveAll}
      />
      {(error || message) && <p role="alert">{error || message}</p>}
      {client?.conflict && (
        <section aria-label="Resolve save conflict">
          <p>
            Conflict: your edits are preserved on this computer. Review both versions. Keeping your
            edits retries against the reviewed revisions; another intervening save will conflict
            again.
          </p>
          <details>
            <summary>Latest saved records</summary>
            <pre style={{ maxHeight: 250, overflow: 'auto' }}>
              {JSON.stringify(client.conflict.records, null, 2)}
            </pre>
          </details>
          <details>
            <summary>Your pending edits</summary>
            <pre style={{ maxHeight: 250, overflow: 'auto' }}>
              {JSON.stringify(client.pending, null, 2)}
            </pre>
          </details>
          <button onClick={() => client.resolve(true)}>Keep my reviewed edits pending</button>{' '}
          <button
            onClick={() => {
              const ids = client.conflictIds.length
                ? client.conflictIds
                : client.pending.map((c) => c.id)
              client.resolve(false)
              window.dispatchEvent(new CustomEvent('office-discard-editors', { detail: ids }))
            }}
          >
            Use latest saved version for this batch
          </button>
        </section>
      )}
      {open && settings && (
        <section aria-label="Office connection settings">
          <p>
            Mode changes require an app reload. Office outages retain office mode. Export local
            content for review before connecting another computer.
          </p>
          <label>
            Storage mode{' '}
            <select
              value={settings.mode}
              onChange={(e) =>
                setSettings({ ...settings, mode: e.target.value as OfficeSettings['mode'] })
              }
            >
              <option value="standalone">Standalone</option>
              <option value="office">Office shared</option>
            </select>
          </label>{' '}
          <label>
            Server address{' '}
            <input
              placeholder="https://office-server:47831"
              value={settings.address}
              onChange={(e) => setSettings({ ...settings, address: e.target.value })}
            />
          </label>{' '}
          <label>
            Office access token{' '}
            <input
              type="password"
              autoComplete="off"
              value={settings.token}
              onChange={(e) => setSettings({ ...settings, token: e.target.value })}
            />
          </label>
          <p>
            <label>
              Local OneDrive folder{' '}
              <input
                style={{ width: '70%' }}
                value={settings.mediaFolder}
                onChange={(e) => setSettings({ ...settings, mediaFolder: e.target.value })}
              />
            </label>{' '}
            <button
              onClick={() =>
                void window.api.office
                  .folder()
                  .then((folder) => folder && setSettings({ ...settings, mediaFolder: folder }))
              }
            >
              Browse
            </button>
          </p>
          <button
            onClick={() =>
              void window.api.office
                .configure(settings)
                .then(() => {
                  setOriginal(settings)
                  // Let the unload guard observe the saved settings.
                  setTimeout(() => location.reload(), 0)
                })
                .catch((e) => setMessage(e.message))
            }
          >
            Apply and reload
          </button>{' '}
          {changed && (
            <button onClick={() => setSettings(original)}>Discard settings changes</button>
          )}{' '}
          <button
            onClick={() =>
              void window.api.office
                .request('/snapshot')
                .then((r) =>
                  setMessage(
                    r.status === 200
                      ? `Connected. Office revision ${r.body.cursor}. ${
                          (r.body.treeContentVersion ?? 0) >= 1
                            ? 'Information and tutorial containers are supported.'
                            : 'Tree content update is not confirmed. If Information saves are rejected, replace the server app folder with the matching office-server package and restart the server.'
                        }`
                      : r.body.message
                  )
                )
                .catch((e) => setMessage(e.message))
            }
          >
            Test saved connection
          </button>{' '}
          <button disabled={!client || refreshing} onClick={() => void refreshOffice()}>
            {refreshing ? 'Refreshing…' : 'Refresh'}
          </button>{' '}
          <button onClick={() => void migrate()}>
            Initialize empty office with this computer’s tree, software, workbook, schedules and
            tickets (back up first)
          </button>{' '}
          <button
            onClick={() =>
              void window.api.content
                .load()
                .then((content) =>
                  window.api.office.export({
                    content,
                    planner: standalonePlanner(),
                    routeCache: localStorage.getItem('transfer-planner:route-cache:v1'),
                    tree: localStorage.getItem('tree-of-wisdom:nodes'),
                    officeDraft: client
                      ? {
                          snapshot: client.snapshot,
                          pending: client.pending,
                          inFlight: client.inFlight
                        }
                      : undefined,
                    editorDrafts: Object.fromEntries(
                      Object.keys(localStorage)
                        .filter((k) => k.includes(':editor:'))
                        .map((k) => [k, localStorage.getItem(k)])
                    )
                  })
                )
                .catch((e) => setMessage(e.message))
            }
          >
            Export this computer for review / recovery
          </button>
          <p>
            Unsubmitted editor drafts stay on this computer and reopen with the same editor.
            Cancel/Discard removes that local draft; it does not undo edits already confirmed by
            autosave. Use the export above before changing modes or reviewing additional work.
          </p>
        </section>
      )}
    </div>
  )
}
