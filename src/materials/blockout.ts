import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { preparePack } from './corridor.ts'
import { demand, streamArt } from '../runtime/streaming.ts'
import { batchSection, type Batch } from '../runtime/batches.ts'
import { createWalker } from '../player/walk.ts'
import { sections, type Section } from '../world/assembly.ts'
import { sample, stops, type Node } from '../world/route.ts'

export async function assemble(
  scene: T.Scene,
  renderer: T.WebGLRenderer,
  start: Node,
  invalidate: () => void,
) {
  const loader = new GLTFLoader()
  const meshes: T.Mesh[] = []
  const white = new URLSearchParams(location.search).has('white')
  const initialZone = white ? undefined : demand(start)[0]
  const initController = new AbortController()
  const initialPack = initialZone ? preparePack(initialZone, initController.signal) : null
  initialPack?.catch(() => {})
  let permanent: Batch[]
  let fallbackFor: (section: Section) => Batch[]
  let walker: ReturnType<typeof createWalker>
  try {
    const models = await Promise.all(
      sections.map((id) => loader.loadAsync('./assets/' + id + '.glb')),
    )
    for (const [i, { scene: section }] of models.entries()) {
      section.traverse((o) => {
        if (!(o instanceof T.Mesh)) return
        o.userData.section = sections[i]
        meshes.push(o)
      })
    }
    permanent = buildBatches(meshes.filter(retained), !white)
    for (const { mesh } of permanent) scene.add(mesh)
    const fallbackCache = new Map<Section, Batch[]>()
    fallbackFor = (section: Section) => {
      let built = fallbackCache.get(section)
      if (!built) {
        built = buildBatches(meshes.filter((m) => !retained(m) && m.userData.section === section))
        for (const { mesh } of built) scene.add(mesh)
        fallbackCache.set(section, built)
      }
      return built
    }
    if (white) for (const section of sections) fallbackFor(section)
    // Build collision BVHs while the initial art pack downloads/decompresses in parallel.
    walker = createWalker(meshes)
  } catch (error) {
    initController.abort()
    throw error
  }
  const visibility = await streamArt(
    scene,
    renderer,
    permanent,
    fallbackFor,
    start,
    invalidate,
    white,
    initialPack ? { zone: initialZone!, promise: initialPack, abort: () => initController.abort() } : null,
  )
  const cube = new T.BoxGeometry()
  const signal = new T.MeshBasicMaterial({ color: 0xd5ff66 })
  placeSigns(scene, white)
  if (!white) signal.color.multiplyScalar(0.085)
  // Inset floor markers share one draw call. Lift them slightly above the steps.
  const marks = new T.InstancedMesh(cube, signal, 240)
  const dummy = new T.Object3D()
  let n = 0
  for (let s = 0; s < stops.end; s += 1.25) {
    const p = sample(s),
      q = sample(s + 0.1)
    if (s > stops.descent && s < stops.base) continue
    dummy.position.set(p.x, p.y + 0.024, p.z)
    dummy.rotation.y = Math.atan2(q.x - p.x, q.z - p.z)
    dummy.scale.set(0.055, 0.014, 0.42)
    dummy.updateMatrix()
    marks.setMatrixAt(n++, dummy.matrix)
  }
  marks.count = n
  scene.add(marks)
  scene.background = new T.Color(0x15232c)
  scene.fog = new T.FogExp2(0x243741, 0.035)
  scene.add(new T.HemisphereLight(0xe7f6ff, 0xa4b8ce, 1.04))
  for (const [x, y, z, c, power] of [
    [33, 14.9, 180.3, 0xd8f3ff, 8],
    [38.3, 14.9, 180.3, 0xc7ebff, 10],
    [45.3, 14.9, 180.4, 0xffca84, 15],
    [55, 14.8, 180, 0xb7eeff, 22],
    [58.5, -1, 180, 0x93dfff, 140],
    [63, -13.8, 171, 0xffcb95, 18],
    [69, -13.8, 161, 0xabeaff, 18],
    [57.5, -13.5, 163, 0xffe0b0, 18],
  ]) {
    const l = new T.PointLight(
      c,
      !white && z < 165 ? power * 1.35 : power,
      power > 100 ? 20 : 9,
      1.7,
    )
    l.position.set(x, y, z)
    scene.add(l)
  }
  const head = new T.PointLight(0xf4f7ff, 4, 7, 1.4)
  scene.add(head)
  return { head, walker, visibility }
}

