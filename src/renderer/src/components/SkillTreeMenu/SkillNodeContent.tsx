import { useDraft, useEditorSave, clearDraft } from '../../data/editors'
import { officeClient } from '../../data/officeClient'
import { validValue } from '../../../../shared/office'
import { useEffect, useRef, useState, type JSX } from 'react'
import TutorialDetails from '../TutorialDetails'
import TutorialForm from '../editor/TutorialForm'
import InformationList from './InformationList'
import Button from '../ui/Button'
import SelectField from '../ui/SelectField'
import { withStepTitles } from '../../utils/resources'
import type { Tutorial } from '../../types/resources'
import {
  asInformation,
  type LegacySteps,
  type Information,
  type SkillNodeInformation,
  type SkillTreeNode
} from './skillTreeGraph'

interface SkillNodeContentProps {
  scope?: 'tree' | 'web'
  node: SkillTreeNode
  editing: boolean
  onEdit?: () => void
  onSave: (information: SkillNodeInformation | undefined, auto?: boolean) => Promise<void>
  onCancel: () => void
  onClose: () => void
}

function ContentEditor({
  node,
  scope = 'tree',
  onSave,
  onCancel
}: Pick<SkillNodeContentProps, 'node' | 'scope' | 'onSave' | 'onCancel'>): JSX.Element {
  const content = node.information
  const key = `${scope === 'web' ? 'web-information' : 'information'}:${node.id}`
  const recordId = scope === 'web' ? 'web:graph' : `node:${node.id}`
  const [savedFormat, setFormat, base] = useDraft<SkillNodeInformation['format']>(
    key + ':format',
    () => (scope === 'web' ? 'information' : (content?.format ?? 'tutorial'))
  )
  const format = scope === 'web' ? 'information' : savedFormat
  const [tutorial, setTutorial] = useDraft<Tutorial>(key + ':tutorial', () =>
    content?.format === 'tutorial'
      ? content.tutorial
      : {
          id: node.id,
          title: node.label,
          category: 'Getting Started',
          summary: '',
          estimatedMinutes: 5,
          steps: [{ title: 'Step 1', body: '' }]
        }
  )
  const [draft, setInformation] = useDraft<Information | LegacySteps>(key + ':steps', () =>
    content?.format === 'information'
      ? content
      : asInformation(content?.format === 'timeline' ? content.steps : [''])
  )
  const informationDraft = Array.isArray(draft) ? asInformation(draft) : draft
  const [notice, setNotice] = useState('')
  const [importing, setImporting] = useState(false)

  const replacing = content && (content.format === 'tutorial') !== (format === 'tutorial')

  function cancel(): void {
    try {
      // Web topology shares a record: canceling content must not discard node edits.
      if (scope === 'tree') officeClient?.discard([recordId])
    } catch (e) {
      setNotice((e as Error).message)
      return
    }
    for (const part of ['format', 'tutorial', 'steps']) clearDraft(key + ':' + part)
    onCancel()
  }
  async function submit(auto = false): Promise<void> {
    try {
      if (auto && replacing)
        throw Error(
          'Save the new format in this editor to replace the existing content. Your draft is kept locally.'
        )
      if (importing) throw Error('An attachment is still importing. The editor remains pending.')
      const information: SkillNodeInformation =
        format === 'tutorial' ? { format, tutorial: withStepTitles(tutorial) } : informationDraft
      if (!validValue('node', { id: node.id, label: node.label, children: [], information })) {
        const message =
          'Local draft only: complete every required field and use valid links before saving.'
        setNotice(message)
        if (auto) throw Error(message)
        return
      }
      const action = async (): Promise<void> => {
        // A remote deletion must conflict with the editor's opening revision rather than
        // making its unchanged parent projection silently drop the edit.
        const original = base.find((r) => r.id === `node:${node.id}`)
        if (
          scope === 'tree' &&
          officeClient &&
          original &&
          !officeClient.snapshot.records.find((r) => r.id === original.id)?.value
        ) {
          officeClient.stage(
            [original],
            [{ ...original, value: { ...original.value, information } }]
          )
          await officeClient.save()
        } else await onSave(information, auto)
      }
      let saving: Promise<void> | undefined
      if (officeClient)
        officeClient.withBase(base, () => {
          saving = action()
        })
      else saving = action()
      await saving
      if (auto)
        setNotice(
          'Autosave submitted. See the office status for server confirmation. Cancel does not undo confirmed saves.'
        )
      else for (const part of ['format', 'tutorial', 'steps']) clearDraft(key + ':' + part)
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
      if (ids.includes(recordId)) cancel()
    }
  )
  function saveTutorial(): Promise<void> {
    return submit()
  }

  return (
    <div className="editor-form">
      {scope === 'tree' && (
        <SelectField
          label="Content format"
          autoFocus
          value={format === 'timeline' ? 'information' : format}
          disabled={importing}
          options={[
            { value: 'tutorial', label: 'Tutorial' },
            { value: 'information', label: 'Information' }
          ]}
          onChange={(event) => {
            setNotice('')
            setFormat(event.target.value === 'information' ? 'information' : 'tutorial')
          }}
        />
      )}
      {replacing && (
        <p role="status">
          Saving this format will replace the existing content. Switch back to keep editing the
          original.
        </p>
      )}
      {notice && <p role="alert">{notice}</p>}
      {format === 'tutorial' ? (
        <TutorialForm
          allowImages
          tutorialDraft={tutorial}
          setTutorialDraft={(draft) => (draft ? setTutorial(draft) : cancel())}
          saveTutorial={saveTutorial}
          saving={false}
          onBusyChange={setImporting}
        />
      ) : (
        <form
          className="editor-form"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <fieldset className="resource-editor editor-form" disabled={importing}>
            <InformationList
              information={informationDraft}
              onChange={setInformation}
              onBusyChange={setImporting}
            />
            <div className="ui-inline-actions">
              <Button type="submit">Save Information</Button>
              <Button variant="secondary" onClick={cancel}>
                Cancel
              </Button>
            </div>
          </fieldset>
        </form>
      )}
    </div>
  )
}

