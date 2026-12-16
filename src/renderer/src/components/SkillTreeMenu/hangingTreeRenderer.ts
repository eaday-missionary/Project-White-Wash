import type {
  CanvasRenderer,
  ForceLayout,
  InteractionController,
  Position,
  RenderState,
  SkillEdge,
  SkillNode
} from '@expertrees/core'
import type { InternalNodeState } from '@expertrees/core'
import treeUrl from '../../../program_media/vines/Tree.png'
import { hangingTreeLayout, type HangingLayout } from './hangingTreeLayout'
import {
  NODE_RADIUS,
  NODE_SIZE,
  nodeCutout,
  LABEL_FONT,
  LINE_HEIGHT,
  measureNodeLabel
} from './nodeCutouts'

interface HangingEngine {
  _layout: ForceLayout
  _renderer: CanvasRenderer
  _interaction: InteractionController
}

interface BackgroundRenderer {
  _renderBgStars: (context: CanvasRenderingContext2D, w: number, h: number, time: number) => void
}

interface NodeRenderer {
  _drawNode: (
    context: CanvasRenderingContext2D,
    node: SkillNode,
    position: Position,
    state: InternalNodeState,
    alpha: number,
    zoom: number,
    bubble: boolean,
    time: number
  ) => void
}

function loadImage(url: string): HTMLImageElement {
  const image = new Image()
  image.src = url
  return image
}

const treeImage = loadImage(treeUrl)
function drawConnection(
  context: CanvasRenderingContext2D,
  from: Position,
  to: Position,
  hovered: boolean
): void {
  context.save()
  context.strokeStyle = '#ffffff'
  context.lineWidth = 5
  context.lineCap = 'round'
  context.shadowColor = hovered ? '#ffffff' : 'transparent'
  context.shadowBlur = hovered ? 18 : 0
  context.beginPath()
  context.moveTo(from.x, from.y)
  context.lineTo(to.x, to.y)
  context.stroke()
  context.restore()
}