function placeSigns(scene: T.Scene, white: boolean) {
  const angle = Math.PI / 6
  function sign(
    x: number,
    y: number,
    z: number,
    rot: number,
    title: string,
    sub: string,
    w = 1.55,
  ) {
    const src = document.createElement('canvas')
    src.width = 768
    src.height = 320
    const ctx = src.getContext('2d')!
    ctx.fillStyle = '#132630'
    ctx.fillRect(0, 0, 768, 320)
    ctx.fillStyle = '#d6fc70'
    ctx.fillRect(0, 0, 16, 320)
    ctx.font = 'bold 105px "Microsoft YaHei",sans-serif'
    ctx.fillText(title, 55, 153)
    ctx.font = 'bold 47px Consolas, monospace'
    ctx.fillText(sub, 60, 253)
    const map = new T.CanvasTexture(src)
    map.colorSpace = T.SRGBColorSpace
    map.anisotropy = 8
    const mesh = new T.Mesh(
      new T.PlaneGeometry(w, (w * 320) / 768),
      new T.MeshBasicMaterial({ map, toneMapped: false }),
    )
    mesh.position.set(x, y, z)
    mesh.rotation.y = rot
    scene.add(mesh)
  }
  if (white) {
    sign(34.1, 14.05, 181.525, Math.PI, '01   过渡走道', 'SHAFT    ←    15 M', 1.92)
    sign(40.775, 13.88, 179.005, 0, '01   过渡走道', '08 M    →    SHAFT', 1.92)
    sign(57.04, 14.12, 180.17, -Math.PI / 2, '02   竖井  →', 'STAIRS   /   -28.49 M', 2.25)
  }
  sign(62.59, -13.34, 165.14, Math.PI / 2 + angle, '设备间', 'UTILITY', 1.15)
}

function retained(mesh: T.Mesh) {
  const { section, original } = mesh.userData
  return (
    section === 'corridor-02' &&
    original.startsWith('Bunker_Door') &&
    original !== 'Bunker_Door_B_01_R_220-110.008'
  )
}

function structuralLayers(meshes: T.Mesh[], art: boolean) {
  return {
    permanent: buildBatches(meshes.filter(retained), art),
    fallback: buildBatches(meshes.filter((m) => !retained(m))),
  }
}

export function sceneBatches(meshes: T.Mesh[], art: Batch[]) {
  const { permanent, fallback } = structuralLayers(meshes, !!art.length)
  const replaced = new Set(art.map((b) => b.section))
  return [...permanent, ...fallback.filter((b) => !replaced.has(b.section)), ...art]
}

export function buildBatches(meshes: T.Mesh[], art = false) {
  const materials = new Map<number, T.MeshStandardMaterial>()
  const solid = (color: number, metalness = 0.12) => {
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshStandardMaterial({
          color,
          roughness: art ? 0.82 - metalness * 0.44 : 0.76,
          metalness,
          side: T.DoubleSide,
          flatShading: true,
        }),
      )
    return materials.get(color)!
  }
  const glass = new T.MeshStandardMaterial({
    color: 0x799397,
    roughness: 0.3,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    side: T.DoubleSide,
  })
  const glow = new T.MeshBasicMaterial({ color: 0xfff8df, side: T.DoubleSide })
  for (const mesh of meshes) {
    const name = mesh.userData.original
    if (art && mesh.userData.section === 'corridor-02' && name.startsWith('Bunker_Door'))
      mesh.material = solid(name.includes('_Door.') ? 0x313835 : 0x464e4e)
    else if (/Elevator\.002/.test(name)) mesh.material = glass
    else if (
      /^SM_(glass|lamp|EPL|Fluorescent_stick)|Light_glass|Lamp_glass|bulb|Lum_lamp3/.test(name)
    )
      mesh.material = glow
    else
      mesh.material = solid(
        /Wire|Seal|Ventilation/i.test(name)
          ? 0x4f606d
          : /Pipes|Flange|pump|Console|Switch/i.test(name)
            ? 0x768893
            : /Construction\.002|Door_B.*Door|Railing/i.test(name)
              ? 0xe7a651
              : /Elevator|Construction|Locker|cupboard/i.test(name)
                ? 0x94a4b0
                : /board|Pallete|package|Fung|box|barrel/i.test(name)
                  ? 0xb8ae9d
                  : 0xd3d7da,
      )
  }
  return sections.flatMap((id) =>
    batchSection(
      id,
      meshes.filter((m) => m.userData.section === id),
    ),
  )
}
