import type { Position } from '@expertrees/core'

export interface HangingLayout {
  tree: { x: number; y: number; width: number; height: number }
  positions: Map<string, Position>
  attachments: Map<string, Position>
}

// Coordinates are in the engine's world space, so camera pan and zoom apply to
// the artwork, node hit targets and editor overlays together.
export function hangingTreeLayout(
  ids: readonly string[],
  anchorId: string | undefined,
  width: number,
  height: number,
  time = 0
): HangingLayout {
  const treeWidth = Math.min(width * 0.94, height * 1.42)
  const tree = {
    x: -treeWidth / 2,
    y: -height * 0.46,
    width: treeWidth,
    height: (treeWidth * 2) / 3
  }
  const positions = new Map<string, Position>()
  const attachments = new Map<string, Position>()
  if (anchorId) positions.set(anchorId, { x: 0, y: -height * 0.28 })
  const children = ids.filter((id) => id !== anchorId)
  // Reserve the trunk silhouette plus the largest hovered node, border and sway.
  const trunkClearance = treeWidth * 0.11 + 64
  const outerX = Math.max(trunkClearance, treeWidth * 0.41)
  const sideColumns = Math.max(1, Math.floor((outerX - trunkClearance) / 150) + 1)
  const columns = anchorId ? Math.max(2, Math.floor((width * 0.8) / 150)) : sideColumns * 2
  children.forEach((id, index) => {
    const row = Math.floor(index / columns)
    const count = Math.min(columns, children.length - row * columns)
    const slot = count === 1 ? 0 : (index % columns) / (count - 1) - 0.5
    const column = index % columns
    const leftCount = Math.ceil(count / 2)
    const left = column < leftCount
    const sideCount = left ? leftCount : count - leftCount
    const sideIndex = left ? column : column - leftCount
    const distance =
      sideCount === 1
        ? Math.max(trunkClearance, treeWidth * 0.29)
        : trunkClearance + (sideIndex / (sideCount - 1)) * (outerX - trunkClearance)
    const x = anchorId ? slot * width * 0.72 : left ? -distance : distance
    const phase = [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0)
    const sway = Math.sin(time * 0.65 + phase) * 4
    if (anchorId) {
      positions.set(id, { x: x + sway, y: height * 0.12 + Math.abs(slot) * 50 + row * 145 })
    } else {
      const canopyY = tree.y + tree.height * (0.52 - Math.abs(slot) * 0.2)
      attachments.set(id, { x, y: canopyY })
      positions.set(id, { x: x + sway, y: canopyY + 110 + row * 145 })
    }
  })
  return { tree, positions, attachments }
}
