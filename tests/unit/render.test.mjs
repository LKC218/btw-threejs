import test from 'node:test'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { artGeometry, isVisibleSurface } from '../../src/materials/corridor.ts'
import assert from 'node:assert/strict'
import * as T from 'three'
import { MeshBVH } from 'three-mesh-bvh'
import { objects } from '../../tools/probe.mjs'
import { buildBatches, sceneBatches } from '../../src/materials/blockout.ts'
import { createVisibility } from '../../src/runtime/visibility.ts'
import { sample, stops, spawn, nearest, path } from '../../src/world/route.ts'
import { demand, needsDoorFallback } from '../../src/runtime/streaming.ts'
const white = buildBatches(objects)
function decode(file, section) {
  const data = readFileSync('public/assets/' + file + '-art.bin')
  const start = data.readUInt32LE() + 4
  const pack = JSON.parse(data.toString('utf8', 4, start))
  const raw = gunzipSync(data.subarray(start + pack.meshOffset))
  const buffer = raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength)
  return pack.batches.filter(isVisibleSurface).flatMap((b) => {
    const parts = artGeometry(buffer, b)
    assert.equal(
      parts.reduce((sum, g) => sum + g.index.count, 0),
      b.count,
    )
    return parts.map((g) => {
      const mesh = new T.Mesh(
        g,
        new T.MeshBasicMaterial({ transparent: b.blend, forceSinglePass: true }),
      )
      mesh.name = b.source
      return { section, mesh }
    })
  })
}
const art = [
  ...decode('transition', 'transition-01'),
  ...decode('shaft', 'shaft'),
  ...decode('corridor', 'corridor-02'),
]
const detailed = sceneBatches(objects, art)
const camera = new T.PerspectiveCamera(72, 16 / 9, 0.035, 100)

function observer(batches) {
  const update = createVisibility(batches)
  return function look(p, yaw, pitch = -0.06) {
    camera.position.set(p.x, p.y + 1.62, p.z)
    camera.rotation.set(pitch, -yaw, 0, 'YXZ')
    update(camera, p)
  }
}

test('prefetch covers both sides of doors and prioritizes the current room', () => {
  for (const [s, pair] of [
    [stops.shaft - 3.57, ['transition-01', 'shaft']],
    [stops.exit, ['shaft', 'corridor-02']],
  ]) {
    for (const offset of [-1, 1])
      assert.deepEqual(new Set(demand(sample(s + offset))), new Set(pair))
  }
  assert.deepEqual(demand(spawn(4)), ['corridor-02', 'shaft'])
  for (const p of path) assert.ok(demand(p).length <= 2)
})

test('doorway white fallback covers upper and lower shaft landings without premature batching', () => {
  const upperLanding = spawn(1)
  const upperMid = path.find((p) => p.y > 2 && p.y < 6)
  const lowerLanding = spawn(2)
  const lowerMid = path.find((p) => p.y < -6 && p.y > -10)
  assert.ok(upperMid && lowerMid)
  assert.equal(needsDoorFallback('transition-01', demand(upperLanding), upperLanding), true)
  assert.equal(needsDoorFallback('transition-01', demand(upperMid), upperMid), false)
  assert.equal(needsDoorFallback('corridor-02', demand(lowerLanding), lowerLanding), true)
  assert.equal(needsDoorFallback('corridor-02', demand(lowerMid), lowerMid), false)
  assert.equal(needsDoorFallback('transition-01', demand(spawn(0)), spawn(0)), true)
  assert.equal(needsDoorFallback('shaft', demand(spawn(0)), spawn(0)), true)
})

test('Unity render meshes leave the tour clear at torso and eye height', () => {
  const ray = new T.Raycaster()
  const meshes = art.map((b) => b.mesh)
  for (const m of meshes) m.material.side = T.DoubleSide
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1],
      b = path[i]
    const step = new T.Vector3(b.x - a.x, b.y - a.y, b.z - a.z)
    ray.far = step.length()
    for (const height of [0.55, 1.62]) {
      ray.set(new T.Vector3(a.x, a.y + height, a.z), step.normalize())
      const [hit] = ray.intersectObjects(meshes, false)
      assert.ok(!hit, hit?.object.name + ' near ' + a.s)
    }
  }
})

