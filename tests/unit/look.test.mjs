import test from 'node:test'
import assert from 'node:assert/strict'
import { relativeMotion } from '../../src/player/look.ts'

test('locked look responds once, respects rate limits and never runs on after a flick', () => {
  for (const fps of [15, 30, 60, 144, 240]) {
    const input = relativeMotion()
    input.add(4, -3)
    input.add(6, 8)
    const small = input.take(1 / fps)
    assert.equal(small.yaw, 0.016)
    assert.equal(small.pitch, 0.008)
    input.add(150, -150)
    const flick = input.take(1 / fps)
    assert.ok(flick.yaw > 0 && flick.pitch < 0)
    assert.ok(Math.hypot(flick.yaw, flick.pitch) <= (2 * Math.PI) / Math.max(30, fps) + 1e-9)
    assert.deepEqual(input.take(1 / fps), { yaw: 0, pitch: 0, runaway: false })
    input.add(20, 40)
    input.reset()
    assert.equal(input.take(1 / fps).yaw, 0)
  }
})

test('cursor warps, invalid packets and sustained runaway are isolated', () => {
  const input = relativeMotion()
  input.add(1920, 1080)
  assert.deepEqual(input.take(0.01), { yaw: 0, pitch: 0, runaway: false })
  input.add(NaN, 12)
  input.add(45, -Infinity)
  assert.equal(input.take(0.01).runaway, true)
  // Sustained normal movement can go all the way around, even more than once.
  for (let i = 0; i < 240; i++) {
    input.add(35, 0)
    assert.equal(input.take(1 / 60).runaway, false)
  }
  for (let i = 0; i < 32; i++) input.add(100, 0)
  assert.equal(input.take(0.016).runaway, true)
  for (let i = 0; i < 10; i++) {
    input.add(225, 5)
    assert.equal(input.take(0.016).runaway, false)
    for (let j = 0; j < 20; j++) input.take(0.016)
  }
})