// Expertrees 1.0.0 has no custom layout/decoration hooks. Keep the adapter here;
// its camera and pointer navigation remain in use; node artwork is drawn here.
export function installHangingTree(engine: HangingEngine): () => void {
  const { _layout: physics, _renderer: renderer, _interaction: camera } = engine
  const background = renderer as unknown as BackgroundRenderer
  const nodeRenderer = renderer as unknown as NodeRenderer
  const originalDrawNode = nodeRenderer._drawNode
  const hoverScales = new Map<string, number>()
  let pointerInside = false
  const enterCanvas = (): void => {
    pointerInside = true
  }
  const leaveCanvas = (): void => {
    pointerInside = false
  }
  renderer.canvas.addEventListener('pointerenter', enterCanvas)
  renderer.canvas.addEventListener('pointerleave', leaveCanvas)
  const originalRun = physics.run
  const originalRender = renderer.render
  const originalBackground = background._renderBgStars
  let canopyKey = ''
  let onCanopy = false
  let layout: HangingLayout | undefined
  let frameState: RenderState | undefined
  let frameNodes: SkillNode[] = []
  let frameEdges: SkillEdge[] = []
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

  const labels = new Map<string, ReturnType<typeof measureNodeLabel>>()
  const metrics = document.createElement('canvas').getContext('2d')!
  metrics.font = LABEL_FONT

  physics.stop()
  physics.run = () => {}
  nodeRenderer._drawNode = (context, node, position, state, alpha) => {
    const targetScale = pointerInside && camera.state.hoveredNodeId === node.id ? 1.08 : 1
    const previousScale = hoverScales.get(node.id) ?? 1
    const scale = reducedMotion.matches
      ? targetScale
      : previousScale + (targetScale - previousScale) * 0.22
    hoverScales.set(node.id, scale)
    context.save()
    context.translate(position.x, position.y)
    const size = scale * (layout?.scale ?? 1)
    context.scale(size, size)
    context.globalAlpha = alpha
    const image = nodeCutout(node.id)
    context.shadowColor = state === 'selected' ? 'rgba(255,255,255,0.9)' : 'rgba(0,0,0,0.3)'
    context.shadowBlur = state === 'selected' ? 12 : 3
    if (onCanopy) {
      context.shadowOffsetY = 5
      context.shadowBlur = 14
      context.shadowColor = 'rgba(17, 24, 35, 0.72)'
    }
    if (image.complete && image.naturalWidth) {
      context.drawImage(image, 40, 40, 1174, 1174, -NODE_RADIUS, -NODE_RADIUS, NODE_SIZE, NODE_SIZE)
    }
    const { lines, width, height } = labels.get(node.label)!
    context.fillStyle = '#ffffff'
    context.beginPath()
    context.roundRect(-width / 2, -height / 2, width, height, 6)
    context.fill()
    context.shadowOffsetY = 0
    context.shadowColor = 'transparent'
    context.fillStyle = '#242628'
    context.font = LABEL_FONT
    context.textAlign = 'center'
    context.textBaseline = 'middle'
    lines.forEach((line, index) =>
      context.fillText(line, 0, (index - (lines.length - 1) / 2) * LINE_HEIGHT)
    )
    context.restore()
  }
  renderer.render = (nodes, edges, state) => {
    const anchor = nodes.find((node) => node.id.startsWith('["anchor",'))
    for (const { label } of nodes) {
      if (!labels.has(label)) labels.set(label, measureNodeLabel(metrics, label))
    }
    onCanopy = !anchor
    const key = anchor
      ? ''
      : JSON.stringify([
          renderer.canvas.clientWidth,
          renderer.canvas.clientHeight,
          nodes.map((n) => [n.id, n.label])
        ])
    if (!layout || !onCanopy || key !== canopyKey) {
      canopyKey = key
      layout = hangingTreeLayout(
        nodes.map((node) => node.id),
        anchor?.id,
        renderer.canvas.clientWidth,
        renderer.canvas.clientHeight,
        nodes.map((node) => labels.get(node.label)!)
      )
    }
    state.positions.clear()
    layout.positions.forEach((position, id) => state.positions.set(id, position))
    // Expertrees uses four times the supplied size as the leaf hit radius.
    camera.updateNodes(
      nodes.map((node) => ({ ...node, childIds: [] })),
      state.positions,
      (NODE_RADIUS * layout.scale) / 4
    )
    frameState = state
    frameNodes = nodes
    frameEdges = edges
    originalRender.call(renderer, nodes, [], state)
  }
  background._renderBgStars = (context, width, height, time) => {
    originalBackground.call(renderer, context, width, height, time)
    if (!layout || !frameState) return
    const { pan, zoom, contextFadeAlpha } = frameState
    context.save()
    context.translate(pan.x, pan.y)
    context.scale(zoom, zoom)
    context.globalAlpha = contextFadeAlpha
    const anchor = frameNodes.find((node) => node.id.startsWith('["anchor",'))
    if (!anchor) {
      const tree = layout.tree
      if (treeImage.complete && treeImage.naturalWidth) {
        context.drawImage(treeImage, tree.x, tree.y, tree.width, tree.height)
      }
    } else {
      for (const edge of frameEdges) {
        const from = layout.positions.get(edge.source)
        const to = layout.positions.get(edge.target)
        if (!from || !to) continue
        const dx = to.x - from.x
        const dy = to.y - from.y
        const length = Math.hypot(dx, dy)
        if (length < 1) continue
        const radius = NODE_RADIUS * 0.76
        drawConnection(
          context,
          { x: from.x + (dx / length) * radius, y: from.y + (dy / length) * radius },
          { x: to.x - (dx / length) * radius, y: to.y - (dy / length) * radius },
          pointerInside &&
            (camera.state.hoveredNodeId === edge.source ||
              camera.state.hoveredNodeId === edge.target)
        )
      }
    }
    context.restore()
  }
  return () => {
    renderer.canvas.removeEventListener('pointerenter', enterCanvas)
    renderer.canvas.removeEventListener('pointerleave', leaveCanvas)
    physics.run = originalRun
    renderer.render = originalRender
    background._renderBgStars = originalBackground
    nodeRenderer._drawNode = originalDrawNode
  }
}
