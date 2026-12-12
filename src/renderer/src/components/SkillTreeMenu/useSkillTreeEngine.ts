import { officeClient } from '../../data/officeClient'
import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import {
  SkillTreeEngine,
  type InteractionController,
  type NavigationController,
  type NavigationFrame,
  type Position,
  type SkillGraph,
  type SkillNode,
  type ThemeInput
} from '@expertrees/core'
import { installHangingTree } from './hangingTreeRenderer'

// Expertrees 1.0.0 leaves camera, layout positions and restoring a full path internal.
// Keep access to those fields here so the menu can use the public engine methods.
interface EngineInternals {
  _interaction: InteractionController
  _positions: Map<string, Position>
  _nav: NavigationController
  _internalStates: Map<string, string>
}

function styleTreeCanvas(canvas: HTMLCanvasElement): () => void {
  const context = canvas.getContext('2d')
  const style = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'fillStyle')
  if (!context || !style?.set) return () => {}

  // Expertrees paints only the orbiting particles with a hex fill ending in 90.
  // Override that fill on this canvas and retain the context transition fade.
  Object.defineProperty(context, 'fillStyle', {
    ...style,
    set(value: string | CanvasGradient | CanvasPattern) {
      if (typeof value === 'string' && /^#[0-9a-f]{6}90$/i.test(value)) {
        context.globalAlpha = Math.min(1, context.globalAlpha / 0.6)
        value = '#ffffff'
      }
      style.set?.call(context, value)
    }
  })

  const fillText = context.fillText
  const pixelRatio = window.devicePixelRatio || 1
  context.fillText = (...args) => {
    context.save()
    // Expertrees uses a top baseline for connector labels and centers the larger labels.
    if (context.textBaseline === 'top') {
      const font = context.font.replace(/^[\d.]+(?=px )/, (size) => String(Number(size) * 1.2))
      context.font = `bold ${font}`
    }
    const transform = context.getTransform()
    const scale = Math.hypot(transform.a, transform.b) / pixelRatio
    const metrics = context.measureText(args[0])
    const paddingX = 6 / scale
    const paddingY = 4 / scale
    context.save()
    context.shadowColor = 'transparent'
    context.fillStyle = 'rgba(160, 164, 170, 0.10)'
    context.beginPath()
    context.roundRect(
      args[1] - metrics.actualBoundingBoxLeft - paddingX,
      args[2] - metrics.actualBoundingBoxAscent - paddingY,
      metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight + paddingX * 2,
      metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent + paddingY * 2,
      5 / scale
    )
    context.fill()
    context.restore()
    context.shadowColor = 'rgba(0, 0, 0, 0.8)'
    context.shadowBlur = 3 * pixelRatio
    context.shadowOffsetY = pixelRatio
    fillText.apply(context, args)
    context.restore()
  }

  return () => {
    Reflect.deleteProperty(context, 'fillStyle')
    context.fillText = fillText
  }
}

function getNavigationPath(graph: SkillGraph, nodeId: string | null): NavigationFrame[] {
  const path: NavigationFrame[] = []
  let node = graph.nodes.find((entry) => entry.id === nodeId)
  while (node) {
    path.push({ nodeId: node.id, label: node.label })
    const parentId = node.parentId
    node = graph.nodes.find((entry) => entry.id === parentId)
  }
  path.push({ nodeId: null, label: graph.label })
  return path.reverse()
}

