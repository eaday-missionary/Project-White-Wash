import createGraph from 'ngraph.graph'
import createLayout from 'ngraph.forcelayout'
import type { WebData, WebLink, WebNode } from './sampleData'

export interface PositionedNode extends WebNode {
  x: number
  y: number
  z: number
}

export interface SettledWeb {
  nodes: PositionedNode[]
  links: WebLink[]
  radius: number
}

/** Bounded initialization only: the renderer never runs a physics simulation. */
export function settleGraph(data: WebData): SettledWeb {
  const graph = createGraph()
  const ids = new Set(data.nodes.map((node) => node.id))
  if (ids.size !== data.nodes.length) throw new Error('The Web requires unique node IDs.')
  data.nodes.forEach((node) => graph.addNode(node.id))
  data.links.forEach((link) => {
    if (!ids.has(link.source) || !ids.has(link.target))
      throw new Error('Unknown Web link endpoint.')
    if (!link.decorative) graph.addLink(link.source, link.target)
  })
  const layout = createLayout(graph, {
    dimensions: 3,
    springLength: 130,
    springCoefficient: 0.0007,
    gravity: -8,
    dragCoefficient: 0.035,
    theta: 0.8
  })
  data.nodes.forEach((node) => {
    if (node.position) {
      layout.setNodePosition(node.id, ...node.position)
      layout.pinNode(graph.getNode(node.id)!, true)
    }
  })
  try {
    for (let step = 0; step < 900; step++) {
      if (layout.step() && step > 220) break
    }
    const nodes = data.nodes.map((node) => {
      const position = layout.getNodePosition(node.id)
      return { ...node, x: position.x, y: position.y, z: position.z ?? 0 }
    })
    const links = data.links.map((link) => ({ ...link }))
    return { nodes, links, radius: Math.max(65, ...nodes.map((n) => Math.hypot(n.x, n.y, n.z))) }
  } finally {
    layout.dispose()
    graph.clear()
  }
}
