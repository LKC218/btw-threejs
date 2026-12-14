import { readFileSync, readdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
const manifest = JSON.parse(readFileSync('docs/assets.json', 'utf8'))
const names = readdirSync('public/assets', { recursive: true })
assert.deepEqual(names.sort(), Object.keys(manifest.files).sort())
let bytes = 0
for (const name of names) {
  assert.match(name, /^[a-z0-9-]+\.glb$/)
  const data = readFileSync('public/assets/' + name)
  bytes += data.length
  assert.equal(data.toString('ascii', 0, 4), 'glTF')
  assert.equal(data.readUInt32LE(8), data.length)
  assert.equal(createHash('sha256').update(data).digest('hex'), manifest.files[name], name)
}
assert.ok(bytes <= 25 * 1024 * 1024, 'Review first-load budget before adding assets')
for (const file of readdirSync('src', { recursive: true }).filter((n) => /\.(ts|css)$/.test(n))) {
  assert.doesNotMatch(readFileSync('src/' + file, 'utf8'), /\b[a-z]:[\\/]/i, file)
}
console.log(names.length + ' GLB · ' + bytes + ' bytes · integrity OK')
