import { useEffect, useRef, useState, type JSX } from 'react'
import { createPortal } from 'react-dom'
import './MediaViewer.css'

type Props = {
  kind: 'image' | 'video'
  src: string
  label: string
  startTime: number
  onClose: (time?: number) => void
}

export default function MediaViewer({ kind, src, label, startTime, onClose }: Props): JSX.Element {
  const dialog = useRef<HTMLDialogElement>(null)
  const video = useRef<HTMLVideoElement>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const element = dialog.current
    element?.showModal()
    return () => element?.close()
  }, [])
  function close(): void {
    video.current?.pause()
    dialog.current?.close()
    onClose(video.current?.currentTime)
  }
  return createPortal(
    <dialog
      ref={dialog}
      className="media-viewer"
      aria-label={label}
      onCancel={(event) => {
        event.preventDefault()
        event.stopPropagation()
        close()
      }}
    >
      <button
        type="button"
        className="media-viewer-close"
        aria-label="Close full-screen media"
        autoFocus
        onClick={close}
      >
        × Close
      </button>
      {failed ? (
        <p role="alert">This media could not be opened. Check the shared folder and try again.</p>
      ) : kind === 'image' ? (
        <img src={src} alt={label} onError={() => setFailed(true)} />
      ) : (
        <video
          ref={video}
          src={src}
          controls
          autoPlay
          playsInline
          onLoadedMetadata={() => {
            if (video.current) video.current.currentTime = startTime
          }}
          onError={() => setFailed(true)}
        />
      )}
    </dialog>,
    document.body
  )
}
