import * as THREE from 'three'
import { createBrushStrokes } from './brushStroke'
import type { WebNode, WebLink } from './sampleData'

export interface LightPulse {
  period: number
  offset: number
  strength: number
  seed: number
}

/** A localized light packet moves at constant speed along normalized arc length. */
export function travelingPulse(elapsed: number, distance: number, pulse: LightPulse): number {
  const cycle = (elapsed + pulse.offset) / pulse.period
  const beat = Math.floor(cycle)
  const phase = cycle - beat
  const hash = Math.sin(pulse.seed * 17.13 + beat * 91.7) * 43758.5453
  const random = hash - Math.floor(hash)
  // Each cycle has a quiet interval, with occasional skipped beats and varied direction.
  if (phase > 0.76 || random < 0.12) return 0
  const head = -0.2 + (phase / 0.76) * 1.4
  const progress = random < 0.56 ? distance : 1 - distance
  const delta = (progress - head) / 0.085
  return Math.exp(-delta * delta * 0.5) * pulse.strength * (0.75 + random * 0.25)
}

/** Stable variation keyed by ID, so changing datasets doesn't reshuffle existing webs. */
export function randomFor(id: string): () => number {
  let seed = 2166136261
  for (const character of id) seed = Math.imul(seed ^ character.charCodeAt(0), 16777619)
  return (): number => {
    seed |= 0
    seed = (seed + 0x6d2b79f5) | 0
    let value = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    value ^= value + Math.imul(value ^ (value >>> 7), 61 | value)
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296
  }
}

/** Stable bright colors for imported and newly created nodes without an explicit color. */
export function nodeColor(node: WebNode): string {
  if (node.color && /^#[0-9a-f]{6}$/i.test(node.color)) return node.color
  return `#${new THREE.Color().setHSL(randomFor(node.id)(), 0.72, 0.62).getHexString()}`
}

/** Regular polygons have exactly one evenly spaced corner per connection. */
export function createNodePolygon(count: number, radius: number): THREE.Vector3[] {
  if (count < 3) return []
  return Array.from({ length: count }, (_, i) => {
    const angle = (i / count) * Math.PI * 2
    return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0)
  })
}