function bindCamera(canvas: HTMLCanvasElement, camera: InteractionController): () => void {
  let frame = 0
  let crossedBoundary = false

  const cancelReturn = (): void => {
    cancelAnimationFrame(frame)
    frame = 0
    crossedBoundary = false
  }

  const unlisten = camera.onChange((event) => {
    if (event.type === 'zoom:change' && camera.targetZoom < 0.45) {
      camera.setTargetZoom(0.45)
    }
    if (event.type !== 'pan:change') return
    const centerX = canvas.clientWidth / 2
    const centerY = canvas.clientHeight / 2
    const limitX = centerX * 0.7
    const limitY = centerY * 0.7
    const dx = event.pan.x - centerX
    const dy = event.pan.y - centerY
    if (Math.abs(dx) <= limitX && Math.abs(dy) <= limitY) return
    crossedBoundary = true
    camera.resetToCenter(
      camera.state.zoom,
      centerX + Math.max(-limitX, Math.min(limitX, dx)),
      centerY + Math.max(-limitY, Math.min(limitY, dy))
    )
  })

  const returnToCenter = (): void => {
    if (!crossedBoundary) return
    cancelReturn()
    const { pan, zoom } = camera.state
    const start = performance.now()
    const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 240
    const animate = (now: number): void => {
      const remaining = duration ? Math.max(0, 1 - (now - start) / duration) ** 3 : 0
      const x = canvas.clientWidth / 2
      const y = canvas.clientHeight / 2
      camera.resetToCenter(zoom, x + (pan.x - x) * remaining, y + (pan.y - y) * remaining)
      frame = remaining > 0 ? requestAnimationFrame(animate) : 0
    }
    frame = requestAnimationFrame(animate)
  }

  canvas.addEventListener('pointerdown', cancelReturn)
  canvas.addEventListener('wheel', cancelReturn)
  canvas.addEventListener('pointerup', returnToCenter)
  canvas.addEventListener('pointercancel', returnToCenter)
  let width = canvas.clientWidth
  let height = canvas.clientHeight
  const observer = new ResizeObserver(() => {
    const nextWidth = canvas.clientWidth
    const nextHeight = canvas.clientHeight
    if (nextWidth === width && nextHeight === height) return
    const { pan, zoom } = camera.state
    camera.resetToCenter(zoom, pan.x + (nextWidth - width) / 2, pan.y + (nextHeight - height) / 2)
    width = nextWidth
    height = nextHeight
  })
  observer.observe(canvas)
  return () => {
    observer.disconnect()
    cancelReturn()
    unlisten()
    canvas.removeEventListener('pointerdown', cancelReturn)
    canvas.removeEventListener('wheel', cancelReturn)
    canvas.removeEventListener('pointerup', returnToCenter)
    canvas.removeEventListener('pointercancel', returnToCenter)
  }
}

