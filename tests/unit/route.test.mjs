import test from 'node:test'
import assert from 'node:assert/strict'
import { sample, stops, path, stations, spawn, locationName, nearest } from '../../src/world/route.ts'
import { steps } from '../../src/scenes/steps.ts'
import { createWalker } from '../../src/player/walk.ts'
import { objects, hit } from '../../tools/probe.mjs'
const { walk, stand, blocked } = createWalker(objects)

test('placed Unity light sticks keep their own floor and parent transform', () => {
  const sticks = objects.filter((o) => o.userData.original.startsWith('SM_Fluorescent_stick'))
  assert.equal(sticks.length, 13)
  const top = sticks.filter((o) => o.userData.source === 'BTW.unity')
  assert.equal(top.length, 3)
  for (const o of top) {
    const { min, max } = o.geometry.boundingBox
    assert.ok(min.y > 12.55 && max.y < 12.65 && min.x > 42 && max.z < 188)
  }
})

test('stairs, spawns and coordinate continuity', () => {
  assert.equal(steps.length, 118)
  assert.deepEqual(
    stations.map((s) => s.label),
    ['过渡走道', '竖井上层', '竖井底层', '走廊 2', '设备间'],
  )
  assert.ok(Math.abs(path[0].y - sample(stops.base).y - 28.49) < 0.001)
  for (const [i, p] of path.entries()) {
    assert.ok(Object.values(p).every(Number.isFinite))
    if (i) {
      assert.ok(p.s > path[i - 1].s)
      assert.ok(Math.abs(p.y - path[i - 1].y) <= p.s - path[i - 1].s + 0.02)
    }
  }
  for (let i = 0; i < stations.length; i++) {
    const { x, y, z } = spawn(i)
    assert.ok(stand(x, y, z), stations[i].label)
    assert.ok(Math.abs(hit(x, y + 1.86, z).point.y - y) < 0.1)
  }
})
test('walk both ways, including the curved landings, without teleporting', () => {
  let p = sample(0)
  for (const target of [stops.end, 0]) {
    for (let i = 0; i < 2400 && Math.abs(p.s - target) > 0.001; i++) {
      const q = sample(p.s + Math.sign(target - p.s) * 0.09)
      const next = walk(p, q.x - p.x, q.z - p.z)
      assert.ok(Math.abs(next.y - p.y) < 0.13)
      assert.ok(Math.abs(next.s - p.s) < 0.11)
      p = next
    }
    assert.ok(Math.abs(p.s - target) < 0.001)
  }
})
function reach(p, x, z, tolerance = 0.08) {
  const next = walk(p, x - p.x, z - p.z)
  assert.ok(Math.hypot(x - next.x, z - next.z) < tolerance, JSON.stringify({ next, x, z }))
  assert.ok(!blocked(next.x, next.y, next.z))
  return next
}

test('leave the tour and walk through the utility door both ways', () => {
  const route = nearest(63.32, -15.9, 165.56)
  const p = reach(route, 63.32, 165.56)
  const q = reach(p, 60.4, 163.87)
  assert.equal(locationName(q), '设备间')
  const back = reach(q, p.x, p.z)
  assert.equal(locationName(back), '走廊 2')
  reach(back, route.x, route.z)
})

test('both closed leaves fill the opening and stop long movements', () => {
  for (const [x, z, dx, dz, id] of [
    [71.02, 162.36, Math.sqrt(0.75), 0.5, '009'],
    [74.06, 152.76, 0.5, -Math.sqrt(0.75), '010'],
  ]) {
    for (const offset of [-0.32, 0, 0.32]) {
      const a = x - dx - dz * offset,
        b = z - dz + dx * offset
      const p = stand(a, -15.9, b)
      assert.ok(p, id + ' approach ' + offset)
      for (const h of [0.3, 1.1, 1.85]) {
        const leaf = hit(a, p.y + h, b, [dx, 0, dz], 1.2)
        assert.ok(leaf?.object.userData.original.endsWith('_Door.' + id), leaf?.object.name ?? id)
      }
      const q = walk(p, 4 * dx, 4 * dz)
      assert.ok((q.x - x) * dx + (q.z - z) * dz < -0.15, JSON.stringify(q))
    }
  }
})

test('walls slide and the lift stops long movements', () => {
  const p = walk(sample(2), 0, 10)
  assert.ok(p.z > 181.1 && p.z < 181.4)
  assert.ok(walk(p, 1.2, 1).x > p.x + 1)
  assert.ok(walk(sample(0), -12, 0).x > 29.3)
  assert.ok(walk(sample(stops.shaft), 8, 0).x < 57.1)
  assert.ok(walk(sample(stops.shaft), 0, -4).z < 178.8)
})
test('spiral edges cannot shortcut between stacked turns', () => {
  for (const step of steps) {
    const [x, y, z] = step,
      p = stand(x, y, z)
    assert.ok(p)
    for (const sign of [-1, 1]) {
      const q = walk(p, (x - 58.47) * sign * 0.5, (z - 180.22) * sign * 0.5)
      assert.ok(Math.abs(q.y - y) < 0.7, JSON.stringify({ p, q }))
      assert.ok(!blocked(q.x, q.y, q.z))
    }
  }
})
test('centreline floor support and overhead clearance every 2 cm', () => {
  for (let s = 0; s < stops.end; s += 0.02) {
    const { x, y, z } = sample(s)
    const h = stand(x, y, z)
    assert.ok(h && Math.abs(h.y - y) < 0.28, 'check floor at ' + s.toFixed(2))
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
