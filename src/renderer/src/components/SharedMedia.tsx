import {
  useEffect,
  useState,
  type ImgHTMLAttributes,
  type VideoHTMLAttributes,
  type JSX
} from 'react'

type Props = {
  kind: 'video' | 'image'
  attributes: ImgHTMLAttributes<HTMLImageElement> | VideoHTMLAttributes<HTMLVideoElement>
}
function SharedMedia({ kind, attributes }: Props): JSX.Element {
  const [state, setState] = useState('checking')
  const [retry, setRetry] = useState(0)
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
            onError={() => setState('pending')}
          />
        ) : (
          <video
            {...(attributes as VideoHTMLAttributes<HTMLVideoElement>)}
            onError={() => setState('pending')}
          />
        ))}
    </div>
  )
}
export function SharedImage(props: ImgHTMLAttributes<HTMLImageElement>): JSX.Element {
  return <SharedMedia kind="image" attributes={props} />
}
export function SharedVideo(props: VideoHTMLAttributes<HTMLVideoElement>): JSX.Element {
  return <SharedMedia kind="video" attributes={props} />
}
