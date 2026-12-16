import { FileFields } from '../FileAttachments'
import { useState, type JSX } from 'react'
import Button from '../ui/Button'
import TextField from '../ui/TextField'
import MediaFields from './MediaFields'
import LinkFields from './LinkFields'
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
  const [importing, setImporting] = useState(false)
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
          min={1}
          value={tutorialDraft.estimatedMinutes}
          onChange={(event) =>
            setTutorialDraft({
              ...tutorialDraft,
              estimatedMinutes: Number(event.target.value)
            })
          }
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

        {tutorialDraft.steps.map((step, index) => (
          <div className="editor-step" key={index}>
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

            <FileFields
              files={step.files}
              onBusyChange={updateImporting}
              onChange={(files) => updateStep(index, { files })}
            />
            <LinkFields
              links={step.links ?? []}
              onChange={(links) => updateStep(index, { links })}
            />
            <MediaFields
              kind="video"
              onBusyChange={updateImporting}
              max={10}
              files={step.videoFiles ?? []}
              onChange={(videoFiles) => updateStep(index, { videoFiles })}
            />
            {allowImages && (
              <MediaFields
                kind="image"
                onBusyChange={updateImporting}
                max={10}
                files={step.imageFiles ?? []}
                onChange={(imageFiles) => updateStep(index, { imageFiles })}
              />
            )}

            <Button
              variant="danger"
              disabled={saving || tutorialDraft.steps.length <= 1}
              onClick={() =>
                setTutorialDraft({
                  ...tutorialDraft,
                  steps: tutorialDraft.steps.filter((_, stepIndex) => stepIndex !== index)
                })
              }
            >
              Remove Step
            </Button>
          </div>
        ))}

        <Button
          variant="secondary"
          onClick={() =>
            setTutorialDraft({
              ...tutorialDraft,
              steps: [
                ...tutorialDraft.steps,
                { title: `Step ${tutorialDraft.steps.length + 1}`, body: '' }
              ]
            })
          }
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
