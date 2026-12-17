import * as THREE from 'three'
import { createBrushStrokes, hoverBrushVisibility } from './brushStroke'
import { createBrushAtlas } from './brushAtlas'
import { createVoidAtmosphere } from './voidAtmosphere'
import { createCameraController } from './cameraController'
import { createWebNodes, randomFor, travelingPulse } from './webNodes'
import { routeThread, smoothThread } from './threadRouting'
import type { SettledWeb } from './graphEngine'
import type { WebNode } from './sampleData'

export interface WebEvents {
  onMove?: (positions: { id: string; position: [number, number, number] }[]) => void
  onSelect?: (node: WebNode | null) => void
  onHover?: (node: WebNode | null) => void
  onProject?: (bounds: ReturnType<ReturnType<typeof createWebNodes>['projectBounds']>) => void
}

export interface WebView {
  position: THREE.Vector3
  target: THREE.Vector3
  selectedId?: string
}

/** Owns all DOM, interaction, animation and GPU resources; no per-frame React work. */
export function createWebRenderer(
  host: HTMLElement,
  web: SettledWeb,
  events: WebEvents,
  view?: WebView
): {
  track: (id: string | null) => void
  getView: () => WebView
  navigate: (direction: -1 | 1) => void
  reset: () => void
  dispose: () => void
} {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: false })
  renderer.setClearColor(0x272727)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5))
  const canvas = renderer.domElement
  canvas.setAttribute(
    'aria-label',
    '3D knowledge web. Drag empty space to orbit, drag a node to move it, scroll to zoom, right-drag to pan. Hover or click a node for rename, add and delete controls. Use arrow keys to select nodes.'
  )
  canvas.setAttribute('role', 'img')
  canvas.tabIndex = 0
  host.appendChild(canvas)
  const scene = new THREE.Scene()
  const controller = createCameraController(canvas, web.radius)
  const { camera, controls } = controller
  const atlas = createBrushAtlas()
  const webNodes = createWebNodes(scene, web.nodes, web.links, atlas.texture)
  const positions = new Float32Array(web.nodes.length * 3)
  const indexById = new Map(web.nodes.map((node, i) => [node.id, i]))
  const strands = web.links.map((link, linkIndex) => {
    const random = randomFor(`${link.source}->${link.target}`)
    const a = indexById.get(link.source)!
    const b = indexById.get(link.target)!
    const startAnchor = webNodes.anchor(a, linkIndex)
    const endAnchor = webNodes.anchor(b, linkIndex)
    const obstacles = web.nodes.map((node, i) => ({
      center: new THREE.Vector3(node.x, node.y, node.z),
      radius: webNodes.bounds[i]
    }))
    const bends: [number, number] = [0.26 + random() * 0.16, 0.26 + random() * 0.16]
    const curve = (() => {
      try {
        return smoothThread(
          routeThread(
            obstacles[a].center.clone().add(startAnchor),
            obstacles[b].center.clone().add(endAnchor),
            obstacles[a],
            obstacles[b],
            obstacles,
            bends
          ),
          obstacles
        )
      } catch (reason) {
        webNodes.dispose()
        atlas.dispose()
        controls.dispose()
        renderer.dispose()
        renderer.forceContextLoss()
        canvas.remove()
        throw reason
      }
    })()
    const totalLength = curve
      .slice(1)
      .reduce((sum, point, i) => sum + point.distanceTo(curve[i]), 0)
    const path = [curve[0]]
    const progress = [0]
    let traveled = 0
    for (let i = 1; i < curve.length; i++) {
      const length = curve[i].distanceTo(curve[i - 1])
      const steps = Math.max(1, Math.ceil(length / Math.max(1, totalLength / 80)))
      for (let step = 1; step <= steps; step++) {
        path.push(curve[i - 1].clone().lerp(curve[i], step / steps))
        progress.push((traveled + (length * step) / steps) / totalLength)
      }
      traveled += length
    }
    return {
      ...link,
      bends,
      progress,
      duration: THREE.MathUtils.clamp(totalLength / 700, 0.6, 2.4) * 0.25,
      a,
      b,
      path,
      startAnchor,
      endAnchor,
      width: 12 + random() * 9,
      pulse: {
        period: 2.8 + random() * 3.2,
        offset: random() * 30,
        strength: 2.6 + random() * 0.8,
        seed: random() * 1000
      }
    }
  })
  const brush = createBrushStrokes(
    scene,
    strands.map((strand) => ({
      points: strand.path,
      width: (strand.decorative ? strand.width * 0.6 : strand.width) * 1.5,
      seed: strand.pulse.seed
    })),
    atlas.texture,
    { hoverOnly: true, worldSpace: true, worldWidthScale: 0.56 } // Narrow paint in fixed world units.
  )
  const atmosphere = createVoidAtmosphere(scene, atlas.texture)
  let selected: number | null = view?.selectedId ? (indexById.get(view.selectedId) ?? null) : null
  // A click establishes a hub; the circular route includes that hub and its neighbors.
  let navigationHub = selected
  let navigationRing: number[] = []
  let navigationCursor = -1
  let destination: { position: THREE.Vector3; target: THREE.Vector3 } | null = null
  function focus(index: number, animate = true): void {
    const node = web.nodes[index]
    const target = new THREE.Vector3(node.x, node.y, node.z)
    const direction = webNodes.normal(index)
    if (direction.dot(camera.position.clone().sub(target)) < 0) direction.negate()
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2)
    const angle = Math.min(halfFov, Math.atan(Math.tan(halfFov) * camera.aspect))
    const distance = Math.max(120, (webNodes.bounds[index] / Math.sin(angle)) * 2.4)
    destination = { target, position: target.clone().addScaledVector(direction, distance) }
    if (!animate) {
      controls.enableDamping = false
      controls.target.copy(destination.target)
      camera.position.copy(destination.position)
      controls.update()
      controls.enableDamping = true
      destination = null
    }
    selected = index
    events.onSelect?.(node)
  }
  function choose(index: number | null): void {
    navigationHub = index
    navigationRing = []
    navigationCursor = -1
    if (index === null) {
      selected = null
      destination = null
      events.onSelect?.(null)
    } else focus(index)
  }
  function navigate(direction: -1 | 1): void {
    if (navigationHub === null) return
    if (!navigationRing.length) {
      const hub = web.nodes[navigationHub]
      const ids = new Set(
        web.links
          .filter((link) => !link.decorative && (link.source === hub.id || link.target === hub.id))
          .map((link) => (link.source === hub.id ? link.target : link.source))
      )
      camera.updateMatrixWorld()
      const center = new THREE.Vector3(hub.x, hub.y, hub.z).project(camera)
      navigationRing = web.nodes
        .map((node, index) => ({ node, index }))
        .filter(({ node }) => ids.has(node.id))
        .map(({ node, index }) => {
          const p = new THREE.Vector3(node.x, node.y, node.z).project(camera)
          return { index, angle: Math.atan2(p.y - center.y, p.x - center.x) }
        })
        .sort((a, b) => b.angle - a.angle || a.index - b.index)
        .map(({ index }) => index)
      navigationRing.unshift(navigationHub)
      navigationCursor = 0
    }
    navigationCursor =
      (navigationCursor + direction + navigationRing.length) % navigationRing.length
    focus(navigationRing[navigationCursor])
  }
  function reset(): void {
    if (web.nodes.length) choose(0)
    else controller.reset()
  }
  let tracked: number | null = null
  let lastHovered: number | null = null
  let hovered: number | null = null
  let hoverAge = 0
  let pointer: { x: number; y: number } | null = null
  let gesture: { x: number; y: number; id: number; moved: boolean } | null = null
  let drag: {
    index: number
    plane: THREE.Plane
    offset: THREE.Vector3
    pending: { x: number; y: number } | null
  } | null = null
  let lastDragUpdate = 0
  let width = 1
  let height = 1
  let initialized = false
  const raycaster = new THREE.Raycaster()
  const pointerNdc = new THREE.Vector2()
  const resize = (): void => {
    width = Math.max(1, host.clientWidth)
    height = Math.max(1, host.clientHeight)
    renderer.setSize(width, height)
    controller.resize(width, height)
    brush.resize(width, height)
    webNodes.resize(width, height)
    if (!initialized) {
      controller.reset()
      if (view) {
        controls.enableDamping = false
        camera.position.copy(view.position)
        controls.target.copy(view.target)
        controls.update()
        controls.enableDamping = true
      }
      initialized = true
    }
  }
  const observer = new ResizeObserver(resize)
  observer.observe(host)
  resize()

  function pick(x: number, y: number): number | null {
    pointerNdc.set((x / width) * 2 - 1, 1 - (y / height) * 2)
    raycaster.setFromCamera(pointerNdc, camera)
    return webNodes.pick(raycaster.ray, positions)
  }
  function location(event: PointerEvent): { x: number; y: number } {
    const rect = canvas.getBoundingClientRect()
    return { x: event.clientX - rect.left, y: event.clientY - rect.top }
  }
  function stopTransition(): void {
    destination = null
  }
  function down(event: PointerEvent): void {
    stopTransition()
    if (event.button !== 0 || !event.isPrimary) return
    const start = location(event)
    pointer = start
    gesture = { ...start, id: event.pointerId, moved: false }
    const index = pick(start.x, start.y)
    if (index !== null) {
      const node = web.nodes[index]
      const center = new THREE.Vector3(node.x, node.y, node.z)
      const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(
        camera.getWorldDirection(new THREE.Vector3()),
        center
      )
      const hit = raycaster.ray.intersectPlane(plane, new THREE.Vector3())
      if (hit) {
        drag = { index, plane, offset: center.sub(hit), pending: null }
        // Capture phase runs before OrbitControls, so a node gesture never starts an orbit.
        controls.enabled = false
        canvas.setPointerCapture(event.pointerId)
      }
    }
  }
  function move(event: PointerEvent): void {
    pointer = location(event)
    if (gesture && Math.hypot(pointer.x - gesture.x, pointer.y - gesture.y) > 5)
      gesture.moved = true
    if (drag && gesture?.moved) drag.pending = pointer
  }
  function updateDrag(): void {
    if (!drag?.pending) return
    const { x, y } = drag.pending
    drag.pending = null
    pointerNdc.set((x / width) * 2 - 1, 1 - (y / height) * 2)
    raycaster.setFromCamera(pointerNdc, camera)
    const hit = raycaster.ray.intersectPlane(drag.plane, new THREE.Vector3())
    if (!hit) return
    hit.add(drag.offset)
    const index = drag.index
    const node = web.nodes[index]
    if (
      web.nodes.some(
        (other, i) =>
          i !== index &&
          hit.distanceTo(new THREE.Vector3(other.x, other.y, other.z)) <
            webNodes.bounds[index] + webNodes.bounds[i] + 20
      )
    )
      return
    const before = new THREE.Vector3(node.x, node.y, node.z)
    node.x = hit.x
    node.y = hit.y
    node.z = hit.z
    const obstacles = web.nodes.map((other, i) => ({
      center: new THREE.Vector3(other.x, other.y, other.z),
      radius: webNodes.bounds[i]
    }))
    // Re-route against every node, including unrelated strands the dragged node may cross.
    // Preserve the buffers and their sample counts; only vertex coordinates change.
    try {
      const curves = strands.map((strand) =>
        smoothThread(
          routeThread(
            obstacles[strand.a].center.clone().add(strand.startAnchor),
            obstacles[strand.b].center.clone().add(strand.endAnchor),
            obstacles[strand.a],
            obstacles[strand.b],
            obstacles,
            strand.bends
          ),
          obstacles
        )
      )
      curves.forEach((curve, i) => {
        const strand = strands[i]
        const distances = [0]
        for (let j = 1; j < curve.length; j++)
          distances.push(distances[j - 1] + curve[j].distanceTo(curve[j - 1]))
        const length = distances.at(-1)!
        let segment = 0
        strand.path.forEach((point, j) => {
          const progress = j / (strand.path.length - 1)
          const distance = progress * length
          while (segment < curve.length - 2 && distances[segment + 1] < distance) segment++
          point
            .copy(curve[segment])
            .lerp(
              curve[segment + 1],
              (distance - distances[segment]) /
                Math.max(0.000001, distances[segment + 1] - distances[segment])
            )
          strand.progress[j] = progress
        })
        strand.duration = THREE.MathUtils.clamp(length / 700, 0.6, 2.4) * 0.25
      })
      navigationRing = []
    } catch {
      // Keep the last valid placement if no clear route exists at the proposed position.
      node.x = before.x
      node.y = before.y
      node.z = before.z
    }
  }
  function finishDrag(): void {
    if (!drag) return
    updateDrag()
    const moved = gesture?.moved
    const pointerId = gesture?.id
    drag = null
    controls.enabled = true
    if (pointerId !== undefined && canvas.hasPointerCapture(pointerId))
      canvas.releasePointerCapture(pointerId)
    if (moved)
      events.onMove?.(
        web.nodes.map((node) => ({ id: node.id, position: [node.x, node.y, node.z] }))
      )
  }
  function up(event: PointerEvent): void {
    if (!gesture || gesture.id !== event.pointerId) return
    const moved = gesture.moved
    finishDrag()
    if (!moved && event.button === 0) {
      const end = location(event)
      if (Math.hypot(end.x - gesture.x, end.y - gesture.y) <= 5) {
        pointer = end
        choose(pick(end.x, end.y))
      }
    }
    gesture = null
  }
  function leave(): void {
    if (drag) return
    pointer = null
    hovered = null
  }
  function cancel(): void {
    finishDrag()
    gesture = null
    leave()
  }
  function context(event: Event): void {
    event.preventDefault()
  }
  function keydown(event: KeyboardEvent): void {
    const target = event.target instanceof HTMLElement ? event.target : null
    if (
      document.querySelector('dialog[open]') ||
      target?.closest('input, textarea, select, [contenteditable="true"]') ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.defaultPrevented
    )
      return
    if (!web.nodes.length) return
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      if (selected === null) return
      event.preventDefault()
      navigate(event.key === 'ArrowLeft' ? -1 : 1)
    } else if (event.target === canvas && (event.key === 'Home' || event.key === 'Enter')) {
      event.preventDefault()
      choose(event.key === 'Home' ? 0 : (selected ?? 0))
    }
  }
  window.addEventListener('keydown', keydown)
  canvas.addEventListener('wheel', stopTransition, { passive: true })
  canvas.addEventListener('pointerdown', down, true)
  canvas.addEventListener('pointermove', move)
  canvas.addEventListener('pointerleave', leave)
  canvas.addEventListener('pointercancel', cancel)
  canvas.addEventListener('contextmenu', context)
  window.addEventListener('pointerup', up)
  window.addEventListener('blur', cancel)
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
  let elapsed = 0
  let last = performance.now()
  let frame = 0
  let disposed = false
  function animate(now: number): void {
    if (disposed) return
    const delta = Math.min((now - last) / 1000, 0.05)
    last = now
    if (!reducedMotion.matches) elapsed += delta
    if (destination) {
      controls.enableDamping = false
      const blend = reducedMotion.matches ? 1 : 1 - Math.exp(-delta * 8)
      camera.position.lerp(destination.position, blend)
      controls.target.lerp(destination.target, blend)
      if (
        camera.position.distanceTo(destination.position) < 0.05 &&
        controls.target.distanceTo(destination.target) < 0.05
      ) {
        camera.position.copy(destination.position)
        controls.target.copy(destination.target)
        destination = null
      }
      controls.update(delta)
      controls.enableDamping = true
    } else if (!drag) controls.update(delta)
    if (drag && now - lastDragUpdate >= 33) {
      updateDrag()
      lastDragUpdate = now
    }
    web.nodes.forEach((node, i) => {
      positions[i * 3] = node.x
      positions[i * 3 + 1] = node.y
      positions[i * 3 + 2] = node.z
    })
    camera.updateMatrixWorld()
    const tools = host.parentElement?.querySelector('.knowledge-web__node-tools')
    // DOM hit testing already protects the visible popup. Retained button focus must
    // never reserve the canvas underneath it or block hovering a different node.
    const menuHasPriority = tools?.matches(':hover') ?? false
    hovered = menuHasPriority ? tracked : pointer && !gesture ? pick(pointer.x, pointer.y) : null
    canvas.style.cursor = gesture ? 'grabbing' : hovered !== null ? 'pointer' : 'grab'
    if (hovered !== lastHovered) {
      hoverAge = 0
      lastHovered = hovered
      events.onHover?.(hovered === null ? null : web.nodes[hovered])
    }
    if (hovered !== null) hoverAge += delta
    const focused = new Set([selected, hovered, tracked].filter((n): n is number => n !== null))
    webNodes.update(positions, focused, elapsed, selected)
    if (tracked !== null)
      events.onProject?.(webNodes.projectBounds(tracked, positions, camera, width, height))
    const point = new THREE.Vector3()
    strands.forEach((strand, index) => {
      const highlighted = !strand.decorative && (focused.has(strand.a) || focused.has(strand.b))
      strand.path.forEach((position, i) => {
        const light =
          (highlighted ? 1 : selected !== null ? 0.65 : 0.85) *
          travelingPulse(elapsed, strand.progress[i], strand.pulse)
        point.copy(position)
        // Keep the ribbon attached during the small hover enlargement.
        if (i === 0) point.addScaledVector(strand.startAnchor, webNodes.scales[strand.a] - 1)
        if (i === strand.path.length - 1)
          point.addScaledVector(strand.endAnchor, webNodes.scales[strand.b] - 1)
        const paint =
          hovered !== null && !strand.decorative && (hovered === strand.a || hovered === strand.b)
            ? reducedMotion.matches
              ? 1
              : hoverBrushVisibility(
                  strand.progress[i],
                  hoverAge,
                  strand.duration,
                  hovered === strand.b
                )
            : 0
        brush.setPoint(
          index,
          i,
          point,
          light,
          highlighted ? 1.12 : selected !== null ? 0.62 : 1,
          paint
        )
      })
    })
    brush.update()
    atmosphere.update(elapsed, camera)
    renderer.render(scene, camera)
    frame = requestAnimationFrame(animate)
  }
  frame = requestAnimationFrame(animate)
  return {
    reset,
    navigate,
    track(id): void {
      tracked = id === null ? null : (indexById.get(id) ?? null)
    },
    getView: () => ({
      position: camera.position.clone(),
      target: controls.target.clone(),
      selectedId: selected === null ? undefined : web.nodes[selected].id
    }),
    dispose(): void {
      disposed = true
      cancelAnimationFrame(frame)
      observer.disconnect()
      window.removeEventListener('keydown', keydown)
      canvas.removeEventListener('wheel', stopTransition)
      canvas.removeEventListener('pointerdown', down, true)
      canvas.removeEventListener('pointermove', move)
      canvas.removeEventListener('pointerleave', leave)
      canvas.removeEventListener('pointercancel', cancel)
      canvas.removeEventListener('contextmenu', context)
      window.removeEventListener('pointerup', up)
      window.removeEventListener('blur', cancel)
      controls.dispose()
      webNodes.dispose()
      brush.dispose()
      atmosphere.dispose()
      atlas.dispose()
      scene.clear()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    }
  }
}
