import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { gunzipSync } from 'node:zlib'
import assert from 'node:assert/strict'
const manifest = JSON.parse(readFileSync('docs/assets.json', 'utf8'))
const aoSources = new Set([
  'Assets/Arts/GLB/BTW_走廊2/Transportbox/Materials/hammer_color.mat',
  'Assets/Arts/GLB/地堡_过渡走道1/植物/Materials/MI_vmkpdbeia.mat',
])
const sharedImages = new Map()
assert.deepEqual(Object.keys(manifest.source).sort(), [
  'corridor-02',
  'corridor-art',
  'shaft',
  'shaft-art',
  'transition-01',
  'transition-art',
])
const names = readdirSync('public/assets', { recursive: true })
assert.deepEqual(names.sort(), Object.keys(manifest.files).sort())
let bytes = 0,
  largestPack = 0,
  structure = 0
for (const name of names) {
  assert.match(name, /^[a-z0-9-]+\.(glb|bin)$/)
  const data = readFileSync('public/assets/' + name)
  bytes += data.length
  assert.equal(createHash('sha256').update(data).digest('hex'), manifest.files[name], name)
  if (name.endsWith('-art.bin')) {
    largestPack = Math.max(largestPack, data.length)
    assert.ok(manifest.source[name.slice(0, -4)].length)
    checkArt(data, name)
    continue
  }
  structure += data.length
  assert.equal(data.toString('ascii', 0, 4), 'glTF')
  assert.equal(data.readUInt32LE(8), data.length)
  const gltf = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)))
  assert.ok(manifest.source[name.slice(0, -4)]?.length)
  for (const node of gltf.nodes) {
    assert.ok(node.extras.original && node.extras.source)
    assert.doesNotMatch(node.name, /[\u200b-\u200d\ufeff]/)
    assert.doesNotMatch(node.extras.source, /[\\/:]/)
  }
}
assert.ok(
  structure + largestPack <= 25 * 1024 * 1024,
  'Review first-load budget before adding assets',
)
for (const file of readdirSync('src', { recursive: true }).filter((n) => /\.(ts|css)$/.test(n))) {
  assert.doesNotMatch(readFileSync('src/' + file, 'utf8'), /\b[a-z]:[\\/]/i, file)
}
console.log(names.length + ' assets · ' + bytes + ' bytes · integrity OK')

function checkArt(data, name) {
  const start = 4 + data.readUInt32LE()
  const pack = JSON.parse(data.toString('utf8', 4, start))
  assert.equal(pack.version, 1)
  assert.equal(pack.lighting, 1)
  assert.equal(pack.textures, 1)
  const sources = manifest.source[name.slice(0, -4)]
  assert.equal(pack.probes.length, 3)
  const mapsUsed = new Set()
  for (const p of pack.probes) {
    const map = pack.images[p.map]
    assert.match(map.source, /\/ReflectionProbe-[012]\.exr$/)
    assert.ok(sources.includes(map.source))
    assert.ok(map.width === 512 && map.height === 256)
    assert.equal(map.channels, 4)
    mapsUsed.add(map.source)
    for (const v of [p.position, p.center, p.half])
      assert.ok(v.length === 3 && v.every(Number.isFinite))
    assert.ok(p.half.every((x) => x > 0))
    assert.equal(p.box, false)
    assert.ok(p.gain > 0 && p.blend >= 0)
  }
  assert.equal(mapsUsed.size, 3)
  for (const light of pack.lights) {
    assert.equal(light.mode, 'Mixed')
    assert.equal(light.shadows, 'Soft')
    assert.ok(light.strength > 0 && light.strength <= 1)
    assert.ok(light.position[3] > 0 && light.direction[3] < light.power[3])
  }
  const [batches, lights, maps, segments] = {
    'transition-art.bin': [46, 3, 2, 333],
    'shaft-art.bin': [66, 16, 5, 220],
    'corridor-art.bin': [79, 12, 2, 592],
  }[name]
  assert.equal(pack.batches.length, batches)
  assert.equal(pack.lights.length, lights)
  assert.deepEqual(
    pack.maps,
    Array.from({ length: maps }, (_, i) => i),
  )
  for (const i of pack.maps) assert.equal(pack.images[i].channels, 4)
  const mesh = gunzipSync(data.subarray(start + pack.meshOffset))
  let offset = 0
  for (const image of pack.images) {
    assert.equal(image.offset, offset)
    assert.match(image.source, /^Assets\//)
    const blob = data.subarray(start + offset, start + offset + image.size)
    assert.equal(blob.toString('ascii', 8, 12), 'WEBP')
    assert.ok(image.channels === 2 || image.channels === 4, image.source)
    assert.equal(
      image.hash,
      createHash('sha256').update(blob).digest('hex').slice(0, 16),
      image.source,
    )
    offset += image.size
  }
  assert.equal(offset, pack.meshOffset)
  const visibleImgs = new Set([...pack.maps, ...pack.probes.map((p) => p.map)])
  offset = 0
  let parts = 0
  for (const b of pack.batches) {
    assert.equal(b.offset, offset)
    assert.match(b.source, /^Assets\/Arts\/.+\.mat$/)
    if (name !== 'corridor-art.bin') {
      assert.ok(b.origin.length === 3 && b.origin.every(Number.isFinite))
      assert.ok(b.scale > 0 && b.scale < 0.001)
    }
    if (b.base === -1) assert.match(b.source, /\/(E_1|water 1|Water1)\.mat$/)
    else assert.ok(pack.images[b.base])
    for (const id of [b.normal, b.mr, b.glow]) assert.ok(id === -1 || pack.images[id])
    if (b.color[3] >= b.cutoff) {
      if (b.base >= 0) {
        assert.equal(pack.images[b.base].channels, 4, b.source)
        visibleImgs.add(b.base)
      }
      if (b.glow >= 0) {
        assert.equal(pack.images[b.glow].channels, 4, b.source)
        visibleImgs.add(b.glow)
      }
      if (b.normal >= 0) {
        assert.equal(pack.images[b.normal].channels, 2, b.source)
        visibleImgs.add(b.normal)
      }
      if (b.mr >= 0) {
        assert.equal(pack.images[b.mr].channels, aoSources.has(b.source) ? 4 : 2, b.source)
        visibleImgs.add(b.mr)
      }
    }
    assert.equal(
      b.vertices,
      b.parts.reduce((n, p) => n + p.vertices, 0),
    )
    assert.equal(
      b.count,
      b.parts.reduce((n, p) => n + p.count, 0),
    )
    let first = 0,
      index = offset + b.vertices * 22
    for (const part of b.parts) {
      assert.ok([-1, ...pack.maps].includes(part.light))
      assert.doesNotMatch(part.path, /SM_Locker_0(09|10|11)$/)
      assert.equal(part.count % 3, 0)
      for (let i = 0; i < part.count; ++i, index += 2) {
        const id = mesh.readUInt16LE(index)
        assert.ok(id >= first && id < first + part.vertices)
        assert.equal(mesh.readInt8(offset + 9 * b.vertices + id), part.light)
      }
      first += part.vertices
      parts++
    }
    offset = index
  }
  for (const id of visibleImgs) {
    const image = pack.images[id]
    const key = `${image.source}:${image.channels}`
    const prev = sharedImages.get(key)
    const entry = `${image.width}x${image.height}:${image.hash}`
    if (prev) assert.equal(entry, prev, key)
    else sharedImages.set(key, entry)
  }
  assert.equal(parts, segments)
  assert.equal(offset, mesh.length)
}
