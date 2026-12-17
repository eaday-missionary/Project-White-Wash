import type { Position } from '@expertrees/core'

export type TreePosition = Position & { scale?: number }

export interface HangingLayout {
  tree: { x: number; y: number; width: number; height: number }
  positions: Map<string, TreePosition>
  scale: number
}

// Fit rows to the leaf silhouette of Tree.png. Random node IDs seed slot
// selection, so adding a node leaves its neighbours in place until capacity.
function canopy(
  tree: HangingLayout['tree'],
  ids: readonly string[],
  width: number,
  height: number
): HangingLayout {
  const positions = new Map<string, TreePosition>()
  const slots: Position[] = []
  let scale = 1
  if (!tree.width) return { tree, positions, scale }
  while (slots.length < ids.length) {
    slots.length = 0
    const dx = (Math.max(width, 100) * 1.08 + 18) * scale
    const dy = (Math.max(height, 72) * 1.08 + 18) * scale
    const rows = Math.floor((tree.height * 0.51) / dy)
    for (let row = 0; row < rows; row++) {
      const y = 0.31 + ((row - (rows - 1) / 2) * dy) / tree.height
      const span = Math.min(0.88, 0.17 + 2 * y, 1.76 - 2.25 * y)
      const count = Math.floor((tree.width * span) / dx)
      for (let col = 0; col < count; col++) {
        slots.push({ x: (col - (count - 1) / 2) * dx, y: tree.y + y * tree.height })
      }
    }
    if (slots.length < ids.length) scale *= 0.9
  }
  for (const id of ids) {
    let hash = 2166136261
    for (const ch of id) hash = Math.imul(hash ^ ch.charCodeAt(0), 16777619)
    const index = (hash >>> 0) % slots.length
    const slot = slots[index]
    const last = slots.pop()!
    if (index < slots.length) slots[index] = last
    positions.set(id, {
      scale,
      x: slot.x + (((hash >>> 8) % 11) - 5) * scale,
      y: slot.y + (((hash >>> 16) % 11) - 5) * scale
    })
  }
  return { tree, positions, scale }
}

// Coordinates are in the engine's world space, so camera pan and zoom apply to
// the artwork, node hit targets and editor overlays together.
export function hangingTreeLayout(
  ids: readonly string[],
  anchorId: string | undefined,
  width: number,
  height: number,
  labels: readonly { width: number; height: number }[] = []
): HangingLayout {
  const treeWidth = Math.min(width * 0.94, height * 1.42)
  const tree = {
    x: -treeWidth / 2,
    y: -height * 0.46,
    width: treeWidth,
    height: (treeWidth * 2) / 3
  }
  const positions = new Map<string, TreePosition>()
  const children = ids.filter((id) => id !== anchorId)
  const widest = Math.max(0, ...labels.map((label) => label.width))
  const tallest = Math.max(0, ...labels.map((label) => label.height))
  if (!anchorId) return canopy(tree, children, widest, tallest)
  positions.set(anchorId, { x: 0, y: 0 })
  // The chord between neighbours must leave room for both labels and hover.
  const spacing = Math.hypot(Math.max(72, widest), Math.max(72, tallest)) * 1.08 + 24
  const radius = Math.max(
    160,
    Math.min(width, height) * 0.32,
    spacing,
    children.length > 1 ? spacing / (2 * Math.sin(Math.PI / children.length)) : 0
  )
  children.forEach((id, index) => {
    const angle = -Math.PI / 2 + (index * Math.PI * 2) / children.length
    positions.set(id, {
      x: Math.cos(angle) * radius,
      y: Math.sin(angle) * radius
    })
  })
  return { tree, positions, scale: 1 }
}