export function useSkillTreeEngine(
  graph: SkillGraph,
  theme: ThemeInput,
  openInformation: (id: string, toggle?: boolean) => boolean,
  searchNodeId?: string
): {
  canvasRef: (canvas: HTMLCanvasElement | null) => void
  navigationStack: NavigationFrame[]
  hoveredNode: SkillNode | null
  clearHover: () => void
  keepHover: () => void
  getNodePosition: (id: string) => (Position & { zoom: number }) | undefined
  enterContext: (id: string) => void
  jumpToNavDepth: (depth: number) => void
  restoreContext: (id: string | null) => void
  clearSelection: () => void
} {
  const [canvas, canvasRef] = useState<HTMLCanvasElement | null>(null)
  const [activeId, setActiveId] = useState<string | null>(null)
  const [hovered, setHovered] = useState<SkillNode | null>(null)
  const activeIdRef = useRef<string | null>(null)
  const savedCamera = useRef<{
    context: string | null
    search?: string
    pan: Position
    zoom: number
  } | null>(null)
  const engineRef = useRef<SkillTreeEngine | null>(null)
  const hoverTimer = useRef<number | undefined>(undefined)

  const keepHover = useCallback(() => {
    window.clearTimeout(hoverTimer.current)
    hoverTimer.current = undefined
  }, [])
  const clearHover = useCallback(() => {
    hoverTimer.current ??= window.setTimeout(() => {
      hoverTimer.current = undefined
      setHovered(null)
    }, 160)
  }, [])

  const restoreContext = useCallback((id: string | null) => {
    activeIdRef.current = id
    setActiveId(id)
  }, [])

  useLayoutEffect(() => {
    if (!canvas) return
    const restoreCanvasStyle = styleTreeCanvas(canvas)
    if (searchNodeId) {
      activeIdRef.current = graph.nodes.find((node) => node.id === searchNodeId)?.parentId ?? null
      setActiveId(activeIdRef.current)
    }
    const path = getNavigationPath(graph, activeIdRef.current)
    const id = path.at(-1)?.nodeId ?? null
    const navigate = (_node: unknown, stack: readonly NavigationFrame[]): void => {
      keepHover()
      setHovered(null)
      restoreContext(stack.at(-1)?.nodeId ?? null)
    }
    const engine = new SkillTreeEngine({
      canvas,
      data: graph,
      theme,
      initialContextNodeId: id ?? undefined,
      on: {
        'context:enter': navigate,
        'context:exit': navigate,
        'node:click': (node) => {
          if (node.childIds?.length) engine.enterContext(node.id)
          else if (!openInformation(node.id, true)) engine.jumpToNavDepth(node.depth)
        }
      }
    })
    engineRef.current = engine
    const restoreHangingTree = installHangingTree(
      engine as unknown as Parameters<typeof installHangingTree>[0]
    )
    if (searchNodeId) {
      ;(engine as unknown as EngineInternals)._internalStates.set(searchNodeId, 'selected')
    }
    const { _interaction: camera, _nav: navigation } = engine as unknown as EngineInternals
    if (id) {
      // The constructor restores the visible context. Restore its breadcrumbs too.
      navigation.pop()
      path.slice(1).forEach((entry) => navigation.push(entry))
    }
    if (
      officeClient &&
      savedCamera.current?.context === id &&
      savedCamera.current.search === searchNodeId
    ) {
      const { zoom, pan } = savedCamera.current
      camera.resetToCenter(zoom, pan.x, pan.y)
    }
    const unbindCamera = bindCamera(canvas, camera)
    const hideHover = (): void => {
      keepHover()
      setHovered(null)
    }
    const trackHover = (event: PointerEvent): void => {
      if (event.buttons || event.pointerType === 'touch') return
      const { hoveredNodeId } = camera.state
      const node = graph.nodes.find(
        (entry) =>
          entry.id === hoveredNodeId && (entry.parentId ?? null) === navigation.current.nodeId
      )
      if (node) {
        keepHover()
        setHovered(node)
      } else clearHover()
    }
    canvas.addEventListener('pointermove', trackHover)
    canvas.addEventListener('pointerdown', hideHover)
    return () => {
      canvas.removeEventListener('pointermove', trackHover)
      canvas.removeEventListener('pointerdown', hideHover)
      keepHover()
      savedCamera.current = {
        context: activeIdRef.current,
        search: searchNodeId,
        pan: { ...camera.state.pan },
        zoom: camera.state.zoom
      }
      unbindCamera()
      engine.dispose()
      restoreHangingTree()
      restoreCanvasStyle()
      engineRef.current = null
    }
  }, [canvas, graph, theme, keepHover, clearHover, restoreContext, openInformation, searchNodeId])

  const getNodePosition = useCallback((id: string) => {
    const engine = engineRef.current as unknown as EngineInternals | null
    const position = engine?._positions.get(id)
    if (!engine || !position) return undefined
    const { pan, zoom } = engine._interaction.state
    return { x: pan.x + position.x * zoom, y: pan.y + position.y * zoom, zoom }
  }, [])

  return {
    canvasRef,
    navigationStack: getNavigationPath(graph, activeId),
    hoveredNode: hovered && graph.nodes.includes(hovered) ? hovered : null,
    clearHover,
    keepHover,
    getNodePosition,
    enterContext: (id) => engineRef.current?.enterContext(id),
    jumpToNavDepth: (depth) => engineRef.current?.jumpToNavDepth(depth),
    restoreContext,
    clearSelection: () => {
      const engine = engineRef.current as unknown as EngineInternals | null
      if (!engine) return
      for (const [id, state] of engine._internalStates) {
        if (state === 'selected') engine._internalStates.set(id, 'idle')
      }
      const state = engine._interaction.state as { selectedNodeId: string | null }
      state.selectedNodeId = null
    }
  }
}
