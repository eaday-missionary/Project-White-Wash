import { useEffect, useRef, useState, type JSX } from 'react'
import TextField from '../ui/TextField'
import TreeSearchPreview from './TreeSearchPreview'
import type { SkillTreeNode } from './skillTreeGraph'

interface Props {
  className: string
  label: string
  placeholder: string
  value: string
  disabled?: boolean
  onChange: (value: string) => void
  match?: SkillTreeNode
  ancestors: readonly SkillTreeNode[]
}

export default function TreeSearchField({
  className,
  label,
  placeholder,
  value,
  disabled,
  onChange,
  match,
  ancestors
}: Props): JSX.Element {
  const container = useRef<HTMLDivElement>(null)
  const [focused, setFocused] = useState(false)

  useEffect(() => {
    if (!focused) return
    const dismiss = (event: PointerEvent): void => {
      if (event.target instanceof Node && !container.current?.contains(event.target)) {
        container.current?.querySelector('input')?.blur()
      }
    }
    document.addEventListener('pointerdown', dismiss, true)
    return () => document.removeEventListener('pointerdown', dismiss, true)
  }, [focused])

  return (
    <div ref={container} className={className}>
      <TextField
        label={label}
        type="search"
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(event.target.value)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(event) => {
          if (event.key === 'Escape') event.currentTarget.blur()
        }}
      />
      {focused && value.trim() && <TreeSearchPreview match={match} ancestors={ancestors} />}
    </div>
  )
}
