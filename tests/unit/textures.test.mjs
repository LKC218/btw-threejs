import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { isVisibleSurface } from '../../src/materials/corridor.ts'

const aoSources = new Set([
  'Assets/Arts/GLB/BTW_走廊2/Transportbox/Materials/hammer_color.mat',
  'Assets/Arts/GLB/地堡_过渡走道1/植物/Materials/MI_vmkpdbeia.mat',
])

const packs = Object.fromEntries(
  ['transition', 'shaft', 'corridor'].map((id) => {
    const raw = readFileSync(`public/assets/${id}-art.bin`)
    const start = 4 + raw.readUInt32LE()
    return [id, JSON.parse(raw.toString('utf8', 4, start))]
  }),
)

function gpuEntries(pack) {
  const map = new Map()
  const add = (id, color) => {
    if (id < 0) return
    const im = pack.images[id]
    const w = im.width,
      h = im.height,
      ch = im.channels
    const lw = Math.max(1, w >> 1),
      lh = Math.max(1, h >> 1)
    map.set(`${im.hash}:${color ? 's' : 'l'}:${ch}`, [
      (w * h * ch * 4) / 3,
      (lw * lh * ch * 4) / 3,
    ])
  }
  for (const id of pack.maps) add(id, false)
  for (const p of pack.probes) add(p.map, false)
  for (const b of pack.batches.filter(isVisibleSurface)) {
    add(b.base, true)
    add(b.glow, true)
    add(b.normal, false)
    add(b.mr, false)
  }
  return map
}

test('packs store channel counts and RG8 packing for normal and non-AO MR maps', () => {
  let aoCount = 0
  for (const [id, pack] of Object.entries(packs)) {
    assert.equal(pack.textures, 1, id)
    for (const i of pack.maps) assert.equal(pack.images[i].channels, 4)
    for (const p of pack.probes) assert.equal(pack.images[p.map].channels, 4)
    for (const b of pack.batches.filter(isVisibleSurface)) {
      if (b.base >= 0) assert.equal(pack.images[b.base].channels, 4, b.source)
      if (b.glow >= 0) assert.equal(pack.images[b.glow].channels, 4, b.source)
      if (b.normal >= 0) assert.equal(pack.images[b.normal].channels, 2, b.source)
      if (b.mr >= 0) {
        const ao = aoSources.has(b.source)
        if (ao) aoCount++
        assert.equal(pack.images[b.mr].channels, ao ? 4 : 2, b.source)
      }
    }
  }
  assert.equal(aoCount, 2)
})

test('cross-zone hash deduplication and RG8 keep paired VRAM within phase-11 budget', () => {
  const gpu = Object.fromEntries(
    Object.entries(packs).map(([id, pack]) => [id, gpuEntries(pack)]),
  )
  for (const [a, b] of [
    ['transition', 'shaft'],
    ['shaft', 'corridor'],
  ]) {
    const union = new Map([...gpu[a], ...gpu[b]])
    const shared = gpu[a].size + gpu[b].size - union.size
    assert.ok(shared >= 60, `${a}+${b} shared=${shared}`)
    let normalTex = 0,
      liteTex = 0
    for (const [n, l] of union.values()) {
      normalTex += n
      liteTex += l
    }
    const normalMiB = (normalTex + 18 * 1024 ** 2) / 1024 ** 2
    const liteMiB = (liteTex + 0.5 * 1024 ** 2) / 1024 ** 2
    assert.ok(normalMiB < 250, `${a}+${b} normal=${normalMiB.toFixed(2)} MiB`)
    assert.ok(liteMiB < 65, `${a}+${b} lite=${liteMiB.toFixed(2)} MiB`)
  }
})

test('close-up hero textures are upgraded to at least 512px', () => {
  const targets = [
    ['transition', /T_Wall_baseColor\.png$/],
    ['transition', /T_Old_Electrical_Cabinet_A_Materials_baseColor\.png$/],
    ['shaft', /T_FR_3_baseColor\.png$/],
    ['shaft', /glass_baseColor\.png$/],
    ['shaft', /管道_baseColor\.png$/],
    ['shaft', /zz_1\.png$/],
    ['corridor', /Floor Steel_baseColor\.png$/],
  ]
  for (const [zone, pattern] of targets) {
    const match = packs[zone].images.find((im) => pattern.test(im.source))
    assert.ok(match, `${zone}: ${pattern}`)
    assert.ok(Math.max(match.width, match.height) >= 512, `${zone}: ${match.source}`)
  }
})
