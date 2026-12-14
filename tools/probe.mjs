import { readFileSync } from 'node:fs'
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'
import { Vector3, Raycaster, DoubleSide } from 'three'
const objects = []
for (let id of ['transition-01', 'shaft', 'corridor-02']) {
  const buf = readFileSync('public/assets/' + id + '.glb')
  const { scene } = await new GLTFLoader().parseAsync(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    '',
  )
  scene.traverse((o) => {
    if (o.isMesh) {
      o.material.side = DoubleSide
      objects.push(o)
    }
  })
}
export function hit(x, y, z, ray = [0, -1, 0], far = 4) {
  return new Raycaster(new Vector3(x, y, z), new Vector3(...ray), 0, far).intersectObjects(
    objects,
    false,
  )[0]
}
