import { SharedImage, SharedVideo } from './SharedMedia'
import type { JSX, ReactNode } from 'react'
import type { Tutorial } from '../types/resources'
import { imageSource, videoSource } from '../utils/resources'
import Card from './ui/Card'

export default function TutorialDetails({
  tutorial,
  action
}: {
  tutorial?: Tutorial
  action?: ReactNode
}): JSX.Element {
  return (
    <Card
      title={tutorial?.title ?? 'No tutorial selected'}
      description={tutorial?.summary}
      action={action}
    >
      {tutorial && (
        <div className="tutorial-content">
          <p className="resource-muted">
            {tutorial.category} · Estimated time: {tutorial.estimatedMinutes} minutes
          </p>

          {(tutorial.imageFiles ?? []).map((file) => (
            <SharedImage key={file} className="tutorial-image" src={imageSource(file)} alt={file} />
          ))}

          <h3>Step-by-step instructions</h3>

          {tutorial.steps.map((step, index) => (
            <details key={`${tutorial.id}-${index}`} className="tutorial-step" open={index === 0}>
              <summary>
                <span className="step-number">{String(index + 1).padStart(2, '0')}</span>
                {step.title}
              </summary>

              <div className="step-body">{step.body}</div>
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
                  <SharedVideo
                    key={`${file}-${i}`}
                    className="tutorial-video"
                    controls
                    preload="metadata"
                    src={videoSource(file)}
                  />
                ))}
                {(step.imageFiles ?? []).map((file) => (
                  <SharedImage
                    key={file}
                    className="tutorial-image"
                    src={imageSource(file)}
                    alt={file}
                  />
                ))}
              </div>
            </details>
          ))}

          {tutorial.videoFile && (
            <section className="tutorial-video-section">
              <h3>Training Video</h3>

              <SharedVideo
                key={tutorial.videoFile}
                className="tutorial-video"
                controls
                preload="metadata"
                src={videoSource(tutorial.videoFile)}
              >
                Your system cannot play this video.
              </SharedVideo>
            </section>
          )}
        </div>
      )}
    </Card>
  )
}
