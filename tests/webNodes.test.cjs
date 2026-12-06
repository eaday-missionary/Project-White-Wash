/* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/explicit-function-return-type -- Node geometry tests run with --experimental-strip-types. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { registerHooks } = require('node:module')
// Match the app bundler's extensionless TS imports when running geometry directly in Node.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './brushStroke' && context.parentURL?.includes('/KnowledgeWeb/'))
      return nextResolve('./brushStroke.ts', context)
    return nextResolve(specifier, context)
  }
})

async function fixture(id = 'topic', importance = 2, degree = 6) {
  const THREE = await import('three')
  const { createWebNodes } = await import('../src/renderer/src/components/KnowledgeWeb/webNodes.ts')
  const scene = new THREE.Scene()
  const links = Array.from({ length: degree }, (_, i) => ({ source: id, target: `neighbor-${i}` }))
  const webs = createWebNodes(scene, [{ id, name: id, importance }], links)
  const positions = new Float32Array([11, -7, 20])
  webs.update(positions, new Set(), 0)
  const center = new THREE.Vector3().fromArray(positions)
  const outline = scene.children.find((child) => child.name === 'brush-strokes')
  const attribute = outline.geometry.getAttribute('position')
  const vertices = Array.from({ length: attribute.count }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(attribute, i)
  )
  const tips = vertices.filter((point) => point.distanceTo(center) > 1)
  const u = tips[0].clone().sub(center).normalize()
  // Use a well-separated direction so Float32 rounding isn't amplified by a near-parallel pair.
  const v = tips
    .reduce((best, point) =>
      point.clone().sub(center).cross(u).lengthSq() > best.clone().sub(center).cross(u).lengthSq()
        ? point
        : best
    )
    .clone()
    .sub(center)
    .normalize()
  const normal = new THREE.Vector3().crossVectors(u, v).normalize()
  return { THREE, scene, webs, positions, center, vertices, normal, u }
}

test('translucent nodes have layered image brush outlines and stable varied orientations', async () => {
  const a = await fixture()
  const b = await fixture()
  const c = await fixture('another-topic')
  try {
    assert.equal(
      a.scene.children.length,
      3,
      'Outline, pulse halo, and translucent fill are batched'
    )
    assert.ok(a.vertices.length >= 24, 'Outlined polygons have no interior chords')
    const face = a.scene.children.find((child) => child.material.isMeshBasicMaterial)
    assert.equal(face.material.opacity, 0.5)
    const brush = a.scene.children[0]
    assert.ok(brush.geometry.index.count > 30, 'Overlapping image strips use batched triangles')
    const width = brush.geometry.getAttribute('stampWidth')
    assert.ok(width.getX(0) >= 4, 'Node edges have substantial image strip width')
    assert.equal(brush.material.transparent, true)
    assert.equal(face.material.color.getHex(), 0xffffff)
    for (const point of a.vertices) {
      assert.ok(
        Math.abs(point.clone().sub(a.center).dot(a.normal)) < 0.00002,
        'Every thread stays in the same plane'
      )
    }
    assert.deepEqual(
      a.vertices.map((v) => v.toArray()),
      b.vertices.map((v) => v.toArray())
    )
    assert.ok(Math.abs(a.normal.dot(c.normal)) < 0.99, 'Different IDs have different planes')
    assert.ok(
      Math.max(...a.vertices.map((p) => p.distanceTo(a.center))) > 20,
      'Node has a substantial world-space radius'
    )
  } finally {
    a.webs.dispose()
    b.webs.dispose()
    c.webs.dispose()
  }
})

test('web faces can be picked through gaps from both sides and remain attached while highlighted', async () => {
  const f = await fixture()
  const { THREE, webs, positions, center, normal, u } = f
  try {
    // Aim well away from the tiny center, through an open area of the web's plane.
    const target = center.clone().addScaledVector(webs.anchor(0, 0), 0.25)
    for (const side of [-1, 1]) {
      const origin = target.clone().addScaledVector(normal, side * 100)
      const ray = new THREE.Ray(origin, target.clone().sub(origin).normalize())
      assert.equal(webs.pick(ray, positions), 0)
    }
    const outside = center.clone().addScaledVector(u, 100)
    assert.equal(
      webs.pick(
        new THREE.Ray(outside.clone().addScaledVector(normal, 100), normal.clone().negate()),
        positions
      ),
      null
    )
    const anchor = webs.anchor(0, 0)
    webs.update(positions, new Set([0]), 0)
    const attachment = anchor.clone().multiplyScalar(webs.scales[0]).add(center)
    const frame = f.scene.children[0].geometry.getAttribute('position')
    assert.ok(
      Array.from({ length: frame.count }, (_, i) =>
        new THREE.Vector3().fromBufferAttribute(frame, i).distanceTo(attachment)
      ).some((distance) => distance < 0.00002)
    )
    let released = 0
    f.scene.children.forEach((line) => {
      line.geometry.addEventListener('dispose', () => released++)
      line.material.addEventListener('dispose', () => released++)
    })
    webs.dispose()
    assert.equal(released, 6)
    assert.equal(f.scene.children.length, 0)
  } catch (error) {
    webs.dispose()
    throw error
  }
})

test('each connection receives a distinct corner and topology changes rebuild the outline', async () => {
  for (const degree of [0, 1, 2, 3, 6, 7]) {
    const f = await fixture('changing-topic', 2, degree)
    try {
      const anchors = Array.from({ length: degree }, (_, i) =>
        f.webs.anchor(0, i).toArray().join(',')
      )
      assert.equal(new Set(anchors).size, degree)
      assert.throws(() => f.webs.anchor(0, degree), /Missing node corner/)
      assert.equal(
        f.scene.children.some((child) => child.material.isMeshBasicMaterial),
        true
      )
      if (degree <= 2) {
        const outline = f.scene.children[0].geometry.getAttribute('position')
        const radii = Array.from({ length: outline.count }, (_, i) =>
          new f.THREE.Vector3().fromBufferAttribute(outline, i).distanceTo(f.center)
        )
        assert.ok(
          Math.max(...radii) - Math.min(...radii) < 0.08,
          'Sparse node stamps follow the circle within sampling tolerance'
        )
      }
    } finally {
      f.webs.dispose()
    }
  }
})

test('image stamps overlap with varied axial rolls and share their atlas without owning it', async () => {
  const THREE = await import('three')
  const { createBrushStrokes } =
    await import('../src/renderer/src/components/KnowledgeWeb/brushStroke.ts')
  const scene = new THREE.Scene()
  const texture = new THREE.Texture()
  const points = Array.from({ length: 61 }, (_, i) => new THREE.Vector3(0, 0, i * 10))
  const brush = createBrushStrokes(scene, [{ points, width: 18, seed: 42 }], texture)
  try {
    const across = brush.geometry.getAttribute('strokeAcross')
    const image = brush.geometry.getAttribute('stampImage')
    const rolls = new Set(),
      images = new Set()
    for (let i = 0; i < across.count; i++) {
      const normal = new THREE.Vector3().fromBufferAttribute(across, i)
      assert.ok(Math.abs(normal.z) < 0.000001, 'Roll never turns away from the forward axis')
      assert.ok(Math.abs(normal.length() - 1) < 0.000001)
      rolls.add(Math.atan2(normal.y, normal.x).toFixed(2))
      images.add(image.getX(i))
    }
    assert.ok(rolls.size > 15, 'Overlapping strips have many different fixed axial rolls')
    assert.equal(images.size, 10, 'The layered stroke uses all ten supplied brushes')
    assert.ok(across.count > points.length * 6, 'Multiple image strips overlap along the path')
    scene.children
      .filter((mesh) => mesh.name.startsWith('brush-'))
      .forEach((mesh) => assert.equal(mesh.material.uniforms.atlas.value, texture))
    const center = scene.getObjectByName('thread-center-lines')
    assert.equal(center.material.opacity, 1)
    const width = brush.geometry.getAttribute('stampWidth')
    const opacity = brush.geometry.getAttribute('stampOpacity')
    for (let i = 0; i < width.count; i++) {
      assert.ok(width.getX(i) >= 18 * 0.7 && width.getX(i) <= 18 * 1.35 * 2)
      assert.equal(opacity.getX(i), 1, 'Image stamps have no additional transparency')
    }
    brush.setPoint(0, points.length - 1, points.at(-1), 3)
    brush.update()
    const lights = brush.geometry.getAttribute('light')
    assert.equal(Math.max(...lights.array), 3, 'Light reaches all stamps at the endpoint')
    assert.equal(Math.min(...lights.array), 0, 'The rest of the stroke stays unlit')
    let textureDisposals = 0
    texture.addEventListener('dispose', () => textureDisposals++)
    brush.dispose()
    assert.equal(textureDisposals, 0, 'The renderer owns the shared atlas lifetime')
    assert.equal(scene.children.length, 0)
  } finally {
    if (scene.children.length) brush.dispose()
    texture.dispose()
  }
})

test('regular polygons have equal edges, even corners, and matching translucent fills', async () => {
  for (const degree of [3, 4, 5, 6, 8, 12]) {
    const f = await fixture(`regular-${degree}`, 2, degree)
    try {
      const points = Array.from({ length: degree }, (_, i) => f.webs.anchor(0, i))
      const axis = points[0].clone().normalize()
      const across = f.webs.normal(0).cross(axis)
      points.sort(
        (a, b) => Math.atan2(a.dot(across), a.dot(axis)) - Math.atan2(b.dot(across), b.dot(axis))
      )
      const radius = points[0].length()
      const edge = points[0].distanceTo(points[1])
      points.forEach((point, i) => {
        assert.ok(Math.abs(point.length() - radius) < 1e-8)
        assert.ok(Math.abs(point.distanceTo(points[(i + 1) % degree]) - edge) < 1e-8)
      })
      const polygonArea = (degree * radius ** 2 * Math.sin((2 * Math.PI) / degree)) / 2
      const fill = f.scene.children.find((child) => child.material.isMeshBasicMaterial).geometry
        .attributes.position
      let area = 0
      for (let i = 0; i < fill.count; i += 3) {
        const a = new f.THREE.Vector3().fromBufferAttribute(fill, i)
        const b = new f.THREE.Vector3().fromBufferAttribute(fill, i + 1)
        const c = new f.THREE.Vector3().fromBufferAttribute(fill, i + 2)
        area += b.sub(a).cross(c.sub(a)).length() / 2
      }
      assert.ok(Math.abs(area / f.webs.scales[0] ** 2 - polygonArea) < 0.01)
    } finally {
      f.webs.dispose()
    }
  }
})

test('new node attachment faces its creator while keeping a fixed random plane', async () => {
  const THREE = await import('three')
  const { addConnectedNode, deleteNode } =
    await import('../src/renderer/src/components/KnowledgeWeb/webModel.ts')
  const { createWebNodes } = await import('../src/renderer/src/components/KnowledgeWeb/webNodes.ts')
  const { sampleData } = await import('../src/renderer/src/components/KnowledgeWeb/sampleData.ts')
  for (let i = 0; i < 12; i++) {
    const graph = addConnectedNode(sampleData, 'starting-node')
    const node = graph.nodes[1]
    const scene = new THREE.Scene()
    const webs = createWebNodes(scene, graph.nodes, graph.links)
    try {
      const direction = new THREE.Vector3(...node.connectionDirection).normalize()
      assert.ok(
        webs.anchor(1, 0).normalize().dot(direction) > 0.99999,
        'Attachment aims back at the creator in 3D'
      )
      const after = deleteNode(graph, 'starting-node')
      assert.deepEqual(
        after.nodes[0].connectionDirection,
        node.connectionDirection,
        'Deleting the creator retains the authored orientation'
      )
    } finally {
      webs.dispose()
    }
  }
})

test('polygon generation is regular and deterministic for every connection count', async () => {
  const { createNodePolygon } =
    await import('../src/renderer/src/components/KnowledgeWeb/webNodes.ts')
  assert.deepEqual(createNodePolygon(1, 30), [])
  assert.deepEqual(createNodePolygon(2, 30), [])
  for (const count of [3, 4, 5, 6, 7, 8, 9, 10, 15, 24, 65]) {
    const points = createNodePolygon(count, 30)
    assert.deepEqual(points, createNodePolygon(count, 30))
    assert.equal(points.length, count)
    for (let i = 0; i < count; i++) {
      const next = points[(i + 1) % count]
      assert.ok(Math.abs(points[i].length() - 30) < 1e-9)
      assert.ok(Math.abs(points[i].distanceTo(next) - 60 * Math.sin(Math.PI / count)) < 1e-9)
    }
  }
})

test('projected menu exclusion bounds contain the full node at different camera angles and zooms', async () => {
  const f = await fixture('projection', 2, 4)
  try {
    for (const distance of [130, 300, 1500]) {
      const camera = new f.THREE.PerspectiveCamera(46, 1.5, 0.1, 20000)
      camera.position.copy(f.center).add(new f.THREE.Vector3(0.3, 0.2, 1).multiplyScalar(distance))
      camera.lookAt(f.center)
      camera.updateMatrixWorld()
      const bounds = f.webs.projectBounds(0, f.positions, camera, 1200, 800)
      assert.equal(bounds.visible, true)
      assert.ok(Math.abs(bounds.x - 600) < 1e-6 && Math.abs(bounds.y - 400) < 1e-6)
      for (const point of f.vertices) {
        const p = point.clone().project(camera)
        const x = (p.x + 1) * 600,
          y = (1 - p.y) * 400
        assert.ok(x > bounds.left && x < bounds.right && y > bounds.top && y < bounds.bottom)
      }
    }
  } finally {
    f.webs.dispose()
  }
})

test('line-only threads retain smooth width variation, full opacity, endpoint updates and traveling pulse data', async () => {
  const THREE = await import('three')
  const { createBrushStrokes } =
    await import('../src/renderer/src/components/KnowledgeWeb/brushStroke.ts')
  const scene = new THREE.Scene()
  const points = Array.from({ length: 301 }, (_, i) => new THREE.Vector3(i * 4, 0, 0))
  const batch = createBrushStrokes(scene, [{ points, width: 18, seed: 42 }], undefined, {
    showBrushes: false
  })
  try {
    assert.equal(
      scene.getObjectByName('brush-strokes'),
      undefined,
      'Image layers are disabled without deleting their implementation'
    )
    const line = scene.getObjectByName('thread-center-lines')
    assert.equal(line.material.opacity, 1)
    assert.ok(
      line.isMesh,
      'Variable-width threads use triangles instead of platform-limited native lines'
    )
    const widths = line.geometry.attributes.lineWidth.array
    assert.ok(Math.min(...widths) >= 2.2 && Math.max(...widths) <= 6.4)
    assert.ok(Math.max(...widths) - Math.min(...widths) > 2, 'Width changes are clearly visible')
    for (let i = 2; i < widths.length; i += 2)
      assert.ok(
        Math.abs(widths[i] - widths[i - 2]) < 0.2,
        'Width variation stays smooth along the curve'
      )
    batch.setPoint(0, 0, new THREE.Vector3(-10, 2, 0), 0)
    batch.setPoint(0, points.length - 1, points.at(-1), 3)
    batch.update()
    assert.equal(line.geometry.attributes.position.getX(0), -10)
    assert.equal(line.geometry.attributes.light.getX(0), 0)
    assert.equal(line.geometry.attributes.light.getX(widths.length - 1), 3)
    const pulse = scene.getObjectByName('thread-line-pulses')
    assert.equal(pulse.geometry, line.geometry)
    assert.equal(pulse.material.uniforms.glow.value, true)
    batch.dispose()
    assert.equal(scene.children.length, 0)
  } finally {
    if (scene.children.length) batch.dispose()
  }
})

test('hover paint advances from either endpoint and clears without affecting center lines', async () => {
  const THREE = await import('three')
  const { createBrushStrokes, hoverBrushVisibility } =
    await import('../src/renderer/src/components/KnowledgeWeb/brushStroke.ts')
  assert.equal(hoverBrushVisibility(0.1, 0, 1), 0)
  assert.equal(hoverBrushVisibility(0.1, 0.5, 1), 1)
  assert.equal(hoverBrushVisibility(0.9, 0.5, 1), 0)
  assert.equal(hoverBrushVisibility(0.9, 0.5, 1, true), 1)
  assert.equal(hoverBrushVisibility(0.1, 0.5, 1, true), 0)
  assert.equal(hoverBrushVisibility(1, 1.1, 1), 1)
  const scene = new THREE.Scene()
  const points = Array.from({ length: 101 }, (_, i) => new THREE.Vector3(i * 10, 0, 0))
  const batch = createBrushStrokes(scene, [{ points, width: 18, seed: 42 }], undefined, {
    hoverOnly: true
  })
  try {
    const visibility = batch.geometry.attributes.visibility
    assert.equal(Math.max(...visibility.array), 0, 'Paint starts hidden')
    for (let i = 0; i < points.length; i++)
      batch.setPoint(0, i, points[i], 0, 1, hoverBrushVisibility(i / 100, 0.5, 1))
    batch.update()
    assert.equal(Math.max(...visibility.array), 1)
    assert.equal(Math.min(...visibility.array), 0)
    for (let i = 0; i < points.length; i++) batch.setPoint(0, i, points[i], 0, 1, 0)
    batch.update()
    assert.equal(Math.max(...visibility.array), 0, 'Leaving a node clears every brush immediately')
    assert.ok(
      scene.getObjectByName('thread-center-lines').geometry.index.count > 0,
      'Center line remains visible'
    )
  } finally {
    batch.dispose()
  }
})

test('node fills retain stable colors and only selected edges inherit their color', async () => {
  const { nodeColor } = await import('../src/renderer/src/components/KnowledgeWeb/webNodes.ts')
  const f = await fixture('colored-topic')
  try {
    const color = new f.THREE.Color(
      nodeColor({ id: 'colored-topic', name: 'Topic', importance: 2 })
    )
    const fill = f.scene.children.find((child) => child.material.isMeshBasicMaterial)
    assert.equal(fill.material.opacity, 0.5)
    assert.equal(fill.material.vertexColors, true)
    const painted = new f.THREE.Color().fromBufferAttribute(fill.geometry.attributes.color, 0)
    assert.ok(
      Math.abs(painted.r - color.r) +
        Math.abs(painted.g - color.g) +
        Math.abs(painted.b - color.b) <
        1e-6
    )
    const edge = f.scene.children.find((child) => child.name === 'brush-strokes')
    const read = () =>
      new f.THREE.Color().fromBufferAttribute(edge.geometry.attributes.strokeColor, 0)
    assert.equal(read().getHexString(), 'ffffff')
    f.webs.update(f.positions, new Set([0]), 0, 0)
    assert.equal(read().getHexString(), color.getHexString())
    f.webs.update(f.positions, new Set([0]), 0, null)
    assert.equal(read().getHexString(), 'ffffff', 'Hover alone leaves edges white')
    assert.equal(nodeColor({ id: 'other', color: '#123abc' }), '#123abc')
    assert.equal(nodeColor({ id: 'colored-topic' }), nodeColor({ id: 'colored-topic' }))
    assert.notEqual(nodeColor({ id: 'other' }), nodeColor({ id: 'colored-topic' }))
  } finally {
    f.webs.dispose()
  }
})
