import { existsSync, readdirSync, openSync, readSync, closeSync } from 'node:fs'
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
    const folder = join(unity, 'Assets', 'Scenes', scene)
    for (const item of [
      scene + ' Baking Set.asset',
      scene + ' Baking Set.CellSupportData.bytes',
      scene + ' Baking Set-Default.CellData.bytes',
      ...[0, 1, 2].map((i) => 'ReflectionProbe-' + i + '.exr'),
    ]) {
      if (!existsSync(join(folder, item))) throw Error('Missing ' + scene + '/' + item)
    }
  }
  if (
    !existsSync(
      join(
        unity,
        'Assets',
        'Arts',
        'GLB',
        'SM_Fluorescent_stick',
        'Meshes',
        'SM_Fluorescent_stick.asset',
      ),
    )
  )
    throw Error('Missing Unity light stick mesh')
  for (const [folder, count] of [
    ['BTW_竖井', 27],
    ['BTW_走廊', 15],
    ['BTW_走廊2', 29],
  ]) {
    const files = readdirSync(join(root, 'GLB-UE', folder)).filter((f) => /\.glb$/i.test(f))
    const keys = files.map((f) => f.replace(/[\s\u200b-\u200d\ufeff]/g, '').toLowerCase())
    if (files.length !== count || new Set(keys).size !== count) throw Error('Review ' + folder)
    console.log(folder, count, 'unique sources')
  }
  console.log('Found 3 Unity scenes, assembly and three model groups')
} else if (process.argv[3] === '--lighting') {
  const result = spawnSync('python', ['tools/pack/lighting.py'], { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} else if (process.argv[3] === '--textures') {
  const result = spawnSync('python', ['tools/pack/textures.py'], { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} else if (process.argv[3] === '--ripples') {
  const result = spawnSync('python', ['tools/pack/ripples.py'], { stdio: 'inherit' })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} else if (
  process.argv.slice(3).some((flag) => ['--transition', '--shaft', '--corridor'].includes(flag))
) {
  const result = spawnSync('python', ['tools/pack/corridor.py', ...process.argv.slice(3)], {
    stdio: 'inherit',
  })
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
} else if (process.argv.length > 3) {
  throw Error('Unknown asset build option')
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
      'tools/blender/extract.py',
      '--',
      source,
    ],
    { stdio: 'inherit' },
  )
  if (result.error) throw result.error
  process.exitCode = result.status ?? 1
}
