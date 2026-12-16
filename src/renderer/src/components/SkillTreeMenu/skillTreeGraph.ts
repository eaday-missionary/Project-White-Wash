import type { SkillGraph } from '@expertrees/core'
import type { Tutorial } from '../../types/resources'

export type SkillNodeKind = 'normal' | 'information' | 'hybrid'

export type InformationBlock =
  | { kind: 'text' | 'link' | 'image' | 'video'; value: string }
  | { kind: 'file'; value: import('../../../../shared/office').FileAttachment }

export interface Information {
  format: 'information'
  title: string
  blocks: InformationBlock[]
}

// Accepted for reading existing records and recovering drafts only.
export type LegacySteps = (
  | string
  | {
      body: string
      links?: string[]
      videoFiles?: string[]
      imageFiles?: string[]
    }
)[]

export type SkillNodeInformation =
  | { format: 'tutorial'; tutorial: Tutorial }
  | Information
  | { format: 'timeline'; steps: LegacySteps }

export function asInformation(steps: LegacySteps): Information {
  const blocks: InformationBlock[] = []
  for (const saved of steps) {
    const step = typeof saved === 'string' ? { body: saved } : saved
    blocks.push({ kind: 'text', value: step.body })
    for (const value of step.links ?? []) blocks.push({ kind: 'link', value })
    for (const value of step.videoFiles ?? []) blocks.push({ kind: 'video', value })
    for (const value of step.imageFiles ?? []) blocks.push({ kind: 'image', value })
  }
  return { format: 'information', title: '', blocks }
}

export interface SkillTreeNode {
  id: string
  label: string
  information?: SkillNodeInformation
  children?: readonly SkillTreeNode[]
}

export const MAX_NODE_NAME = 50
export const MAX_CHILDREN = 15

export function getNodeKind(node: SkillTreeNode): SkillNodeKind {
  if (!node.information) return 'normal'
  return node.children?.length ? 'hybrid' : 'information'
}

export interface SkillTreeDefinition {
  id: string
  label: string
  roots: readonly SkillTreeNode[]
}

export function skillNodeId(id: string): string {
  return JSON.stringify(['node', id])
}

export function indexSkillNodes(roots: readonly SkillTreeNode[]): Map<string, SkillTreeNode> {
  const nodes = new Map<string, SkillTreeNode>()
  function visit(items: readonly SkillTreeNode[]): void {
    for (const item of items) {
      nodes.set(skillNodeId(item.id), item)
      if (item.children) visit(item.children)
    }
  }
  visit(roots)
  return nodes
}

export function updateSkillLevel(
  roots: readonly SkillTreeNode[],
  parentId: string | null,
  update: (nodes: readonly SkillTreeNode[]) => readonly SkillTreeNode[]
): readonly SkillTreeNode[] {
  if (parentId === null) return update(roots)
  return roots.map((node) => {
    if (skillNodeId(node.id) === parentId) {
      const previous = node.children ?? []
      const children = update(previous)
      // Re-saving an autosaved child is allowed even when the branch is full.
      if (children.length > MAX_CHILDREN && children.length > previous.length)
        throw Error(`A node can have at most ${MAX_CHILDREN} branches.`)
      return { ...node, children }
    }
    if (!node.children?.length) return node
    return { ...node, children: updateSkillLevel(node.children, parentId, update) }
  })
}

export function createSkillGraph(
  { id, label, roots }: SkillTreeDefinition,
  branchColor: string
): SkillGraph {
  const graph: SkillGraph = { id, label, nodes: [], edges: [] }
  const informationStyle = { color: '#f5f5f5', glowColor: '#f5f5f5' }

  function addLevel(items: readonly SkillTreeNode[], depth: number, parentId?: string): void {
    for (const item of items) {
      const { id, label, children = [] } = item
      const nodeId = skillNodeId(id)
      if (getNodeKind(item) === 'information') {
        graph.nodes.push({
          id: nodeId,
          label,
          depth,
          parentId,
          style: { ...informationStyle, size: 24 }
        })
        continue
      }
      const anchorId = JSON.stringify(['anchor', id])
      const childIds = children.map((child) => skillNodeId(child.id))
      graph.nodes.push({
        id: nodeId,
        label,
        depth,
        parentId,
        childIds: [anchorId, ...childIds],
        style: item.information ? informationStyle : undefined
      })

      // Expertrees renders edges between nodes in the same view. Keep a copy of
      // the selected node inside its own view to connect it to the next level.
      graph.nodes.push({
        id: anchorId,
        label,
        depth: depth + 1,
        parentId: nodeId,
        position: { x: 0, y: 0 },
        style: { color: '#ffffff', glowColor: '#ffffff', size: 20 }
      })

      for (const childId of childIds) {
        graph.edges.push({
          id: childId,
          source: anchorId,
          target: childId,
          directed: false,
          style: { color: branchColor }
        })
      }

      addLevel(children, depth + 1, nodeId)
    }
  }

  addLevel(roots, 0)
  return graph
}
