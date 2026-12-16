import MediaViewer from './MediaViewer'
import {
  useEffect,
  useRef,
  useState,
  type ImgHTMLAttributes,
  type VideoHTMLAttributes,
  type JSX
} from 'react'

type Props = {
  kind: 'video' | 'image'
  expandable?: boolean
  attributes: ImgHTMLAttributes<HTMLImageElement> | VideoHTMLAttributes<HTMLVideoElement>
}
function SharedMedia({ kind, attributes, expandable }: Props): JSX.Element {
  const [state, setState] = useState('checking')
  const [retry, setRetry] = useState(0)
  const [viewer, setViewer] = useState<{ time: number } | null>(null)
  const previewVideo = useRef<HTMLVideoElement | null>(null)
  const label =
    kind === 'image' ? (attributes as ImgHTMLAttributes<HTMLImageElement>).alt || 'Image' : 'Video'

  const src = typeof attributes.src === 'string' ? attributes.src : ''
  useEffect(() => {
    let active = true
    queueMicrotask(() => {
      if (active) setState('checking')
    })
    const timer = setTimeout(() => {
      if (active) setState('pending')
    }, 1000)
    try {
      const name = decodeURIComponent(new URL(src).pathname.slice(1))
      void window.api.content
        .mediaCheck(kind, name)
        .then((value) => {
          if (active) setState(value)
        })
        .catch(() => {
          if (active) setState('pending')
        })
    } catch {
      queueMicrotask(() => {
        if (active) setState('missing')
      })
    }
    return () => {
      active = false
      clearTimeout(timer)
    }
  }, [kind, src, retry])
  useEffect(() => {
    if (state !== 'missing' && state !== 'pending') return
    const timer = setTimeout(() => setRetry((n) => n + 1), 15000)
    return () => clearTimeout(timer)
  }, [state, retry])
  return (
    <div>
      {state === 'checking' && <p role="status">Checking shared media…</p>}
      {state === 'pending' && (
        <p role="status">
          This file has not been synced yet. Please check your network connection and wait for the
          download to complete.
        </p>
      )}
      {state === 'missing' && (
        <p role="alert">
          This file is not available in the shared folder yet. Check the selected OneDrive folder
          and allow the other computer to finish syncing.
        </p>
      )}
      {state !== 'ready' && <button onClick={() => setRetry((n) => n + 1)}>Retry media</button>}
      {(state === 'ready' || state === 'pending') &&
        (kind === 'image' ? (
          <img
            {...(attributes as ImgHTMLAttributes<HTMLImageElement>)}
            className={`${attributes.className ?? ''} ${expandable ? 'media-expandable' : ''}`}
            role={expandable ? 'button' : attributes.role}
            tabIndex={expandable ? 0 : attributes.tabIndex}
            aria-label={expandable ? `Open ${label} full screen` : attributes['aria-label']}
            onClick={
              expandable
                ? () => setViewer({ time: 0 })
                : (attributes as ImgHTMLAttributes<HTMLImageElement>).onClick
            }
            onKeyDown={
              expandable
                ? (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault()
                      setViewer({ time: 0 })
                    }
                  }
                : (attributes as ImgHTMLAttributes<HTMLImageElement>).onKeyDown
            }
            onError={() => setState('pending')}
          />
        ) : (
          <video
            {...(attributes as VideoHTMLAttributes<HTMLVideoElement>)}
            className={`${attributes.className ?? ''} ${expandable ? 'media-expandable' : ''}`}
            onClick={
              expandable
                ? (event) => {
                    const preview = event.currentTarget
                    preview.pause()
                    previewVideo.current = preview
                    setViewer({ time: preview.currentTime })
                  }
                : (attributes as VideoHTMLAttributes<HTMLVideoElement>).onClick
            }
            onError={() => setState('pending')}
          />
        ))}
      {expandable && kind === 'video' && (state === 'ready' || state === 'pending') && (
        <button
          type="button"
          className="media-expand-button"
          onClick={(event) => {
            const preview = event.currentTarget.parentElement?.querySelector('video')
            preview?.pause()
            previewVideo.current = preview ?? null
            setViewer({ time: preview?.currentTime ?? 0 })
          }}
        >
          Open video full screen
        </button>
      )}
      {viewer && (
        <MediaViewer
          kind={kind}
          src={src}
          label={label}
          startTime={viewer.time}
          onClose={(time) => {
            if (previewVideo.current && time !== undefined) previewVideo.current.currentTime = time
            previewVideo.current = null
            setViewer(null)
          }}
        />
      )}
    </div>
  )
}
export function SharedImage(
  props: ImgHTMLAttributes<HTMLImageElement> & { expandable?: boolean }
): JSX.Element {
  const { expandable, ...attributes } = props
  return <SharedMedia kind="image" attributes={attributes} expandable={expandable} />
}
export function SharedVideo(
  props: VideoHTMLAttributes<HTMLVideoElement> & { expandable?: boolean }
): JSX.Element {
  const { expandable, ...attributes } = props
  return <SharedMedia kind="video" attributes={attributes} expandable={expandable} />
}
