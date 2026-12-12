import type { JSX } from 'react'

type Props = {
  label: string
  up: string
  down: string
  checked: boolean
  onChange: (down: boolean) => void
}

export default function VerticalSwitch({ label, up, down, checked, onChange }: Props): JSX.Element {
  return (
    <button
      type="button"
      className="planner-switch"
      role="switch"
      aria-label={label}
      aria-checked={checked}
      aria-description={checked ? down : up}
      onClick={() => onChange(!checked)}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
        event.preventDefault()
        const next = event.key === 'ArrowDown'
        if (next !== checked) onChange(next)
      }}
    >
      <span className="planner-switch-track" aria-hidden="true" />
      <span className={!checked ? 'active' : ''}>{up}</span>
      <span className={checked ? 'active' : ''}>{down}</span>
    </button>
  )
}
