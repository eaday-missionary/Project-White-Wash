import { useState, type JSX } from 'react'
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
  onSave: (nodes: NodeFields[]) => void
  onDiscard: () => void
}

export default function SkillTreeNodeForm({
  draft,
  onSave,
  onDiscard
}: SkillTreeNodeFormProps): JSX.Element {
  const adding = draft.kind === 'add'
  const [rows, setRows] = useState<NodeFields[]>(() =>
    adding ? [{ id: '', label: '' }] : draft.nodes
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
        if (!hasEmptyName) onSave(rows.map((row) => ({ ...row, label: row.label.trim() })))
      }}
    >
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
        <Button variant="secondary" onClick={onDiscard}>
          Discard
        </Button>
      </div>
    </form>
  )
}
