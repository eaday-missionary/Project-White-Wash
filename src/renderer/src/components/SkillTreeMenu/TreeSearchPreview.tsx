import type { JSX } from 'react'
import { skillNodeId, type SkillTreeNode } from './skillTreeGraph'

interface Props {
  match?: SkillTreeNode
  ancestors: readonly SkillTreeNode[]
}

export default function TreeSearchPreview({ match, ancestors }: Props): JSX.Element {
  function previewBranch(node: SkillTreeNode, includeChildren = true): JSX.Element {
    return (
      <li key={node.id}>
        <span
          aria-current={
            match && skillNodeId(node.id) === skillNodeId(match.id) ? 'true' : undefined
          }
        >
          {node.label}
        </span>
        {includeChildren && !!node.children?.length && (
          <ul>{node.children.map((child) => previewBranch(child, false))}</ul>
        )}
      </li>
    )
  }

  return (
    <aside className="skill-tree-menu__search-preview" aria-label="Search result tree">
      {match ? (
        <>
          <p>
            {match.label} · Level {ancestors.length}
          </p>
          <ul className="skill-tree-menu__mini-tree">
            <li>
              <span>Tree of Wisdom</span>
              {ancestors.slice(0, -1).reduceRight<JSX.Element>(
                (branch, node) => (
                  <ul>
                    <li>
                      <span>{node.label}</span>
                      {branch}
                    </li>
                  </ul>
                ),
                <ul>{previewBranch(match)}</ul>
              )}
            </li>
          </ul>
        </>
      ) : (
        <p role="status">No nodes match your search.</p>
      )}
    </aside>
  )
}
