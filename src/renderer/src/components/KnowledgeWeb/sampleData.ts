import type { Information } from '../SkillTreeMenu/skillTreeGraph'

export interface WebNode {
  id: string
  name: string
  information?: Information
  color?: string
  parentId?: string
  position?: [number, number, number]
  /** Fixed direction toward the creator, used to orient the new node plane. */
  connectionDirection?: [number, number, number]
  importance: number
}

export interface WebLink {
  source: string
  target: string
  decorative?: boolean
}

export interface WebData {
  nodes: readonly WebNode[]
  links: readonly WebLink[]
}

export const sampleData: WebData = {
  nodes: [{ id: 'starting-node', name: 'Starting node', importance: 2, position: [0, 0, 0] }],
  links: []
}
