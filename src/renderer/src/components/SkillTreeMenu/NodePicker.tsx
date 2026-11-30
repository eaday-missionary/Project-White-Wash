import type { JSX } from 'react'
import SelectField from '../ui/SelectField'
import type { SkillTreeNode } from './skillTreeGraph'

interface Props {
  roots: readonly SkillTreeNode[]
  value: string | null
  disabled?: boolean
  onChange: (node: SkillTreeNode | null) => void
}

export default function NodePicker({ roots, value, disabled, onChange }: Props): JSX.Element {
  const nodes = new Map<string, SkillTreeNode>()
  const options = [{ value: '', label: 'All Nodes' }]
  function visit(items: readonly SkillTreeNode[], prefix: string, nested: boolean): void {
    for (const [index, node] of items.entries()) {
      const last = index === items.length - 1
      nodes.set(node.id, node)
      options.push({
        value: node.id,
        label: `${prefix}${nested ? (last ? '└─ ' : '├─ ') : ''}${node.label}`
      })
      visit(
        node.children ?? [],
        `${prefix}${nested ? (last ? '\u00a0\u00a0\u00a0' : '│\u00a0\u00a0') : ''}`,
        true
      )
    }
  }
  visit(roots, '', false)

  return (
    <div className="tree-items__node-picker">
      <SelectField
        label="Nodes"
        value={value ?? ''}
        disabled={disabled}
        options={options}
        onChange={(event) => onChange(nodes.get(event.target.value) ?? null)}
      />
    </div>
  )
}
