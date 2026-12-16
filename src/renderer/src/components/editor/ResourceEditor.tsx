import { useDraft, useEditorSave, clearDraft } from '../../data/editors'
import { officeClient } from '../../data/officeClient'
import { useEffect, useRef, useState, type JSX } from 'react'
import type { AppContent, Tutorial, SoftwareResource } from '../../types/resources'
import { withStepTitles, hasRequiredTutorialFields, isWebsite } from '../../utils/resources'
import Button from '../ui/Button'
import Card from '../ui/Card'
import TutorialForm from './TutorialForm'
import SoftwareForm from './SoftwareForm'

type Props = {
  kind: 'tutorials' | 'software'
  item: Tutorial | SoftwareResource | null
  content: AppContent
  onSave: (content: AppContent) => Promise<void>
  onClose: () => void
}

export default function ResourceEditor({
  kind,
  item,
  content,
  onSave,
  onClose
}: Props): JSX.Element {
  const editorRef = useRef<HTMLFieldSetElement>(null)
  useEffect(() => {
    editorRef.current?.scrollIntoView({ block: 'start' })
    editorRef.current?.querySelector<HTMLInputElement>('input')?.focus({ preventScroll: true })
  }, [])
  const draftKey = `resource:${kind}:${item?.id ?? 'new'}`
  const [tutorialDraft, setTutorial, tutorialBase] = useDraft<Tutorial | null>(
    draftKey + ':tutorial',
    () =>
      kind === 'tutorials'
        ? (structuredClone(item as Tutorial | null) ?? {
            id: crypto.randomUUID(),
            title: '',
            category: 'Getting Started',
            summary: '',
            estimatedMinutes: 5,
            steps: [{ title: 'Step 1', body: '' }]
          })
        : null
  )
  const tutorial = tutorialDraft ? withStepTitles(tutorialDraft) : null
  const [software, setSoftware, softwareBase] = useDraft<SoftwareResource | null>(
    draftKey + ':software',
    () =>
      kind === 'software'
        ? (structuredClone(item as SoftwareResource | null) ?? {
            id: crypto.randomUUID(),
            name: '',
            category: '',
            description: '',
            url: 'https://'
          })
        : null
  )
  const [saving, setSaving] = useState(false)
  const [notice, setNotice] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  function close(): void {
    try {
      const draft = tutorial ?? software
      if (officeClient && draft)
        officeClient.discard([`${tutorial ? 'tutorial' : 'software'}:${draft.id}`])
    } catch (e) {
      setNotice((e as Error).message)
      return
    }
    clearDraft(draftKey + ':tutorial')
    clearDraft(draftKey + ':software')
    onClose()
  }
  useEditorSave(
    async () => {
      await persist(false, true)
    },
    (ids) => {
      if (ids.includes(tutorial ? 'tutorial:' + tutorial.id : 'software:' + software?.id)) close()
    }
  )
  async function persist(remove = false, auto = false): Promise<void> {
    if (saving) return
    const draft = kind === 'tutorials' ? tutorial : software
    if (!draft) return
    setNotice('')
    if (!remove) {
      if (
        !draft.category.trim() ||
        (tutorial && !hasRequiredTutorialFields(tutorial)) ||
        (software && !software.name.trim())
      ) {
        setNotice(
          'Local draft only: fill in the name or title, category, duration, and every step.'
        )
        if (auto)
          throw Error(
            'An open resource editor has incomplete fields; its draft is preserved locally.'
          )
        return
      }
      const linkLists = tutorial
        ? tutorial.steps.map((step) => step.links ?? [])
        : [software!.links ?? [software!.url]]
      if (
        linkLists.some((links) => links.length > 10 || links.some((link) => !isWebsite(link))) ||
        (software && !linkLists[0].length)
      ) {
        setNotice(
          'Use valid http:// or https:// links (up to 10). Software needs at least one link.'
        )
        if (auto)
          throw Error('An open resource editor has invalid links; its draft is preserved locally.')
        return
      }
    }
    setSaving(true)
    try {
      const submit = async (next: AppContent): Promise<void> => {
        let result: Promise<void> | undefined
        if (officeClient)
          officeClient.withBase(tutorial ? tutorialBase : softwareBase, () => {
            result = onSave(next)
          })
        else result = onSave(next)
        await result
      }
      if (tutorial) {
        const updated = {
          ...tutorial,
          title: tutorial.title.trim(),
          category: tutorial.category.trim()
        }
        await submit({
          ...content,
          tutorials: remove
            ? content.tutorials.filter((entry) => entry.id !== draft.id)
            : [...content.tutorials.filter((entry) => entry.id !== draft.id), updated]
        })
      } else if (software) {
        const updated = {
          ...software,
          name: software.name.trim(),
          category: software.category.trim(),
          url: (software.links ?? [software.url])[0]
        }
        await submit({
          ...content,
          software: remove
            ? content.software.filter((entry) => entry.id !== draft.id)
            : [...content.software.filter((entry) => entry.id !== draft.id), updated]
        })
      }
      if (auto)
        setNotice(
          officeClient
            ? `Autosave confirmed by server at ${officeClient.lastSaved}. Cancel does not undo this save.`
            : 'Autosaved on this computer. Cancel does not undo this save.'
        )
      else close()
    } catch (error) {
      setNotice(error instanceof Error ? error.message : 'Save failed.')
      if (auto) throw error
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card title={`${item ? 'Edit' : 'Add'} ${kind === 'tutorials' ? 'tutorial' : 'software'}`}>
      {notice && <p role="alert">{notice}</p>}
      <fieldset ref={editorRef} className="resource-editor" disabled={saving}>
        {tutorial && (
          <TutorialForm
            tutorialDraft={tutorialDraft!}
            setTutorialDraft={(draft) => (draft ? setTutorial(draft) : close())}
            saveTutorial={() => persist()}
            saving={saving}
          />
        )}
        {software && (
          <SoftwareForm
            softwareDraft={software}
            setSoftwareDraft={(draft) => (draft ? setSoftware(draft) : close())}
            saveSoftware={() => persist()}
            saving={saving}
          />
        )}
        {item && (
          <div className="ui-inline-actions editor-delete-actions">
            <Button
              variant="danger"
              onClick={() => (confirmDelete ? void persist(true) : setConfirmDelete(true))}
            >
              {confirmDelete ? 'Confirm delete' : 'Delete item'}
            </Button>
            {confirmDelete && (
              <Button variant="secondary" onClick={() => setConfirmDelete(false)}>
                Keep item
              </Button>
            )}
          </div>
        )}
      </fieldset>
    </Card>
  )
}