test('batching preserves all structural triangles', () => {
  assert.equal(objects.length, 413)
  assert.equal(
    white.reduce((n, b) => n + b.mesh.geometry.index.count / 3, 0),
    578346,
  )
  assert.equal(
    objects.find((m) => m.userData.original === 'Flange_connection_02.015')?.userData.section,
    'shaft',
  )
  assert.ok(!objects.some((m) => /^SM_Locker_0(09|10|11)$/.test(m.userData.original)))
})

// Build a reference BVH with a triangle-to-batch map before any culling.
// Shared vertex arrays only need one copy. Look through transparent lift glass.
function reference(batches) {
  const offsets = new Map(),
    indices = [],
    owner = []
  let size = 0
  for (const b of batches) {
    if (b.mesh.material.transparent) continue
    const g = b.mesh.geometry
    const pos = g.attributes.position.array
    if (!offsets.has(pos)) {
      offsets.set(pos, size)
      size += pos.length
    }
    const base = offsets.get(pos) / 3
    const count = g.index?.count ?? g.attributes.position.count
    for (let i = 0; i < count; i++) indices.push(base + (g.index ? g.index.getX(i) : i))
    for (let i = 0; i < count; i += 3) owner.push(b)
  }
  const positions = new Float32Array(size)
  for (const [p, offset] of offsets) positions.set(p, offset)
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.BufferAttribute(positions, 3))
  g.setIndex(indices)
  const bvh = new MeshBVH(g, { indirect: true })
  return (ray) => {
    const hit = bvh.raycastFirst(ray, T.DoubleSide, 0.035, 100)
    return hit && owner[hit.faceIndex]
  }
}

for (const [mode, batches] of [
  ['white', white],
  ['art', detailed],
]) {
  test(mode + ' visible surfaces survive portal culling along the route and at side doors', () => {
    const look = observer(batches)
    const first = reference(batches)
    const positions = [spawn(4), sample(stops.end)]
    for (const [x, y, z] of [
      [62.45, -15.89, 165.06],
      [70.15, -15.89, 161.86],
    ]) {
      positions.push({ x, y, z, s: nearest(x, y, z).s })
    }
    for (let s = 0; s < stops.end; s += 0.25) positions.push(sample(s))
    const ray = new T.Ray()
    for (const p of positions) {
      for (let turn = 0; turn < 8; turn++) {
        look(p, (turn * Math.PI) / 4)
        ray.origin.copy(camera.position)
        for (let u = -4; u <= 4; u++)
          for (let v = -2; v <= 2; v++) {
            ray.direction
              .set(u / 4.2, v / 2.2, 0.5)
              .unproject(camera)
              .sub(ray.origin)
              .normalize()
            const b = first(ray)
            if (b && !b.mesh.visible) {
              assert.fail(
                JSON.stringify({
                  p,
                  turn,
                  u,
                  v,
                  section: b.section,
                  box: b.mesh.geometry.boundingBox,
                }),
              )
            }
          }
      }
    }
  })

  test(mode + ' bidirectional tour stays inside the P95 submission budget', () => {
    const look = observer(batches)
    const calls = [],
      triangles = []
    let markers = 0
    for (let s = 0; s < stops.end; s += 1.25) if (s <= stops.descent || s >= stops.base) markers++
    for (const d of [1, -1])
      for (let s = 0; s <= stops.end; s += 0.25) {
        const a = sample(s - d * 0.45),
          b = sample(s + d * 1.55)
        look(sample(s), Math.atan2(b.x - a.x, a.z - b.z), Math.atan2(b.y - a.y, 2) * 0.78 - 0.12)
        const signs = mode === 'white' ? 4 : 1
        let n = signs + 1,
          t = signs * 2 + 12 * markers
        for (const { mesh } of batches) {
          if (!mesh.visible) continue
          const passes = mesh.material.transparent && !mesh.material.forceSinglePass ? 2 : 1
          n += passes
          t +=
            (passes * (mesh.geometry.index?.count ?? mesh.geometry.attributes.position.count)) / 3
        }
        calls.push(n)
        triangles.push(t)
      }
    function stats(a) {
      a.sort((a, b) => a - b)
      return [0.5, 0.95, 1].map((q) => a[Math.ceil(a.length * q) - 1])
    }
    console.log('route samples, P50/P95/max', calls.length, stats(calls), stats(triangles))
    assert.equal(calls.length, 1222)
    assert.ok(stats(calls)[1] <= 150)
    assert.ok(stats(triangles)[1] <= 300000)
  })
}
