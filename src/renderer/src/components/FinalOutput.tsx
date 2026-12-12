import { useState, type JSX } from 'react'

export default function FinalOutput({
  text,
  label = 'Final ticket output',
  empty = 'Generate tickets to create the final output.'
}: {
  text: string
  label?: string
  empty?: string
}): JSX.Element {
  const [message, setMessage] = useState('')
  if (!text) return <p className="planner-empty">{empty}</p>
  return (
    <div className="planner-final-output">
      <div className="planner-toolbar">
        <button
          onClick={() => {
            void navigator.clipboard.writeText(text).then(
              () => setMessage('Text copied.'),
              () => setMessage('Unable to copy. Select the text below and copy it.')
            )
          }}
        >
          Copy text
        </button>
      </div>
      {message && <p role="status">{message}</p>}
      <textarea aria-label={label} readOnly value={text} spellCheck={false} rows={32} />
    </div>
  )
}
