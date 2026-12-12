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
  // Allow for the trunk, a hovered cutout (39px), sway (4px) and a small gap.
  const trunkClearance = treeWidth * 0.075 + 52
  const columns = Math.max(2, Math.floor((width * 0.8) / 150))
  children.forEach((id, index) => {
    const row = Math.floor(index / columns)
    const count = Math.min(columns, children.length - row * columns)
    const slot = count === 1 ? 0 : (index % columns) / (count - 1) - 0.5
    // Starting nodes occupy unique horizontal slots, alternating left/right.
    // Adding a root extends the row instead of stacking nodes under other roots.
    const distance = trunkClearance + Math.floor(index / 2) * 112
    const x = anchorId
      ? slot * Math.max(width * 0.72, (count - 1) * 112)
      : index % 2
        ? distance
        : -distance
    const phase = [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0)
    const sway = Math.sin(time * 0.65 + phase) * 4
    if (anchorId) {
      positions.set(id, { x: x + sway, y: height * 0.12 + Math.abs(slot) * 50 + row * 145 })
    } else {
      const canopyX = Math.sign(x) * Math.min(Math.abs(x), treeWidth * 0.4)
      const canopyY = tree.y + tree.height * 0.45
      attachments.set(id, { x: canopyX, y: canopyY })
      positions.set(id, { x: x + sway, y: canopyY + 110 })
    }
  })
  return { tree, positions, attachments }
}
