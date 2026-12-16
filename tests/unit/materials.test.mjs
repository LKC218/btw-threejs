import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { surfaceProfile } from '../../src/materials/surfaces.ts'

const batches = ['transition', 'shaft', 'corridor'].flatMap((id, index) => {
  const zone = ['transition-01', 'shaft', 'corridor-02'][index]
  const file = readFileSync('public/assets/' + id + '-art.bin')
  const pack = JSON.parse(file.toString('utf8', 4, 4 + file.readUInt32LE()))
  return pack.batches.map((b) => ({ ...b, ...surfaceProfile(zone, b.source), images: pack.images }))
})

test('all packed surfaces have bounded responses, including masked and mixed materials', () => {
  assert.equal(batches.length, 191)
  for (const b of batches) {
    assert.notEqual(b.finish, 'unknown', b.source)
    assert.ok(b.response.every((n) => n >= 0 && n <= 1))
    if (b.finish === 'matte' || b.finish === 'emitter')
      assert.deepEqual(b.response.slice(1), [0, 0])
    if (b.finish === 'corroded') assert.ok(b.response[1] < 0.1 && b.response[2] > 0.8)
    if (b.ao) assert.ok(b.mr >= 0)
  }
  assert.equal(batches.filter((b) => b.ao).length, 2)
  assert.deepEqual(surfaceProfile('shaft', 'Assets/Other.mat').response.slice(1), [0, 0])
})

test('only the three assigned Hue graphs scroll and only the shaft pool uses the ripple field', () => {
  const timed = batches.filter((b) => b.flow)
  assert.deepEqual(
    timed.map((b) => [b.source.split('/').pop(), ...b.flow]),
    [
      ['Reserve_Shaft_white_002.mat', 0.005, 0, 0, 0.25],
      ['管道.mat', 0, 0.19, 3, 20],
      ['Pipes5.mat', 0, -0.15, 0, 4],
    ],
  )
  for (const b of timed) {
    assert.ok(b.glow >= 0)
    assert.equal(surfaceProfile('transition-01', b.source).flow, undefined)
  }
  const pools = batches.filter((b) => b.images[b.normal]?.source.endsWith('/puddle_norm.png'))
  assert.equal(pools.length, 1)
  assert.equal(pools[0].source, 'Assets/Arts/Material/Water1.mat')
  assert.ok(pools[0].blend)
})
