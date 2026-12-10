import { useEffect, useRef, useState, type JSX } from 'react'
import { exportWorkbookCsv, importWorkbookCsv } from '../../../shared/workbookCsv'
import type { PlannerEdit, useTransferPlanner } from '../data/transferPlanner'

export default function WorkbookFiles({
  planner
}: {
  planner: ReturnType<typeof useTransferPlanner>
}): JSX.Element {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'append' | 'replace'>('append')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (open) dialog.current?.showModal()
  }, [open])

  async function exportCsv(): Promise<void> {
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const saved = await window.api.workbook.exportCsv(
        exportWorkbookCsv(planner.columns, planner.missionaries)
      )
      if (saved) setMessage('Workbook exported.')
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  async function importCsv(): Promise<void> {
    setOpen(false)
    setBusy(true)
    setMessage('')
    setError('')
    try {
      const csv = await window.api.workbook.importCsv()
      if (csv === null) return
      const rows = importWorkbookCsv(
        csv,
        planner.columns,
        planner.areas.map((area) => area.name)
      )
      const imported: PlannerEdit[] = rows.map((row) => {
        const id = crypto.randomUUID()
        return { kind: 'missionary', id, value: { id, cells: row.cells } }
      })
      const removed: PlannerEdit[] =
        mode === 'replace'
          ? planner.missionaries.map((row): PlannerEdit => ({
              kind: 'missionary',
              id: row.id,
              value: null
            }))
          : []
      if (planner.writeMany([...removed, ...imported]))
        setMessage(
          `${rows.length} missionaries imported. ${mode === 'append' ? 'Added to' : 'Replaced'} the workbook.`
        )
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="workbook-files">
      <div className="planner-toolbar">
        <button disabled={busy || !planner.ready} onClick={() => void exportCsv()}>
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path d="M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5" />
          </svg>
          Export workbook
        </button>
        <button
          disabled={busy || !planner.ready}
          onClick={() => {
            setMode('append')
            setOpen(true)
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            aria-hidden="true"
          >
            <path d="M12 15V3m-5 5 5-5 5 5M4 16v5h16v-5" />
          </svg>
          Import workbook
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
      {open && (
        <dialog
          ref={dialog}
          className="workbook-import-dialog"
          aria-labelledby="workbook-import-title"
          onCancel={(e) => {
            e.preventDefault()
            setOpen(false)
          }}
          onClose={() => setOpen(false)}
        >
          <h3 id="workbook-import-title">Import workbook</h3>
          <fieldset>
            <legend>How should the CSV be imported?</legend>
            <label>
              <input
                type="radio"
                name="workbook-import-mode"
                value="append"
                checked={mode === 'append'}
                onChange={() => setMode('append')}
              />
              Append to the existing workbook
            </label>
            <label>
              <input
                type="radio"
                name="workbook-import-mode"
                value="replace"
                checked={mode === 'replace'}
                onChange={() => setMode('replace')}
              />
              Replace the existing workbook
            </label>
          </fieldset>
          <p>
            {mode === 'replace'
              ? `This will replace all ${planner.missionaries.length} missionary rows. Routes and settings will be kept.`
              : 'Imported rows will be added after the existing missionaries.'}
          </p>
          <p>Use the exact columns from the current workbook export.</p>
          <div className="planner-toolbar">
            <button onClick={() => setOpen(false)}>Cancel</button>
            <button className="planner-primary" onClick={() => void importCsv()}>
              {mode === 'replace' ? 'Replace from CSV' : 'Append from CSV'}
            </button>
          </div>
        </dialog>
      )}
    </div>
  )
}
