import { FileFields } from '../FileAttachments'
import { useRef, useState, type JSX } from 'react'
import Button from '../ui/Button'
import TextField from '../ui/TextField'
import MediaFields from './MediaFields'
import useListDrag from './useListDrag'
import InformationList from '../SkillTreeMenu/InformationList'
import { stepBlocks } from '../../utils/resources'
import type { Tutorial, TutorialStep } from '../../types/resources'

type TutorialFormProps = {
  tutorialDraft: Tutorial
  setTutorialDraft: (draft: Tutorial | null) => void
  saveTutorial: () => Promise<void>
  saving: boolean
  allowImages?: boolean
  onBusyChange?: (busy: boolean) => void
}

export default function TutorialForm({
  tutorialDraft,
  setTutorialDraft,
  saveTutorial,
  saving,
  allowImages,
  onBusyChange
}: TutorialFormProps): JSX.Element {
  const [stepKeys, setStepKeys] = useState(() => tutorialDraft.steps.map(() => crypto.randomUUID()))
  const stepList = useRef<HTMLOListElement>(null)
  const { startDrag, cancelDrag } = useListDrag(stepList, moveStep)
  function moveStep(from: number, to: number): void {
    if (to < 0 || to >= tutorialDraft.steps.length || from === to) return
    const steps = tutorialDraft.steps.slice()
    steps.splice(to, 0, ...steps.splice(from, 1))
    const keys = stepKeys.slice()
    keys.splice(to, 0, ...keys.splice(from, 1))
    setStepKeys(keys)
    setTutorialDraft({ ...tutorialDraft, steps })
  }
  const [importing, setImporting] = useState(false)
  const [estimatedMinutes, setEstimatedMinutes] = useState(String(tutorialDraft.estimatedMinutes))
  function updateImporting(busy: boolean): void {
    setImporting(busy)
    onBusyChange?.(busy)
  }
  function updateStep(index: number, patch: Partial<TutorialStep>): void {
    setTutorialDraft({
      ...tutorialDraft,
      steps: tutorialDraft.steps.map((step, stepIndex) =>
        stepIndex === index ? { ...step, ...patch } : step
      )
    })
  }

  return (
    <form
      className="editor-form"
      onSubmit={(event) => {
        event.preventDefault()
        if (!importing) void saveTutorial()
      }}
    >
      <fieldset className="resource-editor editor-form" disabled={saving || importing}>
        <TextField
          label="Title"
          value={tutorialDraft.title}
          onChange={(event) =>
            setTutorialDraft({
              ...tutorialDraft,
              title: event.target.value
            })
          }
        />

        <TextField
          label="Category"
          value={tutorialDraft.category}
          onChange={(event) =>
            setTutorialDraft({
              ...tutorialDraft,
              category: event.target.value
            })
          }
        />

        <label className="editor-field">
          Summary
          <textarea
            value={tutorialDraft.summary}
            onChange={(event) =>
              setTutorialDraft({
                ...tutorialDraft,
                summary: event.target.value
              })
            }
          />
        </label>

        <TextField
          label="Estimated minutes"
          type="number"
          min={0}
          value={estimatedMinutes}
          onChange={(event) => {
            setEstimatedMinutes(event.target.value)
            setTutorialDraft({
              ...tutorialDraft,
              estimatedMinutes: Number(event.target.value)
            })
          }}
        />

        <MediaFields
          kind="video"
          onBusyChange={updateImporting}
          max={1}
          files={tutorialDraft.videoFile ? [tutorialDraft.videoFile] : []}
          onChange={(files) => setTutorialDraft({ ...tutorialDraft, videoFile: files[0] })}
        />
        {allowImages && (
          <MediaFields
            kind="image"
            onBusyChange={updateImporting}
            max={10}
            files={tutorialDraft.imageFiles ?? []}
            onChange={(imageFiles) => setTutorialDraft({ ...tutorialDraft, imageFiles })}
          />
        )}

        <FileFields
          files={tutorialDraft.files}
          onBusyChange={updateImporting}
          onChange={(files) => setTutorialDraft({ ...tutorialDraft, files })}
        />
        <h3>Instruction Steps</h3>

        <ol className="tutorial-step-list" ref={stepList}>
          {tutorialDraft.steps.map((step, index) => (
            <li className="editor-step" key={stepKeys[index]}>
              <div className="information-toolbar">
                <button
                  type="button"
                  className="information-handle tutorial-step-handle"
                  title="Drag to reorder or use the up and down arrows"
                  aria-label={`Move step ${index + 1}`}
                  onPointerDown={(event) => startDrag(event, index)}
                  onKeyDown={(event) => {
                    if (cancelDrag.current) return
                    if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
                      event.preventDefault()
                      moveStep(index, index + (event.key === 'ArrowUp' ? -1 : 1))
                    }
                  }}
                >
                  {'\u2630'}
                </button>
                <span>{step.title || `Step ${index + 1}`}</span>
              </div>
              <TextField
                label="Step title"
                value={step.title}
                placeholder={`Step ${index + 1}`}
                onChange={(event) => updateStep(index, { title: event.target.value })}
              />

              <label className="editor-field">
                Instructions
                <textarea
                  rows={5}
                  value={step.body}
                  onChange={(event) => updateStep(index, { body: event.target.value })}
                />
              </label>

              <InformationList
                information={{ format: 'information', title: '', blocks: stepBlocks(step) }}
                hideTitle
                allowEmpty
                textLabel="note"
                onBusyChange={updateImporting}
                onChange={({ blocks }) => updateStep(index, { blocks })}
              />

              <Button
                variant="danger"
                disabled={saving || tutorialDraft.steps.length <= 1}
                onClick={() => {
                  setStepKeys(stepKeys.filter((_, stepIndex) => stepIndex !== index))
                  setTutorialDraft({
                    ...tutorialDraft,
                    steps: tutorialDraft.steps.filter((_, stepIndex) => stepIndex !== index)
                  })
                }}
              >
                Remove Step
              </Button>
            </li>
          ))}
        </ol>

        <Button
          variant="secondary"
          onClick={() => {
            setStepKeys([...stepKeys, crypto.randomUUID()])
            setTutorialDraft({
              ...tutorialDraft,
              steps: [
                ...tutorialDraft.steps,
                { title: `Step ${tutorialDraft.steps.length + 1}`, body: '' }
              ]
            })
          }}
        >
          + Add Step
        </Button>

        <div className="ui-inline-actions">
          <Button type="submit" disabled={saving}>
            {saving ? 'Saving...' : 'Save Tutorial'}
          </Button>

          <Button variant="secondary" onClick={() => setTutorialDraft(null)}>
            Cancel
          </Button>
        </div>
      </fieldset>
    </form>
  )
}