export default function SkillNodeContent({
  node,
  scope = 'tree',
  editing,
  onEdit,
  onSave,
  onCancel,
  onClose
}: SkillNodeContentProps): JSX.Element {
  const content = node.information
  const panel = useRef<HTMLDialogElement>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState('')

  async function deleteInformation(): Promise<void> {
    setDeleting(true)
    setDeleteError('')
    try {
      await onSave(undefined)
      for (const part of ['format', 'tutorial', 'steps'])
        clearDraft(`${scope === 'web' ? 'web-information' : 'information'}:${node.id}:${part}`)
      setConfirmDelete(false)
    } catch (error) {
      setDeleteError((error as Error).message)
    } finally {
      setDeleting(false)
    }
  }
  useEffect(() => {
    const dialog = panel.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useEffect(() => {
    if (panel.current) panel.current.scrollTop = 0
  }, [editing])
  return (
    <dialog
      ref={panel}
      onCancel={(event) => {
        event.preventDefault()
        if (deleting) return
        if (confirmDelete) {
          setConfirmDelete(false)
          return
        }
        onClose()
      }}
      className="skill-tree-menu__content"
      aria-label={`${node.label} information`}
    >
      <header className="skill-tree-menu__content-header">
        <h2>{node.label}</h2>
        <div className="ui-inline-actions">
          {!editing && !confirmDelete && onEdit && (
            <Button variant="secondary" onClick={onEdit}>
              {content ? 'Edit content' : 'Add content'}
            </Button>
          )}
          {!editing && !confirmDelete && content && onEdit && (
            <Button variant="danger" onClick={() => setConfirmDelete(true)}>
              Delete information
            </Button>
          )}
          <Button variant="secondary" disabled={deleting} onClick={onClose}>
            Close
          </Button>
        </div>
      </header>
      {confirmDelete && (
        <section aria-label="Confirm information deletion">
          <p>
            Delete the information attached to {node.label}? The node and its{' '}
            {scope === 'web' ? 'connections' : 'branches'} will remain.
          </p>
          {deleteError && <p role="alert">{deleteError}</p>}
          <div className="ui-inline-actions">
            <Button variant="danger" disabled={deleting} onClick={() => void deleteInformation()}>
              {deleting ? 'Deleting…' : 'Delete information'}
            </Button>
            <Button variant="secondary" disabled={deleting} onClick={() => setConfirmDelete(false)}>
              Cancel
            </Button>
          </div>
        </section>
      )}
      {editing ? (
        <ContentEditor node={node} scope={scope} onSave={onSave} onCancel={onCancel} />
      ) : content?.format === 'tutorial' ? (
        <TutorialDetails tutorial={content.tutorial} />
      ) : content ? (
        <InformationList
          information={content.format === 'timeline' ? asInformation(content.steps) : content}
        />
      ) : (
        <p className="resource-muted">No content yet.</p>
      )}
    </dialog>
  )
}
