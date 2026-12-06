import type { WebData, WebNode } from './sampleData'

/** All topics share a single graph; links never imply a nested page. */
export function addConnectedNode(data: WebData, sourceId: string): WebData {
  const source = data.nodes.find((node) => node.id === sourceId)
  if (!source) return data
  const origin = source.position ?? [0, 0, 0]
  let position: [number, number, number] | undefined
  // Fixed distance range; rejection sampling prevents overlap with existing topics.
  for (let attempt = 0; attempt < 2000; attempt++) {
    const z = Math.random() * 2 - 1
    const angle = Math.random() * Math.PI * 2
    const distance = 600 + Math.random() * 1000
    const ring = Math.sqrt(1 - z * z)
    const candidate: [number, number, number] = [
      origin[0] + Math.cos(angle) * ring * distance,
      origin[1] + Math.sin(angle) * ring * distance,
      origin[2] + z * distance
    ]
    if (
      data.nodes.every((node) => {
        const p = node.position ?? [0, 0, 0]
        return Math.hypot(candidate[0] - p[0], candidate[1] - p[1], candidate[2] - p[2]) >= 600
      })
    ) {
      position = candidate
      break
    }
  }
  if (!position) throw new Error('No clear space nearby. Try adding from another node.')
  const node: WebNode = {
    id: crypto.randomUUID(),
    name: 'New node',
    importance: 2,
    position,
    connectionDirection: [origin[0] - position[0], origin[1] - position[1], origin[2] - position[2]]
  }
  return {
    nodes: [...data.nodes, node],
    links: [...data.links, { source: sourceId, target: node.id }]
  }
}

export function deleteNode(data: WebData, id: string): WebData {
  const neighbors = [
    ...new Set(
      data.links
        .filter((link) => link.source === id || link.target === id)
        .map((link) => (link.source === id ? link.target : link.source))
    )
  ]
  const links = data.links.filter((link) => link.source !== id && link.target !== id)
  // Keep the shared web connected when removing a junction; never delete its other topics.
  for (const neighbor of neighbors.slice(1)) {
    if (
      !links.some(
        (link) =>
          (link.source === neighbors[0] && link.target === neighbor) ||
          (link.target === neighbors[0] && link.source === neighbor)
      )
    )
      links.push({ source: neighbors[0], target: neighbor })
  }
  return { nodes: data.nodes.filter((node) => node.id !== id), links }
}

export function renameNode(data: WebData, id: string, name: string, color?: string): WebData {
  const trimmed = name.trim()
  if (!trimmed) return data
  return {
    ...data,
    nodes: data.nodes.map((node) =>
      node.id === id
        ? { ...node, name: trimmed, ...(color && /^#[0-9a-f]{6}$/i.test(color) ? { color } : {}) }
        : node
    )
  }
}
