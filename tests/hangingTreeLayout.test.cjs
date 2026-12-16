/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test entry point. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  hangingTreeLayout
} = require('../src/renderer/src/components/SkillTreeMenu/hangingTreeLayout.ts')

test('starting nodes share the canopy with room for hover, shrinking only when full', () => {
  for (const [width, height] of [
    [240, 300],
    [400, 600],
    [1000, 600],
    [1800, 900]
  ]) {
    const ids = []
    let previous
    for (let i = 0; i < 100; i++) {
      ids.push('root-' + i)
      const next = hangingTreeLayout(ids, undefined, width, height)
      const { tree, positions, scale } = next
      assert.equal(positions.size, ids.length)
      assert.ok(scale > 0 && scale <= 1)
      if (previous?.scale === scale) {
        for (const [id, position] of previous.positions)
          assert.deepEqual(positions.get(id), position)
      }
      const points = [...positions.values()]
      for (const [j, p] of points.entries()) {
        assert.ok(p.y > tree.y && p.y < tree.y + tree.height * 0.6)
        assert.ok(Math.abs(p.x) < tree.width / 2)
        for (const q of points.slice(j + 1)) {
          assert.ok(
            Math.abs(p.x - q.x) > 100 * 1.08 * scale || Math.abs(p.y - q.y) > 72 * 1.08 * scale
          )
        }
      }
      previous = next
    }
    assert.ok(previous.scale < 1)
  }
})

test('legacy timeline content is projected in order without mutating the original', () => {
  const {
    asInformation
  } = require('../src/renderer/src/components/SkillTreeMenu/skillTreeGraph.ts')
  const steps = [
    'First',
    { body: 'Second', links: ['https://example.com'], videoFiles: ['a.mov'], imageFiles: ['a.png'] }
  ]
  const before = structuredClone(steps)
  const info = asInformation(steps)
  assert.equal(info.title, '')
  assert.deepEqual(
    info.blocks.map((b) => b.value),
    ['First', 'Second', 'https://example.com', 'a.mov', 'a.png']
  )
  assert.deepEqual(steps, before)
})

test('branches form a stationary, evenly spaced circle around their parent', () => {
  for (const [width, height] of [
    [1000, 600],
    [400, 600],
    [1200, 300]
  ]) {
    for (const count of [0, 1, 2, 5, 15]) {
      const ids = ['parent', ...Array.from({ length: count }, (_, i) => `child-${i}`)]
      const initial = hangingTreeLayout(ids, 'parent', width, height)
      assert.deepEqual(initial.positions.get('parent'), { x: 0, y: 0 })
      assert.equal(initial.positions.size, count + 1)
      assert.equal(initial.scale, 1)
      const children = ids.slice(1).map((id) => initial.positions.get(id))
      const radius = children.length ? Math.hypot(children[0].x, children[0].y) : 0
      children.forEach((child, index) => {
        assert.ok(Number.isFinite(child.x) && Number.isFinite(child.y))
        assert.ok(Math.abs(Math.hypot(child.x, child.y) - radius) < 1e-8)
        const angle = -Math.PI / 2 + (index * Math.PI * 2) / count
        assert.ok(Math.abs(child.x - Math.cos(angle) * radius) < 1e-8)
        assert.ok(Math.abs(child.y - Math.sin(angle) * radius) < 1e-8)
      })
      assert.deepEqual(hangingTreeLayout(ids, 'parent', width, height), initial)
    }
  }
})

test('circular branches leave room for long labels and hover at maximum capacity', () => {
  const ids = ['parent', ...Array.from({ length: 15 }, (_, i) => `child-${i}`)]
  const width = 240
  const height = 110
  const { positions } = hangingTreeLayout(
    ids,
    'parent',
    400,
    600,
    ids.map(() => ({ width, height }))
  )
  const points = [...positions.values()]
  for (const [i, p] of points.entries()) {
    for (const q of points.slice(i + 1)) {
      assert.ok(Math.abs(p.x - q.x) > width * 1.08 || Math.abs(p.y - q.y) > height * 1.08)
    }
  }
})

test('a full parent allows edits and deletions but rejects a sixteenth child', () => {
  const {
    skillNodeId,
    updateSkillLevel
  } = require('../src/renderer/src/components/SkillTreeMenu/skillTreeGraph.ts')
  const children = Array.from({ length: 14 }, (_, i) => ({ id: String(i), label: String(i) }))
  const parent = skillNodeId('parent')
  const roots = updateSkillLevel([{ id: 'parent', children }], parent, (items) => [
    ...items,
    { id: '15', label: 'last' }
  ])
  assert.equal(roots[0].children.length, 15)
  assert.throws(() => updateSkillLevel(roots, parent, (items) => [...items, { id: '16' }]), /15/)
  assert.equal(updateSkillLevel(roots, parent, (items) => items.slice())[0].children.length, 15)
  assert.equal(updateSkillLevel(roots, parent, (items) => items.slice(1))[0].children.length, 14)
})
