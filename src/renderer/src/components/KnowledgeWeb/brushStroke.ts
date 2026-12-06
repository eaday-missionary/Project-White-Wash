import * as THREE from 'three'

export interface BrushPath {
  points: readonly THREE.Vector3[]
  width: number
  seed: number
  closed?: boolean
}

interface BrushBatch {
  setColor: (path: number, color: THREE.Color) => void
  geometry: THREE.BufferGeometry
  setPoint: (
    path: number,
    index: number,
    point: THREE.Vector3,
    light: number,
    emphasis?: number,
    brushVisibility?: number
  ) => void
  update: () => void
  resize: (width: number, height: number) => void
  dispose: () => void
}

/** Paint grows from the hovered endpoint; callers use zero visibility immediately on hover exit. */
export function hoverBrushVisibility(
  progress: number,
  age: number,
  duration: number,
  reverse = false
): number {
  const distance = reverse ? 1 - progress : progress
  return THREE.MathUtils.smoothstep(age / duration - distance, 0, 0.06)
}

/** Real image stamps overlap on bent strips. Every strip has a fixed roll about its path tangent. */
export function createBrushStrokes(
  scene: THREE.Scene,
  paths: readonly BrushPath[],
  atlas?: THREE.Texture,
  options: {
    showBrushes?: boolean
    hoverOnly?: boolean
    worldSpace?: boolean
    worldWidthScale?: number
  } = {}
): BrushBatch {
  const vertices: number[] = [],
    normals: number[] = [],
    paint: number[] = [],
    indices: number[] = []
  const samples: { path: number; a: number; b: number; fraction: number }[] = []
  const sources = paths.map((path) => ({
    color: new THREE.Color(0xffffff),
    points: path.points.map((point) => point.clone()),
    lights: new Float32Array(path.points.length),
    emphasis: new Float32Array(path.points.length).fill(1),
    visibility: new Float32Array(path.points.length).fill(options.hoverOnly ? 0 : 1)
  }))
  paths.forEach((path, pathIndex) => {
    if (options.showBrushes === false || path.points.length < 2) return
    let seed = (path.seed * 65536) | 0
    const random = (): number => {
      seed = (Math.imul(seed ^ (seed >>> 16), 0x45d9f3b) + 0x6d2b79f5) | 0
      return (seed >>> 0) / 4294967296
    }
    const distances = [0]
    path.points
      .slice(1)
      .forEach((point, i) => distances.push(distances[i] + point.distanceTo(path.points[i])))
    const length = distances.at(-1)!
    if (length < 0.001) return
    const last = path.points.length - 1
    const tangents = path.points.map((_, i) => {
      const before = path.points[i === 0 && path.closed ? last - 1 : Math.max(0, i - 1)]
      const after = path.points[i === last && path.closed ? 1 : Math.min(last, i + 1)]
      return after.clone().sub(before).normalize()
    })
    // Parallel transport avoids arbitrary flips in the strip's local frame on a 3D curve.
    const normal = new THREE.Vector3(0, 1, 0)
    if (Math.abs(normal.dot(tangents[0])) > 0.9) normal.set(1, 0, 0)
    normal.addScaledVector(tangents[0], -normal.dot(tangents[0])).normalize()
    const frames = tangents.map((tangent, i) => {
      if (i)
        normal.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(tangents[i - 1], tangent))
      return normal.clone()
    })
    const sample = (distance: number): { a: number; b: number; fraction: number } => {
      const d = path.closed
        ? ((distance % length) + length) % length
        : Math.max(0, Math.min(length, distance))
      let a = 0
      while (a < last - 1 && distances[a + 1] < d) a++
      const b = a + 1
      return {
        a,
        b,
        fraction: (d - distances[a]) / Math.max(0.000001, distances[b] - distances[a])
      }
    }
    // Shorter stamps track the node rims; longer stamps stretch along connections.
    const nominalLength = Math.min(
      path.closed ? 48 : 150,
      Math.max(path.closed ? 25 : 75, length * 0.22)
    )
    const spacing = nominalLength * 0.44
    for (
      let center = path.closed ? 0 : nominalLength * 0.18;
      center < length + (path.closed ? 0 : nominalLength * 0.2);
      center += spacing
    ) {
      // Three independent rolls cover the cross section without ever yawing away from the curve.
      for (let layer = 0; layer < 3; layer++) {
        const span = nominalLength * (0.85 + random() * 0.4)
        const stampBegin = center - span / 2
        const stampEnd = center + span / 2
        const begin = path.closed ? stampBegin : Math.max(0, stampBegin)
        const end = path.closed ? stampEnd : Math.min(length, stampEnd)
        if (end <= begin) continue
        const roll = random() * Math.PI * 2
        // Preserve the existing stamp width as the lower bound, then vary up to twice it.
        const previousWidth = path.width * (0.7 + random() * 0.65)
        const width = previousWidth * (1 + random())
        const opacity = 1
        const image = Math.floor(random() * 10)
        // Keep every original curve knot, so strips bend smoothly and hit attachment corners exactly.
        const knots = [begin]
        for (
          let cycle = path.closed ? Math.floor(begin / length) : 0;
          cycle <= (path.closed ? Math.floor(end / length) : 0);
          cycle++
        ) {
          distances.forEach((d) => {
            const at = d + cycle * length
            if (at > begin && at < end && knots.at(-1) !== at) knots.push(at)
          })
        }
        knots.push(end)
        const first = vertices.length / 3
        knots.forEach((d, i) => {
          const { a, b, fraction } = sample(d)
          const point = path.points[a].clone().lerp(path.points[b], fraction)
          const tangent = tangents[a].clone().lerp(tangents[b], fraction).normalize()
          const across = frames[a].clone().lerp(frames[b], fraction)
          across
            .addScaledVector(tangent, -across.dot(tangent))
            .normalize()
            .applyAxisAngle(tangent, roll)
          for (const side of [-0.5, 0.5]) {
            vertices.push(...point.toArray())
            normals.push(...across.toArray())
            // uv goes up the original tall image; width compresses it across the strip.
            // Clip the stamp geometry at attachments, keeping paint from its opaque middle there.
            paint.push(side + 0.5, (d - stampBegin) / span, width, image, opacity)
            samples.push({ path: pathIndex, a, b, fraction })
          }
          if (i < knots.length - 1) {
            const v = first + i * 2
            indices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
          }
        })
      }
    }
  })
  const geometry = new THREE.BufferGeometry()
  geometry.setIndex(indices)
  const positions = new Float32Array(vertices)
  const colors = new Float32Array(samples.length * 3).fill(1)
  geometry.setAttribute(
    'strokeColor',
    new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage)
  )
  const lights = new Float32Array(samples.length)
  const emphasis = new Float32Array(samples.length).fill(1)
  const visibility = new Float32Array(samples.length).fill(options.hoverOnly ? 0 : 1)
  geometry.setAttribute(
    'position',
    new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage)
  )
  geometry.setAttribute('strokeAcross', new THREE.BufferAttribute(new Float32Array(normals), 3))
  const paintBuffer = new THREE.InterleavedBuffer(new Float32Array(paint), 5)
  geometry.setAttribute('stampUv', new THREE.InterleavedBufferAttribute(paintBuffer, 2, 0))
  geometry.setAttribute('stampWidth', new THREE.InterleavedBufferAttribute(paintBuffer, 1, 2))
  geometry.setAttribute('stampImage', new THREE.InterleavedBufferAttribute(paintBuffer, 1, 3))
  geometry.setAttribute('stampOpacity', new THREE.InterleavedBufferAttribute(paintBuffer, 1, 4))
  geometry.setAttribute(
    'light',
    new THREE.BufferAttribute(lights, 1).setUsage(THREE.DynamicDrawUsage)
  )
  geometry.setAttribute(
    'emphasis',
    new THREE.BufferAttribute(emphasis, 1).setUsage(THREE.DynamicDrawUsage)
  )
  geometry.setAttribute(
    'visibility',
    new THREE.BufferAttribute(visibility, 1).setUsage(THREE.DynamicDrawUsage)
  )
  const vertexShader = `
    attribute vec3 strokeAcross;
    attribute vec3 strokeColor;
    varying vec3 brushColor;
    attribute vec2 stampUv;
    attribute float stampWidth;
    attribute float stampImage;
    attribute float stampOpacity;
    attribute float light;
    attribute float emphasis;
    attribute float visibility;
    varying float brushVisibility;
    uniform vec2 resolution;
    uniform float spread;
    uniform bool worldSpace;
    uniform float worldWidthScale;
    varying vec2 brushUv;
    varying float brushImage;
    varying float brushOpacity;
    varying float brushLight;
    varying float brushEmphasis;
    void main() {
      brushColor = strokeColor;
      brushUv = stampUv; brushImage = stampImage; brushOpacity = stampOpacity;
      brushLight = light; brushEmphasis = emphasis; brushVisibility = visibility;
      vec4 center = modelViewMatrix * vec4(position, 1.0);
      // World-space paint recedes naturally with the graph; screen sizing remains optional.
      float widthScale = worldSpace ? worldWidthScale : 2.0 * max(0.1, -center.z) / (projectionMatrix[1][1] * resolution.y);
      vec3 across = mat3(modelViewMatrix) * strokeAcross;
      center.xyz += across * (stampUv.x - 0.5) * stampWidth * spread * widthScale;
      gl_Position = projectionMatrix * center;
    }
  `
  const fragmentShader = `
    uniform sampler2D atlas;
    varying vec3 brushColor;
    uniform bool glow;
    varying float brushVisibility;
    varying vec2 brushUv;
    varying float brushImage;
    varying float brushOpacity;
    varying float brushLight;
    varying float brushEmphasis;
    void main() {
      if (brushVisibility < 0.001) discard;
      float column = mod(floor(brushImage + 0.5), 2.0);
      float row = floor((brushImage + 0.5) / 2.0);
      vec2 atlasUv = vec2((column * 260.0 + 2.0 + brushUv.x * 256.0) / 520.0,
                         1.0 - (row * 516.0 + 2.0 + (1.0 - brushUv.y) * 512.0) / 2580.0);
      vec4 brush = texture2D(atlas, atlasUv);
      // White paint supplies coverage; black/transparent pixels never leave rectangular cards.
      float coverage = pow(brush.a * brush.r, 0.65) * brushVisibility;
      if (coverage < 0.015) discard;
      if (glow) {
        float feather = pow(max(0.0, 1.0 - abs(brushUv.x * 2.0 - 1.0)), 2.0);
        gl_FragColor = vec4(brushColor, coverage * feather * brushOpacity * min(0.42, brushLight * 0.14));
      } else {
        float brightness = (0.94 + min(brushLight, 1.5) * 0.25) * brushEmphasis;
        gl_FragColor = vec4(brushColor * brightness, coverage * brushOpacity);
      }
      #include <colorspace_fragment>
    }
  `
  const material = new THREE.ShaderMaterial({
    uniforms: {
      atlas: { value: atlas ?? null },
      resolution: { value: new THREE.Vector2(1, 1) },
      spread: { value: 1 },
      worldSpace: { value: options.worldSpace ?? false },
      worldWidthScale: { value: options.worldWidthScale ?? 0.35 },
      glow: { value: false }
    },
    vertexShader,
    fragmentShader,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide
  })
  const haloMaterial = material.clone()
  haloMaterial.uniforms.atlas.value = atlas ?? null
  haloMaterial.uniforms.spread.value = 2
  haloMaterial.uniforms.glow.value = true
  haloMaterial.blending = THREE.AdditiveBlending
  const meshes = [material, haloMaterial].map((paintMaterial) => {
    const mesh = new THREE.Mesh(geometry, paintMaterial)
    mesh.name = paintMaterial === material ? 'brush-strokes' : 'brush-pulse-halos'
    mesh.renderOrder = paintMaterial === material ? 1 : 2
    mesh.frustumCulled = false
    if (options.showBrushes !== false) scene.add(mesh)
    return mesh
  })
  // Screen-space ribbons provide variable width on Windows, where native WebGL lines stay 1px.
  const centerSamples: { path: number; index: number }[] = []
  const centerIndices: number[] = [],
    centerWidths: number[] = [],
    centerSides: number[] = []
  paths.forEach((path, pathIndex) => {
    if (path.closed) return
    let distance = 0
    const phase = path.seed * 1.73
    const noise = (k: number): number => {
      const n = Math.sin(k * 127.1 + phase) * 43758.5453
      return n - Math.floor(n)
    }
    for (let i = 0; i < path.points.length; i++) {
      if (i) distance += path.points[i].distanceTo(path.points[i - 1])
      const along = distance / 140
      const knot = Math.floor(along),
        fraction = along - knot
      const smooth = fraction * fraction * (3 - 2 * fraction)
      const width = 2.2 + 4.2 * THREE.MathUtils.lerp(noise(knot), noise(knot + 1), smooth)
      const v = centerSamples.length
      for (const side of [-1, 1]) {
        centerSamples.push({ path: pathIndex, index: i })
        centerWidths.push(width)
        centerSides.push(side)
      }
      if (i < path.points.length - 1) centerIndices.push(v, v + 1, v + 2, v + 1, v + 3, v + 2)
    }
  })
  const centerPositions = new Float32Array(centerSamples.length * 3)
  const centerPrevious = new Float32Array(centerPositions.length)
  const centerNext = new Float32Array(centerPositions.length)
  const centerLights = new Float32Array(centerSamples.length)
  const centerEmphasis = new Float32Array(centerSamples.length).fill(1)
  const centerGeometry = new THREE.BufferGeometry()
  centerGeometry.setIndex(centerIndices)
  for (const [name, array, size] of [
    ['position', centerPositions, 3],
    ['previous', centerPrevious, 3],
    ['next', centerNext, 3],
    ['light', centerLights, 1],
    ['emphasis', centerEmphasis, 1]
  ] as const)
    centerGeometry.setAttribute(
      name,
      new THREE.BufferAttribute(array, size).setUsage(THREE.DynamicDrawUsage)
    )
  centerGeometry.setAttribute('lineWidth', new THREE.Float32BufferAttribute(centerWidths, 1))
  centerGeometry.setAttribute('side', new THREE.Float32BufferAttribute(centerSides, 1))
  const centerMaterial = new THREE.ShaderMaterial({
    uniforms: {
      resolution: { value: new THREE.Vector2(1, 1) },
      spread: { value: 1 },
      glow: { value: false }
    },
    vertexShader: `
      attribute vec3 previous; attribute vec3 next;
      attribute float lineWidth; attribute float side; attribute float light; attribute float emphasis;
      uniform vec2 resolution; uniform float spread;
      varying float edge; varying float pulse; varying float strength;
      void main() {
        vec4 center = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        vec4 before = projectionMatrix * modelViewMatrix * vec4(previous, 1.0);
        vec4 after = projectionMatrix * modelViewMatrix * vec4(next, 1.0);
        vec2 tangent = (after.xy / after.w - before.xy / before.w) * resolution;
        float span = length(tangent);
        vec2 normal = span > 0.00001 ? vec2(-tangent.y, tangent.x) / span : vec2(1.0, 0.0);
        center.xy += normal * side * lineWidth * spread / resolution * center.w;
        gl_Position = center; edge = side; pulse = light; strength = emphasis;
      }
    `,
    fragmentShader: `
      uniform bool glow;
      varying float edge; varying float pulse; varying float strength;
      void main() {
        float coverage = 1.0 - smoothstep(1.0 - max(fwidth(edge), 0.001), 1.0, abs(edge));
        if (glow) {
          float feather = pow(max(0.0, 1.0 - abs(edge)), 2.0);
          gl_FragColor = vec4(vec3(1.0), coverage * feather * min(0.85, pulse * 0.32));
        } else {
          gl_FragColor = vec4(vec3(strength), coverage);
        }
      }
    `,
    transparent: true,
    opacity: 1,
    depthWrite: false,
    side: THREE.DoubleSide
  })
  const centerHaloMaterial = centerMaterial.clone()
  centerHaloMaterial.uniforms.glow.value = true
  centerHaloMaterial.uniforms.spread.value = 4
  centerHaloMaterial.blending = THREE.AdditiveBlending
  const centerMeshes = [centerMaterial, centerHaloMaterial].map((lineMaterial, i) => {
    const mesh = new THREE.Mesh(centerGeometry, lineMaterial)
    mesh.name = i ? 'thread-line-pulses' : 'thread-center-lines'
    mesh.frustumCulled = false
    mesh.renderOrder = i ? 2 : 0
    if (centerSamples.length) scene.add(mesh)
    return mesh
  })
  return {
    geometry,
    setColor(path, color): void {
      sources[path].color.copy(color)
    },
    setPoint(path, index, point, light, strength = 1, brushVisibility = 1): void {
      sources[path].points[index].copy(point)
      sources[path].lights[index] = light
      sources[path].emphasis[index] = strength
      sources[path].visibility[index] = brushVisibility
    },
    update(): void {
      samples.forEach(({ path, a, b, fraction }, i) => {
        const source = sources[path]
        source.color.toArray(colors, i * 3)
        for (let axis = 0; axis < 3; axis++)
          positions[i * 3 + axis] = THREE.MathUtils.lerp(
            source.points[a].getComponent(axis),
            source.points[b].getComponent(axis),
            fraction
          )
        lights[i] = THREE.MathUtils.lerp(source.lights[a], source.lights[b], fraction)
        emphasis[i] = THREE.MathUtils.lerp(source.emphasis[a], source.emphasis[b], fraction)
        visibility[i] = THREE.MathUtils.lerp(source.visibility[a], source.visibility[b], fraction)
      })
      centerSamples.forEach(({ path, index }, i) => {
        const source = sources[path]
        source.points[index].toArray(centerPositions, i * 3)
        source.points[Math.max(0, index - 1)].toArray(centerPrevious, i * 3)
        source.points[Math.min(source.points.length - 1, index + 1)].toArray(centerNext, i * 3)
        centerLights[i] = source.lights[index]
        centerEmphasis[i] = source.emphasis[index]
      })
      for (const name of ['position', 'previous', 'next', 'light', 'emphasis'])
        centerGeometry.attributes[name].needsUpdate = true
      geometry.attributes.strokeColor.needsUpdate = true
      geometry.attributes.position.needsUpdate = true
      geometry.attributes.light.needsUpdate = true
      geometry.attributes.emphasis.needsUpdate = true
      geometry.attributes.visibility.needsUpdate = true
    },
    resize(width, height): void {
      for (const paintMaterial of [material, haloMaterial, centerMaterial, centerHaloMaterial])
        paintMaterial.uniforms.resolution.value.set(width, height)
    },
    dispose(): void {
      scene.remove(...meshes, ...centerMeshes)
      centerGeometry.dispose()
      centerMaterial.dispose()
      centerHaloMaterial.dispose()
      geometry.dispose()
      material.dispose()
      haloMaterial.dispose()
    }
  }
}