export function createWebNodes(
  scene: THREE.Scene,
  nodes: readonly WebNode[],
  links: readonly WebLink[],
  atlas?: THREE.Texture
): {
  update: (
    positions: Float32Array,
    focused: ReadonlySet<number>,
    elapsed: number,
    selected?: number | null
  ) => void
  resize: (width: number, height: number) => void
  pick: (ray: THREE.Ray, positions: Float32Array) => number | null
  anchor: (index: number, linkIndex: number) => THREE.Vector3
  projectBounds: (
    index: number,
    positions: Float32Array,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) => {
    left: number
    right: number
    top: number
    bottom: number
    x: number
    y: number
    visible: boolean
  }
  normal: (index: number) => THREE.Vector3
  bounds: number[]
  scales: Float32Array
  dispose: () => void
} {
  const shapes = nodes.map((node) => {
    const connections = links
      .map((link, index) => ({ link, index }))
      .filter(({ link }) => link.source === node.id || link.target === node.id)
      .sort((a, b) => {
        const other = (link: WebLink): string =>
          link.source === node.id ? link.target : link.source
        return other(a.link).localeCompare(other(b.link))
      })
    const random = randomFor(node.id)
    // Scaling both planar dimensions by sqrt(2) doubles the node's area.
    const radius = Math.SQRT2 * 1.2 * (14 + node.importance * 6)
    const count = connections.length
    // Uniform random quaternion: each web has a fixed plane in world space, not a billboard.
    const u = random()
    const a = random() * Math.PI * 2
    const b = random() * Math.PI * 2
    const rotation = new THREE.Quaternion(
      Math.sqrt(1 - u) * Math.sin(a),
      Math.sqrt(1 - u) * Math.cos(a),
      Math.sqrt(u) * Math.sin(b),
      Math.sqrt(u) * Math.cos(b)
    )
    // Keep a random roll, but put the creator direction in the new node's plane.
    // Stored on creation, this frame stays fixed even if the creator is later deleted.
    if (node.connectionDirection) {
      const facing = new THREE.Vector3(...node.connectionDirection).normalize()
      if (facing.lengthSq() > 0) {
        const x = new THREE.Vector3(1, 0, 0).applyQuaternion(rotation)
        rotation.premultiply(new THREE.Quaternion().setFromUnitVectors(x, facing))
      }
    }
    const inverse = rotation.clone().invert()
    const origin = new THREE.Vector3(...(node.position ?? [0, 0, 0]))
    const targets = connections
      .map(({ link }, index) => {
        const otherId = link.source === node.id ? link.target : link.source
        const other = nodes.find((candidate) => candidate.id === otherId)
        const direction = other?.position
          ? new THREE.Vector3(...other.position).sub(origin).applyQuaternion(inverse)
          : new THREE.Vector3(
              Math.cos((index / Math.max(1, count)) * Math.PI * 2),
              Math.sin((index / Math.max(1, count)) * Math.PI * 2),
              0
            )
        return { index, angle: Math.atan2(direction.y, direction.x) }
      })
      .sort((a, b) => a.angle - b.angle)
    const polygon = createNodePolygon(count, radius)
    const corners: THREE.Vector3[] = new Array(count)
    if (count < 3) {
      // Circle attachments point directly toward the neighbor's projection in this plane.
      targets.forEach(({ index, angle }) => {
        corners[index] = new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0)
      })
    } else {
      // Fit the regular polygon's rotation to neighbor bearings; symmetry makes
      // trying cyclic shifts redundant. Each connection keeps its own corner.
      let sin = 0,
        cos = 0
      targets.forEach((target, i) => {
        const difference = target.angle - (i / count) * Math.PI * 2
        sin += Math.sin(difference)
        cos += Math.cos(difference)
      })
      const axis = new THREE.Vector3(0, 0, 1)
      const phase = Math.atan2(sin, cos)
      polygon.forEach((corner) => corner.applyAxisAngle(axis, phase))
      targets.forEach((target, i) => {
        corners[target.index] = polygon[i]
      })
    }
    const rim =
      count >= 3
        ? polygon
        : Array.from({ length: 48 }, (_, i) => {
            const angle = (i / 48) * Math.PI * 2
            return new THREE.Vector3(Math.cos(angle) * radius, Math.sin(angle) * radius, 0)
          })
    if (count < 3) {
      rim.push(...corners.map((corner) => corner.clone()))
      rim.sort((a, b) => Math.atan2(a.y, a.x) - Math.atan2(b.y, b.x))
    }
    const outline: THREE.Vector3[] = []
    const fill: number[] = []
    rim.forEach((point, i) => {
      const next = rim[(i + 1) % rim.length]
      const steps = Math.max(1, Math.ceil(point.distanceTo(next) / 3))
      for (let step = 0; step < steps; step++) {
        const sample = point.clone().lerp(next, step / steps)
        if (count < 3) sample.normalize().multiplyScalar(radius)
        outline.push(sample)
      }
    })
    // Triangulate the regular outline once; fills share one buffer.
    const triangles = THREE.ShapeUtils.triangulateShape(
      rim.map((p) => new THREE.Vector2(p.x, p.y)),
      []
    )
    triangles.forEach((triangle) => triangle.forEach((index) => fill.push(...rim[index].toArray())))
    // Rotation is baked once; only a translation and a subtle uniform scale change per frame.
    outline.push(outline[0].clone())
    outline.forEach((point) => point.applyQuaternion(rotation))
    for (const vertices of [fill]) {
      const point = new THREE.Vector3()
      for (let i = 0; i < vertices.length; i += 3) {
        point.fromArray(vertices, i).applyQuaternion(rotation).toArray(vertices, i)
      }
    }
    return {
      color: new THREE.Color(nodeColor(node)),
      rim,
      corners,
      connections,
      rotation,
      inverse: rotation.clone().invert(),
      outline,
      fill,
      pulse: {
        period: 2.8 + random() * 3.2,
        offset: random() * 30,
        strength: 2.4,
        seed: random() * 1000
      },
      width: 12 + random() * 9,
      phase: random() * Math.PI * 2
    }
  })
  const scales = new Float32Array(nodes.length).fill(1)
  // Node boundaries use the same continuous paint ribbons as their connections.
  const brush = createBrushStrokes(
    scene,
    shapes.map((shape) => ({
      points: shape.outline,
      width: shape.width,
      seed: shape.pulse.seed,
      closed: true
    })),
    atlas,
    { worldSpace: true }
  )
  const fillLocal = shapes.map((shape, index) => ({ index, local: shape.fill }))
  const fillVertices = new Float32Array(shapes.reduce((sum, shape) => sum + shape.fill.length, 0))
  const fillGeometry = new THREE.BufferGeometry()
  fillGeometry.setAttribute(
    'position',
    new THREE.BufferAttribute(fillVertices, 3).setUsage(THREE.DynamicDrawUsage)
  )
  const fillColors = new Float32Array(fillVertices.length)
  let colorOffset = 0
  shapes.forEach((shape) => {
    for (let i = 0; i < shape.fill.length; i += 3) {
      shape.color.toArray(fillColors, colorOffset)
      colorOffset += 3
    }
  })
  fillGeometry.setAttribute('color', new THREE.BufferAttribute(fillColors, 3))
  const fillMaterial = new THREE.MeshBasicMaterial({
    color: 0xffffff,
    vertexColors: true,
    transparent: true,
    opacity: 0.5,
    side: THREE.DoubleSide,
    depthWrite: false,
    toneMapped: false
  })
  const faces = new THREE.Mesh(fillGeometry, fillMaterial)
  faces.frustumCulled = false
  scene.add(faces)
  const white = new THREE.Color(0xffffff)
  const localRay = new THREE.Ray()
  const intersection = new THREE.Vector3()
  const plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0)
  const center = new THREE.Vector3()
  const projected = new THREE.Vector3()
  const viewPoint = new THREE.Vector3()
  return {
    projectBounds(index, positions, camera, width, height) {
      const shape = shapes[index]
      center.fromArray(positions, index * 3)
      projected.copy(center).project(camera)
      const x = ((projected.x + 1) * width) / 2
      const y = ((1 - projected.y) * height) / 2
      let left = Infinity,
        right = -Infinity,
        top = Infinity,
        bottom = -Infinity
      let nearDepth = Infinity
      for (const local of shape.rim) {
        viewPoint
          .copy(local)
          .applyQuaternion(shape.rotation)
          .multiplyScalar(scales[index])
          .add(center)
        projected.copy(viewPoint).project(camera)
        viewPoint.applyMatrix4(camera.matrixWorldInverse)
        nearDepth = Math.min(nearDepth, -viewPoint.z)
        left = Math.min(left, ((projected.x + 1) * width) / 2)
        right = Math.max(right, ((projected.x + 1) * width) / 2)
        top = Math.min(top, ((1 - projected.y) * height) / 2)
        bottom = Math.max(bottom, ((1 - projected.y) * height) / 2)
      }
      // Include the widest image stamps and their halo, not only the polygon fill.
      const brushMargin = shape.width * 1.35 * 2 * 0.35 * scales[index]
      const padding =
        (brushMargin * camera.projectionMatrix.elements[5] * height) /
        (2 * Math.max(camera.near, nearDepth - brushMargin))
      return {
        left: left - padding,
        right: right + padding,
        top: top - padding,
        bottom: bottom + padding,
        x,
        y,
        visible:
          nearDepth > camera.near && right >= 0 && left <= width && bottom >= 0 && top <= height
      }
    },
    normal: (index) => new THREE.Vector3(0, 0, 1).applyQuaternion(shapes[index].rotation),
    bounds: shapes.map((shape) => Math.max(...shape.rim.map((p) => p.length())) * 1.08),
    scales,
    anchor(index, linkIndex): THREE.Vector3 {
      const shape = shapes[index]
      const corner = shape.connections.findIndex((connection) => connection.index === linkIndex)
      if (corner < 0) throw new Error('Missing node corner for thread')
      return shape.corners[corner].clone().applyQuaternion(shape.rotation)
    },
    update(positions, focused, elapsed, selected = null): void {
      shapes.forEach((shape, i) => {
        scales[i] =
          (focused.has(i) ? 1.07 : 1) * (1 + Math.sin(elapsed * 0.18 + shape.phase) * 0.003)
      })
      let fillOffset = 0
      for (const { index, local } of fillLocal)
        for (let k = 0; k < local.length; k++) {
          fillVertices[fillOffset++] = positions[index * 3 + (k % 3)] + local[k] * scales[index]
        }
      fillGeometry.attributes.position.needsUpdate = true
      const point = new THREE.Vector3()
      shapes.forEach((shape, index) => {
        brush.setColor(index, selected === index ? shape.color : white)
        const light = travelingPulse(elapsed, 0.5, shape.pulse) * (focused.has(index) ? 1.2 : 1)
        shape.outline.forEach((local, i) => {
          point.copy(local).multiplyScalar(scales[index])
          point.x += positions[index * 3]
          point.y += positions[index * 3 + 1]
          point.z += positions[index * 3 + 2]
          brush.setPoint(index, i, point, light)
        })
      })
      brush.update()
    },
    resize: brush.resize,
    pick(ray, positions): number | null {
      let hit: number | null = null
      let nearest = Infinity
      shapes.forEach((shape, index) => {
        center.fromArray(positions, index * 3)
        localRay.copy(ray)
        localRay.origin.sub(center).applyQuaternion(shape.inverse).divideScalar(scales[index])
        localRay.direction.applyQuaternion(shape.inverse)
        if (!localRay.intersectPlane(plane, intersection)) return
        // Polygon hit testing makes the whole web selectable, including gaps between threads.
        let inside = false
        for (let i = 0, j = shape.rim.length - 1; i < shape.rim.length; j = i++) {
          const a = shape.rim[i]
          const b = shape.rim[j]
          if (
            a.y > intersection.y !== b.y > intersection.y &&
            intersection.x < ((b.x - a.x) * (intersection.y - a.y)) / (b.y - a.y) + a.x
          )
            inside = !inside
        }
        if (!inside) return
        intersection.multiplyScalar(scales[index]).applyQuaternion(shape.rotation).add(center)
        const distance = intersection.distanceToSquared(ray.origin)
        if (distance < nearest) {
          nearest = distance
          hit = index
        }
      })
      return hit
    },
    dispose(): void {
      scene.remove(faces)
      brush.dispose()
      fillGeometry.dispose()
      fillMaterial.dispose()
    }
  }
}
