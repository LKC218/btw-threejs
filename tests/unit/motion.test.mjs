import test from 'node:test'
import assert from 'node:assert/strict'
import { walkingMotion, followAngle } from '../../src/player/motion.ts'
import { frameBudget } from '../../src/runtime/adaptive.ts'

test('walk accelerates, coasts under 20 cm from sprint, and stops at every frame rate', () => {
  for (const fps of [15, 30, 60, 144]) {
    const walk = walkingMotion()
    let x = 0
    for (let i = 0; i < fps; i++) x += walk.step(4.8, 0, 1 / fps, false).dx
    assert.ok(Math.abs(x - 4.8 * (1 - 0.078)) < 0.001)
    let drift = 0
    for (let i = 0; i < fps; i++) drift += walk.step(0, 0, 1 / fps, false).dx
    assert.ok(Math.abs(drift - 0.192) < 0.001)
    assert.equal(walk.step(0, 0, 0.03, false).dx, 0)
    walk.step(2, 1, 0.02, false)
    walk.reset()
    assert.deepEqual(walk.step(0, 0, 0.01, false), { dx: 0, dz: 0 })
    assert.equal(walk.step(0, 2, 0.05, true).dz, 0.1)
    assert.equal(walk.step(0, 0, 0.05, true).dz, 0)
  }
})

test('tour wraps angles by the short arc and turns smoothly on reversal', () => {
  const q = followAngle(Math.PI - 0.1, -Math.PI + 0.1, 0.05)
  assert.ok(q > Math.PI - 0.1 && q < Math.PI + 0.1)
  const half = followAngle(0, Math.PI, 1 / 60)
  assert.ok(half > 0 && half < 0.5)
  assert.ok(Math.abs(followAngle(half, Math.PI, 1 / 60) - followAngle(0, Math.PI, 1 / 30)) < 1e-8)
})

test('adapt only on sustained slow frames and clear history when paused', () => {
  const b = frameBudget()
  for (let i = 0; i < 500; i++) assert.equal(b.overloaded(i % 9 ? 16 : 75), false)
  b.reset()
  for (let i = 0; i < 59; i++) assert.equal(b.overloaded(50), false)
  b.reset()
  for (let i = 0; i < 59; i++) assert.equal(b.overloaded(50), false)
  assert.equal(b.overloaded(50), true)
})
