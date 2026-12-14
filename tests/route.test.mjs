import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, stops, path, stations } from '../src/world/route.ts'
import { steps } from '../src/scenes/steps.ts'
import { walk } from '../src/player/walk.ts'
import { hit } from '../tools/probe.mjs'

test('stairs, spawns and coordinate continuity', () => {
  assert.equal(steps.length, 118)
  assert.equal(stations.length, 4)
  assert.ok(Math.abs(path[0].y - path.at(-1).y - 28.49) < 0.001)
  for (const [i, p] of path.entries()) {
    assert.ok(Object.values(p).every(Number.isFinite))
    if (i) {
      assert.ok(p.s > path[i - 1].s)
      assert.ok(Math.abs(p.y - path[i - 1].y) < 0.28)
    }
  }
  for (const { s } of stations) {
    const { x, y, z } = sample(s)
    assert.ok(Math.abs(hit(x, y + 1.86, z).point.y - y) < 0.1)
  }
})
test('walk both ways, including the curved landings, without teleporting', () => {
  let p = sample(0)
  for (const target of [stops.end, 0]) {
    for (let i = 0; i < 2100 && Math.abs(p.s - target) > 0.001; i++) {
      const q = sample(p.s + Math.sign(target - p.s) * 0.09)
      const next = walk(p, q.x - p.x, q.z - p.z)
      assert.ok(Math.abs(next.y - p.y) < 0.13)
      assert.ok(Math.abs(next.s - p.s) < 0.11)
      p = next
    }
    assert.ok(Math.abs(p.s - target) < 0.001)
  }
})
test('walk limits block lateral exits and the far end', () => {
  const a = walk(sample(2), 0, 10)
  assert.ok(a.z <= 181.08)
  const b = walk(sample(stops.end), 5, -8)
  assert.ok(b.s <= stops.end && Math.hypot(b.x - path.at(-1).x, b.z - path.at(-1).z) < 0.85)
})
test('centreline floor support and overhead clearance every 12 cm', () => {
  for (let s = 0; s < stops.end; s += 0.12) {
    const { x, y, z } = sample(s)
    const h = hit(x, y + 1.86, z, [0, -1, 0], 2.3)
    assert.ok(h && Math.abs(h.point.y - y) < 0.28, 'check floor at ' + s.toFixed(2))
  }
})
test('torso and eye paths do not cross the structural mesh', () => {
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    const v = [b.x - a.x, b.y - a.y, b.z - a.z],
      len = Math.hypot(...v)
    for (const h of [0.55, 1.62]) {
      const block = hit(
        a.x,
        a.y + h,
        a.z,
        v.map((n) => n / len),
        len,
      )
      assert.ok(!block, block?.object.name + ' near ' + a.s)
    }
  }
})
