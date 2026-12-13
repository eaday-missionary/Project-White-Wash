/* eslint-disable @typescript-eslint/no-require-imports -- Node CommonJS test entry point. */
const { test } = require('node:test')
const assert = require('node:assert/strict')
const {
  hangingTreeLayout
} = require('../src/renderer/src/components/SkillTreeMenu/hangingTreeLayout.ts')

test('starting nodes hang independently from the canopy at every viewport size', () => {
  for (const [width, height] of [
    [1000, 600],
    [400, 600],
    [1200, 300]
  ]) {
    for (const count of [0, 1, 2, 5, 20]) {
      const ids = Array.from({ length: count }, (_, i) => `root-${i}`)
      const { tree, positions, attachments } = hangingTreeLayout(ids, undefined, width, height)
      assert.equal(positions.size, count)
      assert.equal(attachments.size, count)
      assert.equal(tree.x + tree.width / 2, 0)
      for (const id of ids) {
        const node = positions.get(id)
        const leaf = attachments.get(id)
        assert.ok(node.y - leaf.y >= 110)
        assert.ok(Math.abs(leaf.x) < tree.width / 2)
        assert.ok(leaf.y > tree.y && leaf.y < tree.y + tree.height * 0.6)
      }
    }
  }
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
        const { positions, attachments } = hangingTreeLayout(ids, 'parent', width, height, time)
        assert.equal(positions.size, count + 1)
        assert.equal(attachments.size, 0)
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

test('starting node borders stay clear of the trunk, including odd counts and hover growth', () => {
  for (const [width, height] of [
    [1000, 600],
    [400, 600],
    [1200, 300]
  ]) {
    for (const count of [1, 2, 3, 5, 7, 20]) {
      const ids = Array.from({ length: count }, (_, i) => `root-${i}`)
      for (const time of [0, 1, 5, 100]) {
        const { tree, positions } = hangingTreeLayout(ids, undefined, width, height, time)
        const hoveredRadius = 36 * 1.08
        const trunkRadius = tree.width * 0.075
        assert.ok(Math.abs(positions.get(ids[0]).x) - hoveredRadius < trunkRadius + 20)
        for (const node of positions.values()) {
          assert.ok(Math.abs(node.x) - hoveredRadius > trunkRadius + 8)
        }
      }
    }
  }
})

test('roots never overlap or hang over one another, including large trees and animated hover', () => {
  for (const [width, height] of [
    [240, 300],
    [400, 600],
    [1000, 600],
    [1800, 900]
  ]) {
    for (const count of [3, 7, 20, 100]) {
      const ids = Array.from({ length: count }, (_, i) => `root-${i}`)
      for (const time of [0, 1, 5, 100]) {
        const { positions } = hangingTreeLayout(ids, undefined, width, height, time)
        const nodes = [...positions.values()].sort((a, b) => a.x - b.x)
        for (let i = 1; i < nodes.length; i++) {
          assert.equal(nodes[i].y, nodes[0].y)
          assert.ok(nodes[i].x - nodes[i - 1].x > 72 * 1.08 + 20)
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
