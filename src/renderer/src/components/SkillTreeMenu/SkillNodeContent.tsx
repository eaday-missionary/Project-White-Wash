import { useEffect, useRef, useState, type JSX } from 'react'
import TutorialDetails from '../TutorialDetails'
import TutorialForm from '../editor/TutorialForm'
import MediaFields from '../editor/MediaFields'
import LinkFields from '../editor/LinkFields'
import Button from '../ui/Button'
import SelectField from '../ui/SelectField'
import {
  hasRequiredTutorialFields,
  isWebsite,
  imageSource,
  videoSource
} from '../../utils/resources'
import type { Tutorial } from '../../types/resources'
import {
  timelineStep,
  type TimelineStep,
  type SkillNodeInformation,
  type SkillTreeNode
} from './skillTreeGraph'

interface SkillNodeContentProps {
  node: SkillTreeNode
  editing: boolean
  onEdit?: () => void
  onSave: (information: SkillNodeInformation) => void
  onCancel: () => void
  onClose: () => void
}

function ContentEditor({
  node,
  onSave,
  onCancel
}: Pick<SkillNodeContentProps, 'node' | 'onSave' | 'onCancel'>): JSX.Element {
  const content = node.information
  const [format, setFormat] = useState<SkillNodeInformation['format']>(
    content?.format ?? 'tutorial'
  )
  const [tutorial, setTutorial] = useState<Tutorial>(() =>
    content?.format === 'tutorial'
      ? content.tutorial
      : {
          id: node.id,
          title: node.label,
          category: 'Getting Started',
          summary: '',
          estimatedMinutes: 5,
          steps: [{ title: '', body: '' }]
        }
  )
  const [steps, setSteps] = useState<TimelineStep[]>(() =>
    content?.format === 'timeline' ? content.steps.map(timelineStep) : [{ body: '' }]
  )
  const [notice, setNotice] = useState('')
  const [importing, setImporting] = useState(false)

  function updateStep(index: number, patch: Partial<TimelineStep>): void {
    setSteps((current) => current.map((step, i) => (i === index ? { ...step, ...patch } : step)))
  }

  function saveTutorial(): Promise<void> {
    if (!hasRequiredTutorialFields(tutorial)) {
      setNotice('Fill in the title, category, duration, and every step.')
    } else if (
      tutorial.steps.some(
        ({ links = [] }) => links.length > 10 || links.some((link) => !isWebsite(link))
      )
    ) {
      setNotice('Use valid http:// or https:// links (up to 10 per step).')
    } else {
      onSave({
        format: 'tutorial',
        tutorial: { ...tutorial, title: tutorial.title.trim(), category: tutorial.category.trim() }
      })
    }
    return Promise.resolve()
  }

  return (
    <div className="editor-form">
      <SelectField
        label="Content format"
        autoFocus
        value={format}
        disabled={importing}
        options={[
          { value: 'tutorial', label: 'Tutorial' },
          { value: 'timeline', label: 'Timeline' }
        ]}
        onChange={(event) => {
          setNotice('')
          setFormat(event.target.value === 'timeline' ? 'timeline' : 'tutorial')
        }}
      />
      {notice && <p role="alert">{notice}</p>}
      {format === 'tutorial' ? (
        <TutorialForm
          allowImages
          tutorialDraft={tutorial}
          setTutorialDraft={(draft) => (draft ? setTutorial(draft) : onCancel())}
          saveTutorial={saveTutorial}
          saving={false}
          onBusyChange={setImporting}
        />
      ) : (
        <form
          className="editor-form"
          onSubmit={(event) => {
            event.preventDefault()
            if (importing) return
            if (steps.some((step) => !step.body.trim())) {
              setNotice('Enter text for each timeline step.')
              return
            }
            if (
              steps.some(
                ({ links = [] }) => links.length > 10 || links.some((link) => !isWebsite(link))
              )
            ) {
              setNotice('Use valid http:// or https:// links (up to 10 per step).')
              return
            }
            onSave({
              format: 'timeline',
              steps: steps.map((step) => ({ ...step, body: step.body.trim() }))
            })
          }}
        >
          <fieldset className="resource-editor editor-form" disabled={importing}>
            {steps.map((step, index) => (
              <div className="editor-step" key={index}>
                <label className="editor-field">
                  Step {index + 1}
                  <textarea
                    required
                    value={step.body}
                    onChange={(event) => {
                      const value = event.target.value
                      updateStep(index, { body: value })
                    }}
                  />
                </label>
                <LinkFields
                  links={step.links ?? []}
                  onChange={(links) => updateStep(index, { links })}
                />
                <MediaFields
                  kind="video"
                  max={10}
                  files={step.videoFiles ?? []}
                  onChange={(videoFiles) => updateStep(index, { videoFiles })}
                  onBusyChange={setImporting}
                />
                <MediaFields
                  kind="image"
                  max={10}
                  files={step.imageFiles ?? []}
                  onChange={(imageFiles) => updateStep(index, { imageFiles })}
                  onBusyChange={setImporting}
                />
                <Button
                  variant="danger"
                  disabled={steps.length === 1}
                  onClick={() => setSteps((current) => current.filter((_, i) => i !== index))}
                >
                  Remove Step
                </Button>
              </div>
            ))}
            <div className="ui-inline-actions">
              <Button
                variant="secondary"
                onClick={() => setSteps((current) => [...current, { body: '' }])}
              >
                + Add Step
              </Button>
              <Button type="submit">Save Timeline</Button>
              <Button variant="secondary" onClick={onCancel}>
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
  editing,
  onEdit,
  onSave,
  onCancel,
  onClose
}: SkillNodeContentProps): JSX.Element {
  const content = node.information
  const [fullscreen, setFullscreen] = useState(false)
  const panel = useRef<HTMLElement>(null)
  useEffect(() => {
    if (!editing) panel.current?.focus({ preventScroll: true })
  }, [editing])
  return (
    <aside
      ref={panel}
      tabIndex={-1}
      className={`skill-tree-menu__content${fullscreen ? ' skill-tree-menu__content--fullscreen' : ''}`}
      aria-label={`${node.label} information`}
    >
      <header className="skill-tree-menu__content-header">
        <h2>{node.label}</h2>
        <div className="ui-inline-actions">
          {!editing && onEdit && (
            <Button variant="secondary" onClick={onEdit}>
              {content ? 'Edit content' : 'Add content'}
            </Button>
          )}
          <Button variant="secondary" onClick={() => setFullscreen((current) => !current)}>
            {fullscreen ? 'Exit full screen' : 'Full screen'}
          </Button>
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
        </div>
      </header>
      {editing ? (
        <ContentEditor node={node} onSave={onSave} onCancel={onCancel} />
      ) : content?.format === 'tutorial' ? (
        <TutorialDetails tutorial={content.tutorial} />
      ) : content?.format === 'timeline' ? (
        <ol className="skill-tree-menu__timeline" aria-label="Timeline">
          {content.steps.map((savedStep, index) => {
            const step = timelineStep(savedStep)
            return (
              <li key={index}>
                {index > 0 && <span aria-hidden="true">↓</span>}
                <div className="ui-card">
                  <div>{step.body}</div>
                  <div className="step-attachments">
                    {(step.links ?? []).map((link, i) => (
                      <a
                        key={i}
                        className="resource-action"
                        href={link}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {link}
                      </a>
                    ))}
                    {(step.videoFiles ?? []).map((file, i) => (
                      <video
                        key={`${file}-${i}`}
                        className="tutorial-video"
                        controls
                        preload="metadata"
                        src={videoSource(file)}
                      />
                    ))}
                    {(step.imageFiles ?? []).map((file, i) => (
                      <img
                        key={`${file}-${i}`}
                        className="tutorial-image"
                        src={imageSource(file)}
                        alt={file}
                      />
                    ))}
                  </div>
                </div>
              </li>
            )
          })}
        </ol>
      ) : (
        <p className="resource-muted">No content yet.</p>
      )}
    </aside>
  )
}
