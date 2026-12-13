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
  const positions = new Map<string, Position>()
  const attachments = new Map<string, Position>()
  if (anchorId) positions.set(anchorId, { x: 0, y: -height * 0.28 })
  const children = ids.filter((id) => id !== anchorId)
  // Allow for the trunk, a hovered cutout (39px), sway (4px) and a small gap.
  const widest = Math.max(0, ...labels.map((label) => label.width))
  const tallest = Math.max(0, ...labels.map((label) => label.height))
  const pitch = Math.max(112, widest * 1.08 + 16)
  const rowHeight = Math.max(145, tallest * 1.08 + 40)
  const trunkClearance = treeWidth * 0.075 + Math.max(52, widest * 0.54 + 12)
  const columns = 5
  children.forEach((id, index) => {
    const row = Math.floor(index / columns)
    const count = Math.min(columns, children.length - row * columns)
    const slot = count === 1 ? 0 : (index % columns) / (count - 1) - 0.5
    // Starting nodes occupy unique horizontal slots, alternating left/right.
    // Adding a root extends the row instead of stacking nodes under other roots.
    const distance = trunkClearance + Math.floor(index / 2) * pitch
    const x = anchorId
      ? slot * Math.max(width * 0.72, (count - 1) * pitch)
      : index % 2
        ? distance
        : -distance
    const phase = [...id].reduce((sum, letter) => sum + letter.charCodeAt(0), 0)
    const sway = Math.sin(time * 0.65 + phase) * 4
    if (anchorId) {
      positions.set(id, {
        x: x + sway,
        y:
          Math.max(height * 0.12, -height * 0.28 + tallest * 1.08 + 16) +
          Math.abs(slot) * 50 +
          row * rowHeight
      })
    } else {
      const canopyX = Math.sign(x) * Math.min(Math.abs(x), treeWidth * 0.4)
      const canopyY = tree.y + tree.height * 0.45
      attachments.set(id, { x: canopyX, y: canopyY })
      positions.set(id, { x: x + sway, y: canopyY + 110 })
    }
  })
  return { tree, positions, attachments }
}
