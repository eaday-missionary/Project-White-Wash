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
  time = 0,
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
  positions.set(anchorId, { x: 0, y: -height * 0.28 })
  const pitch = Math.max(112, widest * 1.08 + 16)
  const rowHeight = Math.max(145, tallest * 1.08 + 40)
  const columns = 5
  children.forEach((id, index) => {
    const row = Math.floor(index / columns)
    const count = Math.min(columns, children.length - row * columns)
    const slot = count === 1 ? 0 : (index % columns) / (count - 1) - 0.5
    const x = slot * Math.max(width * 0.72, (count - 1) * pitch)
    const phase = [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0)
    const sway = Math.sin(time * 0.65 + phase) * 4
    positions.set(id, {
      x: x + sway,
      y:
        Math.max(height * 0.12, -height * 0.28 + tallest * 1.08 + 16) +
        Math.abs(slot) * 50 +
        row * rowHeight
    })
  })
  return { tree, positions, scale: 1 }
}
