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
      const next = hangingTreeLayout(ids, undefined, width, height, i)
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

test('every child stays below its parent while swaying and across wrapped rows', () => {
  for (const [width, height] of [
    [1000, 600],
    [400, 600],
    [1200, 300]
  ]) {
    for (const count of [0, 1, 2, 5, 20]) {
      const ids = ['parent', ...Array.from({ length: count }, (_, i) => `child-${i}`)]
      for (const time of [0, 1, 5, 100]) {
        const { positions, scale } = hangingTreeLayout(ids, 'parent', width, height, time)
        assert.equal(positions.size, count + 1)
        assert.equal(scale, 1)
        const parent = positions.get('parent')
        for (const id of ids.slice(1)) {
          const child = positions.get(id)
          assert.ok(Number.isFinite(child.x) && Number.isFinite(child.y))
          assert.ok(child.y > parent.y + 100)
        }
      }
    }
  }
})

test('branches fill each row of five before starting the next', () => {
  for (const width of [400, 1000, 2400]) {
    for (const count of [5, 6, 10, 11, 15]) {
      const ids = Array.from({ length: count }, (_, i) => String(i))
      const { positions } = hangingTreeLayout(['parent', ...ids], 'parent', width, 600)
      const rows = []
      let start = -Infinity
      for (const id of ids) {
        const { y } = positions.get(id)
        if (y > start + 50) {
          rows.push(0)
          start = y
        }
        rows[rows.length - 1]++
      }
      assert.deepEqual(
        rows,
        [5, Math.min(count - 5, 5), count - 10].filter((n) => n > 0)
      )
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
