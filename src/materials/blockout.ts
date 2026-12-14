import * as T from 'three'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { sample, stops, zones } from '../world/route.ts'

export async function assemble(scene: T.Scene) {
  const loader = new GLTFLoader()
  const materials = new Map<number, T.MeshStandardMaterial>()
  const solid = (color: number) => {
    if (!materials.has(color))
      materials.set(
        color,
        new T.MeshStandardMaterial({
          color,
          roughness: 0.76,
          metalness: 0.12,
          side: T.DoubleSide,
          flatShading: true,
        }),
      )
    return materials.get(color)!
  }
  await Promise.all(
    zones.map(async ({ id }) => {
      const { scene: section } = await loader.loadAsync('./assets/' + id + '.glb')
      section.name = id
      section.traverse((o) => {
        if (!(o instanceof T.Mesh)) return
        const name = o.name
        o.material = solid(
          /Wire/.test(name)
            ? 0x32434d
            : /Pipes/.test(name)
              ? 0x66828d
              : /Elevator/.test(name)
                ? 0x475969
                : /Construction002/.test(name)
                  ? 0xffb748
                  : /Construction/.test(name)
                    ? 0x80939f
                    : 0xc3cdd2,
        )
      })
      scene.add(section)
    }),
  )
  const cube = new T.BoxGeometry()
  const light = new T.MeshBasicMaterial({ color: 0xf1ffff })
  const signal = new T.MeshBasicMaterial({ color: 0xd5ff66 })
  const trim = solid(0x374952)
  function box(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    material: T.Material,
    angle = 0,
  ) {
    const m = new T.Mesh(cube, material)
    m.scale.set(w, h, d)
    m.position.set(x, y, z)
    m.rotation.y = angle
    scene.add(m)
  }
  for (let x = 31.5; x < 42.6; x += 2.65) {
    for (const side of [-1, 1]) {
      box(x, 14.08, 180.265 + side * 1.245, 0.12, 2.98, 0.09, trim)
      box(x, 15.22, 180.265 + side * 1.16, 0.17, 0.5, 0.19, trim)
      box(x + 0.98, 15.01, 180.265 + side * 1.08, 1.75, 0.065, 0.095, light)
    }
    box(x, 15.47, 180.265, 0.125, 0.14, 2.52, trim)
  }
  for (const z of [179.03, 181.5]) {
    box(35.95, 12.71, z, 13.27, 0.23, 0.09, trim)
    box(35.95, 12.86, z, 13.27, 0.024, 0.096, signal)
  }
  box(29.25, 14.05, 180.25, 0.14, 3, 2.58, trim)
  // The observation window is a separate source object outside the shell.
  box(44.51, 12.563, 180.25, 0.67, 0.054, 4.03, solid(0x6a828e))
  placeSigns(scene)
  const a = sample(stops.end)
  box(a.x + 0.95, a.y + 1.5, a.z - 1.64, 6.3, 3, 0.16, trim, -Math.PI / 6)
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
  scene.fog = new T.FogExp2(0x243741, 0.047)
  scene.add(new T.HemisphereLight(0xe7f6ff, 0xa4b8ce, 1.04))
  for (const [x, y, z, c, power] of [
    [33, 14.9, 180.3, 0xd8f3ff, 8],
    [38.3, 14.9, 180.3, 0xc7ebff, 10],
    [45.3, 14.9, 180.4, 0xffca84, 15],
    [55, 14.8, 180, 0xb7eeff, 22],
    [58.5, -1, 180, 0x93dfff, 140],
    [63, -13.8, 171, 0xffcb95, 18],
    [69, -13.8, 161, 0xabeaff, 18],
  ]) {
    const l = new T.PointLight(c, power, power > 100 ? 20 : 9, 1.7)
    l.position.set(x, y, z)
    scene.add(l)
  }
  const head = new T.PointLight(0xf4f7ff, 4, 7, 1.4)
  scene.add(head)
  return head
}

function placeSigns(scene: T.Scene) {
  // The closed junctions use the same datum as the corridor, not local door pivots.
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
  sign(32.825, 14.05, 181.525, Math.PI, '01   过渡走道', 'SHAFT    ←    16 M', 1.92)
  sign(40.775, 13.88, 179.005, 0, '01   过渡走道', '08 M    →    SHAFT', 1.92)
  sign(57.04, 14.12, 180.17, -Math.PI / 2, '02   竖井  →', 'STAIRS   /   -28.49 M', 2.25)
  sign(62.77, -14.38, 165.12, Math.PI / 2 + angle, '设备间', 'UTILITY   /   CLOSED')
  sign(70.99, -14.38, 162.36, -Math.PI / 2 + angle, '更衣室', 'LOCKERS   /   CLOSED')
  sign(74.3, -14.38, 152.42, -angle, 'A 区  ·  待接入', 'BLOCK A   /   CLOSED', 2.3)
}
