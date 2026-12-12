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
import vine1 from '../../../program_media/vines/vines1.png'
import vine2 from '../../../program_media/vines/vines2.png'
import vine3 from '../../../program_media/vines/vines3.png'
import vine4 from '../../../program_media/vines/vines4.png'
import vine5 from '../../../program_media/vines/vines5.png'
import { hangingTreeLayout, type HangingLayout } from './hangingTreeLayout'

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
const vines = [vine1, vine2, vine3, vine4, vine5].map(loadImage)
const vineChoices = new Map<string, number>()

function drawVine(
  context: CanvasRenderingContext2D,
  key: string,
  from: Position,
  to: Position
): void {
  let choice = vineChoices.get(key)
  if (choice === undefined) {
    choice = Math.floor(Math.random() * vines.length)
    vineChoices.set(key, choice)
  }
  const image = vines[choice]
  if (!image.complete || !image.naturalWidth) return
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  if (length < 1) return
  context.save()
  context.translate(from.x, from.y)
  context.rotate(Math.atan2(to.y - from.y, to.x - from.x))
  // All five supplied images have a horizontal stem at y=536. Crop the
  // transparent margins; keep the stem centered on the connection endpoints.
  context.drawImage(image, 0, 300, 1920, 450, 0, -17.7, length, 33.75)
  context.restore()
}

// Expertrees 1.0.0 has no custom layout/decoration hooks. Keep the adapter here;
// its renderer, camera, pointer navigation and node styling remain in use.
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
  let layout: HangingLayout | undefined
  let frameState: RenderState | undefined
  let frameNodes: SkillNode[] = []
  let frameEdges: SkillEdge[] = []
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)')

  physics.stop()
  physics.run = () => {}
  nodeRenderer._drawNode = (context, node, position, state, alpha, zoom, bubble, time) => {
    const targetScale = pointerInside && camera.state.hoveredNodeId === node.id ? 1.08 : 1
    const previousScale = hoverScales.get(node.id) ?? 1
    const scale = reducedMotion.matches
      ? targetScale
      : previousScale + (targetScale - previousScale) * 0.22
    hoverScales.set(node.id, scale)
    context.save()
    context.translate(position.x, position.y)
    context.scale(scale, scale)
    context.translate(-position.x, -position.y)
    // Use a consistent, subtle hover scale for both large and small nodes.
    // Keep the engine's existing selected states, glow and orbiting particles.
    const stroke = context.stroke
    context.stroke = function (
      this: CanvasRenderingContext2D,
      ...args: Parameters<CanvasRenderingContext2D['stroke']>
    ) {
      this.save()
      this.strokeStyle = '#ffffff'
      this.lineWidth = 2.5 / zoom
      this.globalAlpha = alpha
      stroke.apply(this, args)
      this.restore()
    } as CanvasRenderingContext2D['stroke']
    try {
      originalDrawNode.call(
        renderer,
        context,
        node,
        position,
        state === 'hovered' ? 'idle' : state,
        alpha,
        zoom,
        bubble,
        time
      )
      if (!bubble) {
        context.globalAlpha = alpha
        context.strokeStyle = '#ffffff'
        context.lineWidth = 2.5 / zoom
        context.beginPath()
        context.arc(position.x, position.y, node.style?.size ?? 8, 0, Math.PI * 2)
        context.stroke()
      }
    } finally {
      context.stroke = stroke
      context.restore()
    }
  }
  renderer.render = (nodes, edges, state) => {
    const anchor = nodes.find((node) => node.id.startsWith('["anchor",'))
    layout = hangingTreeLayout(
      nodes.map((node) => node.id),
      anchor?.id,
      renderer.canvas.clientWidth,
      renderer.canvas.clientHeight,
      reducedMotion.matches ? 0 : performance.now() / 1000
    )
    state.positions.clear()
    layout.positions.forEach((position, id) => state.positions.set(id, position))
    camera.updateNodes(nodes, state.positions, 8)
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
      for (const [id, from] of layout.attachments) {
        const node = frameNodes.find((node) => node.id === id)!
        const to = layout.positions.get(id)!
        drawVine(context, `canopy:${id}`, from, {
          x: to.x,
          y: to.y - (node.childIds?.length ? 40 : (node.style?.size ?? 10))
        })
      }
    } else {
      const to = layout.positions.get(anchor.id)!
      // Extend to the actual viewport ceiling at every pan/zoom level.
      drawVine(
        context,
        `ceiling:${anchor.id}`,
        { x: to.x, y: Math.min((-pan.y - 60) / zoom, to.y - 120) },
        { x: to.x, y: to.y - 20 }
      )
      for (const edge of frameEdges) {
        const from = layout.positions.get(edge.source)
        const to = layout.positions.get(edge.target)
        if (!from || !to) continue
        const node = frameNodes.find((node) => node.id === edge.target)!
        const dx = to.x - from.x
        const dy = to.y - from.y
        const length = Math.hypot(dx, dy)
        const radius = node.childIds?.length ? 40 : (node.style?.size ?? 10)
        drawVine(
          context,
          edge.id,
          { x: from.x + (dx / length) * 18, y: from.y + (dy / length) * 18 },
          { x: to.x - (dx / length) * radius, y: to.y - (dy / length) * radius }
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
