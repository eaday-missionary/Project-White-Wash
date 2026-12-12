/* eslint-disable @typescript-eslint/no-require-imports -- Node tests use TypeScript stripping. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { registerHooks } = require('node:module')
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === './brushStroke' && context.parentURL?.includes('/KnowledgeWeb/'))
      return nextResolve('./brushStroke.ts', context)
    return nextResolve(specifier, context)
  }
})

test('new topics stay within the placement range; rename and deletion retain unrelated nodes', async () => {
  const { addConnectedNode, renameNode, deleteNode } =
    await import('../src/renderer/src/components/KnowledgeWeb/webModel.ts')
  const { sampleData } = await import('../src/renderer/src/components/KnowledgeWeb/sampleData.ts')
  assert.equal(sampleData.nodes.length, 1)
  assert.equal(sampleData.links.length, 0)
  let graph = sampleData
  for (let i = 0; i < 12; i++) {
    const source = graph.nodes[Math.floor(i / 3)]
    const before = graph
    graph = addConnectedNode(graph, source.id)
    const added = graph.nodes.at(-1)
    const distance = Math.hypot(...added.position.map((v, i) => v - source.position[i]))
    assert.ok(distance >= 600 && distance <= 1600)
    before.nodes.forEach((node) =>
      assert.ok(Math.hypot(...added.position.map((v, i) => v - node.position[i])) >= 600)
    )
    assert.deepEqual(graph.nodes.slice(0, -1), before.nodes, 'Existing nodes remain fixed')
    assert.equal(graph.links.at(-1).source, source.id)
    assert.equal(graph.links.at(-1).target, added.id)
  }
  assert.equal(new Set(graph.nodes.map((n) => n.id)).size, graph.nodes.length)
  const id = graph.nodes[1].id
  graph = renameNode(graph, id, '  My topic  ', '#123abc')
  assert.equal(graph.nodes[1].color, '#123abc')
  graph = renameNode(graph, id, 'My topic')
  assert.equal(graph.nodes[1].color, '#123abc', 'Renaming preserves the chosen color')
  assert.equal(graph.nodes[1].name, 'My topic')
  const count = graph.nodes.length
  graph = deleteNode(graph, id)
  assert.equal(graph.nodes.length, count - 1)
  assert.ok(graph.links.every((link) => link.source !== id && link.target !== id))
  assert.equal(renameNode(graph, graph.nodes[0].id, '   '), graph)
  const reached = new Set([graph.nodes[0].id])
  for (let i = 0; i < graph.nodes.length; i++)
    for (const link of graph.links) {
      if (reached.has(link.source)) reached.add(link.target)
      if (reached.has(link.target)) reached.add(link.source)
    }
  assert.equal(reached.size, graph.nodes.length, 'Deleting a junction preserves the connected web')
})

test('sharp thread routes exit within each node plane and avoid all node bounds', async () => {
  const THREE = await import('three')
  const { routeThread } =
    await import('../src/renderer/src/components/KnowledgeWeb/threadRouting.ts')
  const a = { center: new THREE.Vector3(0, 0, 0), radius: 32 }
  const b = { center: new THREE.Vector3(180, 0, 0), radius: 32 }
  const obstacle = { center: new THREE.Vector3(90, 50, 0), radius: 30 }
  const start = new THREE.Vector3(0, 28, 0)
  const end = new THREE.Vector3(180, 28, 0)
  const obstacles = [a, b, obstacle]
  const path = routeThread(start, end, a, b, obstacles)
  assert.ok(path.length >= 4)
  assert.ok(path[1].clone().sub(start).normalize().dot(start.clone().normalize()) > 0.99999)
  assert.ok(
    path.at(-2).clone().sub(end).normalize().dot(end.clone().sub(b.center).normalize()) > 0.99999
  )
  for (let i = 1; i < path.length - 2; i++) {
    const segment = new THREE.Line3(path[i], path[i + 1])
    for (const node of obstacles)
      assert.ok(
        segment
          .closestPointToPoint(node.center, true, new THREE.Vector3())
          .distanceTo(node.center) >=
          node.radius + 1.99
      )
  }
})

test('thread pulses travel sequentially along arc length, with a quiet interval', async () => {
  const { travelingPulse } = await import('../src/renderer/src/components/KnowledgeWeb/webNodes.ts')
  const pulse = { period: 5, offset: 0, strength: 3, seed: 2 }
  const peaks = [0.1, 0.5, 0.9].map((distance) => {
    let maximum = 0,
      at = 0
    for (let i = 0; i < 500; i++) {
      const t = i / 100
      const light = travelingPulse(t, distance, pulse)
      if (light > maximum) {
        maximum = light
        at = t
      }
    }
    assert.ok(maximum > 2, 'Bright packet reaches every part of the thread')
    return at
  })
  assert.ok(
    (peaks[0] < peaks[1] && peaks[1] < peaks[2]) || (peaks[0] > peaks[1] && peaks[1] > peaks[2])
  )
  assert.ok(Math.abs(peaks[0] - peaks[2]) > 1)
  assert.equal(travelingPulse(4.5, 0.5, pulse), 0)
})

test('unobstructed bends are farther out, inside the controlled middle range', async () => {
  const { Vector3 } = await import('three')
  const { routeThread } =
    await import('../src/renderer/src/components/KnowledgeWeb/threadRouting.ts')
  const a = { center: new Vector3(), radius: 40 }
  const b = { center: new Vector3(600, 0, 0), radius: 40 }
  const start = new Vector3(0, 35, 0),
    end = new Vector3(600, 0, 35)
  const route = routeThread(start, end, a, b, [a, b], [0.26, 0.42])
  assert.ok(Math.abs(route[1].distanceTo(start) - 156) < 1e-6)
  assert.ok(Math.abs(route.at(-2).distanceTo(end) - 252) < 1e-6)
})

test('rendered brush paths round every routing join and keep their endpoints', async () => {
  const { Vector3 } = await import('three')
  const { smoothThread } =
    await import('../src/renderer/src/components/KnowledgeWeb/threadRouting.ts')
  const route = [
    new Vector3(0, 0, 0),
    new Vector3(0, 200, 0),
    new Vector3(400, 200, 80),
    new Vector3(400, 0, 80)
  ]
  const points = smoothThread(route, [])
  assert.ok(points[0].distanceTo(route[0]) < 1e-6)
  assert.ok(points.at(-1).distanceTo(route.at(-1)) < 1e-6)
  for (let i = 1; i < points.length - 1; i++) {
    const before = points[i]
      .clone()
      .sub(points[i - 1])
      .normalize()
    const after = points[i + 1].clone().sub(points[i]).normalize()
    assert.ok(before.dot(after) > 0.97, 'No sharp turns remain in the rendered stroke')
  }
})
