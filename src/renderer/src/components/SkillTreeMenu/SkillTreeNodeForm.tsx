import { useState, type JSX } from 'react'
import { useDraft, useEditorSave, clearDraft } from '../../data/editors'
import { officeClient } from '../../data/officeClient'
import { MAX_NODE_NAME } from './skillTreeGraph'
import Button from '../ui/Button'

export interface NodeFields {
  id: string
  label: string
}

export type TreeDraft =
  | { kind: 'add'; parentId: string | null; parentLabel: string }
  | { kind: 'edit'; parentId: string | null; nodes: NodeFields[] }

interface SkillTreeNodeFormProps {
  draft: TreeDraft
  onSave: (nodes: NodeFields[], auto?: boolean) => Promise<void>
  onDiscard: () => void
}

export default function SkillTreeNodeForm({
  draft,
  onSave,
  onDiscard
}: SkillTreeNodeFormProps): JSX.Element {
  const adding = draft.kind === 'add'
  const key = `nodes:${draft.kind}:${draft.parentId}:${draft.kind === 'edit' ? draft.nodes.map((n) => n.id).join(',') : ''}`
  const [rows, setRows, base] = useDraft<NodeFields[]>(key, () =>
    adding ? [{ id: crypto.randomUUID(), label: '' }] : draft.nodes
  )
  const [notice, setNotice] = useState('')
  async function submit(auto = false): Promise<void> {
    try {
      if (hasEmptyName)
        throw Error('A node editor has an empty name. Its draft is preserved locally.')
      if (rows.some(({ label }) => label.trim().length > MAX_NODE_NAME))
        throw Error(`Node names can have at most ${MAX_NODE_NAME} characters.`)
      if (officeClient && draft.parentId) {
        const parent = `node:${JSON.parse(draft.parentId)[1]}`
        if (!officeClient.records.find((r) => r.id === parent)?.value)
          throw Error(
            'Conflict: this parent was deleted. Your draft is retained here; export it for review, then choose another parent.'
          )
      }
      const client = officeClient
      if (client && draft.kind === 'edit') {
        const deleted = draft.nodes.some(
          (n) => !client.records.find((r) => r.id === `node:${JSON.parse(n.id)[1]}`)?.value
        )
        if (deleted)
          throw Error(
            'Conflict: a node in this editor was deleted. Your draft is retained; export it for review before discarding or recreating it.'
          )
      }
      const action = (): Promise<void> =>
        onSave(
          rows.map((row) => ({ ...row, label: row.label.trim() })),
          auto
        )
      let saving: Promise<void> | undefined
      if (officeClient)
        officeClient.withBase(base, () => {
          saving = action()
        })
      else saving = action()
      await saving
      if (auto)
        setNotice(
          officeClient
            ? `Autosave confirmed by server at ${officeClient.lastSaved}.`
            : 'Autosaved on this computer.'
        )
      if (!auto) clearDraft(key)
    } catch (e) {
      setNotice((e as Error).message)
      if (auto) throw e
    }
  }
  useEditorSave(
    async () => {
      await submit(true)
    },
    (ids) => {
      if (!ids.some((id) => id === 'roots:tree' || id.startsWith('node:'))) return
      clearDraft(key)
      onDiscard()
    }
  )
  const hasEmptyName = rows.some(({ label }) => !label.trim())

  function updateRow(id: string, patch: Partial<NodeFields>): void {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, ...patch } : row)))
  }

  return (
    <form
      className="skill-tree-menu__form"
      aria-label={adding ? 'Add node' : 'Edit nodes'}
      onSubmit={(event) => {
        event.preventDefault()
        if (!hasEmptyName) void submit()
      }}
    >
      {notice && <p role="status">{notice}</p>}
      <p>
        Draft kept on this computer until saved. Autosave uses the shared pipeline; Discard does not
        undo a confirmed save.
      </p>
      <h2>
        {adding
          ? draft.parentId
            ? `Add branch to ${draft.parentLabel}`
            : 'Add starting node'
          : 'Edit nodes'}
      </h2>
      {!adding && <p>Deleting a node also deletes its branches when you save.</p>}
      {rows.map(({ id, label }, index) => {
        const originalLabel = adding
          ? 'Node name'
          : draft.nodes.find((node) => node.id === id)?.label
        return (
          <div className="skill-tree-menu__field" key={id}>
            <label className="ui-field">
              {originalLabel}
              <input
                autoFocus={index === 0}
                className="ui-input"
                required
                maxLength={MAX_NODE_NAME}
                value={label}
                onKeyDown={(event) => {
                  if (!adding || event.key !== 'Enter' || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }}
                onChange={(event) => updateRow(id, { label: event.target.value })}
              />
            </label>
            {!adding && (
              <Button
                variant="danger"
                aria-label={`Delete ${originalLabel}`}
                onClick={() => setRows((current) => current.filter((row) => row.id !== id))}
              >
                Delete
              </Button>
            )}
          </div>
        )
      })}
      <div className="skill-tree-menu__actions">
        <Button type="submit" disabled={hasEmptyName}>
          Save
        </Button>
        <Button
          variant="secondary"
          onClick={() => {
            clearDraft(key)
            onDiscard()
          }}
        >
          Discard
        </Button>
      </div>
    </form>
  )
}
