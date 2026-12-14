import { existsSync, openSync, readSync, closeSync } from 'node:fs'
import { join } from 'node:path'
import { spawnSync } from 'node:child_process'

if (existsSync('.env.local')) process.loadEnvFile('.env.local')
const root = process.env.BTW_ASSETS
if (!root) throw Error('Set BTW_ASSETS in .env.local')
const source = join(root, 'Reserve_Base_basement_transition', 'Test_TexLt.blend')
const file = openSync(source, 'r')
const header = Buffer.alloc(7)
try {
  readSync(file, header)
} finally {
  closeSync(file)
}
if (header.toString() !== 'BLENDER') {
  throw Error('Invalid source')
}
if (process.argv[2] === 'audit') {
  const unity = process.env.BTW_UNITY
  for (const scene of ['BTW', 'BTW-2', 'BTW-3']) {
    if (!unity || !existsSync(join(unity, 'Assets', 'Scenes', scene + '.unity')))
      throw Error('Missing ' + scene)
  }
  console.log('Found 3 Unity scenes and the Blender assembly')
} else {
  const result = spawnSync(
    process.env.BTW_BLENDER || 'blender',
    [
      '--background',
      '--factory-startup',
      '--disable-autoexec',
      '--python-exit-code',
      '1',
      '--python',
      'tools/extract.py',
      '--',
      source,
    ],
    { stdio: 'inherit' },
  )
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
