import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { keyShadows } from '../../src/materials/shadows.ts'

for (const [id, zone, count, keys] of [
  ['transition', 'transition-01', 4286, 3],
  ['shaft', 'shaft', 3624, 4],
  ['corridor', 'corridor-02', 31580, 4],
]) {
  const raw = readFileSync('public/assets/' + id + '-art.bin')
  const start = 4 + raw.readUInt32LE()
  const pack = JSON.parse(raw.toString('utf8', 4, start))
  test(id + ' uses baked irradiance only in spare lightmap coordinates', () => {
    const mesh = gunzipSync(raw.subarray(start + pack.meshOffset))
    let sampled = 0
    const colors = new Set()
    for (const b of pack.batches) {
      const n = b.vertices
      for (let i = 0; i < n; i++) {
        const index = mesh.readInt8(b.offset + n * 9 + i)
        if (index !== -1) {
          assert.ok(pack.maps.includes(index))
          continue
        }
        const pos = b.offset + n * 18 + i * 4
        assert.ok(mesh[pos + 3] > 0, b.source)
        colors.add(mesh.readUIntLE(pos, 3))
        sampled++
      }
    }
    assert.equal(sampled, count)
    assert.ok(colors.size > 10)
    for (const i of pack.maps) {
      const side = id === 'shaft' ? 1536 : 2048
      assert.deepEqual([pack.images[i].width, pack.images[i].height], [side, side])
    }
  })
  test(id + ' shadows use only selected spots and allocate nothing in lite mode', () => {
    for (const lite of [true, false]) {
      const layer = keyShadows(zone, pack.lights, lite)
      const slots = layer.uniforms.slot.value
      assert.deepEqual(
        slots.filter((x) => x >= 0).sort(),
        Array.from({ length: lite ? 0 : keys }, (_, i) => i),
      )
      slots.forEach((s, i) => {
        if (s < 0) return
        assert.ok(pack.lights[i].direction[3] >= 0)
        assert.ok(layer.uniforms.projection.value[s].elements.every(Number.isFinite))
      })
      assert.equal(layer.bytes, lite ? 0 : 8 * 1024 ** 2)
      assert.equal(layer.uniforms.shadowAtlas.value === null, lite)
      layer.dispose()
    }
  })
}
