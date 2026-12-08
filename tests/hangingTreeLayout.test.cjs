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
        const hoveredRadius = 40 * 1.04 * 1.08 + 2.5
        for (const node of positions.values()) {
          assert.ok(Math.abs(node.x) - hoveredRadius > tree.width * 0.11 + 8)
        }
      }
    }
  }
})
